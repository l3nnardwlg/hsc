package mcp_test

import (
	"bufio"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"log/slog"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/l3nnardwlg/hsc/client"
	"github.com/l3nnardwlg/hsc/client/mcp"
	"github.com/l3nnardwlg/hsc/internal/config"
	"github.com/l3nnardwlg/hsc/internal/server"
)

// ─── A tiny MCP host: speaks to the bridge over in-memory pipes ──────────────

type host struct {
	t    *testing.T
	in   io.WriteCloser
	out  *bufio.Reader
	done chan error
	id   int
	mu   sync.Mutex
}

func startHost(t *testing.T, srv *mcp.Server) *host {
	t.Helper()
	inR, inW := io.Pipe()
	outR, outW := io.Pipe()
	ctx, cancel := context.WithCancel(context.Background())
	h := &host{t: t, in: inW, out: bufio.NewReader(outR), done: make(chan error, 1)}
	go func() {
		err := srv.Serve(ctx, inR, outW)
		_ = outW.Close()
		h.done <- err
	}()
	t.Cleanup(func() { cancel(); _ = inW.Close(); _ = outR.Close() })
	return h
}

func (h *host) sendRaw(line string) {
	h.t.Helper()
	if _, err := io.WriteString(h.in, line+"\n"); err != nil {
		h.t.Fatalf("write to bridge: %v", err)
	}
}

// read returns the next message from the bridge and fails if it is not a single JSON object,
// which is what a real host would choke on.
func (h *host) read() map[string]any {
	h.t.Helper()
	type res struct {
		line string
		err  error
	}
	ch := make(chan res, 1)
	go func() { l, err := h.out.ReadString('\n'); ch <- res{l, err} }()
	select {
	case r := <-ch:
		if r.err != nil {
			h.t.Fatalf("read from bridge: %v", r.err)
		}
		var m map[string]any
		if err := json.Unmarshal([]byte(r.line), &m); err != nil {
			h.t.Fatalf("bridge wrote something that is not a JSON message: %q", r.line)
		}
		if m["jsonrpc"] != "2.0" {
			h.t.Fatalf("not a JSON-RPC 2.0 message: %v", m)
		}
		return m
	case <-time.After(5 * time.Second):
		h.t.Fatal("timed out waiting for the bridge")
		return nil
	}
}

func (h *host) call(method string, params any) map[string]any {
	h.t.Helper()
	h.mu.Lock()
	h.id++
	id := h.id
	h.mu.Unlock()
	raw, _ := json.Marshal(map[string]any{"jsonrpc": "2.0", "id": id, "method": method, "params": params})
	h.sendRaw(string(raw))
	m := h.read()
	if got, _ := m["id"].(float64); int(got) != id {
		h.t.Fatalf("response id %v does not match request id %d: %v", m["id"], id, m)
	}
	return m
}

func (h *host) notify(method string) {
	raw, _ := json.Marshal(map[string]any{"jsonrpc": "2.0", "method": method})
	h.sendRaw(string(raw))
}

func (h *host) initialize(name string) map[string]any {
	h.t.Helper()
	m := h.call("initialize", map[string]any{
		"protocolVersion": "2025-06-18", "capabilities": map[string]any{},
		"clientInfo": map[string]any{"name": name, "version": "1.0"},
	})
	h.notify("notifications/initialized")
	return m
}

// tool calls a tool and returns its text and isError flag.
func (h *host) tool(name string, args map[string]any) (string, bool) {
	h.t.Helper()
	m := h.call("tools/call", map[string]any{"name": name, "arguments": args})
	if m["error"] != nil {
		h.t.Fatalf("protocol error from tools/call %s: %v", name, m["error"])
	}
	res := m["result"].(map[string]any)
	content := res["content"].([]any)
	text := content[0].(map[string]any)["text"].(string)
	isErr, _ := res["isError"].(bool)
	return text, isErr
}

// ─── A real server behind the bridge ─────────────────────────────────────────

type env struct {
	inst *server.Instance
	ts   *httptest.Server
}

func newEnv(t *testing.T) *env {
	t.Helper()
	cfg := config.Default()
	cfg.Storage.DatabasePath = ":memory:"
	cfg.Storage.BackupDir = t.TempDir()
	cfg.Storage.StrictHouseAliases = false
	cfg.Security.RateLimitRPS = 10000
	cfg.Security.RateLimitBurst = 10000
	cfg.Security.BootstrapAdminHandle = "admin"
	cfg.Security.BootstrapAdminPass = "P@ssword123!"
	cfg.Security.BootstrapHouse = "testhaus"
	inst, err := server.New(cfg, slog.New(slog.NewTextHandler(io.Discard, nil)))
	if err != nil {
		t.Fatal(err)
	}
	ts := httptest.NewServer(inst.Handler)
	t.Cleanup(func() {
		ts.Close()
		ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		_ = inst.Shutdown(ctx)
	})
	return &env{inst: inst, ts: ts}
}

