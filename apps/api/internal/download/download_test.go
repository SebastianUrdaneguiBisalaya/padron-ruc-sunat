package download

import (
	"archive/zip"
	"bytes"
	"context"
	"errors"
	"math/rand/v2"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"slices"
	"strconv"
	"sync"
	"sync/atomic"
	"testing"
	"time"
)

const (
	etag         = `"v1"`
	lastModified = "Mon, 28 Dec 2026 07:43:45 GMT"
)

// zipFile returns a valid zip large enough to be sent in several reads.
func zipFile(t *testing.T) []byte {
	t.Helper()
	content := make([]byte, 256*1024)
	random := rand.NewChaCha8([32]byte{})
	_, _ = random.Read(content)

	var buf bytes.Buffer
	archive := zip.NewWriter(&buf)
	entry, err := archive.Create("padron_reducido_ruc.txt")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := entry.Write(content); err != nil {
		t.Fatal(err)
	}
	if err := archive.Close(); err != nil {
		t.Fatal(err)
	}
	return buf.Bytes()
}

// serve answers the nth request, counting from 1, with handle.
func serve(t *testing.T, handle func(n int, w http.ResponseWriter, r *http.Request)) (*Downloader, *atomic.Int32) {
	t.Helper()
	var requests atomic.Int32
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		handle(int(requests.Add(1)), w, r)
	}))
	t.Cleanup(server.Close)

	d := New(server.URL)
	d.attempts = 3
	d.minBackoff = time.Millisecond
	d.maxBackoff = 2 * time.Millisecond
	return d, &requests
}

func ignore(Progress) {}

func send(w http.ResponseWriter, body []byte) {
	w.Header().Set("ETag", etag)
	w.Header().Set("Last-Modified", lastModified)
	w.Header().Set("Content-Length", strconv.Itoa(len(body)))
	_, _ = w.Write(body)
}

// sendHalf announces the whole body and sends only the first half.
func sendHalf(w http.ResponseWriter, body []byte) {
	w.Header().Set("Content-Length", strconv.Itoa(len(body)))
	_, _ = w.Write(body[:len(body)/2])
	w.(http.Flusher).Flush()
}

func checkFiles(t *testing.T, path string, want []byte) {
	t.Helper()
	got, err := os.ReadFile(path)
	if want == nil {
		if !errors.Is(err, os.ErrNotExist) {
			t.Errorf("a file was left at the final path: %v", err)
		}
	} else if err != nil || !bytes.Equal(got, want) {
		t.Errorf("wrong file: %d bytes, %v", len(got), err)
	}
	if _, err := os.Stat(path + ".part"); !errors.Is(err, os.ErrNotExist) {
		t.Errorf("the partial file was left: %v", err)
	}
}

func TestDownload(t *testing.T) {
	body := zipFile(t)
	corrupt := bytes.Clone(body)
	corrupt[len(corrupt)/2] ^= 0xFF

	status := func(code int) func(http.ResponseWriter) {
		return func(w http.ResponseWriter) { w.WriteHeader(code) }
	}
	cut := func(w http.ResponseWriter) {
		sendHalf(w, body)
		panic(http.ErrAbortHandler)
	}
	tests := []struct {
		name string
		// failure answers the first failures requests; the rest succeed.
		failure      func(http.ResponseWriter)
		failures     int
		wantRequests int32
		wantErr      bool
	}{
		{name: "first attempt", wantRequests: 1},
		{name: "server error, then success", failure: status(503), failures: 2, wantRequests: 3},
		{name: "too many requests, then success", failure: status(429), failures: 1, wantRequests: 2},
		{name: "cut connection, then success", failure: cut, failures: 1, wantRequests: 2},
		{name: "corrupt zip, then success", failure: func(w http.ResponseWriter) { send(w, corrupt) }, failures: 1, wantRequests: 2},
		{name: "not a zip, then success", failure: func(w http.ResponseWriter) { send(w, []byte("<html>")) }, failures: 1, wantRequests: 2},
		{name: "server error every time", failure: status(500), failures: 9, wantRequests: 3, wantErr: true},
		{name: "cut connection every time", failure: cut, failures: 9, wantRequests: 3, wantErr: true},
		{name: "not found is not retried", failure: status(404), failures: 9, wantRequests: 1, wantErr: true},
		{name: "unrequested not modified is an error", failure: status(304), failures: 9, wantRequests: 1, wantErr: true},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			d, requests := serve(t, func(n int, w http.ResponseWriter, _ *http.Request) {
				if n <= tt.failures {
					tt.failure(w)
					return
				}
				send(w, body)
			})
			path := filepath.Join(t.TempDir(), "padron.zip")
			version, err := d.Download(t.Context(), path, Version{}, ignore)
			if (err != nil) != tt.wantErr {
				t.Fatalf("Download() error = %v, wantErr %v", err, tt.wantErr)
			}
			if got := requests.Load(); got != tt.wantRequests {
				t.Errorf("requests = %d, want %d", got, tt.wantRequests)
			}
			if tt.wantErr {
				checkFiles(t, path, nil)
				return
			}
			checkFiles(t, path, body)
			if want := (Version{ETag: etag, LastModified: lastModified}); version != want {
				t.Errorf("version = %+v, want %+v", version, want)
			}
		})
	}
}

