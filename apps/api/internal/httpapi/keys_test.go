package httpapi

import (
	"bytes"
	"encoding/json"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"sync/atomic"
	"testing"

	"github.com/SebastianUrdaneguiBisalaya/peru-ruc-lookup/apps/api/internal/keys"
	"github.com/SebastianUrdaneguiBisalaya/peru-ruc-lookup/apps/api/internal/padron"
	"github.com/SebastianUrdaneguiBisalaya/peru-ruc-lookup/apps/api/internal/storage"
)

func TestKeyLifecycle(t *testing.T) {
	ctx := t.Context()
	path := filepath.Join(t.TempDir(), "live.db")
	owner := strings.Repeat("a", 32)
	open := func(secret string) *keys.Store {
		store, err := keys.Open(ctx, path, secret)
		if err != nil {
			t.Fatal(err)
		}
		return store
	}
	store := open(owner)
	router := NewRouter(store, nil, nil)
	request := func(method, path, token, body string, status int) []byte {
		t.Helper()
		r := httptest.NewRequest(method, path, strings.NewReader(body))
		if token != "" {
			r.Header.Set("Authorization", "Bearer "+token)
		}
		w := httptest.NewRecorder()
		router.ServeHTTP(w, r)
		if w.Code != status {
			t.Fatalf("%s %s: got %d, want %d", method, path, w.Code, status)
		}
		return w.Body.Bytes()
	}
	const endpoint = "/v1/keys"
	for _, token := range []string{"", "unknown"} {
		request("GET", endpoint, token, "", 401)
	}
	for _, body := range []string{"{", `{"name":"x","scope":"admin"}`, `{"name":" ","scope":"read"}`, `{"name":"x","scope":"write"} {}`, `{"name":"x","scope":"read","owner":" "}`,
		`{"name":"x","scope":"read","requests_per_minute":0}`, `{"name":"x","scope":"read","requests_per_minute":1000001}`,
		`{"name":"x","scope":"read","requests_per_minute":1.5}`, `{"name":"x","scope":"read","expires_at":"2020-01-01T00:00:00Z"}`,
		`{"name":"x","scope":"read","expires_at":"2099-01-01"}`, `{"name":"x","scope":"read","owner":"` + strings.Repeat("ñ", 101) + `"}`} {
		request("POST", endpoint, owner, body, 400)
	}
	type issued struct {
		keys.Key
		Secret string
	}
	var items []issued
	for _, scope := range []keys.Scope{keys.Read, keys.Write} {
		var item issued
		body := request("POST", endpoint, owner, `{"name":"app","scope":"`+string(scope)+`"}`, 201)
		if json.Unmarshal(body, &item) != nil || item.Name != "app" || item.Scope != scope || item.Secret == "" || item.ID == "" {
			t.Fatal("invalid create response")
		}
		items = append(items, item)
		request("GET", endpoint, item.Secret+"x", "", 401)
		request("GET", endpoint, item.Secret, "", 403)
		request("POST", endpoint, item.Secret, "", 403)
		request("DELETE", endpoint+"/"+item.ID, item.Secret, "", 403)
	}
	list := request("GET", endpoint, owner, "", 200)
	var entries []map[string]any
	if json.Unmarshal(list, &entries) != nil || len(entries) != 2 {
		t.Fatal("invalid list")
	}
	for i, item := range items {
		if len(entries[i]) != 9 || entries[i]["id"] != item.ID || entries[i]["created_at"] == nil || entries[i]["owner"] != nil || entries[i]["expires_at"] != nil || entries[i]["requests_per_minute"] != nil || entries[i]["revoked_at"] != nil || bytes.Contains(list, []byte(item.Secret)) {
			t.Fatal("unexpected key metadata")
		}
	}
	registry, err := storage.Open(ctx, path)
	if err != nil {
		t.Fatal(err)
	}
	defer registry.Close()
	for _, name := range []string{"First", "Second"} {
		if err := registry.Load(ctx, func(yield func(padron.Taxpayer) error) error {
			return yield(padron.Taxpayer{RUC: "12345678901", Name: name, Status: "ACTIVO"})
		}); err != nil {
			t.Fatal(err)
		}
	}
	request("DELETE", endpoint+"/"+items[0].ID, owner, "", 204)
	request("GET", endpoint, items[0].Secret, "", 401)
	if err := store.Close(); err != nil {
		t.Fatal(err)
	}
	data, err := os.ReadFile(path + ".keys.db")
	if err != nil || bytes.Contains(data, []byte(owner)) || bytes.Contains(data, []byte(items[1].Secret)) {
		t.Fatal("expected a separate database without plaintext secrets")
	}
	rotated := strings.Repeat("b", 32)
	store = open(rotated)
	defer store.Close()
	router = NewRouter(store, nil, nil)
	request("GET", endpoint, owner, "", 401)
	request("GET", endpoint, items[0].Secret, "", 401)
	request("GET", endpoint, items[1].Secret, "", 403)
	if !bytes.Contains(request("GET", endpoint, rotated, "", 200), []byte(items[1].ID)) {
		t.Fatal("missing key after restart")
	}
}

