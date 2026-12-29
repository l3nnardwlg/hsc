package main

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/l3nnardwlg/hsc/client"
	"github.com/l3nnardwlg/hsc/internal/config"
	"github.com/l3nnardwlg/hsc/internal/server"
)

// safeBuffer lets the test read command output while the command is still running.
type safeBuffer struct {
	mu sync.Mutex
	b  bytes.Buffer
}

func (s *safeBuffer) Write(p []byte) (int, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.b.Write(p)
}

func (s *safeBuffer) String() string {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.b.String()
}

type testEnv struct {
	t       *testing.T
	inst    *server.Instance
	ts      *httptest.Server
	session string
}

func newTestEnv(t *testing.T) *testEnv {
	t.Helper()
	cfg := config.Default()
	cfg.Storage.DatabasePath = ":memory:"
	cfg.Storage.BackupDir = t.TempDir()
	cfg.Storage.StrictHouseAliases = false
	cfg.Sync.TickIntervalMs = 200
	cfg.Security.RateLimitRPS = 10000
	cfg.Security.RateLimitBurst = 10000
	inst, err := server.New(cfg, slog.New(slog.NewTextHandler(io.Discard, nil)))
	if err != nil {
		t.Fatal(err)
	}
	inst.Auth.DeviceCodeInterval = 0
	ts := httptest.NewServer(inst.Handler)
	t.Cleanup(func() {
		ts.Close()
		ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		_ = inst.Shutdown(ctx)
	})

	e := &testEnv{t: t, inst: inst, ts: ts}
	var out struct {
		SessionToken string `json:"sessionToken"`
	}
	e.post("/api/v1/onboarding/complete", "", map[string]any{
		"instanceName": "test-instance", "adminHandle": "admin", "adminEmail": "admin@test.local",
		"adminPassword": "P@ssword123!", "firstHouseAlias": "testhaus", "firstStackAlias": "Core.v1",
	}, &out)
	e.session = out.SessionToken
	return e
}

func (e *testEnv) post(path, bearer string, body, out any) {
	e.t.Helper()
	raw, _ := json.Marshal(body)
	req, _ := http.NewRequest(http.MethodPost, e.ts.URL+path, bytes.NewReader(raw))
	req.Header.Set("Content-Type", "application/json")
	if bearer != "" {
		req.Header.Set("Authorization", "Bearer "+bearer)
	}
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		e.t.Fatal(err)
	}
	defer resp.Body.Close()
	if out != nil {
		_ = json.NewDecoder(resp.Body).Decode(out)
	}
}

// newApp returns an app writing to buffers, with its own empty config directory.
func (e *testEnv) newApp(stdin string) (*app, *safeBuffer, *safeBuffer) {
	out, errb := &safeBuffer{}, &safeBuffer{}
	return &app{
		dir:          filepath.Join(e.t.TempDir(), "hsc"),
		io:           streams{in: strings.NewReader(stdin), out: out, err: errb},
		openBrowser:  func(string) error { return nil },
		pollInterval: 20 * time.Millisecond,
	}, out, errb
}

func (e *testEnv) regKey() string {
	_, key, err := e.inst.Auth.CreateRegistrationKey("cli-test", true, false, 1, []string{"/H{*}/*:read-write"})
	if err != nil {
		e.t.Fatal(err)
	}
	return key
}

// connected returns an app that is already connected through a registration key.
func (e *testEnv) connected(stdin string) (*app, *safeBuffer, *safeBuffer) {
	a, out, errb := e.newApp(stdin)
	if code := a.run(context.Background(), []string{"connect", "--server", e.ts.URL, "--auth-key", e.regKey(), "--name", "test-box"}); code != 0 {
		e.t.Fatalf("connect failed (%d): %s", code, errb.String())
	}
	out.b.Reset()
	return a, out, errb
}

func run(t *testing.T, a *app, args ...string) int {
	t.Helper()
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	defer cancel()
	return a.run(ctx, args)
}

