package sync

import (
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"time"

	"github.com/SebastianUrdaneguiBisalaya/padron-ruc-sunat/apps/api/internal/download"
)

// Status is the stage or the outcome of a sync.
type Status string

const (
	StatusRunning   Status = "running"
	StatusSucceeded Status = "succeeded"
	// StatusUnchanged means that SUNAT had not published a new file.
	StatusUnchanged Status = "unchanged"
	StatusFailed    Status = "failed"
)

// State describes one sync.
type State struct {
	Status    Status    `json:"status"`
	StartedAt time.Time `json:"started_at"`
	// FinishedAt is nil while the sync is running.
	FinishedAt *time.Time `json:"finished_at"`
	// RowsLoaded is 0 unless this sync replaced the data.
	RowsLoaded   int `json:"rows_loaded"`
	RowsRejected int `json:"rows_rejected"`
	// Error is empty unless the sync failed.
	Error string `json:"error,omitempty"`
}

func (s *State) finish(status Status, err error) {
	now := time.Now().UTC()
	s.Status = status
	s.FinishedAt = &now
	if err != nil {
		s.Error = err.Error()
	}
}

// savedState is the content of the state file.
type savedState struct {
	Last *State `json:"last"`
	// Version is the file the live data comes from, not the last one downloaded.
	Version download.Version `json:"version"`
}

func readState(path string) (savedState, error) {
	content, err := os.ReadFile(path)
	if errors.Is(err, os.ErrNotExist) {
		return savedState{}, nil
	}
	if err != nil {
		return savedState{}, err
	}
	var saved savedState
	if err := json.Unmarshal(content, &saved); err != nil {
		return savedState{}, fmt.Errorf("decode %s: %w", path, err)
	}
	return saved, nil
}

// writeState replaces the file at once, so a crash cannot leave half of it.
func writeState(path string, saved savedState) error {
	content, err := json.MarshalIndent(saved, "", "  ")
	if err != nil {
		return err
	}
	next := path + ".tmp"
	if err := os.WriteFile(next, content, 0o600); err != nil {
		return err
	}
	return os.Rename(next, path)
}
