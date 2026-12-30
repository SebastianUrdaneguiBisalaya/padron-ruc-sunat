package peruruc

import (
	"context"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"
	"time"
)

func TestKeys(t *testing.T) {
	const id = "0123456789abcdef0123456789abcdef"
	const data = `{"id":"` + id + `","scope":"read","name":"demo","extra":1,"secret":"once"}`
	var gets atomic.Int32
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("Authorization") != "Bearer owner" {
			t.Error("missing authorization")
		}
		switch r.Method + " " + r.URL.Path {
		case "POST /v1/keys":
			w.WriteHeader(201)
			io.WriteString(w, data)
		case "GET /v1/keys":
			if gets.Add(1) == 1 {
				w.Header().Set("Retry-After", "0")
				w.WriteHeader(429)
				return
			}
			io.WriteString(w, "["+data+"]")
		case "DELETE /v1/keys/" + id:
			w.WriteHeader(204)
		default:
			w.WriteHeader(404)
		}
	}))
	defer server.Close()
	c := NewClient("owner", WithBaseURL(server.URL))
	key, err := c.CreateKey(t.Context(), "demo", Read)
	if err != nil || key.Secret != "once" {
		t.Fatalf("create: %v", err)
	}
	list, err := c.ListKeys(t.Context())
	if err != nil || len(list) != 1 || list[0] != key.Key {
		t.Fatalf("list: %v", err)
	}
	if err := c.RevokeKey(t.Context(), key.ID); err != nil {
		t.Fatal(err)
	}
}

func TestCreateFailures(t *testing.T) {
	for _, status := range []int{401, 403, 503, 201, 0} {
		var calls atomic.Int32
		server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			calls.Add(1)
			if status == 0 {
				time.Sleep(250 * time.Millisecond)
				return
			}
			w.WriteHeader(status)
		}))
		client := NewClient("owner", WithBaseURL(server.URL), WithTimeout(200*time.Millisecond))
		_, err := client.CreateKey(t.Context(), "demo", Write)
		server.Close()
		var network *NetworkError
		if calls.Load() != 1 || (status == 0 && !errors.As(err, &network)) || (status != 0 && !errors.Is(err, &APIError{Status: status})) {
			t.Fatalf("status %d: %v, attempts %d", status, err, calls.Load())
		}
	}
}

func TestLookup(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != "GET" || r.Header.Get("Authorization") != "Bearer reader" {
			t.Error("incorrect request")
		}
		switch r.URL.Path {
		case "/v1/ruc/00123456789":
			io.WriteString(w, `{"ruc":"00123456789","name":"CAFÉ PEÑA & LUNA","status":"ACTIVO","condition":"HABIDO","ubigeo":"010101","street_type":"AV.","street_name":"LAS NUBES","zone_code":null,"zone_type":null,"number":"S/N","interior":null,"lot":null,"apartment":null,"block":null,"kilometer":null,"extra":true}`)
		case "/v1/ruc/11111111111":
			io.WriteString(w, `{"ruc":"11111111111","name":"Demo","status":"ACTIVO"}`)
		default:
			w.WriteHeader(404)
			io.WriteString(w, `{"code":"ruc_not_found","message":"RUC not found."}`)
		}
	}))
	defer server.Close()
	client := NewClient("reader", WithBaseURL(server.URL))
	row, err := client.Lookup(t.Context(), "00123456789")
	if err != nil || row.StreetName == nil || *row.StreetName != "LAS NUBES" || row.Lot != nil {
		t.Fatalf("lookup: %+v %v", row, err)
	}
	for ruc, status := range map[string]int{"11111111111": 200, "99999999999": 404} {
		if _, err := client.Lookup(t.Context(), ruc); !errors.Is(err, &APIError{Status: status}) {
			t.Errorf("lookup %s: %v", ruc, err)
		}
	}
}

