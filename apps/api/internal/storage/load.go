package storage

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"log/slog"
	"os"
	"path/filepath"

	"github.com/SebastianUrdaneguiBisalaya/peru-ruc-lookup/apps/api/internal/padron"
)

const (
	batchSize = 10000
	schema    = `CREATE TABLE taxpayers (
		ruc TEXT NOT NULL, name TEXT NOT NULL, status TEXT NOT NULL,
		condition TEXT, ubigeo TEXT, street_type TEXT, street_name TEXT,
		zone_code TEXT, zone_type TEXT, number TEXT, interior TEXT, lot TEXT,
		apartment TEXT, block TEXT, kilometer TEXT
	)`
	columns = `ruc, name, status, condition, ubigeo, street_type, street_name,
		zone_code, zone_type, number, interior, lot, apartment, block, kilometer`
)

// Load replaces the registry only if source succeeds and emits at least one
// taxpayer. The source must call yield serially, propagate errors and check
// any expected row count before returning nil.
func (s *Store) Load(ctx context.Context, source func(func(padron.Taxpayer) error) error) (err error) {
	if !s.writer.TryLock() {
		return ErrLoading
	}
	defer s.writer.Unlock()
	if s.closed {
		return os.ErrClosed
	}
	if err := ctx.Err(); err != nil {
		return err
	}
	if err := s.discard(); err != nil {
		return fmt.Errorf("clear staging files: %w", err)
	}
	defer func() {
		if err != nil {
			err = errors.Join(err, s.discard())
		}
	}()
	total, err := build(ctx, s.staging(), source)
	if err != nil {
		return fmt.Errorf("build padrón: %w", err)
	}
	return s.publish(ctx, total)
}

// build returns how many taxpayers the new file has.
func build(ctx context.Context, path string, source func(func(padron.Taxpayer) error) error) (rows int, err error) {
	// A fresh file uses SQLite's DELETE journal. FULL syncs the database
	// before each commit, including the final index. Close before renaming.
	db, err := sql.Open("sqlite", uri(path)+"?_pragma=synchronous(FULL)&_pragma=temp_store(FILE)")
	if err != nil {
		return 0, err
	}
	defer func() { err = errors.Join(err, db.Close()) }()
	db.SetMaxOpenConns(1)
	conn, err := db.Conn(ctx)
	if err != nil {
		return 0, err
	}
	defer conn.Close()
	if _, err := conn.ExecContext(ctx, schema); err != nil {
		return 0, err
	}
	stmt, err := conn.PrepareContext(ctx, "INSERT INTO taxpayers ("+columns+") VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)")
	if err != nil {
		return 0, err
	}
	defer stmt.Close()

	// Keep one prepared insert across transaction boundaries. Closing the
	// dedicated connection rolls back any unfinished batch on failure.
	err = source(func(t padron.Taxpayer) error {
		if rows%batchSize == 0 {
			if _, err := conn.ExecContext(ctx, "BEGIN"); err != nil {
				return err
			}
		}
		if _, err := stmt.ExecContext(ctx, t.RUC, t.Name, t.Status, t.Condition, t.Ubigeo, t.StreetType, t.StreetName,
			t.ZoneCode, t.ZoneType, t.Number, t.Interior, t.Lot, t.Apartment, t.Block, t.Kilometer); err != nil {
			return err
		}
		rows++
		if rows%batchSize == 0 {
			_, err := conn.ExecContext(ctx, "COMMIT")
			return err
		}
		return nil
	})
	if err != nil {
		return 0, err
	}
	if err := ctx.Err(); err != nil {
		return 0, err
	}
	if rows == 0 {
		return 0, errors.New("empty padrón")
	}
	if rows%batchSize != 0 {
		if _, err := conn.ExecContext(ctx, "COMMIT"); err != nil {
			return 0, err
		}
	}
	if _, err := conn.ExecContext(ctx, "CREATE UNIQUE INDEX taxpayers_ruc ON taxpayers(ruc)"); err != nil {
		return 0, err
	}
	if err := buildNames(ctx, conn); err != nil {
		return 0, err
	}
	// Counting millions of rows is slow, so the file carries its own total.
	_, err = conn.ExecContext(ctx, fmt.Sprintf("PRAGMA user_version = %d", rows))
	return rows, err
}

func (s *Store) publish(ctx context.Context, total int) error {
	dir, err := os.Open(filepath.Dir(s.path))
	if err != nil {
		return err
	}
	defer dir.Close()
	// sql.Open is lazy. This pool first connects after the rename, and
	// every subsequent connection uses the stable live path.
	next, err := reader(s.path)
	if err != nil {
		return err
	}
	s.mu.Lock()
	// All old queries have drained. The rename is the only commit point:
	// a restart sees either complete file, never a partially built one.
	if err := ctx.Err(); err != nil {
		s.mu.Unlock()
		next.Close()
		return err
	}
	if err := os.Rename(s.staging(), s.path); err != nil {
		s.mu.Unlock()
		next.Close()
		return fmt.Errorf("publish padrón: %w", err)
	}
	old := s.live
	s.live, s.total, s.names = next, total, true
	s.mu.Unlock()
	if old != nil {
		err = old.Close()
	}
	if err = errors.Join(err, dir.Sync(), s.work.Sync()); err != nil {
		// Publication cannot be rolled back. A load error would tell the
		// caller that the old registry was still live.
		slog.Error("padrón published but finalization failed", "error", err)
	}
	return nil
}
