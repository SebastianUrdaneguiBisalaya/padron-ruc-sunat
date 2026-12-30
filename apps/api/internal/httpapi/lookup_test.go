package httpapi

import (
	"database/sql"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"reflect"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/SebastianUrdaneguiBisalaya/peru-ruc-lookup/apps/api/internal/keys"
	"github.com/SebastianUrdaneguiBisalaya/peru-ruc-lookup/apps/api/internal/padron"
	"github.com/SebastianUrdaneguiBisalaya/peru-ruc-lookup/apps/api/internal/storage"
)

const ownerKey = "test-owner-key-0123456789abcdef012345"
const lookupPath = "/v1/ruc/00123456789"

func setupRouter(t *testing.T) (http.Handler, *storage.Store, *keys.Store) {
	t.Helper()
	path := filepath.Join(t.TempDir(), "live.db")
	registry, err := storage.Open(t.Context(), path)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { registry.Close() })
	store, err := keys.Open(t.Context(), path, ownerKey)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { store.Close() })
	return NewRouter(store, registry, nil), registry, store
}

func request(router http.Handler, method, path, token, body string) *httptest.ResponseRecorder {
	r := httptest.NewRequest(method, path, strings.NewReader(body))
	if token != "" {
		r.Header.Set("Authorization", "Bearer "+token)
	}
	w := httptest.NewRecorder()
	router.ServeHTTP(w, r)
	return w
}

func loadRow(t *testing.T, registry *storage.Store, row padron.Taxpayer) {
	t.Helper()
	if err := registry.Load(t.Context(), func(yield func(padron.Taxpayer) error) error { return yield(row) }); err != nil {
		t.Fatal(err)
	}
}

func TestLookup(t *testing.T) {
	router, registry, store := setupRouter(t)
	const name = `PEÑA & "CAFÉ" <LIMA> | SUR`
	loadRow(t, registry, padron.Taxpayer{RUC: "00123456789", Name: name, Status: "ACTIVO", Ubigeo: sql.NullString{String: "010101", Valid: true}, Number: sql.NullString{String: "S/N", Valid: true}})
	want := map[string]any{"ruc": "00123456789", "name": name, "status": "ACTIVO", "condition": nil, "ubigeo": "010101", "street_type": nil, "street_name": nil, "zone_code": nil, "zone_type": nil, "number": "S/N", "interior": nil, "lot": nil, "apartment": nil, "block": nil, "kilometer": nil}
	for _, scope := range []keys.Scope{keys.Read, keys.Write, keys.Admin} {
		token := ownerKey
		if scope != keys.Admin {
			_, secret, err := store.Create(t.Context(), keys.Key{Name: "test", Scope: scope})
			if err != nil {
				t.Fatal(err)
			}
			token = secret
		}
		w := request(router, "GET", lookupPath, token, "")
		var got map[string]any
		if w.Code != 200 || w.Header().Get("Cache-Control") != "no-store" || w.Header().Get("Content-Type") != "application/json" || !strings.Contains(w.Body.String(), "<LIMA>") || json.Unmarshal(w.Body.Bytes(), &got) != nil || !reflect.DeepEqual(got, want) {
			t.Errorf("%s: %d %s", scope, w.Code, w.Body)
		}
	}
}

