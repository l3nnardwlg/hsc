package acl_test

import (
	"path/filepath"
	"testing"

	"github.com/l3nnardwlg/hsc/internal/acl"
	"github.com/l3nnardwlg/hsc/internal/storage"
)

// ─── ParseLevel ─────────────────────────────────────────────────────────────

func TestParseLevel(t *testing.T) {
	cases := []struct {
		in   string
		want acl.Level
	}{
		{"admin", acl.LevelAdmin},
		{"read-write", acl.LevelReadWrite},
		{"write", acl.LevelReadWrite},
		{"write-proposal", acl.LevelWriteProposal},
		{"read", acl.LevelRead},
		{"read-only", acl.LevelRead},
		{"", acl.LevelNone},
		{"unknown", acl.LevelNone},
	}
	for _, c := range cases {
		got := acl.ParseLevel(c.in)
		if got != c.want {
			t.Errorf("ParseLevel(%q) = %v, want %v", c.in, got, c.want)
		}
	}
}

// ─── MatchScopes ─────────────────────────────────────────────────────────────

func TestMatchScopes_WildcardGrantsAll(t *testing.T) {
	scopes := []storage.ScopePermission{{Scope: "/H{*}/*", Access: "read-write"}}
	got := acl.MatchScopes(scopes, "anyhouse", "anystack")
	if got != acl.LevelReadWrite {
		t.Errorf("wildcard scope should grant read-write; got %v", got)
	}
}

func TestMatchScopes_HouseWildcard(t *testing.T) {
	scopes := []storage.ScopePermission{{Scope: "/H{zeitgeist}/*", Access: "read"}}

	if got := acl.MatchScopes(scopes, "zeitgeist", "Auth.v1"); got < acl.LevelRead {
		t.Errorf("house wildcard should grant read on any stack; got %v", got)
	}
	if got := acl.MatchScopes(scopes, "other-house", "Auth.v1"); got != acl.LevelNone {
		t.Errorf("house wildcard must not apply to other houses; got %v", got)
	}
}

func TestMatchScopes_StackExact(t *testing.T) {
	scopes := []storage.ScopePermission{{Scope: "/H{zeitgeist}/S{Auth.v1}", Access: "read-write"}}

	if got := acl.MatchScopes(scopes, "zeitgeist", "Auth.v1"); got < acl.LevelReadWrite {
		t.Errorf("exact stack scope should grant read-write; got %v", got)
	}
	if got := acl.MatchScopes(scopes, "zeitgeist", "Database.v1"); got >= acl.LevelReadWrite {
		t.Errorf("exact stack scope must not apply to other stacks; got %v", got)
	}
}

func TestMatchScopes_Empty(t *testing.T) {
	if got := acl.MatchScopes(nil, "h", "s"); got != acl.LevelNone {
		t.Errorf("empty scopes should return LevelNone; got %v", got)
	}
}

func TestMatchScopes_CompactSyntax(t *testing.T) {
	// Registration keys can embed access in the scope string: `/H{*}/*:read`
	scopes := []storage.ScopePermission{{Scope: "/H{*}/*:read-write"}}
	if got := acl.MatchScopes(scopes, "h", "s"); got < acl.LevelReadWrite {
		t.Errorf("compact scope syntax: got %v, want ≥ read-write", got)
	}
}

func TestMatchScopes_BestWins(t *testing.T) {
	scopes := []storage.ScopePermission{
		{Scope: "/H{zeitgeist}/*", Access: "read"},
		{Scope: "/H{zeitgeist}/S{Auth.v1}", Access: "admin"},
	}
	// Admin on Auth.v1 should win
	if got := acl.MatchScopes(scopes, "zeitgeist", "Auth.v1"); got != acl.LevelAdmin {
		t.Errorf("admin scope should win; got %v", got)
	}
	// Read-only on other stacks
	if got := acl.MatchScopes(scopes, "zeitgeist", "Database.v1"); got != acl.LevelRead {
		t.Errorf("other stacks should only get read; got %v", got)
	}
}

// ─── Evaluator (DB-backed) ───────────────────────────────────────────────────

func TestEvaluatorAuditorStrictlyReadOnly(t *testing.T) {
	store, err := storage.Open(storage.Options{
		DatabasePath: filepath.Join(t.TempDir(), "acl.db"),
		BackupDir:    t.TempDir(),
	})
	if err != nil {
		t.Fatalf("storage.Open: %v", err)
	}
	defer store.Close()

	// Insert a broad wildcard read-write rule that would otherwise match any user.
	if _, err := store.DB().Exec(
		`INSERT INTO acl_rules (id, target_type, house_alias, stack_alias, hsci_pattern, subject_type, subject_name, access, updated_at)
		 VALUES ('acl-test-1', 'house', '*', '', '/H{*}/*', 'user', '*', 'read-write', '2026-01-01T00:00:00Z')`,
	); err != nil {
		t.Fatalf("insert acl rule: %v", err)
	}

	eval := acl.NewEvaluator(store.DB())
	auditor := acl.Principal{
		Authenticated: true,
		Kind:          "user",
		ID:            "aud-1",
		Handle:        "auditor1",
		Role:          "auditor",
	}

	if eval.IsInstanceAdmin(auditor) {
		t.Fatal("auditor must never be instance admin")
	}
	if lvl := eval.EffectiveLevel(auditor, "zeitgeist", "Auth.v1"); lvl != acl.LevelRead {
		t.Fatalf("auditor EffectiveLevel = %v, want LevelRead even with wildcard write rule", lvl)
	}
	perms := eval.ChipPermissions(auditor, "zeitgeist", "Auth.v1")
	if !perms.CanRead || perms.CanWrite || perms.CanApprove || perms.CanResolveConflict {
		t.Fatalf("auditor ChipPermissions = %+v, want read-only", perms)
	}

	// Regular member gets read-write via the wildcard rule, and agent cannot approve.
	member := acl.Principal{
		Authenticated: true,
		Kind:          "user",
		ID:            "mem-1",
		Handle:        "dev1",
		Role:          "member",
	}
	if lvl := eval.EffectiveLevel(member, "zeitgeist", "Auth.v1"); lvl != acl.LevelReadWrite {
		t.Fatalf("member EffectiveLevel = %v, want LevelReadWrite", lvl)
	}
	agent := member
	agent.AgentName = "claude-code"
	agentPerms := eval.ChipPermissions(agent, "zeitgeist", "Auth.v1")
	if !agentPerms.CanWrite || agentPerms.CanApprove {
		t.Fatalf("agent should write but not approve: %+v", agentPerms)
	}
	if author := agent.ToAuthor(); author.Kind != "agent" || author.Handle != "agent:claude-code" {
		t.Fatalf("unexpected agent author: %+v", author)
	}
}
