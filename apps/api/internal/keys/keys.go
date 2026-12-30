// Package keys authenticates API keys and counts their usage, independently of registry
// snapshots.
package keys

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"database/sql"
	"encoding/hex"
	"errors"
	"fmt"
	"net/url"
	"path/filepath"
	"strings"
	"sync"
	"time"

	_ "modernc.org/sqlite"
)

type Scope string

const (
	Read  Scope = "read"
	Write Scope = "write"
	Admin Scope = "admin"
)

func (s Scope) Allows(required Scope) bool {
	switch required {
	case Read:
		return s == Read || s == Write || s == Admin
	case Write:
		return s == Write || s == Admin
	case Admin:
		return s == Admin
	}
	return false
}

type Key struct {
	ID    string
	Name  string
	Scope Scope
	// Owner is who uses the key, as whoever created it calls them. It may be empty.
	Owner string
	// RequestsPerMinute is zero if the key has no limit.
	RequestsPerMinute int
	ExpiresAt         time.Time // zero if never
	// CreatedAt is zero for the keys of version 0.1.0, which did not record it.
	CreatedAt  time.Time
	LastUsedAt time.Time // zero if never
	RevokedAt  time.Time // zero if active
}

type Store struct {
	db    *sql.DB
	owner [sha256.Size]byte
	now   func() time.Time

	mu      sync.Mutex // guards pending
	pending pending
	limiter limiter

	flushing sync.Mutex // orders flushes, and guards purged
	purged   time.Time

	closing sync.Once
	stop    chan struct{}
	stopped chan struct{}
}

func Open(ctx context.Context, registry, owner string) (*Store, error) {
	path, err := filepath.Abs(registry + ".keys.db")
	if err != nil {
		return nil, err
	}
	uri := url.URL{Scheme: "file", Path: path}
	db, err := sql.Open("sqlite", uri.String())
	if err != nil {
		return nil, err
	}
	db.SetMaxOpenConns(1)
	if err := migrate(ctx, db); err != nil {
		db.Close()
		return nil, fmt.Errorf("migrate keys: %w", err)
	}
	s := &Store{
		db: db, owner: sha256.Sum256([]byte(owner)), now: time.Now, pending: newPending(),
		limiter: limiter{full: map[string]time.Time{}},
		stop:    make(chan struct{}), stopped: make(chan struct{}),
	}
	go s.flushEvery(flushInterval)
	return s, nil
}

// migrations has the statements that bring the file from each version to the next one.
// Version 0 is a new file or that of release 0.1.0.
var migrations = [][]string{
	{
		`CREATE TABLE IF NOT EXISTS api_keys (
			id TEXT PRIMARY KEY NOT NULL, name TEXT NOT NULL,
			scope TEXT NOT NULL CHECK(scope IN ('read','write')),
			digest BLOB NOT NULL
		)`,
		"ALTER TABLE api_keys ADD COLUMN owner TEXT NOT NULL DEFAULT ''",
		"ALTER TABLE api_keys ADD COLUMN created_at INTEGER",
		"ALTER TABLE api_keys ADD COLUMN last_used_at INTEGER",
		"ALTER TABLE api_keys ADD COLUMN revoked_at INTEGER",
		`CREATE TABLE key_usage (
			key_id TEXT NOT NULL, hour INTEGER NOT NULL, operation TEXT NOT NULL,
			requests INTEGER NOT NULL, errors INTEGER NOT NULL, rucs INTEGER NOT NULL,
			latency_us INTEGER NOT NULL, PRIMARY KEY (key_id, hour, operation)
		) WITHOUT ROWID`,
	},
	{
		"ALTER TABLE api_keys ADD COLUMN expires_at INTEGER",
		"ALTER TABLE api_keys ADD COLUMN requests_per_minute INTEGER NOT NULL DEFAULT 0",
	},
	{
		`CREATE TABLE mcp_clients (
			key_id TEXT NOT NULL, client TEXT NOT NULL, version TEXT NOT NULL,
			used_at INTEGER NOT NULL, PRIMARY KEY (key_id, client)
		) WITHOUT ROWID`,
	},
}

func migrate(ctx context.Context, db *sql.DB) error {
	tx, err := db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	var version int
	if err := tx.QueryRowContext(ctx, "PRAGMA user_version").Scan(&version); err != nil {
		return err
	}
	if version >= len(migrations) {
		return nil
	}
	for _, statements := range migrations[version:] {
		for _, statement := range statements {
			if _, err := tx.ExecContext(ctx, statement); err != nil {
				return err
			}
		}
	}
	if _, err := tx.ExecContext(ctx, fmt.Sprintf("PRAGMA user_version = %d", len(migrations))); err != nil {
		return err
	}
	return tx.Commit()
}

