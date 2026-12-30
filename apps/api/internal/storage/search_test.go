package storage

import (
	"database/sql"
	"errors"
	"fmt"
	"path/filepath"
	"slices"
	"strings"
	"testing"

	"github.com/SebastianUrdaneguiBisalaya/peru-ruc-lookup/apps/api/internal/padron"
)

// named returns taxpayers in descending RUC order, unlike the results.
func named(names ...string) func(func(padron.Taxpayer) error) error {
	var records []padron.Taxpayer
	for i, name := range slices.Backward(names) {
		records = append(records, padron.Taxpayer{RUC: fmt.Sprintf("%011d", i), Name: name, Status: "ACTIVE"})
	}
	return rows(records...)
}

func TestSearch(t *testing.T) {
	ctx := t.Context()
	s := openStore(t, filepath.Join(t.TempDir(), "live.db"))
	if _, err := s.List(ctx, Query{Limit: 1, Search: "a"}); !errors.Is(err, ErrNoData) {
		t.Fatal(err)
	}
	if err := s.Load(ctx, named(
		"PEÑA GARCÍA JOSÉ",                 // 0
		"GARCIA LOPEZ MARIA",               // 1
		"GARCIA PENA S.A.C.",               // 2
		"GARCIA-HERMANOS S A C",            // 3
		"GARCIA SAC",                       // 4
		"LIBRERIA OR NEAR EMPRESA E.I.R.L", // 5
		`"EL 24" & M/G DE LA CRUZ`,         // 6
	)); err != nil {
		t.Fatal(err)
	}
	for _, tt := range []struct {
		search        string
		limit, offset int
		after, want   string
		total         int
	}{
		{"garcia", 9, 0, "", "01234", 5},
		{"García", 9, 0, "", "01234", 5},
		{"Garci\u0301a", 9, 0, "", "01234", 5},
		{"gar", 9, 0, "", "01234", 5},
		{"ga", 9, 0, "", "", 0}, // too short for a prefix
		{"arcia", 9, 0, "", "", 0},
		{"pena garcia", 9, 0, "", "02", 2},
		{"PEÑ", 9, 0, "", "02", 2},
		{"garcia sac", 9, 0, "", "234", 3},
		{"garcia s.a.c.", 9, 0, "", "234", 3},
		{"garcia S. A. C", 9, 0, "", "234", 3},
		{"eirl", 9, 0, "", "5", 1},
		{"or", 9, 0, "", "5", 1},
		{"NEAR(libreria", 9, 0, "", "5", 1},
		{"garcia OR libreria", 9, 0, "", "", 0},
		{"garcia NOT sac", 9, 0, "", "", 0},
		{`"garcia" * ^ -sac name:`, 9, 0, "", "", 0},
		{`"garcia" * ^ -sac + ( {`, 9, 0, "", "234", 3},
		{"24 de cruz", 9, 0, "", "6", 1},
		{"m g", 9, 0, "", "6", 1},
		{"garcia", 2, 0, "", "01", 5},
		{"garcia", 2, 2, "", "23", 5},
		{"garcia", 2, 4, "", "4", 5},
		{"garcia", 2, 5, "", "", 5},
		{"garcia", 5, 0, "", "01234", 5},
		{"garcia", 2, 0, "00000000001", "23", 5},
		{"garcia", 2, 0, "00000000004", "", 5},
	} {
		page, err := s.List(ctx, Query{tt.limit, tt.offset, tt.after, tt.search})
		if err != nil || page.Items == nil || rucs(page) != tt.want || page.Total != tt.total {
			t.Errorf("%+v: %q, total %d, %v", tt, rucs(page), page.Total, err)
		}
	}
	for _, search := range []string{" ", `"*"`, "...", "漢字", strings.Repeat("word ", 11)} {
		if _, err := s.List(ctx, Query{Limit: 9, Search: search}); !errors.Is(err, ErrInvalidSearch) {
			t.Errorf("%q: %v", search, err)
		}
	}
}

