package auth

import (
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"database/sql"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"net"
	"net/http"
	"strings"
	"time"

	"github.com/l3nnardwlg/hsc/internal/acl"
	"github.com/l3nnardwlg/hsc/internal/hsci"
	"github.com/l3nnardwlg/hsc/internal/metrics"
	"github.com/l3nnardwlg/hsc/internal/storage"
	"golang.org/x/crypto/argon2"
)

const SessionCookieName = "hsc_session"

var (
	ErrInvalidCredentials  = errors.New("invalid credentials")
	ErrUnauthorized        = errors.New("authentication required")
	ErrForbidden           = errors.New("insufficient permissions")
	ErrAlreadyInitialized  = errors.New("instance onboarding has already been completed")
	ErrInvalidRegKey       = errors.New("invalid, expired, or revoked registration key")
)

// AccessUser matches the Web Console's `AccessUser` schema.
type AccessUser struct {
	ID                  string   `json:"id"`
	DisplayName         string   `json:"displayName"`
	Handle              string   `json:"handle"`
	Email               string   `json:"email"`
	Role                string   `json:"role"`
	Groups              []string `json:"groups"`
	ActiveClients       int      `json:"activeClients"`
	LastAuthenticatedAt string   `json:"lastAuthenticatedAt"`
	Status              string   `json:"status"`
}

// AccessGroup matches `AccessGroup`.
type AccessGroup struct {
	ID          string                    `json:"id"`
	Name        string                    `json:"name"`
	Description string                    `json:"description"`
	MemberCount int                       `json:"memberCount"`
	Scopes      []storage.ScopePermission `json:"scopes"`
}

// ServiceAccountView matches `ServiceAccount`.
type ServiceAccountView struct {
	ID         string                    `json:"id"`
	Name       string                    `json:"name"`
	Principal  string                    `json:"principal"`
	Purpose    string                    `json:"purpose"`
	CreatedBy  string                    `json:"createdBy"`
	CreatedAt  string                    `json:"createdAt"`
	LastUsedAt *string                   `json:"lastUsedAt"`
	Scopes     []storage.ScopePermission `json:"scopes"`
	Active     bool                      `json:"active"`
}

// AgentIdentityPolicy matches `AgentIdentityPolicy`.
type AgentIdentityPolicy struct {
	ID                                string   `json:"id"`
	IdentityPrefix                    string   `json:"identityPrefix"`
	Description                       string   `json:"description"`
	RequireParentClientAuth           bool     `json:"requireParentClientAuth"`
	DefaultPermissionMode             string   `json:"defaultPermissionMode"`
	RequiresHumanApprovalForCanonical bool     `json:"requiresHumanApprovalForCanonical"`
	AllowedHouses                     []string `json:"allowedHouses"`
}

// RegistrationKeyView matches `RegistrationKey`.
type RegistrationKeyView struct {
	ID                  string   `json:"id"`
	Label               string   `json:"label"`
	KeyPreview          string   `json:"keyPreview"`
	Reusable            bool     `json:"reusable"`
	Ephemeral           bool     `json:"ephemeral"`
	PreAuthorizedScopes []string `json:"preAuthorizedScopes"`
	UsedCount           int      `json:"usedCount"`
	CreatedAt           string   `json:"createdAt"`
	ExpiresAt           string   `json:"expiresAt"`
	Revoked             bool     `json:"revoked"`
}

// APITokenView matches `ApiToken`.
type APITokenView struct {
	ID          string                    `json:"id"`
	Name        string                    `json:"name"`
	TokenPrefix string                    `json:"tokenPrefix"`
	Owner       string                    `json:"owner"`
	Scopes      []storage.ScopePermission `json:"scopes"`
	CreatedAt   string                    `json:"createdAt"`
	LastUsedAt  *string                   `json:"lastUsedAt"`
	ExpiresAt   *string                   `json:"expiresAt"`
}

// ResourcePermissionRule matches `ResourcePermissionRule`.
type ResourcePermissionRule struct {
	ID          string `json:"id"`
	TargetType  string `json:"targetType"` // house, stack
	HouseAlias  string `json:"houseAlias"`
	StackAlias  string `json:"stackAlias,omitempty"`
	HSCIPattern string `json:"hsciPattern"`
	SubjectType string `json:"subjectType"`
	SubjectName string `json:"subjectName"`
	Access      string `json:"access"`
	UpdatedAt   string `json:"updatedAt"`
}

// AuditLogEntry matches `AuditLogEntry`.
type AuditLogEntry struct {
	ID        string `json:"id"`
	Timestamp string `json:"timestamp"`
	Actor     string `json:"actor"`
	Action    string `json:"action"`
	Target    string `json:"target"`
	IPAddress string `json:"ipAddress"`
	Outcome   string `json:"outcome"`
	Detail    string `json:"detail"`
}

// Service manages authentication, Argon2id credentials, sessions, keys, clients, agents, and audit logging.
type Service struct {
	store      *storage.Store
	acl        *acl.Evaluator
	metrics    *metrics.Registry
	sessionTTL time.Duration

	// DeviceCodeInterval is the minimum gap between device-code polls (RFC 8628 "interval").
	DeviceCodeInterval time.Duration
}

func NewService(store *storage.Store, evaluator *acl.Evaluator, m *metrics.Registry, sessionTTLHours int) *Service {
	if sessionTTLHours <= 0 {
		sessionTTLHours = 24
	}
	return &Service{
		store:      store,
		acl:        evaluator,
		metrics:    m,
		sessionTTL: time.Duration(sessionTTLHours) * time.Hour,

		DeviceCodeInterval: defaultDeviceInterval,
	}
}

// HashPassword encodes a plaintext password using Argon2id (64 MiB memory, 2 iterations, 4 threads).
func HashPassword(password string) (string, error) {
	if len(password) < 8 {
		return "", errors.New("password must be at least 8 characters")
	}
	var salt [16]byte
	if _, err := rand.Read(salt[:]); err != nil {
		return "", err
	}
	key := argon2.IDKey([]byte(password), salt[:], 2, 64*1024, 4, 32)
	return fmt.Sprintf(
		"$argon2id$v=19$m=65536,t=2,p=4$%s$%s",
		base64.RawStdEncoding.EncodeToString(salt[:]),
		base64.RawStdEncoding.EncodeToString(key),
	), nil
}

// VerifyPassword performs constant-time Argon2id password verification.
func VerifyPassword(password, encoded string) bool {
	parts := strings.Split(encoded, "$")
	if len(parts) != 6 || parts[1] != "argon2id" {
		return false
	}
	salt, err := base64.RawStdEncoding.DecodeString(parts[4])
	if err != nil {
		return false
	}
	expected, err := base64.RawStdEncoding.DecodeString(parts[5])
	if err != nil {
		return false
	}
	computed := argon2.IDKey([]byte(password), salt, 2, 64*1024, 4, uint32(len(expected)))
	return subtle.ConstantTimeCompare(computed, expected) == 1
}

func hashToken(raw string) string {
	sum := sha256.Sum256([]byte(raw))
	return hex.EncodeToString(sum[:])
}

func randomHex(nBytes int) string {
	b := make([]byte, nBytes)
	_, _ = rand.Read(b)
	return hex.EncodeToString(b)
}

func nowISO() string {
	return time.Now().UTC().Format(time.RFC3339Nano)
}

// OnboardingRequired reports true when no administrator user exists yet.
func (s *Service) OnboardingRequired() bool {
	var count int
	_ = s.store.DB().QueryRow(`SELECT COUNT(1) FROM users`).Scan(&count)
	return count == 0
}