// ─── connect ─────────────────────────────────────────────────────────────────

func TestConnect_BrowserApprovalFlow(t *testing.T) {
	e := newTestEnv(t)
	a, out, errb := e.newApp("")

	var opened string
	a.openBrowser = func(u string) error { opened = u; return nil }

	done := make(chan int, 1)
	go func() { done <- run(t, a, "connect", "--server", e.ts.URL, "--name", "dev-laptop") }()

	// The command prints the code the user must confirm; approve exactly that code.
	codeRe := regexp.MustCompile(`[BCDFGHJKLMNPQRSTVWXZ]{4}-[BCDFGHJKLMNPQRSTVWXZ]{4}`)
	var code string
	deadline := time.Now().Add(5 * time.Second)
	for time.Now().Before(deadline) && code == "" {
		code = codeRe.FindString(out.String())
		time.Sleep(10 * time.Millisecond)
	}
	if code == "" {
		t.Fatalf("no user code printed. out=%q err=%q", out.String(), errb.String())
	}
	e.post("/api/v1/auth/device/decision", e.session, map[string]any{"userCode": code, "approve": true}, nil)

	if got := <-done; got != 0 {
		t.Fatalf("connect exit = %d, stderr=%s", got, errb.String())
	}
	if !strings.Contains(opened, "/device?code=") {
		t.Fatalf("browser opened %q, want the approval link", opened)
	}
	cfg, err := client.LoadConfig(a.dir)
	if err != nil || !cfg.Connected() || cfg.Name != "dev-laptop" || cfg.Identity != "admin" {
		t.Fatalf("saved config = %+v, %v", cfg, err)
	}
	if !strings.Contains(out.String(), "Connected as admin") {
		t.Fatalf("output missing confirmation: %s", out.String())
	}
}

func TestConnect_DeniedLeavesNoCredentials(t *testing.T) {
	e := newTestEnv(t)
	a, out, errb := e.newApp("")
	done := make(chan int, 1)
	go func() { done <- run(t, a, "connect", "--server", e.ts.URL, "--no-browser") }()

	codeRe := regexp.MustCompile(`[A-Z]{4}-[A-Z]{4}`)
	var code string
	for deadline := time.Now().Add(5 * time.Second); time.Now().Before(deadline) && code == ""; time.Sleep(10 * time.Millisecond) {
		code = codeRe.FindString(out.String())
	}
	e.post("/api/v1/auth/device/decision", e.session, map[string]any{"userCode": code, "approve": false}, nil)

	if got := <-done; got != 1 {
		t.Fatalf("exit = %d, want 1", got)
	}
	if !strings.Contains(errb.String(), "denied") {
		t.Fatalf("stderr should say denied: %s", errb.String())
	}
	if cfg, _ := client.LoadConfig(a.dir); cfg.Connected() {
		t.Fatal("a denied request must not store credentials")
	}
}

func TestConnect_PasswordFromStdinNeverAFlag(t *testing.T) {
	e := newTestEnv(t)
	a, _, errb := e.newApp("P@ssword123!\n")
	if code := run(t, a, "connect", "--server", e.ts.URL, "--user", "admin"); code != 0 {
		t.Fatalf("exit %d: %s", code, errb.String())
	}
	if cfg, _ := client.LoadConfig(a.dir); !cfg.Connected() {
		t.Fatal("expected stored credentials")
	}

	bad, _, errb2 := e.newApp("wrong-password\n")
	if code := run(t, bad, "connect", "--server", e.ts.URL, "--user", "admin"); code != 1 || !strings.Contains(errb2.String(), "wrong handle/e-mail or password") {
		t.Fatalf("wrong password: exit %d, stderr %q", code, errb2.String())
	}
}

