// Package storage publishes complete, read-only SQLite snapshots of the padrón.
package storage

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"syscall"

	"github.com/SebastianUrdaneguiBisalaya/peru-ruc-lookup/apps/api/internal/padron"
	_ "modernc.org/sqlite"
)

var (
	ErrNoData   = errors.New("no padrón loaded")
	ErrNotFound = errors.New("RUC not found")
	ErrLoading  = errors.New("padrón load already in progress")
)

// Store serves lookups while a single writer builds the next snapshot.
type Store struct {
	path   string
	work   *os.File
	writer sync.Mutex
	mu     sync.RWMutex
	live   *sql.DB
	total  int  // taxpayers in live
	names  bool // whether live has the index of names
	closed bool
}

// Open recovers a local file. Its parent directory must already exist.
func Open(ctx context.Context, path string) (*Store, error) {
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	path, err := filepath.Abs(path)
	if err != nil {
		return nil, err
	}
	s := &Store{path: path}
	if err := s.prepareWorkspace(); err != nil {
		s.Close()
		return nil, fmt.Errorf("prepare staging directory: %w", err)
	}
	info, err := os.Lstat(path)
	if errors.Is(err, os.ErrNotExist) {
		return s, nil
	}
	if err != nil || !info.Mode().IsRegular() {
		s.Close()
		return nil, errors.New("cannot access regular padrón file")
	}
	s.live, err = reader(path)
	if err == nil {
		// Require the final index before accepting an existing database.
		_, err = s.live.ExecContext(ctx, "SELECT "+columns+" FROM taxpayers INDEXED BY taxpayers_ruc LIMIT 0")
	}
	if err == nil {
		s.total, err = count(ctx, s.live)
	}
	if err == nil {
		s.names, err = hasNames(ctx, s.live)
	}
	if err != nil {
		s.Close()
		return nil, fmt.Errorf("open live padrón: %w", err)
	}
	return s, nil
}

// Keep SQLite side files in a private namespace. Never adopt a nonempty
// directory without our marker, or sweep the parent by filename pattern.
func (s *Store) prepareWorkspace() error {
	dir := s.path + ".loading"
	if err := os.Mkdir(dir, 0700); err != nil && !errors.Is(err, os.ErrExist) {
		return err
	}
	work, err := os.OpenFile(dir, os.O_RDONLY|syscall.O_DIRECTORY|syscall.O_NOFOLLOW, 0)
	if err != nil {
		return err
	}
	s.work = work
	// Also exclude recovery by a second API process during a load.
	if err := syscall.Flock(int(work.Fd()), syscall.LOCK_EX|syscall.LOCK_NB); err != nil {
		return err
	}
	marker := filepath.Join(dir, ".peru-ruc-lookup-v1")
	info, err := os.Lstat(marker)
	if errors.Is(err, os.ErrNotExist) {
		entries, err := os.ReadDir(dir)
		if err != nil {
			return err
		}
		if len(entries) != 0 {
			return errors.New("unrecognized staging directory")
		}
		if err := os.WriteFile(marker, nil, 0600); err != nil {
			return err
		}
		return work.Sync()
	}
	if err != nil {
		return err
	}
	if !info.Mode().IsRegular() || info.Size() != 0 {
		return errors.New("invalid staging marker")
	}
	return s.discard()
}

func (s *Store) staging() string { return filepath.Join(s.work.Name(), "next.db") }

func (s *Store) discard() error {
	for _, suffix := range []string{"-journal", "-wal", "-shm", ""} {
		if err := os.Remove(s.staging() + suffix); err != nil && !errors.Is(err, os.ErrNotExist) {
			return err
		}
	}
	return nil
}

func uri(path string) string { return (&url.URL{Scheme: "file", Path: path}).String() }

func reader(path string) (*sql.DB, error) {
	return sql.Open("sqlite", uri(path)+"?mode=ro&immutable=1")
}

// count reads the total saved by the load. Files loaded by version 0.1.0 have none.
func count(ctx context.Context, db *sql.DB) (total int, err error) {
	err = db.QueryRowContext(ctx, "PRAGMA user_version").Scan(&total)
	if err == nil && total == 0 {
		err = db.QueryRowContext(ctx, "SELECT count(*) FROM taxpayers").Scan(&total)
	}
	return total, err
}

// Close waits for the current load and lookups to finish.
func (s *Store) Close() error {
	s.writer.Lock()
	defer s.writer.Unlock()
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.closed {
		return nil
	}
	s.closed = true
	var err error
	if s.live != nil {
		err = s.live.Close()
	}
	if s.work != nil {
		err = errors.Join(err, s.work.Close())
	}
	return err
}

// Complete reports whether there is a registry with everything that this version
// needs. One loaded by version 0.1.0 still answers lookups, but has to be loaded again.
func (s *Store) Complete() bool {
	s.mu.RLock()
	defer s.mu.RUnlock()
	return s.live != nil && s.names
}

// Lookup returns ErrNoData before the first load and ErrNotFound for a missing RUC.
func (s *Store) Lookup(ctx context.Context, ruc string) (padron.Taxpayer, error) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	if err := s.ready(ctx); err != nil {
		return padron.Taxpayer{}, err
	}
	t, err := scan(s.live.QueryRowContext(ctx, "SELECT "+columns+" FROM taxpayers WHERE ruc = ?", ruc))
	if errors.Is(err, sql.ErrNoRows) {
		return t, ErrNotFound
	}
	if err != nil {
		return t, fmt.Errorf("lookup taxpayer: %w", err)
	}
	return t, nil
}

// LookupMany returns the taxpayers that exist, by RUC, all from the same registry. It
// returns ErrNoData before the first load. The caller limits the number of RUCs.
func (s *Store) LookupMany(ctx context.Context, rucs []string) (map[string]padron.Taxpayer, error) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	if err := s.ready(ctx); err != nil {
		return nil, err
	}
	found := make(map[string]padron.Taxpayer, len(rucs))
	if len(rucs) == 0 {
		return found, nil
	}
	args := make([]any, len(rucs))
	for i, ruc := range rucs {
		args[i] = ruc
	}
	rows, err := s.live.QueryContext(ctx, manyQuery(len(rucs)), args...)
	if err != nil {
		return nil, fmt.Errorf("lookup taxpayers: %w", err)
	}
	defer rows.Close()
	for rows.Next() {
		t, err := scan(rows)
		if err != nil {
			return nil, fmt.Errorf("lookup taxpayers: %w", err)
		}
		found[t.RUC] = t
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("lookup taxpayers: %w", err)
	}
	return found, nil
}

// manyQuery selects the taxpayers with n RUCs.
func manyQuery(n int) string {
	return "SELECT " + columns + " FROM taxpayers WHERE ruc IN (" + strings.Repeat(",?", n)[1:] + ")"
}

// ready reports why there is no registry to read. The caller holds mu.
func (s *Store) ready(ctx context.Context) error {
	if s.closed {
		return os.ErrClosed
	}
	if err := ctx.Err(); err != nil {
		return err
	}
	if s.live == nil {
		return ErrNoData
	}
	return nil
}

func scan(row interface{ Scan(...any) error }) (t padron.Taxpayer, err error) {
	err = row.Scan(&t.RUC, &t.Name, &t.Status, &t.Condition, &t.Ubigeo, &t.StreetType, &t.StreetName,
		&t.ZoneCode, &t.ZoneType, &t.Number, &t.Interior, &t.Lot, &t.Apartment, &t.Block, &t.Kilometer)
	return t, err
}