func TestLookupMany(t *testing.T) {
	const (
		found   = `{"ruc":"00123456789","status":"found","taxpayer":` + testRow + `,"extra":1}`
		missing = `{"ruc":"99999999999","status":"not_found","taxpayer":null}`
		invalid = `{"ruc":"x","status":"invalid","taxpayer":null}`
	)
	for _, tt := range []struct {
		name, results string
		ok            bool
	}{
		{"mixed", found + "," + missing + "," + invalid, true},
		{"too few", found + "," + missing, false},
		{"wrong order", missing + "," + found + "," + invalid, false},
		{"found without taxpayer", strings.Replace(found, testRow, "null", 1) + "," + missing + "," + invalid, false},
		{"missing with taxpayer", found + "," + strings.Replace(missing, "null", testRow, 1) + "," + invalid, false},
		{"unknown status", strings.Replace(found, `"found"`, `"other"`, 1) + "," + missing + "," + invalid, false},
	} {
		t.Run(tt.name, func(t *testing.T) {
			var calls atomic.Int32
			server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				body, _ := io.ReadAll(r.Body)
				if r.Method+r.URL.Path != "POST/v1/ruc/batch" || string(body) != `{"rucs":["00123456789","99999999999","x"]}` {
					t.Errorf("incorrect request: %s %s %s", r.Method, r.URL, body)
				}
				if calls.Add(1) == 1 {
					w.WriteHeader(503)
					return
				}
				io.WriteString(w, `{"results":[`+tt.results+`]}`)
			}))
			defer server.Close()
			got, err := NewClient("reader", WithBaseURL(server.URL)).LookupMany(t.Context(), []string{"00123456789", "99999999999", "x"})
			if calls.Load() != 2 {
				t.Errorf("attempts = %d", calls.Load())
			}
			if !tt.ok {
				if !errors.Is(err, &APIError{Status: 200}) {
					t.Errorf("error = %v", err)
				}
				return
			}
			if err != nil || len(got) != 3 || got[0].Status != LookupFound || got[0].Taxpayer == nil || got[0].Taxpayer.Name != "Demo" ||
				got[1] != (LookupResult{RUC: "99999999999", Status: LookupNotFound}) || got[2] != (LookupResult{RUC: "x", Status: LookupInvalid}) {
				t.Errorf("results = %+v, %v", got, err)
			}
		})
	}
}

const testRow = `{"ruc":"00123456789","name":"Demo","status":"ACTIVO","condition":null,"ubigeo":null,"street_type":null,"street_name":null,"zone_code":null,"zone_type":null,"number":null,"interior":null,"lot":null,"apartment":null,"block":null,"kilometer":null,"extra":true}`

func TestListTaxpayers(t *testing.T) {
	const row = testRow
	for _, tt := range []struct {
		name, query, body string
		opts              ListOptions
		status            int
	}{
		{"first page", "", `{"items":[` + row + `],"count":1,"total":9,"extra":1}`, ListOptions{}, 200},
		{"offset", "limit=1&offset=8", `{"items":[` + row + `],"count":1,"total":9}`, ListOptions{Limit: 1, Offset: 8}, 200},
		{"cursor", "after=00123456788", `{"items":[` + row + `],"count":1,"total":9}`, ListOptions{After: "00123456788"}, 200},
		{"search", "search=PE%C3%91A+%26+HIJOS", `{"items":[` + row + `],"count":1,"total":9}`, ListOptions{Search: "PEÑA & HIJOS"}, 200},
		{"rejected", "limit=-1", `{"code":"invalid_query","message":"Invalid."}`, ListOptions{Limit: -1}, 400},
		{"wrong count", "", `{"items":[` + row + `],"count":2,"total":9}`, ListOptions{}, 0},
		{"missing total", "", `{"items":[],"count":0}`, ListOptions{}, 0},
		{"missing field", "", `{"items":[{"ruc":"00123456789","name":"Demo","status":"ACTIVO"}],"count":1,"total":9}`, ListOptions{}, 0},
	} {
		t.Run(tt.name, func(t *testing.T) {
			server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				if r.Method != "GET" || r.URL.Path != "/v1/ruc" || r.URL.RawQuery != tt.query {
					t.Errorf("incorrect request: %s %s", r.Method, r.URL)
				}
				w.WriteHeader(max(tt.status, 200))
				io.WriteString(w, tt.body)
			}))
			defer server.Close()
			page, err := NewClient("reader", WithBaseURL(server.URL)).ListTaxpayers(t.Context(), tt.opts)
			if tt.status != 200 {
				if !errors.Is(err, &APIError{Status: max(tt.status, 200)}) {
					t.Errorf("error = %v", err)
				}
				return
			}
			if err != nil || page.Count != 1 || page.Total != 9 || len(page.Items) != 1 || page.Items[0].RUC != "00123456789" {
				t.Errorf("page = %+v, %v", page, err)
			}
		})
	}
	if _, err := NewClient("reader").ListTaxpayers(t.Context(), ListOptions{After: "123"}); !errors.Is(err, ErrInvalidRUC) {
		t.Errorf("malformed after: %v", err)
	}
}