// OnboardingPayload contains first-run setup inputs.
type OnboardingPayload struct {
	InstanceName          string `json:"instanceName"`
	AdminDisplayName      string `json:"adminDisplayName"`
	AdminHandle           string `json:"adminHandle"`
	AdminEmail            string `json:"adminEmail"`
	AdminPassword         string `json:"adminPassword"`
	FirstHouseAlias       string `json:"firstHouseAlias"`
	FirstHouseDescription string `json:"firstHouseDescription"`
	FirstStackAlias       string `json:"firstStackAlias"`
}

// CompleteOnboarding initializes the primary `owner` administrator, default groups/policies, first House, and web session.
func (s *Service) CompleteOnboarding(in OnboardingPayload, ip, ua string) (sessionToken string, user AccessUser, err error) {
	if !s.OnboardingRequired() {
		return "", AccessUser{}, ErrAlreadyInitialized
	}

	handle := strings.ToLower(strings.TrimSpace(in.AdminHandle))
	if handle == "" {
		handle = "admin"
	}
	displayName := strings.TrimSpace(in.AdminDisplayName)
	if displayName == "" {
		displayName = handle
	}
	email := strings.TrimSpace(in.AdminEmail)
	if email == "" {
		email = handle + "@hsc.local"
	}
	pass := in.AdminPassword
	if pass == "" {
		return "", AccessUser{}, errors.New("administrator password is required (min 8 characters)")
	}
	passHash, err := HashPassword(pass)
	if err != nil {
		return "", AccessUser{}, err
	}

	now := nowISO()
	userID := "usr_" + randomHex(6)
	rawSession := "hsc_ses_" + randomHex(24)
	sesHash := hashToken(rawSession)
	expires := time.Now().UTC().Add(s.sessionTTL).Format(time.RFC3339Nano)

	err = s.store.WithWriteLock(func(tx *sql.Tx) error {
		var existing int
		if err := tx.QueryRow(`SELECT COUNT(1) FROM users`).Scan(&existing); err != nil {
			return err
		}
		if existing > 0 {
			return ErrAlreadyInitialized
		}

		if strings.TrimSpace(in.InstanceName) != "" {
			_, _ = tx.Exec(
				`INSERT INTO instance_settings(key, value, updated_at) VALUES ('instance_name', ?, ?)
				 ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
				strings.TrimSpace(in.InstanceName), now,
			)
		}

		if _, err := tx.Exec(
			`INSERT INTO users(id, display_name, handle, email, password_hash, role, status, last_authenticated_at, created_at)
			 VALUES (?, ?, ?, ?, ?, 'owner', 'active', ?, ?)`,
			userID, displayName, handle, email, passHash, now, now,
		); err != nil {
			return err
		}

		grpID := "grp_architects"
		_, _ = tx.Exec(`INSERT OR IGNORE INTO groups(id, name, description, created_at) VALUES (?, 'core-architects', 'Full administrative access across Houses and Stacks', ?)`, grpID, now)
		_, _ = tx.Exec(`INSERT OR IGNORE INTO group_members(group_id, user_id) VALUES (?, ?)`, grpID, userID)

		_, _ = tx.Exec(
			`INSERT OR IGNORE INTO agent_identity_policies(id, identity_prefix, description, require_parent_client_auth, default_permission_mode, requires_human_approval, allowed_houses_json)
			 VALUES ('agp_default', 'agent:*', 'Workstation and server agents inherit parent client scope ceilings', 1, 'propose-write', 1, '["*"]')`,
		)

		_, err := tx.Exec(
			`INSERT INTO web_sessions(id, token_hash, user_id, ip_address, user_agent, created_at, expires_at)
			 VALUES (?, ?, ?, ?, ?, ?, ?)`,
			"ses_"+randomHex(6), sesHash, userID, ip, ua, now, expires,
		)
		return err
	})
	if err != nil {
		return "", AccessUser{}, err
	}

	s.RecordAudit(handle, "onboarding.complete", "instance", ip, "allowed", "Initialized primary owner administrator")

	if strings.TrimSpace(in.FirstHouseAlias) != "" {
		stack := strings.TrimSpace(in.FirstStackAlias)
		if stack == "" {
			stack = "Core.v1"
		}
		_, hErr := s.store.CreateHouse(storage.CreateHouseInput{
			Alias:             in.FirstHouseAlias,
			Description:       in.FirstHouseDescription,
			InitialStackAlias: stack,
			Actor: storage.AuthorAttribution{
				ID:          userID,
				DisplayName: displayName,
				Handle:      handle,
				Kind:        "human",
			},
		})
		if hErr != nil {
			return "", AccessUser{}, hErr
		}
	}

	user = AccessUser{
		ID:                  userID,
		DisplayName:         displayName,
		Handle:              handle,
		Email:               email,
		Role:                "owner",
		Groups:              []string{"core-architects"},
		LastAuthenticatedAt: now,
		Status:              "active",
	}
	return rawSession, user, nil
}

// Login authenticates a user by handle or email and password, returning a new web session token.
func (s *Service) Login(identifier, password, ip, ua string) (string, AccessUser, error) {
	ident := strings.ToLower(strings.TrimSpace(identifier))
	var u AccessUser
	var passHash string
	err := s.store.DB().QueryRow(
		`SELECT id, display_name, handle, email, password_hash, role, status, last_authenticated_at
		 FROM users WHERE LOWER(handle) = ? OR LOWER(email) = ?`,
		ident, ident,
	).Scan(&u.ID, &u.DisplayName, &u.Handle, &u.Email, &passHash, &u.Role, &u.Status, &u.LastAuthenticatedAt)
	if err != nil || u.Status != "active" || !VerifyPassword(password, passHash) {
		s.metrics.IncAuthFailures()
		s.RecordAudit(ident, "auth.login", "console", ip, "denied", "Invalid handle/email or password")
		return "", AccessUser{}, ErrInvalidCredentials
	}

	now := nowISO()
	rawSession := "hsc_ses_" + randomHex(24)
	sesHash := hashToken(rawSession)
	expires := time.Now().UTC().Add(s.sessionTTL).Format(time.RFC3339Nano)

	err = s.store.WithWriteLock(func(tx *sql.Tx) error {
		_, _ = tx.Exec(`UPDATE users SET last_authenticated_at = ? WHERE id = ?`, now, u.ID)
		_, e := tx.Exec(
			`INSERT INTO web_sessions(id, token_hash, user_id, ip_address, user_agent, created_at, expires_at)
			 VALUES (?, ?, ?, ?, ?, ?, ?)`,
			"ses_"+randomHex(6), sesHash, u.ID, ip, ua, now, expires,
		)
		return e
	})
	if err != nil {
		return "", AccessUser{}, err
	}

	u.LastAuthenticatedAt = now
	u.Groups = s.userGroups(u.ID)
	s.RecordAudit(u.Handle, "auth.login", "console", ip, "allowed", "Web session established")
	return rawSession, u, nil
}

// Logout invalidates an active web session token.
func (s *Service) Logout(rawToken string) {
	if rawToken == "" {
		return
	}
	h := hashToken(rawToken)
	_ = s.store.WithWriteLock(func(tx *sql.Tx) error {
		_, err := tx.Exec(`DELETE FROM web_sessions WHERE token_hash = ?`, h)
		return err
	})
}

// AuthenticateRequest resolves a Principal from session cookie, Bearer token, or `?token=` query parameter,
// plus optional `X-HSC-Agent-ID`, `X-HSC-Agent-Name`, `X-HSC-Agent-Model`, and `X-HSC-Client-Hash` attribution headers.
func (s *Service) AuthenticateRequest(r *http.Request) acl.Principal {
	rawToken := extractToken(r)
	if rawToken == "" {
		return acl.Principal{Authenticated: false}
	}
	p := s.AuthenticateToken(rawToken)
	if !p.Authenticated {
		return p
	}

	if agName := strings.TrimSpace(r.Header.Get("X-HSC-Agent-Name")); agName != "" {
		p.AgentName = agName
		p.AgentID = strings.TrimSpace(r.Header.Get("X-HSC-Agent-ID"))
		p.AgentModel = strings.TrimSpace(r.Header.Get("X-HSC-Agent-Model"))
	}
	if ch := strings.TrimSpace(r.Header.Get("X-HSC-Client-Hash")); ch != "" && p.ClientHash == "" {
		p.ClientHash = ch
	}
	return p
}

// AuthenticateToken validates a web session, API token (`hsc_pat_`), client token (`hsc_cli_`), or service account token (`hsc_sa_`).
func (s *Service) AuthenticateToken(rawToken string) acl.Principal {
	th := hashToken(rawToken)
	now := nowISO()

	// 1. Web Session
	if strings.HasPrefix(rawToken, "hsc_ses_") {
		var uID, dName, handle, role, status, exp string
		err := s.store.DB().QueryRow(
			`SELECT u.id, u.display_name, u.handle, u.role, u.status, ws.expires_at
			 FROM web_sessions ws JOIN users u ON u.id = ws.user_id
			 WHERE ws.token_hash = ?`, th,
		).Scan(&uID, &dName, &handle, &role, &status, &exp)
		if err == nil && status == "active" && exp > now {
			return acl.Principal{
				Authenticated: true,
				Kind:          "user",
				ID:            uID,
				Handle:        handle,
				DisplayName:   dName,
				Role:          role,
				Groups:        s.userGroups(uID),
				ClientHash:    "console",
				ClientName:    "web-console",
			}
		}
		return acl.Principal{Authenticated: false}
	}

	// 2. Personal / Automation API Token
	if strings.HasPrefix(rawToken, "hsc_pat_") {
		var id, ownerHandle, scopesRaw string
		var exp sql.NullString
		var revoked int
		err := s.store.DB().QueryRow(
			`SELECT id, owner_handle, scopes_json, expires_at, revoked FROM api_tokens WHERE token_hash = ?`, th,
		).Scan(&id, &ownerHandle, &scopesRaw, &exp, &revoked)
		if err == nil && revoked == 0 && (!exp.Valid || exp.String == "" || exp.String > now) {
			var scopes []storage.ScopePermission
			_ = json.Unmarshal([]byte(scopesRaw), &scopes)
			var uID, dName, role string
			_ = s.store.DB().QueryRow(`SELECT id, display_name, role FROM users WHERE handle = ?`, ownerHandle).Scan(&uID, &dName, &role)
			_ = s.store.WithWriteLock(func(tx *sql.Tx) error {
				_, e := tx.Exec(`UPDATE api_tokens SET last_used_at = ? WHERE id = ?`, now, id)
				return e
			})
			return acl.Principal{
				Authenticated: true,
				Kind:          "token",
				ID:            uID,
				Handle:        ownerHandle,
				DisplayName:   dName,
				Role:          role,
				Groups:        s.userGroups(uID),
				ScopeCeilings: scopes,
			}
		}
		return acl.Principal{Authenticated: false}
	}

	// 3. Registered HSC Client Token
	if strings.HasPrefix(rawToken, "hsc_cli_") {
		var cID, cHash, cName, ident, scopesRaw string
		var exp sql.NullString
		err := s.store.DB().QueryRow(
			`SELECT id, client_hash, name, identity, permissions_json, key_expires_at FROM clients WHERE token_hash = ?`, th,
		).Scan(&cID, &cHash, &cName, &ident, &scopesRaw, &exp)
		if err == nil && (!exp.Valid || exp.String == "" || exp.String > now) {
			var scopes []storage.ScopePermission
			_ = json.Unmarshal([]byte(scopesRaw), &scopes)
			return acl.Principal{
				Authenticated: true,
				Kind:          "client",
				ID:            cID,
				Handle:        ident,
				DisplayName:   cName,
				ClientID:      cID,
				ClientHash:    cHash,
				ClientName:    cName,
				ScopeCeilings: scopes,
			}
		}
		return acl.Principal{Authenticated: false}
	}

	// 4. Service Account Token
	if strings.HasPrefix(rawToken, "hsc_sa_") {
		var id, name, principal string
		var active int
		err := s.store.DB().QueryRow(
			`SELECT id, name, principal, active FROM service_accounts WHERE token_hash = ?`, th,
		).Scan(&id, &name, &principal, &active)
		if err == nil && active != 0 {
			_ = s.store.WithWriteLock(func(tx *sql.Tx) error {
				_, e := tx.Exec(`UPDATE service_accounts SET last_used_at = ? WHERE id = ?`, now, id)
				return e
			})
			return acl.Principal{
				Authenticated: true,
				Kind:          "service-account",
				ID:            id,
				Handle:        principal,
				DisplayName:   name,
			}
		}
	}

	return acl.Principal{Authenticated: false}
}

func extractToken(r *http.Request) string {
	if authz := strings.TrimSpace(r.Header.Get("Authorization")); strings.HasPrefix(strings.ToLower(authz), "bearer ") {
		return strings.TrimSpace(authz[7:])
	}
	if c, err := r.Cookie(SessionCookieName); err == nil && c.Value != "" {
		return strings.TrimSpace(c.Value)
	}
	if qt := strings.TrimSpace(r.URL.Query().Get("token")); qt != "" {
		return qt
	}
	return ""
}

func (s *Service) userGroups(userID string) []string {
	rows, err := s.store.DB().Query(
		`SELECT g.name FROM groups g JOIN group_members gm ON gm.group_id = g.id WHERE gm.user_id = ? ORDER BY g.name ASC`,
		userID,
	)
	if err != nil {
		return []string{}
	}
	defer rows.Close()
	out := []string{}
	for rows.Next() {
		var n string
		if rows.Scan(&n) == nil {
			out = append(out, n)
		}
	}
	return out
}

// CreateUser creates a local user account (`owner`, `admin`, `member`, or `auditor`).
func (s *Service) CreateUser(displayName, handle, email, password, role string, groups []string) (AccessUser, error) {
	h := strings.ToLower(strings.TrimSpace(handle))
	if h == "" {
		return AccessUser{}, errors.New("user handle is required")
	}
	em := strings.ToLower(strings.TrimSpace(email))
	if em == "" {
		em = h + "@hsc.local"
	}
	if role != "owner" && role != "admin" && role != "member" && role != "auditor" {
		role = "member"
	}
	ph, err := HashPassword(password)
	if err != nil {
		return AccessUser{}, err
	}
	now := nowISO()
	uid := "usr_" + randomHex(6)
	dn := strings.TrimSpace(displayName)
	if dn == "" {
		dn = h
	}

	err = s.store.WithWriteLock(func(tx *sql.Tx) error {
		if _, err := tx.Exec(
			`INSERT INTO users(id, display_name, handle, email, password_hash, role, status, last_authenticated_at, created_at)
			 VALUES (?, ?, ?, ?, ?, ?, 'active', ?, ?)`,
			uid, dn, h, em, ph, role, now, now,
		); err != nil {
			return err
		}
		for _, gName := range groups {
			gn := strings.TrimSpace(gName)
			if gn == "" {
				continue
			}
			var gid string
			err := tx.QueryRow(`SELECT id FROM groups WHERE name = ?`, gn).Scan(&gid)
			if errors.Is(err, sql.ErrNoRows) {
				gid = "grp_" + randomHex(5)
				_, _ = tx.Exec(`INSERT INTO groups(id, name, description, created_at) VALUES (?, ?, '', ?)`, gid, gn, now)
			}
			if gid != "" {
				_, _ = tx.Exec(`INSERT OR IGNORE INTO group_members(group_id, user_id) VALUES (?, ?)`, gid, uid)
			}
		}
		return nil
	})
	if err != nil {
		return AccessUser{}, err
	}

	return AccessUser{
		ID:                  uid,
		DisplayName:         dn,
		Handle:              h,
		Email:               em,
		Role:                role,
		Groups:              s.userGroups(uid),
		LastAuthenticatedAt: now,
		Status:              "active",
	}, nil
}

// ValidatePassword enforces minimum password strength for local accounts.
func ValidatePassword(password string) error {
	if len(strings.TrimSpace(password)) < 8 {
		return errors.New("password must be at least 8 characters")
	}
	return nil
}

// ChangePassword verifies currentPassword, updates the user's password hash, and revokes all other web sessions.
func (s *Service) ChangePassword(userID, currentPassword, newPassword, keepSessionToken string) error {
	if err := ValidatePassword(newPassword); err != nil {
		return err
	}
	var currentHash string
	if err := s.store.DB().QueryRow(`SELECT password_hash FROM users WHERE id = ?`, userID).Scan(&currentHash); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return ErrInvalidCredentials
		}
		return err
	}
	if !VerifyPassword(currentPassword, currentHash) {
		return ErrInvalidCredentials
	}
	newHash, err := HashPassword(newPassword)
	if err != nil {
		return err
	}
	keepHash := ""
	if strings.TrimSpace(keepSessionToken) != "" {
		keepHash = hashToken(keepSessionToken)
	}
	return s.store.WithWriteLock(func(tx *sql.Tx) error {
		if _, err := tx.Exec(`UPDATE users SET password_hash = ? WHERE id = ?`, newHash, userID); err != nil {
			return err
		}
		if keepHash != "" {
			_, err = tx.Exec(`DELETE FROM web_sessions WHERE user_id = ? AND token_hash != ?`, userID, keepHash)
		} else {
			_, err = tx.Exec(`DELETE FROM web_sessions WHERE user_id = ?`, userID)
		}
		return err
	})
}

// UpdateUser updates a user's role and/or status (`active`, `suspended`). Suspending a user revokes active web sessions.
func (s *Service) UpdateUser(userID, role, status string) (AccessUser, error) {
	if role != "" && role != "owner" && role != "admin" && role != "member" && role != "auditor" {
		return AccessUser{}, fmt.Errorf("invalid role %q", role)
	}
	if status != "" && status != "active" && status != "suspended" {
		return AccessUser{}, fmt.Errorf("invalid status %q", status)
	}

	err := s.store.WithWriteLock(func(tx *sql.Tx) error {
		var curRole, curStatus string
		if err := tx.QueryRow(`SELECT role, status FROM users WHERE id = ?`, userID).Scan(&curRole, &curStatus); err != nil {
			if errors.Is(err, sql.ErrNoRows) {
				return storage.ErrNotFound
			}
			return err
		}
		if role == "" {
			role = curRole
		}
		if status == "" {
			status = curStatus
		}
		if _, err := tx.Exec(`UPDATE users SET role = ?, status = ? WHERE id = ?`, role, status, userID); err != nil {
			return err
		}
		if status == "suspended" {
			_, _ = tx.Exec(`DELETE FROM web_sessions WHERE user_id = ?`, userID)
		}
		return nil
	})
	if err != nil {
		return AccessUser{}, err
	}

	var u AccessUser
	if err := s.store.DB().QueryRow(
		`SELECT id, display_name, handle, email, role, status, COALESCE(last_authenticated_at, created_at) FROM users WHERE id = ?`,
		userID,
	).Scan(&u.ID, &u.DisplayName, &u.Handle, &u.Email, &u.Role, &u.Status, &u.LastAuthenticatedAt); err != nil {
		return AccessUser{}, err
	}
	u.Groups = s.userGroups(u.ID)
	return u, nil
}

// ResetUserPassword allows an instance administrator to set a new password for a user and revoke their sessions.
func (s *Service) ResetUserPassword(userID, newPassword string) error {
	if err := ValidatePassword(newPassword); err != nil {
		return err
	}
	newHash, err := HashPassword(newPassword)
	if err != nil {
		return err
	}
	return s.store.WithWriteLock(func(tx *sql.Tx) error {
		res, err := tx.Exec(`UPDATE users SET password_hash = ? WHERE id = ?`, newHash, userID)
		if err != nil {
			return err
		}
		if n, _ := res.RowsAffected(); n == 0 {
			return storage.ErrNotFound
		}
		_, err = tx.Exec(`DELETE FROM web_sessions WHERE user_id = ?`, userID)
		return err
	})
}

// CleanupExpired deletes expired web sessions and expired device authorization codes.
func (s *Service) CleanupExpired() (sessionsRemoved, devicesRemoved int64) {
	now := nowISO()
	_ = s.store.WithWriteLock(func(tx *sql.Tx) error {
		if res, err := tx.Exec(`DELETE FROM web_sessions WHERE expires_at < ?`, now); err == nil {
			sessionsRemoved, _ = res.RowsAffected()
		}
		if res, err := tx.Exec(`DELETE FROM device_codes WHERE expires_at < ?`, now); err == nil {
			devicesRemoved, _ = res.RowsAffected()
		}
		return nil
	})
	return sessionsRemoved, devicesRemoved
}

// CreateRegistrationKey issues a new client registration key, returning its metadata and one-time plaintext secret.
func (s *Service) CreateRegistrationKey(label string, reusable, ephemeral bool, expiresInDays int, preAuthScopes []string) (RegistrationKeyView, string, error) {
	if expiresInDays <= 0 {
		expiresInDays = 30
	}
	if len(preAuthScopes) == 0 {
		preAuthScopes = []string{"/H{*}/*:read-write"}
	}
	secretHex := randomHex(16)
	plain := "hsc-regkey-" + secretHex
	preview := fmt.Sprintf("hsc-regkey-%s••••••%s", secretHex[:4], secretHex[len(secretHex)-4:])
	kh := hashToken(plain)
	now := time.Now().UTC()
	exp := now.Add(time.Duration(expiresInDays) * 24 * time.Hour)
	id := "rk_" + randomHex(6)
	lbl := strings.TrimSpace(label)
	if lbl == "" {
		lbl = "client-key"
	}
	sb, _ := json.Marshal(preAuthScopes)

	err := s.store.WithWriteLock(func(tx *sql.Tx) error {
		_, e := tx.Exec(
			`INSERT INTO registration_keys(id, label, key_preview, key_hash, reusable, ephemeral, scopes_json, used_count, created_at, expires_at, revoked)
			 VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?, 0)`,
			id, lbl, preview, kh, boolToInt(reusable), boolToInt(ephemeral), string(sb),
			now.Format(time.RFC3339Nano), exp.Format(time.RFC3339Nano),
		)
		return e
	})
	if err != nil {
		return RegistrationKeyView{}, "", err
	}

	return RegistrationKeyView{
		ID:                  id,
		Label:               lbl,
		KeyPreview:          preview,
		Reusable:            reusable,
		Ephemeral:           ephemeral,
		PreAuthorizedScopes: preAuthScopes,
		UsedCount:           0,
		CreatedAt:           now.Format(time.RFC3339Nano),
		ExpiresAt:           exp.Format(time.RFC3339Nano),
		Revoked:             false,
	}, plain, nil
}

func (s *Service) RevokeRegistrationKey(id string) error {
	return s.store.WithWriteLock(func(tx *sql.Tx) error {
		_, err := tx.Exec(`UPDATE registration_keys SET revoked = 1 WHERE id = ?`, id)
		return err
	})
}

// CreateAPIToken creates a scoped personal/automation API token (`hsc_pat_...`).
func (s *Service) CreateAPIToken(name, ownerHandle string, scopes []storage.ScopePermission, expiresInDays int) (APITokenView, string, error) {
	if len(scopes) == 0 {
		scopes = []storage.ScopePermission{{Scope: "/H{*}/*", Access: "read"}}
	}
	sec := randomHex(18)
	plain := "hsc_pat_" + sec
	prefix := "hsc_pat_" + sec[:4] + "••••"
	th := hashToken(plain)
	now := time.Now().UTC()
	var expPtr *string
	if expiresInDays > 0 {
		es := now.Add(time.Duration(expiresInDays) * 24 * time.Hour).Format(time.RFC3339Nano)
		expPtr = &es
	}
	id := "tok_" + randomHex(6)
	nm := strings.TrimSpace(name)
	if nm == "" {
		nm = "api-token"
	}
	sb, _ := json.Marshal(scopes)

	err := s.store.WithWriteLock(func(tx *sql.Tx) error {
		_, e := tx.Exec(
			`INSERT INTO api_tokens(id, name, token_prefix, token_hash, owner_handle, scopes_json, created_at, expires_at, revoked)
			 VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0)`,
			id, nm, prefix, th, ownerHandle, string(sb), now.Format(time.RFC3339Nano), expPtr,
		)
		return e
	})
	if err != nil {
		return APITokenView{}, "", err
	}
	return APITokenView{
		ID:          id,
		Name:        nm,
		TokenPrefix: prefix,
		Owner:       ownerHandle,
		Scopes:      scopes,
		CreatedAt:   now.Format(time.RFC3339Nano),
		ExpiresAt:   expPtr,
	}, plain, nil
}

func (s *Service) RevokeAPIToken(id string) error {
	return s.store.WithWriteLock(func(tx *sql.Tx) error {
		_, err := tx.Exec(`DELETE FROM api_tokens WHERE id = ?`, id)
		return err
	})
}

// CreateACLRule creates or updates a House or Stack permission rule.
func (s *Service) CreateACLRule(targetType, houseAlias, stackAlias, subjectType, subjectName, access string) (ResourcePermissionRule, error) {
	house := "*"
	if houseAlias != "*" {
		var err error
		house, err = hsci.ValidateHouseAlias(houseAlias, false)
		if err != nil {
			return ResourcePermissionRule{}, err
		}
	}
	st := strings.TrimSpace(stackAlias)
	if targetType != "stack" {
		targetType = "house"
		st = ""
	} else if st == "" {
		return ResourcePermissionRule{}, errors.New("stackAlias is required for stack permission rules")
	}

	if acl.ParseLevel(access) == acl.LevelNone {
		return ResourcePermissionRule{}, errors.New("invalid access level")
	}

	pattern := fmt.Sprintf("/H{%s}/*", house)
	if targetType == "stack" {
		pattern = fmt.Sprintf("/H{%s}/S{%s}", house, st)
	}
	id := "acl_" + randomHex(6)
	now := nowISO()

	err := s.store.WithWriteLock(func(tx *sql.Tx) error {
		_, e := tx.Exec(
			`INSERT INTO acl_rules(id, target_type, house_alias, stack_alias, hsci_pattern, subject_type, subject_name, access, updated_at)
			 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
			id, targetType, house, st, pattern, subjectType, strings.TrimSpace(subjectName), access, now,
		)
		return e
	})
	if err != nil {
		return ResourcePermissionRule{}, err
	}
	return ResourcePermissionRule{
		ID:          id,
		TargetType:  targetType,
		HouseAlias:  house,
		StackAlias:  st,
		HSCIPattern: pattern,
		SubjectType: subjectType,
		SubjectName: strings.TrimSpace(subjectName),
		Access:      access,
		UpdatedAt:   now,
	}, nil
}

