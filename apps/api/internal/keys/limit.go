package keys

import (
	"sync"
	"time"
)

// limiter holds in memory how much of its limit each key has used.
type limiter struct {
	mu sync.Mutex
	// full is when the whole limit of a key will be available again.
	full map[string]time.Time
}

// allow takes one request from the limit, or returns how long to wait for the next one.
func (l *limiter) allow(id string, perMinute int, now time.Time) time.Duration {
	interval := time.Minute / time.Duration(perMinute) // to recover one request
	l.mu.Lock()
	defer l.mu.Unlock()
	full := l.full[id]
	if full.Before(now) {
		full = now
	}
	if wait := full.Sub(now) - time.Duration(perMinute-1)*interval; wait > 0 {
		return wait
	}
	l.full[id] = full.Add(interval)
	return 0
}

func (l *limiter) forget(id string) {
	l.mu.Lock()
	defer l.mu.Unlock()
	delete(l.full, id)
}

// Allow takes one request from the limit of a key, or returns how long to wait for the
// next one. A key can use its whole limit at once, and then recovers it little by little.
func (s *Store) Allow(key Key) time.Duration {
	if key.RequestsPerMinute == 0 {
		return 0
	}
	return s.limiter.allow(key.ID, key.RequestsPerMinute, s.now())
}
