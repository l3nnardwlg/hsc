package api

import (
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"

	"github.com/l3nnardwlg/hsc/internal/acl"
	"github.com/l3nnardwlg/hsc/internal/auth"
	"github.com/l3nnardwlg/hsc/internal/config"
	"github.com/l3nnardwlg/hsc/internal/hsci"
	"github.com/l3nnardwlg/hsc/internal/metrics"
	"github.com/l3nnardwlg/hsc/internal/revision"
	"github.com/l3nnardwlg/hsc/internal/search"
	"github.com/l3nnardwlg/hsc/internal/storage"
	hscsync "github.com/l3nnardwlg/hsc/internal/sync"
	"github.com/l3nnardwlg/hsc/pkg/protocol"
)

// ServerVersion is overridden at build time via -ldflags -X.
var ServerVersion = "1.0.0-rc.1"

// Handler wires the HSC Core HTTP REST endpoints onto a Go 1.22+ ServeMux.
type Handler struct {
	cfg     config.Config
	store   *storage.Store
	auth    *auth.Service
	acl     *acl.Evaluator
	search  *search.Engine
	syncHub *hscsync.Hub
	metrics *metrics.Registry
}

// Dependencies collects all HSC Core services required by the HTTP API.
type Dependencies struct {
	Config  config.Config
	Store   *storage.Store
	Auth    *auth.Service
	ACL     *acl.Evaluator
	Search  *search.Engine
	SyncHub *hscsync.Hub
	Metrics *metrics.Registry
}

func NewHandler(deps Dependencies) *Handler {
	return &Handler{
		cfg:     deps.Config,
		store:   deps.Store,
		auth:    deps.Auth,
		acl:     deps.ACL,
		search:  deps.Search,
		syncHub: deps.SyncHub,
		metrics: deps.Metrics,
	}
}

// RegisterRoutes mounts all `/healthz`, `/readyz`, `/metrics`, and `/api/v1/*` routes.
func (h *Handler) RegisterRoutes(mux *http.ServeMux) {
	mux.HandleFunc("GET /healthz", h.handleHealthz)
	mux.HandleFunc("GET /readyz", h.handleReadyz)
	mux.Handle("GET /metrics", h.metrics.Handler())
	mux.HandleFunc("GET /api/v1/openapi.json", serveOpenAPI)

	// Instance, Onboarding & Auth
	mux.HandleFunc("GET /api/v1/instance/status", h.handleInstanceStatus)
	mux.HandleFunc("POST /api/v1/onboarding/complete", h.handleCompleteOnboarding)
	mux.HandleFunc("POST /api/v1/auth/login", h.handleLogin)
	mux.HandleFunc("POST /api/v1/auth/logout", h.handleLogout)
	mux.HandleFunc("GET /api/v1/auth/me", h.handleAuthMe)
	mux.HandleFunc("POST /api/v1/auth/password", h.requireAuth(h.handleChangePassword))
	h.registerDeviceRoutes(mux)

	// Search & Brain Sync WebSocket
	mux.HandleFunc("GET /api/v1/search", h.requireAuth(h.handleSearch))
	mux.Handle("GET /api/v1/sync", h.syncHub)

	// Houses, Stacks, Chips, Revisions & Conflicts
	mux.HandleFunc("GET /api/v1/houses", h.requireAuth(h.handleListHouses))
	mux.HandleFunc("POST /api/v1/houses", h.requireAuth(h.handleCreateHouse))
	mux.HandleFunc("GET /api/v1/houses/{house}", h.requireAuth(h.handleGetHouse))
	mux.HandleFunc("PATCH /api/v1/houses/{house}", h.requireAuth(h.handleUpdateHouse))
	mux.HandleFunc("DELETE /api/v1/houses/{house}", h.requireAdmin(h.handleDeleteHouse))
	mux.HandleFunc("GET /api/v1/houses/{house}/export", h.requireAuth(h.handleExportHouse))
	mux.HandleFunc("POST /api/v1/houses/{house}/import", h.requireAuth(h.handleImportHouse))

	mux.HandleFunc("GET /api/v1/houses/{house}/stacks", h.requireAuth(h.handleListStacks))
	mux.HandleFunc("POST /api/v1/houses/{house}/stacks", h.requireAuth(h.handleCreateStack))
	mux.HandleFunc("PATCH /api/v1/houses/{house}/stacks/{stack}", h.requireAuth(h.handleUpdateStack))
	mux.HandleFunc("DELETE /api/v1/houses/{house}/stacks/{stack}", h.requireAuth(h.handleDeleteStack))

	mux.HandleFunc("GET /api/v1/houses/{house}/stacks/{stack}/chips", h.requireAuth(h.handleListChips))
	mux.HandleFunc("POST /api/v1/houses/{house}/stacks/{stack}/chips", h.requireAuth(h.handleCreateChip))
	mux.HandleFunc("GET /api/v1/houses/{house}/stacks/{stack}/chips/{chip}", h.requireAuth(h.handleGetChip))
	mux.HandleFunc("DELETE /api/v1/houses/{house}/stacks/{stack}/chips/{chip}", h.requireAuth(h.handleDeleteChip))
	mux.HandleFunc("POST /api/v1/houses/{house}/stacks/{stack}/chips/{chip}/undelete", h.requireAuth(h.handleUndeleteChip))
	mux.HandleFunc("PUT /api/v1/houses/{house}/stacks/{stack}/chips/{chip}/index", h.requireAuth(h.handleUpdateChipIndex))
	mux.HandleFunc("POST /api/v1/houses/{house}/stacks/{stack}/chips/{chip}/conflicts/resolve", h.requireAuth(h.handleResolveConflict))
	mux.HandleFunc("POST /api/v1/houses/{house}/stacks/{stack}/chips/{chip}/restore", h.requireAuth(h.handleRestoreRevision))

	mux.HandleFunc("GET /api/v1/houses/{house}/stacks/{stack}/revisions", h.requireAuth(h.handleListRevisions))
	mux.HandleFunc("GET /api/v1/revisions/diff", h.requireAuth(h.handleRevisionDiff))
	mux.HandleFunc("GET /api/v1/conflicts", h.requireAuth(h.handleListConflicts))

	// Clients & Agent Sessions
	mux.HandleFunc("POST /api/v1/clients/register", h.handleRegisterClient)
	mux.HandleFunc("GET /api/v1/clients", h.requireAuth(h.handleListClients))
	mux.HandleFunc("PATCH /api/v1/clients/{id}", h.requireAuth(h.handleRenameClient))
	mux.HandleFunc("DELETE /api/v1/clients/{id}", h.requireAuth(h.handleRevokeClient))

	mux.HandleFunc("GET /api/v1/agents/sessions", h.requireAuth(h.handleListAgents))
	mux.HandleFunc("POST /api/v1/agents/sessions", h.requireAuth(h.handleRegisterAgent))

	// Activity, Access, Settings & Backups
	mux.HandleFunc("GET /api/v1/activity", h.requireAuth(h.handleListActivity))

	mux.HandleFunc("GET /api/v1/access", h.requireAuth(h.handleGetAccess))
	mux.HandleFunc("POST /api/v1/access/users", h.requireAdmin(h.handleCreateUser))
	mux.HandleFunc("PATCH /api/v1/access/users/{id}", h.requireAdmin(h.handleUpdateUser))
	mux.HandleFunc("POST /api/v1/access/users/{id}/reset-password", h.requireAdmin(h.handleResetUserPassword))
	mux.HandleFunc("POST /api/v1/access/registration-keys", h.requireAdmin(h.handleCreateRegKey))
	mux.HandleFunc("DELETE /api/v1/access/registration-keys/{id}", h.requireAdmin(h.handleRevokeRegKey))
	mux.HandleFunc("POST /api/v1/access/tokens", h.requireAuth(h.handleCreateAPIToken))
	mux.HandleFunc("DELETE /api/v1/access/tokens/{id}", h.requireAuth(h.handleRevokeAPIToken))
	mux.HandleFunc("POST /api/v1/access/permissions", h.requireAdmin(h.handleCreateACLRule))
	mux.HandleFunc("DELETE /api/v1/access/permissions/{id}", h.requireAdmin(h.handleDeleteACLRule))

	mux.HandleFunc("GET /api/v1/settings", h.requireAuth(h.handleGetSettings))
	mux.HandleFunc("PATCH /api/v1/settings/general", h.requireAdmin(h.handlePatchGeneralSettings))
	mux.HandleFunc("GET /api/v1/diagnostics", h.requireAdmin(h.handleDiagnostics))
	mux.HandleFunc("GET /api/v1/backups", h.requireAdmin(h.handleListBackups))
	mux.HandleFunc("POST /api/v1/backups/create", h.requireAdmin(h.handleCreateBackup))
}

