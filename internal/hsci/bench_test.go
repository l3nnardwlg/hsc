package hsci_test

import (
	"testing"

	"github.com/l3nnardwlg/hsc/internal/hsci"
)

func BenchmarkParse(b *testing.B) {
	raw := `/H{zeitgeist}/S{Auth.v1}/C{"Coreauth System"}{deadbeef}/I`
	b.ResetTimer()
	for i := 0; i < b.N; i++ {
		if _, err := hsci.Parse(raw); err != nil {
			b.Fatal(err)
		}
	}
}

func BenchmarkFormatChip(b *testing.B) {
	for i := 0; i < b.N; i++ {
		_ = hsci.FormatChip("zeitgeist", "Auth.v1", "Coreauth System")
	}
}
