package config

import (
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"

	"gopkg.in/yaml.v3"
)

// Config holds the complete runtime configuration of an HSC Core Server instance.
type Config struct {
	Server struct {
		Host            string        `yaml:"host"`
		Port            int           `yaml:"port"`
		InstanceName    string        `yaml:"instance_name"`
		PublicURL       string        `yaml:"public_url"`
		Environment     string        `yaml:"environment"`
		StaticDir       string        `yaml:"static_dir"`
		ShutdownTimeout time.Duration `yaml:"shutdown_timeout"`
		CORSOrigins     []string      `yaml:"cors_origins"`
	} `yaml:"server"`

	Storage struct {
		DatabasePath         string `yaml:"database_path"`
		BackupDir            string `yaml:"backup_dir"`
		BackupIntervalHours  int    `yaml:"backup_interval_hours"`
		BackupRetentionCount int    `yaml:"backup_retention_count"`
		MaxIndexSizeKiB      int    `yaml:"max_index_size_kib"`
		BusyTimeoutMs        int    `yaml:"busy_timeout_ms"`
		StrictHouseAliases   bool   `yaml:"strict_house_aliases"`
	} `yaml:"storage"`

	Sync struct {
		TickIntervalMs     int `yaml:"tick_interval_ms"`
		HeartbeatTimeoutMs int `yaml:"heartbeat_timeout_ms"`
		SendBufferSize     int `yaml:"send_buffer_size"`
	} `yaml:"sync"`

	Security struct {
		SessionTTLHours      int     `yaml:"session_ttl_hours"`
		CookieSecure         string  `yaml:"cookie_secure"` // auto, true, false
		RateLimitRPS         float64 `yaml:"rate_limit_rps"`
		RateLimitBurst       int     `yaml:"rate_limit_burst"`
		BootstrapAdminHandle string  `yaml:"bootstrap_admin_handle"`
		BootstrapAdminEmail  string  `yaml:"bootstrap_admin_email"`
		BootstrapAdminPass   string  `yaml:"bootstrap_admin_password"`
		BootstrapHouse       string  `yaml:"bootstrap_house"`
	} `yaml:"security"`

	Log struct {
		Level  string `yaml:"level"`
		Format string `yaml:"format"`
	} `yaml:"log"`
}

// Default returns production-oriented defaults for self-hosted HSC installations.
func Default() Config {
	var cfg Config
	cfg.Server.Host = "0.0.0.0"
	cfg.Server.Port = 8480
	cfg.Server.InstanceName = "hsc.local"
	cfg.Server.PublicURL = "http://localhost:8480"
	cfg.Server.Environment = "Self-Hosted · HSC Core"
	cfg.Server.StaticDir = ""
	cfg.Server.ShutdownTimeout = 10 * time.Second

	cfg.Storage.DatabasePath = "./data/hsc.db"
	cfg.Storage.BackupDir = "./backups"
	cfg.Storage.BackupIntervalHours = 0
	cfg.Storage.BackupRetentionCount = 14
	cfg.Storage.MaxIndexSizeKiB = 512
	cfg.Storage.BusyTimeoutMs = 5000
	cfg.Storage.StrictHouseAliases = true

	cfg.Sync.TickIntervalMs = 3000
	cfg.Sync.HeartbeatTimeoutMs = 45000
	cfg.Sync.SendBufferSize = 256

	cfg.Security.SessionTTLHours = 24
	cfg.Security.CookieSecure = "auto"
	cfg.Security.RateLimitRPS = 200
	cfg.Security.RateLimitBurst = 400

	cfg.Log.Level = "info"
	cfg.Log.Format = "json"
	return cfg
}

// Load reads an optional YAML configuration file and applies HSC_* environment variable overrides.
func Load(yamlPath string) (Config, error) {
	cfg := Default()

	if yamlPath != "" {
		raw, err := os.ReadFile(yamlPath)
		if err != nil && !os.IsNotExist(err) {
			return cfg, err
		}
		if err == nil {
			if err := yaml.Unmarshal(raw, &cfg); err != nil {
				return cfg, err
			}
		}
	}

	applyEnv(&cfg)

	if err := os.MkdirAll(filepath.Dir(cfg.Storage.DatabasePath), 0o750); err != nil {
		return cfg, err
	}
	if err := os.MkdirAll(cfg.Storage.BackupDir, 0o750); err != nil {
		return cfg, err
	}

	return cfg, nil
}