func TestDownloadUnchanged(t *testing.T) {
	body := zipFile(t)
	tests := []struct {
		name  string
		known Version
		want  error
	}{
		{name: "same ETag", known: Version{ETag: etag}, want: ErrUnchanged},
		{name: "same date", known: Version{LastModified: lastModified}, want: ErrUnchanged},
		{name: "older version", known: Version{ETag: `"v0"`, LastModified: "Sun, 27 Dec 2026 07:43:45 GMT"}},
		{name: "nothing known"},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			d, requests := serve(t, func(_ int, w http.ResponseWriter, r *http.Request) {
				w.Header().Set("ETag", etag)
				modified, _ := http.ParseTime(lastModified)
				http.ServeContent(w, r, "", modified, bytes.NewReader(body))
			})
			path := filepath.Join(t.TempDir(), "padron.zip")
			_, err := d.Download(t.Context(), path, tt.known, ignore)
			if !errors.Is(err, tt.want) {
				t.Fatalf("Download() error = %v, want %v", err, tt.want)
			}
			if requests.Load() != 1 {
				t.Errorf("requests = %d, want 1", requests.Load())
			}
			if tt.want != nil {
				checkFiles(t, path, nil)
			} else {
				checkFiles(t, path, body)
			}
		})
	}
}

func TestDownloadResumes(t *testing.T) {
	body := zipFile(t)
	half := len(body) / 2
	other := bytes.Clone(body)
	other[half/2] ^= 0xFF // same size, different content

	// cut sends the first half of content and closes the connection.
	cut := func(w http.ResponseWriter, content []byte, tag string) {
		w.Header().Set("ETag", tag)
		sendHalf(w, content)
		panic(http.ErrAbortHandler)
	}
	serveRange := func(w http.ResponseWriter, r *http.Request, tag string) {
		w.Header().Set("ETag", tag)
		http.ServeContent(w, r, "", time.Time{}, bytes.NewReader(body))
	}
	resume := "bytes=" + strconv.Itoa(half) + "-"

	tests := []struct {
		name   string
		handle func(n int, w http.ResponseWriter, r *http.Request)
		// wantRanges is the Range header of each request.
		wantRanges []string
	}{
		{
			name: "continues where it was cut",
			handle: func(n int, w http.ResponseWriter, r *http.Request) {
				if n == 1 {
					cut(w, body, etag)
				}
				serveRange(w, r, etag)
			},
			wantRanges: []string{"", resume},
		},
		{
			name: "keeps the partial file after a server error",
			handle: func(n int, w http.ResponseWriter, r *http.Request) {
				switch n {
				case 1:
					cut(w, body, etag)
				case 2:
					w.WriteHeader(503)
				default:
					serveRange(w, r, etag)
				}
			},
			wantRanges: []string{"", resume, resume},
		},
		{
			name: "starts again when the file has changed",
			handle: func(n int, w http.ResponseWriter, r *http.Request) {
				if n == 1 {
					cut(w, other, `"v0"`)
				}
				serveRange(w, r, etag)
			},
			wantRanges: []string{"", resume},
		},
		{
			name: "starts again without a strong ETag",
			handle: func(n int, w http.ResponseWriter, r *http.Request) {
				if n == 1 {
					cut(w, body, `W/"v1"`)
				}
				serveRange(w, r, etag)
			},
			wantRanges: []string{"", ""},
		},
		{
			name: "starts again when the range is wrong",
			handle: func(n int, w http.ResponseWriter, r *http.Request) {
				switch n {
				case 1:
					cut(w, body, etag)
				case 2:
					w.Header().Set("Content-Range", "bytes 0-9/10")
					w.WriteHeader(http.StatusPartialContent)
				default:
					serveRange(w, r, etag)
				}
			},
			wantRanges: []string{"", resume, ""},
		},
		{
			name: "starts again when the range is refused",
			handle: func(n int, w http.ResponseWriter, r *http.Request) {
				switch n {
				case 1:
					cut(w, body, etag)
				case 2:
					w.WriteHeader(http.StatusRequestedRangeNotSatisfiable)
				default:
					serveRange(w, r, etag)
				}
			},
			wantRanges: []string{"", resume, ""},
		},
		{
			name: "starts again when the joined file is corrupt",
			handle: func(n int, w http.ResponseWriter, r *http.Request) {
				if n == 1 {
					cut(w, other, etag)
				}
				serveRange(w, r, etag)
			},
			wantRanges: []string{"", resume, ""},
		},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			var mu sync.Mutex
			var ranges []string
			d, _ := serve(t, func(n int, w http.ResponseWriter, r *http.Request) {
				mu.Lock()
				ranges = append(ranges, r.Header.Get("Range"))
				mu.Unlock()
				tt.handle(n, w, r)
			})
			path := filepath.Join(t.TempDir(), "padron.zip")
			version, err := d.Download(t.Context(), path, Version{}, ignore)
			if err != nil {
				t.Fatalf("Download() error = %v", err)
			}
			if version.ETag != etag {
				t.Errorf("ETag = %s, want %s", version.ETag, etag)
			}
			checkFiles(t, path, body)
			mu.Lock()
			defer mu.Unlock()
			if !slices.Equal(ranges, tt.wantRanges) {
				t.Errorf("ranges = %q, want %q", ranges, tt.wantRanges)
			}
		})
	}
}

