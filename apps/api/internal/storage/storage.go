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
	"sync"
	"syscall"

	"github.com/SebastianUrdaneguiBisalaya/padron-ruc-sunat/apps/api/internal/padron"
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
	marker := filepath.Join(dir, ".padron-ruc-sunat-v1")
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

// HasData reports whether there is a complete padrón to look up.
func (s *Store) HasData() bool {
	s.mu.RLock()
	defer s.mu.RUnlock()
	return s.live != nil
}

// Lookup returns ErrNoData before the first load and ErrNotFound for a missing RUC.
func (s *Store) Lookup(ctx context.Context, ruc string) (padron.Taxpayer, error) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	var t padron.Taxpayer
	if s.closed {
		return t, os.ErrClosed
	}
	if err := ctx.Err(); err != nil {
		return t, err
	}
	if s.live == nil {
		return t, ErrNoData
	}
	err := s.live.QueryRowContext(ctx, "SELECT "+columns+" FROM taxpayers WHERE ruc = ?", ruc).Scan(
		&t.RUC, &t.Name, &t.Status, &t.Condition, &t.Ubigeo, &t.StreetType, &t.StreetName,
		&t.ZoneCode, &t.ZoneType, &t.Number, &t.Interior, &t.Lot, &t.Apartment, &t.Block, &t.Kilometer)
	if errors.Is(err, sql.ErrNoRows) {
		return t, ErrNotFound
	}
	if err != nil {
		return t, fmt.Errorf("lookup taxpayer: %w", err)
	}
	return t, nil
}
