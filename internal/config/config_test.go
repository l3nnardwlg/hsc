package config

import (
	"os"
	"path/filepath"
	"testing"
)

func TestDefault(t *testing.T) {
	cfg := Default()
	if cfg.Server.Host != "0.0.0.0" {
		t.Fatalf("expected default host 0.0.0.0, got %q", cfg.Server.Host)
	}
	if cfg.Server.Port != 8480 {
		t.Fatalf("expected default port 8480, got %d", cfg.Server.Port)
	}
	if cfg.Storage.MaxIndexSizeKiB != 512 {
		t.Fatalf("expected default max index size 512, got %d", cfg.Storage.MaxIndexSizeKiB)
	}
	if cfg.Sync.TickIntervalMs != 3000 {
		t.Fatalf("expected default tick interval 3000, got %d", cfg.Sync.TickIntervalMs)
	}
	if cfg.Security.SessionTTLHours != 24 {
		t.Fatalf("expected default session ttl 24h, got %d", cfg.Security.SessionTTLHours)
	}
}

func TestLoadYAMLAndEnvOverrides(t *testing.T) {
	tmp := t.TempDir()
	dbPath := filepath.Join(tmp, "db", "hsc.db")
	backupDir := filepath.Join(tmp, "backups")
	yamlPath := filepath.Join(tmp, "hsc.yaml")

	yamlBody := `server:
  host: "127.0.0.1"
  port: 9000
  instance_name: "yaml-instance"
storage:
  database_path: "` + filepath.ToSlash(dbPath) + `"
  backup_dir: "` + filepath.ToSlash(backupDir) + `"
`
	if err := os.WriteFile(yamlPath, []byte(yamlBody), 0o600); err != nil {
		t.Fatalf("write yaml: %v", err)
	}

	t.Setenv("HSC_PORT", "9123")
	t.Setenv("HSC_PUBLIC_URL", "https://hsc.example.com/")
	t.Setenv("HSC_ENVIRONMENT", "Production")
	t.Setenv("HSC_CORS_ORIGINS", "https://a.example.com, https://b.example.com ")
	t.Setenv("HSC_MAX_INDEX_KIB", "1024")
	t.Setenv("HSC_SYNC_TICK_MS", "1500")
	t.Setenv("HSC_SESSION_TTL_HOURS", "48")
	t.Setenv("HSC_COOKIE_SECURE", "true")
	t.Setenv("HSC_BACKUP_INTERVAL_HOURS", "6")
	t.Setenv("HSC_BACKUP_RETENTION_COUNT", "30")
	t.Setenv("HSC_RATE_LIMIT_RPS", "50.5")
	t.Setenv("HSC_RATE_LIMIT_BURST", "120")
	t.Setenv("HSC_LOG_LEVEL", "debug")

	cfg, err := Load(yamlPath)
	if err != nil {
		t.Fatalf("Load failed: %v", err)
	}

	if cfg.Server.Host != "127.0.0.1" {
		t.Errorf("host = %q, want 127.0.0.1", cfg.Server.Host)
	}
	if cfg.Server.Port != 9123 {
		t.Errorf("port = %d, want 9123", cfg.Server.Port)
	}
	if cfg.Server.InstanceName != "yaml-instance" {
		t.Errorf("instance_name = %q, want yaml-instance", cfg.Server.InstanceName)
	}
	if cfg.Server.PublicURL != "https://hsc.example.com" {
		t.Errorf("public_url = %q, want trailing slash trimmed", cfg.Server.PublicURL)
	}
	if cfg.Server.Environment != "Production" {
		t.Errorf("environment = %q, want Production", cfg.Server.Environment)
	}
	if len(cfg.Server.CORSOrigins) != 2 || cfg.Server.CORSOrigins[0] != "https://a.example.com" || cfg.Server.CORSOrigins[1] != "https://b.example.com" {
		t.Errorf("cors_origins = %v, want 2 trimmed origins", cfg.Server.CORSOrigins)
	}
	if cfg.Storage.MaxIndexSizeKiB != 1024 {
		t.Errorf("max_index_size_kib = %d, want 1024", cfg.Storage.MaxIndexSizeKiB)
	}
	if cfg.Sync.TickIntervalMs != 1500 {
		t.Errorf("tick_interval_ms = %d, want 1500", cfg.Sync.TickIntervalMs)
	}
	if cfg.Security.SessionTTLHours != 48 {
		t.Errorf("session_ttl_hours = %d, want 48", cfg.Security.SessionTTLHours)
	}
	if cfg.Security.CookieSecure != "true" {
		t.Errorf("cookie_secure = %q, want true", cfg.Security.CookieSecure)
	}
	if cfg.Storage.BackupIntervalHours != 6 || cfg.Storage.BackupRetentionCount != 30 {
		t.Errorf("backup schedule = (%d, %d), want (6, 30)", cfg.Storage.BackupIntervalHours, cfg.Storage.BackupRetentionCount)
	}
	if cfg.Security.RateLimitRPS != 50.5 || cfg.Security.RateLimitBurst != 120 {
		t.Errorf("rate limit = (%v, %d), want (50.5, 120)", cfg.Security.RateLimitRPS, cfg.Security.RateLimitBurst)
	}
	if cfg.Log.Level != "debug" {
		t.Errorf("log level = %q, want debug", cfg.Log.Level)
	}
	if _, err := os.Stat(filepath.Dir(dbPath)); err != nil {
		t.Errorf("expected db dir created: %v", err)
	}
	if _, err := os.Stat(backupDir); err != nil {
		t.Errorf("expected backup dir created: %v", err)
	}
}

func TestLoadMissingAndInvalidYAML(t *testing.T) {
	tmp := t.TempDir()
	t.Setenv("HSC_DB_PATH", filepath.Join(tmp, "data", "hsc.db"))
	t.Setenv("HSC_BACKUP_DIR", filepath.Join(tmp, "backups"))

	if _, err := Load(filepath.Join(tmp, "does-not-exist.yaml")); err != nil {
		t.Fatalf("missing yaml should fall back to defaults, got: %v", err)
	}

	badPath := filepath.Join(tmp, "bad.yaml")
	if err := os.WriteFile(badPath, []byte("server:\n  port: [not-an-int\n"), 0o600); err != nil {
		t.Fatalf("write bad yaml: %v", err)
	}
	if _, err := Load(badPath); err == nil {
		t.Fatalf("expected error on invalid YAML")
	}
}
