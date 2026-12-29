package server

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"fmt"
	"log/slog"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"github.com/l3nnardwlg/hsc/internal/acl"
	"github.com/l3nnardwlg/hsc/internal/api"
	"github.com/l3nnardwlg/hsc/internal/auth"
	"github.com/l3nnardwlg/hsc/internal/config"
	"github.com/l3nnardwlg/hsc/internal/events"
	"github.com/l3nnardwlg/hsc/internal/metrics"
	"github.com/l3nnardwlg/hsc/internal/search"
	"github.com/l3nnardwlg/hsc/internal/storage"
	hscsync "github.com/l3nnardwlg/hsc/internal/sync"
)

// Instance encapsulates a complete running HSC Core Server (storage, sync hub, auth, HTTP mux).
type Instance struct {
	Config  config.Config
	Store   *storage.Store
	Auth    *auth.Service
	ACL     *acl.Evaluator
	SyncHub *hscsync.Hub
	Metrics *metrics.Registry
	Bus     *events.Bus
	Logger  *slog.Logger
	Handler http.Handler

	httpServer *http.Server
	hubCancel  context.CancelFunc
	hubDone    chan struct{}
}

// New initializes all HSC Core subsystems, runs migrations, applies optional bootstrap setup,
// and starts the Brain Sync background hub.
func New(cfg config.Config, logger *slog.Logger) (*Instance, error) {
	if logger == nil {
		logger = slog.Default()
	}

	bus := events.NewBus()
	m := metrics.New()

	store, err := storage.Open(storage.Options{
		DatabasePath:       cfg.Storage.DatabasePath,
		BackupDir:          cfg.Storage.BackupDir,
		BusyTimeoutMs:      cfg.Storage.BusyTimeoutMs,
		StrictHouseAliases: cfg.Storage.StrictHouseAliases,
		MaxIndexSizeKiB:    cfg.Storage.MaxIndexSizeKiB,
		Bus:                bus,
		Metrics:            m,
	})
	if err != nil {
		return nil, err
	}

	evaluator := acl.NewEvaluator(store.DB())
	authSvc := auth.NewService(store, evaluator, m, cfg.Security.SessionTTLHours)
	searchEng := search.New(store.DB())

	// Optional headless first-run bootstrap via YAML / HSC_BOOTSTRAP_* env variables (Package 2.1)
	if authSvc.OnboardingRequired() && cfg.Security.BootstrapAdminHandle != "" && cfg.Security.BootstrapAdminPass != "" {
		_, _, bootErr := authSvc.CompleteOnboarding(auth.OnboardingPayload{
			InstanceName:    cfg.Server.InstanceName,
			AdminHandle:     cfg.Security.BootstrapAdminHandle,
			AdminEmail:      cfg.Security.BootstrapAdminEmail,
			AdminPassword:   cfg.Security.BootstrapAdminPass,
			FirstHouseAlias: cfg.Security.BootstrapHouse,
		}, "127.0.0.1", "hsc-bootstrap")
		if bootErr != nil {
			logger.Warn("headless bootstrap failed", "error", bootErr)
		} else {
			logger.Info("completed automatic first-run bootstrap", "admin", cfg.Security.BootstrapAdminHandle)
		}
	}

	hub := hscsync.NewHub(hscsync.Options{
		Store:          store,
		Auth:           authSvc,
		ACL:            evaluator,
		Bus:            bus,
		Metrics:        m,
		Logger:         logger,
		TickIntervalMs: cfg.Sync.TickIntervalMs,
		ReadTimeoutMs:  cfg.Sync.HeartbeatTimeoutMs,
		SendBufferSize: cfg.Sync.SendBufferSize,
	})

	hubCtx, hubCancel := context.WithCancel(context.Background())
	hubDone := make(chan struct{})
	go func() {
		defer close(hubDone)
		go runMaintenanceLoop(hubCtx, store, authSvc, cfg, logger)
		hub.Run(hubCtx)
	}()

	mux := http.NewServeMux()
	apiHandler := api.NewHandler(api.Dependencies{
		Config:  cfg,
		Store:   store,
		Auth:    authSvc,
		ACL:     evaluator,
		Search:  searchEng,
		SyncHub: hub,
		Metrics: m,
	})
	apiHandler.RegisterRoutes(mux)

	// Optional static SPA serving when `HSC_STATIC_DIR` points to compiled `console/dist`
	if cfg.Server.StaticDir != "" {
		mountStaticSPA(mux, cfg.Server.StaticDir)
	}

	limiter := newIPRateLimiter(cfg.Security.RateLimitRPS, cfg.Security.RateLimitBurst)
	wrapped := withMiddleware(mux, m, limiter, logger, cfg.Server.CORSOrigins)

	return &Instance{
		Config:    cfg,
		Store:     store,
		Auth:      authSvc,
		ACL:       evaluator,
		SyncHub:   hub,
		Metrics:   m,
		Bus:       bus,
		Logger:    logger,
		Handler:   wrapped,
		hubCancel: hubCancel,
		hubDone:   hubDone,
	}, nil
}

