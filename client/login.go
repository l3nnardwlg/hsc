package client

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"os"
	"runtime"
	"strings"
	"time"
)

// DeviceFlow is a started device authorization: show UserCode/VerificationURI to the user and
// call Wait to receive the token once they approve in the console.
type DeviceFlow struct {
	DeviceCode              string `json:"deviceCode"`
	UserCode                string `json:"userCode"`
	VerificationURI         string `json:"verificationUri"`
	VerificationURIComplete string `json:"verificationUriComplete"`
	ExpiresIn               int    `json:"expiresIn"`
	Interval                int    `json:"interval"`
}

// DeviceInfo describes this machine in the approval request.
type DeviceInfo struct{ Name, OS, Arch, Version string }

// LocalDeviceInfo describes the current machine. name overrides the hostname.
func LocalDeviceInfo(name string) DeviceInfo {
	if strings.TrimSpace(name) == "" {
		host, err := os.Hostname()
		if err != nil || host == "" {
			host = "hsc-client"
		}
		name = host
	}
	osName := map[string]string{"windows": "Windows", "linux": "Linux", "darwin": "macOS"}[runtime.GOOS]
	if osName == "" {
		osName = runtime.GOOS
	}
	return DeviceInfo{Name: name, OS: osName, Arch: runtime.GOARCH, Version: Version}
}

// StartDeviceFlow asks the server for a code pair.
func (c *Client) StartDeviceFlow(ctx context.Context, d DeviceInfo) (DeviceFlow, error) {
	var f DeviceFlow
	err := c.do(ctx, http.MethodPost, "/auth/device/start", map[string]string{
		"clientName": d.Name, "os": d.OS, "arch": d.Arch, "clientVersion": d.Version,
	}, &f)
	return f, err
}

// Credentials is the result of a successful login.
type Credentials struct {
	Token      string
	ClientID   string
	ClientHash string
	Name       string
	Identity   string
}

// ErrDeviceDenied means the user declined the request in the console.
var ErrDeviceDenied = errors.New("the connection request was denied in the console")

// ErrDeviceExpired means nobody approved the code in time.
var ErrDeviceExpired = errors.New("the code expired before it was approved; run `hsc connect` again")

// Wait polls until the request is approved, denied or expired, or ctx ends. It honours the
// server's polling interval and backs off when told to slow down.
func (c *Client) Wait(ctx context.Context, f DeviceFlow) (Credentials, error) {
	interval := time.Duration(f.Interval) * time.Second
	if interval <= 0 {
		interval = 5 * time.Second
	}
	if c.PollInterval > 0 {
		interval = c.PollInterval
	}
	deadline := time.Now().Add(time.Duration(f.ExpiresIn) * time.Second)
	if f.ExpiresIn <= 0 {
		deadline = time.Now().Add(10 * time.Minute)
	}

	for {
		select {
		case <-ctx.Done():
			return Credentials{}, ctx.Err()
		case <-time.After(interval):
		}
		if time.Now().After(deadline) {
			return Credentials{}, ErrDeviceExpired
		}

		var out struct {
			ClientToken string `json:"clientToken"`
			Client      struct {
				ID         string `json:"id"`
				ClientHash string `json:"clientHash"`
				Name       string `json:"name"`
				Identity   string `json:"identity"`
			} `json:"client"`
		}
		err := c.do(ctx, http.MethodPost, "/auth/device/token", map[string]string{"deviceCode": f.DeviceCode}, &out)
		if err == nil {
			return Credentials{
				Token: out.ClientToken, ClientID: out.Client.ID, ClientHash: out.Client.ClientHash,
				Name: out.Client.Name, Identity: out.Client.Identity,
			}, nil
		}

		var ae *APIError
		if !errors.As(err, &ae) {
			// Network hiccup: keep trying until the code expires.
			continue
		}
		switch ae.Code {
		case "DEVICE_AUTHORIZATION_PENDING":
		case "DEVICE_SLOW_DOWN":
			interval += 5 * time.Second
		case "DEVICE_DENIED":
			return Credentials{}, ErrDeviceDenied
		case "DEVICE_EXPIRED":
			return Credentials{}, ErrDeviceExpired
		default:
			return Credentials{}, fmt.Errorf("device login failed: %w", err)
		}
	}
}

// Login logs in with a handle and password and registers this machine as a client. It is the
// fallback for headless hosts that cannot open a browser.
func (c *Client) LoginWithPassword(ctx context.Context, identifier, password string, d DeviceInfo) (Credentials, error) {
	var ses struct {
		SessionToken string `json:"sessionToken"`
	}
	if err := c.do(ctx, http.MethodPost, "/auth/login",
		map[string]string{"identifier": identifier, "password": password}, &ses); err != nil {
		return Credentials{}, err
	}
	authed := New(c.base, ses.SessionToken)
	creds, err := authed.register(ctx, map[string]any{
		"name": d.Name, "kind": "cli", "os": d.OS, "arch": d.Arch, "clientVersion": d.Version,
	})
	// The session was only needed to register; do not leave it valid for 24h.
	_ = authed.do(ctx, http.MethodPost, "/auth/logout", nil, nil)
	return creds, err
}

// RegisterWithKey registers this machine using a registration key (headless / CI).
func (c *Client) RegisterWithKey(ctx context.Context, key string, d DeviceInfo) (Credentials, error) {
	return c.register(ctx, map[string]any{
		"registrationKey": key,
		"name":            d.Name, "kind": "cli", "os": d.OS, "arch": d.Arch, "clientVersion": d.Version,
	})
}

func (c *Client) register(ctx context.Context, body map[string]any) (Credentials, error) {
	var out struct {
		ClientToken string `json:"clientToken"`
		Client      struct {
			ID         string `json:"id"`
			ClientHash string `json:"clientHash"`
			Name       string `json:"name"`
			Identity   string `json:"identity"`
		} `json:"client"`
	}
	if err := c.do(ctx, http.MethodPost, "/clients/register", body, &out); err != nil {
		return Credentials{}, err
	}
	return Credentials{
		Token: out.ClientToken, ClientID: out.Client.ID, ClientHash: out.Client.ClientHash,
		Name: out.Client.Name, Identity: out.Client.Identity,
	}, nil
}

// Revoke tells the server to forget this client. Only admins may do that, so a failure is
// reported to the caller but must not block a local logout.
func (c *Client) Revoke(ctx context.Context, clientID string) error {
	return c.do(ctx, http.MethodDelete, "/clients/"+seg(clientID), nil, nil)
}

// Apply stores the credentials in cfg.
func (cr Credentials) Apply(cfg Config) Config {
	cfg.ClientToken, cfg.ClientID, cfg.ClientHash = cr.Token, cr.ClientID, cr.ClientHash
	cfg.Name, cfg.Identity = cr.Name, cr.Identity
	return cfg
}