func TestConnect_RegistrationKeyAndBadKey(t *testing.T) {
	e := newTestEnv(t)
	a, _, errb := e.newApp("")
	if code := run(t, a, "connect", "--server", e.ts.URL, "--auth-key", "hsc-regkey-nope"); code != 1 || !strings.Contains(errb.String(), "registration key is invalid") {
		t.Fatalf("bad key: exit %d, stderr %q", code, errb.String())
	}
	if code := run(t, a, "connect", "--server", e.ts.URL, "--auth-key", e.regKey()); code != 0 {
		t.Fatalf("good key: exit %d, stderr %q", code, errb.String())
	}
}

func TestConnect_UsageAndUnreachable(t *testing.T) {
	e := newTestEnv(t)
	a, _, errb := e.newApp("")
	if code := run(t, a, "connect"); code != 2 || !strings.Contains(errb.String(), "no server given") {
		t.Fatalf("no server: exit %d, %q", code, errb.String())
	}
	errb.b.Reset()
	if code := run(t, a, "connect", "--server", e.ts.URL, "--auth-key", "k", "--user", "u"); code != 2 {
		t.Fatalf("both --auth-key and --user: exit %d", code)
	}
	errb.b.Reset()
	if code := run(t, a, "connect", "--server", "http://127.0.0.1:1"); code != 1 || !strings.Contains(errb.String(), "cannot reach") {
		t.Fatalf("unreachable: exit %d, %q", code, errb.String())
	}
}

func TestConnect_RefusesUnsetUpServer(t *testing.T) {
	cfg := config.Default()
	cfg.Storage.DatabasePath = filepath.Join(t.TempDir(), "x.db")
	cfg.Storage.BackupDir = t.TempDir()
	inst, err := server.New(cfg, slog.New(slog.NewTextHandler(io.Discard, nil)))
	if err != nil {
		t.Fatal(err)
	}
	ts := httptest.NewServer(inst.Handler)
	defer ts.Close()
	defer inst.Shutdown(context.Background())

	a := &app{dir: t.TempDir(), io: streams{in: strings.NewReader(""), out: io.Discard, err: &safeBuffer{}}}
	errb := a.io.err.(*safeBuffer)
	if code := a.run(context.Background(), []string{"connect", "--server", ts.URL}); code != 1 || !strings.Contains(errb.String(), "has not been set up yet") {
		t.Fatalf("exit %d, stderr %q", code, errb.String())
	}
}

func TestConnect_AlreadyConnectedIsANoOp(t *testing.T) {
	e := newTestEnv(t)
	a, out, _ := e.connected("")
	before, _ := client.LoadConfig(a.dir)
	if code := run(t, a, "connect", "--server", e.ts.URL); code != 0 || !strings.Contains(out.String(), "Already connected") {
		t.Fatalf("exit %d, out %q", code, out.String())
	}
	if after, _ := client.LoadConfig(a.dir); after.ClientToken != before.ClientToken {
		t.Fatal("reconnecting must not mint a second client")
	}
}

// ─── logout / status ─────────────────────────────────────────────────────────

func TestLogout_KeepsServerDropsToken(t *testing.T) {
	e := newTestEnv(t)
	a, out, _ := e.connected("")
	if code := run(t, a, "logout"); code != 0 {
		t.Fatalf("exit %d", code)
	}
	cfg, _ := client.LoadConfig(a.dir)
	if cfg.Connected() || cfg.Server == "" {
		t.Fatalf("after logout: %+v", cfg)
	}
	out.b.Reset()
	run(t, a, "logout")
	if !strings.Contains(out.String(), "Not connected") {
		t.Fatalf("second logout should be a no-op: %q", out.String())
	}
}

func TestStatus_OnlineOfflineAndRevoked(t *testing.T) {
	e := newTestEnv(t)
	a, out, _ := e.connected("")

	run(t, a, "status")
	for _, want := range []string{"test-instance", "test-box", "signed in as", "Cache:"} {
		if !strings.Contains(out.String(), want) {
			t.Fatalf("status missing %q:\n%s", want, out.String())
		}
	}

	cfg, _ := client.LoadConfig(a.dir)
	if err := e.inst.Auth.RevokeClient(cfg.ClientID); err != nil {
		t.Fatal(err)
	}
	out.b.Reset()
	run(t, a, "status")
	if !strings.Contains(out.String(), "rejects this device") {
		t.Fatalf("revoked device should be called out:\n%s", out.String())
	}

	e.ts.Close()
	out.b.Reset()
	run(t, a, "status")
	if !strings.Contains(out.String(), "offline") {
		t.Fatalf("unreachable server should show offline:\n%s", out.String())
	}
}

