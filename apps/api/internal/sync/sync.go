// Package sync downloads the padrón and loads it into the storage.
package sync

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"os"
	"sync"
	"time"

	"github.com/SebastianUrdaneguiBisalaya/peru-ruc-lookup/apps/api/internal/download"
	"github.com/SebastianUrdaneguiBisalaya/peru-ruc-lookup/apps/api/internal/padron"
)

// defaultMinRows is the fewest valid rows a padrón can plausibly have. It had
// 18.6 million in December 2026 and only grows.
const defaultMinRows = 15_000_000

var (
	// ErrRunning means that another sync has not finished yet.
	ErrRunning = errors.New("a sync is already running")
	// ErrTooFewRows means that the new padrón was discarded for being too small.
	ErrTooFewRows = errors.New("implausibly few rows")

	errInterrupted = errors.New("interrupted by a restart")
)

// Store is where the padrón is loaded. Load must keep the previous data unless
// source succeeds.
type Store interface {
	// Complete reports whether the store needs nothing until SUNAT publishes a new file.
	Complete() bool
	Load(ctx context.Context, source func(yield func(padron.Taxpayer) error) error) error
}

// Downloader writes the padrón zip to path, or returns download.ErrUnchanged.
type Downloader interface {
	Download(ctx context.Context, path string, known download.Version, report func(download.Progress)) (download.Version, error)
}

// Job runs syncs, one at a time.
type Job struct {
	store      Store
	downloader Downloader
	workers    int
	minRows    int
	zipPath    string
	statePath  string

	journal *Journal
	running sync.Mutex

	starting   sync.Mutex // orders Start and Wait
	background sync.WaitGroup

	mu    sync.Mutex // guards saved
	saved savedState
}

// New returns a Job that parses with the given number of workers. It keeps the
// downloaded zip and the state of the last sync next to databasePath, and
// recovers from a sync that a restart interrupted.
func New(store Store, downloader Downloader, databasePath string, workers int) (*Job, error) {
	j := &Job{
		store:      store,
		downloader: downloader,
		workers:    workers,
		minRows:    defaultMinRows,
		zipPath:    databasePath + ".zip",
		statePath:  databasePath + ".sync.json",
	}
	for _, leftover := range []string{j.zipPath, j.zipPath + ".part"} {
		if err := os.Remove(leftover); err != nil && !errors.Is(err, os.ErrNotExist) {
			return nil, fmt.Errorf("remove interrupted download: %w", err)
		}
	}

	saved, err := readState(j.statePath)
	if err != nil {
		// Losing the state only costs a download, so it must not stop the API.
		slog.Warn("sync state ignored", "error", err)
	}
	j.saved = saved
	if saved.Last != nil && saved.Last.Status == StatusRunning {
		last := *saved.Last
		last.finish(StatusFailed, errInterrupted)
		j.save(last, saved.Version)
	}
	return j, nil
}

// Last returns the state of the current or most recent sync, and false when
// there has been none. A running sync includes its progress.
func (j *Job) Last() (State, bool) {
	j.mu.Lock()
	defer j.mu.Unlock()
	if j.saved.Last == nil {
		return State{}, false
	}
	return *j.saved.Last, true
}

// Run does a whole sync and waits for it. It returns ErrRunning, and changes
// nothing, while another one is running. A padrón that has not changed since the
// last successful sync is not an error. On failure the previous data stays.
func (j *Job) Run(ctx context.Context) error {
	return j.RunAs(ctx, Actor{Source: "schedule"})
}

// RunAs associates the accepted run with its trigger.
func (j *Job) RunAs(ctx context.Context, actor Actor) error {
	if !j.running.TryLock() {
		return ErrRunning
	}
	defer j.running.Unlock()
	state, err := j.begin(ctx, actor)
	if err != nil {
		return err
	}
	return j.run(ctx, state)
}

// Start does the same as Run in the background and returns the state of the new
// sync at once. The sync lasts until it ends or ctx is cancelled, so ctx must not
// be that of a request. Its owner cancels ctx and calls Wait.
func (j *Job) Start(ctx context.Context) (State, error) {
	return j.StartAs(ctx, Actor{Source: "api_key"})
}

// StartAs attributes the background run to its caller.
func (j *Job) StartAs(ctx context.Context, actor Actor) (State, error) {
	if !j.running.TryLock() {
		return State{}, ErrRunning
	}
	j.starting.Lock()
	defer j.starting.Unlock()
	if err := ctx.Err(); err != nil {
		j.running.Unlock()
		return State{}, err
	}
	state, err := j.begin(ctx, actor)
	if err != nil {
		j.running.Unlock()
		return State{}, err
	}
	j.background.Go(func() {
		defer j.running.Unlock()
		logResult(ctx, j.run(ctx, state))
	})
	return state, nil
}

// Wait returns when the syncs begun by Start have ended. Their context must be
// cancelled first, so that no other one can begin.
func (j *Job) Wait() {
	// A Start that has already checked its context finishes registering its sync.
	j.starting.Lock()
	defer j.starting.Unlock()
	j.background.Wait()
}

