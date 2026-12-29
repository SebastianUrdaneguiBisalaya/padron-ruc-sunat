package benchmark

import (
	"bytes"
	"errors"
	"io"
	"strings"
	"testing"
)

func TestCopyLines(t *testing.T) {
	const sample = "header|\nPE\xd1A\\|A|\n"
	for _, tt := range []struct {
		name    string
		input   string
		wantErr error
	}{
		{"keep original bytes", sample + "extra|\n", nil},
		{"short input", sample[:len(sample)-1], io.EOF},
	} {
		t.Run(tt.name, func(t *testing.T) {
			var dst bytes.Buffer
			err := copyLines(t.Context(), &dst, strings.NewReader(tt.input), 2)
			if !errors.Is(err, tt.wantErr) {
				t.Fatalf("copyLines returned %v, want %v", err, tt.wantErr)
			}
			if err == nil && dst.String() != sample {
				t.Fatalf("unexpected sample %q", dst.String())
			}
		})
	}
}
