package httpapi

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"reflect"
	"strings"
	stdsync "sync"
	"testing"
	"time"

	"github.com/SebastianUrdaneguiBisalaya/peru-ruc-lookup/apps/api/internal/keys"
	"github.com/SebastianUrdaneguiBisalaya/peru-ruc-lookup/apps/api/internal/sync"
)

type fakeSyncs struct {
	*sync.Scheduler
	actor  sync.Actor
	last   *sync.State
	err    error
	starts int
}

func (f *fakeSyncs) Start(actor sync.Actor) (sync.State, error) {
	f.actor = actor
	f.starts++
	if f.err != nil {
		return sync.State{}, f.err
	}
	f.last = &sync.State{
		Status:    sync.StatusRunning,
		StartedAt: time.Date(2026, 12, 28, 11, 0, 0, 0, time.UTC),
		Progress:  &sync.Progress{Stage: sync.StageDownloading},
	}
	return *f.last, nil
}

func (f *fakeSyncs) Last() (sync.State, bool) {
	if f.last == nil {
		return sync.State{}, false
	}
	return *f.last, true
}

func (f *fakeSyncs) Stopping() <-chan struct{} { return nil }

func TestSyncs(t *testing.T) {
	_, registry, store := setupRouter(t)
	syncs := &fakeSyncs{}
	router := NewRouter(store, registry, syncs)
	tokens := map[keys.Scope]string{keys.Admin: ownerKey}
	for _, scope := range []keys.Scope{keys.Read, keys.Write} {
		_, secret, err := store.Create(t.Context(), keys.Key{Name: "test", Scope: scope})
		if err != nil {
			t.Fatal(err)
		}
		tokens[scope] = secret
	}
	check := func(w *httptest.ResponseRecorder, status int, want map[string]any) {
		t.Helper()
		var got map[string]any
		if err := json.Unmarshal(w.Body.Bytes(), &got); err != nil {
			t.Fatal(err)
		}
		if code, ok := want["code"]; ok {
			got = map[string]any{"code": got["code"]}
			want = map[string]any{"code": code}
		}
		if w.Code != status || !reflect.DeepEqual(got, want) {
			t.Errorf("got %d %v, want %d %v", w.Code, got, status, want)
		}
	}
	code := func(c string) map[string]any { return map[string]any{"code": c} }
	start := func(token string) *httptest.ResponseRecorder { return request(router, "POST", "/v1/syncs", token, "") }
	latest := func(token string) *httptest.ResponseRecorder {
		return request(router, "GET", "/v1/syncs/latest", token, "")
	}

	check(start(""), 401, code("unauthorized"))
	check(latest(""), 401, code("unauthorized"))
	check(start(tokens[keys.Read]), 403, code("forbidden"))
	if syncs.starts != 0 {
		t.Fatal("a sync was started without permission")
	}
	check(latest(tokens[keys.Read]), 404, code("sync_not_found"))

	running := map[string]any{
		"status": "running", "started_at": "2026-12-28T11:00:00Z", "finished_at": nil,
		"rows_loaded": 0.0, "rows_rejected": 0.0, "error": nil,
		"progress": map[string]any{
			"stage": "downloading", "percent": nil, "bytes_received": 0.0, "bytes_total": nil,
			"rows_loaded": 0.0, "rows_rejected": 0.0,
		},
	}
	for _, scope := range []keys.Scope{keys.Write, keys.Admin} {
		w := start(tokens[scope])
		check(w, 202, running)
		if w.Header().Get("Location") != "/v1/syncs/latest" {
			t.Errorf("Location = %q", w.Header().Get("Location"))
		}
	}
	for _, token := range tokens {
		check(latest(token), 200, running)
	}

	percent := 41.7
	syncs.last.Progress = &sync.Progress{
		Stage: sync.StageLoading, Percent: &percent, BytesReceived: 9, BytesTotal: 9, RowsLoaded: 7, RowsRejected: 2,
	}
	running["progress"] = map[string]any{
		"stage": "loading", "percent": 41.7, "bytes_received": 9.0, "bytes_total": 9.0,
		"rows_loaded": 7.0, "rows_rejected": 2.0,
	}
	check(latest(ownerKey), 200, running)

	syncs.last.Progress = nil
	finished := time.Date(2026, 12, 28, 11, 5, 0, 0, time.UTC)
	syncs.last.FinishedAt = &finished
	syncs.last.Status, syncs.last.RowsLoaded, syncs.last.RowsRejected = sync.StatusSucceeded, 10, 1
	check(latest(ownerKey), 200, map[string]any{
		"status": "succeeded", "started_at": "2026-12-28T11:00:00Z", "finished_at": "2026-12-28T11:05:00Z",
		"rows_loaded": 10.0, "rows_rejected": 1.0, "error": nil, "progress": nil,
	})
	syncs.last.Status, syncs.last.RowsLoaded, syncs.last.Error = sync.StatusFailed, 0, "network down"
	check(latest(ownerKey), 200, map[string]any{
		"status": "failed", "started_at": "2026-12-28T11:00:00Z", "finished_at": "2026-12-28T11:05:00Z",
		"rows_loaded": 0.0, "rows_rejected": 1.0, "error": "network down", "progress": nil,
	})

	syncs.err = sync.ErrRunning
	check(start(ownerKey), 409, code("sync_running"))
	syncs.err = context.Canceled
	check(start(ownerKey), 503, code("shutting_down"))
	syncs.err = errors.New("unexpected")
	check(start(ownerKey), 500, code("internal_error"))
	check(request(router, "PUT", "/v1/syncs/schedule", tokens[keys.Read], ""), 403, code("forbidden"))
	check(request(router, "PUT", "/v1/syncs/schedule", tokens[keys.Write], ""), 400, code("invalid_body"))
	check(request(router, "POST", "/v1/syncs", tokens[keys.Write], `{"member":"fake"}`), 403, code("forbidden"))
	syncs.err = nil
	request(router, "POST", "/v1/syncs", ownerKey, `{"member":"123"}`)
	if syncs.actor.Source != "member" || syncs.actor.Identity != "123" {
		t.Fatal(syncs.actor)
	}
	start(tokens[keys.Write])
	if syncs.actor.Identity == "" || syncs.actor.Name != "test" {
		t.Fatal(syncs.actor)
	}
	check(request(router, "POST", "/v1/syncs/latest", ownerKey, ""), 405, code("method_not_allowed"))
}

