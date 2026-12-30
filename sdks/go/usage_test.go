package peruruc

import (
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"slices"
	"testing"
	"time"
)

func TestUsage(t *testing.T) {
	const id = "0123456789abcdef0123456789abcdef"
	const key = `"id":"` + id + `","scope":"read","name":"demo","owner":"user-1","requests_per_minute":60,"expires_at":"2027-01-01T00:00:00Z","created_at":"2026-01-01T00:00:00Z","last_used_at":null,"revoked_at":null`
	const counts = `"requests":2,"errors":1,"rucs":3,"average_latency_ms":1.5`
	const empty = `"requests":0,"errors":0,"rucs":0,"average_latency_ms":null`
	var requests []string
	valid := true
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		body, _ := io.ReadAll(r.Body)
		requests = append(requests, r.URL.String()+string(body))
		switch {
		case r.Method == "POST":
			w.WriteHeader(201)
			io.WriteString(w, `{`+key+`,"secret":"once"}`)
		case r.URL.Path == "/v1/usage" && valid:
			io.WriteString(w, `{"items":[{"key":{`+key+`},`+counts+`}],"count":1,"total":9}`)
		case r.URL.Path == "/v1/usage/"+id && valid:
			io.WriteString(w, `{"key":{`+key+`},`+counts+`,"operations":[{"operation":"lookup",`+counts+`}],"points":[{"start":"2026-01-01T00:00:00-05:00",`+empty+`}]}`)
		case valid:
			w.WriteHeader(404)
			io.WriteString(w, `{"code":"key_not_found","message":"No key."}`)
		default:
			io.WriteString(w, `{"key":{`+key+`},`+counts+`}`)
		}
	}))
	defer server.Close()
	c, ctx := NewClient("owner", WithBaseURL(server.URL)), t.Context()

	expiry := time.Date(2027, 1, 1, 0, 0, 0, 0, time.UTC)
	created, err := c.CreateKey(ctx, "demo", Read, WithOwner("user-1"), WithRequestsPerMinute(60), WithExpiry(expiry))
	if err != nil || created.Owner == nil || *created.Owner != "user-1" || created.CreatedAt == nil || *created.RequestsPerMinute != 60 || !created.ExpiresAt.Equal(expiry) {
		t.Fatalf("create: %+v, %v", created, err)
	}
	page, err := c.ListUsage(ctx, UsageOptions{UsageRange{"2026-01-01", "2026-01-31", "America/Lima"}, "user-1", 1, 2})
	if err != nil || page.Count != 1 || page.Total != 9 || page.Items[0].RUCs != 3 || page.Items[0].Key.ID != id {
		t.Fatalf("list: %+v, %v", page, err)
	}
	detail, err := c.KeyUsage(ctx, id, KeyUsageOptions{Interval: Hourly})
	if err != nil || detail.Requests != 2 || *detail.AverageLatencyMS != 1.5 || detail.Operations[0].Operation != "lookup" || detail.Operations[0].Errors != 1 {
		t.Fatalf("usage: %+v, %v", detail, err)
	}
	if p := detail.Points[0]; !p.Start.Equal(time.Date(2026, 1, 1, 5, 0, 0, 0, time.UTC)) || p.AverageLatencyMS != nil {
		t.Errorf("point = %+v", p)
	}
	want := []string{
		`/v1/keys{"expires_at":"2027-01-01T00:00:00Z","name":"demo","owner":"user-1","requests_per_minute":60,"scope":"read"}`,
		"/v1/usage?from=2026-01-01&limit=1&offset=2&owner=user-1&timezone=America%2FLima&to=2026-01-31",
		"/v1/usage/" + id + "?interval=hour",
	}
	if !slices.Equal(requests, want) {
		t.Errorf("requests = %q", requests)
	}

	if _, err := c.KeyUsage(ctx, "fedcba9876543210fedcba9876543210", KeyUsageOptions{}); !errors.Is(err, ErrNotFound) {
		t.Errorf("missing key: %v", err)
	}
	if _, err := c.KeyUsage(ctx, "../keys", KeyUsageOptions{}); err == nil {
		t.Error("invalid ID accepted")
	}
	valid = false
	var failure *APIError
	if _, err := c.ListUsage(ctx, UsageOptions{}); !errors.As(err, &failure) {
		t.Errorf("invalid page: %v", err)
	}
	if _, err := c.KeyUsage(ctx, id, KeyUsageOptions{}); !errors.As(err, &failure) {
		t.Errorf("invalid usage: %v", err)
	}
}