func TestAPIErrors(t *testing.T) {
	router, registry, store := setupRouter(t)
	_, read, err := store.Create(t.Context(), keys.Key{Name: "test", Scope: keys.Read})
	if err != nil {
		t.Fatal(err)
	}
	check := func(method, path, token, body string, status int, code string) *httptest.ResponseRecorder {
		t.Helper()
		w := request(router, method, path, token, body)
		var got map[string]string
		if w.Code != status || w.Header().Get("Content-Type") != "application/json" || json.Unmarshal(w.Body.Bytes(), &got) != nil || len(got) != 2 || got["code"] != code || got["message"] == "" {
			t.Fatalf("%s %s: expected %d %s, got %d %s", method, path, status, code, w.Code, w.Body)
		}
		if status == 401 && w.Header().Get("WWW-Authenticate") != "Bearer" {
			t.Error("missing challenge")
		}
		if code != "route_not_found" && status != 405 && w.Header().Get("Cache-Control") != "no-store" {
			t.Error("missing no-store")
		}
		return w
	}
	for _, token := range []string{"", "bad", ownerKey} {
		check("GET", "/unknown", token, "", 404, "route_not_found")
	}
	for path, allow := range map[string]string{lookupPath: "GET, HEAD", "/v1/ruc": "GET, HEAD", "/v1/ruc/batch": "POST", "/healthz": "GET, HEAD", "/v1/keys": "GET, HEAD, POST", "/v1/keys/id": "DELETE"} {
		if check("PUT", path, "", "", 405, "method_not_allowed").Header().Get("Allow") != allow {
			t.Errorf("wrong Allow for %s", path)
		}
	}
	check("POST", "/v1/keys", ownerKey, "{", 400, "invalid_body")
	check("POST", "/v1/keys", ownerKey, "{}", 400, "invalid_key")
	check("GET", "/v1/keys", read, "", 403, "forbidden")
	check("GET", lookupPath, "", "", 401, "unauthorized")
	for _, ruc := range []string{"1234567890", "123456789012", "1234567890x", "+1234567890", "１２３４５６７８９０１"} {
		check("GET", "/v1/ruc/"+ruc, "bad", "", 401, "unauthorized")
		check("GET", "/v1/ruc/"+ruc, read, "", 400, "invalid_ruc")
	}
	if check("GET", "/v1/ruc/batch", read, "", 405, "method_not_allowed").Header().Get("Allow") != "POST" {
		t.Error("wrong Allow for a GET batch")
	}
	check("POST", "/v1/ruc/batch", "", `{"rucs":["00123456789"]}`, 401, "unauthorized")
	check("POST", "/v1/ruc/batch", read, `{"rucs":["00123456789"]}`, 503, "no_data")
	check("POST", "/v1/ruc/batch", read, `{"rucs":["bad"]}`, 503, "no_data")
	for _, body := range []string{"", "[]", "{}", `{"rucs":null}`, `{"rucs":[]}`, `{"rucs":"00123456789"}`, `{"rucs":[123]}`, `{"rucs":[null]}`, `{"rucs":["1"],"extra":1}`, `{"rucs":["1"]} {}`, `{"rucs":["1"` + strings.Repeat(`,"1"`, 100) + `]}`, `{"rucs":["` + strings.Repeat("1", 16<<10) + `"]}`} {
		check("POST", "/v1/ruc/batch", read, body, 400, "invalid_body")
	}
	check("GET", "/v1/ruc", "", "", 401, "unauthorized")
	check("GET", "/v1/ruc", read, "", 503, "no_data")
	for _, query := range []string{"limit=0", "limit=101", "limit=x", "limit=", "limit=1&limit=2", "offset=-1", "offset=1.5", "offset=99999999999999999999", "offset=0&after=00123456789", "limit=%zz", "search=", "search=%20", "search=a&search=b", "search=a%zz", "search=" + strings.Repeat("a", 101), "search=" + strings.Repeat("ab+", 11)} {
		check("GET", "/v1/ruc?"+query, read, "", 400, "invalid_query")
	}
	for _, query := range []string{"after=", "after=123", "after=0012345678x", "after=00123456789&after=00123456789"} {
		check("GET", "/v1/ruc?"+query, read, "", 400, "invalid_ruc")
	}
	if check("GET", lookupPath, read, "", 503, "no_data").Header().Get("Retry-After") != "120" {
		t.Error("missing retry delay")
	}
	loadRow(t, registry, padron.Taxpayer{RUC: "11111111111", Name: "Other", Status: "ACTIVO"})
	check("GET", lookupPath, "", "", 401, "unauthorized")
	check("GET", lookupPath, read, "", 404, "ruc_not_found")
	check("GET", "/v1/ruc/", read, "", 404, "route_not_found")
	if err := registry.Close(); err != nil {
		t.Fatal(err)
	}
	if w := check("GET", lookupPath, read, "", 500, "internal_error"); !strings.Contains(w.Body.String(), `"Internal server error."`) {
		t.Error("unexpected internal error details")
	}
}

func TestLookupMany(t *testing.T) {
	router, registry, _ := setupRouter(t)
	loadRow(t, registry, padron.Taxpayer{RUC: "00123456789", Name: "Example", Status: "ACTIVO"})
	w := request(router, "POST", "/v1/ruc/batch", ownerKey, `{"rucs":["99999999999","00123456789","","<b>","00123456789"]}`)
	var got struct{ Results []map[string]any }
	if w.Code != 200 || w.Header().Get("Cache-Control") != "no-store" || json.Unmarshal(w.Body.Bytes(), &got) != nil || len(got.Results) != 5 {
		t.Fatalf("%d %s", w.Code, w.Body)
	}
	for i, want := range [][2]string{{"99999999999", "not_found"}, {"00123456789", "found"}, {"", "invalid"}, {"<b>", "invalid"}, {"00123456789", "found"}} {
		result := got.Results[i]
		taxpayer, found := result["taxpayer"].(map[string]any)
		if len(result) != 3 || result["ruc"] != want[0] || result["status"] != want[1] || found != (want[1] == "found") || (found && (len(taxpayer) != 15 || taxpayer["ruc"] != want[0])) {
			t.Errorf("result %d = %v, want %v", i, result, want)
		}
	}
	all := `{"rucs":["1"` + strings.Repeat(`,"1"`, 99) + `]}`
	if w := request(router, "POST", "/v1/ruc/batch", ownerKey, all); w.Code != 200 {
		t.Errorf("100 RUCs: %d %s", w.Code, w.Body)
	}
}

