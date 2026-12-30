package httpapi

import (
	"net/http"
	"net/url"
	"time"
	"unicode/utf8"

	"github.com/SebastianUrdaneguiBisalaya/peru-ruc-lookup/apps/api/internal/keys"
)

// clientHeader is how the MCP server says which client it is working for, with a name and
// a version encoded like a query string.
const clientHeader = "MCP-Client"

func (a api) recordClient(key keys.Key, r *http.Request) {
	values := r.Header.Values(clientHeader)
	if key.ID == "" || len(values) != 1 {
		return
	}
	// A client that cannot be read is still an unknown client.
	client, _ := url.ParseQuery(values[0])
	a.store.RecordClient(key.ID, client.Get("name"), client.Get("version"))
}

func parseOwner(query url.Values) (owner string, valid bool) {
	owner = query.Get("owner")
	return owner, !query.Has("owner") || len(query["owner"]) == 1 && owner != "" && utf8.RuneCountInString(owner) <= 100
}

func (a api) listClients(w http.ResponseWriter, r *http.Request) {
	query, err := url.ParseQuery(r.URL.RawQuery)
	limit, validLimit := queryInt(query, "limit", defaultLimit)
	offset, validOffset := queryInt(query, "offset", 0)
	owner, validOwner := parseOwner(query)
	if err != nil || !validLimit || !validOffset || !validOwner || limit < 1 || limit > maxLimit || offset < 0 {
		writeError(w, http.StatusBadRequest, "invalid_query", "Expected a limit from 1 to 100, a positive offset and an owner of up to 100 characters.")
		return
	}
	items, total, err := a.store.ListClients(r.Context(), owner, limit, offset)
	if err != nil {
		internalError(w, r, err)
		return
	}
	type body struct {
		Name       *string   `json:"name"`
		Version    *string   `json:"version"`
		LastUsedAt time.Time `json:"last_used_at"`
		Key        keyBody   `json:"key"`
	}
	bodies := make([]body, len(items))
	for i, item := range items {
		bodies[i] = body{optional(item.Name), optional(item.Version), item.At, newKeyBody(item.Key)}
	}
	writeJSON(w, http.StatusOK, struct {
		Items []body `json:"items"`
		Count int    `json:"count"`
		Total int    `json:"total"`
	}{bodies, len(bodies), total})
}
