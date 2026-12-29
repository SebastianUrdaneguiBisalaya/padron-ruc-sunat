package padronruc

import (
	"context"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"
)

func TestInvalidRUC(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(http.ResponseWriter, *http.Request) {
		t.Error("sent an invalid RUC")
	}))
	defer server.Close()
	c := NewClient("reader", WithBaseURL(server.URL))
	for _, ruc := range []string{"", "0123456789", "012345678901", "0123456789x", "012345678９"} {
		if _, err := c.Lookup(t.Context(), ruc); !errors.Is(err, ErrInvalidRUC) {
			t.Errorf("lookup %q: %v", ruc, err)
		}
	}
}

func TestAPIErrors(t *testing.T) {
	for _, tt := range []struct {
		name                string
		status              int
		body, code, message string
		match               error
	}{
		{"unauthorized", 401, "", "", "", ErrUnauthorized},
		{"forbidden", 403, "<html>", "", "", ErrForbidden},
		{"invalid", 400, `{"code":"invalid_ruc","message":"Invalid."}`, "invalid_ruc", "Invalid.", ErrInvalidRUC},
		{"missing", 404, `{"code":"ruc_not_found","message":"Missing.","extra":1}`, "ruc_not_found", "Missing.", ErrNotFound},
		{"route", 404, `{"code":"route_not_found","message":"Unknown."}`, "route_not_found", "Unknown.", nil},
		{"proxy", 404, "<html>", "", "", nil},
		{"partial", 404, `{"code":"sync_not_found"}`, "", "", nil},
		{"oversized", 404, `{"code":"ruc_not_found","message":"` + strings.Repeat("x", 32<<10) + `"}`, "", "", nil},
		{"wrong status", 400, `{"code":"ruc_not_found","message":"Missing."}`, "ruc_not_found", "Missing.", nil},
		{"invalid success", 200, "invalid", "", "", nil},
	} {
		t.Run(tt.name, func(t *testing.T) {
			var calls atomic.Int32
			server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
				calls.Add(1)
				w.WriteHeader(tt.status)
				io.WriteString(w, tt.body)
			}))
			defer server.Close()
			_, err := NewClient("reader", WithBaseURL(server.URL)).Lookup(t.Context(), "00123456789")
			var api *APIError
			if !errors.As(err, &api) || api.Status != tt.status || api.Code != tt.code || api.Message != tt.message || calls.Load() != 1 {
				t.Fatalf("got %#v after %d attempts", err, calls.Load())
			}
			for _, target := range []error{ErrInvalidRUC, ErrNotFound, ErrUnauthorized, ErrForbidden} {
				if errors.Is(err, target) != (target == tt.match) {
					t.Errorf("unexpected match result for %v", target)
				}
			}
		})
	}
}

func TestCreateErrorOmitsSecrets(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(400)
		io.WriteString(w, `{"code":"invalid_key","message":"owner and issued","secret":"issued"}`)
	}))
	defer server.Close()
	_, err := NewClient("owner", WithBaseURL(server.URL)).CreateKey(t.Context(), "demo", Read)
	var api *APIError
	if !errors.As(err, &api) {
		t.Fatal("expected APIError")
	}
	for _, secret := range []string{"owner", "issued"} {
		if strings.Contains(err.Error()+api.Code+api.Message, secret) {
			t.Error("credential in API error")
		}
	}
}

func TestDeleteRetries(t *testing.T) {
	t.Parallel()
	var calls atomic.Int32
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		switch calls.Add(1) {
		case 1:
			w.WriteHeader(503)
		case 2:
			w.Header().Set("Retry-After", "1")
			w.WriteHeader(429)
		default:
			w.WriteHeader(204)
		}
	}))
	defer server.Close()
	start := time.Now()
	err := NewClient("owner", WithBaseURL(server.URL)).RevokeKey(t.Context(), "0123456789abcdef0123456789abcdef")
	if err != nil || calls.Load() != 3 || time.Since(start) < time.Second {
		t.Fatalf("delete: %v after %d calls in %v", err, calls.Load(), time.Since(start))
	}
}

func TestNetworkFailures(t *testing.T) {
	for _, want := range []error{io.ErrUnexpectedEOF, context.DeadlineExceeded} {
		t.Run(want.Error(), func(t *testing.T) {
			t.Parallel()
			var calls atomic.Int32
			server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				calls.Add(1)
				if want == context.DeadlineExceeded {
					<-r.Context().Done()
					return
				}
				w.Header().Set("Content-Length", "10")
				io.WriteString(w, "[")
			}))
			defer server.Close()
			c := NewClient("reader", WithBaseURL(server.URL), WithTimeout(150*time.Millisecond))
			_, err := c.ListKeys(t.Context())
			var network *NetworkError
			if !errors.As(err, &network) || !errors.Is(err, want) || calls.Load() != 3 {
				t.Errorf("got %v after %d attempts, want %v after 3", err, calls.Load(), want)
			}
		})
	}
}

func TestCallerContextStopsRetries(t *testing.T) {
	for _, want := range []error{context.Canceled, context.DeadlineExceeded} {
		t.Run(want.Error(), func(t *testing.T) {
			ctx, cancel := context.WithTimeout(t.Context(), 250*time.Millisecond)
			defer cancel()
			var calls atomic.Int32
			server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				calls.Add(1)
				if want == context.Canceled {
					cancel()
					return
				}
				w.Header().Set("Retry-After", "1")
				w.WriteHeader(503)
			}))
			defer server.Close()
			_, err := NewClient("reader", WithBaseURL(server.URL)).ListKeys(ctx)
			if !errors.Is(err, want) || calls.Load() != 1 {
				t.Errorf("got %v after %d attempts, want %v after 1", err, calls.Load(), want)
			}
		})
	}
}

func TestSharedClient(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("Authorization") != "Bearer reader" {
			t.Error("missing authorization")
		}
		io.WriteString(w, "[]")
	}))
	defer server.Close()
	c := NewClient("reader", WithBaseURL(server.URL))
	var wg sync.WaitGroup
	for range 24 {
		wg.Go(func() {
			if keys, err := c.ListKeys(t.Context()); err != nil || keys == nil {
				t.Errorf("list: %v, %v", keys, err)
			}
		})
	}
	wg.Wait()
}

func TestPrinting(t *testing.T) {
	const key = "top-secret"
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(409)
		io.WriteString(w, `{"code":"sync_running","message":"A sync is already running."}`)
	}))
	c := NewClient(key, WithBaseURL(server.URL))
	_, conflict := c.StartSync(t.Context())
	if got, want := conflict.Error(), "API error (HTTP 409, sync_running): A sync is already running."; got != want {
		t.Errorf("error = %q, want %q", got, want)
	}
	server.Close()
	_, network := c.StartSync(t.Context())
	if cause := errors.Unwrap(network); cause == nil || !strings.Contains(network.Error(), cause.Error()) {
		t.Errorf("error = %q, without its cause", network)
	}

	holder := struct{ client Client }{*c}
	for _, value := range []any{c, *c, holder, conflict, network, errors.Unwrap(network)} {
		for _, format := range []string{"%v", "%+v", "%#v", "%s"} {
			if strings.Contains(fmt.Sprintf(format, value), key) {
				t.Errorf("%s of %T shows the API key", format, value)
			}
		}
	}
}
