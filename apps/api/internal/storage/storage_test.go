package storage

import (
	"context"
	"errors"
	"fmt"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"sync"
	"testing"

	"github.com/SebastianUrdaneguiBisalaya/peru-ruc-lookup/apps/api/internal/padron"
)

func openStore(t *testing.T, path string) *Store {
	t.Helper()
	s, err := Open(t.Context(), path)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		if err := s.Close(); err != nil {
			t.Error(err)
		}
	})
	return s
}

func taxpayer(name string) padron.Taxpayer {
	return padron.Taxpayer{RUC: "00123456789", Name: name, Status: "ACTIVE"}
}

func rows(records ...padron.Taxpayer) func(func(padron.Taxpayer) error) error {
	return func(yield func(padron.Taxpayer) error) error {
		for _, r := range records {
			if err := yield(r); err != nil {
				return err
			}
		}
		return nil
	}
}

func checkLookup(t *testing.T, s *Store, want padron.Taxpayer) {
	t.Helper()
	got, err := s.Lookup(t.Context(), want.RUC)
	if err != nil || got != want {
		t.Fatalf("Lookup = %+v, %v, want %+v", got, err, want)
	}
}

func TestLookup(t *testing.T) {
	ctx := t.Context()
	s := openStore(t, filepath.Join(t.TempDir(), "test #1.db"))
	if _, err := s.Lookup(ctx, ""); !errors.Is(err, ErrNoData) {
		t.Fatal(err)
	}
	full, err := padron.ParseRow([]byte("20123456789|Example|ACTIVE|FOUND|010101|ST|Oak|A|B|S/N|2|3|4|5|6|"))
	if err != nil {
		t.Fatal(err)
	}
	sparse := taxpayer("Peña's")
	if err := s.Load(ctx, rows(full, sparse)); err != nil {
		t.Fatal(err)
	}
	checkLookup(t, s, full)
	checkLookup(t, s, sparse)
	if _, err := s.Lookup(ctx, "' OR 1=1 --"); !errors.Is(err, ErrNotFound) {
		t.Fatal(err)
	}
	var id, parent, unused int
	var plan string
	if err := s.live.QueryRowContext(ctx, "EXPLAIN QUERY PLAN SELECT "+columns+" FROM taxpayers WHERE ruc = ?", full.RUC).Scan(&id, &parent, &unused, &plan); err != nil || !strings.Contains(plan, "taxpayers_ruc") {
		t.Fatalf("plan = %s, %v", plan, err)
	}
}

func TestLookupMany(t *testing.T) {
	ctx := t.Context()
	s := openStore(t, filepath.Join(t.TempDir(), "live.db"))
	if _, err := s.LookupMany(ctx, nil); !errors.Is(err, ErrNoData) {
		t.Fatal(err)
	}
	if err := s.Load(ctx, twoBatches); err != nil {
		t.Fatal(err)
	}
	var rucs []string
	for i := range 100 {
		rucs = append(rucs, fmt.Sprintf("%011d", i*200))
	}
	// The registry ends at batchSize, and a repeated RUC is a single entry.
	rucs[99] = rucs[0]
	found, err := s.LookupMany(ctx, rucs)
	if err != nil || len(found) != batchSize/200+1 {
		t.Fatalf("found %d, %v", len(found), err)
	}
	for ruc, row := range found {
		if row.RUC != ruc || row.Name != "Example" {
			t.Errorf("%s = %+v", ruc, row)
		}
	}
	if found, err := s.LookupMany(ctx, nil); err != nil || len(found) != 0 {
		t.Errorf("no RUCs: %v, %v", found, err)
	}
	var id, parent, unused int
	var plan string
	if err := s.live.QueryRowContext(ctx, "EXPLAIN QUERY PLAN SELECT "+columns+" FROM taxpayers WHERE ruc IN (?,?)", "1", "2").Scan(&id, &parent, &unused, &plan); err != nil || !strings.Contains(plan, "SEARCH") {
		t.Errorf("plan = %s, %v", plan, err)
	}
}

func TestFailedLoad(t *testing.T) {
	old, next := taxpayer("Old"), taxpayer("Next")
	for _, name := range []string{"empty", "duplicate", "read error", "cancel"} {
		t.Run(name, func(t *testing.T) {
			s := openStore(t, filepath.Join(t.TempDir(), "live.db"))
			if err := s.Load(t.Context(), rows(old)); err != nil {
				t.Fatal(err)
			}
			ctx, cancel := context.WithCancel(t.Context())
			defer cancel()
			var want error
			err := s.Load(ctx, func(yield func(padron.Taxpayer) error) error {
				if name == "empty" {
					return nil
				}
				if err := yield(next); err != nil {
					return err
				}
				switch name {
				case "duplicate":
					return yield(next)
				case "read error":
					want = io.ErrUnexpectedEOF
					return want
				case "cancel":
					cancel()
					want = context.Canceled
				}
				return nil
			})
			if err == nil || (want != nil && !errors.Is(err, want)) {
				t.Fatalf("load error = %v, want failure %v", err, want)
			}
			checkLookup(t, s, old)
			if _, err := os.Stat(s.staging()); !errors.Is(err, os.ErrNotExist) {
				t.Fatalf("staging file remains: %v", err)
			}
		})
	}
}