func TestDownloadIgnoresLeftoverPartialFile(t *testing.T) {
	body := zipFile(t)
	d, _ := serve(t, func(_ int, w http.ResponseWriter, _ *http.Request) { send(w, body) })
	path := filepath.Join(t.TempDir(), "padron.zip")
	if err := os.WriteFile(path+".part", make([]byte, 2*len(body)), 0o600); err != nil {
		t.Fatal(err)
	}
	if _, err := d.Download(t.Context(), path, Version{}, ignore); err != nil {
		t.Fatalf("Download() error = %v", err)
	}
	checkFiles(t, path, body)
}

func TestDownloadStalled(t *testing.T) {
	body := zipFile(t)
	d, requests := serve(t, func(n int, w http.ResponseWriter, r *http.Request) {
		if n == 1 {
			sendHalf(w, body)
			<-r.Context().Done()
			return
		}
		send(w, body)
	})
	d.stallTimeout = 200 * time.Millisecond
	path := filepath.Join(t.TempDir(), "padron.zip")
	if _, err := d.Download(t.Context(), path, Version{}, ignore); err != nil {
		t.Fatalf("Download() error = %v", err)
	}
	if requests.Load() != 2 {
		t.Errorf("requests = %d, want 2", requests.Load())
	}
	checkFiles(t, path, body)

	d, _ = serve(t, func(_ int, _ http.ResponseWriter, r *http.Request) { <-r.Context().Done() })
	d.attempts = 1
	d.stallTimeout = 20 * time.Millisecond
	if _, err := d.Download(t.Context(), path, Version{}, ignore); !errors.Is(err, errStalled) {
		t.Errorf("Download() error = %v, want %v", err, errStalled)
	}
}

