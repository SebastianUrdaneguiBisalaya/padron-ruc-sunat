package padron

import (
	"database/sql"
	"errors"
	"fmt"
	"strings"
	"unicode/utf8"

	"golang.org/x/text/encoding/charmap"
)

const (
	columnCount = 15
	// Every row ends with a separator, which leaves an empty last field.
	fieldCount = columnCount + 1
	rucLength  = 11
)

var (
	errFieldCount = errors.New("unexpected number of fields")
	errRUC        = errors.New("RUC is not 11 digits")
	errName       = errors.New("name is empty")
	errStatus     = errors.New("status is empty")
)

// Taxpayer is one row of the padrón. Values are kept as SUNAT publishes them;
// the nullable ones are invalid when the source has no value.
type Taxpayer struct {
	RUC        string
	Name       string
	Status     string
	Condition  sql.NullString
	Ubigeo     sql.NullString
	StreetType sql.NullString
	StreetName sql.NullString
	ZoneCode   sql.NullString
	ZoneType   sql.NullString
	Number     sql.NullString
	Interior   sql.NullString
	Lot        sql.NullString
	Apartment  sql.NullString
	Block      sql.NullString
	Kilometer  sql.NullString
}

// ParseRow turns one line of the file, without its line ending, into a
// Taxpayer. It does not keep a reference to line.
func ParseRow(line []byte) (Taxpayer, error) {
	fields, err := splitRow(line)
	if err != nil {
		return Taxpayer{}, err
	}

	t := Taxpayer{
		RUC:        fields[0],
		Name:       fields[1],
		Status:     fields[2],
		Condition:  nullable(fields[3]),
		Ubigeo:     nullable(fields[4]),
		StreetType: nullable(fields[5]),
		StreetName: nullable(fields[6]),
		ZoneCode:   nullable(fields[7]),
		ZoneType:   nullable(fields[8]),
		Number:     nullable(fields[9]),
		Interior:   nullable(fields[10]),
		Lot:        nullable(fields[11]),
		Apartment:  nullable(fields[12]),
		Block:      nullable(fields[13]),
		Kilometer:  nullable(fields[14]),
	}
	switch {
	case !isRUC(t.RUC):
		return Taxpayer{}, errRUC
	case t.Name == "":
		return Taxpayer{}, errName
	case t.Status == "":
		return Taxpayer{}, errStatus
	}
	return t, nil
}

// splitRow decodes a line from Windows-1252 and splits it into trimmed fields.
// A backslash escapes the next character, so `\|` is a pipe inside a value.
func splitRow(line []byte) ([fieldCount]string, error) {
	var fields [fieldCount]string
	var ends [fieldCount]int
	var scratch [512]byte

	decoded := scratch[:0]
	separators := 0
	for i := 0; i < len(line); i++ {
		b := line[i]
		if b == '|' {
			if separators == columnCount {
				return fields, errFieldCount
			}
			ends[separators] = len(decoded)
			separators++
			continue
		}
		if b == '\\' && i+1 < len(line) {
			i++
			b = line[i]
		}
		if b < utf8.RuneSelf {
			decoded = append(decoded, b)
		} else {
			decoded = utf8.AppendRune(decoded, charmap.Windows1252.DecodeByte(b))
		}
	}
	if separators != columnCount {
		return fields, errFieldCount
	}
	ends[columnCount] = len(decoded)

	// The fields share one string, so a row costs a single allocation.
	text := string(decoded)
	start := 0
	for i, end := range ends {
		fields[i] = strings.TrimSpace(text[start:end])
		start = end
	}
	if fields[columnCount] != "" {
		return fields, fmt.Errorf("%w: text after the last separator", errFieldCount)
	}
	return fields, nil
}

// nullable treats blank values and values made only of dashes as missing.
func nullable(value string) sql.NullString {
	if strings.Trim(value, "-") == "" {
		return sql.NullString{}
	}
	return sql.NullString{String: value, Valid: true}
}

// isRUC checks the shape only: the padrón holds a few RUCs with a wrong check
// digit, and they are real entries.
func isRUC(value string) bool {
	if len(value) != rucLength {
		return false
	}
	for i := range len(value) {
		if value[i] < '0' || value[i] > '9' {
			return false
		}
	}
	return true
}