// ListenAndServe starts the HTTP server on `cfg.Server.Host:cfg.Server.Port`.
func (inst *Instance) ListenAndServe() error {
	addr := fmt.Sprintf("%s:%d", inst.Config.Server.Host, inst.Config.Server.Port)
	inst.httpServer = &http.Server{
		Addr:              addr,
		Handler:           inst.Handler,
		ReadHeaderTimeout: 10 * time.Second,
	}
	inst.Logger.Info("HSC Core server listening", "addr", addr, "db", inst.Config.Storage.DatabasePath)
	err := inst.httpServer.ListenAndServe()
	if err != nil && err != http.ErrServerClosed {
		return err
	}
	return nil
}

func runMaintenanceLoop(ctx context.Context, store *storage.Store, authSvc *auth.Service, cfg config.Config, logger *slog.Logger) {
	cleanupTicker := time.NewTicker(15 * time.Minute)
	defer cleanupTicker.Stop()

	var backupCh <-chan time.Time
	var backupTicker *time.Ticker
	if cfg.Storage.BackupIntervalHours > 0 {
		backupTicker = time.NewTicker(time.Duration(cfg.Storage.BackupIntervalHours) * time.Hour)
		defer backupTicker.Stop()
		backupCh = backupTicker.C
	}

	for {
		select {
		case <-ctx.Done():
			return
		case <-cleanupTicker.C:
			sRemoved, dRemoved := authSvc.CleanupExpired()
			if sRemoved > 0 || dRemoved > 0 {
				logger.Info("pruned expired auth records", "sessions", sRemoved, "deviceCodes", dRemoved)
			}
		case <-backupCh:
			snap, err := store.CreateBackup()
			if err != nil {
				logger.Warn("scheduled backup failed", "error", err)
				continue
			}
			pruned, _ := store.PruneBackups(cfg.Storage.BackupRetentionCount)
			logger.Info("scheduled backup completed", "snapshot", snap, "pruned", pruned)
		}
	}
}

// Shutdown drains active HTTP and WebSocket connections and checkpoints SQLite WAL cleanly.
func (inst *Instance) Shutdown(ctx context.Context) error {
	inst.hubCancel()
	if inst.httpServer != nil {
		_ = inst.httpServer.Shutdown(ctx)
	}
	select {
	case <-inst.hubDone:
	case <-ctx.Done():
	}
	return inst.Store.Close()
}

func mountStaticSPA(mux *http.ServeMux, staticDir string) {
	fsHandler := http.FileServer(http.Dir(staticDir))
	mux.HandleFunc("GET /", func(w http.ResponseWriter, r *http.Request) {
		cleanPath := filepath.Clean(strings.TrimPrefix(r.URL.Path, "/"))
		if cleanPath == "." {
			http.ServeFile(w, r, filepath.Join(staticDir, "index.html"))
			return
		}
		candidate := filepath.Join(staticDir, cleanPath)
		if info, err := os.Stat(candidate); err == nil && !info.IsDir() {
			fsHandler.ServeHTTP(w, r)
			return
		}
		http.ServeFile(w, r, filepath.Join(staticDir, "index.html"))
	})
}