type authedFunc func(w http.ResponseWriter, r *http.Request, p acl.Principal)

func (h *Handler) requireAuth(next authedFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		p := h.auth.AuthenticateRequest(r)
		if !p.Authenticated {
			writeError(w, h.metrics, http.StatusUnauthorized, "UNAUTHORIZED", "Authentication required.")
			return
		}
		next(w, r, p)
	}
}

func (h *Handler) requireAdmin(next authedFunc) http.HandlerFunc {
	return h.requireAuth(func(w http.ResponseWriter, r *http.Request, p acl.Principal) {
		if !h.acl.IsInstanceAdmin(p) {
			h.auth.RecordAudit(p.Handle, r.Method+" "+r.URL.Path, "admin", r.RemoteAddr, "denied", "Admin privileges required")
			writeError(w, h.metrics, http.StatusForbidden, "FORBIDDEN", "Administrator role (owner/admin) is required.")
			return
		}
		next(w, r, p)
	})
}

func (h *Handler) handleHealthz(w http.ResponseWriter, _ *http.Request) {
	writeJSON(w, http.StatusOK, map[string]string{"status": "ok", "version": ServerVersion})
}

func (h *Handler) handleReadyz(w http.ResponseWriter, r *http.Request) {
	if err := h.store.Ping(r.Context()); err != nil {
		writeError(w, h.metrics, http.StatusServiceUnavailable, "DB_NOT_READY", err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"status": "ready"})
}

func (h *Handler) buildStatusResponse(r *http.Request, p acl.Principal) map[string]interface{} {
	instName := h.store.GetSetting("instance_name", h.cfg.Server.InstanceName)
	onboardingReq := h.auth.OnboardingRequired()

	var houseCount, connClients, totalClients, activeAgents, openConflicts int
	_ = h.store.DB().QueryRow(`SELECT COUNT(1) FROM houses`).Scan(&houseCount)
	_ = h.store.DB().QueryRow(`SELECT COUNT(1) FROM clients WHERE connection_state = 'connected'`).Scan(&connClients)
	_ = h.store.DB().QueryRow(`SELECT COUNT(1) FROM clients`).Scan(&totalClients)
	_ = h.store.DB().QueryRow(`SELECT COUNT(1) FROM agent_sessions WHERE connection_state = 'active'`).Scan(&activeAgents)
	_ = h.store.DB().QueryRow(`SELECT COUNT(1) FROM chips WHERE deleted = 0 AND conflict_status = 'conflicted'`).Scan(&openConflicts)

	role := p.Role
	if role == "" {
		role = "member"
	}
	displayName := p.DisplayName
	handle := p.Handle
	if !p.Authenticated {
		displayName = "Unauthenticated"
		handle = "guest"
	}

	wsState := "disconnected"
	if p.Authenticated || onboardingReq {
		wsState = "connected"
	}

	return map[string]interface{}{
		"instanceName":       instName,
		"hostname":           r.Host,
		"version":            ServerVersion,
		"protocolVersion":    protocol.Version,
		"serverConnectivity": "online",
		"wsSyncConnectivity": wsState,
		"syncIntervalMs":     h.cfg.Sync.TickIntervalMs,
		"onboardingRequired": onboardingReq,
		"authenticated":      p.Authenticated,
		"currentUser": map[string]interface{}{
			"displayName": displayName,
			"handle":      handle,
			"role":        role,
		},
		"counts": map[string]interface{}{
			"houses":           houseCount,
			"connectedClients": connClients,
			"totalClients":     totalClients,
			"activeAgents":     activeAgents,
			"openConflicts":    openConflicts,
		},
	}
}

func (h *Handler) handleInstanceStatus(w http.ResponseWriter, r *http.Request) {
	p := h.auth.AuthenticateRequest(r)
	writeJSON(w, http.StatusOK, h.buildStatusResponse(r, p))
}

func (h *Handler) handleCompleteOnboarding(w http.ResponseWriter, r *http.Request) {
	var payload auth.OnboardingPayload
	if err := decodeJSON(r, &payload); err != nil {
		writeError(w, h.metrics, http.StatusBadRequest, "INVALID_JSON", err.Error())
		return
	}
	sesToken, user, err := h.auth.CompleteOnboarding(payload, r.RemoteAddr, r.UserAgent())
	if err != nil {
		if errors.Is(err, auth.ErrAlreadyInitialized) {
			writeError(w, h.metrics, http.StatusConflict, "ALREADY_INITIALIZED", err.Error())
			return
		}
		writeError(w, h.metrics, http.StatusBadRequest, "ONBOARDING_FAILED", err.Error())
		return
	}

	h.setSessionCookie(w, r, sesToken, h.cfg.Security.SessionTTLHours)
	p := acl.Principal{
		Authenticated: true,
		Kind:          "user",
		ID:            user.ID,
		Handle:        user.Handle,
		DisplayName:   user.DisplayName,
		Role:          user.Role,
	}
	resp := h.buildStatusResponse(r, p)
	resp["sessionToken"] = sesToken
	writeJSON(w, http.StatusOK, resp)
}

func (h *Handler) handleLogin(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Identifier string `json:"identifier"`
		Password   string `json:"password"`
	}
	if err := decodeJSON(r, &body); err != nil {
		writeError(w, h.metrics, http.StatusBadRequest, "INVALID_JSON", err.Error())
		return
	}
	sesToken, user, err := h.auth.Login(body.Identifier, body.Password, r.RemoteAddr, r.UserAgent())
	if err != nil {
		writeError(w, h.metrics, http.StatusUnauthorized, "INVALID_CREDENTIALS", "Invalid handle/email or password.")
		return
	}
	h.setSessionCookie(w, r, sesToken, h.cfg.Security.SessionTTLHours)
	writeJSON(w, http.StatusOK, map[string]interface{}{
		"sessionToken": sesToken,
		"user":         user,
	})
}

func (h *Handler) handleLogout(w http.ResponseWriter, r *http.Request) {
	if c, err := r.Cookie(auth.SessionCookieName); err == nil {
		h.auth.Logout(c.Value)
	}
	if authz := r.Header.Get("Authorization"); strings.HasPrefix(strings.ToLower(authz), "bearer ") {
		h.auth.Logout(strings.TrimSpace(authz[7:]))
	}
	http.SetCookie(w, &http.Cookie{
		Name:     auth.SessionCookieName,
		Value:    "",
		Path:     "/",
		HttpOnly: true,
		Secure:   h.shouldUseSecureCookie(r),
		SameSite: http.SameSiteLaxMode,
		MaxAge:   -1,
	})
	w.WriteHeader(http.StatusNoContent)
}

func (h *Handler) handleAuthMe(w http.ResponseWriter, r *http.Request) {
	p := h.auth.AuthenticateRequest(r)
	if !p.Authenticated {
		writeError(w, h.metrics, http.StatusUnauthorized, "UNAUTHORIZED", "Not signed in.")
		return
	}
	writeJSON(w, http.StatusOK, map[string]interface{}{
		"id":          p.ID,
		"handle":      p.Handle,
		"displayName": p.DisplayName,
		"role":        p.Role,
		"groups":      p.Groups,
	})
}

