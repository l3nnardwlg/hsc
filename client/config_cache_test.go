package client_test

import (
	"context"
	"path/filepath"
	"testing"

	"github.com/l3nnardwlg/hsc/client"
)

func TestLoadConfigEnvOverrides(t *testing.T) {
	t.Setenv("HSC_SERVER", "https://ci.hsc.example.com/")
	t.Setenv("HSC_TOKEN", "hsc_tok_env_123")

	cfg, err := client.LoadConfig(t.TempDir())
	if err != nil {
		t.Fatalf("LoadConfig: %v", err)
	}
	if !cfg.Connected() || cfg.Server != "https://ci.hsc.example.com" || cfg.ClientToken != "hsc_tok_env_123" {
		t.Fatalf("unexpected env config: %+v", cfg)
	}
}

func TestCacheClear(t *testing.T) {
	cache, err := client.OpenCache(filepath.Join(t.TempDir(), "cache.db"))
	if err != nil {
		t.Fatalf("OpenCache: %v", err)
	}
	defer cache.Close()

	ctx := context.Background()
	ref := client.StackRef{House: "h", Stack: "s"}
	if err := cache.Track(ctx, ref); err != nil {
		t.Fatalf("Track: %v", err)
	}
	if err := cache.PutChip(ctx, client.Chip{
		HouseAlias: "h", StackAlias: "s", Alias: "c1", IndexContent: "body", CurrentRevisionID: "v:1",
	}); err != nil {
		t.Fatalf("PutChip: %v", err)
	}
	if err := cache.Clear(ctx); err != nil {
		t.Fatalf("Clear: %v", err)
	}
	st, err := cache.Stats(ctx)
	if err != nil || st.Chips != 0 || st.Stacks != 0 {
		t.Fatalf("after Clear: stats=%+v err=%v", st, err)
	}
}
