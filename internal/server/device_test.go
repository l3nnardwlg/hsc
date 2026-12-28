package server_test

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/url"
	"strings"
	"testing"
	"time"
)

type deviceStart struct {
	DeviceCode              string `json:"deviceCode"`
	UserCode                string `json:"userCode"`
	VerificationURI         string `json:"verificationUri"`
	VerificationURIComplete string `json:"verificationUriComplete"`
	ExpiresIn               int    `json:"expiresIn"`
	Interval                int    `json:"interval"`
}

func startDevice(t *testing.T, base string) deviceStart {
	t.Helper()
	resp := postJSON(t, &http.Client{}, base+"/api/v1/auth/device/start", map[string]string{
		"clientName": "dev-laptop", "os": "Windows", "arch": "amd64", "clientVersion": "0.1.0",
	}, "")
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("device start: status %d", resp.StatusCode)
	}
	defer resp.Body.Close()
	var out deviceStart
	if err := json.NewDecoder(resp.Body).Decode(&out); err != nil {
		t.Fatalf("decode device start: %v", err)
	}
	return out
}

func pollDevice(t *testing.T, base, deviceCode string) (int, map[string]interface{}) {
	t.Helper()
	resp := postJSON(t, &http.Client{}, base+"/api/v1/auth/device/token", map[string]string{"deviceCode": deviceCode}, "")
	return resp.StatusCode, readBody(t, resp)
}

func decideDevice(t *testing.T, base, session, userCode string, approve bool) int {
	t.Helper()
	resp := postJSON(t, &http.Client{}, base+"/api/v1/auth/device/decision",
		map[string]interface{}{"userCode": userCode, "approve": approve}, session)
	defer resp.Body.Close()
	return resp.StatusCode
}

func TestDeviceFlow_ApproveAndExchange(t *testing.T) {
	inst, ts := newTestServer(t)
	inst.Auth.DeviceCodeInterval = 0 // polling cadence is covered by its own test
	session := onboard(t, ts.URL)

	ds := startDevice(t, ts.URL)
	if len(ds.UserCode) != 9 || ds.UserCode[4] != '-' {
		t.Fatalf("user code %q is not XXXX-XXXX", ds.UserCode)
	}
	if !strings.HasSuffix(ds.VerificationURI, "/device") || !strings.Contains(ds.VerificationURIComplete, "code=") {
		t.Fatalf("unexpected verification URIs: %+v", ds)
	}

	// Before approval the client is told to keep waiting.
	status, body := pollDevice(t, ts.URL, ds.DeviceCode)
	if status != http.StatusBadRequest || body["code"] != "DEVICE_AUTHORIZATION_PENDING" {
		t.Fatalf("pending poll = %d %v", status, body)
	}

	// The console shows what is being approved. Lookup tolerates sloppy typing.
	sloppy := strings.ToLower(strings.ReplaceAll(ds.UserCode, "-", " "))
	req, _ := http.NewRequest(http.MethodGet, ts.URL+"/api/v1/auth/device/lookup?code="+url.QueryEscape(sloppy), nil)
	req.Header.Set("Authorization", "Bearer "+session)
	resp, err := (&http.Client{}).Do(req)
	if err != nil {
		t.Fatal(err)
	}
	look := readBody(t, resp)
	if resp.StatusCode != http.StatusOK || look["clientName"] != "dev-laptop" || look["status"] != "pending" {
		t.Fatalf("lookup = %d %v", resp.StatusCode, look)
	}

	if got := decideDevice(t, ts.URL, session, ds.UserCode, true); got != http.StatusNoContent {
		t.Fatalf("approve = %d", got)
	}

	status, body = pollDevice(t, ts.URL, ds.DeviceCode)
	if status != http.StatusCreated {
		t.Fatalf("exchange = %d %v", status, body)
	}
	token, _ := body["clientToken"].(string)
	if !strings.HasPrefix(token, "hsc_cli_") {
		t.Fatalf("clientToken = %q", token)
	}
	client, _ := body["client"].(map[string]interface{})
	if client["name"] != "dev-laptop" || client["identity"] != "admin" {
		t.Fatalf("registered client = %v", client)
	}

	// The issued token is a working credential, and it does not expire with a registration key.
	req, _ = http.NewRequest(http.MethodGet, ts.URL+"/api/v1/houses", nil)
	req.Header.Set("Authorization", "Bearer "+token)
	resp, err = (&http.Client{}).Do(req)
	if err != nil {
		t.Fatal(err)
	}
	resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("GET /houses with client token = %d", resp.StatusCode)
	}
	if client["keyExpiresAt"] != nil {
		t.Fatalf("device-issued token must not expire, got keyExpiresAt=%v", client["keyExpiresAt"])
	}

	// A device code works exactly once.
	status, body = pollDevice(t, ts.URL, ds.DeviceCode)
	if status != http.StatusNotFound || body["code"] != "DEVICE_NOT_FOUND" {
		t.Fatalf("reused code = %d %v", status, body)
	}
}