func TestSyncs(t *testing.T) {
	const running = `{"status":"running","started_at":"2026-12-28T11:00:00Z","finished_at":null,"rows_loaded":0,"rows_rejected":0,"error":null,"progress":null,"extra":1}`
	const failed = `{"status":"failed","started_at":"2026-12-28T11:00:00Z","finished_at":"2026-12-28T11:05:00Z","rows_loaded":0,"rows_rejected":2,"error":"network down","progress":null}`
	var posts atomic.Int32
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.Method + " " + r.URL.Path {
		case "POST /v1/syncs":
			switch posts.Add(1) {
			case 1:
				w.WriteHeader(202)
				io.WriteString(w, running)
			case 2:
				w.WriteHeader(409)
			default:
				w.WriteHeader(503)
			}
		case "GET /v1/syncs/latest":
			io.WriteString(w, failed)
		default:
			w.WriteHeader(404)
		}
	}))
	defer server.Close()
	c := NewClient("writer", WithBaseURL(server.URL))
	started := time.Date(2026, 12, 28, 11, 0, 0, 0, time.UTC)

	s, err := c.StartSync(t.Context())
	if err != nil || s.Status != SyncRunning || !s.StartedAt.Equal(started) || s.FinishedAt != nil || s.Error != nil {
		t.Fatalf("start: %+v %v", s, err)
	}
	for _, status := range []int{409, 503} {
		if _, err := c.StartSync(t.Context()); !errors.Is(err, &APIError{Status: status}) {
			t.Errorf("start: %v, want status %d", err, status)
		}
	}
	if posts.Load() != 3 {
		t.Errorf("requests = %d: a start was retried", posts.Load())
	}
	s, err = c.LatestSync(t.Context())
	if err != nil || s.Status != SyncFailed || s.RowsRejected != 2 || s.FinishedAt == nil || s.Error == nil || *s.Error != "network down" {
		t.Fatalf("latest: %+v %v", s, err)
	}
}

func TestLatestSyncErrors(t *testing.T) {
	for body, status := range map[string]int{"": 404, "{}": 200, `{"status":"other","started_at":"2026-12-28T11:00:00Z"}`: 200} {
		server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
			w.WriteHeader(status)
			io.WriteString(w, body)
		}))
		_, err := NewClient("reader", WithBaseURL(server.URL)).LatestSync(t.Context())
		server.Close()
		if !errors.Is(err, &APIError{Status: status}) {
			t.Errorf("%q: %v, want status %d", body, err, status)
		}
	}
}

const (
	watchRunning = `data: {"status":"running","started_at":"2026-12-28T11:00:00Z","finished_at":null,"rows_loaded":0,"rows_rejected":0,"error":null,"progress":{"stage":"loading","percent":41.7,"bytes_received":9,"bytes_total":9,"rows_loaded":7,"rows_rejected":2,"extra":1}}` + "\n\n"
	watchDone    = `data: {"status":"succeeded","started_at":"2026-12-28T11:00:00Z","finished_at":"2026-12-28T11:05:00Z","rows_loaded":10,"rows_rejected":2,"error":null,"progress":null}` + "\n\n"
)

// watchServer answers the nth connection, counting from 1, with handle.
func watchServer(t *testing.T, handle func(n int32, w http.ResponseWriter, r *http.Request)) (*httptest.Server, *atomic.Int32) {
	t.Helper()
	var connections atomic.Int32
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/v1/syncs/latest/events" || r.Header.Get("Authorization") != "Bearer reader" {
			t.Errorf("incorrect request to %s", r.URL.Path)
		}
		handle(connections.Add(1), w, r)
	}))
	t.Cleanup(server.Close)
	return server, &connections
}

func TestWatchSyncReconnects(t *testing.T) {
	t.Parallel()
	server, connections := watchServer(t, func(n int32, w http.ResponseWriter, r *http.Request) {
		switch n {
		case 1: // the connection is cut
			io.WriteString(w, watchRunning)
			w.(http.Flusher).Flush()
			panic(http.ErrAbortHandler)
		case 2: // the API is restarting
			w.WriteHeader(503)
		case 3: // the server goes silent
			io.WriteString(w, ": comment\n\n"+watchRunning)
			w.(http.Flusher).Flush()
			<-r.Context().Done()
		default:
			io.WriteString(w, watchRunning+watchDone+watchRunning)
		}
	})
	// The timeout of the HTTP client does not apply to the stream.
	c := NewClient("reader", WithBaseURL(server.URL), WithTimeout(300*time.Millisecond),
		WithHTTPClient(&http.Client{Timeout: time.Nanosecond}))
	var got []SyncStatus
	for s, err := range c.WatchSync(t.Context()) {
		if err != nil {
			t.Fatal(err)
		}
		got = append(got, s.Status)
		if p := s.Progress; s.Status == SyncRunning && (p == nil || p.Stage != SyncLoading || *p.Percent != 41.7 || *p.BytesTotal != 9 || p.RowsLoaded != 7) {
			t.Errorf("progress = %+v", p)
		}
	}
	if len(got) != 4 || got[3] != SyncSucceeded || connections.Load() != 4 {
		t.Errorf("statuses = %q in %d connections", got, connections.Load())
	}
}