func (e *env) client(t *testing.T, name string) *client.Client {
	t.Helper()
	_, key, err := e.inst.Auth.CreateRegistrationKey("t", true, false, 1, []string{"/H{*}/*:read-write"})
	if err != nil {
		t.Fatal(err)
	}
	creds, err := client.New(e.ts.URL, "").RegisterWithKey(context.Background(), key, client.DeviceInfo{Name: name, OS: "Linux", Arch: "amd64", Version: "t"})
	if err != nil {
		t.Fatal(err)
	}
	return client.New(e.ts.URL, creds.Token)
}

func bridgeFor(t *testing.T, c *client.Client, withCache bool) *host {
	t.Helper()
	b := &mcp.Bridge{Client: c, Name: "test"}
	if withCache {
		cache, err := client.OpenCache(":memory:")
		if err != nil {
			t.Fatal(err)
		}
		t.Cleanup(func() { _ = cache.Close() })
		b.Cache = cache
	}
	return startHost(t, b.NewServer("test"))
}

func revisionOf(t *testing.T, readOutput string) string {
	t.Helper()
	for _, l := range strings.Split(readOutput, "\n") {
		if strings.HasPrefix(l, "revision: ") {
			return strings.TrimPrefix(l, "revision: ")
		}
	}
	t.Fatalf("no revision in read output: %q", readOutput)
	return ""
}

// ─── Protocol ────────────────────────────────────────────────────────────────

func TestProtocol_InitializeNegotiatesVersionAndListsTools(t *testing.T) {
	h := bridgeFor(t, newEnv(t).client(t, "a"), false)

	m := h.initialize("claude-code")
	res := m["result"].(map[string]any)
	if res["protocolVersion"] != "2025-06-18" {
		t.Fatalf("protocolVersion = %v", res["protocolVersion"])
	}
	if res["serverInfo"].(map[string]any)["name"] != "hsc" {
		t.Fatalf("serverInfo = %v", res["serverInfo"])
	}
	if _, ok := res["capabilities"].(map[string]any)["tools"]; !ok {
		t.Fatal("must advertise the tools capability")
	}
	if !strings.Contains(res["instructions"].(string), "hsc_search") {
		t.Fatal("instructions should tell the model how to use HSC")
	}

	tools := h.call("tools/list", nil)["result"].(map[string]any)["tools"].([]any)
	got := map[string]bool{}
	for _, raw := range tools {
		tool := raw.(map[string]any)
		got[tool["name"].(string)] = tool["annotations"].(map[string]any)["readOnlyHint"].(bool)
		if tool["inputSchema"].(map[string]any)["type"] != "object" {
			t.Fatalf("%v needs an object input schema", tool["name"])
		}
	}
	want := map[string]bool{"hsc_search": true, "hsc_browse": true, "hsc_read": true, "hsc_write": false}
	for name, ro := range want {
		if v, ok := got[name]; !ok || v != ro {
			t.Fatalf("tool %s: present=%v readOnly=%v, want readOnly=%v", name, ok, v, ro)
		}
	}
}

func TestProtocol_OldClientVersionIsAnsweredWithItsOwn(t *testing.T) {
	h := bridgeFor(t, newEnv(t).client(t, "a"), false)
	m := h.call("initialize", map[string]any{"protocolVersion": "2024-11-05", "clientInfo": map[string]any{"name": "old"}})
	if v := m["result"].(map[string]any)["protocolVersion"]; v != "2024-11-05" {
		t.Fatalf("should echo a version it supports, got %v", v)
	}
	m = h.call("initialize", map[string]any{"protocolVersion": "1999-01-01", "clientInfo": map[string]any{"name": "future"}})
	if v := m["result"].(map[string]any)["protocolVersion"]; v != "2025-06-18" {
		t.Fatalf("unknown version should get the newest supported, got %v", v)
	}
}