func TestStatus_NotConnected(t *testing.T) {
	a, out, _ := newTestEnv(t).newApp("")
	if code := run(t, a, "status"); code != 0 || !strings.Contains(out.String(), "Not connected") {
		t.Fatalf("exit %d, out %q", code, out.String())
	}
}

// ─── data commands ───────────────────────────────────────────────────────────

func TestWriteReadHousesFlow(t *testing.T) {
	e := newTestEnv(t)
	a, out, errb := e.connected("")

	if code := run(t, a, "write", "testhaus/Core.v1/auth", "--text", "# Auth\nUse passkeys.", "--summary", "first"); code != 0 {
		t.Fatalf("write exit %d: %s", code, errb.String())
	}
	if !strings.Contains(out.String(), "Created testhaus/Core.v1/auth") {
		t.Fatalf("write output: %s", out.String())
	}

	out.b.Reset()
	if code := run(t, a, "read", "testhaus/Core.v1/auth"); code != 0 || !strings.Contains(out.String(), "Use passkeys.") {
		t.Fatalf("read exit %d: %q", code, out.String())
	}

	out.b.Reset()
	run(t, a, "write", "testhaus/Core.v1/auth", "--text", "# Auth\nUse passkeys and TOTP.")
	if !strings.Contains(out.String(), "Updated testhaus/Core.v1/auth") {
		t.Fatalf("second write should update: %s", out.String())
	}

	out.b.Reset()
	run(t, a, "houses")
	if !strings.Contains(out.String(), "testhaus") {
		t.Fatalf("houses: %s", out.String())
	}
	out.b.Reset()
	run(t, a, "houses", "testhaus")
	if !strings.Contains(out.String(), "testhaus/Core.v1") {
		t.Fatalf("stacks: %s", out.String())
	}
	out.b.Reset()
	run(t, a, "houses", "testhaus/Core.v1")
	if !strings.Contains(out.String(), "testhaus/Core.v1/auth") {
		t.Fatalf("chips: %s", out.String())
	}
}

func TestWrite_FromFileStdinAndAgentAttribution(t *testing.T) {
	e := newTestEnv(t)
	a, out, errb := e.connected("# piped content\n")

	if code := run(t, a, "write", "testhaus/Core.v1/piped", "--agent", "claude-code", "--model", "opus"); code != 0 {
		t.Fatalf("stdin write exit %d: %s", code, errb.String())
	}
	out.b.Reset()
	run(t, a, "read", "testhaus/Core.v1/piped", "--meta")
	if !strings.Contains(out.String(), "piped content") {
		t.Fatalf("content missing: %s", out.String())
	}
	if !strings.Contains(out.String(), "author:   claude-code") {
		t.Fatalf("write should be attributed to the agent:\n%s", out.String())
	}

	file := filepath.Join(t.TempDir(), "n.md")
	_ = os.WriteFile(file, []byte("from a file"), 0o600)
	b, out2, errb2 := e.connected("")
	if code := run(t, b, "write", "testhaus/Core.v1/filed", "--file", file); code != 0 {
		t.Fatalf("file write exit %d: %s", code, errb2.String())
	}
	run(t, b, "read", "testhaus/Core.v1/filed")
	if !strings.Contains(out2.String(), "from a file") {
		t.Fatalf("file content missing: %s", out2.String())
	}
}

