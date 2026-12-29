package main

import (
	"encoding/json"
	"strings"
	"testing"

	"github.com/l3nnardwlg/hsc/client"
)

func TestHouseStackAndRecoveryCommands(t *testing.T) {
	e := newTestEnv(t)
	t.Setenv("HSC_SERVER", e.ts.URL)
	t.Setenv("HSC_TOKEN", e.session)
	a, out, errb := e.newApp("")

	if code := run(t, a, "house", "create", "nebula", "--description", "Nebula space", "--stack", "Main.v1"); code != 0 {
		t.Fatalf("house create: exit %d err=%q", code, errb.String())
	}
	if code := run(t, a, "house", "edit", "nebula", "--description", "Nebula refined"); code != 0 {
		t.Fatalf("house edit: exit %d err=%q", code, errb.String())
	}
	if code := run(t, a, "stack", "create", "nebula/Exp.v2", "--parent", "Main.v1", "--description", "Experiment"); code != 0 {
		t.Fatalf("stack create: exit %d err=%q", code, errb.String())
	}
	if code := run(t, a, "stack", "edit", "nebula/Exp.v2", "--description", "Updated exp"); code != 0 {
		t.Fatalf("stack edit: exit %d err=%q", code, errb.String())
	}

	// Write two revisions, diff them, restore v1, rm, undelete.
	if code := run(t, a, "write", "nebula/Main.v1/Plan", "--text", "alpha\n", "--summary", "v1"); code != 0 {
		t.Fatalf("write v1: exit %d err=%q", code, errb.String())
	}
	if code := run(t, a, "write", "nebula/Main.v1/Plan", "--text", "alpha\nbeta\n", "--summary", "v2"); code != 0 {
		t.Fatalf("write v2: exit %d err=%q", code, errb.String())
	}

	aHist, histOut, _ := e.newApp("")
	if code := run(t, aHist, "history", "nebula/Main.v1/Plan", "--json"); code != 0 {
		t.Fatalf("history --json: exit %d", code)
	}
	var revs []client.Revision
	if err := json.Unmarshal([]byte(histOut.String()), &revs); err != nil || len(revs) < 2 {
		t.Fatalf("revs parse: err=%v len=%d", err, len(revs))
	}

	aDiff, diffOut, diffErr := e.newApp("")
	if code := run(t, aDiff, "diff", revs[len(revs)-1].ID, revs[0].ID); code != 0 {
		t.Fatalf("diff: exit %d err=%q", code, diffErr.String())
	}
	if !strings.Contains(diffOut.String(), "+beta") {
		t.Fatalf("expected +beta in diff output:\n%s", diffOut.String())
	}

	if code := run(t, a, "restore", "nebula/Main.v1/Plan", revs[len(revs)-1].ID); code != 0 {
		t.Fatalf("restore: exit %d err=%q", code, errb.String())
	}
	if code := run(t, a, "rm", "nebula/Main.v1/Plan"); code != 0 {
		t.Fatalf("rm: exit %d err=%q", code, errb.String())
	}
	if code := run(t, a, "undelete", "nebula/Main.v1/Plan"); code != 0 {
		t.Fatalf("undelete: exit %d err=%q", code, errb.String())
	}

	if code := run(t, a, "stack", "delete", "nebula/Exp.v2"); code != 0 {
		t.Fatalf("stack delete: exit %d err=%q", code, errb.String())
	}
	if code := run(t, a, "house", "delete", "nebula"); code != 0 {
		t.Fatalf("house delete: exit %d err=%q", code, errb.String())
	}
	if !strings.Contains(out.String(), "Deleted house nebula.") {
		t.Fatalf("missing delete confirmation:\n%s", out.String())
	}
}
