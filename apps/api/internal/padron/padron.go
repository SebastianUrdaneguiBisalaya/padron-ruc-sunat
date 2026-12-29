// Package padron reads the padrón reducido, the taxpayer registry published by
// SUNAT as a zip with a single text file.
package padron

import (
	"archive/zip"
	"bufio"
	"bytes"
	"context"
	"errors"
	"fmt"
	"io"
	"slices"
	"strings"
	"sync"
	"sync/atomic"
)

const (
	// The longest row seen is 224 bytes. A longer line than this is reported as
	// invalid instead of growing the buffer.
	maxLineBytes = 64 * 1024
	// maxRowErrors bounds the memory of a report on a badly broken file.
	maxRowErrors = 100
	// batchRows is how many rows go through a channel at a time: enough for the
	// parsing to outweigh the cost of passing them on.
	batchRows = 1000
)

// header is the first line of the file. A different one means that the columns
// may have changed, so nothing after it can be trusted.
var header = [fieldCount]string{
	"RUC", "NOMBRE O RAZÓN SOCIAL", "ESTADO DEL CONTRIBUYENTE", "CONDICIÓN DE DOMICILIO",
	"UBIGEO", "TIPO DE VÍA", "NOMBRE DE VÍA", "CÓDIGO DE ZONA", "TIPO DE ZONA", "NÚMERO",
	"INTERIOR", "LOTE", "DEPARTAMENTO", "MANZANA", "KILÓMETRO", "",
}

var (
	// ErrHeader means that the file does not start with the expected columns.
	ErrHeader = errors.New("unexpected padrón header")

	errLineTooLong = errors.New("line is too long")
)

// RowError explains why a row was rejected.
type RowError struct {
	// Line is the position in the text file, where the header is line 1.
	Line int
	Err  error
}

func (e RowError) Error() string { return fmt.Sprintf("line %d: %v", e.Line, e.Err) }

func (e RowError) Unwrap() error { return e.Err }

// Report summarises a parse.
type Report struct {
	// Rows counts every row after the header, valid or not.
	Rows int
	// Invalid counts the rejected rows.
	Invalid int
	// Errors details the first rejected rows, up to 100.
	Errors []RowError
}

func (r *Report) reject(line int, err error) {
	r.Invalid++
	if len(r.Errors) < maxRowErrors {
		r.Errors = append(r.Errors, RowError{Line: line, Err: err})
	}
}

// merge adds the report of a batch. Batches arrive in any order, and the first
// errors of the file are the ones to keep.
func (r *Report) merge(batch Report) {
	r.Rows += batch.Rows
	r.Invalid += batch.Invalid
	if len(batch.Errors) == 0 {
		return
	}
	r.Errors = append(r.Errors, batch.Errors...)
	slices.SortFunc(r.Errors, func(a, b RowError) int { return a.Line - b.Line })
	r.Errors = r.Errors[:min(len(r.Errors), maxRowErrors)]
}

// Progress is how far a parse has got.
type Progress struct {
	// Rows and Invalid count the same as in Report.
	Rows, Invalid int
	// Read and Total are bytes of the text file. Read is slightly ahead of Rows.
	Read, Total int64
}

// ParseZip streams the text file inside the zip at path. See Parse. It calls
// report after each group of rows, from the same goroutine as yield.
func ParseZip(ctx context.Context, path string, workers int, yield func(Taxpayer) error, report func(Progress)) (Report, error) {
	archive, err := zip.OpenReader(path)
	if err != nil {
		return Report{}, fmt.Errorf("open padrón zip: %w", err)
	}
	defer archive.Close()

	entry, err := textFile(archive.File)
	if err != nil {
		return Report{}, err
	}
	text, err := entry.Open()
	if err != nil {
		return Report{}, fmt.Errorf("open %s: %w", entry.Name, err)
	}
	defer text.Close()

	counted := &countingReader{r: text}
	return parse(ctx, counted, workers, yield, func(r Report) {
		report(Progress{Rows: r.Rows, Invalid: r.Invalid, Read: counted.n.Load(), Total: int64(entry.UncompressedSize64)})
	})
}

// countingReader counts the bytes read, which other goroutines can load.
type countingReader struct {
	r io.Reader
	n atomic.Int64
}

func (c *countingReader) Read(p []byte) (int, error) {
	n, err := c.r.Read(p)
	c.n.Add(int64(n))
	return n, err
}

func textFile(files []*zip.File) (*zip.File, error) {
	var found *zip.File
	for _, f := range files {
		if !strings.HasSuffix(strings.ToLower(f.Name), ".txt") {
			continue
		}
		if found != nil {
			return nil, errors.New("padrón zip has more than one text file")
		}
		found = f
	}
	if found == nil {
		return nil, errors.New("padrón zip has no text file")
	}
	return found, nil
}

// Parse reads the text file from r, parses it with the given number of workers,
// at least one, and calls yield with each valid row. Calls to yield never overlap
// and come from the goroutine of the caller, but with several workers the rows
// are not in the order of the file.
//
// Invalid rows are counted in the report and skipped. Parse stops when reading
// fails, ctx is cancelled or yield returns an error; the report is then partial.
// Every goroutine has finished when it returns, so r can be closed.
func Parse(ctx context.Context, r io.Reader, workers int, yield func(Taxpayer) error) (Report, error) {
	return parse(ctx, r, workers, yield, func(Report) {})
}