func TestWrite_UsageErrors(t *testing.T) {
	e := newTestEnv(t)
	a, _, errb := e.connected("")
	// Strip the injected reader so "nothing piped" is what the command sees.
	a.io.in = nil
	if code := run(t, a, "write", "testhaus/Core.v1/x"); code != 2 || !strings.Contains(errb.String(), "no content") {
		t.Fatalf("no content: exit %d %q", code, errb.String())
	}
	errb.b.Reset()
	if code := run(t, a, "write", "badaddress", "--text", "x"); code != 2 {
		t.Fatalf("bad address: exit %d", code)
	}
	if code := run(t, a, "write", "a/b/c", "--text", "x", "--file", "f"); code != 2 {
		t.Fatalf("--text with --file: exit %d", code)
	}
}

func TestRead_FallsBackToCacheWhenServerIsDown(t *testing.T) {
	e := newTestEnv(t)
	a, out, errb := e.connected("")
	run(t, a, "write", "testhaus/Core.v1/offline-me", "--text", "cached text")
	out.b.Reset()
	run(t, a, "read", "testhaus/Core.v1/offline-me") // fills the cache

	e.ts.Close()
	out.b.Reset()
	errb.b.Reset()
	if code := run(t, a, "read", "testhaus/Core.v1/offline-me"); code != 0 || !strings.Contains(out.String(), "cached text") {
		t.Fatalf("offline read: exit %d out %q err %q", code, out.String(), errb.String())
	}
	if !strings.Contains(errb.String(), "server unreachable") {
		t.Fatalf("an offline answer must be labelled as such: %q", errb.String())
	}

	errb.b.Reset()
	if code := run(t, a, "read", "testhaus/Core.v1/never-seen"); code == 0 {
		t.Fatal("reading an uncached chip while offline must fail")
	}
}

func TestRead_NotFoundAndNotConnected(t *testing.T) {
	e := newTestEnv(t)
	a, _, errb := e.connected("")
	if code := run(t, a, "read", "testhaus/Core.v1/missing"); code != 1 {
		t.Fatalf("missing chip exit %d", code)
	}
	if !strings.Contains(errb.String(), "404") && !strings.Contains(strings.ToLower(errb.String()), "not found") {
		t.Fatalf("stderr should say not found: %q", errb.String())
	}

	b, _, errb2 := e.newApp("")
	if code := run(t, b, "read", "a/b/c"); code != 1 || !strings.Contains(errb2.String(), "not connected") {
		t.Fatalf("not connected: exit %d %q", code, errb2.String())
	}
}

func TestSearchAndSync(t *testing.T) {
	e := newTestEnv(t)
	a, out, errb := e.connected("")
	run(t, a, "write", "testhaus/Core.v1/passkeys", "--text", "We chose passkeys for login")

	if code := run(t, a, "sync", "testhaus/Core.v1"); code != 0 || !strings.Contains(out.String(), "Synced 1 chips") {
		t.Fatalf("sync exit %d: %q %q", code, out.String(), errb.String())
	}
	out.b.Reset()
	if code := run(t, a, "search", "--offline", "PASSKEYS"); code != 0 || !strings.Contains(out.String(), "testhaus/Core.v1/passkeys") {
		t.Fatalf("offline search exit %d: %q", code, out.String())
	}
	out.b.Reset()
	run(t, a, "sync") // no args: reuse the stacks tracked by the first sync
	if !strings.Contains(out.String(), "Synced 1 chips from 1 stack") {
		t.Fatalf("bare sync should reuse tracked stacks: %q", out.String())
	}

	b, _, errb2 := e.connected("")
	if code := run(t, b, "sync"); code != 2 || !strings.Contains(errb2.String(), "no stack given") {
		t.Fatalf("sync with nothing tracked: exit %d %q", code, errb2.String())
	}
}

// ─── watch / doctor / logs / version ─────────────────────────────────────────

