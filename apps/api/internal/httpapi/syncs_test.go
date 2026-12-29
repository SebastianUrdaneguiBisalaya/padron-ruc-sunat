package httpapi

import (
	"context"
	"encoding/json"
	"errors"
	"net/http/httptest"
	"reflect"
	"testing"
	"time"

	"github.com/SebastianUrdaneguiBisalaya/padron-ruc-sunat/apps/api/internal/keys"
	"github.com/SebastianUrdaneguiBisalaya/padron-ruc-sunat/apps/api/internal/sync"
)

type fakeSyncs struct {
	last   *sync.State
	err    error
	starts int
}

func (f *fakeSyncs) Start() (sync.State, error) {
	f.starts++
	if f.err != nil {
		return sync.State{}, f.err
	}
	f.last = &sync.State{Status: sync.StatusRunning, StartedAt: time.Date(2026, 12, 28, 11, 0, 0, 0, time.UTC)}
	return *f.last, nil
}

func (f *fakeSyncs) Last() (sync.State, bool) {
	if f.last == nil {
		return sync.State{}, false
	}
	return *f.last, true
}

func TestSyncs(t *testing.T) {
	_, registry, store := setupRouter(t)
	syncs := &fakeSyncs{}
	router := NewRouter(store, registry, syncs)
	tokens := map[keys.Scope]string{keys.Admin: ownerKey}
	for _, scope := range []keys.Scope{keys.Read, keys.Write} {
		_, secret, err := store.Create(t.Context(), "test", scope)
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

	finished := time.Date(2026, 12, 28, 11, 5, 0, 0, time.UTC)
	syncs.last.FinishedAt = &finished
	syncs.last.Status, syncs.last.RowsLoaded, syncs.last.RowsRejected = sync.StatusSucceeded, 10, 1
	check(latest(ownerKey), 200, map[string]any{
		"status": "succeeded", "started_at": "2026-12-28T11:00:00Z", "finished_at": "2026-12-28T11:05:00Z",
		"rows_loaded": 10.0, "rows_rejected": 1.0, "error": nil,
	})
	syncs.last.Status, syncs.last.RowsLoaded, syncs.last.Error = sync.StatusFailed, 0, "network down"
	check(latest(ownerKey), 200, map[string]any{
		"status": "failed", "started_at": "2026-12-28T11:00:00Z", "finished_at": "2026-12-28T11:05:00Z",
		"rows_loaded": 0.0, "rows_rejected": 1.0, "error": "network down",
	})

	syncs.err = sync.ErrRunning
	check(start(ownerKey), 409, code("sync_running"))
	syncs.err = context.Canceled
	check(start(ownerKey), 503, code("shutting_down"))
	syncs.err = errors.New("unexpected")
	check(start(ownerKey), 500, code("internal_error"))
	check(request(router, "GET", "/v1/syncs", ownerKey, ""), 405, code("method_not_allowed"))
	check(request(router, "POST", "/v1/syncs/latest", ownerKey, ""), 405, code("method_not_allowed"))
}
