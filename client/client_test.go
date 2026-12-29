package client_test

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"log/slog"
	"net"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/l3nnardwlg/hsc/client"
	"github.com/l3nnardwlg/hsc/internal/config"
	"github.com/l3nnardwlg/hsc/internal/server"
)

const (
	testHouse = "testhaus"
	testStack = "Core.v1"
)

// env is a live in-process HSC server with one admin and one house.
type env struct {
	t       *testing.T
	inst    *server.Instance
	ts      *httptest.Server
	session string // admin console session token
}

func newEnv(t *testing.T) *env {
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
		t.Fatalf("server.New: %v", err)
	}
	inst.Auth.DeviceCodeInterval = 0
	ts := httptest.NewServer(inst.Handler)
	t.Cleanup(func() {
		ts.Close()
		ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		_ = inst.Shutdown(ctx)
	})

	e := &env{t: t, inst: inst, ts: ts}
	var out struct {
		SessionToken string `json:"sessionToken"`
	}
	e.postJSON("/api/v1/onboarding/complete", "", map[string]any{
		"instanceName": "test", "adminHandle": "admin", "adminEmail": "admin@test.local",
		"adminPassword": "P@ssword123!", "firstHouseAlias": testHouse, "firstStackAlias": testStack,
	}, &out)
	e.session = out.SessionToken
	return e
}

func (e *env) postJSON(path, bearer string, body, out any) int {
	e.t.Helper()
	raw, _ := json.Marshal(body)
	req, _ := http.NewRequest(http.MethodPost, e.ts.URL+path, bytes.NewReader(raw))
	req.Header.Set("Content-Type", "application/json")
	if bearer != "" {
		req.Header.Set("Authorization", "Bearer "+bearer)
	}
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		e.t.Fatalf("POST %s: %v", path, err)
	}
	defer resp.Body.Close()
	if out != nil {
		_ = json.NewDecoder(resp.Body).Decode(out)
	}
	return resp.StatusCode
}

// newClient registers a fresh client through a registration key and returns it with its
// credentials, like a headless `hsc connect --auth-key`.
func (e *env) newClient(name string) (*client.Client, client.Credentials) {
	e.t.Helper()
	_, key, err := e.inst.Auth.CreateRegistrationKey("test", true, false, 1, []string{"/H{*}/*:read-write"})
	if err != nil {
		e.t.Fatalf("CreateRegistrationKey: %v", err)
	}
	c := client.New(e.ts.URL, "")
	creds, err := c.RegisterWithKey(context.Background(), key, client.DeviceInfo{Name: name, OS: "Linux", Arch: "amd64", Version: "test"})
	if err != nil {
		e.t.Fatalf("RegisterWithKey: %v", err)
	}
	return client.New(e.ts.URL, creds.Token), creds
}

