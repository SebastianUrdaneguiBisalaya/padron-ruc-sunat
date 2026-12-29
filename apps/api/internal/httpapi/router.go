// Package httpapi exposes the API over HTTP.
package httpapi

import (
	"encoding/json"
	"io"
	"net/http"
	"strings"

	"github.com/go-playground/validator/v10"

	"github.com/SebastianUrdaneguiBisalaya/padron-ruc-sunat/apps/api/internal/keys"
)

// NewRouter returns the handler that serves every API route.
func NewRouter(store *keys.Store) http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /healthz", handleHealth)
	a := api{store, validator.New()}
	mux.Handle("POST /v1/keys", a.require(keys.Admin, a.create))
	mux.Handle("GET /v1/keys", a.require(keys.Admin, a.list))
	mux.Handle("DELETE /v1/keys/{id}", a.require(keys.Admin, a.revoke))
	return mux
}

type api struct {
	store    *keys.Store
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
					w.WriteHeader(http.StatusInternalServerError)
					return
				}
			}
		}
		if scope == "" {
			w.Header().Set("WWW-Authenticate", "Bearer")
			w.WriteHeader(http.StatusUnauthorized)
			return
		}
		if !scope.Allows(required) {
			w.WriteHeader(http.StatusForbidden)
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
		w.WriteHeader(http.StatusBadRequest)
		return
	}
	input.Name = strings.TrimSpace(input.Name)
	if a.validate.Struct(input) != nil {
		w.WriteHeader(http.StatusBadRequest)
		return
	}
	key, secret, err := a.store.Create(r.Context(), input.Name, input.Scope)
	if err != nil {
		w.WriteHeader(http.StatusInternalServerError)
		return
	}
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(http.StatusCreated)
	_ = json.NewEncoder(w).Encode(struct {
		keys.Key
		Secret string `json:"secret"`
	}{key, secret})
}

func (a api) list(w http.ResponseWriter, r *http.Request) {
	items, err := a.store.List(r.Context())
	if err != nil {
		w.WriteHeader(http.StatusInternalServerError)
		return
	}
	w.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(w).Encode(items)
}

func (a api) revoke(w http.ResponseWriter, r *http.Request) {
	if err := a.store.Revoke(r.Context(), r.PathValue("id")); err != nil {
		w.WriteHeader(http.StatusInternalServerError)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func handleHealth(w http.ResponseWriter, _ *http.Request) {
	w.Header().Set("Content-Type", "application/json")
	_, _ = io.WriteString(w, `{"status":"ok"}`)
}
