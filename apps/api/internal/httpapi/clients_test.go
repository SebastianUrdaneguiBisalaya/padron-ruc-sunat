package httpapi

import (
	"encoding/json"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/SebastianUrdaneguiBisalaya/peru-ruc-lookup/apps/api/internal/keys"
)

func TestMCPClients(t *testing.T) {
	_, registry, store := setupRouter(t)
	router := NewRouter(store, registry, &fakeSyncs{})
	key, secret, err := store.Create(t.Context(), keys.Key{Name: "app", Scope: keys.Read, Owner: "ana"})
	if err != nil {
		t.Fatal(err)
	}
	use := func(token string, clients ...string) {
		r := httptest.NewRequest("GET", "/v1/syncs/latest", nil)
		r.Header.Set("Authorization", "Bearer "+token)
		for _, client := range clients {
			r.Header.Add("MCP-Client", client)
		}
		router.ServeHTTP(httptest.NewRecorder(), r)
	}
	use(secret)                     // not from the MCP server
	use(secret, "name=a", "name=b") // ambiguous
	use("unknown", "name=intruder") // not authenticated
	use(ownerKey, "name=owner")     // not an issued key
	use(secret, "name=Mi+app%C3%A9&version=1.2")
	use(secret, "%zz")

	type page struct {
		Items []struct {
			Name, Version *string
			LastUsedAt    time.Time `json:"last_used_at"`
			Key           struct{ ID, Owner string }
		}
		Count, Total int
	}
	list := func(query string) (got page) {
		t.Helper()
		w := request(router, "GET", "/v1/mcp-clients"+query, ownerKey, "")
		if w.Code != 200 || json.Unmarshal(w.Body.Bytes(), &got) != nil || got.Items == nil || got.Count != len(got.Items) {
			t.Fatalf("%q: %d %s", query, w.Code, w.Body)
		}
		return got
	}
	got := list("?owner=ana")
	if got.Total != 2 {
		t.Fatalf("clients = %+v", got)
	}
	for _, item := range got.Items {
		known := item.Name != nil && *item.Name == "Mi appé" && item.Version != nil && *item.Version == "1.2"
		if (!known && (item.Name != nil || item.Version != nil)) || item.Key.ID != key.ID || item.Key.Owner != "ana" || item.LastUsedAt.IsZero() {
			t.Errorf("client = %+v", item)
		}
	}
	if got := list("?limit=1&offset=1"); got.Count != 1 || got.Total != 2 {
		t.Errorf("page = %+v", got)
	}
	if got := list("?owner=other"); got.Total != 0 {
		t.Errorf("other owner = %+v", got)
	}
	for _, query := range []string{"limit=0", "limit=101", "offset=-1", "owner=", "owner=a&owner=b", "limit=%zz"} {
		if w := request(router, "GET", "/v1/mcp-clients?"+query, ownerKey, ""); w.Code != 400 {
			t.Errorf("%s: %d", query, w.Code)
		}
	}
	if w := request(router, "GET", "/v1/mcp-clients", secret, ""); w.Code != 403 {
		t.Errorf("read scope: %d", w.Code)
	}
	if w := request(router, "POST", "/v1/mcp-clients", ownerKey, ""); w.Code != 405 {
		t.Errorf("method: %d", w.Code)
	}
}