func TestWatch_ShowsLiveChangesAndLogsThem(t *testing.T) {
	e := newTestEnv(t)
	a, out, errb := e.connected("")
	writer, _, _ := e.connected("")

	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan int, 1)
	go func() { done <- a.run(ctx, []string{"watch", "testhaus/Core.v1"}) }()

	waitFor := func(substr string) {
		t.Helper()
		for deadline := time.Now().Add(5 * time.Second); time.Now().Before(deadline); time.Sleep(20 * time.Millisecond) {
			if strings.Contains(out.String(), substr) {
				return
			}
		}
		t.Fatalf("never saw %q.\nout: %s\nerr: %s", substr, out.String(), errb.String())
	}
	waitFor("loaded")
	run(t, writer, "write", "testhaus/Core.v1/live", "--text", "hello watcher")
	waitFor("testhaus/Core.v1/live updated")

	cancel()
	if got := <-done; got != 130 {
		t.Fatalf("Ctrl-C exit = %d, want 130", got)
	}

	logOut := &safeBuffer{}
	a.io.out = logOut
	run(t, a, "logs", "-n", "20")
	if !strings.Contains(logOut.String(), "testhaus/Core.v1/live updated") {
		t.Fatalf("event should be in the log:\n%s", logOut.String())
	}
}

func TestDoctor_HealthyAndBroken(t *testing.T) {
	e := newTestEnv(t)
	a, out, _ := e.connected("")
	if code := run(t, a, "doctor"); code != 0 {
		t.Fatalf("healthy doctor exit %d:\n%s", code, out.String())
	}
	for _, want := range []string{"server reachable", "authentication", "live sync (WebSocket)", "Everything looks good"} {
		if !strings.Contains(out.String(), want) {
			t.Fatalf("doctor missing %q:\n%s", want, out.String())
		}
	}

	cfg, _ := client.LoadConfig(a.dir)
	_ = e.inst.Auth.RevokeClient(cfg.ClientID)
	out.b.Reset()
	if code := run(t, a, "doctor"); code != 1 || !strings.Contains(out.String(), "FAIL") || !strings.Contains(out.String(), "revoked or expired") {
		t.Fatalf("revoked doctor exit %d:\n%s", code, out.String())
	}

	notConnected, out2, _ := e.newApp("")
	if code := run(t, notConnected, "doctor"); code != 1 || !strings.Contains(out2.String(), "not connected") {
		t.Fatalf("unconnected doctor exit %d:\n%s", code, out2.String())
	}
}

func TestVersionHelpAndUnknownCommand(t *testing.T) {
	e := newTestEnv(t)
	a, out, errb := e.newApp("")
	if code := run(t, a, "version"); code != 0 || !strings.HasPrefix(out.String(), "hsc ") {
		t.Fatalf("version: %d %q", code, out.String())
	}
	if code := run(t, a, "help"); code != 0 || !strings.Contains(errb.String(), "connect") {
		t.Fatalf("help: %d %q", code, errb.String())
	}
	errb.b.Reset()
	if code := run(t, a, "frobnicate"); code != 2 || !strings.Contains(errb.String(), "unknown command") {
		t.Fatalf("unknown: %d %q", code, errb.String())
	}
	if code := run(t, a); code != 2 {
		t.Fatalf("no args should be a usage error, got %d", code)
	}
	if code := run(t, a, "read", "-h"); code != 0 {
		t.Fatalf("command -h should exit 0, got %d", code)
	}
}

// ─── agents / mcp ────────────────────────────────────────────────────────────