// parse calls onBatch with the report so far after yielding each batch.
func parse(ctx context.Context, r io.Reader, workers int, yield func(Taxpayer) error, onBatch func(Report)) (Report, error) {
	var report Report
	lines := bufio.NewReaderSize(r, maxLineBytes)
	if err := readHeader(lines); err != nil {
		return report, err
	}

	pipeline, cancel := context.WithCancel(ctx)
	var running sync.WaitGroup
	defer running.Wait()
	defer cancel()

	// The channels are bounded, so a slow yield holds back the reader and memory
	// does not grow with the file.
	batches := make(chan batch, workers)
	results := make(chan result, workers)

	var readErr error // read only once results is closed
	running.Go(func() {
		defer close(batches)
		readErr = readBatches(pipeline, lines, batches)
	})
	running.Go(func() {
		defer close(results)
		var parsers sync.WaitGroup
		for range workers {
			parsers.Go(func() { parseBatches(pipeline, batches, results) })
		}
		parsers.Wait()
	})

	for res := range results {
		report.merge(res.report)
		for _, taxpayer := range res.taxpayers {
			if err := ctx.Err(); err != nil {
				return report, fmt.Errorf("parse padrón: %w", err)
			}
			if err := yield(taxpayer); err != nil {
				return report, fmt.Errorf("handle taxpayer %s: %w", taxpayer.RUC, err)
			}
		}
		onBatch(report)
	}
	if err := ctx.Err(); err != nil {
		return report, fmt.Errorf("parse padrón: %w", err)
	}
	return report, readErr
}

// batch is a group of consecutive lines, copied out of the read buffer.
type batch struct {
	firstLine int
	text      []byte
	lines     []lineEnd
}

// lineEnd is where a line ends in the text of its batch.
type lineEnd struct {
	end     int
	tooLong bool
}

// result is a parsed batch.
type result struct {
	taxpayers []Taxpayer
	report    Report
}

func readHeader(lines *bufio.Reader) error {
	first, err := readLine(lines)
	if err != nil && !errors.Is(err, io.EOF) && !errors.Is(err, errLineTooLong) {
		return fmt.Errorf("read padrón header: %w", err)
	}
	if fields, splitErr := splitRow(first); err != nil || splitErr != nil || fields != header {
		return ErrHeader
	}
	return nil
}

func readBatches(ctx context.Context, lines *bufio.Reader, batches chan<- batch) error {
	number := 2 // the header is line 1
	for {
		current := batch{firstLine: number, lines: make([]lineEnd, 0, batchRows)}
		var err error
		for len(current.lines) < batchRows {
			var line []byte
			line, err = readLine(lines)
			tooLong := errors.Is(err, errLineTooLong)
			if err != nil && !tooLong {
				break
			}
			err = nil
			current.text = append(current.text, line...)
			current.lines = append(current.lines, lineEnd{end: len(current.text), tooLong: tooLong})
			number++
		}
		if len(current.lines) > 0 {
			select {
			case batches <- current:
			case <-ctx.Done():
				return ctx.Err()
			}
		}
		if errors.Is(err, io.EOF) {
			return nil
		}
		if err != nil {
			return fmt.Errorf("read padrón line %d: %w", number, err)
		}
	}
}

func parseBatches(ctx context.Context, batches <-chan batch, results chan<- result) {
	for b := range batches {
		select {
		case results <- b.parse():
		case <-ctx.Done():
			return
		}
	}
}

func (b batch) parse() result {
	res := result{taxpayers: make([]Taxpayer, 0, len(b.lines)), report: Report{Rows: len(b.lines)}}
	start := 0
	for i, line := range b.lines {
		text := b.text[start:line.end]
		start = line.end
		if line.tooLong {
			res.report.reject(b.firstLine+i, errLineTooLong)
			continue
		}
		taxpayer, err := ParseRow(text)
		if err != nil {
			res.report.reject(b.firstLine+i, err)
			continue
		}
		res.taxpayers = append(res.taxpayers, taxpayer)
	}
	return res
}

// readLine returns the next line without its line ending. The slice is valid
// until the next read. It returns io.EOF only when there is nothing left, and
// errLineTooLong after skipping a line that does not fit in the buffer.
func readLine(r *bufio.Reader) ([]byte, error) {
	line, err := r.ReadSlice('\n')
	if errors.Is(err, bufio.ErrBufferFull) {
		for errors.Is(err, bufio.ErrBufferFull) {
			_, err = r.ReadSlice('\n')
		}
		if err != nil && !errors.Is(err, io.EOF) {
			return nil, err
		}
		return nil, errLineTooLong
	}
	if errors.Is(err, io.EOF) && len(line) > 0 {
		return line, nil
	}
	if err != nil {
		return nil, err
	}
	return bytes.TrimSuffix(line, []byte("\n")), nil
}