func (s *Service) DeleteACLRule(id string) error {
	return s.store.WithWriteLock(func(tx *sql.Tx) error {
		_, err := tx.Exec(`DELETE FROM acl_rules WHERE id = ?`, id)
		return err
	})
}

// ClientRegistrationInput describes a client pairing request (`hsc connect`).
type ClientRegistrationInput struct {
	RegistrationKey string `json:"registrationKey"`
	Name            string `json:"name"`
	Kind            string `json:"kind"`
	OS              string `json:"os"`
	Arch            string `json:"arch"`
	ClientVersion   string `json:"clientVersion"`
	Identity        string `json:"identity"`
	EndpointAddress string `json:"endpointAddress"`
}

// RegisterClient registers a new HSC client using either a pre-authorized registration key or an authenticated admin/user principal.
func (s *Service) RegisterClient(in ClientRegistrationInput, caller acl.Principal) (storage.HscClient, string, error) {
	now := nowISO()
	var scopes []storage.ScopePermission
	var ephemeral bool
	var expPtr *string
	identity := strings.TrimSpace(in.Identity)

	if strings.TrimSpace(in.RegistrationKey) != "" {
		kh := hashToken(strings.TrimSpace(in.RegistrationKey))
		var rkID, scopesRaw, expiresAt string
		var reusableInt, ephemeralInt, usedCount, revoked int
		err := s.store.DB().QueryRow(
			`SELECT id, reusable, ephemeral, scopes_json, used_count, expires_at, revoked FROM registration_keys WHERE key_hash = ?`, kh,
		).Scan(&rkID, &reusableInt, &ephemeralInt, &scopesRaw, &usedCount, &expiresAt, &revoked)
		if err != nil || revoked != 0 || expiresAt <= now || (reusableInt == 0 && usedCount > 0) {
			s.metrics.IncAuthFailures()
			return storage.HscClient{}, "", ErrInvalidRegKey
		}

		var rawScopes []string
		_ = json.Unmarshal([]byte(scopesRaw), &rawScopes)
		for _, rs := range rawScopes {
			parts := strings.SplitN(rs, ":", 2)
			sc := parts[0]
			ac := "read-write"
			if len(parts) == 2 {
				ac = parts[1]
			}
			scopes = append(scopes, storage.ScopePermission{Scope: sc, Access: ac})
		}
		ephemeral = ephemeralInt != 0
		expPtr = &expiresAt
		if identity == "" {
			identity = "key:" + rkID
		}

		_ = s.store.WithWriteLock(func(tx *sql.Tx) error {
			_, e := tx.Exec(`UPDATE registration_keys SET used_count = used_count + 1 WHERE id = ?`, rkID)
			return e
		})
	} else if caller.Authenticated {
		if identity == "" {
			identity = caller.Handle
		}
		if len(caller.ScopeCeilings) > 0 {
			scopes = caller.ScopeCeilings
		} else {
			scopes = []storage.ScopePermission{{Scope: "/H{*}/*", Access: "read-write"}}
		}
	} else {
		return storage.HscClient{}, "", ErrUnauthorized
	}

	clientID := "cli_" + randomHex(6)
	clientHash := randomHex(3) // 6-hex RFC-0001 ClientHash
	rawClientToken := "hsc_cli_" + randomHex(20)
	th := hashToken(rawClientToken)

	name := strings.TrimSpace(in.Name)
	if name == "" {
		name = "hsc-" + clientHash
	}
	kind := strings.TrimSpace(in.Kind)
	if kind == "" {
		kind = "cli"
	}
	osName := strings.TrimSpace(in.OS)
	if osName == "" {
		osName = "Linux"
	}
	arch := strings.TrimSpace(in.Arch)
	if arch == "" {
		arch = "x86_64"
	}
	ver := strings.TrimSpace(in.ClientVersion)
	if ver == "" {
		ver = "0.2.0"
	}
	scopesJSON, _ := json.Marshal(scopes)

	err := s.store.WithWriteLock(func(tx *sql.Tx) error {
		_, e := tx.Exec(
			`INSERT INTO clients(
				id, client_hash, token_hash, name, kind, os, arch, client_version,
				identity, endpoint_address, connection_state, sync_state,
				last_seen_at, registered_at, key_expires_at, ephemeral, permissions_json
			) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'connected', 'synced', ?, ?, ?, ?, ?)`,
			clientID, clientHash, th, name, kind, osName, arch, ver,
			identity, in.EndpointAddress, now, now, expPtr, boolToInt(ephemeral), string(scopesJSON),
		)
		return e
	})
	if err != nil {
		return storage.HscClient{}, "", err
	}

	_ = s.store.RecordActivity(storage.ActivityEvent{
		Type: "client.connected",
		Actor: storage.AuthorAttribution{
			ID:          clientID,
			DisplayName: name,
			Handle:      identity,
			Kind:        "system",
			ClientHash:  clientHash,
		},
		Summary: fmt.Sprintf("Registered HSC client %s (#%s) from %s", name, clientHash, in.EndpointAddress),
	})

	cl := storage.HscClient{
		ID:                  clientID,
		ClientHash:          clientHash,
		Name:                name,
		Kind:                kind,
		OS:                  osName,
		Arch:                arch,
		ClientVersion:       ver,
		Identity:            identity,
		EndpointAddress:     in.EndpointAddress,
		ConnectionState:     "connected",
		SyncState:           "synced",
		LastSeenAt:          now,
		RegisteredAt:        now,
		KeyExpiresAt:        expPtr,
		AssignedPermissions: scopes,
	}
	return cl, rawClientToken, nil
}

