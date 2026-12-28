package auth

import (
	"crypto/rand"
	"database/sql"
	"errors"
	"strings"
	"time"

	"github.com/l3nnardwlg/hsc/internal/acl"
	"github.com/l3nnardwlg/hsc/internal/storage"
)

// Device authorization grant (RFC 8628 style). `hsc connect` starts a request, a signed-in
// user approves the short user code in the web console, and the client then trades its
// secret device code for a regular client token.

const (
	deviceCodeTTL         = 10 * time.Minute
	defaultDeviceInterval = 5 * time.Second
	maxPendingDeviceCodes = 1000
	// userCodeAlphabet omits vowels and look-alike characters so codes are easy to read aloud.
	userCodeAlphabet = "BCDFGHJKLMNPQRSTVWXZ"
	userCodeLength   = 8
)

var (
	ErrDevicePending  = errors.New("authorization pending")
	ErrDeviceSlowDown = errors.New("polling too fast")
	ErrDeviceExpired  = errors.New("device code expired")
	ErrDeviceDenied   = errors.New("device authorization denied")
	ErrDeviceNotFound = errors.New("unknown device code")
	ErrDeviceBusy     = errors.New("too many pending device authorizations")
	ErrDeviceDecided  = errors.New("device authorization was already decided")
)

// DeviceStartInput describes the client asking for authorization.
type DeviceStartInput struct {
	ClientName    string `json:"clientName"`
	OS            string `json:"os"`
	Arch          string `json:"arch"`
	ClientVersion string `json:"clientVersion"`
}

// DeviceAuthorization is returned to the client when a flow starts.
type DeviceAuthorization struct {
	DeviceCode string `json:"deviceCode"`
	UserCode   string `json:"userCode"`
	ExpiresIn  int    `json:"expiresIn"`
	Interval   int    `json:"interval"`
}

// DevicePending is what the approval page shows the signed-in user.
type DevicePending struct {
	UserCode      string `json:"userCode"`
	ClientName    string `json:"clientName"`
	OS            string `json:"os"`
	Arch          string `json:"arch"`
	ClientVersion string `json:"clientVersion"`
	RequestedFrom string `json:"requestedFrom"`
	Status        string `json:"status"`
	ExpiresAt     string `json:"expiresAt"`
}

func clip(s string, n int) string {
	s = strings.TrimSpace(s)
	if len(s) > n {
		s = s[:n]
	}
	return s
}

// generateUserCode returns an unbiased random code such as "BCDF-GHJK".
func generateUserCode() string {
	out := make([]byte, 0, userCodeLength)
	buf := make([]byte, 32)
	// Reject bytes >= 240 so that b % 20 is uniform.
	for len(out) < userCodeLength {
		_, _ = rand.Read(buf)
		for _, b := range buf {
			if b < 240 && len(out) < userCodeLength {
				out = append(out, userCodeAlphabet[int(b)%len(userCodeAlphabet)])
			}
		}
	}
	return string(out)
}

// FormatUserCode renders a canonical user code as XXXX-XXXX.
func FormatUserCode(canonical string) string {
	if len(canonical) != userCodeLength {
		return canonical
	}
	return canonical[:4] + "-" + canonical[4:]
}

// NormalizeUserCode upper-cases the input and drops separators and unknown characters.
func NormalizeUserCode(in string) string {
	var b strings.Builder
	for _, r := range strings.ToUpper(in) {
		if strings.ContainsRune(userCodeAlphabet, r) {
			b.WriteRune(r)
		}
	}
	return b.String()
}

// StartDeviceAuthorization creates a pending authorization and returns the code pair.
func (s *Service) StartDeviceAuthorization(in DeviceStartInput, ip string) (DeviceAuthorization, error) {
	now := time.Now().UTC()
	var pending int
	_ = s.store.DB().QueryRow(
		`SELECT COUNT(1) FROM device_codes WHERE status = 'pending' AND expires_at > ?`,
		now.Format(time.RFC3339Nano),
	).Scan(&pending)
	if pending >= maxPendingDeviceCodes {
		return DeviceAuthorization{}, ErrDeviceBusy
	}

	rawDevice := "hsc_dev_" + randomHex(20)
	expires := now.Add(deviceCodeTTL)

	var userCode string
	var err error
	for attempt := 0; attempt < 5; attempt++ {
		userCode = generateUserCode()
		err = s.store.WithWriteLock(func(tx *sql.Tx) error {
			// Opportunistic cleanup keeps the table small without a background job.
			_, _ = tx.Exec(`DELETE FROM device_codes WHERE expires_at < ?`,
				now.Add(-time.Hour).Format(time.RFC3339Nano))
			_, e := tx.Exec(
				`INSERT INTO device_codes(id, device_code_hash, user_code, client_name, os, arch,
				   client_version, requested_from, status, created_at, expires_at)
				 VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?)`,
				"dev_"+randomHex(6), hashToken(rawDevice), userCode,
				clip(in.ClientName, 64), clip(in.OS, 32), clip(in.Arch, 32), clip(in.ClientVersion, 32),
				ClientIPFromAddr(ip), now.Format(time.RFC3339Nano), expires.Format(time.RFC3339Nano),
			)
			return e
		})
		if err == nil {
			break
		}
	}
	if err != nil {
		return DeviceAuthorization{}, err
	}

	s.RecordAudit("anonymous", "device.request", clip(in.ClientName, 64), ip, "allowed", "Device authorization requested")

	interval := int((s.DeviceCodeInterval + time.Second - 1) / time.Second)
	if interval < 1 {
		interval = 1
	}
	return DeviceAuthorization{
		DeviceCode: rawDevice,
		UserCode:   FormatUserCode(userCode),
		ExpiresIn:  int(deviceCodeTTL.Seconds()),
		Interval:   interval,
	}, nil
}

