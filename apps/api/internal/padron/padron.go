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
	"strings"
)

const (
	// The longest row seen is 224 bytes. A longer line than this is reported as
	// invalid instead of growing the buffer.
	maxLineBytes = 64 * 1024
	// maxRowErrors bounds the memory of a report on a badly broken file.
	maxRowErrors = 100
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

// ParseZip streams the text file inside the zip at path. See Parse.
func ParseZip(ctx context.Context, path string, yield func(Taxpayer) error) (Report, error) {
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

	return Parse(ctx, text, yield)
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

// Parse reads the text file from r and calls yield with each valid row, in
// order. Invalid rows are counted in the report and skipped. Parse stops when
// reading fails, ctx is cancelled or yield returns an error; the report then
// covers the rows read so far.
func Parse(ctx context.Context, r io.Reader, yield func(Taxpayer) error) (Report, error) {
	var report Report
	lines := bufio.NewReaderSize(r, maxLineBytes)

	first, err := readLine(lines)
	if err != nil && !errors.Is(err, io.EOF) && !errors.Is(err, errLineTooLong) {
		return report, fmt.Errorf("read padrón header: %w", err)
	}
	if fields, splitErr := splitRow(first); err != nil || splitErr != nil || fields != header {
		return report, ErrHeader
	}

	for number := 2; ; number++ {
		if err := ctx.Err(); err != nil {
			return report, fmt.Errorf("parse padrón: %w", err)
		}
		line, err := readLine(lines)
		if errors.Is(err, io.EOF) {
			return report, nil
		}
		if err != nil && !errors.Is(err, errLineTooLong) {
			return report, fmt.Errorf("read padrón line %d: %w", number, err)
		}
		report.Rows++
		if err != nil {
			report.reject(number, err)
			continue
		}
		taxpayer, err := ParseRow(line)
		if err != nil {
			report.reject(number, err)
			continue
		}
		if err := yield(taxpayer); err != nil {
			return report, fmt.Errorf("handle padrón line %d: %w", number, err)
		}
	}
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
