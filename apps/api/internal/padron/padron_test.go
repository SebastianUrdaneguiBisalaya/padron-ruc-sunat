package padron

import (
	"archive/zip"
	"context"
	"database/sql"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"sync/atomic"
	"testing"
	"testing/iotest"

	"golang.org/x/text/encoding/charmap"
)

const (
	headerLine = "RUC|NOMBRE O RAZÓN SOCIAL|ESTADO DEL CONTRIBUYENTE|CONDICIÓN DE DOMICILIO|UBIGEO|" +
		"TIPO DE VÍA|NOMBRE DE VÍA|CÓDIGO DE ZONA|TIPO DE ZONA|NÚMERO|INTERIOR|LOTE|DEPARTAMENTO|MANZANA|KILÓMETRO|\n"
	rowA = "20000000001|EMPRESA UNO S.A.C.|ACTIVO|HABIDO|010101|AV.|LOS PINOS|URB.|EL SOL|S/N|1|2|3|B|4|\n"
	rowB = "10000000002|PERSONA DOS|BAJA DE OFICIO|-|-|-|-|-|-|-|-|-|-|-|-|\n"
)

func encode(t *testing.T, text string) string {
	t.Helper()
	encoded, err := charmap.Windows1252.NewEncoder().String(text)
	if err != nil {
		t.Fatalf("encode fixture: %v", err)
	}
	return encoded
}

func value(s string) sql.NullString { return sql.NullString{String: s, Valid: true} }

