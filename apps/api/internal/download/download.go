// Package download fetches the padrón zip published by SUNAT.
package download

import (
	"archive/zip"
	"context"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"math/rand/v2"
	"net/http"
	"os"
	"strings"
	"time"
)

// SourceURL is where SUNAT publishes the padrón reducido every day.
const SourceURL = "https://www2.sunat.gob.pe/padron_reducido_ruc.zip"

// ErrUnchanged means that the server still has the version the caller knows.
var ErrUnchanged = errors.New("padrón has not changed")

var (
	errStalled    = errors.New("the server stopped sending data")
	errIncomplete = errors.New("incomplete download")
)

// Version identifies a published file. The zero value matches no file.
type Version struct {
	ETag         string
	LastModified string
}

// Progress is how far a download has got.
type Progress struct {
	// Verifying is false while the file is being received, and true while its
	// content is being checked. A retry goes back to receiving.
	Verifying bool
	// Done and Total are bytes of the zip while receiving, and of its uncompressed
	// content while verifying. Total is not positive when it is unknown.
	Done, Total int64
}

// Downloader is safe for concurrent use, as long as each call has its own path.
type Downloader struct {
	url      string
	client   *http.Client
	attempts int
	// minBackoff is the wait after the first failure. It doubles up to maxBackoff.
	minBackoff time.Duration
	maxBackoff time.Duration
	// stallTimeout aborts an attempt that receives nothing for this long. The
	// file takes minutes, so a short limit for the whole request is not an option.
	stallTimeout time.Duration
}

// New returns a Downloader for the file at url, usually SourceURL.
func New(url string) *Downloader {
	return &Downloader{
		url:          url,
		client:       &http.Client{Timeout: time.Hour},
		attempts:     5,
		minBackoff:   2 * time.Second,
		maxBackoff:   time.Minute,
		stallTimeout: time.Minute,
	}
}

// Download writes the zip to path, replacing any previous file, and returns its
// version. It returns ErrUnchanged, without touching path, when the server still
// has the known version. Callers should remember a version only after loading its
// data, so that a failed load is downloaded again.
//
// The file appears at path only once it is complete and verified. Until then it
// is at path plus ".part". A retry continues that file when the server allows it;
// it is removed when Download fails or is cancelled.
//
// It calls report often, from the goroutine of the caller, so report must be fast.
func (d *Downloader) Download(ctx context.Context, path string, known Version, report func(Progress)) (_ Version, err error) {
	part := &partial{path: path + ".part"}
	defer func() {
		if removeErr := os.Remove(part.path); removeErr != nil && !errors.Is(removeErr, os.ErrNotExist) {
			err = errors.Join(err, removeErr)
		}
	}()

	backoff := d.minBackoff
	for attempt := 1; ; attempt++ {
		err := d.attempt(ctx, part, known, report)
		if err == nil {
			if err = os.Rename(part.path, path); err == nil {
				return part.version, nil
			}
			err = permanentError{err}
		}

		if errors.Is(err, ErrUnchanged) {
			return Version{}, ErrUnchanged
		}
		if ctx.Err() != nil {
			return Version{}, fmt.Errorf("download padrón: %w", ctx.Err())
		}
		if _, permanent := errors.AsType[permanentError](err); permanent || attempt == d.attempts {
			return Version{}, fmt.Errorf("download padrón (attempt %d of %d): %w", attempt, d.attempts, err)
		}

		// Jitter keeps many deployments with the same schedule from retrying at once.
		wait := backoff/2 + rand.N(backoff/2+1)
		slog.WarnContext(ctx, "padrón download failed, retrying", "attempt", attempt, "wait", wait, "error", err)
		select {
		case <-ctx.Done():
			return Version{}, fmt.Errorf("download padrón: %w", ctx.Err())
		case <-time.After(wait):
		}
		backoff = min(backoff*2, d.maxBackoff)
	}
}

// permanentError marks a failure that another attempt would not fix.
type permanentError struct{ error }

func (e permanentError) Unwrap() error { return e.error }

// partial is a file being downloaded, possibly over several attempts.
type partial struct {
	path string
	// version is what the server said it was sending. Without one, the next
	// attempt starts from zero.
	version Version
}

// offset is where the next attempt can continue, or 0 to start again. Only a
// strong ETag guarantees that the rest belongs to the same file.
func (p *partial) offset() int64 {
	if p.version.ETag == "" || strings.HasPrefix(p.version.ETag, "W/") {
		return 0
	}
	info, err := os.Stat(p.path)
	if err != nil {
		return 0
	}
	return info.Size()
}

func (p *partial) discard() { p.version = Version{} }

func (d *Downloader) attempt(ctx context.Context, part *partial, known Version, report func(Progress)) error {
	if err := d.fetch(ctx, part, known, report); err != nil {
		return err
	}
	if err := Verify(ctx, part.path, report); err != nil {
		part.discard()
		return fmt.Errorf("verify zip: %w", err)
	}
	return nil
}

