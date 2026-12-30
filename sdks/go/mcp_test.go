package peruruc

import (
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"
)

func TestListMCPClients(t *testing.T) {
	const item = `{"name":"Assistant","version":null,"last_used_at":"2026-01-01T00:00:00Z","key":{"id":"0123456789abcdef0123456789abcdef","name":"demo","scope":"read"}}`
	count := "1"
	var last string
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		last = r.URL.String()
		io.WriteString(w, `{"items":[`+item+`],"count":`+count+`,"total":9}`)
	}))
	defer server.Close()
	c := NewClient("owner", WithBaseURL(server.URL))
	page, err := c.ListMCPClients(t.Context(), MCPClientOptions{"ana", 1, 2})
	if err != nil || page.Count != 1 || page.Total != 9 || last != "/v1/mcp-clients?limit=1&offset=2&owner=ana" {
		t.Fatalf("%s: %+v, %v", last, page, err)
	}
	got := page.Items[0]
	if got.Name == nil || *got.Name != "Assistant" || got.Version != nil || got.Key.Name != "demo" || !got.LastUsedAt.Equal(time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC)) {
		t.Errorf("client = %+v", got)
	}
	count = "2"
	var failure *APIError
	if _, err := c.ListMCPClients(t.Context(), MCPClientOptions{}); !errors.As(err, &failure) {
		t.Errorf("invalid page: %v", err)
	}
}
