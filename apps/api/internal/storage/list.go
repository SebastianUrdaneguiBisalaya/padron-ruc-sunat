package storage

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"strconv"

	"github.com/SebastianUrdaneguiBisalaya/peru-ruc-lookup/apps/api/internal/padron"
)

// Page is part of the registry in ascending RUC order.
type Page struct {
	Items []padron.Taxpayer
	// Total counts the matches in the registry that Items comes from, or all of it.
	Total int
}

// Query selects a page. SQLite walks every taxpayer skipped by Offset, while After goes
// straight to its place.
type Query struct {
	Limit, Offset int
	// After, if not empty, leaves only greater RUCs.
	After string
	// Search, if not empty, leaves only the names with all its words.
	Search string
}

const (
	listQuery   = "SELECT " + columns + " FROM taxpayers WHERE ruc > ? ORDER BY ruc LIMIT ? OFFSET ?"
	searchQuery = "SELECT rowid FROM names WHERE names MATCH ? AND rowid > ? ORDER BY rowid LIMIT ? OFFSET ?"

	// Finding the first match takes most of the time of a search, and counting all of
	// them takes as long again. Reading a few more than the page often avoids it.
	minMatches = 1000
)

// List returns a page of the registry. It returns ErrNoData before the first load, and
// ErrInvalidSearch or ErrNoIndex if it cannot search.
func (s *Store) List(ctx context.Context, q Query) (page Page, err error) {
	var match string
	if q.Search != "" {
		if match, err = matchQuery(q.Search); err != nil {
			return Page{}, err
		}
	}
	conn, total, err := s.snapshot(ctx, match != "")
	if err != nil {
		return Page{}, err
	}
	defer func() { err = errors.Join(err, conn.Close()) }()
	if match != "" {
		return search(ctx, conn, match, q)
	}
	page = Page{Items: []padron.Taxpayer{}, Total: total}
	if q.Offset < total {
		page.Items, err = read(ctx, conn, listQuery, q.After, q.Limit, q.Offset)
	}
	return page, err
}

func search(ctx context.Context, conn *sql.Conn, match string, q Query) (Page, error) {
	after := int64(-1)
	if q.After != "" {
		var err error
		if after, err = strconv.ParseInt(q.After, 10, 64); err != nil {
			return Page{}, fmt.Errorf("search taxpayers: %w", err)
		}
	}
	limit := max(q.Limit, minMatches)
	rucs, err := matches(ctx, conn, match, after, limit, q.Offset)
	if err != nil {
		return Page{}, fmt.Errorf("search taxpayers: %w", err)
	}
	page := Page{Items: []padron.Taxpayer{}, Total: q.Offset + len(rucs)}
	if q.After != "" || len(rucs) == limit || (len(rucs) == 0 && q.Offset > 0) {
		err := conn.QueryRowContext(ctx, "SELECT count(*) FROM names WHERE names MATCH ?", match).Scan(&page.Total)
		if err != nil {
			return Page{}, fmt.Errorf("count matches: %w", err)
		}
	}
	if len(rucs) > 0 {
		rucs = rucs[:min(len(rucs), q.Limit)]
		page.Items, err = read(ctx, conn, manyQuery(len(rucs))+" ORDER BY ruc", rucs...)
	}
	return page, err
}

// matches returns the RUCs of a search in ascending order, as arguments of a query.
func matches(ctx context.Context, conn *sql.Conn, match string, after int64, limit, offset int) ([]any, error) {
	rows, err := conn.QueryContext(ctx, searchQuery, match, after, limit, offset)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var rucs []any
	for rows.Next() {
		var id int64
		if err := rows.Scan(&id); err != nil {
			return nil, err
		}
		rucs = append(rucs, fmt.Sprintf("%011d", id))
	}
	return rucs, rows.Err()
}

func read(ctx context.Context, conn *sql.Conn, query string, args ...any) ([]padron.Taxpayer, error) {
	rows, err := conn.QueryContext(ctx, query, args...)
	if err != nil {
		return nil, fmt.Errorf("list taxpayers: %w", err)
	}
	defer rows.Close()
	items := []padron.Taxpayer{}
	for rows.Next() {
		t, err := scan(rows)
		if err != nil {
			return nil, fmt.Errorf("list taxpayers: %w", err)
		}
		items = append(items, t)
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("list taxpayers: %w", err)
	}
	return items, nil
}

// snapshot returns a connection to the live registry and its total. The connection
// keeps its file open, so it reads the same registry after a load replaces it. A slow
// query can then run without mu, which would hold back the load and, behind it, every
// lookup.
func (s *Store) snapshot(ctx context.Context, names bool) (*sql.Conn, int, error) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	if err := s.ready(ctx); err != nil {
		return nil, 0, err
	}
	if names && !s.names {
		return nil, 0, ErrNoIndex
	}
	conn, err := s.live.Conn(ctx)
	if err != nil {
		return nil, 0, fmt.Errorf("open snapshot: %w", err)
	}
	return conn, s.total, nil
}
