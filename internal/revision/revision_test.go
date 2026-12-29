package revision_test

import (
	"strings"
	"testing"

	"github.com/l3nnardwlg/hsc/internal/revision"
)

func TestNewID(t *testing.T) {
	a, b := revision.NewID(), revision.NewID()
	if a == b {
		t.Error("two consecutive NewID() calls returned identical IDs")
	}
	if !strings.HasPrefix(a, "r-") && !strings.HasPrefix(a, "rev_") {
		t.Errorf("revision ID %q does not match expected prefix pattern", a)
	}
}

func TestContentHash(t *testing.T) {
	h1 := revision.ContentHash("hello world")
	h2 := revision.ContentHash("hello world")
	h3 := revision.ContentHash("hello world!")

	if h1 != h2 {
		t.Error("same input produced different hashes")
	}
	if h1 == h3 {
		t.Error("different inputs produced same hash")
	}
	if len(h1) == 0 {
		t.Error("content hash is empty")
	}
}

func TestComputeDiff_AddedLines(t *testing.T) {
	before := "line1\nline2\n"
	after := "line1\nline2\nline3\n"

	d := revision.ComputeDiff(&before, after)
	if d.Stats.Additions == 0 {
		t.Error("expected additions > 0")
	}
	if d.Stats.Deletions != 0 {
		t.Errorf("expected deletions = 0, got %d", d.Stats.Deletions)
	}
}

func TestComputeDiff_RemovedLines(t *testing.T) {
	before := "line1\nline2\nline3\n"
	after := "line1\n"

	d := revision.ComputeDiff(&before, after)
	if d.Stats.Deletions == 0 {
		t.Error("expected deletions > 0")
	}
}

func TestComputeDiff_FromNil(t *testing.T) {
	d := revision.ComputeDiff(nil, "initial content\n")
	if d.Stats.Additions == 0 {
		t.Error("expected additions > 0 when previous content is nil")
	}
	if d.Stats.Deletions != 0 {
		t.Errorf("expected deletions = 0, got %d", d.Stats.Deletions)
	}
}

func TestComputeDiff_Identical(t *testing.T) {
	content := "no changes here\n"
	d := revision.ComputeDiff(&content, content)
	if !d.Identical {
		t.Errorf("identical content: expected Identical=true, got additions=%d deletions=%d",
			d.Stats.Additions, d.Stats.Deletions)
	}
}

func TestComputeDiff_EmptyAndMultiLineReplacement(t *testing.T) {
	empty := ""
	dEmpty := revision.ComputeDiff(&empty, "")
	if !dEmpty.Identical || dEmpty.Stats.Additions != 0 || dEmpty.Stats.Deletions != 0 {
		t.Fatalf("empty diff should be identical: %+v", dEmpty)
	}

	before := "alpha\nbeta\ngamma\ndelta\n"
	after := "alpha\nBETA\ngamma\nepsilon\n"
	d := revision.ComputeDiff(&before, after)
	if d.Identical {
		t.Fatal("expected non-identical diff")
	}
	if d.Stats.Additions < 2 || d.Stats.Deletions < 2 {
		t.Fatalf("expected >=2 additions and deletions, got %+v", d.Stats)
	}

	if h1, h2 := revision.ContentHash(before), revision.ContentHash(after); h1 == h2 || len(h1) != 64 {
		t.Fatalf("ContentHash unexpected: %q vs %q", h1, h2)
	}
}
