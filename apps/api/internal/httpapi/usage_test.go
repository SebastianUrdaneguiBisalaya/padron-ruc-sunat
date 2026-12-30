package httpapi

import (
	"encoding/json"
	"net/url"
	"strings"
	"testing"
	"time"

	"github.com/SebastianUrdaneguiBisalaya/peru-ruc-lookup/apps/api/internal/padron"
)

func TestUsage(t *testing.T) {
	_, registry, store := setupRouter(t)
	router := NewRouter(store, registry, &fakeSyncs{})
	loadRow(t, registry, padron.Taxpayer{RUC: "00123456789", Name: "Example", Status: "ACTIVO"})
	var key struct{ ID, Secret, Owner string }
	w := request(router, "POST", "/v1/keys", ownerKey, `{"name":"app","scope":"read","owner":" user-1 "}`)
	if w.Code != 201 || json.Unmarshal(w.Body.Bytes(), &key) != nil || key.Owner != "user-1" {
		t.Fatalf("create: %d %s", w.Code, w.Body)
	}
	for _, r := range []struct {
		method, path, body string
		status             int
	}{
		{"GET", "/v1/ruc/00123456789", "", 200},
		{"GET", "/v1/ruc/99999999999", "", 404}, // not an error
		{"GET", "/v1/ruc/1", "", 400},
		{"POST", "/v1/ruc/batch", `{"rucs":["00123456789","99999999999","x"]}`, 200},
		{"GET", "/v1/ruc", "", 200},
		{"GET", "/v1/ruc?search=example", "", 200},
		{"POST", "/v1/syncs", "", 403},
		// These are not usage.
		{"GET", "/v1/syncs/latest", "", 404},
		{"GET", "/v1/keys", "", 403},
		{"GET", "/v1/usage", "", 403},
		{"GET", "/v1/usage/" + key.ID, "", 403},
	} {
		if w := request(router, r.method, r.path, key.Secret, r.body); w.Code != r.status {
			t.Fatalf("%s %s: %d %s", r.method, r.path, w.Code, w.Body)
		}
	}
	request(router, "GET", "/v1/ruc/00123456789", ownerKey, "") // the owner key is not counted

	type counts struct {
		Requests, Errors, RUCs int
		Latency                *float64 `json:"average_latency_ms"`
	}
	var detail struct {
		counts
		Key        map[string]any
		Operations []struct {
			Operation string
			counts
		}
		Points []struct {
			Start time.Time
			counts
		}
	}
	w = request(router, "GET", "/v1/usage/"+key.ID+"?timezone=America/Lima", ownerKey, "")
	if w.Code != 200 || json.Unmarshal(w.Body.Bytes(), &detail) != nil {
		t.Fatalf("usage: %d %s", w.Code, w.Body)
	}
	if detail.Requests != 7 || detail.Errors != 2 || detail.RUCs != 4 || detail.Latency == nil || detail.Key["owner"] != "user-1" || detail.Key["last_used_at"] == nil {
		t.Errorf("usage: %s", w.Body)
	}
	var operations []string
	for _, o := range detail.Operations {
		operations = append(operations, o.Operation)
	}
	if got := strings.Join(operations, " "); got != "list lookup lookup_many search start_sync" {
		t.Errorf("operations = %s", got)
	}
	last := detail.Points[len(detail.Points)-1]
	if _, offset := last.Start.Zone(); len(detail.Points) != 30 || offset != -5*3600 || last.Requests != 7 || detail.Points[0].Requests != 0 || detail.Points[0].Latency != nil {
		t.Errorf("points: %s", w.Body)
	}

	for query, total := range map[string]int{"": 1, "?owner=user-1": 1, "?owner=other": 0} {
		var page struct {
			Items []struct {
				counts
				Key map[string]any
			}
			Count, Total int
		}
		w := request(router, "GET", "/v1/usage"+query, ownerKey, "")
		if w.Code != 200 || json.Unmarshal(w.Body.Bytes(), &page) != nil || page.Items == nil || page.Count != total || page.Total != total || len(page.Items) != total {
			t.Errorf("%q: %d %s", query, w.Code, w.Body)
		} else if total == 1 && (page.Items[0].Requests != 7 || page.Items[0].Key["id"] != key.ID || len(page.Items[0].Key) != 9) {
			t.Errorf("%q: %s", query, w.Body)
		}
	}

	if w := request(router, "GET", "/v1/usage/other", ownerKey, ""); w.Code != 404 || !strings.Contains(w.Body.String(), "key_not_found") {
		t.Errorf("unknown key: %d %s", w.Code, w.Body)
	}
	for _, query := range []string{
		"from=2026-01-01&to=2027-01-01", "from=2026-02-02&to=2026-02-01", "from=2026-02-30", "from=", "to=x",
		"from=2026-01-01&from=2026-01-02", "timezone=Mars/Base", "timezone=Local", "timezone=", "from=%zz",
	} {
		for _, path := range []string{"/v1/usage", "/v1/usage/" + key.ID} {
			if w := request(router, "GET", path+"?"+query, ownerKey, ""); w.Code != 400 || !strings.Contains(w.Body.String(), "invalid_query") {
				t.Errorf("%s?%s: %d %s", path, query, w.Code, w.Body)
			}
		}
	}
	for _, path := range []string{
		"/v1/usage?limit=0", "/v1/usage?limit=101", "/v1/usage?offset=-1", "/v1/usage?owner=",
		"/v1/usage/" + key.ID + "?interval=week", "/v1/usage/" + key.ID + "?interval=hour&from=2026-01-01&to=2026-02-01",
	} {
		if w := request(router, "GET", path, ownerKey, ""); w.Code != 400 {
			t.Errorf("%s: %d %s", path, w.Code, w.Body)
		}
	}
	if w := request(router, "GET", "/v1/usage/"+key.ID+"?interval=hour&from=2026-01-01&to=2026-01-31", ownerKey, ""); w.Code != 200 || strings.Count(w.Body.String(), `"start"`) != 31*24 {
		t.Errorf("31 days by hour: %d", w.Code)
	}
}