func TestProtocol_ErrorsAreWellFormed(t *testing.T) {
	h := bridgeFor(t, newEnv(t).client(t, "a"), false)
	h.initialize("x")

	// Not JSON at all: -32700 with a null id, and the bridge keeps going.
	h.sendRaw("this is not json")
	if m := h.read(); m["error"].(map[string]any)["code"].(float64) != -32700 || m["id"] != nil {
		t.Fatalf("parse error = %v", m)
	}
	// Unknown method.
	if m := h.call("resources/list", nil); m["error"].(map[string]any)["code"].(float64) != -32601 {
		t.Fatalf("unknown method = %v", m)
	}
	// Unknown tool and missing name are invalid params, not crashes.
	if m := h.call("tools/call", map[string]any{"name": "nope"}); m["error"].(map[string]any)["code"].(float64) != -32602 {
		t.Fatalf("unknown tool = %v", m)
	}
	if m := h.call("tools/call", map[string]any{}); m["error"].(map[string]any)["code"].(float64) != -32602 {
		t.Fatalf("missing name = %v", m)
	}
	// A misspelled argument is rejected instead of silently ignored.
	m := h.call("tools/call", map[string]any{"name": "hsc_read", "arguments": map[string]any{"adress": "a/b/c"}})
	if e, _ := m["error"].(map[string]any); e == nil || e["code"].(float64) != -32602 || !strings.Contains(e["message"].(string), "adress") {
		t.Fatalf("typo'd argument = %v", m)
	}
	// Still alive afterwards.
	if m := h.call("ping", nil); m["error"] != nil {
		t.Fatalf("ping after errors = %v", m)
	}
}

func TestProtocol_NotificationsGetNoReply(t *testing.T) {
	h := bridgeFor(t, newEnv(t).client(t, "a"), false)
	h.notify("notifications/initialized")
	h.notify("notifications/cancelled")
	h.notify("some/unknown/notification")
	// If any of those had been answered, this ping's reply would be preceded by a stray message
	// and the id check in call() would fail.
	if m := h.call("ping", nil); m["error"] != nil {
		t.Fatalf("ping = %v", m)
	}
}

func TestProtocol_StdoutCarriesOnlyProtocolEvenForHugeMessages(t *testing.T) {
	e := newEnv(t)
	h := bridgeFor(t, e.client(t, "a"), false)
	h.initialize("x")
	big := strings.Repeat("x", 300_000) // far beyond bufio.Scanner's 64 KiB default
	text, isErr := h.tool("hsc_write", map[string]any{"address": "testhaus/Core.v1/big", "content": big})
	if isErr {
		t.Fatalf("large write failed: %s", text)
	}
}

func TestProtocol_ServeEndsCleanlyWhenHostCloses(t *testing.T) {
	srv := (&mcp.Bridge{Client: client.New("http://127.0.0.1:1", "")}).NewServer("t")
	h := startHost(t, srv)
	_ = h.in.Close()
	select {
	case err := <-h.done:
		if err != nil {
			t.Fatalf("EOF should end Serve cleanly, got %v", err)
		}
	case <-time.After(3 * time.Second):
		t.Fatal("Serve did not return after the host closed stdin")
	}
}

// ─── Tools against a real server ─────────────────────────────────────────────

func TestTools_WriteBrowseReadSearch(t *testing.T) {
	e := newEnv(t)
	h := bridgeFor(t, e.client(t, "a"), false)
	h.initialize("claude-code")

	if text, isErr := h.tool("hsc_write", map[string]any{
		"address": "testhaus/Core.v1/auth", "content": "We use passkeys for login.", "summary": "decision"}); isErr || !strings.Contains(text, "Created testhaus/Core.v1/auth") {
		t.Fatalf("write = %q (err=%v)", text, isErr)
	}

	text, _ := h.tool("hsc_browse", nil)
	if !strings.Contains(text, "testhaus") {
		t.Fatalf("browse houses = %q", text)
	}
	text, _ = h.tool("hsc_browse", map[string]any{"path": "testhaus"})
	if !strings.Contains(text, "testhaus/Core.v1") {
		t.Fatalf("browse stacks = %q", text)
	}
	text, _ = h.tool("hsc_browse", map[string]any{"path": "testhaus/Core.v1"})
	if !strings.Contains(text, "testhaus/Core.v1/auth") || !strings.Contains(text, "by claude-code") {
		t.Fatalf("browse chips should name the agent author: %q", text)
	}

	text, isErr := h.tool("hsc_read", map[string]any{"address": "testhaus/Core.v1/auth"})
	if isErr || !strings.Contains(text, "We use passkeys for login.") || !strings.Contains(text, "revision: ") {
		t.Fatalf("read = %q", text)
	}
	if text, _ := h.tool("hsc_search", map[string]any{"query": "auth"}); !strings.Contains(strings.ToLower(text), "auth") {
		t.Fatalf("search = %q", text)
	}
}

