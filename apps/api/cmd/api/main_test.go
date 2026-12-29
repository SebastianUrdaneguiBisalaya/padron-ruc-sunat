package main

import (
	"bufio"
	"context"
	"errors"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/SebastianUrdaneguiBisalaya/padron-ruc-sunat/apps/api/internal/config"
	"github.com/SebastianUrdaneguiBisalaya/padron-ruc-sunat/apps/api/internal/download"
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

type blockedDownload struct {
	started  chan struct{}
	canceled chan struct{}
	release  chan struct{}
}

func (d blockedDownload) Download(ctx context.Context, _ string, _ download.Version, _ func(download.Progress)) (download.Version, error) {
	close(d.started)
	<-ctx.Done()
	close(d.canceled)
	<-d.release
	return download.Version{}, ctx.Err()
}

func TestServeDuringInitialSync(t *testing.T) {
	t.Run("shutdown", func(t *testing.T) { testInitialSync(t, false) })
	t.Run("listener failure", func(t *testing.T) { testInitialSync(t, true) })
}

func testInitialSync(t *testing.T, failListener bool) {
	cfg, err := config.Load(func(key string) string {
		return map[string]string{"API_ADMIN_KEY": strings.Repeat("a", 32)}[key]
	})
	if err != nil {
		t.Fatal(err)
	}
	cfg.DatabasePath = filepath.Join(t.TempDir(), "live.db")
	listener, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	defer listener.Close()

	ctx, cancel := context.WithCancel(t.Context())
	d := blockedDownload{make(chan struct{}), make(chan struct{}), make(chan struct{})}
	done := make(chan error, 1)
	go func() { done <- serveOn(ctx, cfg, listener, d) }()
	defer func() {
		cancel()
		close(d.release)
		select {
		case err := <-done:
			var want error
			if failListener {
				want = net.ErrClosed
			}
			if !errors.Is(err, want) {
				t.Errorf("serve error = %v, want %v", err, want)
			}
		case <-time.After(shutdownTimeout):
			t.Error("shutdown timed out")
		}
	}()

	select {
	case <-d.started:
	case <-time.After(shutdownTimeout):
		t.Fatal("initial sync did not start")
	}
	if err := healthcheck(listener.Addr().(*net.TCPAddr).Port); err != nil {
		t.Fatal(err)
	}
	if failListener {
		if err := listener.Close(); err != nil {
			t.Fatal(err)
		}
	} else {
		cancel()
	}
	select {
	case <-d.canceled:
	case <-time.After(shutdownTimeout):
		t.Fatal("download was not canceled")
	}
	// The job is still cleaning up. Its storage lock must still be held.
	if store, err := storage.Open(t.Context(), cfg.DatabasePath); err == nil {
		store.Close()
		t.Error("storage released before sync returned")
	}
}

func TestShutdownWithOpenStream(t *testing.T) {
	adminKey := strings.Repeat("a", 32)
	cfg, err := config.Load(func(key string) string {
		return map[string]string{"API_ADMIN_KEY": adminKey}[key]
	})
	if err != nil {
		t.Fatal(err)
	}
	cfg.DatabasePath = filepath.Join(t.TempDir(), "live.db")
	listener, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	defer listener.Close()

	ctx, cancel := context.WithCancel(t.Context())
	defer cancel()
	d := blockedDownload{make(chan struct{}), make(chan struct{}), make(chan struct{})}
	close(d.release)
	done := make(chan error, 1)
	go func() { done <- serveOn(ctx, cfg, listener, d) }()
	<-d.started

	req, err := http.NewRequestWithContext(t.Context(), "GET", "http://"+listener.Addr().String()+"/v1/syncs/latest/events", nil)
	if err != nil {
		t.Fatal(err)
	}
	req.Header.Set("Authorization", "Bearer "+adminKey)
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	defer resp.Body.Close()
	events := bufio.NewReader(resp.Body)
	if line, err := events.ReadString('\n'); err != nil || !strings.Contains(line, `"stage":"downloading"`) {
		t.Fatalf("event = %q, %v", line, err)
	}

	cancel()
	select {
	case err := <-done:
		if err != nil {
			t.Fatal(err)
		}
	case <-time.After(3 * time.Second):
		t.Fatal("the open stream delays the shutdown")
	}
	if _, err := io.Copy(io.Discard, events); err != nil {
		t.Errorf("the stream was cut: %v", err)
	}
}
