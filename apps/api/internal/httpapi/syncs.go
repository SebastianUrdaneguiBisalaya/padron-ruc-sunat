package httpapi

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"time"

	"github.com/SebastianUrdaneguiBisalaya/padron-ruc-sunat/apps/api/internal/sync"
)

const (
	eventInterval = time.Second
	// eventTimeout drops a client that has stopped reading.
	eventTimeout = 10 * time.Second
)

// Syncs starts syncs in the background and reports the last one.
type Syncs interface {
	// Start returns sync.ErrRunning while a sync is running, whoever started it,
	// and context.Canceled when the API is stopping.
	Start() (sync.State, error)
	Last() (sync.State, bool)
	// Stopping is closed when the API begins to stop.
	Stopping() <-chan struct{}
}

type syncBody struct {
	Status       sync.Status `json:"status"`
	StartedAt    time.Time   `json:"started_at"`
	FinishedAt   *time.Time  `json:"finished_at"`
	RowsLoaded   int         `json:"rows_loaded"`
	RowsRejected int         `json:"rows_rejected"`
	Error        *string     `json:"error"`
	Progress     *progress   `json:"progress"`
}

type progress struct {
	Stage         sync.Stage `json:"stage"`
	Percent       *float64   `json:"percent"`
	BytesReceived int64      `json:"bytes_received"`
	BytesTotal    *int64     `json:"bytes_total"`
	RowsLoaded    int        `json:"rows_loaded"`
	RowsRejected  int        `json:"rows_rejected"`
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
	if p := state.Progress; p != nil {
		body.Progress = &progress{
			Stage:         p.Stage,
			Percent:       p.Percent,
			BytesReceived: p.BytesReceived,
			RowsLoaded:    p.RowsLoaded,
			RowsRejected:  p.RowsRejected,
		}
		if p.BytesTotal > 0 {
			body.Progress.BytesTotal = &p.BytesTotal
		}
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

// syncEvents streams the state of the sync until it ends. Each client polls the
// state on its own, so a slow one holds back neither the sync nor the others.
func (a api) syncEvents(w http.ResponseWriter, r *http.Request) {
	state, ok := a.syncs.Last()
	if !ok {
		writeError(w, http.StatusNotFound, "sync_not_found", "No sync has run yet.")
		return
	}
	w.Header().Set("Content-Type", "text/event-stream")
	w.Header().Set("X-Accel-Buffering", "no") // nginx would hold the events back
	if r.Method == http.MethodHead {
		return
	}

	// The timeouts of the server are for whole requests, and this one is long. An
	// expired read deadline would also cancel the context of the request.
	control := http.NewResponseController(w)
	_ = control.SetReadDeadline(time.Time{})
	ticker := time.NewTicker(eventInterval)
	defer ticker.Stop()
	for {
		_ = control.SetWriteDeadline(time.Now().Add(eventTimeout))
		if writeEvent(w, newSyncBody(state)) != nil || control.Flush() != nil {
			return // the client has gone
		}
		if state.Status != sync.StatusRunning {
			return
		}
		select {
		case <-r.Context().Done():
			return
		case <-a.syncs.Stopping():
			return
		case <-ticker.C:
		}
		state, _ = a.syncs.Last()
	}
}

func writeEvent(w http.ResponseWriter, body any) error {
	var event bytes.Buffer
	event.WriteString("data: ")
	enc := json.NewEncoder(&event) // ends with a line break
	enc.SetEscapeHTML(false)
	if err := enc.Encode(body); err != nil {
		return err
	}
	event.WriteByte('\n')
	_, err := w.Write(event.Bytes())
	return err
}
