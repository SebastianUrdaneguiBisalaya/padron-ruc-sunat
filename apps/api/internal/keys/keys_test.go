package keys

import (
	"context"
	"crypto/sha256"
	"database/sql"
	"errors"
	"path/filepath"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"
)

var start = time.Date(2026, 3, 1, 10, 30, 0, 0, time.UTC)

type clock struct {
	mu  sync.Mutex
	now time.Time
}

func (c *clock) set(now time.Time) {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.now = now
}

func (c *clock) get() time.Time {
	c.mu.Lock()
	defer c.mu.Unlock()
	return c.now
}

func open(t *testing.T, path string) (*Store, *clock) {
	t.Helper()
	s, err := Open(t.Context(), path, strings.Repeat("a", 32))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		if err := s.Close(); err != nil {
			t.Error(err)
		}
	})
	c := &clock{now: start}
	s.now = c.get
	return s, c
}

func create(t *testing.T, s *Store, owner string) (Key, string) {
	t.Helper()
	key, secret, err := s.Create(t.Context(), Key{Name: "test", Scope: Read, Owner: owner})
	if err != nil {
		t.Fatal(err)
	}
	return key, secret
}

func usage(t *testing.T, s *Store, id string) Counts {
	t.Helper()
	_, hours, err := s.Usage(t.Context(), id, time.Unix(0, 0), start.AddDate(10, 0, 0))
	if err != nil {
		t.Fatal(err)
	}
	var total Counts
	for _, h := range hours {
		total = total.Add(h.Counts)
	}
	return total
}

func TestConcurrentUsage(t *testing.T) {
	path := filepath.Join(t.TempDir(), "live.db")
	s, _ := open(t, path)
	key, secret := create(t, s, "")
	const workers, each = 8, 200
	stop := make(chan struct{})
	var readers, writers sync.WaitGroup
	readers.Go(func() { // flushes all the time
		for {
			select {
			case <-stop:
				return
			default:
				usage(t, s, key.ID)
			}
		}
	})
	for range workers {
		writers.Go(func() {
			for i := range each {
				if got, err := s.Authenticate(t.Context(), secret); err != nil || got.ID != key.ID {
					t.Errorf("authenticate: %+v, %v", got, err)
				}
				s.Record(key.ID, "lookup", i%2 == 0, 3, time.Millisecond)
			}
		})
	}
	writers.Wait()
	close(stop)
	readers.Wait()
	s.Record(key.ID, "lookup", false, 0, 0) // only in memory until Close
	if err := s.Close(); err != nil {
		t.Fatal(err)
	}
	s, _ = open(t, path)
	want := Counts{workers*each + 1, workers * each / 2, workers * each * 3, workers * each * time.Millisecond}
	if got := usage(t, s, key.ID); got != want {
		t.Errorf("usage = %+v, want %+v", got, want)
	}
}

func TestFailedFlush(t *testing.T) {
	s, _ := open(t, filepath.Join(t.TempDir(), "live.db"))
	key, _ := create(t, s, "")
	s.Record(key.ID, "lookup", false, 1, 0)
	ctx, cancel := context.WithCancel(t.Context())
	cancel()
	if err := s.flush(ctx); !errors.Is(err, context.Canceled) {
		t.Fatal(err)
	}
	s.Record(key.ID, "lookup", false, 1, 0)
	if got := usage(t, s, key.ID); got.Requests != 2 || got.RUCs != 2 {
		t.Errorf("usage = %+v", got)
	}
}

func TestPeriodicFlush(t *testing.T) {
	s, _ := open(t, filepath.Join(t.TempDir(), "live.db"))
	key, _ := create(t, s, "")
	s.Record(key.ID, "lookup", false, 1, 0)
	// A second loop, as the real one takes seconds.
	other := &Store{db: s.db, now: s.now, pending: s.pending, stop: make(chan struct{}), stopped: make(chan struct{})}
	s.pending = newPending()
	go other.flushEvery(time.Millisecond)
	defer func() { close(other.stop); <-other.stopped }()
	for deadline := time.Now().Add(5 * time.Second); ; time.Sleep(time.Millisecond) {
		if usage(t, s, key.ID).Requests == 1 {
			return
		}
		if time.Now().After(deadline) {
			t.Fatal("usage was not saved")
		}
	}
}

