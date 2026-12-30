package sync

import (
	"archive/zip"
	"bytes"
	"context"
	"database/sql"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/SebastianUrdaneguiBisalaya/peru-ruc-lookup/apps/api/internal/download"
	"github.com/SebastianUrdaneguiBisalaya/peru-ruc-lookup/apps/api/internal/padron"
	"github.com/SebastianUrdaneguiBisalaya/peru-ruc-lookup/apps/api/internal/storage"
)

// The header is Windows-1252, like the rest of the file.
const headerLine = "RUC|NOMBRE O RAZ\xd3N SOCIAL|ESTADO DEL CONTRIBUYENTE|CONDICI\xd3N DE DOMICILIO|UBIGEO|" +
	"TIPO DE V\xcdA|NOMBRE DE V\xcdA|C\xd3DIGO DE ZONA|TIPO DE ZONA|N\xdaMERO|INTERIOR|LOTE|DEPARTAMENTO|MANZANA|KIL\xd3METRO|\n"

func ruc(i int) string { return fmt.Sprintf("%011d", i) }

// padronZip has the given number of valid rows, all called name, and a bad one.
func padronZip(t *testing.T, name string, valid int) []byte {
	t.Helper()
	var buf bytes.Buffer
	archive := zip.NewWriter(&buf)
	entry, err := archive.Create("padron_reducido_ruc.txt")
	if err != nil {
		t.Fatal(err)
	}
	var text strings.Builder
	text.WriteString(headerLine + "bad\n")
	for i := range valid {
		fmt.Fprintf(&text, "%s|%s|ACTIVO|-|-|-|-|-|-|-|-|-|-|-|-|\n", ruc(i), name)
	}
	if _, err := entry.Write([]byte(text.String())); err != nil {
		t.Fatal(err)
	}
	if err := archive.Close(); err != nil {
		t.Fatal(err)
	}
	return buf.Bytes()
}

// downloaderFunc returns the content to write as the zip.
type downloaderFunc func(ctx context.Context, known download.Version) ([]byte, download.Version, error)

func (f downloaderFunc) Download(ctx context.Context, path string, known download.Version, _ func(download.Progress)) (download.Version, error) {
	content, version, err := f(ctx, known)
	if err != nil {
		return download.Version{}, err
	}
	return version, os.WriteFile(path, content, 0o600)
}

func publish(content []byte, version download.Version) downloaderFunc {
	return func(_ context.Context, known download.Version) ([]byte, download.Version, error) {
		if known == version {
			return nil, download.Version{}, download.ErrUnchanged
		}
		return content, version, nil
	}
}

func openStore(t *testing.T, path string) *storage.Store {
	t.Helper()
	store, err := storage.Open(t.Context(), path)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = store.Close() })
	return store
}

func newJob(t *testing.T, store Store, path string) *Job {
	t.Helper()
	job, err := New(store, nil, path, 4)
	if err != nil {
		t.Fatal(err)
	}
	job.minRows = 1
	return job
}

func checkName(t *testing.T, store *storage.Store, want string) {
	t.Helper()
	got, err := store.Lookup(t.Context(), ruc(0))
	if err != nil || got.Name != want {
		t.Errorf("live data = %q, %v, want %q", got.Name, err, want)
	}
}

func checkState(t *testing.T, job *Job, status Status, loaded, rejected int) State {
	t.Helper()
	state, ok := job.Last()
	if !ok || state.Status != status || state.RowsLoaded != loaded || state.RowsRejected != rejected {
		t.Fatalf("state = %+v, want %s with %d loaded and %d rejected", state, status, loaded, rejected)
	}
	if (state.Error != "") != (status == StatusFailed) {
		t.Errorf("error = %q with status %s", state.Error, status)
	}
	if state.StartedAt.IsZero() || (state.FinishedAt == nil) != (status == StatusRunning) {
		t.Errorf("times = %v, %v with status %s", state.StartedAt, state.FinishedAt, status)
	}
	if (state.Progress != nil) != (status == StatusRunning) {
		t.Errorf("progress = %+v with status %s", state.Progress, status)
	}
	return state
}

