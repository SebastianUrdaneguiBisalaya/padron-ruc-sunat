package padronruc

import (
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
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
		if calls.Load() != 1 || (status == 0 && !errors.As(err, &network)) || (status != 0 && !errors.Is(err, &APIError{status})) {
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
		if _, err := client.Lookup(t.Context(), ruc); !errors.Is(err, &APIError{status}) {
			t.Errorf("lookup %s: %v", ruc, err)
		}
	}
}
