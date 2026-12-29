package hsci_test

import (
	"strings"
	"testing"

	"github.com/l3nnardwlg/hsc/internal/hsci"
)

// ─── NormalizeHouseAlias ────────────────────────────────────────────────────

func TestNormalizeHouseAlias(t *testing.T) {
	cases := []struct {
		in   string
		want string
	}{
		{"zeitgeist", "zeitgeist"},
		{"ZEITGEIST", "zeitgeist"},
		{"  Zeitgeist  ", "zeitgeist"},
		{"AGF123", "agf123"},
	}
	for _, c := range cases {
		got := hsci.NormalizeHouseAlias(c.in)
		if got != c.want {
			t.Errorf("NormalizeHouseAlias(%q) = %q, want %q", c.in, got, c.want)
		}
	}
}

// ─── ValidateHouseAlias ─────────────────────────────────────────────────────

func TestValidateHouseAlias(t *testing.T) {
	t.Run("strict valid", func(t *testing.T) {
		cases := []string{"zeitgeist", "agf123", "abc"}
		for _, a := range cases {
			if _, err := hsci.ValidateHouseAlias(a, true); err != nil {
				t.Errorf("ValidateHouseAlias(%q, strict) unexpected error: %v", a, err)
			}
		}
	})

	t.Run("strict rejects hyphen", func(t *testing.T) {
		if _, err := hsci.ValidateHouseAlias("my-house", true); err == nil {
			t.Error("expected error for hyphenated alias in strict mode")
		}
	})

	t.Run("legacy accepts hyphen", func(t *testing.T) {
		if _, err := hsci.ValidateHouseAlias("my-house", false); err != nil {
			t.Errorf("legacy mode should accept hyphenated alias: %v", err)
		}
	})

	t.Run("empty rejected", func(t *testing.T) {
		if _, err := hsci.ValidateHouseAlias("", true); err == nil {
			t.Error("expected error for empty alias")
		}
	})

	t.Run("uppercased is normalized", func(t *testing.T) {
		got, err := hsci.ValidateHouseAlias("ZEITGEIST", true)
		if err != nil {
			t.Fatalf("unexpected error: %v", err)
		}
		if got != "zeitgeist" {
			t.Errorf("got %q, want zeitgeist", got)
		}
	})
}

// ─── ValidateStackAlias ─────────────────────────────────────────────────────

func TestValidateStackAlias(t *testing.T) {
	t.Run("valid", func(t *testing.T) {
		cases := []string{"Auth.v1", "Database.v1", "Core_stable", "A1B2"}
		for _, a := range cases {
			if _, err := hsci.ValidateStackAlias(a); err != nil {
				t.Errorf("ValidateStackAlias(%q) unexpected error: %v", a, err)
			}
		}
	})

	t.Run("rejects spaces", func(t *testing.T) {
		if _, err := hsci.ValidateStackAlias("Auth v1"); err == nil {
			t.Error("expected error for stack alias with space")
		}
	})

	t.Run("empty rejected", func(t *testing.T) {
		if _, err := hsci.ValidateStackAlias(""); err == nil {
			t.Error("expected error for empty stack alias")
		}
	})
}

// ─── ValidateChipAlias ──────────────────────────────────────────────────────

func TestValidateChipAlias(t *testing.T) {
	t.Run("valid simple", func(t *testing.T) {
		if _, err := hsci.ValidateChipAlias("Coreauth-System"); err != nil {
			t.Errorf("unexpected error: %v", err)
		}
	})

	t.Run("valid with spaces", func(t *testing.T) {
		if _, err := hsci.ValidateChipAlias("Coreauth System"); err != nil {
			t.Errorf("unexpected error: %v", err)
		}
	})

	t.Run("rejects braces", func(t *testing.T) {
		if _, err := hsci.ValidateChipAlias("bad{alias}"); err == nil {
			t.Error("expected error for chip alias with braces")
		}
	})

	t.Run("rejects newline", func(t *testing.T) {
		if _, err := hsci.ValidateChipAlias("bad\nalias"); err == nil {
			t.Error("expected error for chip alias with newline")
		}
	})
}

// ─── Parse ──────────────────────────────────────────────────────────────────