// Close saves the pending usage. No request may be using the store.
func (s *Store) Close() error {
	var err error
	s.closing.Do(func() {
		close(s.stop)
		<-s.stopped
		ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
		defer cancel()
		err = errors.Join(s.flush(ctx), s.db.Close())
	})
	return err
}

// Create saves a key with the name, scope, owner, limit and expiry of input, and returns it
// with its secret.
func (s *Store) Create(ctx context.Context, input Key) (Key, string, error) {
	var buf [48]byte
	if _, err := rand.Read(buf[:]); err != nil {
		return Key{}, "", err
	}
	key := Key{
		ID: hex.EncodeToString(buf[:16]), Name: input.Name, Scope: input.Scope, Owner: input.Owner,
		RequestsPerMinute: input.RequestsPerMinute, CreatedAt: s.now().UTC().Truncate(time.Second),
	}
	var expires sql.NullInt64
	if !input.ExpiresAt.IsZero() {
		expires = sql.NullInt64{Int64: input.ExpiresAt.Unix(), Valid: true}
		key.ExpiresAt = unix(expires)
	}
	// The public ID selects one candidate. Only the digest verifies the secret.
	secret := key.ID + "." + hex.EncodeToString(buf[16:])
	digest := sha256.Sum256([]byte(secret))
	_, err := s.db.ExecContext(ctx, `INSERT INTO api_keys (id,name,scope,digest,owner,created_at,expires_at,requests_per_minute)
		VALUES (?,?,?,?,?,?,?,?)`,
		key.ID, key.Name, key.Scope, digest[:], key.Owner, key.CreatedAt.Unix(), expires, key.RequestsPerMinute)
	if err != nil {
		return Key{}, "", err
	}
	return key, secret, nil
}

// Authenticate checks the current table on every request, so that revocation and expiry are
// immediate. The owner key has no ID, limit or expiry. It returns no scope if the secret is
// not valid.
func (s *Store) Authenticate(ctx context.Context, secret string) (Key, error) {
	digest := sha256.Sum256([]byte(secret))
	if subtle.ConstantTimeCompare(digest[:], s.owner[:]) == 1 {
		return Key{Scope: Admin}, nil
	}
	id, _, ok := strings.Cut(secret, ".")
	if !ok || len(id) != 32 {
		return Key{}, nil
	}
	var stored []byte
	key, err := scanKey(s.db.QueryRowContext(ctx, "SELECT "+keyColumns+`,digest FROM api_keys
		WHERE id=? AND revoked_at IS NULL AND (expires_at IS NULL OR expires_at>?)`, id, s.now().Unix()), &stored)
	if errors.Is(err, sql.ErrNoRows) {
		return Key{}, nil
	}
	if err != nil {
		return Key{}, err
	}
	if subtle.ConstantTimeCompare(digest[:], stored) != 1 {
		return Key{}, nil
	}
	return key, nil
}

const keyColumns = "id,name,scope,owner,requests_per_minute,expires_at,created_at,last_used_at,revoked_at"

// scanKey reads keyColumns, followed by any other columns.
func scanKey(row interface{ Scan(...any) error }, more ...any) (Key, error) {
	var key Key
	var expires, created, used, revoked sql.NullInt64
	err := row.Scan(append([]any{&key.ID, &key.Name, &key.Scope, &key.Owner, &key.RequestsPerMinute, &expires, &created, &used, &revoked}, more...)...)
	key.ExpiresAt = unix(expires)
	key.CreatedAt, key.LastUsedAt, key.RevokedAt = unix(created), unix(used), unix(revoked)
	return key, err
}

func unix(seconds sql.NullInt64) time.Time {
	if !seconds.Valid {
		return time.Time{}
	}
	return time.Unix(seconds.Int64, 0).UTC()
}

// List returns the keys that are not revoked, also the expired ones, in creation order.
func (s *Store) List(ctx context.Context) ([]Key, error) {
	rows, err := s.db.QueryContext(ctx, "SELECT "+keyColumns+" FROM api_keys WHERE revoked_at IS NULL ORDER BY rowid")
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []Key{}
	for rows.Next() {
		key, err := scanKey(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, key)
	}
	return out, rows.Err()
}

// Revoke disables a key for good. The key stays, without its digest, for its usage.
func (s *Store) Revoke(ctx context.Context, id string) error {
	_, err := s.db.ExecContext(ctx, "UPDATE api_keys SET revoked_at=?, digest=x'' WHERE id=? AND revoked_at IS NULL", s.now().Unix(), id)
	s.limiter.forget(id)
	return err
}
