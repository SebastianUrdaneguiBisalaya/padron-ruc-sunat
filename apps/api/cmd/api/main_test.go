package main

import (
	"net"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"testing"

	"github.com/SebastianUrdaneguiBisalaya/padron-ruc-sunat/apps/api/internal/storage"
)

func TestHealthcheckWhileStorageIsOpen(t *testing.T) {
	path := filepath.Join(t.TempDir(), "live.db")
	store, err := storage.Open(t.Context(), path)
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/healthz" {
			http.NotFound(w, r)
		}
	}))
	defer server.Close()
	_, port, err := net.SplitHostPort(server.Listener.Addr().String())
	if err != nil {
		t.Fatal(err)
	}
	t.Setenv("PORT", port)
	t.Setenv("API_ADMIN_KEY", "0123456789abcdef0123456789abcdef")
	t.Setenv("DATABASE_URL", "file:"+path)
	if err := run([]string{"healthcheck"}); err != nil {
		t.Fatal(err)
	}
}
