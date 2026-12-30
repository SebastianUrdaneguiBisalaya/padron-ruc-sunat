package sync

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"net/url"
	"path/filepath"
	"time"

	_ "modernc.org/sqlite"
)

// Journal survives replacement of the registry. The primary key also orders runs.
type Journal struct{ db *sql.DB }

func (j *Job) OpenJournal(ctx context.Context, path string) (*Journal, error) {
	path, err := filepath.Abs(path + ".sync.db")
	if err != nil {
		return nil, err
	}
	uri := url.URL{Scheme: "file", Path: path}
	db, err := sql.Open("sqlite", uri.String())
	if err != nil {
		return nil, err
	}
	db.SetMaxOpenConns(1)
	journal := &Journal{db}
	if err := journal.init(ctx, j.saved.Last); err != nil {
		db.Close()
		return nil, fmt.Errorf("initialize sync journal: %w", err)
	}
	j.journal = journal
	return journal, nil
}

func (h *Journal) Close() error { return h.db.Close() }

func (h *Journal) init(ctx context.Context, last *State) error {
	_, err := h.db.ExecContext(ctx, `CREATE TABLE IF NOT EXISTS runs(start INTEGER PRIMARY KEY, state TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS schedule(id INTEGER PRIMARY KEY CHECK(id=1),expression TEXT NOT NULL,timezone TEXT NOT NULL);`)
	if err != nil {
		return err
	}
	// A crash may fall between writing the latest state and finishing its row.
	if last != nil && last.Status != StatusRunning {
		data, err := json.Marshal(last)
		if err != nil {
			return err
		}
		if _, err = h.db.ExecContext(ctx, "UPDATE runs SET state=? WHERE start=?", string(data), last.StartedAt.UnixMicro()); err != nil {
			return err
		}
	}
	_, err = h.db.ExecContext(ctx, `UPDATE runs SET state=json_set(state,'$.status','failed','$.error',?,'$.finished_at',?) WHERE json_extract(state,'$.status')='running'`, errInterrupted.Error(), time.Now().UTC().Format(time.RFC3339Nano))
	return err
}

func (h *Journal) record(ctx context.Context, state State) error {
	data, err := json.Marshal(state)
	if err != nil {
		return err
	}
	_, err = h.db.ExecContext(ctx, "INSERT OR REPLACE INTO runs(start,state) VALUES(?,?)", state.StartedAt.UnixMicro(), string(data))
	return err
}

// History uses an inclusive lower bound and an exclusive upper bound.
func (h *Journal) History(ctx context.Context, from, to time.Time, limit, offset int) ([]State, int, error) {
	tx, err := h.db.BeginTx(ctx, nil)
	if err != nil {
		return nil, 0, err
	}
	defer tx.Rollback()
	var total int
	const filter = " FROM runs WHERE start>=? AND start<?"
	if err = tx.QueryRowContext(ctx, "SELECT count(*)"+filter, from.UnixMicro(), to.UnixMicro()).Scan(&total); err != nil {
		return nil, 0, err
	}
	rows, err := tx.QueryContext(ctx, "SELECT state"+filter+" ORDER BY start DESC LIMIT ? OFFSET ?", from.UnixMicro(), to.UnixMicro(), limit, offset)
	if err != nil {
		return nil, 0, err
	}
	defer rows.Close()
	var states []State
	for rows.Next() {
		var data string
		var state State
		if err := rows.Scan(&data); err != nil {
			return nil, 0, err
		}
		if err := json.Unmarshal([]byte(data), &state); err != nil {
			return nil, 0, err
		}
		states = append(states, state)
	}
	return states, total, rows.Err()
}

func (h *Journal) override(ctx context.Context) (string, string, error) {
	var spec, zone string
	err := h.db.QueryRowContext(ctx, "SELECT expression,timezone FROM schedule WHERE id=1").Scan(&spec, &zone)
	if errors.Is(err, sql.ErrNoRows) {
		err = nil
	}
	return spec, zone, err
}
