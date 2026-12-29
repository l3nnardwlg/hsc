package client

import (
	"context"
	"net/http"
)

// BackupSnapshot describes a server-side SQLite backup file.
type BackupSnapshot struct {
	Filename  string `json:"filename"`
	Path      string `json:"path"`
	SizeBytes int64  `json:"sizeBytes"`
	CreatedAt string `json:"createdAt"`
}

// Diagnostics summarizes live server health, storage integrity, and Brain Sync state.
type Diagnostics struct {
	Version         string  `json:"version"`
	ProtocolVersion string  `json:"protocolVersion"`
	UptimeSeconds   int64   `json:"uptimeSeconds"`
	MemorySysMiB    float64 `json:"memorySysMiB"`
	WSSubscribers   int     `json:"wsSubscribers"`
	DBIntegrity     string  `json:"dbIntegrity"`
	DBIntegrityOK   bool    `json:"dbIntegrityOk"`
	StorageBytes    int64   `json:"storageBytes"`
	TotalChips      int     `json:"totalChips"`
	TotalRevisions  int     `json:"totalRevisions"`
	OpenConflicts   int     `json:"openConflicts"`
	BackupCount     int     `json:"backupCount"`
	SyncSeq         int64   `json:"syncSeq"`
}

// ChangePassword updates the current authenticated user's password.
func (c *Client) ChangePassword(ctx context.Context, currentPassword, newPassword string) error {
	return c.do(ctx, http.MethodPost, "/auth/password", map[string]string{
		"currentPassword": currentPassword,
		"newPassword":     newPassword,
	}, nil)
}

// Backups lists backup snapshots stored on the server (admin only).
func (c *Client) Backups(ctx context.Context) ([]BackupSnapshot, error) {
	var out []BackupSnapshot
	return out, c.do(ctx, http.MethodGet, "/backups", nil, &out)
}

// Diagnostics fetches live server diagnostics (admin only).
func (c *Client) Diagnostics(ctx context.Context) (Diagnostics, error) {
	var out Diagnostics
	return out, c.do(ctx, http.MethodGet, "/diagnostics", nil, &out)
}