func TestParse(t *testing.T) {
	t.Run("full chip with index leaf", func(t *testing.T) {
		addr, err := hsci.Parse(`/H{zeitgeist}/S{Auth.v1}/C{"Coreauth System"}/I`)
		if err != nil {
			t.Fatalf("unexpected error: %v", err)
		}
		if addr.House != "zeitgeist" {
			t.Errorf("house = %q, want zeitgeist", addr.House)
		}
		if addr.Stack != "Auth.v1" {
			t.Errorf("stack = %q, want Auth.v1", addr.Stack)
		}
		if addr.Chip != "Coreauth System" {
			t.Errorf("chip = %q, want \"Coreauth System\"", addr.Chip)
		}
		if !addr.HasIndexLeaf {
			t.Error("expected HasIndexLeaf = true")
		}
	})

	t.Run("bare simple chip", func(t *testing.T) {
		addr, err := hsci.Parse(`/H{zeitgeist}/S{Database.v1}/C{SchemaDocs}/I`)
		if err != nil {
			t.Fatalf("unexpected error: %v", err)
		}
		if addr.Chip != "SchemaDocs" {
			t.Errorf("chip = %q, want SchemaDocs", addr.Chip)
		}
	})

	t.Run("house only", func(t *testing.T) {
		addr, err := hsci.Parse(`/H{zeitgeist}`)
		if err != nil {
			t.Fatalf("unexpected error: %v", err)
		}
		if addr.Stack != "" || addr.Chip != "" {
			t.Errorf("expected empty stack/chip, got stack=%q chip=%q", addr.Stack, addr.Chip)
		}
	})

	t.Run("conflict variant", func(t *testing.T) {
		addr, err := hsci.Parse(`/H{zeitgeist}/S{Auth.v1}/C{"Coreauth System"}{abc123}/I`)
		if err != nil {
			t.Fatalf("unexpected error: %v", err)
		}
		if addr.ConflictClientHash != "abc123" {
			t.Errorf("conflictClientHash = %q, want abc123", addr.ConflictClientHash)
		}
	})

	t.Run("uppercased house is normalized", func(t *testing.T) {
		addr, err := hsci.Parse(`/H{ZEITGEIST}/S{Auth.v1}/C{Doc}/I`)
		if err != nil {
			t.Fatalf("unexpected error: %v", err)
		}
		if addr.House != "zeitgeist" {
			t.Errorf("house = %q, want zeitgeist (normalized)", addr.House)
		}
	})

	t.Run("invalid path rejected", func(t *testing.T) {
		if _, err := hsci.Parse(`not-an-hsci-path`); err == nil {
			t.Error("expected error for invalid path")
		}
	})
}

// ─── Canonical / Round-Trip ─────────────────────────────────────────────────

func TestCanonicalRoundTrip(t *testing.T) {
	cases := []string{
		`/H{zeitgeist}`,
		`/H{zeitgeist}/S{Auth.v1}`,
		`/H{zeitgeist}/S{Auth.v1}/C{"Coreauth System"}/I`,
		`/H{zeitgeist}/S{Auth.v1}/C{SchemaDocs}/I`,
		`/H{zeitgeist}/S{Auth.v1}/C{"Coreauth System"}{deadbeef}/I`,
	}
	for _, raw := range cases {
		addr, err := hsci.Parse(raw)
		if err != nil {
			t.Errorf("Parse(%q) failed: %v", raw, err)
			continue
		}
		got := addr.Canonical()
		if got != raw {
			t.Errorf("canonical round-trip failed:\n  in:  %s\n  out: %s", raw, got)
		}
	}
}

// ─── FormatChip / FormatChipToken ───────────────────────────────────────────

func TestFormatChip(t *testing.T) {
	got := hsci.FormatChip("ZEITGEIST", "Auth.v1", "Coreauth System")
	want := `/H{zeitgeist}/S{Auth.v1}/C{"Coreauth System"}/I`
	if got != want {
		t.Errorf("FormatChip = %q, want %q", got, want)
	}
}

func TestFormatCLIReference(t *testing.T) {
	got := hsci.FormatCLIReference("zeitgeist", "Auth.v1", "Coreauth System")
	if !strings.HasPrefix(got, "zeitgeist/Auth.v1/") {
		t.Errorf("unexpected CLI reference: %q", got)
	}
}

func TestParseEdgeCases(t *testing.T) {
	invalid := []string{
		"",
		"   ",
		"/H{}",
		"/H{zeitgeist}/S{}",
		"/H{zeitgeist}/S{Auth.v1}/C{}",
		"zeitgeist/Auth.v1",
	}
	for _, raw := range invalid {
		if _, err := hsci.Parse(raw); err == nil {
			t.Errorf("Parse(%q) expected error, got nil", raw)
		}
	}

	if got := hsci.FormatHouse("  MyHouse  "); got != "/H{myhouse}" {
		t.Errorf("FormatHouse = %q, want /H{myhouse}", got)
	}
	if got := hsci.FormatStack("MyHouse", "Core.v1"); got != "/H{myhouse}/S{Core.v1}" {
		t.Errorf("FormatStack = %q, want /H{myhouse}/S{Core.v1}", got)
	}
}