func checkNoDownloads(t *testing.T, job *Job) {
	t.Helper()
	for _, path := range []string{job.zipPath, job.zipPath + ".part"} {
		if _, err := os.Stat(path); !errors.Is(err, os.ErrNotExist) {
			t.Errorf("%s was left: %v", path, err)
		}
	}
}

var v1, v2 = download.Version{ETag: `"v1"`}, download.Version{ETag: `"v2"`}

func TestRun(t *testing.T) {
	path := filepath.Join(t.TempDir(), "padron.db")
	store := openStore(t, path)
	job := newJob(t, store, path)
	if _, ok := job.Last(); ok {
		t.Error("a new job has a last sync")
	}

	first := publish(padronZip(t, "FIRST", 5000), v1)
	job.downloader = first
	if err := job.Run(t.Context()); err != nil {
		t.Fatal(err)
	}
	checkState(t, job, StatusSucceeded, 5000, 1)
	checkName(t, store, "FIRST")
	checkNoDownloads(t, job)

	// The state survives a restart, so the same file is not loaded again.
	job = newJob(t, store, path)
	checkState(t, job, StatusSucceeded, 5000, 1)
	job.downloader = first
	if err := job.Run(t.Context()); err != nil {
		t.Fatal(err)
	}
	checkState(t, job, StatusUnchanged, 0, 0)
	checkName(t, store, "FIRST")

	job.downloader = publish(padronZip(t, "SECOND", 10), v2)
	if err := job.Run(t.Context()); err != nil {
		t.Fatal(err)
	}
	checkState(t, job, StatusSucceeded, 10, 1)
	checkName(t, store, "SECOND")
}

func TestRunFailureKeepsLiveData(t *testing.T) {
	good := padronZip(t, "NEW", 5000)
	errNetwork := errors.New("network down")
	tests := []struct {
		name         string
		minRows      int
		download     downloaderFunc
		want         error
		wantRejected int
	}{
		{name: "download", minRows: 1, want: errNetwork, download: func(context.Context, download.Version) ([]byte, download.Version, error) {
			return nil, download.Version{}, errNetwork
		}},
		{name: "too few rows", minRows: 5001, want: ErrTooFewRows, download: publish(good, v2), wantRejected: 1},
		{name: "truncated file", minRows: 1, want: zip.ErrFormat, download: publish(good[:len(good)/2], v2)},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			path := filepath.Join(t.TempDir(), "padron.db")
			store := openStore(t, path)
			job := newJob(t, store, path)
			job.downloader = publish(padronZip(t, "OLD", 3), v1)
			if err := job.Run(t.Context()); err != nil {
				t.Fatal(err)
			}

			job.minRows = tt.minRows
			job.downloader = tt.download
			if err := job.Run(t.Context()); !errors.Is(err, tt.want) {
				t.Fatalf("Run() error = %v, want %v", err, tt.want)
			}
			checkState(t, job, StatusFailed, 0, tt.wantRejected)
			checkName(t, store, "OLD")
			checkNoDownloads(t, job)
			if job.saved.Version != v1 {
				t.Errorf("version = %+v, want that of the live data", job.saved.Version)
			}

			// The failed file was not remembered: the next sync tries it again.
			job.minRows = 1
			job.downloader = publish(good, v2)
			if err := job.Run(t.Context()); err != nil {
				t.Fatal(err)
			}
			checkName(t, store, "NEW")
		})
	}
}

// slowStore calls onRow after storing each row.
type slowStore struct {
	*storage.Store
	onRow func(n int)
}

func (s slowStore) Load(ctx context.Context, source func(func(padron.Taxpayer) error) error) error {
	n := 0
	return s.Store.Load(ctx, func(yield func(padron.Taxpayer) error) error {
		return source(func(p padron.Taxpayer) error {
			err := yield(p)
			n++
			s.onRow(n)
			return err
		})
	})
}

