package main

import (
	"encoding/json"
	"path/filepath"
	"strings"
	"testing"
)

func TestExportImportCacheSyncAllAndCompletion(t *testing.T) {
	e := newTestEnv(t)
	t.Setenv("HSC_SERVER", e.ts.URL)
	t.Setenv("HSC_TOKEN", e.session)
	a, out, errb := e.newApp("")

	if code := run(t, a, "write", "testhaus/Core.v1/Portable", "--text", "hello export"); code != 0 {
		t.Fatalf("write: exit %d err=%q", code, errb.String())
	}

	snapFile := filepath.Join(t.TempDir(), "snap.json")
	if code := run(t, a, "export", "testhaus", "--out", snapFile); code != 0 {
		t.Fatalf("export: exit %d err=%q", code, errb.String())
	}
	if code := run(t, a, "house", "create", "target", "--stack", "Core.v1"); code != 0 {
		t.Fatalf("house create target: exit %d err=%q", code, errb.String())
	}
	if code := run(t, a, "import", "target", snapFile); code != 0 {
		t.Fatalf("import: exit %d err=%q", code, errb.String())
	}
	if !strings.Contains(out.String(), "1 chip(s) created") {
		t.Fatalf("expected 1 chip created in output:\n%s", out.String())
	}

	// sync --all + cache stats + cache clear.
	if code := run(t, a, "sync", "--all"); code != 0 {
		t.Fatalf("sync --all: exit %d err=%q", code, errb.String())
	}
	if code := run(t, a, "cache", "stats"); code != 0 {
		t.Fatalf("cache stats: exit %d err=%q", code, errb.String())
	}
	if code := run(t, a, "cache", "clear"); code != 0 {
		t.Fatalf("cache clear: exit %d err=%q", code, errb.String())
	}

	// whoami, version --json, status --json, agents list --json.
	aW, wOut, _ := e.connected("")
	if code := run(t, aW, "whoami"); code != 0 || !strings.Contains(wOut.String(), "admin") {
		t.Fatalf("whoami: exit %d out=%q", code, wOut.String())
	}

	aV, vOut, _ := e.connected("")
	if code := run(t, aV, "version", "--json"); code != 0 {
		t.Fatalf("version --json: exit %d", code)
	}
	var ver map[string]string
	if err := json.Unmarshal([]byte(vOut.String()), &ver); err != nil || ver["version"] == "" {
		t.Fatalf("invalid version JSON: %s", vOut.String())
	}

	aS, sOut, _ := e.connected("")
	if code := run(t, aS, "status", "--json"); code != 0 {
		t.Fatalf("status --json: exit %d", code)
	}
	var st map[string]any
	if err := json.Unmarshal([]byte(sOut.String()), &st); err != nil || st["connected"] != true {
		t.Fatalf("invalid status JSON: %s", sOut.String())
	}

	// Shell completions for all 4 shells.
	for _, sh := range []string{"bash", "zsh", "fish", "powershell"} {
		aC, cOut, cErr := e.connected("")
		if code := run(t, aC, "completion", sh); code != 0 || len(cOut.String()) == 0 {
			t.Fatalf("completion %s: exit %d err=%q", sh, code, cErr.String())
		}
	}
}
