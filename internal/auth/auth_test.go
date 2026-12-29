package auth

import (
	"testing"

	"github.com/l3nnardwlg/hsc/internal/acl"
	"github.com/l3nnardwlg/hsc/internal/metrics"
	"github.com/l3nnardwlg/hsc/internal/storage"
)

func newTestAuthService(t *testing.T) *Service {
	t.Helper()
	store, err := storage.Open(storage.Options{DatabasePath: ":memory:"})
	if err != nil {
		t.Fatalf("storage.Open: %v", err)
	}
	t.Cleanup(func() { _ = store.Close() })
	eval := acl.NewEvaluator(store.DB())
	return NewService(store, eval, metrics.New(), 24)
}

func TestPasswordHashingAndVerification(t *testing.T) {
	hash, err := HashPassword("Sup3rS3cret!")
	if err != nil {
		t.Fatalf("HashPassword: %v", err)
	}
	if !VerifyPassword("Sup3rS3cret!", hash) {
		t.Fatal("VerifyPassword failed for valid password")
	}
	if VerifyPassword("wrong-pass", hash) {
		t.Fatal("VerifyPassword succeeded for wrong password")
	}
	if VerifyPassword("Sup3rS3cret!", "malformed-hash") {
		t.Fatal("VerifyPassword should reject malformed hash")
	}
}

func TestOnboardingLoginLogoutAndSessionAuth(t *testing.T) {
	svc := newTestAuthService(t)
	if !svc.OnboardingRequired() {
		t.Fatal("expected OnboardingRequired=true on fresh DB")
	}

	sesTok, owner, err := svc.CompleteOnboarding(OnboardingPayload{
		InstanceName:  "hsc-test",
		AdminHandle:   "lennard",
		AdminEmail:    "lennard@agf.local",
		AdminPassword: "Password123!",
	}, "127.0.0.1", "test-agent")
	if err != nil {
		t.Fatalf("CompleteOnboarding: %v", err)
	}
	if owner.Role != "owner" || owner.Handle != "lennard" {
		t.Fatalf("unexpected owner: %+v", owner)
	}
	if svc.OnboardingRequired() {
		t.Fatal("expected OnboardingRequired=false after onboarding")
	}

	// Second onboarding must fail.
	if _, _, err := svc.CompleteOnboarding(OnboardingPayload{
		AdminHandle:   "other",
		AdminPassword: "Password123!",
	}, "127.0.0.1", "test"); err == nil {
		t.Fatal("expected error on duplicate onboarding")
	}

	// Session token authenticates properly.
	p := svc.AuthenticateToken(sesTok)
	if !p.Authenticated || p.Handle != "lennard" || p.Role != "owner" {
		t.Fatalf("unexpected principal: %+v", p)
	}

	// Logout invalidates session token.
	svc.Logout(sesTok)
	if p := svc.AuthenticateToken(sesTok); p.Authenticated {
		t.Fatal("expected revoked session token to fail auth")
	}

	// Login with email and valid password works; wrong password fails.
	if _, _, err := svc.Login("lennard@agf.local", "wrong", "127.0.0.1", "test"); err == nil {
		t.Fatal("expected wrong password error")
	}
	tok2, u2, err := svc.Login("lennard@agf.local", "Password123!", "127.0.0.1", "test")
	if err != nil || tok2 == "" || u2.Handle != "lennard" {
		t.Fatalf("Login failed: tok=%q user=%+v err=%v", tok2, u2, err)
	}
}

func TestAPITokensAndRegistrationKeysLifecycle(t *testing.T) {
	svc := newTestAuthService(t)
	_, _, err := svc.CompleteOnboarding(OnboardingPayload{
		AdminHandle:   "admin",
		AdminPassword: "Password123!",
	}, "127.0.0.1", "test")
	if err != nil {
		t.Fatalf("onboarding: %v", err)
	}

	// Scoped API token creation, auth, and revocation.
	view, rawTok, err := svc.CreateAPIToken("ci-bot", "admin", []storage.ScopePermission{
		{Scope: "/H{zeitgeist}/*", Access: "read-write"},
	}, 7)
	if err != nil {
		t.Fatalf("CreateAPIToken: %v", err)
	}
	p := svc.AuthenticateToken(rawTok)
	if !p.Authenticated || p.Kind != "token" || len(p.ScopeCeilings) != 1 {
		t.Fatalf("unexpected token principal: %+v", p)
	}
	if err := svc.RevokeAPIToken(view.ID); err != nil {
		t.Fatalf("RevokeAPIToken: %v", err)
	}
	if p := svc.AuthenticateToken(rawTok); p.Authenticated {
		t.Fatal("expected revoked API token to fail authentication")
	}

	// Registration key creation, client pairing, and revocation.
	rkView, rawKey, err := svc.CreateRegistrationKey("dev-laptop", false, false, 7, []string{"/H{*}/*:read-write"})
	if err != nil {
		t.Fatalf("CreateRegistrationKey: %v", err)
	}
	cl, clientTok, err := svc.RegisterClient(ClientRegistrationInput{
		Name:            "workstation-1",
		OS:              "windows",
		Arch:            "amd64",
		RegistrationKey: rawKey,
	}, acl.Principal{})
	if err != nil {
		t.Fatalf("RegisterClient: %v", err)
	}
	if cl.Name != "workstation-1" || clientTok == "" {
		t.Fatalf("unexpected client registration: %+v", cl)
	}
	if cp := svc.AuthenticateToken(clientTok); !cp.Authenticated || cp.ClientID != cl.ID {
		t.Fatalf("expected client token to authenticate, got %+v", cp)
	}
	if err := svc.RevokeRegistrationKey(rkView.ID); err != nil {
		t.Fatalf("RevokeRegistrationKey: %v", err)
	}

	// Audit log captures recorded events.
	logs := svc.ListAuditLogs(20)
	if len(logs) == 0 {
		t.Fatal("expected non-empty audit log")
	}
}