// Every hour of a range has to fall in one of its buckets, also where clocks change.
func TestPeriodBuckets(t *testing.T) {
	now := time.Date(2026, 6, 15, 3, 0, 0, 0, time.UTC)
	for _, zone := range []string{"UTC", "America/Lima", "America/Santiago", "America/Havana", "Asia/Kathmandu", "Europe/Madrid"} {
		for _, hourly := range []bool{false, true} {
			p, ok := parsePeriod(url.Values{"from": {"2026-01-01"}, "to": {"2026-12-31"}, "timezone": {zone}}, now)
			if !ok {
				t.Fatal(zone)
			}
			known := map[time.Time]bool{}
			for _, start := range p.buckets(hourly) {
				known[start] = true
			}
			if want := 365; !hourly && len(known) != want {
				t.Errorf("%s: %d days", zone, len(known))
			}
			for h := p.start.Truncate(time.Hour); h.Before(p.end.Truncate(time.Hour)); h = h.Add(time.Hour) {
				if hour := h.UTC(); !known[p.bucket(hour, hourly)] {
					t.Errorf("%s, hourly %t: %v has no bucket", zone, hourly, hour)
					break
				}
			}
		}
	}
	// It is still June 14 in Lima.
	p, ok := parsePeriod(url.Values{"timezone": {"America/Lima"}}, now)
	if !ok || p.start.Format(time.DateOnly) != "2026-05-16" || p.end.Format(time.DateOnly) != "2026-06-15" {
		t.Errorf("default period = %+v", p)
	}
	if _, ok := parsePeriod(url.Values{"from": {"2025-06-16"}, "to": {"2026-06-15"}}, now); !ok {
		t.Error("12 months are rejected")
	}
}