func (h *Handler) handleChangePassword(w http.ResponseWriter, r *http.Request, p acl.Principal) {
	if p.Kind != "user" {
		writeError(w, h.metrics, http.StatusForbidden, "FORBIDDEN", "Only user accounts can change passwords.")
		return
	}
	var body struct {
		CurrentPassword string `json:"currentPassword"`
		NewPassword     string `json:"newPassword"`
	}
	if err := decodeJSON(r, &body); err != nil {
		writeError(w, h.metrics, http.StatusBadRequest, "INVALID_JSON", err.Error())
		return
	}
	keepTok := ""
	if c, err := r.Cookie(auth.SessionCookieName); err == nil {
		keepTok = c.Value
	} else if authz := r.Header.Get("Authorization"); strings.HasPrefix(strings.ToLower(authz), "bearer ") {
		keepTok = strings.TrimSpace(authz[7:])
	}
	if err := h.auth.ChangePassword(p.ID, body.CurrentPassword, body.NewPassword, keepTok); err != nil {
		if errors.Is(err, auth.ErrInvalidCredentials) {
			h.auth.RecordAudit(p.Handle, "auth.password.change", p.Handle, r.RemoteAddr, "denied", "Incorrect current password")
			writeError(w, h.metrics, http.StatusUnauthorized, "INVALID_CREDENTIALS", "Current password is incorrect.")
			return
		}
		writeError(w, h.metrics, http.StatusBadRequest, "PASSWORD_CHANGE_FAILED", err.Error())
		return
	}
	h.auth.RecordAudit(p.Handle, "auth.password.change", p.Handle, r.RemoteAddr, "allowed", "Changed password and revoked other sessions")
	w.WriteHeader(http.StatusNoContent)
}

func (h *Handler) handleSearch(w http.ResponseWriter, r *http.Request, p acl.Principal) {
	q := r.URL.Query().Get("q")
	results, err := h.search.Query(q, func(house, stack string) bool {
		return h.acl.EffectiveLevel(p, house, stack) >= acl.LevelRead
	})
	if err != nil {
		writeError(w, h.metrics, http.StatusInternalServerError, "SEARCH_ERROR", err.Error())
		return
	}
	writeJSON(w, http.StatusOK, results)
}

func (h *Handler) handleListHouses(w http.ResponseWriter, _ *http.Request, p acl.Principal) {
	all, err := h.store.ListHouses()
	if err != nil {
		writeError(w, h.metrics, http.StatusInternalServerError, "STORAGE_ERROR", err.Error())
		return
	}
	visible := make([]storage.House, 0, len(all))
	for _, house := range all {
		if h.acl.EffectiveLevel(p, house.Alias, "") >= acl.LevelRead {
			visible = append(visible, house)
		}
	}
	writeJSON(w, http.StatusOK, visible)
}

func (h *Handler) handleCreateHouse(w http.ResponseWriter, r *http.Request, p acl.Principal) {
	if !h.acl.IsInstanceAdmin(p) && p.Role != "member" {
		writeError(w, h.metrics, http.StatusForbidden, "FORBIDDEN", "Not permitted to create Houses.")
		return
	}
	var body struct {
		Alias             string `json:"alias"`
		Description       string `json:"description"`
		InitialStackAlias string `json:"initialStackAlias"`
	}
	if err := decodeJSON(r, &body); err != nil {
		writeError(w, h.metrics, http.StatusBadRequest, "INVALID_JSON", err.Error())
		return
	}

	created, err := h.store.CreateHouse(storage.CreateHouseInput{
		Alias:             body.Alias,
		Description:       body.Description,
		InitialStackAlias: body.InitialStackAlias,
		Actor:             p.ToAuthor(),
	})
	if err != nil {
		h.writeStorageError(w, err)
		return
	}

	// Automatically grant creator admin ACL on their newly created House if non-owner
	if !h.acl.IsInstanceAdmin(p) && p.Handle != "" {
		_, _ = h.auth.CreateACLRule("house", created.Alias, "", "user", p.Handle, "admin")
	}
	writeJSON(w, http.StatusCreated, created)
}

func (h *Handler) handleGetHouse(w http.ResponseWriter, r *http.Request, p acl.Principal) {
	houseAlias := pathParam(r, "house")
	if h.acl.EffectiveLevel(p, houseAlias, "") < acl.LevelRead {
		h.auth.RecordAudit(p.Handle, "house.read", hsci.FormatHouse(houseAlias), r.RemoteAddr, "denied", "Missing read permission")
		writeError(w, h.metrics, http.StatusForbidden, "FORBIDDEN", "Read access denied for this House.")
		return
	}
	house, err := h.store.GetHouse(houseAlias)
	if err != nil {
		h.writeStorageError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, house)
}

func (h *Handler) handleUpdateHouse(w http.ResponseWriter, r *http.Request, p acl.Principal) {
	houseAlias := pathParam(r, "house")
	if h.acl.EffectiveLevel(p, houseAlias, "") < acl.LevelReadWrite {
		h.auth.RecordAudit(p.Handle, "house.update", hsci.FormatHouse(houseAlias), r.RemoteAddr, "denied", "Missing write permission")
		writeError(w, h.metrics, http.StatusForbidden, "FORBIDDEN", "Write permission required to update this House.")
		return
	}
	var body struct {
		Description string `json:"description"`
	}
	if err := decodeJSON(r, &body); err != nil {
		writeError(w, h.metrics, http.StatusBadRequest, "INVALID_JSON", err.Error())
		return
	}
	updated, err := h.store.UpdateHouseDescription(houseAlias, body.Description, p.ToAuthor())
	if err != nil {
		h.writeStorageError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, updated)
}

func (h *Handler) handleDeleteHouse(w http.ResponseWriter, r *http.Request, p acl.Principal) {
	houseAlias := pathParam(r, "house")
	if err := h.store.DeleteHouse(houseAlias, p.ToAuthor()); err != nil {
		h.writeStorageError(w, err)
		return
	}
	h.auth.RecordAudit(p.Handle, "house.delete", hsci.FormatHouse(houseAlias), r.RemoteAddr, "allowed", "Deleted House")
	w.WriteHeader(http.StatusNoContent)
}

func (h *Handler) handleExportHouse(w http.ResponseWriter, r *http.Request, p acl.Principal) {
	houseAlias := pathParam(r, "house")
	if h.acl.EffectiveLevel(p, houseAlias, "") < acl.LevelRead {
		writeError(w, h.metrics, http.StatusForbidden, "FORBIDDEN", "Read access denied for this House.")
		return
	}
	snap, err := h.store.ExportHouse(houseAlias)
	if err != nil {
		h.writeStorageError(w, err)
		return
	}
	h.auth.RecordAudit(p.Handle, "house.export", hsci.FormatHouse(houseAlias), r.RemoteAddr, "allowed", "Exported House JSON snapshot")
	writeJSON(w, http.StatusOK, snap)
}

func (h *Handler) handleImportHouse(w http.ResponseWriter, r *http.Request, p acl.Principal) {
	houseAlias := pathParam(r, "house")
	if h.acl.EffectiveLevel(p, houseAlias, "") < acl.LevelReadWrite {
		writeError(w, h.metrics, http.StatusForbidden, "FORBIDDEN", "Write access required to import into this House.")
		return
	}
	var snap storage.HouseExport
	if err := decodeJSON(r, &snap); err != nil {
		writeError(w, h.metrics, http.StatusBadRequest, "INVALID_JSON", err.Error())
		return
	}
	perms := h.acl.ChipPermissions(p, houseAlias, "")
	res, err := h.store.ImportHouse(houseAlias, snap, p.ToAuthor(), perms)
	if err != nil {
		h.writeStorageError(w, err)
		return
	}
	h.auth.RecordAudit(p.Handle, "house.import", hsci.FormatHouse(houseAlias), r.RemoteAddr, "allowed",
		fmt.Sprintf("Imported %d stacks, %d created, %d updated", res.StacksCreated, res.ChipsCreated, res.ChipsUpdated))
	writeJSON(w, http.StatusOK, res)
}

func (h *Handler) handleDeleteStack(w http.ResponseWriter, r *http.Request, p acl.Principal) {
	houseAlias := pathParam(r, "house")
	stackAlias := pathParam(r, "stack")
	if h.acl.EffectiveLevel(p, houseAlias, stackAlias) < acl.LevelAdmin {
		h.auth.RecordAudit(p.Handle, "stack.delete", hsci.FormatStack(houseAlias, stackAlias), r.RemoteAddr, "denied", "Missing admin permission")
		writeError(w, h.metrics, http.StatusForbidden, "FORBIDDEN", "Admin permission required to delete a Stack.")
		return
	}
	if err := h.store.DeleteStack(houseAlias, stackAlias, p.ToAuthor()); err != nil {
		h.writeStorageError(w, err)
		return
	}
	h.auth.RecordAudit(p.Handle, "stack.delete", hsci.FormatStack(houseAlias, stackAlias), r.RemoteAddr, "allowed", "Deleted Stack")
	w.WriteHeader(http.StatusNoContent)
}