func TestDownloadCancelled(t *testing.T) {
	body := zipFile(t)

	t.Run("half way", func(t *testing.T) {
		ctx, cancel := context.WithCancel(t.Context())
		defer cancel()
		path := filepath.Join(t.TempDir(), "padron.zip")
		d, requests := serve(t, func(_ int, w http.ResponseWriter, r *http.Request) {
			sendHalf(w, body)
			// Cancel only once there is a partial file to remove.
			for r.Context().Err() == nil {
				if info, err := os.Stat(path + ".part"); err == nil && info.Size() > 0 {
					cancel()
				}
				time.Sleep(time.Millisecond)
			}
		})
		if _, err := d.Download(ctx, path, Version{}, ignore); !errors.Is(err, context.Canceled) {
			t.Fatalf("Download() error = %v, want %v", err, context.Canceled)
		}
		if requests.Load() != 1 {
			t.Errorf("requests = %d, want 1", requests.Load())
		}
		checkFiles(t, path, nil)
	})

	t.Run("while waiting to retry", func(t *testing.T) {
		ctx, cancel := context.WithTimeout(t.Context(), 100*time.Millisecond)
		defer cancel()
		d, _ := serve(t, func(_ int, w http.ResponseWriter, _ *http.Request) { w.WriteHeader(503) })
		d.minBackoff, d.maxBackoff = time.Hour, time.Hour
		path := filepath.Join(t.TempDir(), "padron.zip")
		if _, err := d.Download(ctx, path, Version{}, ignore); !errors.Is(err, context.DeadlineExceeded) {
			t.Fatalf("Download() error = %v, want %v", err, context.DeadlineExceeded)
		}
	})
}

func TestDownloadKeepsPreviousFileOnFailure(t *testing.T) {
	d, _ := serve(t, func(_ int, w http.ResponseWriter, _ *http.Request) { w.WriteHeader(500) })
	path := filepath.Join(t.TempDir(), "padron.zip")
	previous := []byte("previous")
	if err := os.WriteFile(path, previous, 0o600); err != nil {
		t.Fatal(err)
	}
	if _, err := d.Download(t.Context(), path, Version{}, ignore); err == nil {
		t.Fatal("Download() succeeded")
	}
	checkFiles(t, path, previous)
}

func TestDownloadDiskErrorIsNotRetried(t *testing.T) {
	body := zipFile(t)
	d, requests := serve(t, func(_ int, w http.ResponseWriter, _ *http.Request) { send(w, body) })
	path := filepath.Join(t.TempDir(), "missing", "padron.zip")
	if _, err := d.Download(t.Context(), path, Version{}, ignore); !errors.Is(err, os.ErrNotExist) {
		t.Fatalf("Download() error = %v, want %v", err, os.ErrNotExist)
	}
	if requests.Load() != 1 {
		t.Errorf("requests = %d, want 1", requests.Load())
	}
}

func TestDownloadReportsProgress(t *testing.T) {
	body := zipFile(t)
	size, half := int64(len(body)), int64(len(body)/2)
	d, _ := serve(t, func(n int, w http.ResponseWriter, r *http.Request) {
		w.Header().Set("ETag", etag)
		if n == 1 {
			sendHalf(w, body)
			panic(http.ErrAbortHandler)
		}
		http.ServeContent(w, r, "", time.Time{}, bytes.NewReader(body))
	})
	var reports []Progress
	path := filepath.Join(t.TempDir(), "padron.zip")
	if _, err := d.Download(t.Context(), path, Version{}, func(p Progress) { reports = append(reports, p) }); err != nil {
		t.Fatal(err)
	}

	// The second attempt continues from the first half, so nothing goes back.
	verifying := slices.IndexFunc(reports, func(p Progress) bool { return p.Verifying })
	if verifying <= 0 {
		t.Fatalf("first verification report = %d", verifying)
	}
	for _, stage := range []struct {
		reports []Progress
		total   int64
	}{{reports[:verifying], size}, {reports[verifying:], 256 * 1024}} {
		last := Progress{Verifying: stage.reports[0].Verifying, Total: stage.total}
		for _, p := range stage.reports {
			if p.Verifying != last.Verifying || p.Total != stage.total || p.Done < last.Done {
				t.Fatalf("progress = %+v after %+v", p, last)
			}
			last = p
		}
		if first := stage.reports[0]; first.Done != 0 || last.Done != stage.total {
			t.Errorf("progress goes from %d to %d, want 0 to %d", first.Done, last.Done, stage.total)
		}
	}
	if !slices.Contains(reports, Progress{Done: half, Total: size}) {
		t.Error("the half of the file was not reported")
	}
}
