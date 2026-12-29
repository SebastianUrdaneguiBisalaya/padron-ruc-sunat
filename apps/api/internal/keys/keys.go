// Package keys authenticates API keys independently of registry snapshots.
package keys

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"database/sql"
	"encoding/hex"
	"errors"
	"net/url"
	"path/filepath"
	"strings"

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
	ID    string `json:"id"`
	Name  string `json:"name"`
	Scope Scope  `json:"scope"`
}

type Store struct {
	db    *sql.DB
	owner [sha256.Size]byte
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
	_, err = db.ExecContext(ctx, `CREATE TABLE IF NOT EXISTS api_keys (
		id TEXT PRIMARY KEY NOT NULL, name TEXT NOT NULL,
		scope TEXT NOT NULL CHECK(scope IN ('read','write')),
		digest BLOB NOT NULL
	)`)
	if err != nil {
		db.Close()
		return nil, err
	}
	return &Store{db: db, owner: sha256.Sum256([]byte(owner))}, nil
}

func (s *Store) Close() error { return s.db.Close() }

func (s *Store) Create(ctx context.Context, name string, scope Scope) (Key, string, error) {
	var buf [48]byte
	if _, err := rand.Read(buf[:]); err != nil {
		return Key{}, "", err
	}
	key := Key{ID: hex.EncodeToString(buf[:16]), Name: name, Scope: scope}
	// The public ID selects one candidate. Only the digest verifies the secret.
	secret := key.ID + "." + hex.EncodeToString(buf[16:])
	digest := sha256.Sum256([]byte(secret))
	_, err := s.db.ExecContext(ctx, "INSERT INTO api_keys (id,name,scope,digest) VALUES (?,?,?,?)", key.ID, name, scope, digest[:])
	if err != nil {
		return Key{}, "", err
	}
	return key, secret, nil
}

// Authenticate checks the current table on every request so revocation is immediate.
func (s *Store) Authenticate(ctx context.Context, secret string) (Scope, error) {
	digest := sha256.Sum256([]byte(secret))
	if subtle.ConstantTimeCompare(digest[:], s.owner[:]) == 1 {
		return Admin, nil
	}
	id, _, ok := strings.Cut(secret, ".")
	if !ok || len(id) != 32 {
		return "", nil
	}
	var scope Scope
	var stored []byte
	err := s.db.QueryRowContext(ctx, "SELECT scope,digest FROM api_keys WHERE id=?", id).Scan(&scope, &stored)
	if errors.Is(err, sql.ErrNoRows) {
		return "", nil
	}
	if err != nil {
		return "", err
	}
	if subtle.ConstantTimeCompare(digest[:], stored) != 1 {
		return "", nil
	}
	return scope, nil
}

func (s *Store) List(ctx context.Context) ([]Key, error) {
	rows, err := s.db.QueryContext(ctx, "SELECT id,name,scope FROM api_keys ORDER BY rowid")
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []Key{}
	for rows.Next() {
		var key Key
		if err := rows.Scan(&key.ID, &key.Name, &key.Scope); err != nil {
			return nil, err
		}
		out = append(out, key)
	}
	return out, rows.Err()
}

func (s *Store) Revoke(ctx context.Context, id string) error {
	_, err := s.db.ExecContext(ctx, "DELETE FROM api_keys WHERE id=?", id)
	return err
}
