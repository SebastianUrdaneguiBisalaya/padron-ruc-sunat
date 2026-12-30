package storage

import (
	"database/sql"
	"errors"
	"path/filepath"
	"strings"
	"testing"

	"github.com/SebastianUrdaneguiBisalaya/peru-ruc-lookup/apps/api/internal/padron"
)

func numbered(name string, rucs ...string) func(func(padron.Taxpayer) error) error {
	var records []padron.Taxpayer
	for _, ruc := range rucs {
		records = append(records, padron.Taxpayer{RUC: ruc, Name: name, Status: "ACTIVE"})
	}
	return rows(records...)
}

func rucs(page Page) string {
	var out []string
	for _, t := range page.Items {
		out = append(out, t.RUC[10:])
	}
	return strings.Join(out, "")
}

func TestList(t *testing.T) {
	ctx := t.Context()
	s := openStore(t, filepath.Join(t.TempDir(), "live.db"))
	if _, err := s.List(ctx, Query{Limit: 1}); !errors.Is(err, ErrNoData) {
		t.Fatal(err)
	}
	// The source is not sorted.
	if err := s.Load(ctx, numbered("Example", "00000000003", "00000000001", "00000000005", "00000000002", "00000000004")); err != nil {
		t.Fatal(err)
	}
	for _, tt := range []struct {
		limit, offset int
		after, want   string
	}{
		{2, 0, "", "12"},
		{2, 2, "", "34"},
		{2, 4, "", "5"},
		{2, 5, "", ""},
		{2, 1 << 60, "", ""},
		{9, 0, "", "12345"},
		{2, 0, "00000000002", "34"},
		{2, 0, "00000000000", "12"},
		{2, 0, "00000000005", ""},
	} {
		page, err := s.List(ctx, Query{Limit: tt.limit, Offset: tt.offset, After: tt.after})
		if err != nil || page.Items == nil || rucs(page) != tt.want || page.Total != 5 {
			t.Errorf("%+v: %+v, %v", tt, page, err)
		}
	}
}

func TestTotalAfterRestart(t *testing.T) {
	ctx := t.Context()
	path := filepath.Join(t.TempDir(), "live.db")
	s := openStore(t, path)
	for _, total := range []int{3, 2} {
		if err := s.Load(ctx, numbered("Example", []string{"00000000001", "00000000002", "00000000003"}[:total]...)); err != nil {
			t.Fatal(err)
		}
		if page, err := s.List(ctx, Query{Limit: 1}); err != nil || page.Total != total {
			t.Fatalf("total = %d, %v, want %d", page.Total, err, total)
		}
	}
	for _, saved := range []bool{true, false} {
		if err := s.Close(); err != nil {
			t.Fatal(err)
		}
		if !saved { // as version 0.1.0 leaves the file
			db, err := sql.Open("sqlite", uri(path))
			if err != nil {
				t.Fatal(err)
			}
			_, err = db.ExecContext(ctx, "PRAGMA user_version = 0")
			if err := errors.Join(err, db.Close()); err != nil {
				t.Fatal(err)
			}
		}
		s = openStore(t, path)
		if page, err := s.List(ctx, Query{Limit: 1}); err != nil || page.Total != 2 {
			t.Fatalf("saved %t: total = %d, %v", saved, page.Total, err)
		}
	}
}

func TestListDuringReplacement(t *testing.T) {
	ctx := t.Context()
	s := openStore(t, filepath.Join(t.TempDir(), "live.db"))
	if err := s.Load(ctx, numbered("Old", "00000000001", "00000000002")); err != nil {
		t.Fatal(err)
	}
	conn, total, err := s.snapshot(ctx, false)
	if err != nil {
		t.Fatal(err)
	}
	defer conn.Close()
	// The load would wait forever if the open snapshot held it back.
	if err := s.Load(ctx, numbered("New", "00000000001", "00000000002", "00000000003")); err != nil {
		t.Fatal(err)
	}
	var names string
	var count int
	if err := conn.QueryRowContext(ctx, "SELECT group_concat(DISTINCT name), count(*) FROM taxpayers").Scan(&names, &count); err != nil || names != "Old" || count != 2 || total != 2 {
		t.Errorf("snapshot = %s, %d rows, total %d, %v", names, count, total, err)
	}
	page, err := s.List(ctx, Query{Limit: 9})
	if err != nil || len(page.Items) != 3 || page.Total != 3 || page.Items[0].Name != "New" {
		t.Errorf("after the load: %+v, %v", page, err)
	}
}