func openCache(t *testing.T) *client.Cache {
	t.Helper()
	c, err := client.OpenCache(filepath.Join(t.TempDir(), "cache.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = c.Close() })
	return c
}

var stackRef = client.StackRef{House: testHouse, Stack: testStack}

func chipRef(alias string) client.ChipRef {
	return client.ChipRef{House: testHouse, Stack: testStack, Chip: alias}
}

// ─── Device login ────────────────────────────────────────────────────────────

func TestDeviceLogin_EndToEnd(t *testing.T) {
	e := newEnv(t)
	c := client.New(e.ts.URL, "")
	c.PollInterval = 20 * time.Millisecond

	flow, err := c.StartDeviceFlow(context.Background(), client.DeviceInfo{Name: "dev-laptop", OS: "Windows", Arch: "amd64", Version: "0.1.0"})
	if err != nil {
		t.Fatal(err)
	}
	if flow.UserCode == "" || flow.DeviceCode == "" || !strings.Contains(flow.VerificationURIComplete, "/device?code=") {
		t.Fatalf("incomplete flow: %+v", flow)
	}

	// The user approves in the console while the client is waiting.
	go func() {
		time.Sleep(100 * time.Millisecond)
		e.postJSON("/api/v1/auth/device/decision", e.session, map[string]any{"userCode": flow.UserCode, "approve": true}, nil)
	}()

	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	creds, err := c.Wait(ctx, flow)
	if err != nil {
		t.Fatalf("Wait: %v", err)
	}
	if !strings.HasPrefix(creds.Token, "hsc_cli_") || creds.Name != "dev-laptop" || creds.Identity != "admin" {
		t.Fatalf("credentials = %+v", creds)
	}

	// The token works for real API calls.
	authed := client.New(e.ts.URL, creds.Token)
	houses, err := authed.Houses(ctx)
	if err != nil || len(houses) != 1 || houses[0].Alias != testHouse {
		t.Fatalf("Houses() = %v, %v", houses, err)
	}
}

func TestDeviceLogin_Denied(t *testing.T) {
	e := newEnv(t)
	c := client.New(e.ts.URL, "")
	c.PollInterval = 20 * time.Millisecond
	flow, err := c.StartDeviceFlow(context.Background(), client.LocalDeviceInfo("x"))
	if err != nil {
		t.Fatal(err)
	}
	e.postJSON("/api/v1/auth/device/decision", e.session, map[string]any{"userCode": flow.UserCode, "approve": false}, nil)

	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	if _, err := c.Wait(ctx, flow); !errors.Is(err, client.ErrDeviceDenied) {
		t.Fatalf("Wait = %v, want ErrDeviceDenied", err)
	}
}

func TestDeviceLogin_StopsWhenContextEnds(t *testing.T) {
	e := newEnv(t)
	c := client.New(e.ts.URL, "")
	c.PollInterval = 20 * time.Millisecond
	flow, _ := c.StartDeviceFlow(context.Background(), client.LocalDeviceInfo("x"))

	ctx, cancel := context.WithTimeout(context.Background(), 150*time.Millisecond)
	defer cancel()
	if _, err := c.Wait(ctx, flow); !errors.Is(err, context.DeadlineExceeded) {
		t.Fatalf("Wait = %v, want DeadlineExceeded", err)
	}
}

func TestLoginWithPassword_RegistersAndEndsSession(t *testing.T) {
	e := newEnv(t)
	c := client.New(e.ts.URL, "")
	creds, err := c.LoginWithPassword(context.Background(), "admin", "P@ssword123!", client.LocalDeviceInfo("headless"))
	if err != nil {
		t.Fatal(err)
	}
	if !strings.HasPrefix(creds.Token, "hsc_cli_") {
		t.Fatalf("token = %q", creds.Token)
	}
	if _, err := client.New(e.ts.URL, creds.Token).Houses(context.Background()); err != nil {
		t.Fatalf("client token should work: %v", err)
	}
	if _, err := c.LoginWithPassword(context.Background(), "admin", "wrong-password", client.LocalDeviceInfo("x")); !client.IsUnauthorized(err) {
		t.Fatalf("wrong password = %v, want 401", err)
	}
}

// ─── API ─────────────────────────────────────────────────────────────────────

func TestAPI_WriteReadAndConflict(t *testing.T) {
	e := newEnv(t)
	ctx := context.Background()
	a, _ := e.newClient("alice")
	b, _ := e.newClient("bob")

	created, err := a.CreateChip(ctx, chipRef("decision"), "# Decision\nuse Postgres", client.WriteOptions{Summary: "initial"})
	if err != nil {
		t.Fatal(err)
	}
	got, err := b.Chip(ctx, chipRef("decision"))
	if err != nil || got.IndexContent != "# Decision\nuse Postgres" {
		t.Fatalf("Chip() = %+v, %v", got, err)
	}

	// Bob updates; Alice then writes on top of the revision she read earlier.
	if _, err := b.UpdateChip(ctx, chipRef("decision"), created.CurrentRevisionID, "bob's version", client.WriteOptions{Summary: "bob"}); err != nil {
		t.Fatal(err)
	}
	_, err = a.UpdateChip(ctx, chipRef("decision"), created.CurrentRevisionID, "alice's version", client.WriteOptions{Summary: "alice"})
	var ce *client.ConflictError
	if !errors.As(err, &ce) {
		t.Fatalf("stale write = %v, want *ConflictError", err)
	}
	if ce.Variant.VariantAddress == "" {
		t.Fatalf("conflict should name the preserved variant: %+v", ce)
	}

	// Nothing is lost: the canonical chip is still Bob's, the chip is flagged conflicted.
	cur, _ := b.Chip(ctx, chipRef("decision"))
	if cur.IndexContent != "bob's version" || cur.ConflictStatus != "conflicted" {
		t.Fatalf("after conflict: %+v", cur)
	}
}

func TestAPI_UpdateRequiresExpectedRevision(t *testing.T) {
	e := newEnv(t)
	a, _ := e.newClient("alice")
	if _, err := a.UpdateChip(context.Background(), chipRef("x"), " ", "c", client.WriteOptions{}); err == nil {
		t.Fatal("update without expected revision must fail locally")
	}
}

func TestAPI_ErrorsAreTyped(t *testing.T) {
	e := newEnv(t)
	bad := client.New(e.ts.URL, "hsc_cli_deadbeef")
	if _, err := bad.Houses(context.Background()); !client.IsUnauthorized(err) {
		t.Fatalf("bad token = %v, want 401", err)
	}
	a, _ := e.newClient("alice")
	if _, err := a.Chip(context.Background(), chipRef("missing")); !client.IsStatus(err, http.StatusNotFound) {
		t.Fatalf("missing chip = %v, want 404", err)
	}
}

func TestAPI_AgentAttribution(t *testing.T) {
	e := newEnv(t)
	ctx := context.Background()
	a, _ := e.newClient("alice")
	agent := a.WithAgent(client.AgentIdentity{Name: "claude-code", Model: "claude-opus"})
	ch, err := agent.CreateChip(ctx, chipRef("note"), "hello", client.WriteOptions{})
	if err != nil {
		t.Fatal(err)
	}
	if ch.Author.Kind != "agent" || ch.Author.DisplayName != "claude-code" {
		t.Fatalf("author = %+v, want agent claude-code", ch.Author)
	}
}

// ─── Cache ───────────────────────────────────────────────────────────────────

func TestCache_RoundTripSearchAndSeqNeverGoesBackwards(t *testing.T) {
	ctx := context.Background()
	cache := openCache(t)

	chip := client.Chip{HouseAlias: testHouse, StackAlias: testStack, Alias: "auth", IndexContent: "Use OIDC_with_100%", CurrentRevisionID: "r1"}
	if err := cache.PutChip(ctx, chip); err != nil {
		t.Fatal(err)
	}
	got, err := cache.Chip(ctx, chipRef("auth"))
	if err != nil || got.Content != chip.IndexContent || got.RevisionID != "r1" {
		t.Fatalf("Chip() = %+v, %v", got, err)
	}
	if _, err := cache.Chip(ctx, chipRef("nope")); !errors.Is(err, client.ErrNotCached) {
		t.Fatalf("missing = %v, want ErrNotCached", err)
	}

	// LIKE wildcards in the query are matched literally.
	if hits, _ := cache.Search(ctx, "100%", 10); len(hits) != 1 {
		t.Fatalf("literal %% search = %d hits, want 1", len(hits))
	}
	if hits, _ := cache.Search(ctx, "%", 10); len(hits) != 1 {
		t.Fatalf("bare %% should match only content containing it, got %d", len(hits))
	}
	if hits, _ := cache.Search(ctx, "zzz", 10); len(hits) != 0 {
		t.Fatalf("no-match search = %d hits", len(hits))
	}

	_ = cache.SetLastSeq(ctx, stackRef, 10)
	_ = cache.SetLastSeq(ctx, stackRef, 4)
	if seq, _ := cache.LastSeq(ctx, stackRef); seq != 10 {
		t.Fatalf("LastSeq = %d, want 10 (must not move backwards)", seq)
	}

	// A fresh snapshot drops chips that were deleted on the server.
	if err := cache.ReplaceStack(ctx, stackRef, nil); err != nil {
		t.Fatal(err)
	}
	if _, err := cache.Chip(ctx, chipRef("auth")); !errors.Is(err, client.ErrNotCached) {
		t.Fatalf("after empty snapshot = %v, want ErrNotCached", err)
	}
}

// ─── Live sync: the milestone ────────────────────────────────────────────────

// eventLog collects sync events and lets a test wait for one.
type eventLog struct{ ch chan client.Event }

func newEventLog() *eventLog { return &eventLog{ch: make(chan client.Event, 256)} }

func (l *eventLog) record(e client.Event) {
	select {
	case l.ch <- e:
	default:
	}
}

func (l *eventLog) waitFor(t *testing.T, timeout time.Duration, match func(client.Event) bool) client.Event {
	t.Helper()
	deadline := time.After(timeout)
	for {
		select {
		case e := <-l.ch:
			if match(e) {
				return e
			}
		case <-deadline:
			t.Fatal("timed out waiting for sync event")
		}
	}
}

func kind(k client.EventKind) func(client.Event) bool {
	return func(e client.Event) bool { return e.Kind == k }
}

func startSyncer(t *testing.T, c *client.Client, cache *client.Cache, log *eventLog) context.CancelFunc {
	t.Helper()
	s := &client.Syncer{
		Client: c, Cache: cache, Stacks: []client.StackRef{stackRef}, OnEvent: log.record,
		MinBackoff: 20 * time.Millisecond, MaxBackoff: 100 * time.Millisecond,
		HeartbeatEvery: 100 * time.Millisecond, ReadTimeout: 5 * time.Second,
	}
	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan struct{})
	go func() { _ = s.Run(ctx); close(done) }()
	t.Cleanup(func() { cancel(); <-done })
	return cancel
}

func waitForContent(t *testing.T, cache *client.Cache, ref client.ChipRef, want string) {
	t.Helper()
	deadline := time.Now().Add(5 * time.Second)
	for time.Now().Before(deadline) {
		if got, err := cache.Chip(context.Background(), ref); err == nil && got.Content == want {
			return
		}
		time.Sleep(20 * time.Millisecond)
	}
	got, err := cache.Chip(context.Background(), ref)
	t.Fatalf("cache never saw %q for %s (have %q, err %v)", want, ref, got.Content, err)
}

// TestSync_AgentWritesOtherAgentReads is the milestone from the client design: one agent
// (think Claude Code on Windows) writes into HSC and another (OpenCode in WSL) has it
// immediately, with nothing transferred by hand.
func TestSync_AgentWritesOtherAgentReads(t *testing.T) {
	e := newEnv(t)
	ctx := context.Background()
	writer, _ := e.newClient("windows-claude")
	reader, _ := e.newClient("wsl-opencode")
	readerCache := openCache(t)

	log := newEventLog()
	startSyncer(t, reader, readerCache, log)
	log.waitFor(t, 5*time.Second, kind(client.EventSnapshot))

	agent := writer.WithAgent(client.AgentIdentity{Name: "claude-code", Model: "claude-opus"})
	created, err := agent.CreateChip(ctx, chipRef("auth-decision"), "We use passkeys.", client.WriteOptions{Summary: "decision"})
	if err != nil {
		t.Fatal(err)
	}
	waitForContent(t, readerCache, chipRef("auth-decision"), "We use passkeys.")

	// A later edit propagates too.
	if _, err := agent.UpdateChip(ctx, chipRef("auth-decision"), created.CurrentRevisionID, "We use passkeys and TOTP.", client.WriteOptions{}); err != nil {
		t.Fatal(err)
	}
	waitForContent(t, readerCache, chipRef("auth-decision"), "We use passkeys and TOTP.")

	got, _ := readerCache.Chip(ctx, chipRef("auth-decision"))
	if got.Author != "claude-code" {
		t.Fatalf("cached author = %q, want claude-code", got.Author)
	}
}

func TestSync_ResumesFromLastSeqAfterBeingOffline(t *testing.T) {
	e := newEnv(t)
	ctx := context.Background()
	writer, _ := e.newClient("writer")
	reader, _ := e.newClient("reader")
	cache := openCache(t)

	// A fresh instance has an empty sync journal, so there is no position to resume from yet
	// (the client then simply takes a full snapshot). Make one change first.
	if _, err := writer.CreateChip(ctx, chipRef("seed"), "seed", client.WriteOptions{}); err != nil {
		t.Fatal(err)
	}

	// First session: take the snapshot, then go offline.
	log := newEventLog()
	stop := startSyncer(t, reader, cache, log)
	log.waitFor(t, 5*time.Second, kind(client.EventSnapshot))
	stop()
	time.Sleep(100 * time.Millisecond)
	before, _ := cache.LastSeq(ctx, stackRef)
	if before == 0 {
		t.Fatal("snapshot should have recorded a sequence position")
	}

	// Changes happen while the reader is away.
	for _, alias := range []string{"one", "two", "three"} {
		if _, err := writer.CreateChip(ctx, chipRef(alias), "content "+alias, client.WriteOptions{}); err != nil {
			t.Fatal(err)
		}
	}

	// Second session resumes by catching up instead of re-downloading everything.
	log2 := newEventLog()
	startSyncer(t, reader, cache, log2)
	ev := log2.waitFor(t, 5*time.Second, kind(client.EventCatchup))
	if ev.Count != 3 {
		t.Fatalf("catch-up replayed %d changes, want 3", ev.Count)
	}
	for _, alias := range []string{"one", "two", "three"} {
		waitForContent(t, cache, chipRef(alias), "content "+alias)
	}
	if after, _ := cache.LastSeq(ctx, stackRef); after <= before {
		t.Fatalf("LastSeq %d did not advance past %d", after, before)
	}
}

// flakyProxy forwards TCP to the test server and can sever every live connection, which is how
// a dropped network looks to the client. (httptest's CloseClientConnections ignores hijacked
// connections, so it cannot cut a WebSocket.)
type flakyProxy struct {
	ln    net.Listener
	mu    sync.Mutex
	conns []net.Conn
}

func newFlakyProxy(t *testing.T, targetURL string) *flakyProxy {
	t.Helper()
	target := strings.TrimPrefix(targetURL, "http://")
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	p := &flakyProxy{ln: ln}
	go func() {
		for {
			down, err := ln.Accept()
			if err != nil {
				return
			}
			up, err := net.Dial("tcp", target)
			if err != nil {
				_ = down.Close()
				continue
			}
			p.mu.Lock()
			p.conns = append(p.conns, down, up)
			p.mu.Unlock()
			go func() { _, _ = io.Copy(up, down); _ = up.Close() }()
			go func() { _, _ = io.Copy(down, up); _ = down.Close() }()
		}
	}()
	t.Cleanup(func() { _ = ln.Close(); p.sever() })
	return p
}

func (p *flakyProxy) URL() string { return "http://" + p.ln.Addr().String() }

func (p *flakyProxy) sever() {
	p.mu.Lock()
	defer p.mu.Unlock()
	for _, c := range p.conns {
		_ = c.Close()
	}
	p.conns = nil
}

func TestSync_ReconnectsAfterConnectionDrops(t *testing.T) {
	e := newEnv(t)
	ctx := context.Background()
	writer, _ := e.newClient("writer")
	readerDirect, creds := e.newClient("reader")
	_ = readerDirect
	proxy := newFlakyProxy(t, e.ts.URL)
	reader := client.New(proxy.URL(), creds.Token)
	cache := openCache(t)

	log := newEventLog()
	startSyncer(t, reader, cache, log)
	log.waitFor(t, 5*time.Second, kind(client.EventSnapshot))

	proxy.sever() // the network drops
	log.waitFor(t, 5*time.Second, kind(client.EventDisconnected))
	log.waitFor(t, 5*time.Second, kind(client.EventConnected)) // and comes back on its own
	// Wait until the reconnected session has re-subscribed to the stack before writing.
	log.waitFor(t, 5*time.Second, func(e client.Event) bool {
		return e.Kind == client.EventSnapshot || e.Kind == client.EventCatchup
	})

	if _, err := writer.CreateChip(ctx, chipRef("after-drop"), "still arrives", client.WriteOptions{}); err != nil {
		t.Fatal(err)
	}
	waitForContent(t, cache, chipRef("after-drop"), "still arrives")
}

func TestSync_StopsWhenCredentialsAreRevoked(t *testing.T) {
	e := newEnv(t)
	reader, creds := e.newClient("reader")
	cache := openCache(t)

	if err := e.inst.Auth.RevokeClient(creds.ClientID); err != nil {
		t.Fatal(err)
	}
	s := &client.Syncer{Client: reader, Cache: cache, Stacks: []client.StackRef{stackRef}}
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	if err := s.Run(ctx); !errors.Is(err, client.ErrAuthRejected) {
		t.Fatalf("Run = %v, want ErrAuthRejected (retrying a revoked token is pointless)", err)
	}
}

func TestSyncOnce_FillsCacheOverREST(t *testing.T) {
	e := newEnv(t)
	ctx := context.Background()
	a, _ := e.newClient("alice")
	if _, err := a.CreateChip(ctx, chipRef("seed"), "seeded", client.WriteOptions{}); err != nil {
		t.Fatal(err)
	}
	cache := openCache(t)
	n, err := client.SyncOnce(ctx, a, cache, []client.StackRef{stackRef})
	if err != nil || n != 1 {
		t.Fatalf("SyncOnce = %d, %v", n, err)
	}
	if got, err := cache.Chip(ctx, chipRef("seed")); err != nil || got.Content != "seeded" {
		t.Fatalf("cached = %+v, %v", got, err)
	}
	if subs, _ := cache.Subscriptions(ctx); len(subs) != 1 || subs[0] != stackRef {
		t.Fatalf("Subscriptions = %v", subs)
	}
}

// ─── Config and addresses ────────────────────────────────────────────────────

func TestConfig_SaveLoadAndPermissions(t *testing.T) {
	dir := filepath.Join(t.TempDir(), "nested", "hsc")
	if cfg, err := client.LoadConfig(dir); err != nil || cfg.Connected() {
		t.Fatalf("missing config should load empty: %+v, %v", cfg, err)
	}
	in := client.Config{Server: "https://hsc.example.com", ClientToken: "hsc_cli_x", ClientID: "cli_1", Name: "box"}
	if err := in.Save(dir); err != nil {
		t.Fatal(err)
	}
	out, err := client.LoadConfig(dir)
	if err != nil || out != in || !out.Connected() {
		t.Fatalf("round trip = %+v, %v", out, err)
	}
	if runtime.GOOS != "windows" {
		fi, _ := os.Stat(filepath.Join(dir, "config.json"))
		if fi.Mode().Perm() != 0o600 {
			t.Fatalf("config.json mode = %v, want 0600 (it holds a credential)", fi.Mode().Perm())
		}
	}
	if err := client.ClearCredentials(dir); err != nil {
		t.Fatal(err)
	}
	if cleared, _ := client.LoadConfig(dir); cleared.Connected() || cleared.Server != in.Server {
		t.Fatalf("after logout: %+v (server must stay, token must go)", cleared)
	}
}

func TestNormalizeServerURL(t *testing.T) {
	ok := map[string]string{
		"hsc.example.com":          "https://hsc.example.com",
		"http://10.0.0.5:8480/":    "http://10.0.0.5:8480",
		"https://h.io/base/?x=1#f": "https://h.io/base",
	}
	for in, want := range ok {
		if got, err := client.NormalizeServerURL(in); err != nil || got != want {
			t.Errorf("NormalizeServerURL(%q) = %q, %v; want %q", in, got, err, want)
		}
	}
	for _, in := range []string{"", "  ", "ftp://x.io", "http://"} {
		if _, err := client.NormalizeServerURL(in); err == nil {
			t.Errorf("NormalizeServerURL(%q) should fail", in)
		}
	}
}

func TestParseRefs(t *testing.T) {
	if r, err := client.ParseStackRef("/zeitgeist/auth.v1/"); err != nil || r != (client.StackRef{House: "zeitgeist", Stack: "auth.v1"}) {
		t.Fatalf("ParseStackRef = %+v, %v", r, err)
	}
	if r, err := client.ParseChipRef("zeitgeist/auth.v1/decision/with/slash"); err != nil || r.Chip != "decision/with/slash" {
		t.Fatalf("ParseChipRef = %+v, %v", r, err)
	}
	for _, bad := range []string{"", "onlyhouse", "a//b"} {
		if _, err := client.ParseStackRef(bad); err == nil {
			t.Errorf("ParseStackRef(%q) should fail", bad)
		}
	}
	if _, err := client.ParseChipRef("a/b"); err == nil {
		t.Error("ParseChipRef(a/b) should fail")
	}
}

func TestRevisionsConflictsAndDeleteChip(t *testing.T) {
	e := newEnv(t)
	c := client.New(e.ts.URL, e.session)
	ctx := context.Background()
	ref := client.ChipRef{House: testHouse, Stack: testStack, Chip: "HistoryTest"}

	ch1, err := c.CreateChip(ctx, ref, "v1 content", client.WriteOptions{Summary: "init"})
	if err != nil {
		t.Fatalf("CreateChip: %v", err)
	}
	ch2, err := c.UpdateChip(ctx, ref, ch1.CurrentRevisionID, "v2 content", client.WriteOptions{Summary: "second"})
	if err != nil {
		t.Fatalf("UpdateChip: %v", err)
	}

	revs, err := c.Revisions(ctx, client.StackRef{House: ref.House, Stack: ref.Stack}, ref.Chip)
	if err != nil {
		t.Fatalf("Revisions: %v", err)
	}
	if len(revs) < 2 {
		t.Fatalf("expected >= 2 revisions, got %d", len(revs))
	}

	// Trigger a conflict using the stale revision ch1.CurrentRevisionID.
	_, err = c.UpdateChip(ctx, ref, ch1.CurrentRevisionID, "stale concurrent write", client.WriteOptions{Summary: "stale"})
	if err == nil {
		t.Fatal("expected ConflictError on stale base revision")
	}
	conflicts, err := c.Conflicts(ctx)
	if err != nil {
		t.Fatalf("Conflicts: %v", err)
	}
	found := false
	for _, cf := range conflicts {
		if cf.Alias == ref.Chip && cf.CurrentRevisionID == ch2.CurrentRevisionID {
			found = true
		}
	}
	if !found {
		t.Fatalf("expected %s in open conflicts, got %+v", ref.Chip, conflicts)
	}

	// Soft-delete the chip.
	if err := c.DeleteChip(ctx, ref, "cleanup"); err != nil {
		t.Fatalf("DeleteChip: %v", err)
	}
	var ae *client.APIError
	if _, err := c.Chip(ctx, ref); !errors.As(err, &ae) || ae.Status != http.StatusNotFound {
		t.Fatalf("expected 404 after DeleteChip, got %v", err)
	}
}