func applyEnv(cfg *Config) {
	if v := os.Getenv("HSC_HOST"); v != "" {
		cfg.Server.Host = v
	}
	if v := os.Getenv("HSC_PORT"); v != "" {
		if n, err := strconv.Atoi(v); err == nil && n > 0 {
			cfg.Server.Port = n
		}
	}
	if v := os.Getenv("HSC_INSTANCE_NAME"); v != "" {
		cfg.Server.InstanceName = v
	}
	if v := os.Getenv("HSC_PUBLIC_URL"); v != "" {
		cfg.Server.PublicURL = strings.TrimRight(v, "/")
	}
	if v := os.Getenv("HSC_ENVIRONMENT"); v != "" {
		cfg.Server.Environment = v
	}
	if v := os.Getenv("HSC_CORS_ORIGINS"); v != "" {
		var origins []string
		for _, part := range strings.Split(v, ",") {
			if trimmed := strings.TrimSpace(part); trimmed != "" {
				origins = append(origins, trimmed)
			}
		}
		if len(origins) > 0 {
			cfg.Server.CORSOrigins = origins
		}
	}
	if v := os.Getenv("HSC_STATIC_DIR"); v != "" {
		cfg.Server.StaticDir = v
	}
	if v := os.Getenv("HSC_DB_PATH"); v != "" {
		cfg.Storage.DatabasePath = v
	}
	if v := os.Getenv("HSC_BACKUP_DIR"); v != "" {
		cfg.Storage.BackupDir = v
	}
	if v := os.Getenv("HSC_BACKUP_INTERVAL_HOURS"); v != "" {
		if n, err := strconv.Atoi(v); err == nil && n >= 0 {
			cfg.Storage.BackupIntervalHours = n
		}
	}
	if v := os.Getenv("HSC_BACKUP_RETENTION_COUNT"); v != "" {
		if n, err := strconv.Atoi(v); err == nil && n > 0 {
			cfg.Storage.BackupRetentionCount = n
		}
	}
	if v := os.Getenv("HSC_MAX_INDEX_KIB"); v != "" {
		if n, err := strconv.Atoi(v); err == nil && n > 0 {
			cfg.Storage.MaxIndexSizeKiB = n
		}
	}
	if v := os.Getenv("HSC_SYNC_TICK_MS"); v != "" {
		if n, err := strconv.Atoi(v); err == nil && n >= 100 {
			cfg.Sync.TickIntervalMs = n
		}
	}
	if v := os.Getenv("HSC_SESSION_TTL_HOURS"); v != "" {
		if n, err := strconv.Atoi(v); err == nil && n > 0 {
			cfg.Security.SessionTTLHours = n
		}
	}
	if v := os.Getenv("HSC_COOKIE_SECURE"); v != "" {
		switch strings.ToLower(strings.TrimSpace(v)) {
		case "auto", "true", "false":
			cfg.Security.CookieSecure = strings.ToLower(strings.TrimSpace(v))
		}
	}
	if v := os.Getenv("HSC_RATE_LIMIT_RPS"); v != "" {
		if f, err := strconv.ParseFloat(v, 64); err == nil && f > 0 {
			cfg.Security.RateLimitRPS = f
		}
	}
	if v := os.Getenv("HSC_RATE_LIMIT_BURST"); v != "" {
		if n, err := strconv.Atoi(v); err == nil && n > 0 {
			cfg.Security.RateLimitBurst = n
		}
	}
	if v := os.Getenv("HSC_BOOTSTRAP_ADMIN_HANDLE"); v != "" {
		cfg.Security.BootstrapAdminHandle = v
	}
	if v := os.Getenv("HSC_BOOTSTRAP_ADMIN_EMAIL"); v != "" {
		cfg.Security.BootstrapAdminEmail = v
	}
	if v := os.Getenv("HSC_BOOTSTRAP_ADMIN_PASSWORD"); v != "" {
		cfg.Security.BootstrapAdminPass = v
	}
	if v := os.Getenv("HSC_BOOTSTRAP_HOUSE"); v != "" {
		cfg.Security.BootstrapHouse = v
	}
	if v := os.Getenv("HSC_LOG_LEVEL"); v != "" {
		cfg.Log.Level = v
	}
	if v := os.Getenv("HSC_LOG_FORMAT"); v != "" {
		cfg.Log.Format = v
	}
}