func TestAgentsConnect_PrintsSetupForEachTool(t *testing.T) {
	e := newTestEnv(t)
	a, out, errb := e.connected("")

	run(t, a, "agents", "connect", "claude-code")
	if !strings.Contains(out.String(), "claude mcp add hsc --") || !strings.Contains(out.String(), "mcp serve") {
		t.Fatalf("claude-code: %q", out.String())
	}
	out.b.Reset()
	run(t, a, "agents", "connect", "opencode")
	var parsed struct {
		MCP map[string]struct {
			Type    string   `json:"type"`
			Command []string `json:"command"`
		} `json:"mcp"`
	}
	start, end := strings.Index(out.String(), "{"), strings.LastIndex(out.String(), "}")
	if start < 0 || end < start || json.Unmarshal([]byte(out.String()[start:end+1]), &parsed) != nil {
		t.Fatalf("opencode snippet must be valid JSON: %q", out.String())
	}
	if h := parsed.MCP["hsc"]; h.Type != "local" || len(h.Command) != 3 || h.Command[1] != "mcp" || h.Command[2] != "serve" {
		t.Fatalf("opencode config = %+v", h)
	}

	if code := run(t, a, "agents", "connect", "emacs"); code != 2 {
		t.Fatalf("unknown tool: exit %d (%s)", code, errb.String())
	}
	if code := run(t, a, "agents"); code != 2 {
		t.Fatalf("no subcommand: exit %d", code)
	}
	// Not connected still prints the snippet, but warns on stderr.
	b, _, errb2 := e.newApp("")
	if code := run(t, b, "agents", "connect", "generic"); code != 0 || !strings.Contains(errb2.String(), "not connected") {
		t.Fatalf("unconnected: exit %d %q", code, errb2.String())
	}
}

func TestAgentsList_Empty(t *testing.T) {
	e := newTestEnv(t)
	a, out, _ := e.connected("")
	if code := run(t, a, "agents", "list"); code != 0 || !strings.Contains(out.String(), "No agent sessions") {
		t.Fatalf("exit %d: %q", code, out.String())
	}
}

func TestMCPServe_SpeaksOnlyProtocolOnStdout(t *testing.T) {
	e := newTestEnv(t)
	req := func(id int, method, params string) string {
		return fmt.Sprintf(`{"jsonrpc":"2.0","id":%d,"method":%q,"params":%s}`, id, method, params) + "\n"
	}
	stdin := req(1, "initialize", `{"protocolVersion":"2025-06-18","clientInfo":{"name":"claude-code","version":"1"}}`) +
		`{"jsonrpc":"2.0","method":"notifications/initialized"}` + "\n" +
		req(2, "tools/call", `{"name":"hsc_write","arguments":{"address":"testhaus/Core.v1/via-mcp","content":"hello from an agent"}}`) +
		req(3, "tools/call", `{"name":"hsc_read","arguments":{"address":"testhaus/Core.v1/via-mcp"}}`)

	a, out, errb := e.connected(stdin)
	if code := run(t, a, "mcp", "serve"); code != 0 {
		t.Fatalf("mcp serve exit %d: %s", code, errb.String())
	}

	// Every line on stdout must be a JSON-RPC message; a stray log line would break the host.
	lines := strings.Split(strings.TrimSpace(out.String()), "\n")
	if len(lines) != 3 {
		t.Fatalf("want 3 responses (initialize + 2 calls), got %d:\n%s", len(lines), out.String())
	}
	for _, l := range lines {
		var m map[string]any
		if err := json.Unmarshal([]byte(l), &m); err != nil || m["jsonrpc"] != "2.0" {
			t.Fatalf("non-protocol output on stdout: %q", l)
		}
	}
	if !strings.Contains(lines[2], "hello from an agent") {
		t.Fatalf("read-back missing: %s", lines[2])
	}
	// The agent's name from the handshake reaches the server as the author.
	run(t, a, "read", "testhaus/Core.v1/via-mcp", "--meta")
	if !strings.Contains(out.String(), "author:   claude-code") {
		t.Fatalf("write should be attributed to the MCP host:\n%s", out.String())
	}
}

func TestMCPServe_RequiresConnectionAndSubcommand(t *testing.T) {
	e := newTestEnv(t)
	a, _, errb := e.newApp("")
	if code := run(t, a, "mcp", "serve"); code != 1 || !strings.Contains(errb.String(), "not connected") {
		t.Fatalf("unconnected: exit %d %q", code, errb.String())
	}
	if code := run(t, a, "mcp"); code != 2 {
		t.Fatalf("no subcommand: exit %d", code)
	}
}