func TestListUsage(t *testing.T) {
	ctx := t.Context()
	s, c := open(t, filepath.Join(t.TempDir(), "live.db"))
	ana, _ := create(t, s, "ana")
	shared, secret := create(t, s, "")
	second, _ := create(t, s, "ana")
	s.Record(ana.ID, "lookup", false, 1, 2*time.Millisecond)
	s.Record(ana.ID, "search", true, 0, 4*time.Millisecond)
	c.set(start.Add(time.Hour))
	s.Record(shared.ID, "lookup", false, 1, 0)
	if err := s.Revoke(ctx, shared.ID); err != nil {
		t.Fatal(err)
	}
	if got, err := s.Authenticate(ctx, secret); got != (Key{}) || err != nil {
		t.Errorf("a revoked key works: %+v, %v", got, err)
	}

	hour := start.Truncate(time.Hour)
	for _, tt := range []struct {
		name          string
		from, to      time.Time
		owner         string
		limit, offset int
		ids           []string
		requests      int64 // of the first key
		total         int
	}{
		{"all", hour, hour.Add(2 * time.Hour), "", 9, 0, []string{ana.ID, shared.ID, second.ID}, 2, 3},
		{"page", hour, hour.Add(2 * time.Hour), "", 1, 1, []string{shared.ID}, 1, 3},
		{"owner", hour, hour.Add(2 * time.Hour), "ana", 9, 0, []string{ana.ID, second.ID}, 2, 2},
		{"other owner", hour, hour.Add(2 * time.Hour), "an", 9, 0, nil, 0, 0},
		{"end not included", hour, hour.Add(time.Hour), "", 1, 1, []string{shared.ID}, 0, 3},
		{"start included", hour.Add(time.Hour), hour.Add(2 * time.Hour), "", 1, 0, []string{ana.ID}, 0, 3},
	} {
		items, total, err := s.ListUsage(ctx, tt.from, tt.to, tt.owner, tt.limit, tt.offset)
		if err != nil || items == nil || total != tt.total || len(items) != len(tt.ids) {
			t.Errorf("%s: %+v, total %d, %v", tt.name, items, total, err)
			continue
		}
		for i, id := range tt.ids {
			if items[i].ID != id || i == 0 && items[i].Requests != tt.requests {
				t.Errorf("%s: item %d = %+v", tt.name, i, items[i])
			}
		}
	}

	key, hours, err := s.Usage(ctx, shared.ID, hour, hour.Add(2*time.Hour))
	if err != nil || len(hours) != 1 || !hours[0].Hour.Equal(hour.Add(time.Hour)) || !key.RevokedAt.Equal(start.Add(time.Hour)) || !key.LastUsedAt.Equal(start.Add(time.Hour)) || !key.CreatedAt.Equal(start) {
		t.Errorf("usage of a revoked key: %+v, %+v, %v", key, hours, err)
	}
	if active, err := s.List(ctx); err != nil || len(active) != 2 {
		t.Errorf("active keys: %+v, %v", active, err)
	}
	if _, _, err := s.Usage(ctx, "other", hour, hour); !errors.Is(err, ErrNotFound) {
		t.Errorf("unknown key: %v", err)
	}
}

func TestRetention(t *testing.T) {
	s, c := open(t, filepath.Join(t.TempDir(), "live.db"))
	active, _ := create(t, s, "")
	revoked, _ := create(t, s, "")
	s.Record(active.ID, "lookup", false, 1, 0)
	if err := s.Revoke(t.Context(), revoked.ID); err != nil {
		t.Fatal(err)
	}
	c.set(start.AddDate(1, 0, 0))
	if got := usage(t, s, active.ID); got.Requests != 1 {
		t.Errorf("usage of 12 months ago is lost: %+v", got)
	}
	usage(t, s, revoked.ID)
	c.set(start.AddDate(1, 0, 3))
	if got := usage(t, s, active.ID); got.Requests != 0 {
		t.Errorf("old usage is kept: %+v", got)
	}
	if _, _, err := s.Usage(t.Context(), revoked.ID, start, start); !errors.Is(err, ErrNotFound) {
		t.Errorf("old revoked key: %v", err)
	}
}

