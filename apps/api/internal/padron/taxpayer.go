package padron

import (
	"bytes"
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

// brokenEnye is how some rows spell "Ñ" (0xC3 0x91 in UTF-8, and 0x91 is 145).
// It is the only letter damaged this way.
var brokenEnye = []byte("\xc3&#145;")

// Taxpayer is one row of the padrón. Values are kept as SUNAT publishes them,
// except for broken encoding, which is repaired. The nullable ones are invalid
// when the source has no value.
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

// splitRow decodes a line and splits it into trimmed fields.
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
			continue
		}
		r, size := decodeRune(line[i:])
		decoded = utf8.AppendRune(decoded, r)
		i += size - 1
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

// decodeRune decodes the first character of b, which is not ASCII, and returns
// how many bytes it takes.
//
// The file is Windows-1252, but about 300 rows hold UTF-8 text, some of it encoded
// twice or with its second byte written as an HTML entity. Only the lead bytes
// 0xC2 and 0xC3, which cover the Spanish letters, are read as UTF-8: with others,
// such as 0xD1 0xB4, the file really means two Windows-1252 characters ("Ñ´").
func decodeRune(b []byte) (rune, int) {
	if b[0] != 0xC2 && b[0] != 0xC3 {
		return charmap.Windows1252.DecodeByte(b[0]), 1
	}
	if bytes.HasPrefix(b, brokenEnye) {
		return 'Ñ', len(brokenEnye)
	}
	r, size := utf8.DecodeRune(b)
	if r == utf8.RuneError {
		return charmap.Windows1252.DecodeByte(b[0]), 1
	}
	if r != 'Â' && r != 'Ã' {
		return r, size
	}

	// Encoded twice: r and the next character are the two bytes of a letter.
	next, nextSize := utf8.DecodeRune(b[size:])
	second, ok := charmap.Windows1252.EncodeRune(next)
	if !ok || nextSize < 2 {
		return r, size
	}
	letter, _ := utf8.DecodeRune([]byte{byte(r), second})
	if letter == utf8.RuneError {
		return r, size
	}
	return letter, size + nextSize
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