// countdown is a sync that ends after its state has been read some times.
type countdown struct {
	fakeSyncs
	mu    stdsync.Mutex
	reads int
}

func (c *countdown) Last() (sync.State, bool) {
	c.mu.Lock()
	defer c.mu.Unlock()
	if c.reads--; c.reads < 0 {
		return sync.State{Status: sync.StatusSucceeded, RowsLoaded: 10}, true
	}
	return sync.State{Status: sync.StatusRunning, Progress: &sync.Progress{Stage: sync.StageLoading}}, true
}

// statuses returns the status in each event of a stream.
func statuses(t *testing.T, stream string) []string {
	t.Helper()
	var got []string
	for event := range strings.SplitSeq(strings.TrimSuffix(stream, "\n\n"), "\n\n") {
		data, ok := strings.CutPrefix(event, "data: ")
		var body syncBody
		if err := json.Unmarshal([]byte(data), &body); !ok || err != nil {
			t.Errorf("event = %q, %v", event, err)
		}
		got = append(got, string(body.Status))
	}
	return got
}

func TestSyncEvents(t *testing.T) {
	_, registry, store := setupRouter(t)
	const clients = 3
	syncs := &countdown{reads: 3 * clients}
	server := httptest.NewUnstartedServer(NewRouter(store, registry, syncs))
	// Shorter than the stream, which must outlive them.
	server.Config.ReadTimeout = 500 * time.Millisecond
	server.Config.WriteTimeout = 500 * time.Millisecond
	server.Start()
	defer server.Close()

	var running stdsync.WaitGroup
	for range clients {
		running.Go(func() {
			req, err := http.NewRequestWithContext(t.Context(), "GET", server.URL+"/v1/syncs/latest/events", nil)
			if err != nil {
				t.Error(err)
				return
			}
			req.Header.Set("Authorization", "Bearer "+ownerKey)
			resp, err := http.DefaultClient.Do(req)
			if err != nil {
				t.Error(err)
				return
			}
			defer resp.Body.Close()
			stream, err := io.ReadAll(resp.Body)
			if err != nil || resp.StatusCode != 200 || resp.Header.Get("Content-Type") != "text/event-stream" {
				t.Errorf("stream = %d %v, %v", resp.StatusCode, resp.Header, err)
				return
			}
			got := statuses(t, string(stream))
			if len(got) < 3 || got[0] != "running" || got[len(got)-1] != "succeeded" {
				t.Errorf("statuses = %q", got)
			}
		})
	}
	running.Wait()
}