func (d *Downloader) fetch(ctx context.Context, part *partial, known Version, report func(Progress)) (err error) {
	ctx, cancel := context.WithCancelCause(ctx)
	defer cancel(nil)
	stall := time.AfterFunc(d.stallTimeout, func() { cancel(errStalled) })
	defer stall.Stop()
	defer func() {
		// The transport only reports that the context was cancelled.
		if err != nil && errors.Is(context.Cause(ctx), errStalled) {
			err = errStalled
		}
	}()

	req, err := http.NewRequestWithContext(ctx, http.MethodGet, d.url, nil)
	if err != nil {
		return permanentError{err}
	}
	// Otherwise the transport may accept gzip and hide the size of the file.
	req.Header.Set("Accept-Encoding", "identity")
	offset := part.offset()
	if offset > 0 {
		// If the file has changed, If-Range makes the server send the new one whole.
		req.Header.Set("Range", fmt.Sprintf("bytes=%d-", offset))
		req.Header.Set("If-Range", part.version.ETag)
	} else {
		if known.ETag != "" {
			req.Header.Set("If-None-Match", known.ETag)
		}
		if known.LastModified != "" {
			req.Header.Set("If-Modified-Since", known.LastModified)
		}
	}

	resp, err := d.client.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()

	total := resp.ContentLength
	switch {
	case resp.StatusCode == http.StatusOK:
		offset = 0
		part.version = Version{ETag: resp.Header.Get("ETag"), LastModified: resp.Header.Get("Last-Modified")}
	case resp.StatusCode == http.StatusPartialContent && offset > 0:
		var first, last int64
		contentRange := resp.Header.Get("Content-Range")
		if _, err := fmt.Sscanf(contentRange, "bytes %d-%d/%d", &first, &last, &total); err != nil || first != offset {
			part.discard()
			return fmt.Errorf("%w: asked for byte %d and got range %q", errIncomplete, offset, contentRange)
		}
	case resp.StatusCode == http.StatusRequestedRangeNotSatisfiable && offset > 0:
		part.discard()
		return fmt.Errorf("%w: cannot continue from byte %d", errIncomplete, offset)
	case resp.StatusCode == http.StatusNotModified && offset == 0 && known != Version{}:
		return ErrUnchanged
	case resp.StatusCode >= 500, resp.StatusCode == http.StatusTooManyRequests:
		return fmt.Errorf("unexpected status %s", resp.Status)
	default:
		return permanentError{fmt.Errorf("unexpected status %s", resp.Status)}
	}

	progress := Progress{Done: offset, Total: total}
	report(progress)
	body := &watchedReader{r: resp.Body, onRead: func(n int) {
		stall.Reset(d.stallTimeout)
		progress.Done += int64(n)
		report(progress)
	}}
	written, err := save(part.path, body, offset)
	size := offset + written
	if err != nil {
		if body.err == nil {
			// Reading went well, so the disk failed.
			return permanentError{err}
		}
		return fmt.Errorf("%w after %d bytes: %w", errIncomplete, size, err)
	}
	if total >= 0 && size != total {
		return fmt.Errorf("%w: got %d of %d bytes", errIncomplete, size, total)
	}
	return nil
}

// save writes r to the file at path, after its first offset bytes.
func save(path string, r io.Reader, offset int64) (written int64, err error) {
	flags := os.O_WRONLY | os.O_CREATE | os.O_APPEND
	if offset == 0 {
		flags |= os.O_TRUNC
	}
	file, err := os.OpenFile(path, flags, 0o600)
	if err != nil {
		return 0, err
	}
	defer func() { err = errors.Join(err, file.Close()) }()
	return io.Copy(file, r)
}

// Verify reads the whole zip, which checks the CRC of its content.
func Verify(ctx context.Context, path string, report func(Progress)) error {
	archive, err := zip.OpenReader(path)
	if err != nil {
		return err
	}
	defer archive.Close()

	if len(archive.File) == 0 {
		return errors.New("the zip is empty")
	}
	progress := Progress{Verifying: true}
	for _, entry := range archive.File {
		progress.Total += int64(entry.UncompressedSize64)
	}
	report(progress)
	onRead := func(n int) {
		progress.Done += int64(n)
		report(progress)
	}
	for _, entry := range archive.File {
		if err := verifyEntry(ctx, entry, onRead); err != nil {
			return fmt.Errorf("%s: %w", entry.Name, err)
		}
	}
	return nil
}

func verifyEntry(ctx context.Context, entry *zip.File, onRead func(n int)) error {
	content, err := entry.Open()
	if err != nil {
		return err
	}
	defer content.Close()
	_, err = io.Copy(io.Discard, &watchedReader{r: contextReader{ctx: ctx, r: content}, onRead: onRead})
	return err
}

// watchedReader calls onRead after each read and keeps the error of the source,
// which tells a network failure from a disk failure.
type watchedReader struct {
	r      io.Reader
	onRead func(n int)
	err    error
}

func (w *watchedReader) Read(p []byte) (int, error) {
	n, err := w.r.Read(p)
	w.onRead(n)
	if err != nil && !errors.Is(err, io.EOF) {
		w.err = err
	}
	return n, err
}

// contextReader stops a long read of a local file when ctx is cancelled.
type contextReader struct {
	ctx context.Context
	r   io.Reader
}

func (c contextReader) Read(p []byte) (int, error) {
	if err := c.ctx.Err(); err != nil {
		return 0, err
	}
	return c.r.Read(p)
}