func TestSearchManyMatches(t *testing.T) {
	ctx := t.Context()
	s := openStore(t, filepath.Join(t.TempDir(), "live.db"))
	names := slices.Repeat([]string{"MANY MATCHES", "MANY"}, minMatches)
	if err := s.Load(ctx, named(names...)); err != nil {
		t.Fatal(err)
	}
	for _, tt := range []struct {
		q            Query
		first, count int
		total        int
	}{
		{Query{Limit: 2, Search: "matches"}, 0, 2, minMatches},
		{Query{Limit: 2, Offset: minMatches - 1, Search: "matches"}, 2*minMatches - 2, 1, minMatches},
		{Query{Limit: 2, Search: "many"}, 0, 2, 2 * minMatches},
		{Query{Limit: 2, Offset: 1500, Search: "many"}, 1500, 2, 2 * minMatches},
		{Query{Limit: 2, After: "00000001500", Search: "many"}, 1501, 2, 2 * minMatches},
	} {
		page, err := s.List(ctx, tt.q)
		if err != nil || page.Total != tt.total || len(page.Items) != tt.count || page.Items[0].RUC != fmt.Sprintf("%011d", tt.first) {
			t.Errorf("%+v: %+v, %v", tt.q, page, err)
		}
	}
}

// Each word has to be a single one for SQLite too: FTS5 rejects a quoted text that it
// splits, because the index does not keep positions.
func TestSearchCharacters(t *testing.T) {
	ctx := t.Context()
	s := openStore(t, filepath.Join(t.TempDir(), "live.db"))
	var names []string
	for r := rune(' '); r < 0x260; r++ {
		names = append(names, "AB"+string(r)+"CD")
	}
	if err := s.Load(ctx, named(names...)); err != nil {
		t.Fatal(err)
	}
	for i, name := range names {
		page, err := s.List(ctx, Query{Limit: len(names), Search: name})
		if err != nil || !slices.ContainsFunc(page.Items, func(row padron.Taxpayer) bool { return row.Name == name }) {
			t.Errorf("%q (%U) is not found: %v", name, ' '+rune(i), err)
		}
	}
}

func TestRegistryWithoutNames(t *testing.T) {
	ctx := t.Context()
	path := filepath.Join(t.TempDir(), "live.db")
	s := openStore(t, path)
	if s.Complete() {
		t.Error("an empty store is complete")
	}
	if err := s.Load(ctx, rows(taxpayer("Old"))); err != nil {
		t.Fatal(err)
	}
	if err := s.Close(); err != nil {
		t.Fatal(err)
	}
	// As version 0.1.0 leaves the file.
	db, err := sql.Open("sqlite", uri(path))
	if err != nil {
		t.Fatal(err)
	}
	_, err = db.ExecContext(ctx, "DROP TABLE names; PRAGMA user_version = 0")
	if err := errors.Join(err, db.Close()); err != nil {
		t.Fatal(err)
	}

	s = openStore(t, path)
	checkLookup(t, s, taxpayer("Old"))
	if page, err := s.List(ctx, Query{Limit: 1}); err != nil || page.Total != 1 {
		t.Errorf("list: %+v, %v", page, err)
	}
	if _, err := s.List(ctx, Query{Limit: 1, Search: "old"}); !errors.Is(err, ErrNoIndex) || s.Complete() {
		t.Errorf("search: %v, complete %t", err, s.Complete())
	}
	if err := s.Load(ctx, rows(taxpayer("New"))); err != nil {
		t.Fatal(err)
	}
	if page, err := s.List(ctx, Query{Limit: 1, Search: "new"}); err != nil || page.Total != 1 || !s.Complete() {
		t.Errorf("after the load: %+v, %v, complete %t", page, err, s.Complete())
	}
	if err := s.Close(); err != nil {
		t.Fatal(err)
	}
	if s = openStore(t, path); !s.Complete() {
		t.Error("the index is lost after a restart")
	}
}