func TestRunCancelledHalfWay(t *testing.T) {
	path := filepath.Join(t.TempDir(), "padron.db")
	store := openStore(t, path)
	job := newJob(t, store, path)
	job.downloader = publish(padronZip(t, "OLD", 3), v1)
	if err := job.Run(t.Context()); err != nil {
		t.Fatal(err)
	}

	ctx, cancel := context.WithCancel(t.Context())
	defer cancel()
	job.store = slowStore{store, func(n int) {
		if n == 15000 {
			cancel()
		}
	}}
	job.downloader = publish(padronZip(t, "NEW", 30000), v2)
	if err := job.Run(ctx); !errors.Is(err, context.Canceled) {
		t.Fatalf("Run() error = %v, want %v", err, context.Canceled)
	}
	checkState(t, job, StatusFailed, 0, 1)
	checkName(t, store, "OLD")
	checkNoDownloads(t, job)
}

func TestRunRejectsOverlap(t *testing.T) {
	path := filepath.Join(t.TempDir(), "padron.db")
	store := openStore(t, path)
	job := newJob(t, store, path)
	started, release := make(chan struct{}), make(chan struct{})
	content := padronZip(t, "FIRST", 5000)
	job.downloader = downloaderFunc(func(context.Context, download.Version) ([]byte, download.Version, error) {
		close(started) // panics if a second sync gets here
		<-release
		return content, v1, nil
	})

	first := make(chan error, 1)
	go func() { first <- job.Run(t.Context()) }()
	<-started
	checkState(t, job, StatusRunning, 0, 0)
	for range 10 {
		if err := job.Run(t.Context()); !errors.Is(err, ErrRunning) {
			t.Errorf("Run() error = %v, want %v", err, ErrRunning)
		}
	}
	checkState(t, job, StatusRunning, 0, 0)
	close(release)
	if err := <-first; err != nil {
		t.Fatal(err)
	}
	checkState(t, job, StatusSucceeded, 5000, 1)
}

func TestRunLoadsEveryRowOnce(t *testing.T) {
	const valid = 15000 // more than one transaction of the storage
	content := padronZip(t, "ROW", valid)
	for _, workers := range []int{1, 3, 16} {
		t.Run(fmt.Sprint(workers), func(t *testing.T) {
			path := filepath.Join(t.TempDir(), "padron.db")
			store := openStore(t, path)
			job := newJob(t, store, path)
			job.workers = workers
			job.downloader = publish(content, v1)
			if err := job.Run(t.Context()); err != nil {
				t.Fatal(err)
			}
			checkState(t, job, StatusSucceeded, valid, 1)

			// With as many rows as RUCs in the range, and no two alike, none is
			// lost or duplicated.
			db, err := sql.Open("sqlite", "file:"+path+"?mode=ro")
			if err != nil {
				t.Fatal(err)
			}
			defer db.Close()
			var rows, distinct int
			var first, last string
			if err := db.QueryRowContext(t.Context(), "SELECT count(*), count(DISTINCT ruc), min(ruc), max(ruc) FROM taxpayers").
				Scan(&rows, &distinct, &first, &last); err != nil {
				t.Fatal(err)
			}
			if rows != valid || distinct != valid || first != ruc(0) || last != ruc(valid-1) {
				t.Errorf("stored %d rows, %d distinct, from %s to %s", rows, distinct, first, last)
			}
		})
	}
}

func TestRunLoadsUnchangedFileWithoutData(t *testing.T) {
	path := filepath.Join(t.TempDir(), "padron.db")
	if err := writeState(path+".sync.json", savedState{Version: v1}); err != nil {
		t.Fatal(err)
	}
	store := openStore(t, path)
	job := newJob(t, store, path)
	job.downloader = publish(padronZip(t, "ONLY", 3), v1)
	if err := job.Run(t.Context()); err != nil {
		t.Fatal(err)
	}
	checkName(t, store, "ONLY")
}

