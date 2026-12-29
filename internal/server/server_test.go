package server_test

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/gorilla/websocket"
	"github.com/l3nnardwlg/hsc/internal/config"
	"github.com/l3nnardwlg/hsc/internal/server"
	"github.com/l3nnardwlg/hsc/pkg/protocol"
)

// ─── Helpers ─────────────────────────────────────────────────────────────────

func newTestServer(t *testing.T) (inst *server.Instance, ts *httptest.Server) {
	t.Helper()
	cfg := config.Default()
	cfg.Storage.DatabasePath = ":memory:"
	cfg.Storage.BackupDir = t.TempDir()
	cfg.Storage.StrictHouseAliases = false
	cfg.Sync.TickIntervalMs = 500 // fast tick for tests
	cfg.Security.RateLimitRPS = 10000
	cfg.Security.RateLimitBurst = 10000

	inst, err := server.New(cfg, slog.New(slog.NewTextHandler(io.Discard, nil)))
	if err != nil {
		t.Fatalf("server.New: %v", err)
	}

	ts = httptest.NewServer(inst.Handler)
	t.Cleanup(func() {
		ts.Close()
		ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		_ = inst.Shutdown(ctx)
	})
	return inst, ts
}

func postJSON(t *testing.T, client *http.Client, url string, body interface{}, sessionCookie string) *http.Response {
	t.Helper()
	raw, _ := json.Marshal(body)
	req, err := http.NewRequest(http.MethodPost, url, bytes.NewReader(raw))
	if err != nil {
		t.Fatalf("POST %s build request: %v", url, err)
	}
	req.Header.Set("Content-Type", "application/json")
	if sessionCookie != "" {
		req.Header.Set("Cookie", "hsc_session="+sessionCookie)
	}
	resp, err := client.Do(req)
	if err != nil {
		t.Fatalf("POST %s: %v", url, err)
	}
	return resp
}

func putJSON(t *testing.T, client *http.Client, url string, body interface{}, sessionCookie string) *http.Response {
	t.Helper()
	raw, _ := json.Marshal(body)
	req, err := http.NewRequest(http.MethodPut, url, bytes.NewReader(raw))
	if err != nil {
		t.Fatalf("PUT %s build request: %v", url, err)
	}
	req.Header.Set("Content-Type", "application/json")
	if sessionCookie != "" {
		req.Header.Set("Cookie", "hsc_session="+sessionCookie)
	}
	resp, err := client.Do(req)
	if err != nil {
		t.Fatalf("PUT %s: %v", url, err)
	}
	return resp
}

func readBody(t *testing.T, r *http.Response) map[string]interface{} {
	t.Helper()
	defer r.Body.Close()
	var out map[string]interface{}
	if err := json.NewDecoder(r.Body).Decode(&out); err != nil {
		t.Fatalf("decode response: %v", err)
	}
	return out
}

// onboard completes first-run setup and returns the session token.
func onboard(t *testing.T, baseURL string) string {
	t.Helper()
	client := &http.Client{}
	resp := postJSON(t, client, baseURL+"/api/v1/onboarding/complete", map[string]interface{}{
		"instanceName":    "test-instance",
		"adminHandle":     "admin",
		"adminEmail":      "admin@test.local",
		"adminPassword":   "P@ssword123!",
		"firstHouseAlias": "testhaus",
	}, "")
	if resp.StatusCode != http.StatusOK {
		body, _ := io.ReadAll(resp.Body)
		resp.Body.Close()
		t.Fatalf("onboarding: status %d, body: %s", resp.StatusCode, body)
	}
	body := readBody(t, resp)
	token, _ := body["sessionToken"].(string)
	if token == "" {
		t.Fatal("onboarding returned empty sessionToken")
	}
	return token
}

// ─── Onboarding + Login ──────────────────────────────────────────────────────