func TestMigration(t *testing.T) {
	ctx := t.Context()
	path := filepath.Join(t.TempDir(), "live.db")
	id := strings.Repeat("0", 32)
	digest := sha256.Sum256([]byte(id + ".secret"))
	db, err := sql.Open("sqlite", path+".keys.db")
	if err != nil {
		t.Fatal(err)
	}
	// As version 0.1.0 leaves the file.
	_, err = db.ExecContext(ctx, `CREATE TABLE api_keys (
		id TEXT PRIMARY KEY NOT NULL, name TEXT NOT NULL,
		scope TEXT NOT NULL CHECK(scope IN ('read','write')),
		digest BLOB NOT NULL
	); INSERT INTO api_keys VALUES (?,'old','write',?)`, id, digest[:])
	if err := errors.Join(err, db.Close()); err != nil {
		t.Fatal(err)
	}
	for range 2 { // the second time there is nothing to migrate
		s, _ := open(t, path)
		if got, err := s.Authenticate(ctx, id+".secret"); got.ID != id || got.Scope != Write || got.RequestsPerMinute != 0 || err != nil {
			t.Fatalf("authenticate: %+v, %v", got, err)
		}
		s.Record(id, "lookup", false, 1, 0)
		if list, err := s.List(ctx); err != nil || len(list) != 1 || list[0].Name != "old" || !list[0].CreatedAt.IsZero() || list[0].Owner != "" {
			t.Fatalf("list: %+v, %v", list, err)
		}
		if err := s.Close(); err != nil {
			t.Fatal(err)
		}
	}
	s, _ := open(t, path)
	if got := usage(t, s, id); got.Requests != 2 {
		t.Errorf("usage = %+v", got)
	}
}

func TestExpiry(t *testing.T) {
	ctx := t.Context()
	s, c := open(t, filepath.Join(t.TempDir(), "live.db"))
	key, secret, err := s.Create(ctx, Key{Name: "test", Scope: Read, ExpiresAt: start.Add(time.Minute)})
	if err != nil {
		t.Fatal(err)
	}
	for _, tt := range []struct {
		after time.Duration
		valid bool
	}{{time.Minute - time.Nanosecond, true}, {time.Minute, false}, {time.Hour, false}} {
		c.set(start.Add(tt.after))
		if got, err := s.Authenticate(ctx, secret); err != nil || (got.ID == key.ID) != tt.valid || (got.Scope == "") == tt.valid {
			t.Errorf("after %v: %+v, %v", tt.after, got, err)
		}
	}
	if list, err := s.List(ctx); err != nil || len(list) != 1 || !list[0].ExpiresAt.Equal(start.Add(time.Minute)) {
		t.Errorf("list: %+v, %v", list, err)
	}
}

func TestLimit(t *testing.T) {
	s, c := open(t, filepath.Join(t.TempDir(), "live.db"))
	key := Key{ID: "a", RequestsPerMinute: 4} // one every 15 seconds
	take := func(want time.Duration) {
		t.Helper()
		if got := s.Allow(key); got != want {
			t.Errorf("wait = %v, want %v", got, want)
		}
	}
	for range 4 {
		take(0)
	}
	take(15 * time.Second)
	take(15 * time.Second) // a rejected request takes nothing
	if wait := s.Allow(Key{ID: "b", RequestsPerMinute: 1}); wait != 0 {
		t.Errorf("another key waits %v", wait)
	}
	for range 100 {
		if wait := s.Allow(Key{ID: "c"}); wait != 0 {
			t.Fatal("a key without a limit is limited")
		}
	}
	c.set(start.Add(10 * time.Second))
	take(5 * time.Second)
	c.set(start.Add(15 * time.Second))
	take(0)
	take(15 * time.Second)
	c.set(start.Add(time.Hour)) // it never accumulates more than the limit
	for range 4 {
		take(0)
	}
	take(15 * time.Second)

	var allowed atomic.Int32
	var group sync.WaitGroup
	for range 8 {
		group.Go(func() {
			for range 500 {
				if s.Allow(Key{ID: "d", RequestsPerMinute: 700}) == 0 {
					allowed.Add(1)
				}
			}
		})
	}
	group.Wait()
	if allowed.Load() != 700 {
		t.Errorf("%d concurrent requests allowed, want 700", allowed.Load())
	}
}