func TestHistoryAndConflictsCommands(t *testing.T) {
	e := newTestEnv(t)
	a, out, errb := e.connected("")

	if code := run(t, a, "conflicts"); code != 0 || !strings.Contains(out.String(), "No open conflicts.") {
		t.Fatalf("empty conflicts: exit %d out=%q err=%q", code, out.String(), errb.String())
	}

	if code := run(t, a, "write", "testhaus/Core.v1/LogChip", "--text", "v1", "--summary", "first rev"); code != 0 {
		t.Fatalf("write v1: exit %d err=%q", code, errb.String())
	}
	if code := run(t, a, "write", "testhaus/Core.v1/LogChip", "--text", "v2", "--summary", "second rev"); code != 0 {
		t.Fatalf("write v2: exit %d err=%q", code, errb.String())
	}

	if code := run(t, a, "history", "testhaus/Core.v1/LogChip"); code != 0 {
		t.Fatalf("history: exit %d err=%q", code, errb.String())
	}
	if !strings.Contains(out.String(), "first rev") || !strings.Contains(out.String(), "second rev") {
		t.Fatalf("history output missing summaries:\n%s", out.String())
	}
}

func TestJSONOutputFlag(t *testing.T) {
	e := newTestEnv(t)
	a, out, errb := e.connected("")
	if code := run(t, a, "houses", "--json"); code != 0 {
		t.Fatalf("houses --json: exit %d err=%q", code, errb.String())
	}
	var houses []client.House
	if err := json.Unmarshal([]byte(out.String()), &houses); err != nil || len(houses) == 0 {
		t.Fatalf("invalid houses JSON (%v): %s", err, out.String())
	}

	a2, out2, errb2 := e.connected("")
	if code := run(t, a2, "conflicts", "--json"); code != 0 {
		t.Fatalf("conflicts --json: exit %d err=%q", code, errb2.String())
	}
	var conflicts []client.Chip
	if err := json.Unmarshal([]byte(out2.String()), &conflicts); err != nil {
		t.Fatalf("invalid conflicts JSON (%v): %s", err, out2.String())
	}
}

func TestRmCommand(t *testing.T) {
	e := newTestEnv(t)
	a, out, errb := e.connected("")

	if code := run(t, a, "write", "testhaus/Core.v1/Disposable", "--text", "temp"); code != 0 {
		t.Fatalf("write: exit %d err=%q", code, errb.String())
	}
	if code := run(t, a, "rm", "testhaus/Core.v1/Disposable", "--summary", "obsolete"); code != 0 {
		t.Fatalf("rm: exit %d err=%q", code, errb.String())
	}
	if !strings.Contains(out.String(), "Deleted testhaus/Core.v1/Disposable.") {
		t.Fatalf("unexpected rm output: %s", out.String())
	}
	if code := run(t, a, "read", "testhaus/Core.v1/Disposable"); code == 0 {
		t.Fatal("expected read of deleted chip to fail")
	}
}

func TestAgentsConnect_CursorAndAntigravity(t *testing.T) {
	e := newTestEnv(t)
	for _, tool := range []string{"cursor", "antigravity", "windsurf"} {
		a, out, errb := e.connected("")
		if code := run(t, a, "agents", "connect", tool); code != 0 {
			t.Fatalf("agents connect %s: exit %d err=%q", tool, code, errb.String())
		}
		if !strings.Contains(out.String(), `"mcpServers"`) || !strings.Contains(out.String(), "hsc_history") {
			t.Fatalf("agents connect %s output unexpected:\n%s", tool, out.String())
		}
	}
	a, out, errb := e.connected("")
	if code := run(t, a, "agents", "connect", "codex"); code != 0 {
		t.Fatalf("agents connect codex: exit %d err=%q", code, errb.String())
	}
	if !strings.Contains(out.String(), "[mcp_servers.hsc]") {
		t.Fatalf("agents connect codex output unexpected:\n%s", out.String())
	}
}
