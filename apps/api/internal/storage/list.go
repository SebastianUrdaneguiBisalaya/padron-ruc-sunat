package storage

import (
	"context"
	"database/sql"
	"errors"
	"fmt"

	"github.com/SebastianUrdaneguiBisalaya/peru-ruc-lookup/apps/api/internal/padron"
)

// Page is part of the registry in ascending RUC order.
type Page struct {
	Items []padron.Taxpayer
	// Total counts the whole registry that Items comes from.
	Total int
}

// List returns up to limit taxpayers whose RUC is greater than after, skipping the
// first offset. SQLite walks every skipped row, while after goes straight to its
// place. It returns ErrNoData before the first load.
func (s *Store) List(ctx context.Context, limit, offset int, after string) (page Page, err error) {
	conn, total, err := s.snapshot(ctx)
	if err != nil {
		return Page{}, err
	}
	defer func() { err = errors.Join(err, conn.Close()) }()
	page = Page{Items: []padron.Taxpayer{}, Total: total}
	if offset >= total {
		return page, nil
	}
	rows, err := conn.QueryContext(ctx,
		"SELECT "+columns+" FROM taxpayers WHERE ruc > ? ORDER BY ruc LIMIT ? OFFSET ?", after, limit, offset)
	if err != nil {
		return Page{}, fmt.Errorf("list taxpayers: %w", err)
	}
	defer rows.Close()
	for rows.Next() {
		t, err := scan(rows)
		if err != nil {
			return Page{}, fmt.Errorf("list taxpayers: %w", err)
		}
		page.Items = append(page.Items, t)
	}
	if err := rows.Err(); err != nil {
		return Page{}, fmt.Errorf("list taxpayers: %w", err)
	}
	return page, nil
}

// snapshot returns a connection to the live registry and its total. The connection
// keeps its file open, so it reads the same registry after a load replaces it. A slow
// query can then run without mu, which would hold back the load and, behind it, every
// lookup.
func (s *Store) snapshot(ctx context.Context) (*sql.Conn, int, error) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	if err := s.ready(ctx); err != nil {
		return nil, 0, err
	}
	conn, err := s.live.Conn(ctx)
	if err != nil {
		return nil, 0, fmt.Errorf("open snapshot: %w", err)
	}
	return conn, s.total, nil
}
