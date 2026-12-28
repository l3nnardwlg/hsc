package conflict_test

import (
	"strings"
	"testing"

	"github.com/l3nnardwlg/hsc/internal/conflict"
)

func TestNewVariantID(t *testing.T) {
	a, b := conflict.NewVariantID(), conflict.NewVariantID()
	if a == b {
		t.Error("two consecutive NewVariantID() calls returned identical IDs")
	}
	if !strings.HasPrefix(a, "cfv_") {
		t.Errorf("variant ID %q does not start with cfv_", a)
	}
}

func TestBuildVariant(t *testing.T) {
	v := conflict.BuildVariant(
		"zeitgeist", "Auth.v1", "Coreauth System",
		"clientA", "sim-worker-01",
		"v:original-rev",
		"Content from client A", "concurrent proposal",
		nil, "2026-12-13T00:00:00Z",
	)

	if !strings.Contains(v.VariantAddress, "clientA") {
		t.Errorf("variant address should include clientHash, got: %q", v.VariantAddress)
	}
	if v.ClientHash != "clientA" {
		t.Errorf("ClientHash = %q, want clientA", v.ClientHash)
	}
	if v.IndexContent != "Content from client A" {
		t.Errorf("IndexContent = %q, unexpected", v.IndexContent)
	}
	if v.RevisionID == "" {
		t.Error("variant RevisionID must not be empty")
	}
	if v.BaseRevisionID == "" {
		t.Error("BaseRevisionID must not be empty")
	}
}

func TestBuildVariant_UniquePerCall(t *testing.T) {
	v1 := conflict.BuildVariant("h", "S.v1", "chip", "cA", "client-a", "rev1", "c1", "s1", nil, "ts")
	v2 := conflict.BuildVariant("h", "S.v1", "chip", "cA", "client-a", "rev1", "c1", "s1", nil, "ts")
	if v1.ID == v2.ID {
		t.Error("two BuildVariant calls with identical input produced the same variant ID")
	}
}