func TestRunLoadsUnchangedFileWithoutIndex(t *testing.T) {
	path := filepath.Join(t.TempDir(), "padron.db")
	store := openStore(t, path)
	job := newJob(t, store, path)
	job.downloader = publish(padronZip(t, "ONLY", 3), v1)
	if err := job.Run(t.Context()); err != nil {
		t.Fatal(err)
	}
	if err := store.Close(); err != nil {
		t.Fatal(err)
	}
	// Version 0.1.0 did not index the names.
	db, err := sql.Open("sqlite", path)
	if err != nil {
		t.Fatal(err)
	}
	_, err = db.ExecContext(t.Context(), "DROP TABLE names")
	if err := errors.Join(err, db.Close()); err != nil {
		t.Fatal(err)
	}

	store = openStore(t, path)
	job = newJob(t, store, path)
	job.downloader = publish(padronZip(t, "ONLY", 3), v1)
	for _, want := range []Status{StatusSucceeded, StatusUnchanged} {
		if err := job.Run(t.Context()); err != nil {
			t.Fatal(err)
		}
		if state, _ := job.Last(); state.Status != want {
			t.Errorf("status = %s, want %s", state.Status, want)
		}
	}
}

func TestNewAfterInterruptedSync(t *testing.T) {
	path := filepath.Join(t.TempDir(), "padron.db")
	store := openStore(t, path)
	job := newJob(t, store, path)
	job.save(State{Status: StatusRunning, StartedAt: time.Now()}, v1)
	for _, leftover := range []string{job.zipPath, job.zipPath + ".part"} {
		if err := os.WriteFile(leftover, []byte("partial"), 0o600); err != nil {
			t.Fatal(err)
		}
	}

	job = newJob(t, store, path)
	state := checkState(t, job, StatusFailed, 0, 0)
	if state.Error != errInterrupted.Error() {
		t.Errorf("error = %q", state.Error)
	}
	if job.saved.Version != v1 {
		t.Errorf("version = %+v, want %+v", job.saved.Version, v1)
	}
	checkNoDownloads(t, job)
}

func TestNewIgnoresCorruptState(t *testing.T) {
	path := filepath.Join(t.TempDir(), "padron.db")
	if err := os.WriteFile(path+".sync.json", []byte(`{"last":`), 0o600); err != nil {
		t.Fatal(err)
	}
	job := newJob(t, openStore(t, path), path)
	if state, ok := job.Last(); ok {
		t.Errorf("state = %+v", state)
	}
}

