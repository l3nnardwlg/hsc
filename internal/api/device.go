package api

import (
	"errors"
	"net/http"
	"net/url"
	"strings"

	"github.com/l3nnardwlg/hsc/internal/acl"
	"github.com/l3nnardwlg/hsc/internal/auth"
)

// Device authorization grant endpoints used by `hsc connect`.
//
//	POST /api/v1/auth/device/start      public   client asks for a code pair
//	POST /api/v1/auth/device/token      public   client polls with its device code
//	GET  /api/v1/auth/device/lookup     session  console shows who is asking
//	POST /api/v1/auth/device/decision   session  console approves or denies

func (h *Handler) registerDeviceRoutes(mux *http.ServeMux) {
	mux.HandleFunc("POST /api/v1/auth/device/start", h.handleDeviceStart)
	mux.HandleFunc("POST /api/v1/auth/device/token", h.handleDeviceToken)
	mux.HandleFunc("GET /api/v1/auth/device/lookup", h.requireAuth(h.handleDeviceLookup))
	mux.HandleFunc("POST /api/v1/auth/device/decision", h.requireAuth(h.handleDeviceDecision))
}

func (h *Handler) handleDeviceStart(w http.ResponseWriter, r *http.Request) {
	var in auth.DeviceStartInput
	// An empty body is fine: every field is optional.
	if r.ContentLength != 0 {
		if err := decodeJSON(r, &in); err != nil {
			writeError(w, h.metrics, http.StatusBadRequest, "INVALID_JSON", err.Error())
			return
		}
	}
	if h.auth.OnboardingRequired() {
		writeError(w, h.metrics, http.StatusConflict, "ONBOARDING_REQUIRED",
			"This HSC instance has not been set up yet. Open the console and finish onboarding first.")
		return
	}
	da, err := h.auth.StartDeviceAuthorization(in, r.RemoteAddr)
	if err != nil {
		if errors.Is(err, auth.ErrDeviceBusy) {
			writeError(w, h.metrics, http.StatusTooManyRequests, "DEVICE_BUSY", err.Error())
			return
		}
		writeError(w, h.metrics, http.StatusInternalServerError, "STORAGE_ERROR", err.Error())
		return
	}

	base := strings.TrimRight(h.cfg.Server.PublicURL, "/") + "/device"
	writeJSON(w, http.StatusOK, map[string]interface{}{
		"deviceCode":              da.DeviceCode,
		"userCode":                da.UserCode,
		"verificationUri":         base,
		"verificationUriComplete": base + "?code=" + url.QueryEscape(da.UserCode),
		"expiresIn":               da.ExpiresIn,
		"interval":                da.Interval,
	})
}

func (h *Handler) handleDeviceToken(w http.ResponseWriter, r *http.Request) {
	var body struct {
		DeviceCode string `json:"deviceCode"`
	}
	if err := decodeJSON(r, &body); err != nil {
		writeError(w, h.metrics, http.StatusBadRequest, "INVALID_JSON", err.Error())
		return
	}
	cl, token, err := h.auth.ExchangeDeviceCode(body.DeviceCode, r.RemoteAddr)
	if err != nil {
		switch {
		case errors.Is(err, auth.ErrDevicePending):
			writeError(w, h.metrics, http.StatusBadRequest, "DEVICE_AUTHORIZATION_PENDING", "Waiting for approval in the console.")
		case errors.Is(err, auth.ErrDeviceSlowDown):
			writeError(w, h.metrics, http.StatusBadRequest, "DEVICE_SLOW_DOWN", "Polling too fast; increase the interval.")
		case errors.Is(err, auth.ErrDeviceExpired):
			writeError(w, h.metrics, http.StatusBadRequest, "DEVICE_EXPIRED", "The device code expired. Start again.")
		case errors.Is(err, auth.ErrDeviceDenied):
			writeError(w, h.metrics, http.StatusForbidden, "DEVICE_DENIED", "The authorization request was denied.")
		case errors.Is(err, auth.ErrDeviceNotFound):
			writeError(w, h.metrics, http.StatusNotFound, "DEVICE_NOT_FOUND", "Unknown or already used device code.")
		default:
			writeError(w, h.metrics, http.StatusInternalServerError, "STORAGE_ERROR", err.Error())
		}
		return
	}
	writeJSON(w, http.StatusCreated, map[string]interface{}{
		"client":      cl,
		"clientToken": token,
	})
}

func (h *Handler) handleDeviceLookup(w http.ResponseWriter, r *http.Request, p acl.Principal) {
	if p.Kind != "user" {
		writeError(w, h.metrics, http.StatusForbidden, "FORBIDDEN", "Sign in to the console as a user to approve devices.")
		return
	}
	d, err := h.auth.LookupDeviceCode(r.URL.Query().Get("code"))
	if err != nil {
		h.writeDeviceLookupError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, d)
}

func (h *Handler) handleDeviceDecision(w http.ResponseWriter, r *http.Request, p acl.Principal) {
	var body struct {
		UserCode string `json:"userCode"`
		Approve  bool   `json:"approve"`
	}
	if err := decodeJSON(r, &body); err != nil {
		writeError(w, h.metrics, http.StatusBadRequest, "INVALID_JSON", err.Error())
		return
	}
	if err := h.auth.DecideDevice(body.UserCode, body.Approve, p, r.RemoteAddr); err != nil {
		switch {
		case errors.Is(err, auth.ErrForbidden):
			writeError(w, h.metrics, http.StatusForbidden, "FORBIDDEN", "Sign in to the console as a user to approve devices.")
		case errors.Is(err, auth.ErrDeviceDecided):
			writeError(w, h.metrics, http.StatusConflict, "DEVICE_ALREADY_DECIDED", err.Error())
		default:
			h.writeDeviceLookupError(w, err)
		}
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (h *Handler) writeDeviceLookupError(w http.ResponseWriter, err error) {
	switch {
	case errors.Is(err, auth.ErrDeviceExpired):
		writeError(w, h.metrics, http.StatusGone, "DEVICE_EXPIRED", "This code has expired. Run `hsc connect` again.")
	case errors.Is(err, auth.ErrDeviceNotFound):
		writeError(w, h.metrics, http.StatusNotFound, "DEVICE_NOT_FOUND", "No pending request matches this code.")
	default:
		writeError(w, h.metrics, http.StatusInternalServerError, "STORAGE_ERROR", err.Error())
	}
}