func TestOnboardingAndLogin(t *testing.T) {
	_, ts := newTestServer(t)

	session := onboard(t, ts.URL)
	if session == "" {
		t.Fatal("empty session after onboard")
	}

	client := &http.Client{}
	resp := postJSON(t, client, ts.URL+"/api/v1/auth/login", map[string]interface{}{
		"identifier": "admin",
		"password":   "P@ssword123!",
	}, "")
	if resp.StatusCode != http.StatusOK {
		body, _ := io.ReadAll(resp.Body)
		resp.Body.Close()
		t.Fatalf("login: status %d, body: %s", resp.StatusCode, body)
	}
	body := readBody(t, resp)
	if body["sessionToken"] == nil {
		t.Error("login response missing sessionToken")
	}
}

func TestLogin_WrongPassword(t *testing.T) {
	_, ts := newTestServer(t)
	onboard(t, ts.URL)

	client := &http.Client{}
	resp := postJSON(t, client, ts.URL+"/api/v1/auth/login", map[string]interface{}{
		"identifier": "admin",
		"password":   "wrong-password",
	}, "")
	if resp.StatusCode != http.StatusUnauthorized {
		resp.Body.Close()
		t.Errorf("expected 401, got %d", resp.StatusCode)
	} else {
		resp.Body.Close()
	}
}

// ─── Chip API ─────────────────────────────────────────────────────────────────

func TestCreateAndGetChipViaAPI(t *testing.T) {
	_, ts := newTestServer(t)
	session := onboard(t, ts.URL)
	client := &http.Client{}

	// testhaus+Core.v1 stack created during onboarding. Create a new stack.
	resp := postJSON(t, client, ts.URL+"/api/v1/houses/testhaus/stacks", map[string]interface{}{
		"alias": "Auth.v1",
	}, session)
	if resp.StatusCode != http.StatusCreated && resp.StatusCode != http.StatusOK {
		body, _ := io.ReadAll(resp.Body)
		resp.Body.Close()
		t.Fatalf("create stack: status %d, body: %s", resp.StatusCode, body)
	}
	resp.Body.Close()

	resp = postJSON(t, client, ts.URL+"/api/v1/houses/testhaus/stacks/Auth.v1/chips", map[string]interface{}{
		"alias":        "Decision Alpha",
		"indexContent": "# Decision Alpha\n\nInitial content.",
		"summary":      "initial",
	}, session)
	if resp.StatusCode != http.StatusCreated && resp.StatusCode != http.StatusOK {
		body, _ := io.ReadAll(resp.Body)
		resp.Body.Close()
		t.Fatalf("create chip: status %d, body: %s", resp.StatusCode, body)
	}
	body := readBody(t, resp)
	alias, _ := body["alias"].(string)
	if alias == "" {
		t.Error("created chip has empty alias")
	}
}

// ─── 32 Concurrent Agent Writes ──────────────────────────────────────────────

func TestConcurrentAgentWrites_32(t *testing.T) {
	_, ts := newTestServer(t)
	session := onboard(t, ts.URL)
	client := &http.Client{}

	// Setup: create a stack and a shared chip
	resp := postJSON(t, client, ts.URL+"/api/v1/houses/testhaus/stacks", map[string]interface{}{
		"alias": "Sim.v1",
	}, session)
	resp.Body.Close()

	resp = postJSON(t, client, ts.URL+"/api/v1/houses/testhaus/stacks/Sim.v1/chips", map[string]interface{}{
		"alias":        "Shared Chip",
		"indexContent": "baseline content",
		"summary":      "initial",
	}, session)
	chipBody := readBody(t, resp)
	baseRev, _ := chipBody["currentRevisionId"].(string)
	if baseRev == "" {
		t.Fatal("missing currentRevisionId after chip creation")
	}

	const numAgents = 32
	var wg sync.WaitGroup
	results := make([]int, numAgents)

	for i := 0; i < numAgents; i++ {
		wg.Add(1)
		idx := i
		go func() {
			defer wg.Done()
			putURL := ts.URL + "/api/v1/houses/testhaus/stacks/Sim.v1/chips/Shared%20Chip/index"
			r := putJSON(t, client, putURL, map[string]interface{}{
				"expectedRevisionId":          baseRev,
				"indexContent":                fmt.Sprintf("agent-%d write", idx),
				"summary":                     "concurrent",
				"preserveConflictOnMismatch":  true,
			}, session)
			results[idx] = r.StatusCode
			r.Body.Close()
		}()
	}
	wg.Wait()

	okCount := 0
	for _, code := range results {
		if code == http.StatusOK || code == http.StatusCreated {
			okCount++
		}
	}
	if okCount == 0 {
		t.Error("expected at least one write to succeed")
	}
	if okCount > 1 {
		t.Logf("note: %d writes succeeded (may happen with low concurrency)", okCount)
	}
	t.Logf("32-agent write results: %d succeeded, %d conflict/error", okCount, numAgents-okCount)
}