// logResult reports a sync that nobody else is waiting for.
func logResult(ctx context.Context, err error) {
	switch {
	case err == nil:
	case errors.Is(err, ErrRunning):
		slog.InfoContext(ctx, "sync skipped", "reason", err)
	case errors.Is(err, context.Canceled) && ctx.Err() != nil:
		slog.InfoContext(ctx, "sync canceled")
	default:
		slog.ErrorContext(ctx, "sync failed", "error", err)
	}
}

// begin records a new sync. The caller holds running.
func (j *Job) begin(ctx context.Context, actor Actor) (State, error) {
	state := State{
		Actor:     actor,
		Status:    StatusRunning,
		StartedAt: time.Now().UTC(),
		Progress:  &Progress{Stage: StageDownloading},
	}
	if j.journal != nil {
		if err := j.journal.record(ctx, state); err != nil {
			return State{}, err
		}
	}
	j.save(state, j.version())
	slog.InfoContext(ctx, "sync started")
	return state, nil
}

func (j *Job) version() download.Version {
	j.mu.Lock()
	defer j.mu.Unlock()
	return j.saved.Version
}

// run does the sync recorded by begin and records its outcome.
func (j *Job) run(ctx context.Context, state State) error {
	version := j.version()
	newVersion, report, err := j.sync(ctx, version)
	state.RowsRejected = report.Invalid
	switch {
	case errors.Is(err, download.ErrUnchanged):
		err = nil
		state.finish(StatusUnchanged, nil)
	case err != nil:
		state.finish(StatusFailed, err)
	default:
		version = newVersion
		state.RowsLoaded = report.Rows - report.Invalid
		state.finish(StatusSucceeded, nil)
	}
	j.save(state, version)
	if j.journal != nil {
		// Finish the durable record even when shutdown canceled the download.
		if saveErr := j.journal.record(context.WithoutCancel(ctx), state); saveErr != nil {
			return errors.Join(err, saveErr)
		}
	}

	if err != nil {
		return fmt.Errorf("sync padrón: %w", err)
	}
	slog.InfoContext(ctx, "sync finished", "status", state.Status, "rows_loaded", state.RowsLoaded,
		"rows_rejected", state.RowsRejected, "duration", state.FinishedAt.Sub(state.StartedAt))
	return nil
}

// report updates the progress of the running sync.
func (j *Job) report(update func(*Progress)) {
	j.mu.Lock()
	defer j.mu.Unlock()
	next := *j.saved.Last.Progress
	update(&next)
	j.saved.Last.Progress = &next
}

func (j *Job) reportDownload(d download.Progress) {
	j.report(func(p *Progress) {
		p.Percent = percent(d.Done, d.Total)
		if d.Verifying {
			p.Stage = StageVerifying
			return
		}
		p.Stage = StageDownloading
		p.BytesReceived, p.BytesTotal = d.Done, max(d.Total, 0)
	})
}

func (j *Job) reportLoad(l padron.Progress) {
	j.report(func(p *Progress) {
		p.Stage = StageLoading
		p.Percent = percent(l.Read, l.Total)
		p.RowsLoaded, p.RowsRejected = l.Rows-l.Invalid, l.Invalid
	})
}

func (j *Job) sync(ctx context.Context, known download.Version) (download.Version, padron.Report, error) {
	var report padron.Report
	if !j.store.Complete() {
		// The database is gone or lacks an index, so an unchanged file must be loaded again.
		known = download.Version{}
	}
	version, err := j.downloader.Download(ctx, j.zipPath, known, j.reportDownload)
	if err != nil {
		return version, report, err
	}
	defer func() {
		if err := os.Remove(j.zipPath); err != nil {
			slog.WarnContext(ctx, "padrón zip not removed", "error", err)
		}
	}()

	j.report(func(p *Progress) { p.Stage, p.Percent = StageLoading, percent(0, 1) })
	err = j.store.Load(ctx, func(yield func(padron.Taxpayer) error) error {
		var err error
		if report, err = padron.ParseZip(ctx, j.zipPath, j.workers, yield, j.reportLoad); err != nil {
			return err
		}
		if valid := report.Rows - report.Invalid; valid < j.minRows {
			return fmt.Errorf("%w: got %d, expected at least %d", ErrTooFewRows, valid, j.minRows)
		}
		// The store only has the index left to build.
		j.report(func(p *Progress) { p.Stage, p.Percent = StageIndexing, nil })
		return nil
	})
	if report.Invalid > 0 {
		slog.WarnContext(ctx, "padrón rows rejected", "count", report.Invalid,
			"first", fmt.Sprint(report.Errors[:min(len(report.Errors), 5)]))
	}
	return version, report, err
}

// save keeps the state in memory and on disk. A failure to write it does not
// affect the data, so it is only logged.
func (j *Job) save(last State, version download.Version) {
	saved := savedState{Last: &last, Version: version}
	j.mu.Lock()
	j.saved = saved
	j.mu.Unlock()
	if err := writeState(j.statePath, saved); err != nil {
		slog.Error("sync state not saved", "error", err)
	}
}