func TestStart(t *testing.T) {
	path := filepath.Join(t.TempDir(), "padron.db")
	store := openStore(t, path)
	job := newJob(t, store, path)
	release := make(chan struct{})
	content := padronZip(t, "FIRST", 10)
	job.downloader = downloaderFunc(func(context.Context, download.Version) ([]byte, download.Version, error) {
		<-release
		return content, v1, nil
	})

	state, err := job.Start(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	if last := checkState(t, job, StatusRunning, 0, 0); state != last {
		t.Errorf("Start() = %+v, Last() = %+v", state, last)
	}
	// Neither kind of sync overlaps the one in the background.
	if _, err := job.Start(t.Context()); !errors.Is(err, ErrRunning) {
		t.Errorf("Start() error = %v, want %v", err, ErrRunning)
	}
	if err := job.Run(t.Context()); !errors.Is(err, ErrRunning) {
		t.Errorf("Run() error = %v, want %v", err, ErrRunning)
	}
	close(release)
	job.Wait()
	checkState(t, job, StatusSucceeded, 10, 1)
	checkName(t, store, "FIRST")

	// A failed sync leaves the job ready for another one.
	job.downloader = downloaderFunc(func(context.Context, download.Version) ([]byte, download.Version, error) {
		return nil, download.Version{}, errors.New("network down")
	})
	for range 2 {
		if _, err := job.Start(t.Context()); err != nil {
			t.Fatal(err)
		}
		job.Wait()
		checkState(t, job, StatusFailed, 0, 0)
	}
}

func TestStartIsCancelledAndWaitedFor(t *testing.T) {
	path := filepath.Join(t.TempDir(), "padron.db")
	job := newJob(t, openStore(t, path), path)
	job.downloader = downloaderFunc(func(ctx context.Context, _ download.Version) ([]byte, download.Version, error) {
		<-ctx.Done()
		return nil, download.Version{}, ctx.Err()
	})
	ctx, cancel := context.WithCancel(t.Context())
	defer cancel()

	// Requests keep trying to start a sync while the API stops.
	var clients sync.WaitGroup
	stop := make(chan struct{})
	for range 4 {
		clients.Go(func() {
			for {
				select {
				case <-stop:
					return
				default:
				}
				if _, err := job.Start(ctx); err != nil && !errors.Is(err, ErrRunning) && !errors.Is(err, context.Canceled) {
					t.Errorf("Start() error = %v", err)
				}
			}
		})
	}
	for {
		if _, ok := job.Last(); ok {
			break
		}
		time.Sleep(time.Millisecond)
	}
	cancel()
	job.Wait()
	state := checkState(t, job, StatusFailed, 0, 0)
	time.Sleep(20 * time.Millisecond)
	if last, _ := job.Last(); last.StartedAt != state.StartedAt {
		t.Error("a sync began after Wait returned")
	}
	close(stop)
	clients.Wait()
}

// reportingDownloader calls onReport after reporting each progress.
type reportingDownloader struct {
	content  []byte
	reports  []download.Progress
	onReport func()
}

func (d reportingDownloader) Download(_ context.Context, path string, _ download.Version, report func(download.Progress)) (download.Version, error) {
	for _, p := range d.reports {
		report(p)
		d.onReport()
	}
	return v1, os.WriteFile(path, d.content, 0o600)
}

// observedStore calls onRow after storing each row and onSource after the last.
type observedStore struct {
	Store
	onRow    func(n int)
	onSource func()
}

func (s observedStore) Load(ctx context.Context, source func(func(padron.Taxpayer) error) error) error {
	return s.Store.Load(ctx, func(yield func(padron.Taxpayer) error) error {
		n := 0
		err := source(func(p padron.Taxpayer) error {
			err := yield(p)
			n++
			s.onRow(n)
			return err
		})
		s.onSource()
		return err
	})
}

func TestProgress(t *testing.T) {
	path := filepath.Join(t.TempDir(), "padron.db")
	store := openStore(t, path)
	job := newJob(t, store, path)
	var got []string
	record := func() {
		p := checkState(t, job, StatusRunning, 0, 0).Progress
		percent := "?"
		if p.Percent != nil {
			percent = fmt.Sprint(*p.Percent)
		}
		got = append(got, fmt.Sprintf("%s %s%% %d/%d", p.Stage, percent, p.BytesReceived, p.BytesTotal))
	}
	job.downloader = reportingDownloader{
		content: padronZip(t, "NEW", 5000),
		reports: []download.Progress{
			{Total: -1}, {Total: 3000}, {Done: 2999, Total: 3000}, {Done: 3000, Total: 3000},
			{Verifying: true, Done: 1, Total: 4},
			{Done: 0, Total: 3000}, {Done: 3000, Total: 3000}, // the zip was corrupt
			{Verifying: true, Done: 4, Total: 4},
		},
		onReport: record,
	}
	var loading, indexing *Progress
	job.store = observedStore{
		Store: store,
		onRow: func(n int) {
			switch n {
			case 1:
				record()
			case 5000:
				loading = checkState(t, job, StatusRunning, 0, 0).Progress
			}
		},
		onSource: func() { indexing = checkState(t, job, StatusRunning, 0, 0).Progress },
	}
	if err := job.Run(t.Context()); err != nil {
		t.Fatal(err)
	}
	want := []string{
		"downloading ?% 0/0", "downloading 0% 0/3000", "downloading 99.9% 2999/3000", "downloading 100% 3000/3000",
		"verifying 25% 3000/3000",
		"downloading 0% 0/3000", "downloading 100% 3000/3000",
		"verifying 100% 3000/3000",
		"loading 0% 3000/3000",
	}
	if !slices.Equal(got, want) {
		t.Errorf("progress = %q, want %q", got, want)
	}
	// Rows are reported in groups, and here the last group is still missing.
	if loading.Stage != StageLoading || loading.RowsLoaded == 0 || loading.RowsLoaded >= 5000 || *loading.Percent == 0 {
		t.Errorf("loading = %+v", loading)
	}
	if indexing.Stage != StageIndexing || indexing.Percent != nil || indexing.RowsLoaded != 5000 || indexing.RowsRejected != 1 {
		t.Errorf("indexing = %+v", indexing)
	}
	checkState(t, job, StatusSucceeded, 5000, 1)
}