func TestScopes(t *testing.T) {
	for _, tt := range []struct {
		scope              keys.Scope
		read, write, admin bool
	}{
		{keys.Read, true, false, false}, {keys.Write, true, true, false}, {keys.Admin, true, true, true}, {"", false, false, false},
	} {
		if tt.scope.Allows(keys.Read) != tt.read || tt.scope.Allows(keys.Write) != tt.write || tt.scope.Allows(keys.Admin) != tt.admin {
			t.Errorf("incorrect permissions for %q", tt.scope)
		}
	}
}

func TestLimitAndExpiry(t *testing.T) {
	router, registry, _ := setupRouter(t)
	loadRow(t, registry, padron.Taxpayer{RUC: "00123456789", Name: "Example", Status: "ACTIVO"})
	const expiry = "2099-12-31T18:59:59-05:00"
	w := request(router, "POST", "/v1/keys", ownerKey, `{"name":"app","scope":"read","requests_per_minute":20,"expires_at":"`+expiry+`"}`)
	var key struct {
		Secret    string
		Limit     int    `json:"requests_per_minute"`
		ExpiresAt string `json:"expires_at"`
	}
	if w.Code != 201 || json.Unmarshal(w.Body.Bytes(), &key) != nil || key.Limit != 20 || key.ExpiresAt != "2099-12-31T23:59:59Z" {
		t.Fatalf("create: %d %s", w.Code, w.Body)
	}
	if list := request(router, "GET", "/v1/keys", ownerKey, "").Body.String(); !strings.Contains(list, `"requests_per_minute":20,"expires_at":"2099-12-31T23:59:59Z"`) {
		t.Errorf("list: %s", list)
	}

	var allowed, limited atomic.Int32
	var group sync.WaitGroup
	for range 60 {
		group.Go(func() {
			w := request(router, "GET", "/v1/ruc/00123456789", key.Secret, "")
			switch w.Code {
			case 200:
				allowed.Add(1)
			case 429:
				limited.Add(1)
				// One request is recovered every three seconds.
				if after := w.Header().Get("Retry-After"); after < "1" || after > "3" || !strings.Contains(w.Body.String(), "rate_limited") {
					t.Errorf("Retry-After = %q, %s", after, w.Body)
				}
			default:
				t.Errorf("%d %s", w.Code, w.Body)
			}
		})
	}
	group.Wait()
	// A slow computer may recover a request or two meanwhile.
	if n := allowed.Load(); n < 20 || n > 22 || n+limited.Load() != 60 {
		t.Errorf("%d allowed, %d limited", n, limited.Load())
	}
	// The MCP server checks the key this way, so it is not limited.
	if w := request(router, "GET", "/v1/keys", key.Secret, ""); w.Code != 403 {
		t.Errorf("a request that is not counted: %d", w.Code)
	}
	for range 60 {
		if w := request(router, "GET", "/v1/ruc/00123456789", ownerKey, ""); w.Code != 200 {
			t.Fatalf("the owner key is limited: %d", w.Code)
		}
	}
}
