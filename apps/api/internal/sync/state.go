package sync

import (
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"os"
	"time"

	"github.com/SebastianUrdaneguiBisalaya/peru-ruc-lookup/apps/api/internal/download"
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

// Stage is what a running sync is doing.
type Stage string

const (
	StageDownloading Stage = "downloading"
	StageVerifying   Stage = "verifying"
	StageLoading     Stage = "loading"
	// StageIndexing also covers the switch to the new data.
	StageIndexing Stage = "indexing"
)

// Progress is how far a running sync has got.
type Progress struct {
	Stage Stage
	// Percent is that of the stage, or nil when it cannot be measured.
	Percent *float64
	// BytesReceived goes back if the download has to start again.
	BytesReceived int64
	// BytesTotal is 0 while the size of the file is unknown.
	BytesTotal int64
	// RowsLoaded counts rows that lookups do not see yet.
	RowsLoaded   int
	RowsRejected int
}

// percent rounds down to one decimal, so that only a finished stage is at 100.
func percent(done, total int64) *float64 {
	if total <= 0 {
		return nil
	}
	p := min(math.Floor(float64(done)/float64(total)*1000)/10, 100)
	return &p
}

// Actor identifies the trigger without retaining key secrets.
type Actor struct {
	Source   string `json:"source"`
	Identity string `json:"identity,omitempty"`
	Name     string `json:"name,omitempty"`
}

type State struct {
	Actor     Actor     `json:"actor"`
	Status    Status    `json:"status"`
	StartedAt time.Time `json:"started_at"`
	// FinishedAt is nil while the sync is running.
	FinishedAt *time.Time `json:"finished_at"`
	// RowsLoaded is 0 unless this sync replaced the data.
	RowsLoaded   int `json:"rows_loaded"`
	RowsRejected int `json:"rows_rejected"`
	// Error is empty unless the sync failed.
	Error string `json:"error,omitempty"`
	// Progress is nil unless the sync is running. It is never modified, only
	// replaced, and is not kept on disk.
	Progress *Progress `json:"-"`
}

func (s *State) finish(status Status, err error) {
	now := time.Now().UTC()
	s.Status = status
	s.FinishedAt = &now
	s.Progress = nil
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