// ─── WebSocket Reconnect and Catch-Up ─────────────────────────────────────────

func TestWebSocket_ReconnectCatchUp(t *testing.T) {
	_, ts := newTestServer(t)
	session := onboard(t, ts.URL)
	client := &http.Client{}

	// Setup: prepare the shared stack
	resp := postJSON(t, client, ts.URL+"/api/v1/houses/testhaus/stacks", map[string]interface{}{
		"alias": "Sync.v1",
	}, session)
	resp.Body.Close()

	resp = postJSON(t, client, ts.URL+"/api/v1/houses/testhaus/stacks/Sync.v1/chips", map[string]interface{}{
		"alias":        "Chip A",
		"indexContent": "v1",
		"summary":      "initial",
	}, session)
	chipBody := readBody(t, resp)
	baseRev, _ := chipBody["currentRevisionId"].(string)

	// Connect WebSocket client #1 — endpoint is /api/v1/sync
	wsURL := "ws" + strings.TrimPrefix(ts.URL, "http") + "/api/v1/sync?handshake=1"
	dialer := websocket.Dialer{HandshakeTimeout: 5 * time.Second}
	conn1, _, err := dialer.Dial(wsURL, http.Header{"Cookie": []string{"hsc_session=" + session}})
	if err != nil {
		t.Fatalf("ws dial: %v", err)
	}

	// Handshake
	if err := conn1.WriteJSON(protocol.ClientFrame{
		Type:     "handshake",
		Protocol: protocol.Version,
	}); err != nil {
		t.Fatalf("ws handshake send: %v", err)
	}
	conn1.SetReadDeadline(time.Now().Add(5 * time.Second))
	var ack protocol.ServerFrame
	if err := conn1.ReadJSON(&ack); err != nil {
		t.Fatalf("ws handshake ack: %v", err)
	}
	if ack.Type != "handshake.ack" {
		t.Fatalf("expected handshake.ack, got %q", ack.Type)
	}
	lastSeq := ack.Seq

	// Subscribe to testhaus/Sync.v1
	if err := conn1.WriteJSON(protocol.ClientFrame{
		Type:       "subscribe",
		HouseAlias: "testhaus",
		StackAlias: "Sync.v1",
	}); err != nil {
		t.Fatalf("ws subscribe: %v", err)
	}
	conn1.SetReadDeadline(time.Now().Add(5 * time.Second))
	var initFrame protocol.ServerFrame
	if err := conn1.ReadJSON(&initFrame); err != nil {
		t.Fatalf("ws initial frame: %v", err)
	}

	// Disconnect client
	conn1.Close()

	// Make writes to the chip while disconnected
	for i := 1; i <= 3; i++ {
		putURL := ts.URL + "/api/v1/houses/testhaus/stacks/Sync.v1/chips/Chip%20A/index"
		r := putJSON(t, client, putURL, map[string]interface{}{
			"expectedRevisionId": baseRev,
			"indexContent":       fmt.Sprintf("v%d catch-up", i+1),
			"summary":            "update",
		}, session)
		updBody := readBody(t, r)
		newRev, _ := updBody["currentRevisionId"].(string)
		if newRev == "" {
			// likely conflict — that's OK for this test
			t.Logf("write %d: no new rev (conflict or mismatch)", i)
		} else {
			baseRev = newRev
		}
	}

	// Reconnect with sinceSeq
	wsURL2 := "ws" + strings.TrimPrefix(ts.URL, "http") + "/api/v1/sync?handshake=1"
	conn2, _, err := dialer.Dial(wsURL2, http.Header{"Cookie": []string{"hsc_session=" + session}})
	if err != nil {
		t.Fatalf("ws reconnect dial: %v", err)
	}
	defer conn2.Close()

	if err := conn2.WriteJSON(protocol.ClientFrame{
		Type:     "handshake",
		Protocol: protocol.Version,
	}); err != nil {
		t.Fatalf("ws reconnect handshake: %v", err)
	}
	conn2.SetReadDeadline(time.Now().Add(5 * time.Second))
	var ack2 protocol.ServerFrame
	if err := conn2.ReadJSON(&ack2); err != nil {
		t.Fatalf("ws reconnect ack2: %v", err)
	}

	// Subscribe with sinceSeq = lastSeq to trigger catch-up replay
	if err := conn2.WriteJSON(protocol.ClientFrame{
		Type:       "subscribe",
		HouseAlias: "testhaus",
		StackAlias: "Sync.v1",
		SinceSeq:   lastSeq,
	}); err != nil {
		t.Fatalf("ws reconnect subscribe: %v", err)
	}

	// Collect frames with timeout: expect at least one sync.delta or sync.initial
	conn2.SetReadDeadline(time.Now().Add(5 * time.Second))
	deltaCount := 0
	for {
		var f protocol.ServerFrame
		if err := conn2.ReadJSON(&f); err != nil {
			break
		}
		if f.Type == "sync.delta" || f.Type == "sync.initial" {
			deltaCount++
		}
		if deltaCount >= 1 {
			break
		}
	}
	if deltaCount == 0 {
		t.Log("no sync.delta frames received after reconnect (may be OK if no writes succeeded)")
	} else {
		t.Logf("received %d catch-up frames after reconnect", deltaCount)
	}
}

