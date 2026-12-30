package httpapi

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/SebastianUrdaneguiBisalaya/peru-ruc-lookup/apps/api/internal/keys"
	"github.com/SebastianUrdaneguiBisalaya/peru-ruc-lookup/apps/api/internal/sync"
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
	Start(sync.Actor) (sync.State, error)
	Current() sync.Plan
	Change(context.Context, string, string) (sync.Plan, error)
	History(context.Context, time.Time, time.Time, int, int) ([]sync.State, int, error)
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

func (a api) startSync(w http.ResponseWriter, r *http.Request, key keys.Key) {
	actor := sync.Actor{Source: "api_key", Identity: key.ID, Name: key.Name}
	if r.ContentLength != 0 {
		var input struct {
			Member *string `json:"member"`
		}
		if !readJSON(w, r, &input) {
			writeError(w, 400, "invalid_body", "Expected an optional member.")
			return
		}
		if input.Member != nil {
			if key.Scope != keys.Admin {
				writeError(w, 403, "forbidden", "Only the owner can specify a member.")
				return
			}
			id := strings.TrimSpace(*input.Member)
			if a.validate.Var(id, "min=1,max=100") != nil {
				writeError(w, 400, "invalid_body", "Invalid member.")
				return
			}
			actor = sync.Actor{Source: "member", Identity: id}
		}
	}
	state, err := a.syncs.Start(actor)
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

func (a api) schedule(w http.ResponseWriter, _ *http.Request) { writeJSON(w, 200, a.syncs.Current()) }

func (a api) changeSchedule(w http.ResponseWriter, r *http.Request) {
	var input struct {
		Expression string `json:"expression"`
		Timezone   string `json:"timezone"`
	}
	if !readJSON(w, r, &input) {
		writeError(w, 400, "invalid_body", "Expected expression and timezone.")
		return
	}
	plan, err := a.syncs.Change(r.Context(), input.Expression, input.Timezone)
	if errors.Is(err, sync.ErrSchedule) {
		writeError(w, 400, "invalid_schedule", "Provide a valid five-field cron expression and time zone.")
		return
	}
	if err != nil {
		internalError(w, r, err)
		return
	}
	writeJSON(w, 200, plan)
}

func (a api) history(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	invalid := func() {
		writeError(w, 400, "invalid_query", "Expected a limit of 1-100, nonnegative offset and ordered YYYY-MM-DD dates.")
	}
	limit, offset := 20, 0
	var err error
	if q.Has("limit") {
		limit, err = strconv.Atoi(q.Get("limit"))
		if err != nil || limit < 1 || limit > 100 {
			invalid()
			return
		}
	}
	if q.Has("offset") {
		offset, err = strconv.Atoi(q.Get("offset"))
		if err != nil || offset < 0 {
			invalid()
			return
		}
	}
	zone, err := time.LoadLocation("America/Lima")
	if err != nil {
		internalError(w, r, err)
		return
	}
	from, to := time.Time{}, time.Date(10000, 1, 1, 0, 0, 0, 0, zone)
	if q.Has("from") {
		from, err = time.ParseInLocation(time.DateOnly, q.Get("from"), zone)
		if err != nil {
			invalid()
			return
		}
	}
	if q.Has("to") {
		to, err = time.ParseInLocation(time.DateOnly, q.Get("to"), zone)
		if err != nil {
			invalid()
			return
		}
		to = to.AddDate(0, 0, 1)
	}
	if !from.Before(to) {
		invalid()
		return
	}
	states, total, err := a.syncs.History(r.Context(), from, to, limit, offset)
	if err != nil {
		internalError(w, r, err)
		return
	}
	type entry struct {
		syncBody
		Actor sync.Actor `json:"actor"`
	}
	items := make([]entry, len(states))
	for i, state := range states {
		items[i] = entry{newSyncBody(state), state.Actor}
	}
	writeJSON(w, 200, map[string]any{"items": items, "total": total})
}