func TestWatchSyncErrors(t *testing.T) {
	for _, tt := range []struct {
		name   string
		status int
		body   string
	}{
		{"no sync", 404, `{"code":"sync_not_found","message":"No sync."}`},
		{"invalid state", 200, "data: {}\n\n"},
		{"proxy page", 200, "<html>Unavailable</html>"},
		{"invalid percent", 200, strings.Replace(watchRunning, "41.7", "101", 1)},
		{"missing progress", 200, strings.Replace(watchDone, `,"progress":null`, "", 1)},
		{"null count", 200, strings.Replace(watchDone, `"rows_loaded":10`, `"rows_loaded":null`, 1)},
	} {
		t.Run(tt.name, func(t *testing.T) {
			server, connections := watchServer(t, func(_ int32, w http.ResponseWriter, _ *http.Request) {
				w.WriteHeader(tt.status)
				io.WriteString(w, tt.body)
			})
			var last error
			for _, err := range NewClient("reader", WithBaseURL(server.URL)).WatchSync(t.Context()) {
				last = err
			}
			if tt.status == 404 && !errors.Is(last, ErrNotFound) {
				t.Errorf("expected ErrNotFound, got %v", last)
			}
			if !errors.Is(last, &APIError{Status: tt.status}) || connections.Load() != 1 {
				t.Errorf("error = %v after %d connections", last, connections.Load())
			}
		})
	}
}

func TestWatchSyncGivesUp(t *testing.T) {
	t.Parallel() // it waits for several seconds
	server, connections := watchServer(t, func(int32, http.ResponseWriter, *http.Request) {})
	var last error
	for _, err := range NewClient("reader", WithBaseURL(server.URL)).WatchSync(t.Context()) {
		last = err
	}
	var network *NetworkError
	if !errors.As(last, &network) || connections.Load() != watchAttempts {
		t.Errorf("error = %v after %d connections", last, connections.Load())
	}
}

func TestWatchSyncStops(t *testing.T) {
	left := make(chan struct{}, 2)
	server, _ := watchServer(t, func(_ int32, w http.ResponseWriter, r *http.Request) {
		io.WriteString(w, watchRunning)
		w.(http.Flusher).Flush()
		<-r.Context().Done()
		left <- struct{}{}
	})
	c := NewClient("reader", WithBaseURL(server.URL))
	for range c.WatchSync(t.Context()) {
		break
	}
	<-left

	ctx, cancel := context.WithCancel(t.Context())
	defer cancel()
	var last error
	for _, err := range c.WatchSync(ctx) {
		cancel()
		last = err
	}
	if !errors.Is(last, context.Canceled) {
		t.Errorf("error = %v, want %v", last, context.Canceled)
	}
	<-left
}

func TestSyncManagement(t *testing.T) {
	const state = `{"status":"running","started_at":"2026-12-28T11:00:00Z","finished_at":null,"rows_loaded":0,"rows_rejected":0,"error":null,"progress":null,"actor":{"source":"member","identity":"123"}}`
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.Method + " " + r.URL.Path {
		case "POST /v1/syncs":
			body, _ := io.ReadAll(r.Body)
			if string(body) != `{"member":"123"}` {
				t.Error(string(body))
			}
			w.WriteHeader(202)
			io.WriteString(w, state)
		case "GET /v1/syncs":
			if r.URL.Query().Get("from") != "2026-12-28" || r.URL.Query().Get("offset") != "2" {
				t.Error(r.URL)
			}
			io.WriteString(w, `{"items":[`+state+`],"total":3}`)
		case "PUT /v1/syncs/schedule", "GET /v1/syncs/schedule":
			io.WriteString(w, `{"expression":"0 6 * * *","timezone":"UTC","next_run":"2026-12-29T06:00:00Z"}`)
		default:
			t.Error(r.URL)
			w.WriteHeader(404)
		}
	}))
	defer server.Close()
	c := NewClient("owner", WithBaseURL(server.URL))
	if _, err := c.StartSyncAs(t.Context(), "123"); err != nil {
		t.Fatal(err)
	}
	page, err := c.ListSyncs(t.Context(), ListSyncsOptions{From: "2026-12-28", Offset: 2})
	if err != nil || len(page.Items) != 1 || page.Items[0].Actor.Identity != "123" {
		t.Fatal(page, err)
	}
	p, err := c.UpdateSyncSchedule(t.Context(), "0 6 * * *", "UTC")
	if err != nil {
		t.Fatal(err)
	}
	if read, err := c.GetSyncSchedule(t.Context()); err != nil || read != p {
		t.Fatal(read, err)
	}
}