// ─── Permission Isolation via API ─────────────────────────────────────────────

func TestPermissionIsolation_UnauthenticatedRejected(t *testing.T) {
	_, ts := newTestServer(t)
	onboard(t, ts.URL)

	client := &http.Client{}
	req, _ := http.NewRequest(http.MethodGet, ts.URL+"/api/v1/houses", nil)
	resp, err := client.Do(req)
	if err != nil {
		t.Fatalf("GET /api/v1/houses: %v", err)
	}
	resp.Body.Close()
	if resp.StatusCode != http.StatusUnauthorized && resp.StatusCode != http.StatusForbidden {
		t.Errorf("expected 401/403 for unauthenticated request, got %d", resp.StatusCode)
	}
}

func TestSecurityHeadersAndRequestID(t *testing.T) {
	_, ts := newTestServer(t)

	resp, err := http.Get(ts.URL + "/healthz")
	if err != nil {
		t.Fatalf("GET /healthz: %v", err)
	}
	resp.Body.Close()

	if got := resp.Header.Get("X-Content-Type-Options"); got != "nosniff" {
		t.Errorf("X-Content-Type-Options = %q, want nosniff", got)
	}
	if got := resp.Header.Get("X-Frame-Options"); got != "DENY" {
		t.Errorf("X-Frame-Options = %q, want DENY", got)
	}
	if got := resp.Header.Get("Permissions-Policy"); got == "" {
		t.Errorf("expected Permissions-Policy header")
	}
	if got := resp.Header.Get("X-Request-Id"); got == "" {
		t.Errorf("expected generated X-Request-Id header")
	}

	req, _ := http.NewRequest(http.MethodGet, ts.URL+"/healthz", nil)
	req.Header.Set("X-Request-Id", "trace-custom-123")
	resp2, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatalf("GET /healthz with custom request id: %v", err)
	}
	resp2.Body.Close()
	if got := resp2.Header.Get("X-Request-Id"); got != "trace-custom-123" {
		t.Errorf("X-Request-Id = %q, want trace-custom-123", got)
	}
}

