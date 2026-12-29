// Package httpapi exposes the API over HTTP.
package httpapi

import (
	"database/sql"
	"encoding/json"
	"errors"
	"io"
	"log/slog"
	"net/http"
	"strings"

	"github.com/go-playground/validator/v10"

	"github.com/SebastianUrdaneguiBisalaya/padron-ruc-sunat/apps/api/internal/keys"
	"github.com/SebastianUrdaneguiBisalaya/padron-ruc-sunat/apps/api/internal/storage"
)

// NewRouter returns the handler that serves every API route.
func NewRouter(store *keys.Store, registry *storage.Store, syncs Syncs) http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /healthz", handleHealth)
	a := api{store, registry, syncs, validator.New()}
	mux.Handle("GET /v1/ruc/{ruc}", a.require(keys.Read, a.lookup))
	mux.Handle("POST /v1/syncs", a.require(keys.Write, a.startSync))
	mux.Handle("GET /v1/syncs/latest", a.require(keys.Read, a.latestSync))
	mux.Handle("GET /v1/syncs/latest/events", a.require(keys.Read, a.syncEvents))
	mux.Handle("POST /v1/keys", a.require(keys.Admin, a.create))
	mux.Handle("GET /v1/keys", a.require(keys.Admin, a.list))
	mux.Handle("DELETE /v1/keys/{id}", a.require(keys.Admin, a.revoke))
	mux.HandleFunc("/healthz", methodNotAllowed("GET, HEAD"))
	mux.HandleFunc("/v1/ruc/{ruc}", methodNotAllowed("GET, HEAD"))
	mux.HandleFunc("/v1/syncs", methodNotAllowed("POST"))
	mux.HandleFunc("/v1/syncs/latest", methodNotAllowed("GET, HEAD"))
	mux.HandleFunc("/v1/syncs/latest/events", methodNotAllowed("GET, HEAD"))
	mux.HandleFunc("/v1/keys", methodNotAllowed("GET, HEAD, POST"))
	mux.HandleFunc("/v1/keys/{id}", methodNotAllowed("DELETE"))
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
	return func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		headers := r.Header.Values("Authorization")
		var scope keys.Scope
		if len(headers) == 1 {
			scheme, token, ok := strings.Cut(headers[0], " ")
			if ok && strings.EqualFold(scheme, "Bearer") && token != "" {
				var err error
				scope, err = a.store.Authenticate(r.Context(), token)
				if err != nil {
					internalError(w, r, err)
					return
				}
			}
		}
		if scope == "" {
			w.Header().Set("WWW-Authenticate", "Bearer")
			writeError(w, http.StatusUnauthorized, "unauthorized", "A valid API key is required.")
			return
		}
		if !scope.Allows(required) {
			writeError(w, http.StatusForbidden, "forbidden", "Insufficient API key scope.")
			return
		}
		next(w, r)
	}
}

func (a api) create(w http.ResponseWriter, r *http.Request) {
	var input struct {
		Name  string     `json:"name" validate:"required"`
		Scope keys.Scope `json:"scope" validate:"oneof=read write"`
	}
	dec := json.NewDecoder(http.MaxBytesReader(w, r.Body, 16<<10))
	dec.DisallowUnknownFields()
	if dec.Decode(&input) != nil || dec.Decode(new(any)) != io.EOF {
		writeError(w, http.StatusBadRequest, "invalid_body", "Expected a JSON object with name and scope.")
		return
	}
	input.Name = strings.TrimSpace(input.Name)
	if a.validate.Struct(input) != nil {
		writeError(w, http.StatusBadRequest, "invalid_key", "Provide a nonblank name and a read or write scope.")
		return
	}
	key, secret, err := a.store.Create(r.Context(), input.Name, input.Scope)
	if err != nil {
		internalError(w, r, err)
		return
	}
	writeJSON(w, http.StatusCreated, struct {
		keys.Key
		Secret string `json:"secret"`
	}{key, secret})
}

func (a api) list(w http.ResponseWriter, r *http.Request) {
	items, err := a.store.List(r.Context())
	if err != nil {
		internalError(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, items)
}

func (a api) revoke(w http.ResponseWriter, r *http.Request) {
	if err := a.store.Revoke(r.Context(), r.PathValue("id")); err != nil {
		internalError(w, r, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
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

func nullable(s sql.NullString) *string {
	if !s.Valid {
		return nil
	}
	return &s.String
}

func (a api) lookup(w http.ResponseWriter, r *http.Request) {
	ruc := r.PathValue("ruc")
	if a.validate.Var(ruc, "len=11,number") != nil {
		writeError(w, http.StatusBadRequest, "invalid_ruc", "RUC must contain exactly 11 ASCII digits.")
		return
	}
	row, err := a.registry.Lookup(r.Context(), ruc)
	switch {
	case errors.Is(err, storage.ErrNoData):
		w.Header().Set("Retry-After", "120")
		writeError(w, http.StatusServiceUnavailable, "no_data", "The registry has not been loaded yet.")
	case errors.Is(err, storage.ErrNotFound):
		writeError(w, http.StatusNotFound, "ruc_not_found", "RUC not found.")
	case err != nil:
		internalError(w, r, err)
	default:
		writeJSON(w, http.StatusOK, map[string]any{
			"ruc":         row.RUC,
			"name":        row.Name,
			"status":      row.Status,
			"condition":   nullable(row.Condition),
			"ubigeo":      nullable(row.Ubigeo),
			"street_type": nullable(row.StreetType),
			"street_name": nullable(row.StreetName),
			"zone_code":   nullable(row.ZoneCode),
			"zone_type":   nullable(row.ZoneType),
			"number":      nullable(row.Number),
			"interior":    nullable(row.Interior),
			"lot":         nullable(row.Lot),
			"apartment":   nullable(row.Apartment),
			"block":       nullable(row.Block),
			"kilometer":   nullable(row.Kilometer),
		})
	}
}