func TestDeviceFlow_Denied(t *testing.T) {
	inst, ts := newTestServer(t)
	inst.Auth.DeviceCodeInterval = 0
	session := onboard(t, ts.URL)

	ds := startDevice(t, ts.URL)
	if got := decideDevice(t, ts.URL, session, ds.UserCode, false); got != http.StatusNoContent {
		t.Fatalf("deny = %d", got)
	}
	status, body := pollDevice(t, ts.URL, ds.DeviceCode)
	if status != http.StatusForbidden || body["code"] != "DEVICE_DENIED" {
		t.Fatalf("poll after deny = %d %v", status, body)
	}
	// A decision is final.
	if got := decideDevice(t, ts.URL, session, ds.UserCode, true); got != http.StatusConflict {
		t.Fatalf("re-deciding = %d, want 409", got)
	}
}

func TestDeviceFlow_RequiresSignedInUserToApprove(t *testing.T) {
	inst, ts := newTestServer(t)
	inst.Auth.DeviceCodeInterval = 0
	onboard(t, ts.URL)
	ds := startDevice(t, ts.URL)

	// Anonymous callers cannot approve.
	if got := decideDevice(t, ts.URL, "", ds.UserCode, true); got != http.StatusUnauthorized {
		t.Fatalf("anonymous approve = %d, want 401", got)
	}

	// A client token (not a console user) cannot approve either, otherwise one
	// compromised client could mint more clients for itself.
	other := startDevice(t, ts.URL)
	session := onboardLogin(t, ts.URL)
	if got := decideDevice(t, ts.URL, session, other.UserCode, true); got != http.StatusNoContent {
		t.Fatalf("approve other = %d", got)
	}
	_, body := pollDevice(t, ts.URL, other.DeviceCode)
	clientToken, _ := body["clientToken"].(string)

	raw, _ := json.Marshal(map[string]interface{}{"userCode": ds.UserCode, "approve": true})
	req, _ := http.NewRequest(http.MethodPost, ts.URL+"/api/v1/auth/device/decision", bytes.NewReader(raw))
	req.Header.Set("Authorization", "Bearer "+clientToken)
	resp, err := (&http.Client{}).Do(req)
	if err != nil {
		t.Fatal(err)
	}
	resp.Body.Close()
	if resp.StatusCode != http.StatusForbidden {
		t.Fatalf("client-token approve = %d, want 403", resp.StatusCode)
	}

	// The still-pending request stays pending.
	status, body := pollDevice(t, ts.URL, ds.DeviceCode)
	if status != http.StatusBadRequest || body["code"] != "DEVICE_AUTHORIZATION_PENDING" {
		t.Fatalf("poll = %d %v", status, body)
	}
}

func TestDeviceFlow_SlowDownAndUnknownCode(t *testing.T) {
	_, ts := newTestServer(t) // default 5s interval
	onboard(t, ts.URL)
	ds := startDevice(t, ts.URL)

	if status, body := pollDevice(t, ts.URL, ds.DeviceCode); status != http.StatusBadRequest || body["code"] != "DEVICE_AUTHORIZATION_PENDING" {
		t.Fatalf("first poll = %d %v", status, body)
	}
	if status, body := pollDevice(t, ts.URL, ds.DeviceCode); status != http.StatusBadRequest || body["code"] != "DEVICE_SLOW_DOWN" {
		t.Fatalf("immediate re-poll = %d %v", status, body)
	}
	if status, body := pollDevice(t, ts.URL, "hsc_dev_doesnotexist"); status != http.StatusNotFound || body["code"] != "DEVICE_NOT_FOUND" {
		t.Fatalf("unknown code = %d %v", status, body)
	}
}

func TestDeviceFlow_ExpiredCodeIsRejected(t *testing.T) {
	inst, ts := newTestServer(t)
	inst.Auth.DeviceCodeInterval = 0
	session := onboard(t, ts.URL)
	ds := startDevice(t, ts.URL)

	past := time.Now().UTC().Add(-time.Minute).Format(time.RFC3339Nano)
	if _, err := inst.Store.DB().Exec(`UPDATE device_codes SET expires_at = ?`, past); err != nil {
		t.Fatal(err)
	}
	if got := decideDevice(t, ts.URL, session, ds.UserCode, true); got != http.StatusGone {
		t.Fatalf("approve expired = %d, want 410", got)
	}
	if status, body := pollDevice(t, ts.URL, ds.DeviceCode); status != http.StatusBadRequest || body["code"] != "DEVICE_EXPIRED" {
		t.Fatalf("poll expired = %d %v", status, body)
	}
}

func TestDeviceFlow_BlockedBeforeOnboarding(t *testing.T) {
	_, ts := newTestServer(t)
	resp := postJSON(t, &http.Client{}, ts.URL+"/api/v1/auth/device/start", map[string]string{}, "")
	body := readBody(t, resp)
	if resp.StatusCode != http.StatusConflict || body["code"] != "ONBOARDING_REQUIRED" {
		t.Fatalf("start before onboarding = %d %v", resp.StatusCode, body)
	}
}

// onboardLogin signs in as the admin created by onboard() and returns a fresh session token.
func onboardLogin(t *testing.T, base string) string {
	t.Helper()
	resp := postJSON(t, &http.Client{}, base+"/api/v1/auth/login", map[string]interface{}{
		"identifier": "admin", "password": "P@ssword123!",
	}, "")
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("login = %d", resp.StatusCode)
	}
	tok, _ := readBody(t, resp)["sessionToken"].(string)
	return tok
}