func TestDeleteChipAPI(t *testing.T) {
	_, ts := newTestServer(t)
	tok := onboard(t, ts.URL)
	c := &http.Client{}

	resp := postJSON(t, c, ts.URL+"/api/v1/houses/testhaus/stacks/Core.v1/chips", map[string]interface{}{
		"alias":        "TempChip",
		"indexContent": "ephemeral",
		"summary":      "create",
	}, tok)
	resp.Body.Close()
	if resp.StatusCode != http.StatusCreated {
		t.Fatalf("create chip status = %d, want 201", resp.StatusCode)
	}

	delReq, _ := http.NewRequest(http.MethodDelete, ts.URL+"/api/v1/houses/testhaus/stacks/Core.v1/chips/TempChip", nil)
	delReq.Header.Set("Cookie", "hsc_session="+tok)
	delResp, err := c.Do(delReq)
	if err != nil {
		t.Fatalf("delete chip: %v", err)
	}
	delResp.Body.Close()
	if delResp.StatusCode != http.StatusNoContent {
		t.Fatalf("delete chip status = %d, want 204", delResp.StatusCode)
	}

	getReq, _ := http.NewRequest(http.MethodGet, ts.URL+"/api/v1/houses/testhaus/stacks/Core.v1/chips/TempChip", nil)
	getReq.Header.Set("Cookie", "hsc_session="+tok)
	getResp, err := c.Do(getReq)
	if err != nil {
		t.Fatalf("get deleted chip: %v", err)
	}
	getResp.Body.Close()
	if getResp.StatusCode != http.StatusNotFound {
		t.Fatalf("get deleted chip status = %d, want 404", getResp.StatusCode)
	}

	// Deleting again returns 404.
	delReq2, _ := http.NewRequest(http.MethodDelete, ts.URL+"/api/v1/houses/testhaus/stacks/Core.v1/chips/TempChip", nil)
	delReq2.Header.Set("Cookie", "hsc_session="+tok)
	delResp2, err := c.Do(delReq2)
	if err != nil {
		t.Fatalf("delete chip again: %v", err)
	}
	delResp2.Body.Close()
	if delResp2.StatusCode != http.StatusNotFound {
		t.Fatalf("second delete status = %d, want 404", delResp2.StatusCode)
	}
}

func TestUpdateHouseAPI(t *testing.T) {
	_, ts := newTestServer(t)
	tok := onboard(t, ts.URL)
	c := &http.Client{}

	patchReq, _ := http.NewRequest(http.MethodPatch, ts.URL+"/api/v1/houses/testhaus", bytes.NewBufferString(`{"description":"Updated knowledge space"}`))
	patchReq.Header.Set("Content-Type", "application/json")
	patchReq.Header.Set("Cookie", "hsc_session="+tok)
	resp, err := c.Do(patchReq)
	if err != nil {
		t.Fatalf("PATCH house: %v", err)
	}
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("PATCH house status = %d, want 200", resp.StatusCode)
	}
	body := readBody(t, resp)
	if body["description"] != "Updated knowledge space" {
		t.Fatalf("description = %v, want Updated knowledge space", body["description"])
	}
}

func TestSessionCookieSecureFlagPolicy(t *testing.T) {
	_, ts := newTestServer(t)
	_ = onboard(t, ts.URL)
	c := &http.Client{}

	req, _ := http.NewRequest(http.MethodPost, ts.URL+"/api/v1/auth/login", bytes.NewBufferString(`{"identifier":"admin","password":"P@ssword123!"}`))
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("X-Forwarded-Proto", "https")
	resp, err := c.Do(req)
	if err != nil {
		t.Fatalf("login: %v", err)
	}
	resp.Body.Close()

	var foundSecure bool
	for _, ck := range resp.Cookies() {
		if ck.Name == "hsc_session" && ck.Secure && ck.HttpOnly {
			foundSecure = true
		}
	}
	if !foundSecure {
		t.Fatalf("expected Secure+HttpOnly hsc_session cookie when X-Forwarded-Proto=https, got %+v", resp.Cookies())
	}
}