// LookupDeviceCode returns the pending request for a user code, for the approval page.
func (s *Service) LookupDeviceCode(userCode string) (DevicePending, error) {
	code := NormalizeUserCode(userCode)
	var d DevicePending
	var raw string
	err := s.store.DB().QueryRow(
		`SELECT user_code, client_name, os, arch, client_version, requested_from, status, expires_at
		 FROM device_codes WHERE user_code = ?`, code,
	).Scan(&raw, &d.ClientName, &d.OS, &d.Arch, &d.ClientVersion, &d.RequestedFrom, &d.Status, &d.ExpiresAt)
	if err != nil {
		return DevicePending{}, ErrDeviceNotFound
	}
	if expired(d.ExpiresAt) {
		return DevicePending{}, ErrDeviceExpired
	}
	d.UserCode = FormatUserCode(raw)
	return d, nil
}

func expired(expiresAt string) bool {
	t, err := time.Parse(time.RFC3339Nano, expiresAt)
	return err != nil || !t.After(time.Now().UTC())
}

// DecideDevice approves or denies a pending request on behalf of a signed-in console user.
func (s *Service) DecideDevice(userCode string, approve bool, p acl.Principal, ip string) error {
	if !p.Authenticated || p.Kind != "user" {
		return ErrForbidden
	}
	code := NormalizeUserCode(userCode)
	next := "denied"
	if approve {
		next = "approved"
	}

	var clientName, expiresAt string
	err := s.store.WithWriteLock(func(tx *sql.Tx) error {
		var status string
		if e := tx.QueryRow(
			`SELECT status, client_name, expires_at FROM device_codes WHERE user_code = ?`, code,
		).Scan(&status, &clientName, &expiresAt); e != nil {
			return ErrDeviceNotFound
		}
		if expired(expiresAt) {
			return ErrDeviceExpired
		}
		if status != "pending" {
			return ErrDeviceDecided
		}
		_, e := tx.Exec(
			`UPDATE device_codes SET status = ?, approved_by_user_id = ? WHERE user_code = ? AND status = 'pending'`,
			next, p.ID, code,
		)
		return e
	})
	if err != nil {
		return err
	}
	s.RecordAudit(p.Handle, "device."+strings.TrimSuffix(next, "d"), clientName, ip, "allowed", "Device authorization "+next)
	return nil
}

// ExchangeDeviceCode trades an approved device code for a registered client and its token.
// It is single use: the code is consumed before the client is created.
func (s *Service) ExchangeDeviceCode(deviceCode, ip string) (storage.HscClient, string, error) {
	h := hashToken(strings.TrimSpace(deviceCode))
	now := time.Now().UTC()

	var id, status, expiresAt, clientName, osName, arch, version string
	var approver, lastPolled sql.NullString
	err := s.store.DB().QueryRow(
		`SELECT id, status, expires_at, client_name, os, arch, client_version, approved_by_user_id, last_polled_at
		 FROM device_codes WHERE device_code_hash = ?`, h,
	).Scan(&id, &status, &expiresAt, &clientName, &osName, &arch, &version, &approver, &lastPolled)
	if err != nil {
		return storage.HscClient{}, "", ErrDeviceNotFound
	}
	if expired(expiresAt) {
		return storage.HscClient{}, "", ErrDeviceExpired
	}

	switch status {
	case "denied":
		return storage.HscClient{}, "", ErrDeviceDenied
	case "consumed":
		return storage.HscClient{}, "", ErrDeviceNotFound
	case "pending":
		tooFast := false
		if lastPolled.Valid {
			if t, e := time.Parse(time.RFC3339Nano, lastPolled.String); e == nil && now.Sub(t) < s.DeviceCodeInterval {
				tooFast = true
			}
		}
		_ = s.store.WithWriteLock(func(tx *sql.Tx) error {
			_, e := tx.Exec(`UPDATE device_codes SET last_polled_at = ? WHERE id = ?`, now.Format(time.RFC3339Nano), id)
			return e
		})
		if tooFast {
			return storage.HscClient{}, "", ErrDeviceSlowDown
		}
		return storage.HscClient{}, "", ErrDevicePending
	}

	// status == "approved"
	var userID, handle, userStatus string
	if err := s.store.DB().QueryRow(
		`SELECT id, handle, status FROM users WHERE id = ?`, approver.String,
	).Scan(&userID, &handle, &userStatus); err != nil || userStatus != "active" {
		return storage.HscClient{}, "", ErrDeviceDenied
	}

	// Consume exactly once; a concurrent exchange loses the race and sees "unknown device code".
	var consumed bool
	if err := s.store.WithWriteLock(func(tx *sql.Tx) error {
		res, e := tx.Exec(`UPDATE device_codes SET status = 'consumed' WHERE id = ? AND status = 'approved'`, id)
		if e != nil {
			return e
		}
		n, _ := res.RowsAffected()
		consumed = n == 1
		return nil
	}); err != nil {
		return storage.HscClient{}, "", err
	}
	if !consumed {
		return storage.HscClient{}, "", ErrDeviceNotFound
	}

	cl, token, err := s.RegisterClient(ClientRegistrationInput{
		Name:            clientName,
		Kind:            "cli",
		OS:              osName,
		Arch:            arch,
		ClientVersion:   version,
		Identity:        handle,
		EndpointAddress: ClientIPFromAddr(ip),
	}, acl.Principal{Authenticated: true, Kind: "user", ID: userID, Handle: handle})
	if err != nil {
		return storage.HscClient{}, "", err
	}
	s.RecordAudit(handle, "device.exchange", cl.Name+" (#"+cl.ClientHash+")", ip, "allowed", "Client registered via device authorization")
	return cl, token, nil
}
