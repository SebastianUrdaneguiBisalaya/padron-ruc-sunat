package httpapi

import (
	"context"
	"errors"
	"net/http"
	"time"

	"github.com/SebastianUrdaneguiBisalaya/padron-ruc-sunat/apps/api/internal/sync"
)

// Syncs starts syncs in the background and reports the last one.
type Syncs interface {
	// Start returns sync.ErrRunning while a sync is running, whoever started it,
	// and context.Canceled when the API is stopping.
	Start() (sync.State, error)
	Last() (sync.State, bool)
}

type syncBody struct {
	Status       sync.Status `json:"status"`
	StartedAt    time.Time   `json:"started_at"`
	FinishedAt   *time.Time  `json:"finished_at"`
	RowsLoaded   int         `json:"rows_loaded"`
	RowsRejected int         `json:"rows_rejected"`
	Error        *string     `json:"error"`
}

func newSyncBody(state sync.State) syncBody {
	body := syncBody{
		Status:       state.Status,
		StartedAt:    state.StartedAt,
		FinishedAt:   state.FinishedAt,
		RowsLoaded:   state.RowsLoaded,
		RowsRejected: state.RowsRejected,
	}
	if state.Error != "" {
		body.Error = &state.Error
	}
	return body
}

func (a api) startSync(w http.ResponseWriter, r *http.Request) {
	state, err := a.syncs.Start()
	switch {
	case errors.Is(err, sync.ErrRunning):
		writeError(w, http.StatusConflict, "sync_running", "A sync is already running.")
	case errors.Is(err, context.Canceled):
		writeError(w, http.StatusServiceUnavailable, "shutting_down", "The API is shutting down.")
	case err != nil:
		internalError(w, r, err)
	default:
		w.Header().Set("Location", "/v1/syncs/latest")
		writeJSON(w, http.StatusAccepted, newSyncBody(state))
	}
}

func (a api) latestSync(w http.ResponseWriter, _ *http.Request) {
	state, ok := a.syncs.Last()
	if !ok {
		writeError(w, http.StatusNotFound, "sync_not_found", "No sync has run yet.")
		return
	}
	writeJSON(w, http.StatusOK, newSyncBody(state))
}
