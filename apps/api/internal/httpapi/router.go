// Package httpapi exposes the API over HTTP.
package httpapi

import (
	"encoding/json"
	"io"
	"log/slog"
	"math"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/go-playground/validator/v10"

	"github.com/SebastianUrdaneguiBisalaya/peru-ruc-lookup/apps/api/internal/keys"
	"github.com/SebastianUrdaneguiBisalaya/peru-ruc-lookup/apps/api/internal/storage"
)

// NewRouter returns the handler that serves every API route.
func NewRouter(store *keys.Store, registry *storage.Store, syncs Syncs) http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /healthz", handleHealth)
	a := api{store, registry, syncs, validator.New()}
	mux.Handle("GET /v1/ruc", a.count(keys.Read, "list", a.listTaxpayers))
	mux.Handle("GET /v1/ruc/{ruc}", a.count(keys.Read, "lookup", a.lookup))
	mux.Handle("POST /v1/ruc/batch", a.count(keys.Read, "lookup_many", a.lookupMany))
	mux.Handle("GET /v1/syncs", a.require(keys.Read, a.history))
	mux.Handle("GET /v1/syncs/schedule", a.require(keys.Read, a.schedule))
	mux.Handle("PUT /v1/syncs/schedule", a.require(keys.Admin, a.changeSchedule))
	mux.Handle("POST /v1/syncs", a.withKey(keys.Write, "start_sync", a.startSync))
	mux.Handle("GET /v1/syncs/latest", a.require(keys.Read, a.latestSync))
	mux.Handle("GET /v1/syncs/latest/events", a.require(keys.Read, a.syncEvents))
	mux.Handle("POST /v1/keys", a.require(keys.Admin, a.create))
	mux.Handle("GET /v1/keys", a.require(keys.Admin, a.list))
	mux.Handle("DELETE /v1/keys/{id}", a.require(keys.Admin, a.revoke))
	mux.Handle("GET /v1/usage", a.require(keys.Admin, a.listUsage))
	mux.Handle("GET /v1/usage/{id}", a.require(keys.Admin, a.keyUsage))
	mux.Handle("GET /v1/mcp-clients", a.require(keys.Admin, a.listClients))
	mux.HandleFunc("/healthz", methodNotAllowed("GET, HEAD"))
	mux.HandleFunc("/v1/ruc", methodNotAllowed("GET, HEAD"))
	// "batch" also matches {ruc}, so its other methods need their own answer.
	mux.HandleFunc("GET /v1/ruc/batch", methodNotAllowed("POST"))
	mux.HandleFunc("/v1/ruc/{ruc}", func(w http.ResponseWriter, r *http.Request) {
		allow := "GET, HEAD"
		if r.PathValue("ruc") == "batch" {
			allow = "POST"
		}
		methodNotAllowed(allow)(w, r)
	})
	mux.HandleFunc("/v1/syncs", methodNotAllowed("GET, HEAD, POST"))
	mux.HandleFunc("/v1/syncs/schedule", methodNotAllowed("GET, HEAD, PUT"))
	mux.HandleFunc("/v1/syncs/latest", methodNotAllowed("GET, HEAD"))
	mux.HandleFunc("/v1/syncs/latest/events", methodNotAllowed("GET, HEAD"))
	mux.HandleFunc("/v1/keys", methodNotAllowed("GET, HEAD, POST"))
	mux.HandleFunc("/v1/keys/{id}", methodNotAllowed("DELETE"))
	mux.HandleFunc("/v1/usage", methodNotAllowed("GET, HEAD"))
	mux.HandleFunc("/v1/usage/{id}", methodNotAllowed("GET, HEAD"))
	mux.HandleFunc("/v1/mcp-clients", methodNotAllowed("GET, HEAD"))
	mux.HandleFunc("/", func(w http.ResponseWriter, _ *http.Request) {
		writeError(w, http.StatusNotFound, "route_not_found", "Route not found.")
	})
	return mux
}

type api struct {
	store    *keys.Store
	registry *storage.Store
	syncs    Syncs
	validate *validator.Validate
}

func (a api) require(required keys.Scope, next http.HandlerFunc) http.HandlerFunc {
	return a.count(required, "", next)
}

// count is like require, and also applies the limit of the key and records its usage under
// the name of the operation. Reading the state of a sync is not usage: the MCP server does it to check
// a key, and dashboards do it all the time.
func (a api) count(required keys.Scope, operation string, next http.HandlerFunc) http.HandlerFunc {
	return a.withKey(required, operation, func(w http.ResponseWriter, r *http.Request, _ keys.Key) { next(w, r) })
}

func (a api) withKey(required keys.Scope, operation string, next func(http.ResponseWriter, *http.Request, keys.Key)) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		headers := r.Header.Values("Authorization")
		var key keys.Key
		if len(headers) == 1 {
			scheme, token, ok := strings.Cut(headers[0], " ")
			if ok && strings.EqualFold(scheme, "Bearer") && token != "" {
				var err error
				key, err = a.store.Authenticate(r.Context(), token)
				if err != nil {
					internalError(w, r, err)
					return
				}
			}
		}
		if key.Scope == "" {
			w.Header().Set("WWW-Authenticate", "Bearer")
			writeError(w, http.StatusUnauthorized, "unauthorized", "A valid API key is required.")
			return
		}
		a.recordClient(key, r)
		if key.ID != "" && operation != "" {
			m := &meter{ResponseWriter: w, operation: operation}
			w = m
			start := time.Now()
			defer func() { a.store.Record(key.ID, m.operation, m.failed(), m.rucs, time.Since(start)) }()
			if wait := a.store.Allow(key); wait > 0 {
				w.Header().Set("Retry-After", strconv.Itoa(int(math.Ceil(wait.Seconds()))))
				writeError(w, http.StatusTooManyRequests, "rate_limited", "The API key has reached its limit of requests per minute.")
				return
			}
		}
		if !key.Scope.Allows(required) {
			writeError(w, http.StatusForbidden, "forbidden", "Insufficient API key scope.")
			return
		}
		next(w, r, key)
	}
}

func handleHealth(w http.ResponseWriter, _ *http.Request) {
	w.Header().Set("Content-Type", "application/json")
	_, _ = io.WriteString(w, `{"status":"ok"}`)
}

func methodNotAllowed(allow string) http.HandlerFunc {
	return func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Allow", allow)
		writeError(w, http.StatusMethodNotAllowed, "method_not_allowed", "Method not allowed.")
	}
}

// readJSON reports whether the body is a single JSON value that fits in input.
func readJSON(w http.ResponseWriter, r *http.Request, input any) bool {
	dec := json.NewDecoder(http.MaxBytesReader(w, r.Body, 16<<10))
	dec.DisallowUnknownFields()
	return dec.Decode(input) == nil && dec.Decode(new(any)) == io.EOF
}

func writeJSON(w http.ResponseWriter, status int, body any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	enc := json.NewEncoder(w)
	enc.SetEscapeHTML(false)
	_ = enc.Encode(body)
}

func writeError(w http.ResponseWriter, status int, code, message string) {
	writeJSON(w, status, map[string]string{"code": code, "message": message})
}

func internalError(w http.ResponseWriter, r *http.Request, err error) {
	if r.Context().Err() != nil {
		return
	}
	slog.ErrorContext(r.Context(), "API request failed", "route", r.Pattern, "error", err)
	writeError(w, http.StatusInternalServerError, "internal_error", "Internal server error.")
}