func TestListTaxpayers(t *testing.T) {
	router, registry, _ := setupRouter(t)
	err := registry.Load(t.Context(), func(yield func(padron.Taxpayer) error) error {
		for i := 119; i >= 0; i-- {
			if err := yield(padron.Taxpayer{RUC: fmt.Sprintf("%011d", i), Name: "Example", Status: "ACTIVO"}); err != nil {
				return err
			}
		}
		return nil
	})
	if err != nil {
		t.Fatal(err)
	}
	for _, tt := range []struct {
		query        string
		first, count int
	}{
		{"", 0, 50},
		{"?limit=100", 0, 100},
		{"?limit=100&offset=100", 100, 20},
		{"?offset=120", 0, 0},
		{"?limit=2&after=00000000099", 100, 2},
		{"?limit=2&search=EX%C3%81MPLE", 0, 2},
		{"?limit=100&offset=100&search=exam", 100, 20},
		{"?limit=2&after=00000000099&search=exam", 100, 2},
	} {
		w := request(router, "GET", "/v1/ruc"+tt.query, ownerKey, "")
		var got struct {
			Items []map[string]any
			Count int
			Total int
		}
		if w.Code != 200 || json.Unmarshal(w.Body.Bytes(), &got) != nil || got.Items == nil || got.Count != tt.count || len(got.Items) != tt.count || got.Total != 120 {
			t.Errorf("%q: %d %s", tt.query, w.Code, w.Body)
			continue
		}
		for i, item := range got.Items {
			if item["ruc"] != fmt.Sprintf("%011d", tt.first+i) || len(item) != 15 {
				t.Errorf("%q: item %d = %v", tt.query, i, item)
			}
		}
	}
}

func TestLookupDuringReplacement(t *testing.T) {
	router, registry, _ := setupRouter(t)
	rows := []padron.Taxpayer{
		{RUC: "00123456789", Name: "First", Status: "ACTIVO"},
		{RUC: "00123456789", Name: "Second", Status: "BAJA", Lot: sql.NullString{String: "07", Valid: true}},
	}
	var bodies [2]string
	for i, row := range rows {
		loadRow(t, registry, row)
		bodies[i] = request(router, "GET", lookupPath, ownerKey, "").Body.String()
	}
	if bodies[0] == bodies[1] {
		t.Fatal("identical snapshots")
	}
	server := httptest.NewServer(router)
	defer server.Close()
	client := server.Client()
	client.Timeout = 5 * time.Second
	stop := make(chan struct{})
	seen := make(chan string, 4)
	var readers sync.WaitGroup
	defer func() { close(stop); readers.Wait() }()
	for range 4 {
		readers.Go(func() {
			for {
				req, err := http.NewRequestWithContext(t.Context(), "GET", server.URL+lookupPath, nil)
				if err != nil {
					t.Error(err)
					return
				}
				req.Header.Set("Authorization", "Bearer "+ownerKey)
				res, err := client.Do(req)
				if err != nil {
					t.Error(err)
					return
				}
				data, err := io.ReadAll(res.Body)
				res.Body.Close()
				body := string(data)
				if err != nil || res.StatusCode != 200 || (body != bodies[0] && body != bodies[1]) {
					t.Errorf("unexpected lookup: %d %s %v", res.StatusCode, body, err)
					return
				}
				select {
				case <-stop:
					return
				case seen <- body:
				default:
				}
			}
		})
	}
	for i := range 7 {
		expected := (i + 1) % 2
		deadline := time.After(5 * time.Second)
		for {
			select {
			case <-deadline:
				t.Fatal("readers did not observe the published snapshot")
			case body := <-seen:
				if body != bodies[expected] {
					continue
				}
			}
			break
		}
		if i < 6 {
			loadRow(t, registry, rows[i%2])
		}
	}
}