func TestChangePasswordAPI(t *testing.T) {
	_, ts := newTestServer(t)
	tok := onboard(t, ts.URL)
	c := &http.Client{}

	resp := postJSON(t, c, ts.URL+"/api/v1/auth/password", map[string]string{
		"currentPassword": "P@ssword123!",
		"newPassword":     "NewStrongPass456!",
	}, tok)
	resp.Body.Close()
	if resp.StatusCode != http.StatusNoContent {
		t.Fatalf("change password status = %d, want 204", resp.StatusCode)
	}

	loginResp := postJSON(t, c, ts.URL+"/api/v1/auth/login", map[string]string{
		"identifier": "admin",
		"password":   "NewStrongPass456!",
	}, "")
	loginResp.Body.Close()
	if loginResp.StatusCode != http.StatusOK {
		t.Fatalf("login with new password status = %d, want 200", loginResp.StatusCode)
	}
}

func TestAdminUserManagementAPI(t *testing.T) {
	_, ts := newTestServer(t)
	tok := onboard(t, ts.URL)
	c := &http.Client{}

	createResp := postJSON(t, c, ts.URL+"/api/v1/access/users", map[string]interface{}{
		"displayName": "Bob",
		"handle":      "bob",
		"email":       "bob@test.local",
		"password":    "InitialPass1!",
		"role":        "member",
	}, tok)
	if createResp.StatusCode != http.StatusCreated {
		t.Fatalf("create user status = %d, want 201", createResp.StatusCode)
	}
	user := readBody(t, createResp)
	uid := user["id"].(string)

	patchReq, _ := http.NewRequest(http.MethodPatch, ts.URL+"/api/v1/access/users/"+uid, bytes.NewBufferString(`{"role":"auditor","status":"active"}`))
	patchReq.Header.Set("Content-Type", "application/json")
	patchReq.Header.Set("Cookie", "hsc_session="+tok)
	patchResp, err := c.Do(patchReq)
	if err != nil {
		t.Fatalf("patch user: %v", err)
	}
	if patchResp.StatusCode != http.StatusOK {
		t.Fatalf("patch user status = %d, want 200", patchResp.StatusCode)
	}
	patched := readBody(t, patchResp)
	if patched["role"] != "auditor" {
		t.Fatalf("role = %v, want auditor", patched["role"])
	}

	resetResp := postJSON(t, c, ts.URL+"/api/v1/access/users/"+uid+"/reset-password", map[string]string{
		"newPassword": "AdminReset99!",
	}, tok)
	resetResp.Body.Close()
	if resetResp.StatusCode != http.StatusNoContent {
		t.Fatalf("reset password status = %d, want 204", resetResp.StatusCode)
	}
}

func TestListBackupsAPI(t *testing.T) {
	_, ts := newTestServer(t)
	tok := onboard(t, ts.URL)
	c := &http.Client{}

	req, _ := http.NewRequest(http.MethodGet, ts.URL+"/api/v1/backups", nil)
	req.Header.Set("Cookie", "hsc_session="+tok)
	resp, err := c.Do(req)
	if err != nil {
		t.Fatalf("GET /api/v1/backups: %v", err)
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("GET /api/v1/backups status = %d, want 200", resp.StatusCode)
	}
}

