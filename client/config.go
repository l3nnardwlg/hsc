// Package client is the HSC client core: configuration, the REST API client, the device
// login flow, a local SQLite cache and the Brain Sync WebSocket loop. The `hsc` CLI and the
// MCP bridge are thin layers on top of it.
package client

import (
	"encoding/json"
	"errors"
	"fmt"
	"net/url"
	"os"
	"path/filepath"
	"strings"
)

// Version is the client version. Release builds override it with
// -ldflags "-X github.com/l3nnardwlg/hsc/client.Version=1.2.3".
var Version = "1.0.0-rc.1"

// ErrNotConnected means no server/credentials are stored yet.
var ErrNotConnected = errors.New("not connected: run `hsc connect --server <url>` first")

// Config is the per-user client state. It holds a credential, so it is written 0600.
type Config struct {
	Server      string `json:"server"`
	ClientToken string `json:"clientToken"`
	ClientID    string `json:"clientId"`
	ClientHash  string `json:"clientHash"`
	Name        string `json:"name"`
	Identity    string `json:"identity"`
}

// Connected reports whether the config holds usable credentials.
func (c Config) Connected() bool { return c.Server != "" && c.ClientToken != "" }

// ConfigDir returns the directory for config, cache and logs. HSC_HOME overrides the default
// (%AppData%\hsc on Windows, ~/.config/hsc on Linux, ~/Library/Application Support/hsc on macOS).
func ConfigDir() (string, error) {
	if d := strings.TrimSpace(os.Getenv("HSC_HOME")); d != "" {
		return d, nil
	}
	base, err := os.UserConfigDir()
	if err != nil {
		return "", fmt.Errorf("cannot locate a user config directory (set HSC_HOME): %w", err)
	}
	return filepath.Join(base, "hsc"), nil
}

func configPath(dir string) string { return filepath.Join(dir, "config.json") }

// CachePath is the location of the local SQLite cache.
func CachePath(dir string) string { return filepath.Join(dir, "cache.db") }

// LoadConfig reads the stored config. A missing file yields an empty config and no error.
// HSC_SERVER and HSC_TOKEN environment variables override stored values for headless/CI usage.
func LoadConfig(dir string) (Config, error) {
	var c Config
	raw, err := os.ReadFile(configPath(dir))
	if err != nil && !errors.Is(err, os.ErrNotExist) {
		return Config{}, err
	}
	if err == nil {
		if err := json.Unmarshal(raw, &c); err != nil {
			return Config{}, fmt.Errorf("%s is not valid JSON: %w", configPath(dir), err)
		}
	}
	if envSrv := strings.TrimSpace(os.Getenv("HSC_SERVER")); envSrv != "" {
		if norm, err := NormalizeServerURL(envSrv); err == nil {
			c.Server = norm
		}
	}
	if envTok := strings.TrimSpace(os.Getenv("HSC_TOKEN")); envTok != "" {
		c.ClientToken = envTok
		if c.Name == "" {
			c.Name = "env-token"
		}
	}
	return c, nil
}

// Save writes the config atomically (temp file + rename) with owner-only permissions.
func (c Config) Save(dir string) error {
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return err
	}
	raw, err := json.MarshalIndent(c, "", "  ")
	if err != nil {
		return err
	}
	tmp, err := os.CreateTemp(dir, "config-*.tmp")
	if err != nil {
		return err
	}
	defer os.Remove(tmp.Name())
	if err := tmp.Chmod(0o600); err != nil && !errors.Is(err, os.ErrInvalid) {
		tmp.Close()
		return err
	}
	if _, err := tmp.Write(raw); err != nil {
		tmp.Close()
		return err
	}
	if err := tmp.Close(); err != nil {
		return err
	}
	return os.Rename(tmp.Name(), configPath(dir))
}

// ClearCredentials removes the stored token and client identity but keeps the server URL.
func ClearCredentials(dir string) error {
	c, err := LoadConfig(dir)
	if err != nil {
		return err
	}
	c.ClientToken, c.ClientID, c.ClientHash, c.Identity = "", "", "", ""
	return c.Save(dir)
}

// NormalizeServerURL turns user input such as "hsc.example.com" or "http://10.0.0.5:8480/"
// into a base URL without trailing slash. A missing scheme defaults to https.
func NormalizeServerURL(in string) (string, error) {
	s := strings.TrimSpace(in)
	if s == "" {
		return "", errors.New("server address is empty")
	}
	if !strings.Contains(s, "://") {
		s = "https://" + s
	}
	u, err := url.Parse(s)
	if err != nil {
		return "", fmt.Errorf("invalid server address %q: %w", in, err)
	}
	if u.Scheme != "http" && u.Scheme != "https" {
		return "", fmt.Errorf("unsupported scheme %q (use http or https)", u.Scheme)
	}
	if u.Host == "" {
		return "", fmt.Errorf("invalid server address %q: missing host", in)
	}
	u.Path = strings.TrimRight(u.Path, "/")
	u.RawQuery, u.Fragment = "", ""
	return u.String(), nil
}

// StackRef addresses a stack as "house/stack".
type StackRef struct{ House, Stack string }

func (s StackRef) String() string { return s.House + "/" + s.Stack }

// ParseStackRef parses "house/stack".
func ParseStackRef(in string) (StackRef, error) {
	parts := strings.Split(strings.Trim(strings.TrimSpace(in), "/"), "/")
	if len(parts) != 2 || parts[0] == "" || parts[1] == "" {
		return StackRef{}, fmt.Errorf("%q is not a stack address, expected house/stack", in)
	}
	return StackRef{House: parts[0], Stack: parts[1]}, nil
}

// ChipRef addresses a chip as "house/stack/chip". The chip alias may itself contain slashes.
type ChipRef struct{ House, Stack, Chip string }

func (c ChipRef) String() string { return c.House + "/" + c.Stack + "/" + c.Chip }

// ParseChipRef parses "house/stack/chip".
func ParseChipRef(in string) (ChipRef, error) {
	parts := strings.SplitN(strings.Trim(strings.TrimSpace(in), "/"), "/", 3)
	if len(parts) != 3 || parts[0] == "" || parts[1] == "" || parts[2] == "" {
		return ChipRef{}, fmt.Errorf("%q is not a chip address, expected house/stack/chip", in)
	}
	return ChipRef{House: parts[0], Stack: parts[1], Chip: parts[2]}, nil
}
