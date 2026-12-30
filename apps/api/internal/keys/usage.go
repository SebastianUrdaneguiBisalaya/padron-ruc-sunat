package keys

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"log/slog"
	"time"
)

// flushInterval is how much usage a crash can lose. Requests only count in memory.
const flushInterval = 10 * time.Second

// ErrNotFound means that no key, active or revoked, has the ID.
var ErrNotFound = errors.New("key not found")

// Counts adds up requests.
type Counts struct {
	Requests int64
	Errors   int64
	RUCs     int64
	// Latency is the sum for all the requests.
	Latency time.Duration
}

// Add returns the sum of both.
func (c Counts) Add(o Counts) Counts {
	c.Requests += o.Requests
	c.Errors += o.Errors
	c.RUCs += o.RUCs
	c.Latency += o.Latency
	return c
}

// bucket is a row of key_usage. Hours count from the Unix epoch.
type bucket struct {
	key       string
	hour      int64
	operation string
}

// pending is the usage that is not in the database yet.
type pending struct {
	counts   map[bucket]Counts
	lastUsed map[string]time.Time
	// clients has the MCP clients of each key by name.
	clients map[string]map[string]ClientUse
}

func newPending() pending {
	return pending{map[bucket]Counts{}, map[string]time.Time{}, map[string]map[string]ClientUse{}}
}

func (p pending) add(b bucket, counts Counts, used time.Time) {
	p.counts[b] = p.counts[b].Add(counts)
	if used.After(p.lastUsed[b.key]) {
		p.lastUsed[b.key] = used
	}
}

// Record counts a request of a key.
func (s *Store) Record(id, operation string, failed bool, rucs int, latency time.Duration) {
	counts := Counts{Requests: 1, RUCs: int64(rucs), Latency: latency}
	if failed {
		counts.Errors = 1
	}
	now := s.now()
	s.mu.Lock()
	defer s.mu.Unlock()
	s.pending.add(bucket{id, hour(now), operation}, counts, now)
}

func hour(t time.Time) int64 { return t.Unix() / 3600 }

// flushEvery runs until Close.
func (s *Store) flushEvery(interval time.Duration) {
	defer close(s.stopped)
	ticker := time.NewTicker(interval)
	defer ticker.Stop()
	for {
		select {
		case <-s.stop:
			return
		case <-ticker.C:
			if err := s.flush(context.Background()); err != nil {
				slog.Error("API key usage not saved, it will be tried again", "error", err)
			}
		}
	}
}

// flush saves the pending usage. If it fails, the usage stays pending.
func (s *Store) flush(ctx context.Context) error {
	s.flushing.Lock()
	defer s.flushing.Unlock()
	s.mu.Lock()
	taken := s.pending
	s.pending = newPending()
	s.mu.Unlock()

	err := s.save(ctx, taken)
	if err != nil {
		s.mu.Lock()
		defer s.mu.Unlock()
		for b, counts := range taken.counts {
			s.pending.add(b, counts, taken.lastUsed[b.key])
		}
		for id, clients := range taken.clients {
			for name, use := range clients {
				s.pending.addClient(id, name, use)
			}
		}
	}
	return err
}

func (s *Store) save(ctx context.Context, p pending) error {
	now := s.now()
	purge := now.Sub(s.purged) >= 24*time.Hour
	if len(p.counts) == 0 && len(p.clients) == 0 && !purge {
		return nil
	}
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	for b, c := range p.counts {
		if _, err := tx.ExecContext(ctx, `INSERT INTO key_usage (key_id,hour,operation,requests,errors,rucs,latency_us)
			VALUES (?,?,?,?,?,?,?) ON CONFLICT DO UPDATE SET requests=requests+excluded.requests,
			errors=errors+excluded.errors, rucs=rucs+excluded.rucs, latency_us=latency_us+excluded.latency_us`,
			b.key, b.hour, b.operation, c.Requests, c.Errors, c.RUCs, c.Latency.Microseconds()); err != nil {
			return err
		}
	}
	for id, used := range p.lastUsed {
		if _, err := tx.ExecContext(ctx, "UPDATE api_keys SET last_used_at=? WHERE id=?", used.Unix(), id); err != nil {
			return err
		}
	}
	for id, clients := range p.clients {
		if err := saveClients(ctx, tx, id, clients); err != nil {
			return err
		}
	}
	if purge {
		// One day more than a year, so that a range of 12 months is whole in any time zone.
		oldest := now.AddDate(-1, 0, -1)
		if _, err := tx.ExecContext(ctx, "DELETE FROM key_usage WHERE hour<?", hour(oldest)); err != nil {
			return err
		}
		if _, err := tx.ExecContext(ctx, "DELETE FROM mcp_clients WHERE used_at<?", oldest.Unix()); err != nil {
			return err
		}
		if _, err := tx.ExecContext(ctx, "DELETE FROM api_keys WHERE revoked_at<?", oldest.Unix()); err != nil {
			return err
		}
	}
	if err := tx.Commit(); err != nil {
		return err
	}
	if purge {
		s.purged = now
	}
	return nil
}

