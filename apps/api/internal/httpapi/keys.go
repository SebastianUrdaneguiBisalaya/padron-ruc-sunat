package httpapi

import (
	"net/http"
	"strings"
	"time"

	"github.com/SebastianUrdaneguiBisalaya/peru-ruc-lookup/apps/api/internal/keys"
)

type keyBody struct {
	ID                string     `json:"id"`
	Name              string     `json:"name"`
	Scope             keys.Scope `json:"scope"`
	Owner             *string    `json:"owner"`
	RequestsPerMinute *int       `json:"requests_per_minute"`
	ExpiresAt         *time.Time `json:"expires_at"`
	CreatedAt         *time.Time `json:"created_at"`
	LastUsedAt        *time.Time `json:"last_used_at"`
	RevokedAt         *time.Time `json:"revoked_at"`
}

func newKeyBody(key keys.Key) keyBody {
	return keyBody{
		ID:                key.ID,
		Name:              key.Name,
		Scope:             key.Scope,
		Owner:             optional(key.Owner),
		RequestsPerMinute: optional(key.RequestsPerMinute),
		ExpiresAt:         optional(key.ExpiresAt),
		CreatedAt:         optional(key.CreatedAt),
		LastUsedAt:        optional(key.LastUsedAt),
		RevokedAt:         optional(key.RevokedAt),
	}
}

// optional turns a zero value into null.
func optional[T comparable](value T) *T {
	var zero T
	if value == zero {
		return nil
	}
	return &value
}

func (a api) create(w http.ResponseWriter, r *http.Request) {
	var input struct {
		Name              string     `json:"name" validate:"required"`
		Scope             keys.Scope `json:"scope" validate:"oneof=read write"`
		Owner             *string    `json:"owner" validate:"omitnil,min=1,max=100"`
		RequestsPerMinute *int       `json:"requests_per_minute" validate:"omitnil,min=1,max=1000000"`
		ExpiresAt         *time.Time `json:"expires_at"`
	}
	if !readJSON(w, r, &input) {
		writeError(w, http.StatusBadRequest, "invalid_body", "Expected a JSON object with name and scope. The optional fields are owner, requests_per_minute and expires_at, a date such as 2027-12-31T23:59:59Z.")
		return
	}
	input.Name = strings.TrimSpace(input.Name)
	key := keys.Key{Name: input.Name, Scope: input.Scope}
	if input.Owner != nil {
		key.Owner = strings.TrimSpace(*input.Owner)
		input.Owner = &key.Owner
	}
	if input.RequestsPerMinute != nil {
		key.RequestsPerMinute = *input.RequestsPerMinute
	}
	if input.ExpiresAt != nil {
		key.ExpiresAt = input.ExpiresAt.Truncate(time.Second)
	}
	if a.validate.Struct(input) != nil || input.ExpiresAt != nil && !key.ExpiresAt.After(time.Now()) {
		writeError(w, http.StatusBadRequest, "invalid_key", "Provide a nonblank name, a read or write scope and, optionally, an owner of up to 100 characters, a limit from 1 to 1000000 requests per minute and a future expiry.")
		return
	}
	key, secret, err := a.store.Create(r.Context(), key)
	if err != nil {
		internalError(w, r, err)
		return
	}
	writeJSON(w, http.StatusCreated, struct {
		keyBody
		Secret string `json:"secret"`
	}{newKeyBody(key), secret})
}

func (a api) list(w http.ResponseWriter, r *http.Request) {
	items, err := a.store.List(r.Context())
	if err != nil {
		internalError(w, r, err)
		return
	}
	bodies := make([]keyBody, len(items))
	for i, key := range items {
		bodies[i] = newKeyBody(key)
	}
	writeJSON(w, http.StatusOK, bodies)
}

func (a api) revoke(w http.ResponseWriter, r *http.Request) {
	if err := a.store.Revoke(r.Context(), r.PathValue("id")); err != nil {
		internalError(w, r, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}