func (h *Handler) handleUpdateStack(w http.ResponseWriter, r *http.Request, p acl.Principal) {
	houseAlias := pathParam(r, "house")
	stackAlias := pathParam(r, "stack")
	if h.acl.EffectiveLevel(p, houseAlias, stackAlias) < acl.LevelReadWrite {
		writeError(w, h.metrics, http.StatusForbidden, "FORBIDDEN", "Write permission required to update Stack.")
		return
	}
	var body struct {
		Description string `json:"description"`
	}
	if err := decodeJSON(r, &body); err != nil {
		writeError(w, h.metrics, http.StatusBadRequest, "INVALID_JSON", err.Error())
		return
	}
	st, err := h.store.UpdateStackDescription(houseAlias, stackAlias, body.Description, p.ToAuthor())
	if err != nil {
		h.writeStorageError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, st)
}

func (h *Handler) handleUndeleteChip(w http.ResponseWriter, r *http.Request, p acl.Principal) {
	houseAlias := pathParam(r, "house")
	stackAlias := pathParam(r, "stack")
	chipAlias := pathParam(r, "chip")
	perms := h.acl.ChipPermissions(p, houseAlias, stackAlias)
	if !perms.CanWrite {
		writeError(w, h.metrics, http.StatusForbidden, "FORBIDDEN", "Write access denied for this Stack.")
		return
	}
	chip, err := h.store.UndeleteChip(houseAlias, stackAlias, chipAlias, p.ToAuthor(), perms)
	if err != nil {
		h.writeStorageError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, chip)
}

func (h *Handler) handleListStacks(w http.ResponseWriter, r *http.Request, p acl.Principal) {
	houseAlias := pathParam(r, "house")
	if h.acl.EffectiveLevel(p, houseAlias, "") < acl.LevelRead {
		writeError(w, h.metrics, http.StatusForbidden, "FORBIDDEN", "Read access denied for this House.")
		return
	}
	stacks, err := h.store.ListStacks(houseAlias)
	if err != nil {
		h.writeStorageError(w, err)
		return
	}
	visible := make([]storage.Stack, 0, len(stacks))
	for _, st := range stacks {
		if h.acl.EffectiveLevel(p, houseAlias, st.Alias) >= acl.LevelRead {
			visible = append(visible, st)
		}
	}
	writeJSON(w, http.StatusOK, visible)
}

