// Package benchmark measures the production downloader, parser and SQLite store.
package benchmark

import (
	"archive/zip"
	"bufio"
	"bytes"
	"cmp"
	"context"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"runtime"
	"time"

	"github.com/SebastianUrdaneguiBisalaya/peru-ruc-lookup/apps/api/internal/download"
	"github.com/SebastianUrdaneguiBisalaya/peru-ruc-lookup/apps/api/internal/padron"
	"github.com/SebastianUrdaneguiBisalaya/peru-ruc-lookup/apps/api/internal/storage"
)

// Run writes one table after all loads succeed. A missing cache is populated
// with a hard link so an existing file can never be overwritten.
func Run(ctx context.Context, cache, hardware string) (err error) {
	dir, err := os.MkdirTemp("", "padron-bench-")
	if err != nil {
		return err
	}
	defer func() { err = errors.Join(err, os.RemoveAll(dir)) }()

	start := time.Now()
	full := filepath.Join(dir, "full.zip")
	var transfer, verify time.Duration
	if _, err := os.Stat(cache); cache != "" && !errors.Is(err, os.ErrNotExist) {
		if err != nil {
			return err
		}
		full = cache
		if err := download.Verify(ctx, full, func(download.Progress) {}); err != nil {
			return err
		}
		verify = time.Since(start)
	} else {
		_, err := download.New(download.SourceURL).Download(ctx, full, download.Version{}, func(p download.Progress) {
			if p.Verifying && p.Done == 0 {
				transfer = time.Since(start)
			}
		})
		if err != nil {
			return err
		}
		verify = time.Since(start) - transfer
		if cache != "" {
			if err := os.Link(full, cache); err != nil {
				return err
			}
		}
	}

	const rows = 1_000_000
	sample := filepath.Join(dir, "sample.zip")
	if err := prefix(ctx, full, sample, rows); err != nil {
		return fmt.Errorf("prepare sample: %w", err)
	}
	before := time.Now()
	if err := download.Verify(ctx, sample, func(download.Progress) {}); err != nil {
		return err
	}
	sampleVerify := time.Since(before)

	var table bytes.Buffer
	hardware = cmp.Or(hardware, fmt.Sprintf("%s, %d logical CPUs, %s", runtime.GOARCH, runtime.NumCPU(), runtime.GOOS))
	fmt.Fprintf(&table, "Date: %s\nHardware: %s, %s\n", start.Format(time.RFC3339), hardware, runtime.Version())
	fmt.Fprintf(&table, "Sample: header and first %d data lines, zipped again outside the timer.\n", rows)
	fmt.Fprintln(&table, "Seconds. Total sums the stages. Download and verification are timed once per archive.")
	fmt.Fprintln(&table, "A dash means no transfer. Index covers RUCs and names, the final commit and publication.")
	fmt.Fprintln(&table, "Download time depends mainly on SUNAT and the network.")
	fmt.Fprintln(&table)
	fmt.Fprintln(&table, "Input       Rows Rejected   ZIP bytes Workers Download Verify    Load   Index   Total    DB bytes")
	db := filepath.Join(dir, "padron.db")
	for _, input := range []struct {
		name, path       string
		download, verify time.Duration
	}{
		{"sample", sample, 0, sampleVerify},
		{"full", full, transfer, verify},
	} {
		info, err := os.Stat(input.path)
		if err != nil {
			return err
		}
		dl := "-"
		if input.download > 0 {
			dl = fmt.Sprintf("%.3f", input.download.Seconds())
		}
		for _, workers := range []int{1, 2, 4} {
			m, err := measure(ctx, db, input.path, workers)
			if err != nil {
				return fmt.Errorf("%s with %d workers: %w", input.name, workers, err)
			}
			total := input.download + input.verify + m.load + m.index
			fmt.Fprintf(&table, "%-6s %9d %8d %11d %7d %8s %6.3f %7.3f %7.3f %7.3f %11d\n",
				input.name, m.rows, m.rejected, info.Size(), workers, dl, input.verify.Seconds(),
				m.load.Seconds(), m.index.Seconds(), total.Seconds(), m.size)
		}
	}
	fmt.Print(table.String())
	if err := os.MkdirAll("benchmarks", 0755); err != nil {
		return err
	}
	return os.WriteFile(start.Format("benchmarks/20060102-150405.txt"), table.Bytes(), 0644)
}

type measurement struct {
	rows, rejected int
	load, index    time.Duration
	size           int64
}

func measure(ctx context.Context, db, archive string, workers int) (m measurement, err error) {
	store, err := storage.Open(ctx, db)
	if err != nil {
		return m, err
	}
	defer func() { err = errors.Join(err, store.Close()) }()
	start := time.Now()
	err = store.Load(ctx, func(yield func(padron.Taxpayer) error) error {
		report, err := padron.ParseZip(ctx, archive, workers, yield, func(padron.Progress) {})
		m.load = time.Since(start)
		m.rows, m.rejected = report.Rows, report.Invalid
		return err
	})
	m.index = time.Since(start) - m.load
	if err != nil {
		return m, err
	}
	info, err := os.Stat(db)
	if err == nil {
		m.size = info.Size()
	}
	return m, err
}

func prefix(ctx context.Context, src, dst string, rows int) (err error) {
	z, err := zip.OpenReader(src)
	if err != nil {
		return err
	}
	defer z.Close()
	if len(z.File) != 1 {
		return errors.New("expected one file in the zip")
	}
	in, err := z.File[0].Open()
	if err != nil {
		return err
	}
	defer in.Close()
	out, err := os.Create(dst)
	if err != nil {
		return err
	}
	defer func() { err = errors.Join(err, out.Close()) }()
	w := zip.NewWriter(out)
	defer func() { err = errors.Join(err, w.Close()) }()
	entry, err := w.Create("sample.txt")
	if err != nil {
		return err
	}
	return copyLines(ctx, entry, in, rows+1)
}

func copyLines(ctx context.Context, dst io.Writer, src io.Reader, lines int) error {
	r := bufio.NewReaderSize(src, 64*1024)
	for range lines {
		if err := ctx.Err(); err != nil {
			return err
		}
		line, err := r.ReadSlice('\n')
		if err != nil {
			return err
		}
		if _, err := dst.Write(line); err != nil {
			return err
		}
	}
	return nil
}
