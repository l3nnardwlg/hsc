package revision_test

import (
	"strings"
	"testing"

	"github.com/l3nnardwlg/hsc/internal/revision"
)

func BenchmarkComputeDiff(b *testing.B) {
	before := strings.Repeat("line of stable knowledge context\n", 100)
	after := before + "added decision line\n"
	b.ResetTimer()
	for i := 0; i < b.N; i++ {
		_ = revision.ComputeDiff(&before, after)
	}
}

func BenchmarkContentHash(b *testing.B) {
	payload := strings.Repeat("hsc-knowledge-payload-", 256)
	b.ResetTimer()
	for i := 0; i < b.N; i++ {
		_ = revision.ContentHash(payload)
	}
}