func (h *Handler) handleCreateStack(w http.ResponseWriter, r *http.Request, p acl.Principal) {
	houseAlias := pathParam(r, "house")
	if h.acl.EffectiveLevel(p, houseAlias, "") < acl.LevelReadWrite {
		h.auth.RecordAudit(p.Handle, "stack.create", hsci.FormatHouse(houseAlias), r.RemoteAddr, "denied", "Missing write permission")
		writeError(w, h.metrics, http.StatusForbidden, "FORBIDDEN", "Write permission required on House to create a Stack.")
		return
	}
	var body struct {
		Alias            string  `json:"alias"`
		Description      string  `json:"description"`
		ParentStackAlias *string `json:"parentStackAlias"`
	}
	if err := decodeJSON(r, &body); err != nil {
		writeError(w, h.metrics, http.StatusBadRequest, "INVALID_JSON", err.Error())
		return
	}
	created, err := h.store.CreateStack(storage.CreateStackInput{
		HouseAlias:       houseAlias,
		Alias:            body.Alias,
		Description:      body.Description,
		ParentStackAlias: body.ParentStackAlias,
		Actor:            p.ToAuthor(),
	})
	if err != nil {
		h.writeStorageError(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, created)
}

func (h *Handler) handleListChips(w http.ResponseWriter, r *http.Request, p acl.Principal) {
	houseAlias := pathParam(r, "house")
	stackAlias := pathParam(r, "stack")
	perms := h.acl.ChipPermissions(p, houseAlias, stackAlias)
	if !perms.CanRead {
		h.auth.RecordAudit(p.Handle, "stack.chips.read", hsci.FormatStack(houseAlias, stackAlias), r.RemoteAddr, "denied", "Missing read permission")
		writeError(w, h.metrics, http.StatusForbidden, "FORBIDDEN", "Read access denied for this Stack.")
		return
	}
	chips, err := h.store.ListChips(houseAlias, stackAlias, perms)
	if err != nil {
		h.writeStorageError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, chips)
}

func (h *Handler) handleGetChip(w http.ResponseWriter, r *http.Request, p acl.Principal) {
	houseAlias := pathParam(r, "house")
	stackAlias := pathParam(r, "stack")
	chipAlias := pathParam(r, "chip")
	perms := h.acl.ChipPermissions(p, houseAlias, stackAlias)
	if !perms.CanRead {
		h.auth.RecordAudit(p.Handle, "chip.read", hsci.FormatChip(houseAlias, stackAlias, chipAlias), r.RemoteAddr, "denied", "Missing read permission")
		writeError(w, h.metrics, http.StatusForbidden, "FORBIDDEN", "Read access denied for this Stack.")
		return
	}
	chip, err := h.store.GetChip(houseAlias, stackAlias, chipAlias, perms)
	if err != nil {
		h.writeStorageError(w, err)
		return
	}
	if p.AgentID != "" {
		h.auth.RecordAgentIO(p.AgentID, 1, 0, 0, chip.CanonicalAddress, chip.CurrentRevisionID)
	}
	writeJSON(w, http.StatusOK, chip)
}

func (h *Handler) handleCreateChip(w http.ResponseWriter, r *http.Request, p acl.Principal) {
	houseAlias := pathParam(r, "house")
	stackAlias := pathParam(r, "stack")
	perms := h.acl.ChipPermissions(p, houseAlias, stackAlias)
	if !perms.CanWrite {
		h.auth.RecordAudit(p.Handle, "chip.create", hsci.FormatStack(houseAlias, stackAlias), r.RemoteAddr, "denied", "Missing write permission")
		writeError(w, h.metrics, http.StatusForbidden, "FORBIDDEN", "Write access denied for this Stack.")
		return
	}
	var body struct {
		Alias            string   `json:"alias"`
		IndexContent     string   `json:"indexContent"`
		Summary          string   `json:"summary"`
		Tags             []string `json:"tags"`
		RelatedAddresses []string `json:"relatedAddresses"`
	}
	if err := decodeJSON(r, &body); err != nil {
		writeError(w, h.metrics, http.StatusBadRequest, "INVALID_JSON", err.Error())
		return
	}
	created, err := h.store.CreateChip(storage.CreateChipInput{
		HouseAlias:       houseAlias,
		StackAlias:       stackAlias,
		Alias:            body.Alias,
		IndexContent:     body.IndexContent,
		Summary:          body.Summary,
		Tags:             body.Tags,
		RelatedAddresses: body.RelatedAddresses,
		Actor:            p.ToAuthor(),
	}, perms)
	if err != nil {
		h.writeStorageError(w, err)
		return
	}
	if p.AgentID != "" {
		h.auth.RecordAgentIO(p.AgentID, 0, 1, 0, created.CanonicalAddress, created.CurrentRevisionID)
	}
	writeJSON(w, http.StatusCreated, created)
}

func (h *Handler) handleUpdateChipIndex(w http.ResponseWriter, r *http.Request, p acl.Principal) {
	houseAlias := pathParam(r, "house")
	stackAlias := pathParam(r, "stack")
	chipAlias := pathParam(r, "chip")
	perms := h.acl.ChipPermissions(p, houseAlias, stackAlias)
	if !perms.CanWrite {
		h.auth.RecordAudit(p.Handle, "chip.write", hsci.FormatChip(houseAlias, stackAlias, chipAlias), r.RemoteAddr, "denied", "Missing write permission")
		writeError(w, h.metrics, http.StatusForbidden, "FORBIDDEN", "Write access denied for this Stack.")
		return
	}

	var body struct {
		ExpectedRevisionID string   `json:"expectedRevisionId"`
		IndexContent       string   `json:"indexContent"`
		Summary            string   `json:"summary"`
		ApprovalState      string   `json:"approvalState"`
		Tags               []string `json:"tags"`
		RelatedAddresses   []string `json:"relatedAddresses"`
		BranchOnConflict   *bool    `json:"branchOnConflict"`
	}
	if err := decodeJSON(r, &body); err != nil {
		writeError(w, h.metrics, http.StatusBadRequest, "INVALID_JSON", err.Error())
		return
	}

	expectedRev := strings.TrimSpace(body.ExpectedRevisionID)
	if ifMatch := strings.Trim(strings.TrimSpace(r.Header.Get("If-Match")), `"`); expectedRev == "" && ifMatch != "" {
		expectedRev = ifMatch
	}

	// Default to preserving {ClientHash} conflict variants on concurrent base mismatch so 0 writes are ever lost!
	// Only block without creating a new variant if the caller explicitly opted out (`branchOnConflict: false`).
	preserveOnConflict := true
	if body.BranchOnConflict != nil {
		preserveOnConflict = *body.BranchOnConflict
	}

	updated, err := h.store.UpdateChipIndex(storage.UpdateChipInput{
		HouseAlias:                 houseAlias,
		StackAlias:                 stackAlias,
		ChipAlias:                  chipAlias,
		ExpectedRevisionID:         expectedRev,
		IndexContent:               body.IndexContent,
		Summary:                    body.Summary,
		ApprovalState:              body.ApprovalState,
		Tags:                       body.Tags,
		RelatedAddresses:           body.RelatedAddresses,
		Actor:                      p.ToAuthor(),
		PreserveConflictOnMismatch: preserveOnConflict,
	}, perms)

	if err != nil {
		var cfErr *storage.ConflictDetectedError
		if errors.As(err, &cfErr) {
			if p.AgentID != "" {
				h.auth.RecordAgentIO(p.AgentID, 0, 1, 1, cfErr.Variant.VariantAddress, cfErr.Chip.CurrentRevisionID)
			}
			h.auth.RecordAudit(p.ToAuthor().Handle, "chip.write.conflict_preserved", cfErr.Variant.VariantAddress, r.RemoteAddr, "allowed", cfErr.Error())
			h.metrics.IncHTTPErrors()
			writeJSON(w, http.StatusConflict, map[string]interface{}{
				"code":    "CONFLICT_VARIANT_PRESERVED",
				"message": cfErr.Error(),
				"chip":    cfErr.Chip,
				"variant": cfErr.Variant,
			})
			return
		}
		h.writeStorageError(w, err)
		return
	}

	if p.AgentID != "" {
		h.auth.RecordAgentIO(p.AgentID, 0, 1, 0, updated.CanonicalAddress, updated.CurrentRevisionID)
	}
	writeJSON(w, http.StatusOK, updated)
}

func (h *Handler) handleDeleteChip(w http.ResponseWriter, r *http.Request, p acl.Principal) {
	houseAlias := pathParam(r, "house")
	stackAlias := pathParam(r, "stack")
	chipAlias := pathParam(r, "chip")
	perms := h.acl.ChipPermissions(p, houseAlias, stackAlias)
	if !perms.CanWrite {
		h.auth.RecordAudit(p.Handle, "chip.delete", hsci.FormatChip(houseAlias, stackAlias, chipAlias), r.RemoteAddr, "denied", "Missing write permission")
		writeError(w, h.metrics, http.StatusForbidden, "FORBIDDEN", "Write access denied for this Stack.")
		return
	}
	summary := strings.TrimSpace(r.URL.Query().Get("summary"))
	if err := h.store.DeleteChip(houseAlias, stackAlias, chipAlias, summary, p.ToAuthor()); err != nil {
		h.writeStorageError(w, err)
		return
	}
	h.auth.RecordAudit(p.ToAuthor().Handle, "chip.delete", hsci.FormatChip(houseAlias, stackAlias, chipAlias), r.RemoteAddr, "allowed", "Chip soft-deleted")
	w.WriteHeader(http.StatusNoContent)
}

func (h *Handler) handleResolveConflict(w http.ResponseWriter, r *http.Request, p acl.Principal) {
	houseAlias := pathParam(r, "house")
	stackAlias := pathParam(r, "stack")
	chipAlias := pathParam(r, "chip")
	perms := h.acl.ChipPermissions(p, houseAlias, stackAlias)
	if !perms.CanResolveConflict {
		h.auth.RecordAudit(p.Handle, "chip.conflict.resolve", hsci.FormatChip(houseAlias, stackAlias, chipAlias), r.RemoteAddr, "denied", "Requires read-write/admin access")
		writeError(w, h.metrics, http.StatusForbidden, "FORBIDDEN", "Insufficient permissions to resolve conflicts on this Stack.")
		return
	}

	var body struct {
		ExpectedCanonicalRevisionID string   `json:"expectedCanonicalRevisionId"`
		ChosenContent               string   `json:"chosenContent"`
		ResolutionSummary           string   `json:"resolutionSummary"`
		ResolvedVariantIDs          []string `json:"resolvedVariantIds"`
	}
	if err := decodeJSON(r, &body); err != nil {
		writeError(w, h.metrics, http.StatusBadRequest, "INVALID_JSON", err.Error())
		return
	}

	resolved, err := h.store.ResolveChipConflict(storage.ResolveConflictInput{
		HouseAlias:                  houseAlias,
		StackAlias:                  stackAlias,
		ChipAlias:                   chipAlias,
		ExpectedCanonicalRevisionID: body.ExpectedCanonicalRevisionID,
		ChosenContent:               body.ChosenContent,
		ResolutionSummary:           body.ResolutionSummary,
		ResolvedVariantIDs:          body.ResolvedVariantIDs,
		Actor:                       p.ToAuthor(),
	}, perms)
	if err != nil {
		h.writeStorageError(w, err)
		return
	}
	h.auth.RecordAudit(p.ToAuthor().Handle, "chip.conflict.resolved", resolved.CanonicalAddress, r.RemoteAddr, "allowed", "Merged conflict variants into "+resolved.CurrentRevisionID)
	writeJSON(w, http.StatusOK, resolved)
}

func (h *Handler) handleListRevisions(w http.ResponseWriter, r *http.Request, p acl.Principal) {
	houseAlias := pathParam(r, "house")
	stackAlias := pathParam(r, "stack")
	chipAlias := r.URL.Query().Get("chip")
	if h.acl.EffectiveLevel(p, houseAlias, stackAlias) < acl.LevelRead {
		writeError(w, h.metrics, http.StatusForbidden, "FORBIDDEN", "Read access denied for this Stack.")
		return
	}
	revs, err := h.store.ListRevisions(houseAlias, stackAlias, chipAlias)
	if err != nil {
		h.writeStorageError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, revs)
}

func (h *Handler) handleRevisionDiff(w http.ResponseWriter, r *http.Request, _ acl.Principal) {
	beforeID := strings.TrimSpace(r.URL.Query().Get("before"))
	afterID := strings.TrimSpace(r.URL.Query().Get("after"))
	if afterID == "" {
		writeError(w, h.metrics, http.StatusBadRequest, "MISSING_AFTER", "Query parameter 'after' revision ID is required.")
		return
	}

	var afterContent string
	if err := h.store.DB().QueryRow(`SELECT content FROM revisions WHERE id = ?`, afterID).Scan(&afterContent); err != nil {
		writeError(w, h.metrics, http.StatusNotFound, "REVISION_NOT_FOUND", fmt.Sprintf("Revision %s not found.", afterID))
		return
	}

	var beforePtr *string
	if beforeID != "" {
		var bc string
		if err := h.store.DB().QueryRow(`SELECT content FROM revisions WHERE id = ?`, beforeID).Scan(&bc); err != nil {
			writeError(w, h.metrics, http.StatusNotFound, "REVISION_NOT_FOUND", fmt.Sprintf("Revision %s not found.", beforeID))
			return
		}
		beforePtr = &bc
	}
	writeJSON(w, http.StatusOK, revision.ComputeDiff(beforePtr, afterContent))
}

func (h *Handler) handleRestoreRevision(w http.ResponseWriter, r *http.Request, p acl.Principal) {
	houseAlias := pathParam(r, "house")
	stackAlias := pathParam(r, "stack")
	chipAlias := pathParam(r, "chip")
	perms := h.acl.ChipPermissions(p, houseAlias, stackAlias)
	if !perms.CanWrite {
		writeError(w, h.metrics, http.StatusForbidden, "FORBIDDEN", "Write access denied for this Stack.")
		return
	}

	var body struct {
		TargetRevisionID          string `json:"targetRevisionId"`
		ExpectedCurrentRevisionID string `json:"expectedCurrentRevisionId"`
	}
	if err := decodeJSON(r, &body); err != nil {
		writeError(w, h.metrics, http.StatusBadRequest, "INVALID_JSON", err.Error())
		return
	}

	restored, err := h.store.RestoreRevision(
		houseAlias, stackAlias, chipAlias,
		body.TargetRevisionID, body.ExpectedCurrentRevisionID,
		p.ToAuthor(), perms,
	)
	if err != nil {
		h.writeStorageError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, restored)
}

func (h *Handler) handleListConflicts(w http.ResponseWriter, r *http.Request, p acl.Principal) {
	houseFilter := r.URL.Query().Get("house")
	all, err := h.store.ListOpenConflicts(houseFilter)
	if err != nil {
		h.writeStorageError(w, err)
		return
	}
	visible := make([]storage.Chip, 0, len(all))
	for _, c := range all {
		if h.acl.EffectiveLevel(p, c.HouseAlias, c.StackAlias) >= acl.LevelRead {
			visible = append(visible, c)
		}
	}
	writeJSON(w, http.StatusOK, visible)
}

func (h *Handler) handleRegisterClient(w http.ResponseWriter, r *http.Request) {
	caller := h.auth.AuthenticateRequest(r)
	var in auth.ClientRegistrationInput
	if err := decodeJSON(r, &in); err != nil {
		writeError(w, h.metrics, http.StatusBadRequest, "INVALID_JSON", err.Error())
		return
	}
	if in.EndpointAddress == "" {
		in.EndpointAddress = auth.ClientIPFromAddr(r.RemoteAddr)
	}
	cl, token, err := h.auth.RegisterClient(in, caller)
	if err != nil {
		status := http.StatusUnauthorized
		code := "CLIENT_AUTH_FAILED"
		if errors.Is(err, auth.ErrInvalidRegKey) {
			code = "INVALID_REGISTRATION_KEY"
		}
		writeError(w, h.metrics, status, code, err.Error())
		return
	}
	h.auth.RecordAudit(cl.Identity, "client.register", cl.Name+" (#"+cl.ClientHash+")", r.RemoteAddr, "allowed", "Registered HSC client")
	writeJSON(w, http.StatusCreated, map[string]interface{}{
		"client":      cl,
		"clientToken": token,
	})
}

func (h *Handler) handleListClients(w http.ResponseWriter, _ *http.Request, _ acl.Principal) {
	clients, err := h.auth.ListClients()
	if err != nil {
		writeError(w, h.metrics, http.StatusInternalServerError, "STORAGE_ERROR", err.Error())
		return
	}
	writeJSON(w, http.StatusOK, clients)
}

func (h *Handler) handleRenameClient(w http.ResponseWriter, r *http.Request, p acl.Principal) {
	if !h.acl.IsInstanceAdmin(p) {
		writeError(w, h.metrics, http.StatusForbidden, "FORBIDDEN", "Administrator role required to rename clients.")
		return
	}
	id := pathParam(r, "id")
	var body struct {
		Name string `json:"name"`
	}
	if err := decodeJSON(r, &body); err != nil {
		writeError(w, h.metrics, http.StatusBadRequest, "INVALID_JSON", err.Error())
		return
	}
	updated, err := h.auth.RenameClient(id, body.Name)
	if err != nil {
		h.writeStorageError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, updated)
}

func (h *Handler) handleRevokeClient(w http.ResponseWriter, r *http.Request, p acl.Principal) {
	if !h.acl.IsInstanceAdmin(p) {
		writeError(w, h.metrics, http.StatusForbidden, "FORBIDDEN", "Administrator role required to revoke clients.")
		return
	}
	id := pathParam(r, "id")
	if err := h.auth.RevokeClient(id); err != nil {
		h.writeStorageError(w, err)
		return
	}
	h.auth.RecordAudit(p.Handle, "client.revoke", id, r.RemoteAddr, "allowed", "Revoked HSC client")
	w.WriteHeader(http.StatusNoContent)
}

func (h *Handler) handleListAgents(w http.ResponseWriter, _ *http.Request, _ acl.Principal) {
	sessions, err := h.auth.ListAgentSessions()
	if err != nil {
		writeError(w, h.metrics, http.StatusInternalServerError, "STORAGE_ERROR", err.Error())
		return
	}
	writeJSON(w, http.StatusOK, sessions)
}

func (h *Handler) handleRegisterAgent(w http.ResponseWriter, r *http.Request, p acl.Principal) {
	var in auth.AgentRegisterInput
	if err := decodeJSON(r, &in); err != nil {
		writeError(w, h.metrics, http.StatusBadRequest, "INVALID_JSON", err.Error())
		return
	}
	if in.ParentClientID == "" && p.ClientID != "" {
		in.ParentClientID = p.ClientID
	}
	if in.ParentClientID == "" {
		writeError(w, h.metrics, http.StatusBadRequest, "MISSING_PARENT_CLIENT", "parentClientId is required when registering an agent session.")
		return
	}
	ses, err := h.auth.RegisterOrUpdateAgent(in)
	if err != nil {
		writeError(w, h.metrics, http.StatusBadRequest, "AGENT_REGISTER_FAILED", err.Error())
		return
	}
	writeJSON(w, http.StatusCreated, ses)
}

func (h *Handler) handleListActivity(w http.ResponseWriter, r *http.Request, p acl.Principal) {
	q := r.URL.Query()
	cursor, _ := strconv.Atoi(q.Get("cursor"))
	limit, _ := strconv.Atoi(q.Get("limit"))
	eventType := q.Get("type")
	house := q.Get("house")
	searchStr := q.Get("q")

	if house != "" && h.acl.EffectiveLevel(p, house, "") < acl.LevelRead {
		writeError(w, h.metrics, http.StatusForbidden, "FORBIDDEN", "Read access denied for requested House.")
		return
	}

	items, total, nextCursor, err := h.store.ListActivity(cursor, limit, eventType, house, searchStr)
	if err != nil {
		writeError(w, h.metrics, http.StatusInternalServerError, "STORAGE_ERROR", err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]interface{}{
		"items":      items,
		"total":      total,
		"nextCursor": nextCursor,
	})
}

func (h *Handler) handleGetAccess(w http.ResponseWriter, _ *http.Request, p acl.Principal) {
	overview, err := h.auth.GetAccessOverview(h.acl.IsInstanceAdmin(p))
	if err != nil {
		writeError(w, h.metrics, http.StatusInternalServerError, "STORAGE_ERROR", err.Error())
		return
	}
	writeJSON(w, http.StatusOK, overview)
}

func (h *Handler) handleCreateUser(w http.ResponseWriter, r *http.Request, p acl.Principal) {
	var body struct {
		DisplayName string   `json:"displayName"`
		Handle      string   `json:"handle"`
		Email       string   `json:"email"`
		Password    string   `json:"password"`
		Role        string   `json:"role"`
		Groups      []string `json:"groups"`
	}
	if err := decodeJSON(r, &body); err != nil {
		writeError(w, h.metrics, http.StatusBadRequest, "INVALID_JSON", err.Error())
		return
	}
	created, err := h.auth.CreateUser(body.DisplayName, body.Handle, body.Email, body.Password, body.Role, body.Groups)
	if err != nil {
		writeError(w, h.metrics, http.StatusBadRequest, "CREATE_USER_FAILED", err.Error())
		return
	}
	h.auth.RecordAudit(p.Handle, "user.create", created.Handle+" ("+created.Role+")", r.RemoteAddr, "allowed", "Created user account")
	writeJSON(w, http.StatusCreated, created)
}

func (h *Handler) handleCreateRegKey(w http.ResponseWriter, r *http.Request, p acl.Principal) {
	var body struct {
		Label               string   `json:"label"`
		Reusable            bool     `json:"reusable"`
		Ephemeral           bool     `json:"ephemeral"`
		ExpiresInDays       int      `json:"expiresInDays"`
		PreAuthorizedScopes []string `json:"preAuthorizedScopes"`
	}
	if err := decodeJSON(r, &body); err != nil {
		writeError(w, h.metrics, http.StatusBadRequest, "INVALID_JSON", err.Error())
		return
	}
	rk, secret, err := h.auth.CreateRegistrationKey(body.Label, body.Reusable, body.Ephemeral, body.ExpiresInDays, body.PreAuthorizedScopes)
	if err != nil {
		writeError(w, h.metrics, http.StatusBadRequest, "CREATE_KEY_FAILED", err.Error())
		return
	}
	h.auth.RecordAudit(p.Handle, "regkey.create", rk.Label, r.RemoteAddr, "allowed", "Generated client registration key")
	writeJSON(w, http.StatusCreated, map[string]interface{}{
		"key":             rk,
		"plainTextSecret": secret,
	})
}

func (h *Handler) handleRevokeRegKey(w http.ResponseWriter, r *http.Request, p acl.Principal) {
	id := pathParam(r, "id")
	if err := h.auth.RevokeRegistrationKey(id); err != nil {
		writeError(w, h.metrics, http.StatusInternalServerError, "REVOKE_FAILED", err.Error())
		return
	}
	h.auth.RecordAudit(p.Handle, "regkey.revoke", id, r.RemoteAddr, "allowed", "Revoked registration key")
	w.WriteHeader(http.StatusNoContent)
}

func (h *Handler) handleUpdateUser(w http.ResponseWriter, r *http.Request, p acl.Principal) {
	id := pathParam(r, "id")
	var body struct {
		Role   string `json:"role"`
		Status string `json:"status"`
	}
	if err := decodeJSON(r, &body); err != nil {
		writeError(w, h.metrics, http.StatusBadRequest, "INVALID_JSON", err.Error())
		return
	}
	if id == p.ID && body.Status == "suspended" {
		writeError(w, h.metrics, http.StatusBadRequest, "CANNOT_SUSPEND_SELF", "Administrators cannot suspend their own active account.")
		return
	}
	updated, err := h.auth.UpdateUser(id, body.Role, body.Status)
	if err != nil {
		h.writeStorageError(w, err)
		return
	}
	h.auth.RecordAudit(p.Handle, "user.update", updated.Handle, r.RemoteAddr, "allowed", fmt.Sprintf("role=%s status=%s", updated.Role, updated.Status))
	writeJSON(w, http.StatusOK, updated)
}

func (h *Handler) handleResetUserPassword(w http.ResponseWriter, r *http.Request, p acl.Principal) {
	id := pathParam(r, "id")
	var body struct {
		NewPassword string `json:"newPassword"`
	}
	if err := decodeJSON(r, &body); err != nil {
		writeError(w, h.metrics, http.StatusBadRequest, "INVALID_JSON", err.Error())
		return
	}
	if err := h.auth.ResetUserPassword(id, body.NewPassword); err != nil {
		if errors.Is(err, storage.ErrNotFound) {
			writeError(w, h.metrics, http.StatusNotFound, "NOT_FOUND", "User not found.")
			return
		}
		writeError(w, h.metrics, http.StatusBadRequest, "RESET_PASSWORD_FAILED", err.Error())
		return
	}
	h.auth.RecordAudit(p.Handle, "user.password.reset", id, r.RemoteAddr, "allowed", "Administrator reset user password")
	w.WriteHeader(http.StatusNoContent)
}

func (h *Handler) handleCreateAPIToken(w http.ResponseWriter, r *http.Request, p acl.Principal) {
	var body struct {
		Name          string                    `json:"name"`
		Scopes        []storage.ScopePermission `json:"scopes"`
		ExpiresInDays int                       `json:"expiresInDays"`
	}
	if err := decodeJSON(r, &body); err != nil {
		writeError(w, h.metrics, http.StatusBadRequest, "INVALID_JSON", err.Error())
		return
	}
	tok, secret, err := h.auth.CreateAPIToken(body.Name, p.Handle, body.Scopes, body.ExpiresInDays)
	if err != nil {
		writeError(w, h.metrics, http.StatusBadRequest, "CREATE_TOKEN_FAILED", err.Error())
		return
	}
	h.auth.RecordAudit(p.Handle, "token.create", tok.Name, r.RemoteAddr, "allowed", "Created scoped API token")
	writeJSON(w, http.StatusCreated, map[string]interface{}{
		"token":           tok,
		"plainTextSecret": secret,
	})
}

func (h *Handler) handleRevokeAPIToken(w http.ResponseWriter, r *http.Request, p acl.Principal) {
	id := pathParam(r, "id")
	if err := h.auth.RevokeAPIToken(id); err != nil {
		writeError(w, h.metrics, http.StatusInternalServerError, "REVOKE_TOKEN_FAILED", err.Error())
		return
	}
	h.auth.RecordAudit(p.Handle, "token.revoke", id, r.RemoteAddr, "allowed", "Revoked API token")
	w.WriteHeader(http.StatusNoContent)
}

func (h *Handler) handleCreateACLRule(w http.ResponseWriter, r *http.Request, p acl.Principal) {
	var body struct {
		TargetType  string `json:"targetType"`
		HouseAlias  string `json:"houseAlias"`
		StackAlias  string `json:"stackAlias"`
		SubjectType string `json:"subjectType"`
		SubjectName string `json:"subjectName"`
		Access      string `json:"access"`
	}
	if err := decodeJSON(r, &body); err != nil {
		writeError(w, h.metrics, http.StatusBadRequest, "INVALID_JSON", err.Error())
		return
	}
	rule, err := h.auth.CreateACLRule(body.TargetType, body.HouseAlias, body.StackAlias, body.SubjectType, body.SubjectName, body.Access)
	if err != nil {
		writeError(w, h.metrics, http.StatusBadRequest, "CREATE_ACL_FAILED", err.Error())
		return
	}
	h.auth.RecordAudit(p.Handle, "acl.create", rule.HSCIPattern+" -> "+rule.SubjectName+":"+rule.Access, r.RemoteAddr, "allowed", "Created ACL rule")
	_ = h.store.RecordActivity(storage.ActivityEvent{
		Type:        "permission.changed",
		Actor:       p.ToAuthor(),
		HouseAlias:  rule.HouseAlias,
		StackAlias:  rule.StackAlias,
		HSCIAddress: rule.HSCIPattern,
		Summary:     fmt.Sprintf("Granted %s (%s) %s access on %s", rule.SubjectName, rule.SubjectType, rule.Access, rule.HSCIPattern),
	})
	writeJSON(w, http.StatusCreated, rule)
}

func (h *Handler) handleDeleteACLRule(w http.ResponseWriter, r *http.Request, p acl.Principal) {
	id := pathParam(r, "id")
	if err := h.auth.DeleteACLRule(id); err != nil {
		writeError(w, h.metrics, http.StatusInternalServerError, "DELETE_ACL_FAILED", err.Error())
		return
	}
	h.auth.RecordAudit(p.Handle, "acl.delete", id, r.RemoteAddr, "allowed", "Deleted ACL rule")
	w.WriteHeader(http.StatusNoContent)
}

func (h *Handler) handleGetSettings(w http.ResponseWriter, r *http.Request, _ acl.Principal) {
	usedBytes, totalChips, totalRevs, openConflicts := h.store.StorageStats()
	instName := h.store.GetSetting("instance_name", h.cfg.Server.InstanceName)
	defStack := h.store.GetSetting("default_stack_name", "Core.v1")
	pubURL := h.cfg.Server.PublicURL
	if r.Host != "" && (pubURL == "" || strings.Contains(pubURL, "localhost")) {
		scheme := "http"
		if r.TLS != nil || strings.EqualFold(r.Header.Get("X-Forwarded-Proto"), "https") {
			scheme = "https"
		}
		pubURL = scheme + "://" + r.Host
	}

	var lastBackup interface{}
	lastBackupStatus := "pending"
	if lb := h.store.GetSetting("last_backup_at", ""); lb != "" {
		lastBackup = lb
		lastBackupStatus = "ok"
	}

	writeJSON(w, http.StatusOK, map[string]interface{}{
		"general": map[string]interface{}{
			"instanceName":     instName,
			"publicUrl":        pubURL,
			"defaultStackName": defStack,
			"environmentLabel": h.cfg.Server.Environment,
		},
		"authentication": map[string]interface{}{
			"method":                   "Internal Argon2id + Scoped Client & API Tokens",
			"browserAuthFlowEnabled":   true,
			"sessionTtlHours":          h.cfg.Security.SessionTTLHours,
			"requireClientCertOrKey":   true,
			"oidcIssuer":               nil,
		},
		"storage": map[string]interface{}{
			"engine":               "SQLite 3 (Pure Go · WAL + Transactional HSCI Ledger)",
			"dataDirectory":        h.cfg.Storage.DatabasePath,
			"walModeEnabled":       true,
			"indexSizeLimitKiB":    h.cfg.Storage.MaxIndexSizeKiB,
			"usedBytes":            usedBytes,
			"totalChipsStored":     totalChips,
			"totalRevisionsStored": totalRevs,
		},
		"synchronization": map[string]interface{}{
			"protocol":             protocol.Version,
			"wsEndpoint":           "/api/v1/sync",
			"syncCadenceMs":        h.cfg.Sync.TickIntervalMs,
			"deltaSyncEnabled":     true,
			"offlineQueueEnabled":  true,
			"conflictStrategy":     "Preserve canonical + sibling {ClientHash} variants (never overwrite)",
		},
		"security": map[string]interface{}{
			"tlsMode":                              "Reverse Proxy / Same-Origin Cookie + Bearer Auth",
			"requireHumanApprovalOnAgentConflict":  true,
			"strictHouseLowercaseValidation":       h.cfg.Storage.StrictHouseAliases,
			"auditRetentionDays":                   90,
			"telemetryEnabled":                     false,
		},
		"backups": map[string]interface{}{
			"automatedSnapshots": true,
			"scheduleCron":       "On-demand + VACUUM INTO",
			"targetPath":         h.cfg.Storage.BackupDir,
			"lastBackupAt":       lastBackup,
			"lastBackupStatus":   lastBackupStatus,
		},
		"updates": map[string]interface{}{
			"installedVersion": ServerVersion,
			"protocolRevision": protocol.Version,
			"releaseChannel":   "stable",
			"autoCheckEnabled": false,
		},
		"diagnostics": map[string]interface{}{
			"serverReachable":            true,
			"wsTransportState":           "connected",
			"apiLatencyMs":               1,
			"activeWebSocketSubscribers": h.metrics.ActiveWSSubscribers(),
			"openConflictsTotal":         openConflicts,
			"memoryRssMiB":               float64(int(h.metrics.MemorySysMiB()*10)) / 10.0,
			"uptimeSeconds":              h.metrics.UptimeSeconds(),
		},
	})
}

func (h *Handler) handlePatchGeneralSettings(w http.ResponseWriter, r *http.Request, p acl.Principal) {
	var body struct {
		InstanceName     *string `json:"instanceName"`
		DefaultStackName *string `json:"defaultStackName"`
	}
	if err := decodeJSON(r, &body); err != nil {
		writeError(w, h.metrics, http.StatusBadRequest, "INVALID_JSON", err.Error())
		return
	}
	if body.InstanceName != nil && strings.TrimSpace(*body.InstanceName) != "" {
		_ = h.store.SetSetting("instance_name", strings.TrimSpace(*body.InstanceName))
	}
	if body.DefaultStackName != nil && strings.TrimSpace(*body.DefaultStackName) != "" {
		if st, err := hsci.ValidateStackAlias(*body.DefaultStackName); err == nil {
			_ = h.store.SetSetting("default_stack_name", st)
		}
	}
	h.auth.RecordAudit(p.Handle, "settings.general.update", "instance", r.RemoteAddr, "allowed", "Updated general instance settings")
	h.handleGetSettings(w, r, p)
}

func (h *Handler) handleDiagnostics(w http.ResponseWriter, _ *http.Request, _ acl.Principal) {
	integrity, err := h.store.VerifyIntegrity()
	integrityOK := err == nil && integrity == "ok"
	usedBytes, totalChips, totalRevs, openConflicts := h.store.StorageStats()
	backups, _ := h.store.ListBackups()
	writeJSON(w, http.StatusOK, map[string]interface{}{
		"version":         ServerVersion,
		"protocolVersion": protocol.Version,
		"uptimeSeconds":   h.metrics.UptimeSeconds(),
		"memorySysMiB":    h.metrics.MemorySysMiB(),
		"wsSubscribers":   h.metrics.ActiveWSSubscribers(),
		"dbIntegrity":     integrity,
		"dbIntegrityOk":   integrityOK,
		"storageBytes":    usedBytes,
		"totalChips":      totalChips,
		"totalRevisions":  totalRevs,
		"openConflicts":   openConflicts,
		"backupCount":     len(backups),
		"syncSeq":         h.store.CurrentSyncSeq(),
	})
}

func (h *Handler) handleListBackups(w http.ResponseWriter, _ *http.Request, _ acl.Principal) {
	snaps, err := h.store.ListBackups()
	if err != nil {
		writeError(w, h.metrics, http.StatusInternalServerError, "BACKUP_LIST_FAILED", err.Error())
		return
	}
	writeJSON(w, http.StatusOK, snaps)
}

func (h *Handler) handleCreateBackup(w http.ResponseWriter, r *http.Request, p acl.Principal) {
	path, err := h.store.CreateBackup()
	if err != nil {
		writeError(w, h.metrics, http.StatusInternalServerError, "BACKUP_FAILED", err.Error())
		return
	}
	h.auth.RecordAudit(p.Handle, "backup.create", path, r.RemoteAddr, "allowed", "Created atomic SQLite VACUUM INTO snapshot")
	writeJSON(w, http.StatusCreated, map[string]string{
		"snapshotPath": path,
		"createdAt":    time.Now().UTC().Format(time.RFC3339Nano),
	})
}

func (h *Handler) writeStorageError(w http.ResponseWriter, err error) {
	switch {
	case errors.Is(err, storage.ErrNotFound):
		writeError(w, h.metrics, http.StatusNotFound, "NOT_FOUND", err.Error())
	case errors.Is(err, storage.ErrAlreadyExists):
		writeError(w, h.metrics, http.StatusConflict, "ALREADY_EXISTS", err.Error())
	case errors.Is(err, storage.ErrConflictBlock):
		writeError(w, h.metrics, http.StatusConflict, "CONFLICT_BLOCKED", err.Error())
	case errors.Is(err, storage.ErrValidation):
		writeError(w, h.metrics, http.StatusBadRequest, "VALIDATION_ERROR", err.Error())
	default:
		writeError(w, h.metrics, http.StatusInternalServerError, "STORAGE_ERROR", err.Error())
	}
}

func pathParam(r *http.Request, name string) string {
	raw := r.PathValue(name)
	if unescaped, err := url.PathUnescape(raw); err == nil {
		return unescaped
	}
	return raw
}

func decodeJSON(r *http.Request, dst interface{}) error {
	dec := json.NewDecoder(http.MaxBytesReader(nil, r.Body, 2*1024*1024))
	return dec.Decode(dst)
}

func writeJSON(w http.ResponseWriter, status int, payload interface{}) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(payload)
}

func writeError(w http.ResponseWriter, m *metrics.Registry, status int, code, msg string) {
	if m != nil {
		m.IncHTTPErrors()
	}
	writeJSON(w, status, map[string]string{
		"code":    code,
		"message": msg,
	})
}

func (h *Handler) shouldUseSecureCookie(r *http.Request) bool {
	switch strings.ToLower(strings.TrimSpace(h.cfg.Security.CookieSecure)) {
	case "true":
		return true
	case "false":
		return false
	default:
		return r.TLS != nil || strings.EqualFold(r.Header.Get("X-Forwarded-Proto"), "https")
	}
}

func (h *Handler) setSessionCookie(w http.ResponseWriter, r *http.Request, token string, ttlHours int) {
	http.SetCookie(w, &http.Cookie{
		Name:     auth.SessionCookieName,
		Value:    token,
		Path:     "/",
		HttpOnly: true,
		Secure:   h.shouldUseSecureCookie(r),
		SameSite: http.SameSiteLaxMode,
		MaxAge:   ttlHours * 3600,
	})
}