func TestTools_FailuresAreReportedToTheModelNotAsProtocolErrors(t *testing.T) {
	h := bridgeFor(t, newEnv(t).client(t, "a"), false)
	h.initialize("x")

	if text, isErr := h.tool("hsc_read", map[string]any{"address": "testhaus/Core.v1/missing"}); !isErr || !strings.Contains(text, "does not exist") || !strings.Contains(text, "hsc_write") {
		t.Fatalf("missing chip should tell the model what to do: %q (err=%v)", text, isErr)
	}
	if text, isErr := h.tool("hsc_read", map[string]any{"address": "bad"}); !isErr || !strings.Contains(text, "house/stack/chip") {
		t.Fatalf("bad address: %q (err=%v)", text, isErr)
	}
	if _, isErr := h.tool("hsc_search", map[string]any{"query": "  "}); !isErr {
		t.Fatal("empty query should be a tool error")
	}
	// The server answers an unknown house with an empty list, so the bridge must not let the
	// model conclude the house is merely empty.
	if text, isErr := h.tool("hsc_browse", map[string]any{"path": "nosuchhouse"}); isErr ||
		!strings.Contains(text, "does not exist") || !strings.Contains(text, "hsc_browse") {
		t.Fatalf("unknown house should explain the ambiguity: %q (err=%v)", text, isErr)
	}
}

func TestTools_WriteNeverSilentlyOverwrites(t *testing.T) {
	e := newEnv(t)
	h := bridgeFor(t, e.client(t, "a"), false)
	h.initialize("x")
	h.tool("hsc_write", map[string]any{"address": "testhaus/Core.v1/doc", "content": "v1"})

	// Writing again without a revision must not clobber what the agent never read.
	text, isErr := h.tool("hsc_write", map[string]any{"address": "testhaus/Core.v1/doc", "content": "overwrite!"})
	if !isErr || !strings.Contains(text, "already exists") || !strings.Contains(text, "expectedRevision") {
		t.Fatalf("blind overwrite must be refused with guidance: %q (err=%v)", text, isErr)
	}
	read, _ := h.tool("hsc_read", map[string]any{"address": "testhaus/Core.v1/doc"})
	if !strings.Contains(read, "v1") || strings.Contains(read, "overwrite!") {
		t.Fatalf("content must be unchanged: %q", read)
	}

	rev := revisionOf(t, read)
	text, isErr = h.tool("hsc_write", map[string]any{"address": "testhaus/Core.v1/doc", "content": "v2", "expectedRevision": rev})
	if isErr || !strings.Contains(text, "Updated testhaus/Core.v1/doc") {
		t.Fatalf("update with revision = %q (err=%v)", text, isErr)
	}
}

func TestTools_ConflictPreservesTheLoserAndTellsTheModel(t *testing.T) {
	e := newEnv(t)
	a := bridgeFor(t, e.client(t, "windows"), false)
	b := bridgeFor(t, e.client(t, "wsl"), false)
	a.initialize("claude-code")
	b.initialize("opencode")

	a.tool("hsc_write", map[string]any{"address": "testhaus/Core.v1/plan", "content": "v1"})
	revA, _ := a.tool("hsc_read", map[string]any{"address": "testhaus/Core.v1/plan"})
	revB, _ := b.tool("hsc_read", map[string]any{"address": "testhaus/Core.v1/plan"})
	base := revisionOf(t, revA)
	if revisionOf(t, revB) != base {
		t.Fatal("both agents should start from the same revision")
	}

	if text, isErr := a.tool("hsc_write", map[string]any{"address": "testhaus/Core.v1/plan", "content": "claude's plan", "expectedRevision": base}); isErr {
		t.Fatalf("first writer should win: %q", text)
	}
	text, isErr := b.tool("hsc_write", map[string]any{"address": "testhaus/Core.v1/plan", "content": "opencode's plan", "expectedRevision": base})
	if !isErr || !strings.Contains(text, "CONFLICT") || !strings.Contains(text, "NOT applied") || !strings.Contains(text, "nothing is lost") {
		t.Fatalf("loser must be told what happened and what to do: %q (err=%v)", text, isErr)
	}

	// Canonical content is the winner's, and the chip is flagged for humans.
	read, _ := a.tool("hsc_read", map[string]any{"address": "testhaus/Core.v1/plan"})
	if !strings.Contains(read, "claude's plan") || !strings.Contains(read, "unresolved conflict") {
		t.Fatalf("read after conflict = %q", read)
	}
	if browse, _ := a.tool("hsc_browse", map[string]any{"path": "testhaus/Core.v1"}); !strings.Contains(browse, "CONFLICT") {
		t.Fatalf("browse should flag the conflicted chip: %q", browse)
	}
}