func TestConcurrentSwitch(t *testing.T) {
	ctx := t.Context()
	s := openStore(t, filepath.Join(t.TempDir(), "live.db"))
	old, next := taxpayer("Old"), taxpayer("New")
	if err := s.Load(ctx, rows(old)); err != nil {
		t.Fatal(err)
	}
	stop := make(chan struct{})
	var wg sync.WaitGroup
	defer func() { close(stop); wg.Wait() }()
	ready := make(chan struct{}, 4)
	for range 4 {
		wg.Go(func() {
			ready <- struct{}{}
			for {
				select {
				case <-stop:
					return
				default:
				}
				got, err := s.Lookup(ctx, old.RUC)
				if err != nil || (got != old && got != next) {
					t.Errorf("lookup during switch = %+v, %v", got, err)
					return
				}
			}
		})
	}
	for range 4 {
		<-ready
	}
	err := s.Load(ctx, func(yield func(padron.Taxpayer) error) error {
		if err := yield(next); err != nil {
			return err
		}
		checkLookup(t, s, old)
		if err := s.Load(ctx, rows(old)); !errors.Is(err, ErrLoading) {
			t.Fatalf("overlap = %v", err)
		}
		if other, err := Open(ctx, s.path); err == nil {
			other.Close()
			t.Fatal("second opener succeeded")
		}
		return nil
	})
	if err != nil {
		t.Fatal(err)
	}
	checkLookup(t, s, next)
}

func TestUnownedWorkspace(t *testing.T) {
	path := filepath.Join(t.TempDir(), "live.db")
	dir := path + ".loading"
	if err := os.Mkdir(dir, 0700); err != nil {
		t.Fatal(err)
	}
	file := filepath.Join(dir, "next.db")
	if err := os.WriteFile(file, []byte("unrelated"), 0600); err != nil {
		t.Fatal(err)
	}
	if s, err := Open(t.Context(), path); err == nil {
		s.Close()
		t.Fatal("adopted unrelated directory")
	}
	if data, err := os.ReadFile(file); err != nil || string(data) != "unrelated" {
		t.Fatalf("unrelated file changed: %q, %v", data, err)
	}
}

func twoBatches(yield func(padron.Taxpayer) error) error {
	for i := range batchSize + 1 {
		r := taxpayer("Example")
		r.RUC = fmt.Sprintf("%011d", i)
		if err := yield(r); err != nil {
			return err
		}
	}
	return nil
}

func TestBatchBoundary(t *testing.T) {
	s := openStore(t, filepath.Join(t.TempDir(), "live.db"))
	if err := s.Load(t.Context(), twoBatches); err != nil {
		t.Fatal(err)
	}
	var count int
	if err := s.live.QueryRowContext(t.Context(), "SELECT count(*) FROM taxpayers").Scan(&count); err != nil || count != batchSize+1 {
		t.Fatalf("row count = %d, %v", count, err)
	}
	for _, i := range []int{0, batchSize - 1, batchSize} {
		r := taxpayer("Example")
		r.RUC = fmt.Sprintf("%011d", i)
		checkLookup(t, s, r)
	}
}

func TestRestart(t *testing.T) {
	ctx := t.Context()
	if path := os.Getenv("TEST_INTERRUPTED_PADRON"); path != "" {
		s := openStore(t, path)
		err := s.Load(ctx, func(yield func(padron.Taxpayer) error) error {
			if err := twoBatches(yield); err != nil {
				return err
			}
			// Exit with one committed batch and one open transaction.
			os.Exit(23)
			return nil
		})
		t.Fatal(err)
	}
	path := filepath.Join(t.TempDir(), "live.db")
	s := openStore(t, path)
	for _, name := range []string{"Old", "Latest"} {
		if err := s.Load(ctx, rows(taxpayer(name))); err != nil {
			t.Fatal(err)
		}
	}
	if err := s.Close(); err != nil {
		t.Fatal(err)
	}
	cmd := exec.CommandContext(ctx, os.Args[0], "-test.run=^TestRestart$")
	cmd.Env = append(os.Environ(), "TEST_INTERRUPTED_PADRON="+path)
	out, err := cmd.CombinedOutput()
	var exit *exec.ExitError
	if !errors.As(err, &exit) || exit.ExitCode() != 23 {
		t.Fatalf("child exit: %v %s", err, out)
	}
	if _, err := os.Stat(s.staging()); err != nil {
		t.Fatal(err)
	}
	unrelated := path + ".loading-backup"
	for _, file := range []string{unrelated, s.staging() + "-wal", s.staging() + "-shm"} {
		if err := os.WriteFile(file, []byte("fixture"), 0600); err != nil {
			t.Fatal(err)
		}
	}
	reopened := openStore(t, path)
	checkLookup(t, reopened, taxpayer("Latest"))
	for _, suffix := range []string{"", "-journal", "-wal", "-shm"} {
		if _, err := os.Stat(s.staging() + suffix); !errors.Is(err, os.ErrNotExist) {
			t.Errorf("leftover %q: %v", suffix, err)
		}
	}
	if _, err := os.Stat(unrelated); err != nil {
		t.Error(err)
	}
}
