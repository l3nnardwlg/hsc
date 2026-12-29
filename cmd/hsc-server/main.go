package main

import (
	"context"
	"flag"
	"fmt"
	"log/slog"
	"os"
	"os/signal"
	"runtime"
	"strings"
	"syscall"

	"github.com/l3nnardwlg/hsc/internal/api"
	"github.com/l3nnardwlg/hsc/internal/config"
	"github.com/l3nnardwlg/hsc/internal/server"
	"github.com/l3nnardwlg/hsc/internal/storage"
)

func main() {
	configPath := flag.String("config", os.Getenv("HSC_CONFIG_FILE"), "Optional path to HSC YAML configuration file")
	showVersion := flag.Bool("version", false, "Print hsc-server version and exit")
	checkConfig := flag.Bool("check-config", false, "Validate configuration and exit")
	verifyDB := flag.String("verify-db", "", "Run SQLite integrity_check on a database or backup file and exit")
	restoreFrom := flag.String("restore-from", "", "Atomically restore database from a verified backup snapshot and exit")
	flag.Parse()

	if *showVersion {
		fmt.Printf("hsc-server %s (%s/%s)\n", api.ServerVersion, runtime.GOOS, runtime.GOARCH)
		return
	}
	if *verifyDB != "" {
		if err := storage.VerifyBackupIntegrity(*verifyDB); err != nil {
			slog.Error("database integrity check failed", "path", *verifyDB, "error", err)
			os.Exit(1)
		}
		fmt.Printf("OK: %s passed SQLite integrity_check\n", *verifyDB)
		return
	}

	cfg, err := config.Load(*configPath)
	if err != nil {
		slog.Error("failed to load HSC configuration", "error", err)
		os.Exit(1)
	}
	if *checkConfig {
		fmt.Printf("OK: configuration valid (host=%s port=%d db=%s)\n", cfg.Server.Host, cfg.Server.Port, cfg.Storage.DatabasePath)
		return
	}
	if *restoreFrom != "" {
		if err := storage.RestoreDatabaseFile(*restoreFrom, cfg.Storage.DatabasePath); err != nil {
			slog.Error("database restore failed", "from", *restoreFrom, "to", cfg.Storage.DatabasePath, "error", err)
			os.Exit(1)
		}
		fmt.Printf("OK: restored %s -> %s\n", *restoreFrom, cfg.Storage.DatabasePath)
		return
	}

	logger := buildLogger(cfg.Log.Level, cfg.Log.Format)

	inst, err := server.New(cfg, logger)
	if err != nil {
		logger.Error("failed to initialize HSC Core server", "error", err)
		os.Exit(1)
	}

	sigCtx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	errCh := make(chan error, 1)
	go func() {
		errCh <- inst.ListenAndServe()
	}()

	select {
	case err := <-errCh:
		if err != nil {
			logger.Error("HTTP server exited with error", "error", err)
			os.Exit(1)
		}
	case <-sigCtx.Done():
		logger.Info("received shutdown signal; draining connections and checkpointing SQLite WAL...")
		shutCtx, cancel := context.WithTimeout(context.Background(), cfg.Server.ShutdownTimeout)
		defer cancel()
		if err := inst.Shutdown(shutCtx); err != nil {
			logger.Error("graceful shutdown encountered error", "error", err)
			os.Exit(1)
		}
		logger.Info("HSC Core server stopped cleanly")
	}
}

func buildLogger(levelStr, formatStr string) *slog.Logger {
	var lvl slog.Level
	switch strings.ToLower(strings.TrimSpace(levelStr)) {
	case "debug":
		lvl = slog.LevelDebug
	case "warn", "warning":
		lvl = slog.LevelWarn
	case "error":
		lvl = slog.LevelError
	default:
		lvl = slog.LevelInfo
	}
	opts := &slog.HandlerOptions{Level: lvl}
	if strings.EqualFold(formatStr, "text") {
		return slog.New(slog.NewTextHandler(os.Stdout, opts))
	}
	return slog.New(slog.NewJSONHandler(os.Stdout, opts))
}