func TestParseRow(t *testing.T) {
	full := Taxpayer{
		RUC: "20000000001", Name: "EMPRESA UNO S.A.C.", Status: "ACTIVO", Condition: value("HABIDO"),
		Ubigeo: value("010101"), StreetType: value("AV."), StreetName: value("LOS PINOS"),
		ZoneCode: value("URB."), ZoneType: value("EL SOL"), Number: value("S/N"), Interior: value("1"),
		Lot: value("2"), Apartment: value("3"), Block: value("B"), Kilometer: value("4"),
	}
	with := func(change func(*Taxpayer)) Taxpayer {
		row := full
		change(&row)
		return row
	}
	empty := func(name string) Taxpayer {
		return Taxpayer{RUC: "20000000001", Name: name, Status: "ACTIVO"}
	}

	tests := []struct {
		name    string
		row     string
		want    Taxpayer
		wantErr error
	}{
		{name: "every column", row: strings.TrimSuffix(rowA, "\n"), want: full},
		{
			name: "dashes and blanks are null",
			row:  `20000000001|EMPRESA|ACTIVO|-|--|---|----| - ||  |\ |-|-|-|-|`,
			want: empty("EMPRESA"),
		},
		{name: "values are trimmed", row: " 20000000001 |\tEMPRESA |ACTIVO  |-|-|-|-|-|-|-|-|-|-|-|-|", want: empty("EMPRESA")},
		{name: "Windows-1252", row: "20000000001|PEÑA “Ó” – €|ACTIVO|-|-|-|-|-|-|-|-|-|-|-|-|", want: empty("PEÑA “Ó” – €")},
		{name: "quotes are literal", row: `20000000001|EL "SOL|ACTIVO|-|-|-|-|-|-|-|-|-|-|-|-|`, want: empty(`EL "SOL`)},
		{name: "name of dashes is kept", row: "20000000001|-|ACTIVO|-|-|-|-|-|-|-|-|-|-|-|-|", want: empty("-")},
		{name: "RUC starting with 00", row: "00000000001|A|ACTIVO|-|-|-|-|-|-|-|-|-|-|-|-|", want: Taxpayer{RUC: "00000000001", Name: "A", Status: "ACTIVO"}},
		{
			name: "pipe inside the name",
			row:  `20000000001|UNO \| DOS|ACTIVO|HABIDO|010101|AV.|LOS PINOS|URB.|EL SOL|S/N|1|2|3|B|4|`,
			want: with(func(r *Taxpayer) { r.Name = "UNO | DOS" }),
		},
		{
			name: "pipe inside the address",
			row:  `20000000001|EMPRESA UNO S.A.C.|ACTIVO|HABIDO|010101|AV.|LOS PINOS|URB.|EL SOL|S/N|1|2|\||O-1\||4|`,
			want: with(func(r *Taxpayer) { r.Apartment, r.Block = value("|"), value("O-1|") }),
		},
		{name: "escaped backslash before a separator", row: `20000000001|EMPRESA\\|ACTIVO|-|-|-|-|-|-|-|-|-|-|-|-|`, want: empty(`EMPRESA\`)},
		{name: "unescaped extra pipe", row: "20000000001|A|B|ACTIVO|-|-|-|-|-|-|-|-|-|-|-|-|", wantErr: errFieldCount},
		{name: "missing field", row: "20000000001|A|ACTIVO|-|-|-|-|-|-|-|-|-|-|-|", wantErr: errFieldCount},
		{name: "text after the last separator", row: "20000000001|A|ACTIVO|-|-|-|-|-|-|-|-|-|-|-|-|X", wantErr: errFieldCount},
		{name: "blank line", row: "", wantErr: errFieldCount},
		{name: "non-numeric RUC", row: "AAAAAAAAAAA|A|ACTIVO|-|-|-|-|-|-|-|-|-|-|-|-|", wantErr: errRUC},
		{name: "short RUC", row: "2000000000|A|ACTIVO|-|-|-|-|-|-|-|-|-|-|-|-|", wantErr: errRUC},
		{name: "empty name", row: "20000000001||ACTIVO|-|-|-|-|-|-|-|-|-|-|-|-|", wantErr: errName},
		{name: "empty status", row: "20000000001|A| |-|-|-|-|-|-|-|-|-|-|-|-|", wantErr: errStatus},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			got, err := ParseRow([]byte(encode(t, tt.row)))
			if !errors.Is(err, tt.wantErr) {
				t.Fatalf("ParseRow() error = %v, want %v", err, tt.wantErr)
			}
			if got != tt.want {
				t.Errorf("ParseRow() = %+v, want %+v", got, tt.want)
			}
		})
	}
}

// The rows are raw bytes, because they mix Windows-1252 with UTF-8.
func TestParseRowRepairsUTF8(t *testing.T) {
	tests := []struct {
		name string
		raw  string
		want string
	}{
		{name: "UTF-8", raw: "DISE\xc3\x91O CORPORACI\xc3\x93N", want: "DISEÑO CORPORACIÓN"},
		{name: "UTF-8 with a byte undefined in Windows-1252", raw: "HERN\xc3\x81N", want: "HERNÁN"},
		{name: "UTF-8 symbol", raw: "N\xc2\xb0 5", want: "N° 5"},
		{name: "UTF-8 encoded twice", raw: "MONSE\xc3\x83\xe2\x80\x98OR", want: "MONSEÑOR"},
		{name: "UTF-8 with an HTML entity", raw: "DO\xc3&#145;A ANA", want: "DOÑA ANA"},
		{name: "other HTML entities are kept", raw: "UNO&#8729;DOS &#145;", want: "UNO&#8729;DOS &#145;"},
		{name: "both encodings in one value", raw: "PE\xd1A DISE\xc3\x91O", want: "PEÑA DISEÑO"},
		{name: "letter followed by an acute accent", raw: "MZ \xd1\xb4 CAF\xc9\xb4S", want: "MZ Ñ´ CAFÉ´S"},
		{name: "letter followed by a quote or a no-break space", raw: "PER\xda\x94 PER\xda\xa0S", want: "PERÚ” PERÚ\u00a0S"},
		{name: "lone Windows-1252 tilde", raw: "S\xc3O \xc3", want: "SÃO Ã"},
		{name: "UTF-8 tilde", raw: "S\xc3\x83O \xc3\x83", want: "SÃO Ã"},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			got, err := ParseRow([]byte("20000000001|" + tt.raw + "|ACTIVO|-|-|-|-|-|-|-|-|-|-|-|-|"))
			if err != nil {
				t.Fatalf("ParseRow() error = %v", err)
			}
			if got.Name != tt.want {
				t.Errorf("Name = %q, want %q", got.Name, tt.want)
			}
		})
	}
}

func collect(rucs *[]string) func(Taxpayer) error {
	return func(t Taxpayer) error {
		*rucs = append(*rucs, t.RUC)
		return nil
	}
}

func TestParseReportsInvalidRowsAndContinues(t *testing.T) {
	text := headerLine + rowA + "AAAAAAAAAAA|A|ACTIVO|-|-|-|-|-|-|-|-|-|-|-|-|\n" +
		strings.Repeat("X", 3*maxLineBytes) + "\n" + strings.TrimSuffix(rowB, "\n")

	var rucs []string
	report, err := Parse(t.Context(), strings.NewReader(encode(t, text)), 1, collect(&rucs))
	if err != nil {
		t.Fatalf("Parse() error = %v", err)
	}
	if got := strings.Join(rucs, ","); got != "20000000001,10000000002" {
		t.Errorf("RUCs = %s", got)
	}
	if report.Rows != 4 || report.Invalid != 2 || len(report.Errors) != 2 {
		t.Fatalf("report = %+v", report)
	}
	if e := report.Errors[0]; e.Line != 3 || !errors.Is(e, errRUC) {
		t.Errorf("first error = %v", e)
	}
	if e := report.Errors[1]; e.Line != 4 || !errors.Is(e, errLineTooLong) {
		t.Errorf("second error = %v", e)
	}
}

func TestParseBoundsReportedErrors(t *testing.T) {
	text := headerLine + strings.Repeat("bad\n", maxRowErrors+5)
	report, err := Parse(t.Context(), strings.NewReader(encode(t, text)), 1, collect(new([]string)))
	if err != nil {
		t.Fatalf("Parse() error = %v", err)
	}
	if report.Invalid != maxRowErrors+5 || len(report.Errors) != maxRowErrors {
		t.Errorf("Invalid = %d, Errors = %d", report.Invalid, len(report.Errors))
	}
}

// manyRows returns valid rows with consecutive RUCs, with a bad row before every
// 100th one.
func manyRows(t *testing.T, valid int) string {
	t.Helper()
	var text strings.Builder
	text.WriteString(headerLine)
	for i := range valid {
		if i%100 == 0 {
			text.WriteString("bad\n")
		}
		fmt.Fprintf(&text, "%011d|EMPRESA %d|ACTIVO|-|-|-|-|-|-|-|-|-|-|-|-|\n", i, i)
	}
	return encode(t, text.String())
}

func TestParseWithWorkers(t *testing.T) {
	const valid = 25*batchRows + 7
	text := manyRows(t, valid)
	for _, workers := range []int{1, 2, 8} {
		t.Run(fmt.Sprint(workers), func(t *testing.T) {
			seen := make([]int, valid)
			report, err := Parse(t.Context(), strings.NewReader(text), workers, func(p Taxpayer) error {
				i, err := strconv.Atoi(p.RUC)
				if err != nil {
					return err
				}
				if p.Name != fmt.Sprintf("EMPRESA %d", i) {
					t.Errorf("RUC %s has the name %q", p.RUC, p.Name)
				}
				seen[i]++ // no lock: the race detector checks that calls do not overlap
				return nil
			})
			if err != nil {
				t.Fatalf("Parse() error = %v", err)
			}
			for i, times := range seen {
				if times != 1 {
					t.Fatalf("row %d was seen %d times", i, times)
				}
			}
			bad := (valid + 99) / 100
			if report.Rows != valid+bad || report.Invalid != bad {
				t.Errorf("rows = %d, invalid = %d", report.Rows, report.Invalid)
			}
			if len(report.Errors) != maxRowErrors {
				t.Fatalf("errors = %d, want %d", len(report.Errors), maxRowErrors)
			}
			for i, e := range report.Errors {
				if want := 2 + i*101; e.Line != want {
					t.Fatalf("error %d is at line %d, want %d", i, e.Line, want)
				}
			}
		})
	}
}

type readerFunc func([]byte) (int, error)

func (f readerFunc) Read(p []byte) (int, error) { return f(p) }

func TestParseStopsEveryGoroutine(t *testing.T) {
	text := manyRows(t, 50*batchRows)
	errStop := errors.New("stop")
	for name, stop := range map[string]func(cancel func()) error{
		"yield fails": func(func()) error { return errStop },
		"cancelled":   func(cancel func()) error { cancel(); return nil },
	} {
		t.Run(name, func(t *testing.T) {
			ctx, cancel := context.WithCancel(t.Context())
			defer cancel()
			var closed atomic.Bool
			source := strings.NewReader(text)
			r := readerFunc(func(p []byte) (int, error) {
				if closed.Load() {
					t.Error("read after Parse returned")
				}
				return source.Read(p)
			})
			calls := 0
			_, err := Parse(ctx, r, 4, func(Taxpayer) error {
				if calls++; calls == 10 {
					return stop(cancel)
				}
				return nil
			})
			closed.Store(true)
			if !errors.Is(err, errStop) && !errors.Is(err, context.Canceled) {
				t.Errorf("Parse() error = %v", err)
			}
			if calls != 10 {
				t.Errorf("yield was called %d times", calls)
			}
		})
	}
}

func TestParseRejectsUnexpectedHeader(t *testing.T) {
	for name, text := range map[string]string{
		"empty file":      "",
		"no header":       rowA,
		"swapped columns": strings.Replace(headerLine, "LOTE|DEPARTAMENTO", "DEPARTAMENTO|LOTE", 1) + rowA,
		"not a padrón":    "<html>\n",
	} {
		t.Run(name, func(t *testing.T) {
			_, err := Parse(t.Context(), strings.NewReader(encode(t, text)), 1, collect(new([]string)))
			if !errors.Is(err, ErrHeader) {
				t.Errorf("Parse() error = %v, want ErrHeader", err)
			}
		})
	}
}

func TestParseStops(t *testing.T) {
	errStop := errors.New("stop")
	text := encode(t, headerLine+rowA+rowB)

	t.Run("when yield fails", func(t *testing.T) {
		calls := 0
		_, err := Parse(t.Context(), strings.NewReader(text), 1, func(Taxpayer) error {
			calls++
			return errStop
		})
		if !errors.Is(err, errStop) || calls != 1 {
			t.Errorf("error = %v after %d calls", err, calls)
		}
	})
	t.Run("when cancelled half way", func(t *testing.T) {
		ctx, cancel := context.WithCancel(t.Context())
		defer cancel()
		calls := 0
		_, err := Parse(ctx, strings.NewReader(text), 1, func(Taxpayer) error {
			calls++
			cancel()
			return nil
		})
		if !errors.Is(err, context.Canceled) || calls != 1 {
			t.Errorf("error = %v after %d calls", err, calls)
		}
	})
	t.Run("when reading fails", func(t *testing.T) {
		broken := io.MultiReader(strings.NewReader(text), iotest.ErrReader(errStop))
		if _, err := Parse(t.Context(), broken, 1, collect(new([]string))); !errors.Is(err, errStop) {
			t.Errorf("error = %v, want %v", err, errStop)
		}
	})
}

func writeZip(t *testing.T, files map[string]string) string {
	t.Helper()
	path := filepath.Join(t.TempDir(), "padron.zip")
	file, err := os.Create(path)
	if err != nil {
		t.Fatal(err)
	}
	defer file.Close()
	archive := zip.NewWriter(file)
	for name, content := range files {
		entry, err := archive.Create(name)
		if err != nil {
			t.Fatal(err)
		}
		if _, err := io.WriteString(entry, content); err != nil {
			t.Fatal(err)
		}
	}
	if err := archive.Close(); err != nil {
		t.Fatal(err)
	}
	return path
}

func TestParseZip(t *testing.T) {
	text := encode(t, headerLine+rowA+rowB)
	tests := []struct {
		name    string
		files   map[string]string
		want    int
		wantErr bool
	}{
		{name: "single text file", files: map[string]string{"padron_reducido_ruc.txt": text}, want: 2},
		{name: "no text file", files: map[string]string{"readme.md": "x"}, wantErr: true},
		{name: "two text files", files: map[string]string{"a.txt": text, "b.txt": text}, wantErr: true},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			var rucs []string
			_, err := ParseZip(t.Context(), writeZip(t, tt.files), 2, collect(&rucs), func(Progress) {})
			if (err != nil) != tt.wantErr {
				t.Fatalf("ParseZip() error = %v, wantErr %v", err, tt.wantErr)
			}
			if len(rucs) != tt.want {
				t.Errorf("rows = %d, want %d", len(rucs), tt.want)
			}
		})
	}
	t.Run("truncated zip", func(t *testing.T) {
		path := writeZip(t, map[string]string{"a.txt": text})
		if err := os.Truncate(path, 100); err != nil {
			t.Fatal(err)
		}
		if _, err := ParseZip(t.Context(), path, 2, collect(new([]string)), func(Progress) {}); err == nil {
			t.Error("ParseZip() accepted a truncated zip")
		}
	})
}