// KeyUsage is the usage of a key in a range.
type KeyUsage struct {
	Key
	Counts
}

const sums = "coalesce(sum(requests),0),coalesce(sum(errors),0),coalesce(sum(rucs),0),coalesce(sum(latency_us),0)"

func (c *Counts) fields(micros *int64) []any {
	return []any{&c.Requests, &c.Errors, &c.RUCs, micros}
}

// ListUsage returns a page of the active and revoked keys in creation order, with their
// usage from one time to another, and how many keys there are. An owner that is not
// empty leaves only its keys.
func (s *Store) ListUsage(ctx context.Context, from, to time.Time, owner string, limit, offset int) ([]KeyUsage, int, error) {
	if err := s.flush(ctx); err != nil {
		return nil, 0, fmt.Errorf("save usage: %w", err)
	}
	var total int
	if err := s.db.QueryRowContext(ctx, "SELECT count(*) FROM api_keys WHERE ?1='' OR owner=?1", owner).Scan(&total); err != nil {
		return nil, 0, fmt.Errorf("count keys: %w", err)
	}
	rows, err := s.db.QueryContext(ctx, `SELECT `+keyColumns+`,`+sums+` FROM
		(SELECT rowid AS position,* FROM api_keys WHERE ?1='' OR owner=?1 ORDER BY rowid LIMIT ?2 OFFSET ?3)
		LEFT JOIN key_usage ON key_id=id AND hour>=?4 AND hour<?5
		GROUP BY position ORDER BY position`, owner, limit, offset, hour(from), hour(to))
	if err != nil {
		return nil, 0, fmt.Errorf("list usage: %w", err)
	}
	defer rows.Close()
	out := []KeyUsage{}
	for rows.Next() {
		var item KeyUsage
		var micros int64
		item.Key, err = scanKey(rows, item.fields(&micros)...)
		if err != nil {
			return nil, 0, fmt.Errorf("list usage: %w", err)
		}
		// scanKey filled the counts through the pointers.
		item.Latency = time.Duration(micros) * time.Microsecond
		out = append(out, item)
	}
	return out, total, rows.Err()
}

// HourUsage is the usage of one operation in one hour.
type HourUsage struct {
	Hour      time.Time
	Operation string
	Counts
}

// Usage returns a key, active or revoked, and its usage from one time to another. Hours
// without requests are missing. It returns ErrNotFound if there is no such key.
func (s *Store) Usage(ctx context.Context, id string, from, to time.Time) (Key, []HourUsage, error) {
	if err := s.flush(ctx); err != nil {
		return Key{}, nil, fmt.Errorf("save usage: %w", err)
	}
	key, err := scanKey(s.db.QueryRowContext(ctx, "SELECT "+keyColumns+" FROM api_keys WHERE id=?", id))
	if errors.Is(err, sql.ErrNoRows) {
		return Key{}, nil, ErrNotFound
	}
	if err != nil {
		return Key{}, nil, fmt.Errorf("find key: %w", err)
	}
	rows, err := s.db.QueryContext(ctx, `SELECT hour,operation,requests,errors,rucs,latency_us FROM key_usage
		WHERE key_id=? AND hour>=? AND hour<? ORDER BY hour,operation`, id, hour(from), hour(to))
	if err != nil {
		return Key{}, nil, fmt.Errorf("read usage: %w", err)
	}
	defer rows.Close()
	var out []HourUsage
	for rows.Next() {
		var item HourUsage
		var hours, micros int64
		if err := rows.Scan(append([]any{&hours, &item.Operation}, item.fields(&micros)...)...); err != nil {
			return Key{}, nil, fmt.Errorf("read usage: %w", err)
		}
		item.Hour = time.Unix(hours*3600, 0).UTC()
		item.Latency = time.Duration(micros) * time.Microsecond
		out = append(out, item)
	}
	return key, out, rows.Err()
}
