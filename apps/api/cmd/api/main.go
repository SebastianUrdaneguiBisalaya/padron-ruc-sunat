// Command api runs the peru-ruc-lookup HTTP API.
//
// "api healthcheck" probes a running instance and exits non-zero when it is
// unhealthy. The production image has no shell or curl, so Docker uses it.
package main

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"net"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/SebastianUrdaneguiBisalaya/peru-ruc-lookup/apps/api/internal/config"
	"github.com/SebastianUrdaneguiBisalaya/peru-ruc-lookup/apps/api/internal/download"
	"github.com/SebastianUrdaneguiBisalaya/peru-ruc-lookup/apps/api/internal/httpapi"
	"github.com/SebastianUrdaneguiBisalaya/peru-ruc-lookup/apps/api/internal/keys"
	"github.com/SebastianUrdaneguiBisalaya/peru-ruc-lookup/apps/api/internal/storage"
	"github.com/SebastianUrdaneguiBisalaya/peru-ruc-lookup/apps/api/internal/sync"
)

// Docker sends SIGKILL ten seconds after SIGTERM.
const shutdownTimeout = 8 * time.Second

func main() {
	slog.SetDefault(slog.New(slog.NewJSONHandler(os.Stdout, nil)))

	if err := run(os.Args[1:]); err != nil {
		slog.Error("fatal", "error", err)
		os.Exit(1)
	}
}

func run(args []string) error {
	cfg, err := config.Load(os.Getenv)
	if err != nil {
		return fmt.Errorf("load config: %w", err)
	}

	if len(args) > 0 {
		if args[0] == "healthcheck" {
			return healthcheck(cfg.Port)
		}
		return fmt.Errorf("unknown command %q", args[0])
	}

	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	done := make(chan error, 1)
	go func() { done <- serve(ctx, cfg) }()
	select {
	case err := <-done:
		return err
	case <-ctx.Done():
	}
	// Bound the entire process shutdown, including sync and storage cleanup.
	select {
	case err := <-done:
		return err
	case <-time.After(shutdownTimeout):
		return fmt.Errorf("API shutdown exceeded %s", shutdownTimeout)
	}
}

func serve(ctx context.Context, cfg config.Config) error {
	var lc net.ListenConfig
	listener, err := lc.Listen(ctx, "tcp", fmt.Sprintf(":%d", cfg.Port))
	if err != nil {
		return fmt.Errorf("listen: %w", err)
	}
	defer listener.Close()
	return serveOn(ctx, cfg, listener, download.New(download.SourceURL))
}

func serveOn(ctx context.Context, cfg config.Config, listener net.Listener, downloader sync.Downloader) error {
	store, err := storage.Open(ctx, cfg.DatabasePath)
	if err != nil {
		return fmt.Errorf("open storage: %w", err)
	}
	defer store.Close()
	keyStore, err := keys.Open(ctx, cfg.DatabasePath, cfg.AdminKey)
	if err != nil {
		return fmt.Errorf("open API keys: %w", err)
	}
	defer keyStore.Close()

	job, err := sync.New(store, downloader, cfg.DatabasePath, cfg.SyncWorkers)
	if err != nil {
		return fmt.Errorf("create sync job: %w", err)
	}

	journal, err := job.OpenJournal(ctx, cfg.DatabasePath)
	if err != nil {
		return err
	}
	defer journal.Close()
	scheduler, err := journal.Scheduler(ctx, cfg)
	if err != nil {
		return fmt.Errorf("load schedule: %w", err)
	}
	syncCtx, cancelSync := context.WithCancel(ctx)
	server := &http.Server{
		Addr:              listener.Addr().String(),
		Handler:           httpapi.NewRouter(keyStore, store, syncs{syncCtx, job, scheduler}),
		ReadHeaderTimeout: 5 * time.Second,
		ReadTimeout:       10 * time.Second,
		WriteTimeout:      10 * time.Second,
		IdleTimeout:       60 * time.Second,
	}

	syncDone := make(chan struct{})
	go func() {
		defer close(syncDone)
		scheduler.Run(syncCtx, store.Complete(), job.RunAs)
	}()
	defer func() {
		cancelSync()
		<-syncDone
		job.Wait()
	}()

	serveErr := make(chan error, 1)
	go func() { serveErr <- server.Serve(listener) }()
	slog.Info("api starting", "addr", server.Addr)

	select {
	case err := <-serveErr:
		return fmt.Errorf("serve: %w", err)
	case <-ctx.Done():
	}

	shutdownCtx, cancel := context.WithTimeout(context.Background(), shutdownTimeout)
	defer cancel()
	err = server.Shutdown(shutdownCtx)
	serveResult := <-serveErr
	if err != nil {
		return fmt.Errorf("shutdown: %w", err)
	}
	if !errors.Is(serveResult, http.ErrServerClosed) {
		return fmt.Errorf("serve: %w", serveResult)
	}
	return nil
}

// syncs lets a request start a sync that outlives it, until the API stops.
type syncs struct {
	ctx context.Context
	job *sync.Job
	*sync.Scheduler
}

func (s syncs) Start(actor sync.Actor) (sync.State, error) { return s.job.StartAs(s.ctx, actor) }

func (s syncs) Last() (sync.State, bool) { return s.job.Last() }

func (s syncs) Stopping() <-chan struct{} { return s.ctx.Done() }

func healthcheck(port int) error {
	client := http.Client{Timeout: 3 * time.Second}
	resp, err := client.Get(fmt.Sprintf("http://127.0.0.1:%d/healthz", port))
	if err != nil {
		return err
	}
	defer func() { _ = resp.Body.Close() }()
	if resp.StatusCode != http.StatusOK {
		return fmt.Errorf("unhealthy: status %d", resp.StatusCode)
	}
	return nil
}