type tokenBucket struct {
	tokens   float64
	lastTime time.Time
}

type ipRateLimiter struct {
	rps     float64
	burst   float64
	mu      sync.Mutex
	buckets map[string]*tokenBucket
}

func newIPRateLimiter(rps float64, burst int) *ipRateLimiter {
	if rps <= 0 {
		rps = 200
	}
	if burst <= 0 {
		burst = 400
	}
	return &ipRateLimiter{
		rps:     rps,
		burst:   float64(burst),
		buckets: make(map[string]*tokenBucket),
	}
}

func (l *ipRateLimiter) allow(ip string) bool {
	now := time.Now()
	l.mu.Lock()
	defer l.mu.Unlock()

	if len(l.buckets) > 4096 {
		l.buckets = make(map[string]*tokenBucket)
	}
	b, ok := l.buckets[ip]
	if !ok {
		l.buckets[ip] = &tokenBucket{tokens: l.burst - 1, lastTime: now}
		return true
	}
	elapsed := now.Sub(b.lastTime).Seconds()
	b.lastTime = now
	b.tokens += elapsed * l.rps
	if b.tokens > l.burst {
		b.tokens = l.burst
	}
	if b.tokens < 1.0 {
		return false
	}
	b.tokens -= 1.0
	return true
}

func newRequestID() string {
	var b [8]byte
	_, _ = rand.Read(b[:])
	return "req-" + hex.EncodeToString(b[:])
}

func withMiddleware(next http.Handler, m *metrics.Registry, limiter *ipRateLimiter, logger *slog.Logger, corsOrigins []string) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		m.IncHTTPRequests()

		reqID := strings.TrimSpace(r.Header.Get("X-Request-Id"))
		if reqID == "" || len(reqID) > 128 {
			reqID = newRequestID()
		}
		w.Header().Set("X-Request-Id", reqID)
		w.Header().Set("X-Content-Type-Options", "nosniff")
		w.Header().Set("X-Frame-Options", "DENY")
		w.Header().Set("Referrer-Policy", "same-origin")
		w.Header().Set("Permissions-Policy", "camera=(), microphone=(), geolocation=()")

		origin := r.Header.Get("Origin")
		if origin != "" && len(corsOrigins) > 0 {
			for _, allowed := range corsOrigins {
				if allowed == "*" || strings.EqualFold(allowed, origin) {
					w.Header().Set("Access-Control-Allow-Origin", origin)
					w.Header().Set("Access-Control-Allow-Credentials", "true")
					w.Header().Set("Access-Control-Allow-Headers", "Content-Type, Authorization, If-Match, X-HSC-Agent-ID, X-HSC-Agent-Name, X-HSC-Agent-Model, X-HSC-Client-Hash")
					w.Header().Set("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS")
					break
				}
			}
			if r.Method == http.MethodOptions {
				w.WriteHeader(http.StatusNoContent)
				return
			}
		}

		// Exempt WebSocket upgrades and internal health/metrics checks from per-request token bucket rejection
		if r.URL.Path != "/api/v1/sync" && r.URL.Path != "/healthz" && r.URL.Path != "/readyz" && r.URL.Path != "/metrics" {
			ip := auth.ClientIPFromAddr(r.RemoteAddr)
			if !limiter.allow(ip) {
				m.IncHTTPErrors()
				w.Header().Set("Content-Type", "application/json; charset=utf-8")
				w.WriteHeader(http.StatusTooManyRequests)
				_, _ = w.Write([]byte(`{"code":"RATE_LIMITED","message":"Rate limit exceeded. Slow down request frequency."}`))
				return
			}
		}

		start := time.Now()
		next.ServeHTTP(w, r)
		if r.URL.Path != "/healthz" && r.URL.Path != "/readyz" {
			logger.Debug("http request", "requestId", reqID, "method", r.Method, "path", r.URL.Path, "durationMs", time.Since(start).Milliseconds())
		}
	})
}