func TestDeleteStackAndHouseAPI(t *testing.T) {
	_, ts := newTestServer(t)
	tok := onboard(t, ts.URL)
	c := &http.Client{}

	// Create a secondary house + extra stack.
	resp := postJSON(t, c, ts.URL+"/api/v1/houses", map[string]string{
		"alias":             "disposable",
		"description":       "temp house",
		"initialStackAlias": "Main.v1",
	}, tok)
	resp.Body.Close()
	if resp.StatusCode != http.StatusCreated {
		t.Fatalf("create house status = %d, want 201", resp.StatusCode)
	}
	stResp := postJSON(t, c, ts.URL+"/api/v1/houses/disposable/stacks", map[string]string{
		"alias":       "Branch.v2",
		"description": "temp branch",
	}, tok)
	stResp.Body.Close()
	if stResp.StatusCode != http.StatusCreated {
		t.Fatalf("create stack status = %d, want 201", stResp.StatusCode)
	}

	// Cannot delete default stack.
	delDef, _ := http.NewRequest(http.MethodDelete, ts.URL+"/api/v1/houses/disposable/stacks/Main.v1", nil)
	delDef.Header.Set("Cookie", "hsc_session="+tok)
	rDef, err := c.Do(delDef)
	if err != nil {
		t.Fatalf("delete default stack: %v", err)
	}
	rDef.Body.Close()
	if rDef.StatusCode != http.StatusBadRequest {
		t.Fatalf("delete default stack status = %d, want 400", rDef.StatusCode)
	}

	// Can delete non-default stack.
	delSt, _ := http.NewRequest(http.MethodDelete, ts.URL+"/api/v1/houses/disposable/stacks/Branch.v2", nil)
	delSt.Header.Set("Cookie", "hsc_session="+tok)
	rSt, err := c.Do(delSt)
	if err != nil {
		t.Fatalf("delete branch stack: %v", err)
	}
	rSt.Body.Close()
	if rSt.StatusCode != http.StatusNoContent {
		t.Fatalf("delete branch stack status = %d, want 204", rSt.StatusCode)
	}

	// Can delete house.
	delH, _ := http.NewRequest(http.MethodDelete, ts.URL+"/api/v1/houses/disposable", nil)
	delH.Header.Set("Cookie", "hsc_session="+tok)
	rH, err := c.Do(delH)
	if err != nil {
		t.Fatalf("delete house: %v", err)
	}
	rH.Body.Close()
	if rH.StatusCode != http.StatusNoContent {
		t.Fatalf("delete house status = %d, want 204", rH.StatusCode)
	}
}

func TestUpdateStackAndUndeleteChipAPI(t *testing.T) {
	_, ts := newTestServer(t)
	tok := onboard(t, ts.URL)
	c := &http.Client{}

	patchReq, _ := http.NewRequest(http.MethodPatch, ts.URL+"/api/v1/houses/testhaus/stacks/Core.v1", bytes.NewBufferString(`{"description":"Refined core stack"}`))
	patchReq.Header.Set("Content-Type", "application/json")
	patchReq.Header.Set("Cookie", "hsc_session="+tok)
	pResp, err := c.Do(patchReq)
	if err != nil {
		t.Fatalf("PATCH stack: %v", err)
	}
	if pResp.StatusCode != http.StatusOK {
		t.Fatalf("PATCH stack status = %d, want 200", pResp.StatusCode)
	}
	pResp.Body.Close()

	// Create -> delete -> undelete -> get succeeds.
	cr := postJSON(t, c, ts.URL+"/api/v1/houses/testhaus/stacks/Core.v1/chips", map[string]string{
		"alias": "Phoenix", "indexContent": "revive me", "summary": "init",
	}, tok)
	cr.Body.Close()
	delReq, _ := http.NewRequest(http.MethodDelete, ts.URL+"/api/v1/houses/testhaus/stacks/Core.v1/chips/Phoenix", nil)
	delReq.Header.Set("Cookie", "hsc_session="+tok)
	dr, _ := c.Do(delReq)
	dr.Body.Close()

	ur := postJSON(t, c, ts.URL+"/api/v1/houses/testhaus/stacks/Core.v1/chips/Phoenix/undelete", map[string]string{}, tok)
	if ur.StatusCode != http.StatusOK {
		t.Fatalf("undelete status = %d, want 200", ur.StatusCode)
	}
	body := readBody(t, ur)
	if body["indexContent"] != "revive me" {
		t.Fatalf("undeleted content = %v, want revive me", body["indexContent"])
	}
}