func TestClientIPFromAddr(t *testing.T) {
	if got := ClientIPFromAddr("192.168.1.10:54321"); got != "192.168.1.10" {
		t.Errorf("got %q, want 192.168.1.10", got)
	}
	if got := ClientIPFromAddr("10.0.0.5"); got != "10.0.0.5" {
		t.Errorf("got %q, want 10.0.0.5", got)
	}
}

func TestChangePasswordAndSessionInvalidation(t *testing.T) {
	svc := newTestAuthService(t)
	tok1, owner, err := svc.CompleteOnboarding(OnboardingPayload{
		AdminHandle:   "admin",
		AdminPassword: "OldPassword1!",
	}, "127.0.0.1", "browser-1")
	if err != nil {
		t.Fatalf("onboarding: %v", err)
	}
	tok2, _, err := svc.Login("admin", "OldPassword1!", "127.0.0.1", "browser-2")
	if err != nil {
		t.Fatalf("login2: %v", err)
	}

	// Short password rejected.
	if err := svc.ChangePassword(owner.ID, "OldPassword1!", "short", tok1); err == nil {
		t.Fatal("expected short password to fail")
	}
	// Wrong current password rejected.
	if err := svc.ChangePassword(owner.ID, "WrongOld1!", "NewPassword2!", tok1); err == nil {
		t.Fatal("expected wrong current password to fail")
	}
	// Valid password change keeps tok1 and revokes tok2.
	if err := svc.ChangePassword(owner.ID, "OldPassword1!", "NewPassword2!", tok1); err != nil {
		t.Fatalf("ChangePassword: %v", err)
	}
	if !svc.AuthenticateToken(tok1).Authenticated {
		t.Fatal("kept session should remain valid")
	}
	if svc.AuthenticateToken(tok2).Authenticated {
		t.Fatal("other session should be revoked after password change")
	}
	if _, _, err := svc.Login("admin", "NewPassword2!", "127.0.0.1", "browser-3"); err != nil {
		t.Fatalf("login with new password failed: %v", err)
	}
}

func TestAdminUpdateUserAndResetPassword(t *testing.T) {
	svc := newTestAuthService(t)
	_, _, err := svc.CompleteOnboarding(OnboardingPayload{
		AdminHandle:   "admin",
		AdminPassword: "Password123!",
	}, "127.0.0.1", "test")
	if err != nil {
		t.Fatalf("onboarding: %v", err)
	}
	dev, err := svc.CreateUser("Dev One", "dev1", "dev1@agf.local", "DevPass123!", "member", nil)
	if err != nil {
		t.Fatalf("CreateUser: %v", err)
	}
	devTok, _, err := svc.Login("dev1", "DevPass123!", "127.0.0.1", "test")
	if err != nil {
		t.Fatalf("dev login: %v", err)
	}

	// Suspend user revokes session.
	updated, err := svc.UpdateUser(dev.ID, "auditor", "suspended")
	if err != nil {
		t.Fatalf("UpdateUser: %v", err)
	}
	if updated.Role != "auditor" || updated.Status != "suspended" {
		t.Fatalf("unexpected updated user: %+v", updated)
	}
	if svc.AuthenticateToken(devTok).Authenticated {
		t.Fatal("suspended user session should be revoked")
	}

	// Re-activate and reset password.
	if _, err := svc.UpdateUser(dev.ID, "", "active"); err != nil {
		t.Fatalf("reactivate: %v", err)
	}
	if err := svc.ResetUserPassword(dev.ID, "ResetPass999!"); err != nil {
		t.Fatalf("ResetUserPassword: %v", err)
	}
	if _, _, err := svc.Login("dev1", "ResetPass999!", "127.0.0.1", "test"); err != nil {
		t.Fatalf("login after reset failed: %v", err)
	}
}

func TestCleanupExpiredSessionsAndDevices(t *testing.T) {
	svc := newTestAuthService(t)
	_, owner, err := svc.CompleteOnboarding(OnboardingPayload{
		AdminHandle:   "admin",
		AdminPassword: "Password123!",
	}, "127.0.0.1", "test")
	if err != nil {
		t.Fatalf("onboarding: %v", err)
	}
	// Insert an already-expired session and device code.
	if _, err := svc.store.DB().Exec(
		`INSERT INTO web_sessions(id, token_hash, user_id, ip_address, user_agent, created_at, expires_at)
		 VALUES ('ses_old', 'hash_old', ?, '127.0.0.1', 'ua', '2020-01-01T00:00:00Z', '2020-01-02T00:00:00Z')`,
		owner.ID,
	); err != nil {
		t.Fatalf("insert expired session: %v", err)
	}
	if _, err := svc.store.DB().Exec(
		`INSERT INTO device_codes(device_code_hash, user_code, client_name, os, arch, client_version, requested_from, status, created_at, expires_at)
		 VALUES ('dc_old', 'AAAA-BBBB', 'old-pc', 'linux', 'amd64', '0.1.0', '127.0.0.1', 'pending', '2020-01-01T00:00:00Z', '2020-01-02T00:00:00Z')`,
	); err != nil {
		t.Fatalf("insert expired device code: %v", err)
	}

	sRemoved, dRemoved := svc.CleanupExpired()
	if sRemoved != 1 || dRemoved != 1 {
		t.Fatalf("CleanupExpired() = (%d, %d), want (1, 1)", sRemoved, dRemoved)
	}
}