// ListClients returns all registered HSC clients with live active agent counts.
func (s *Service) ListClients() ([]storage.HscClient, error) {
	rows, err := s.store.DB().Query(
		`SELECT id, client_hash, name, kind, os, arch, client_version, identity, endpoint_address,
		        connection_state, sync_state, active_house, active_stack, queued_offline_changes,
		        last_sync_latency_ms, last_synced_revision_id, last_seen_at, registered_at, key_expires_at, permissions_json
		 FROM clients ORDER BY connection_state ASC, last_seen_at DESC`,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	clients := []storage.HscClient{}
	for rows.Next() {
		var c storage.HscClient
		var ah, ast, lastRev, keyExp sql.NullString
		var lat sql.NullInt64
		var permsRaw string
		if err := rows.Scan(
			&c.ID, &c.ClientHash, &c.Name, &c.Kind, &c.OS, &c.Arch, &c.ClientVersion, &c.Identity, &c.EndpointAddress,
			&c.ConnectionState, &c.SyncState, &ah, &ast, &c.QueuedOfflineChanges,
			&lat, &lastRev, &c.LastSeenAt, &c.RegisteredAt, &keyExp, &permsRaw,
		); err != nil {
			return nil, err
		}
		if ah.Valid && ast.Valid && ah.String != "" {
			c.ActiveContext = &storage.ClientContext{HouseAlias: ah.String, StackAlias: ast.String}
		}
		if lat.Valid {
			l := int(lat.Int64)
			c.LastSyncLatencyMs = &l
		}
		if lastRev.Valid {
			lr := lastRev.String
			c.LastSyncedRevisionID = &lr
		}
		if keyExp.Valid {
			ke := keyExp.String
			c.KeyExpiresAt = &ke
		}
		_ = json.Unmarshal([]byte(permsRaw), &c.AssignedPermissions)
		if c.AssignedPermissions == nil {
			c.AssignedPermissions = []storage.ScopePermission{}
		}
		_ = s.store.DB().QueryRow(
			`SELECT COUNT(1) FROM agent_sessions WHERE parent_client_id = ? AND connection_state != 'disconnected'`, c.ID,
		).Scan(&c.ConnectedAgentsCount)
		clients = append(clients, c)
	}
	return clients, nil
}

func (s *Service) RenameClient(clientID, newName string) (storage.HscClient, error) {
	trimmed := strings.TrimSpace(newName)
	if trimmed == "" {
		return storage.HscClient{}, errors.New("client name cannot be empty")
	}
	err := s.store.WithWriteLock(func(tx *sql.Tx) error {
		res, err := tx.Exec(`UPDATE clients SET name = ? WHERE id = ?`, trimmed, clientID)
		if err != nil {
			return err
		}
		n, _ := res.RowsAffected()
		if n == 0 {
			return storage.ErrNotFound
		}
		_, _ = tx.Exec(`UPDATE agent_sessions SET parent_client_name = ? WHERE parent_client_id = ?`, trimmed, clientID)
		return nil
	})
	if err != nil {
		return storage.HscClient{}, err
	}
	list, err := s.ListClients()
	if err != nil {
		return storage.HscClient{}, err
	}
	for _, c := range list {
		if c.ID == clientID {
			return c, nil
		}
	}
	return storage.HscClient{}, storage.ErrNotFound
}

func (s *Service) RevokeClient(clientID string) error {
	var name, hash string
	_ = s.store.DB().QueryRow(`SELECT name, client_hash FROM clients WHERE id = ?`, clientID).Scan(&name, &hash)
	err := s.store.WithWriteLock(func(tx *sql.Tx) error {
		_, err := tx.Exec(`DELETE FROM clients WHERE id = ?`, clientID)
		return err
	})
	if err == nil && name != "" {
		_ = s.store.RecordActivity(storage.ActivityEvent{
			Type:    "client.disconnected",
			Actor:   storage.AuthorAttribution{ID: "system", DisplayName: "HSC Access Control", Handle: "system", Kind: "system"},
			Summary: fmt.Sprintf("Revoked HSC client %s (#%s) and terminated sessions", name, hash),
		})
	}
	return err
}

// SetClientConnectionState updates a client's connection/sync state and active House/Stack context.
func (s *Service) SetClientConnectionState(clientID, connState, syncState, houseAlias, stackAlias, endpoint string) {
	now := nowISO()
	_ = s.store.WithWriteLock(func(tx *sql.Tx) error {
		if connState == "disconnected" {
			var ephemeral int
			_ = tx.QueryRow(`SELECT ephemeral FROM clients WHERE id = ?`, clientID).Scan(&ephemeral)
			if ephemeral != 0 {
				_, _ = tx.Exec(`DELETE FROM clients WHERE id = ?`, clientID)
				return nil
			}
			_, _ = tx.Exec(`UPDATE clients SET connection_state = 'disconnected', sync_state = 'idle', last_seen_at = ? WHERE id = ?`, now, clientID)
			_, _ = tx.Exec(`UPDATE agent_sessions SET connection_state = 'disconnected', last_activity_at = ? WHERE parent_client_id = ?`, now, clientID)
			return nil
		}
		_, err := tx.Exec(
			`UPDATE clients SET
				connection_state = ?,
				sync_state = COALESCE(NULLIF(?, ''), sync_state),
				active_house = COALESCE(NULLIF(?, ''), active_house),
				active_stack = COALESCE(NULLIF(?, ''), active_stack),
				endpoint_address = COALESCE(NULLIF(?, ''), endpoint_address),
				last_seen_at = ?
			 WHERE id = ?`,
			connState, syncState, houseAlias, stackAlias, endpoint, now, clientID,
		)
		return err
	})
}

// AgentRegisterInput describes an agent session registration on a parent HSC client.
type AgentRegisterInput struct {
	ID             string   `json:"id"`
	AgentName      string   `json:"agentName"`
	RuntimeRole    string   `json:"runtimeRole"`
	Provider       string   `json:"provider"`
	Model          string   `json:"model"`
	ParentClientID string   `json:"parentClientId"`
	HouseAlias     string   `json:"houseAlias"`
	StackAlias     string   `json:"stackAlias"`
	Subscriptions  []string `json:"subscriptions"`
	PermissionMode string   `json:"permissionMode"`
}

// RegisterOrUpdateAgent upserts a live concurrent agent session (`Package 2.5 & 2.7`).
func (s *Service) RegisterOrUpdateAgent(in AgentRegisterInput) (storage.AgentSession, error) {
	var clientName, clientHash, permsRaw string
	err := s.store.DB().QueryRow(
		`SELECT name, client_hash, permissions_json FROM clients WHERE id = ?`, in.ParentClientID,
	).Scan(&clientName, &clientHash, &permsRaw)
	if err != nil {
		return storage.AgentSession{}, fmt.Errorf("parent client %s not found: %w", in.ParentClientID, err)
	}

	now := nowISO()
	agID := strings.TrimSpace(in.ID)
	if agID == "" {
		agID = "ses_" + randomHex(4) + clientHash[:4]
	}
	name := strings.TrimSpace(in.AgentName)
	if name == "" {
		name = "agent-" + agID[len(agID)-4:]
	}
	role := strings.TrimSpace(in.RuntimeRole)
	if role == "" {
		role = "Knowledge Collaborator"
	}
	house := hsci.NormalizeHouseAlias(in.HouseAlias)
	stack := strings.TrimSpace(in.StackAlias)
	subs := in.Subscriptions
	if len(subs) == 0 && house != "" && stack != "" {
		subs = []string{hsci.FormatStack(house, stack)}
	}
	if subs == nil {
		subs = []string{}
	}
	subsJSON, _ := json.Marshal(subs)
	permMode := in.PermissionMode
	if permMode != "read-only" && permMode != "propose-write" && permMode != "direct-write" {
		permMode = "propose-write"
	}

	var isNew bool
	err = s.store.WithWriteLock(func(tx *sql.Tx) error {
		var exists int
		_ = tx.QueryRow(`SELECT COUNT(1) FROM agent_sessions WHERE id = ?`, agID).Scan(&exists)
		isNew = exists == 0
		_, e := tx.Exec(
			`INSERT INTO agent_sessions(
				id, agent_name, runtime_role, provider, model,
				parent_client_id, parent_client_name, parent_client_hash,
				current_house, current_stack, connection_state, last_activity_at, started_at,
				subscriptions_json, permission_mode, assigned_scopes_json
			) VALUES (?, ?, ?, NULLIF(?, ''), NULLIF(?, ''), ?, ?, ?, NULLIF(?, ''), NULLIF(?, ''), 'active', ?, ?, ?, ?, ?)
			ON CONFLICT(id) DO UPDATE SET
				agent_name = excluded.agent_name,
				runtime_role = excluded.runtime_role,
				provider = COALESCE(excluded.provider, agent_sessions.provider),
				model = COALESCE(excluded.model, agent_sessions.model),
				current_house = COALESCE(excluded.current_house, agent_sessions.current_house),
				current_stack = COALESCE(excluded.current_stack, agent_sessions.current_stack),
				connection_state = 'active',
				last_activity_at = excluded.last_activity_at,
				subscriptions_json = excluded.subscriptions_json`,
			agID, name, role, strings.TrimSpace(in.Provider), strings.TrimSpace(in.Model),
			in.ParentClientID, clientName, clientHash,
			house, stack, now, now, string(subsJSON), permMode, permsRaw,
		)
		return e
	})
	if err != nil {
		return storage.AgentSession{}, err
	}

	if isNew {
		_ = s.store.RecordActivity(storage.ActivityEvent{
			Type: "agent.registered",
			Actor: storage.AuthorAttribution{
				ID:          agID,
				DisplayName: name,
				Handle:      "agent:" + name,
				Kind:        "agent",
				ClientHash:  clientHash,
				ClientName:  clientName,
				Model:       in.Model,
			},
			HouseAlias: house,
			StackAlias: stack,
			Summary:    fmt.Sprintf("Agent %s registered via %s (#%s)", name, clientName, clientHash),
		})
	}

	sessions, err := s.ListAgentSessions()
	if err != nil {
		return storage.AgentSession{}, err
	}
	for _, ses := range sessions {
		if ses.ID == agID {
			return ses, nil
		}
	}
	return storage.AgentSession{}, storage.ErrNotFound
}

// RecordAgentIO increments delivered read, committed write, or conflict counters on an active agent session.
func (s *Service) RecordAgentIO(agentID string, readsDelta, writesDelta, conflictsDelta int, address, syncedRevID string) {
	if agentID == "" {
		return
	}
	now := nowISO()
	_ = s.store.WithWriteLock(func(tx *sql.Tx) error {
		_, err := tx.Exec(
			`UPDATE agent_sessions SET
				reads_delivered = reads_delivered + ?,
				writes_committed = writes_committed + ?,
				conflicts_triggered = conflicts_triggered + ?,
				last_accessed_address = COALESCE(NULLIF(?, ''), last_accessed_address),
				last_synced_revision_id = COALESCE(NULLIF(?, ''), last_synced_revision_id),
				connection_state = 'active',
				last_activity_at = ?
			 WHERE id = ?`,
			readsDelta, writesDelta, conflictsDelta, address, syncedRevID, now, agentID,
		)
		return err
	})
}

// ListAgentSessions returns all tracked agent sessions ordered by activity.
func (s *Service) ListAgentSessions() ([]storage.AgentSession, error) {
	rows, err := s.store.DB().Query(
		`SELECT id, agent_name, runtime_role, provider, model,
		        parent_client_id, parent_client_name, parent_client_hash,
		        current_house, current_stack, connection_state, last_activity_at, started_at,
		        reads_delivered, writes_committed, conflicts_triggered, last_accessed_address,
		        subscriptions_json, last_synced_revision_id, revision_lag, permission_mode, assigned_scopes_json
		 FROM agent_sessions ORDER BY connection_state ASC, last_activity_at DESC`,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := []storage.AgentSession{}
	for rows.Next() {
		var a storage.AgentSession
		var prov, mod, ch, cst, lastAddr, lastRev sql.NullString
		var subsRaw, scopesRaw string
		if err := rows.Scan(
			&a.ID, &a.AgentName, &a.RuntimeRole, &prov, &mod,
			&a.ParentClientID, &a.ParentClientName, &a.ParentClientHash,
			&ch, &cst, &a.ConnectionState, &a.LastActivityAt, &a.StartedAt,
			&a.ReadsDelivered, &a.WritesCommitted, &a.ConflictsTriggered, &lastAddr,
			&subsRaw, &lastRev, &a.RevisionLag, &a.PermissionMode, &scopesRaw,
		); err != nil {
			return nil, err
		}
		if prov.Valid {
			p := prov.String
			a.Provider = &p
		}
		if mod.Valid {
			m := mod.String
			a.Model = &m
		}
		if ch.Valid {
			h := ch.String
			a.CurrentHouse = &h
		}
		if cst.Valid {
			st := cst.String
			a.CurrentStack = &st
		}
		if lastAddr.Valid {
			la := lastAddr.String
			a.LastAccessedAddress = &la
		}
		if lastRev.Valid {
			lr := lastRev.String
			a.LastSyncedRevisionID = &lr
		}
		_ = json.Unmarshal([]byte(subsRaw), &a.Subscriptions)
		_ = json.Unmarshal([]byte(scopesRaw), &a.AssignedScopes)
		if a.Subscriptions == nil {
			a.Subscriptions = []string{}
		}
		if a.AssignedScopes == nil {
			a.AssignedScopes = []storage.ScopePermission{}
		}
		out = append(out, a)
	}
	return out, nil
}

// GetAccessOverview assembles the complete Access & Security state with truthful backend capability flags.
func (s *Service) GetAccessOverview(isAdmin bool) (map[string]interface{}, error) {
	users := []AccessUser{}
	uRows, err := s.store.DB().Query(`SELECT id, display_name, handle, email, role, status, last_authenticated_at FROM users ORDER BY created_at ASC`)
	if err == nil {
		for uRows.Next() {
			var u AccessUser
			if uRows.Scan(&u.ID, &u.DisplayName, &u.Handle, &u.Email, &u.Role, &u.Status, &u.LastAuthenticatedAt) == nil {
				u.Groups = s.userGroups(u.ID)
				_ = s.store.DB().QueryRow(`SELECT COUNT(1) FROM clients WHERE identity = ? AND connection_state = 'connected'`, u.Handle).Scan(&u.ActiveClients)
				users = append(users, u)
			}
		}
		_ = uRows.Close()
	}

	groups := []AccessGroup{}
	gRows, err := s.store.DB().Query(`SELECT id, name, description FROM groups ORDER BY name ASC`)
	if err == nil {
		for gRows.Next() {
			var g AccessGroup
			if gRows.Scan(&g.ID, &g.Name, &g.Description) == nil {
				_ = s.store.DB().QueryRow(`SELECT COUNT(1) FROM group_members WHERE group_id = ?`, g.ID).Scan(&g.MemberCount)
				g.Scopes = []storage.ScopePermission{}
				groups = append(groups, g)
			}
		}
		_ = gRows.Close()
	}

	serviceAccounts := []ServiceAccountView{}
	saRows, err := s.store.DB().Query(`SELECT id, name, principal, purpose, created_by, created_at, last_used_at, active FROM service_accounts ORDER BY created_at DESC`)
	if err == nil {
		for saRows.Next() {
			var sa ServiceAccountView
			var lu sql.NullString
			var act int
			if saRows.Scan(&sa.ID, &sa.Name, &sa.Principal, &sa.Purpose, &sa.CreatedBy, &sa.CreatedAt, &lu, &act) == nil {
				if lu.Valid {
					s := lu.String
					sa.LastUsedAt = &s
				}
				sa.Active = act != 0
				sa.Scopes = []storage.ScopePermission{}
				serviceAccounts = append(serviceAccounts, sa)
			}
		}
		_ = saRows.Close()
	}

	policies := []AgentIdentityPolicy{}
	pRows, err := s.store.DB().Query(`SELECT id, identity_prefix, description, require_parent_client_auth, default_permission_mode, requires_human_approval, allowed_houses_json FROM agent_identity_policies`)
	if err == nil {
		for pRows.Next() {
			var pol AgentIdentityPolicy
			var reqAuth, reqHuman int
			var housesRaw string
			if pRows.Scan(&pol.ID, &pol.IdentityPrefix, &pol.Description, &reqAuth, &pol.DefaultPermissionMode, &reqHuman, &housesRaw) == nil {
				pol.RequireParentClientAuth = reqAuth != 0
				pol.RequiresHumanApprovalForCanonical = reqHuman != 0
				_ = json.Unmarshal([]byte(housesRaw), &pol.AllowedHouses)
				policies = append(policies, pol)
			}
		}
		_ = pRows.Close()
	}

	regKeys := []RegistrationKeyView{}
	rkRows, err := s.store.DB().Query(`SELECT id, label, key_preview, reusable, ephemeral, scopes_json, used_count, created_at, expires_at, revoked FROM registration_keys ORDER BY created_at DESC`)
	if err == nil {
		for rkRows.Next() {
			var rk RegistrationKeyView
			var reu, eph, rev int
			var scRaw string
			if rkRows.Scan(&rk.ID, &rk.Label, &rk.KeyPreview, &reu, &eph, &scRaw, &rk.UsedCount, &rk.CreatedAt, &rk.ExpiresAt, &rev) == nil {
				rk.Reusable = reu != 0
				rk.Ephemeral = eph != 0
				rk.Revoked = rev != 0
				_ = json.Unmarshal([]byte(scRaw), &rk.PreAuthorizedScopes)
				regKeys = append(regKeys, rk)
			}
		}
		_ = rkRows.Close()
	}

	tokens := []APITokenView{}
	tRows, err := s.store.DB().Query(`SELECT id, name, token_prefix, owner_handle, scopes_json, created_at, last_used_at, expires_at FROM api_tokens WHERE revoked = 0 ORDER BY created_at DESC`)
	if err == nil {
		for tRows.Next() {
			var t APITokenView
			var scRaw string
			var lu, ex sql.NullString
			if tRows.Scan(&t.ID, &t.Name, &t.TokenPrefix, &t.Owner, &scRaw, &t.CreatedAt, &lu, &ex) == nil {
				_ = json.Unmarshal([]byte(scRaw), &t.Scopes)
				if lu.Valid {
					s := lu.String
					t.LastUsedAt = &s
				}
				if ex.Valid {
					s := ex.String
					t.ExpiresAt = &s
				}
				tokens = append(tokens, t)
			}
		}
		_ = tRows.Close()
	}

	housePerms := []ResourcePermissionRule{}
	stackPerms := []ResourcePermissionRule{}
	aclRows, err := s.store.DB().Query(`SELECT id, target_type, house_alias, stack_alias, hsci_pattern, subject_type, subject_name, access, updated_at FROM acl_rules ORDER BY updated_at DESC`)
	if err == nil {
		for aclRows.Next() {
			var r ResourcePermissionRule
			if aclRows.Scan(&r.ID, &r.TargetType, &r.HouseAlias, &r.StackAlias, &r.HSCIPattern, &r.SubjectType, &r.SubjectName, &r.Access, &r.UpdatedAt) == nil {
				if r.TargetType == "stack" {
					stackPerms = append(stackPerms, r)
				} else {
					housePerms = append(housePerms, r)
				}
			}
		}
		_ = aclRows.Close()
	}

	auditLogs := s.ListAuditLogs(50)

	var reason string
	if !isAdmin {
		reason = "Only administrators (owner/admin role) can modify users, keys, tokens, and ACL rules."
	}

	return map[string]interface{}{
		"capabilities": map[string]interface{}{
			"usersWrite":            isAdmin,
			"registrationKeysWrite": isAdmin,
			"tokensWrite":           isAdmin,
			"permissionsWrite":      isAdmin,
			"reasonIfReadOnly":      reason,
		},
		"users":            users,
		"groups":           groups,
		"serviceAccounts":  serviceAccounts,
		"agentIdentities":  policies,
		"registrationKeys": regKeys,
		"apiTokens":        tokens,
		"housePermissions": housePerms,
		"stackPermissions": stackPerms,
		"auditLogs":        auditLogs,
	}, nil
}

// RecordAudit writes an entry into the persistent `audit_logs` ledger.
func (s *Service) RecordAudit(actor, action, target, ip, outcome, detail string) {
	if actor == "" {
		actor = "anonymous"
	}
	_ = s.store.WithWriteLock(func(tx *sql.Tx) error {
		_, err := tx.Exec(
			`INSERT INTO audit_logs(id, timestamp, actor, action, target, ip_address, outcome, detail)
			 VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
			"aud_"+randomHex(6), nowISO(), actor, action, target, ClientIPFromAddr(ip), outcome, detail,
		)
		return err
	})
}

func (s *Service) ListAuditLogs(limit int) []AuditLogEntry {
	if limit <= 0 {
		limit = 50
	}
	rows, err := s.store.DB().Query(
		`SELECT id, timestamp, actor, action, target, ip_address, outcome, detail FROM audit_logs ORDER BY seq DESC LIMIT ?`, limit,
	)
	if err != nil {
		return []AuditLogEntry{}
	}
	defer rows.Close()
	out := []AuditLogEntry{}
	for rows.Next() {
		var e AuditLogEntry
		if rows.Scan(&e.ID, &e.Timestamp, &e.Actor, &e.Action, &e.Target, &e.IPAddress, &e.Outcome, &e.Detail) == nil {
			out = append(out, e)
		}
	}
	return out
}

func ClientIPFromAddr(remoteAddr string) string {
	host, _, err := net.SplitHostPort(remoteAddr)
	if err == nil {
		return host
	}
	return remoteAddr
}

func boolToInt(b bool) int {
	if b {
		return 1
	}
	return 0
}