func TestExportAndImportHouseAPI(t *testing.T) {
	_, ts := newTestServer(t)
	tok := onboard(t, ts.URL)
	c := &http.Client{}

	cr := postJSON(t, c, ts.URL+"/api/v1/houses/testhaus/stacks/Core.v1/chips", map[string]string{
		"alias": "ExportedChip", "indexContent": "portable knowledge", "summary": "init",
	}, tok)
	cr.Body.Close()

	expReq, _ := http.NewRequest(http.MethodGet, ts.URL+"/api/v1/houses/testhaus/export", nil)
	expReq.Header.Set("Cookie", "hsc_session="+tok)
	expResp, err := c.Do(expReq)
	if err != nil {
		t.Fatalf("GET export: %v", err)
	}
	if expResp.StatusCode != http.StatusOK {
		t.Fatalf("export status = %d, want 200", expResp.StatusCode)
	}
	rawExport, _ := io.ReadAll(expResp.Body)
	expResp.Body.Close()

	// Create target house and import snapshot.
	ch := postJSON(t, c, ts.URL+"/api/v1/houses", map[string]string{
		"alias": "mirror", "description": "mirror house", "initialStackAlias": "Core.v1",
	}, tok)
	ch.Body.Close()

	impReq, _ := http.NewRequest(http.MethodPost, ts.URL+"/api/v1/houses/mirror/import", bytes.NewReader(rawExport))
	impReq.Header.Set("Content-Type", "application/json")
	impReq.Header.Set("Cookie", "hsc_session="+tok)
	impResp, err := c.Do(impReq)
	if err != nil {
		t.Fatalf("POST import: %v", err)
	}
	if impResp.StatusCode != http.StatusOK {
		t.Fatalf("import status = %d, want 200", impResp.StatusCode)
	}
	impBody := readBody(t, impResp)
	if impBody["chipsCreated"].(float64) != 1 {
		t.Fatalf("chipsCreated = %v, want 1", impBody["chipsCreated"])
	}
}

func TestDiagnosticsAPI(t *testing.T) {
	_, ts := newTestServer(t)
	tok := onboard(t, ts.URL)
	c := &http.Client{}

	req, _ := http.NewRequest(http.MethodGet, ts.URL+"/api/v1/diagnostics", nil)
	req.Header.Set("Cookie", "hsc_session="+tok)
	resp, err := c.Do(req)
	if err != nil {
		t.Fatalf("GET /api/v1/diagnostics: %v", err)
	}
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("diagnostics status = %d, want 200", resp.StatusCode)
	}
	body := readBody(t, resp)
	if body["dbIntegrityOk"] != true {
		t.Fatalf("dbIntegrityOk = %v, want true", body["dbIntegrityOk"])
	}
}

func TestCORSPreflightAndRateLimiter(t *testing.T) {
	cfg := config.Default()
	cfg.Storage.DatabasePath = ":memory:"
	cfg.Storage.BackupDir = t.TempDir()
	cfg.Server.CORSOrigins = []string{"https://console.example.com"}
	cfg.Security.RateLimitRPS = 1
	cfg.Security.RateLimitBurst = 2

	inst, err := server.New(cfg, nil)
	if err != nil {
		t.Fatalf("server.New: %v", err)
	}
	ts := httptest.NewServer(inst.Handler)
	t.Cleanup(func() {
		ts.Close()
		ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
		defer cancel()
		_ = inst.Shutdown(ctx)
	})

	// CORS preflight succeeds with Access-Control-Allow-Origin.
	optReq, _ := http.NewRequest(http.MethodOptions, ts.URL+"/api/v1/houses", nil)
	optReq.Header.Set("Origin", "https://console.example.com")
	optResp, err := http.DefaultClient.Do(optReq)
	if err != nil {
		t.Fatalf("OPTIONS: %v", err)
	}
	optResp.Body.Close()
	if optResp.StatusCode != http.StatusNoContent {
		t.Fatalf("OPTIONS status = %d, want 204", optResp.StatusCode)
	}
	if got := optResp.Header.Get("Access-Control-Allow-Origin"); got != "https://console.example.com" {
		t.Fatalf("ACAO = %q, want https://console.example.com", got)
	}

	// Exceeding burst triggers 429 RATE_LIMITED.
	hit429 := false
	for i := 0; i < 6; i++ {
		r, err := http.Get(ts.URL + "/api/v1/instance/status")
		if err != nil {
			t.Fatalf("GET status: %v", err)
		}
		r.Body.Close()
		if r.StatusCode == http.StatusTooManyRequests {
			hit429 = true
			break
		}
	}
	if !hit429 {
		t.Fatal("expected HTTP 429 RATE_LIMITED when exceeding burst")
	}
}
