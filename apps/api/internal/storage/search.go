package storage

import (
	"context"
	"database/sql"
	"database/sql/driver"
	"errors"
	"fmt"
	"strings"
	"unicode"
	"unicode/utf8"

	"golang.org/x/text/unicode/norm"
	"modernc.org/sqlite"
)

var (
	ErrInvalidSearch = errors.New("search text without words, or with too many")
	// ErrNoIndex means that version 0.1.0 loaded the registry, without an index of names.
	ErrNoIndex = errors.New("the registry has no index of names")
)

const (
	maxWords = 10
	// Shorter words match only whole words: half of the registry starts with "a" or
	// "m" somewhere in the name, and reading those entries takes seconds.
	minPrefix = 3

	// The ID of an entry is its RUC, so that matches come in RUC order. The index keeps
	// neither the names, which are in taxpayers, nor the position of each word.
	namesSchema = `CREATE VIRTUAL TABLE names USING fts5(name, content='', columnsize=0,
		detail=none, tokenize='unicode61 remove_diacritics 2')`
	// SQLite writes the index in parts of this size, in bytes. Larger ones are faster.
	namesBuffer = `INSERT INTO names(names, rank) VALUES ('hashsize', 8388608)`
	namesFill   = `INSERT INTO names(rowid, name)
		SELECT CAST(ruc AS INTEGER) AS id, search_words(name) FROM taxpayers ORDER BY id`
)

func init() {
	// The driver only registers functions for the whole process.
	sqlite.MustRegisterDeterministicScalarFunction("search_words", 1,
		func(_ *sqlite.FunctionContext, args []driver.Value) (driver.Value, error) {
			name, ok := args[0].(string)
			if !ok {
				return nil, errors.New("search_words needs a text")
			}
			return strings.Join(words(name), " "), nil
		})
}

func buildNames(ctx context.Context, conn *sql.Conn) error {
	for _, statement := range []string{namesSchema, namesBuffer, namesFill} {
		if _, err := conn.ExecContext(ctx, statement); err != nil {
			return fmt.Errorf("index names: %w", err)
		}
	}
	return nil
}

func hasNames(ctx context.Context, db *sql.DB) (found bool, err error) {
	err = db.QueryRowContext(ctx, "SELECT EXISTS (SELECT 1 FROM sqlite_master WHERE name = 'names')").Scan(&found)
	return found, err
}

// words splits a name or a search into the words of the index. It joins initials,
// because the registry has "S.A.C.", "S A C" and "SAC" for the same thing. SQLite then
// ignores case and accents.
func words(text string) []string {
	fields := strings.FieldsFunc(text, func(r rune) bool {
		// The registry only has Latin letters. SQLite may not know newer ones.
		return r > 0x24f || !unicode.IsLetter(r) && !unicode.IsNumber(r)
	})
	out := fields[:0]
	initials := false // whether the last word is made of them
	for _, field := range fields {
		r, size := utf8.DecodeRuneInString(field)
		single := size == len(field) && unicode.IsLetter(r)
		if single && initials {
			out[len(out)-1] += field
			continue
		}
		out = append(out, field)
		initials = single
	}
	return out
}

// matchQuery returns the FTS5 query for the names that have every word of the text.
func matchQuery(search string) (string, error) {
	// An accent may come as a character of its own.
	list := words(norm.NFC.String(search))
	if len(list) == 0 || len(list) > maxWords {
		return "", ErrInvalidSearch
	}
	for i, word := range list {
		// Without quotes, words such as OR would be operators.
		list[i] = `"` + word + `"`
		if utf8.RuneCountInString(word) >= minPrefix {
			list[i] += "*"
		}
	}
	return strings.Join(list, " "), nil
}