func TestTools_AgentNameComesFromTheHostHandshake(t *testing.T) {
	e := newEnv(t)
	c := e.client(t, "a")
	h := bridgeFor(t, c, false)
	h.initialize("My Editor")
	h.tool("hsc_write", map[string]any{"address": "testhaus/Core.v1/who", "content": "x"})

	ch, err := c.Chip(context.Background(), client.ChipRef{House: "testhaus", Stack: "Core.v1", Chip: "who"})
	if err != nil {
		t.Fatal(err)
	}
	if ch.Author.Kind != "agent" || ch.Author.DisplayName != "My Editor" {
		t.Fatalf("author = %+v, want agent 'My Editor'", ch.Author)
	}
}

func TestTools_OfflineReadsComeFromCacheAndAreLabelled(t *testing.T) {
	e := newEnv(t)
	c := e.client(t, "a")
	h := bridgeFor(t, c, true)
	h.initialize("x")
	h.tool("hsc_write", map[string]any{"address": "testhaus/Core.v1/cached", "content": "remember me"})

	e.ts.Close() // the server goes away

	text, isErr := h.tool("hsc_read", map[string]any{"address": "testhaus/Core.v1/cached"})
	if isErr || !strings.Contains(text, "remember me") || !strings.Contains(text, "may be stale") {
		t.Fatalf("offline read = %q (err=%v)", text, isErr)
	}
	if text, isErr := h.tool("hsc_read", map[string]any{"address": "testhaus/Core.v1/never-seen"}); !isErr {
		t.Fatalf("an uncached chip cannot be read offline: %q", text)
	}
	text, isErr = h.tool("hsc_search", map[string]any{"query": "remember"})
	if isErr || !strings.Contains(text, "local cache") || !strings.Contains(text, "testhaus/Core.v1/cached") {
		t.Fatalf("offline search = %q (err=%v)", text, isErr)
	}
	if text, isErr := h.tool("hsc_write", map[string]any{"address": "testhaus/Core.v1/new", "content": "x"}); !isErr {
		t.Fatalf("writes must not pretend to succeed offline: %q", text)
	}
}

func TestTools_ReadTruncatesHugeChips(t *testing.T) {
	e := newEnv(t)
	h := bridgeFor(t, e.client(t, "a"), false)
	h.initialize("x")
	h.tool("hsc_write", map[string]any{"address": "testhaus/Core.v1/huge", "content": strings.Repeat("y", 250_000)})
	text, isErr := h.tool("hsc_read", map[string]any{"address": "testhaus/Core.v1/huge"})
	if isErr || !strings.Contains(text, "[truncated at 100000 bytes]") || len(text) > 101_000 {
		t.Fatalf("huge read: err=%v len=%d tail=%q", isErr, len(text), text[max(0, len(text)-60):])
	}
}

func TestTools_PanickingHandlerDoesNotKillTheBridge(t *testing.T) {
	srv := &mcp.Server{Name: "t", Version: "1", Tools: []mcp.Tool{{
		Name: "boom", Schema: map[string]any{"type": "object"},
		Handler: func(context.Context, json.RawMessage) (mcp.Result, error) { panic("kaboom") },
	}}}
	h := startHost(t, srv)
	h.initialize("x")
	m := h.call("tools/call", map[string]any{"name": "boom"})
	if e, _ := m["error"].(map[string]any); e == nil || !strings.Contains(fmt.Sprint(e["message"]), "crashed") {
		t.Fatalf("panic should become an error response: %v", m)
	}
	if m := h.call("ping", nil); m["error"] != nil {
		t.Fatal("bridge must survive a panicking tool")
	}
}

func TestTools_HistoryAndConflicts(t *testing.T) {
	e := newEnv(t)
	h := bridgeFor(t, e.client(t, "a"), false)
	h.initialize("claude-code")

	text, isErr := h.tool("hsc_conflicts", map[string]any{})
	if isErr || !strings.Contains(text, "No open conflicts.") {
		t.Fatalf("empty conflicts = %q (err=%v)", text, isErr)
	}

	h.tool("hsc_write", map[string]any{
		"address": "testhaus/Core.v1/Arch",
		"content": "initial arch",
		"summary": "arch v1",
	})
	hist, isErr := h.tool("hsc_history", map[string]any{"address": "testhaus/Core.v1/Arch"})
	if isErr || !strings.Contains(hist, "arch v1") || !strings.Contains(hist, "claude-code") {
		t.Fatalf("hsc_history = %q (err=%v)", hist, isErr)
	}
}