func TestSyncEventsAnswersAtOnce(t *testing.T) {
	_, registry, store := setupRouter(t)
	syncs := &fakeSyncs{}
	router := NewRouter(store, registry, syncs)
	const path = "/v1/syncs/latest/events"
	for _, tt := range []struct {
		method, token string
		status        int
	}{{"GET", "", 401}, {"GET", ownerKey, 404}, {"POST", ownerKey, 405}} {
		if w := request(router, tt.method, path, tt.token, ""); w.Code != tt.status {
			t.Errorf("%s = %d, want %d", tt.method, w.Code, tt.status)
		}
	}
	syncs.last = &sync.State{Status: sync.StatusRunning}
	if w := request(router, "HEAD", path, ownerKey, ""); w.Code != 200 || w.Body.Len() != 0 {
		t.Errorf("HEAD = %d %q", w.Code, w.Body)
	}
	syncs.last = &sync.State{Status: sync.StatusFailed, Error: "line\n\nbreak"}
	if got := statuses(t, request(router, "GET", path, ownerKey, "").Body.String()); !reflect.DeepEqual(got, []string{"failed"}) {
		t.Errorf("statuses = %q", got)
	}
}

// stuckWriter is a client that does not read, so a write only ends when expired.
type stuckWriter struct {
	*httptest.ResponseRecorder
	writing, expired chan struct{}
	deadline         time.Time
}

func (w *stuckWriter) SetWriteDeadline(d time.Time) error {
	w.deadline = d
	return nil
}

func (w *stuckWriter) Write([]byte) (int, error) {
	close(w.writing)
	<-w.expired
	return 0, errors.New("deadline exceeded")
}

func TestSyncEventsSlowClient(t *testing.T) {
	a := api{syncs: &countdown{reads: 2}}
	slow := &stuckWriter{
		ResponseRecorder: httptest.NewRecorder(), writing: make(chan struct{}), expired: make(chan struct{}),
	}
	slowDone := make(chan struct{})
	go func() {
		defer close(slowDone)
		a.syncEvents(slow, httptest.NewRequest("GET", "/", nil))
	}()
	<-slow.writing
	if slow.deadline.IsZero() {
		t.Error("the write has no deadline")
	}

	// The other client gets the whole stream meanwhile.
	w := httptest.NewRecorder()
	a.syncEvents(w, httptest.NewRequest("GET", "/", nil))
	if got := statuses(t, w.Body.String()); !reflect.DeepEqual(got, []string{"running", "succeeded"}) {
		t.Errorf("statuses = %q", got)
	}
	close(slow.expired)
	<-slowDone
}

func TestSyncEventsClientLeaves(t *testing.T) {
	ctx, cancel := context.WithCancel(t.Context())
	a := api{syncs: &countdown{reads: 1 << 30}}
	done := make(chan struct{})
	go func() {
		defer close(done)
		a.syncEvents(httptest.NewRecorder(), httptest.NewRequestWithContext(ctx, "GET", "/", nil))
	}()
	cancel()
	select {
	case <-done:
	case <-time.After(5 * time.Second):
		t.Fatal("the stream goes on without a client")
	}
}

type historyRecorder struct {
	fakeSyncs
	from, to      time.Time
	limit, offset int
}

func (h *historyRecorder) History(_ context.Context, from, to time.Time, limit, offset int) ([]sync.State, int, error) {
	h.from, h.to, h.limit, h.offset = from, to, limit, offset
	return nil, 0, nil
}
func TestHistoryDays(t *testing.T) {
	_, registry, store := setupRouter(t)
	h := &historyRecorder{}
	router := NewRouter(store, registry, h)
	for _, q := range []string{"from=2026-02-29", "from=2026-04-01&to=2026-03-31", "limit=101", "offset=-1"} {
		if w := request(router, "GET", "/v1/syncs?"+q, ownerKey, ""); w.Code != 400 {
			t.Fatal(q, w.Code)
		}
	}
	w := request(router, "GET", "/v1/syncs?from=2026-12-31&to=2026-12-31&limit=4&offset=8", ownerKey, "")
	if w.Code != 200 || h.from.UTC().Format(time.RFC3339) != "2026-12-31T05:00:00Z" || h.to.UTC().Format(time.RFC3339) != "2027-01-01T05:00:00Z" || h.limit != 4 || h.offset != 8 {
		t.Fatal(w.Code, h)
	}
}
