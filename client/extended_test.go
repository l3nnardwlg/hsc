package client_test

import (
	"context"
	"path/filepath"
	"testing"

	"github.com/l3nnardwlg/hsc/client"
)

func TestExtendedClientWorkflow(t *testing.T) {
	e := newEnv(t)
	c := client.New(e.ts.URL, e.session)
	ctx := context.Background()

	// CreateHouse + UpdateHouseDescription + CreateStack + UpdateStackDescription.
	h, err := c.CreateHouse(ctx, "atlas", "Atlas initial", "Main.v1")
	if err != nil || h.Alias != "atlas" {
		t.Fatalf("CreateHouse: %+v, %v", h, err)
	}
	h2, err := c.UpdateHouseDescription(ctx, "atlas", "Atlas updated")
	if err != nil || h2.Description != "Atlas updated" {
		t.Fatalf("UpdateHouseDescription: %+v, %v", h2, err)
	}
	st, err := c.CreateStack(ctx, "atlas", "Next.v2", "Next branch", "Main.v1")
	if err != nil || st.Alias != "Next.v2" {
		t.Fatalf("CreateStack: %+v, %v", st, err)
	}
	if _, err := c.UpdateStackDescription(ctx, client.StackRef{House: "atlas", Stack: "Next.v2"}, "Refined branch"); err != nil {
		t.Fatalf("UpdateStackDescription: %v", err)
	}

	// CreateChip -> UpdateChip -> Diff -> RestoreRevision -> Delete -> Undelete.
	ref := client.ChipRef{House: "atlas", Stack: "Main.v1", Chip: "Guide"}
	ch1, err := c.CreateChip(ctx, ref, "line1\n", client.WriteOptions{Summary: "v1"})
	if err != nil {
		t.Fatalf("CreateChip: %v", err)
	}
	ch2, err := c.UpdateChip(ctx, ref, ch1.CurrentRevisionID, "line1\nline2\n", client.WriteOptions{Summary: "v2"})
	if err != nil {
		t.Fatalf("UpdateChip: %v", err)
	}
	diff, err := c.Diff(ctx, ch1.CurrentRevisionID, ch2.CurrentRevisionID)
	if err != nil || diff.Identical {
		t.Fatalf("Diff: %+v, %v", diff, err)
	}
	restored, err := c.RestoreRevision(ctx, ref, ch1.CurrentRevisionID, ch2.CurrentRevisionID)
	if err != nil || restored.IndexContent != "line1\n" {
		t.Fatalf("RestoreRevision: %+v, %v", restored, err)
	}
	if err := c.DeleteChip(ctx, ref, "temp delete"); err != nil {
		t.Fatalf("DeleteChip: %v", err)
	}
	if undel, err := c.UndeleteChip(ctx, ref); err != nil || undel.IndexContent != "line1\n" {
		t.Fatalf("UndeleteChip: %+v, %v", undel, err)
	}

	// ExportHouse -> ImportHouse into testhaus.
	snap, err := c.ExportHouse(ctx, "atlas")
	if err != nil || len(snap) == 0 {
		t.Fatalf("ExportHouse: len=%d err=%v", len(snap), err)
	}
	imp, err := c.ImportHouse(ctx, testHouse, snap)
	if err != nil || imp.ChipsCreated < 1 {
		t.Fatalf("ImportHouse: %+v, %v", imp, err)
	}

	// SyncAll populates local SQLite cache across all visible houses.
	cache, err := client.OpenCache(filepath.Join(t.TempDir(), "syncall.db"))
	if err != nil {
		t.Fatalf("OpenCache: %v", err)
	}
	defer cache.Close()
	chipsSynced, stacksSynced, err := client.SyncAll(ctx, c, cache)
	if err != nil || chipsSynced < 1 || stacksSynced < 2 {
		t.Fatalf("SyncAll: chips=%d stacks=%d err=%v", chipsSynced, stacksSynced, err)
	}

	// Diagnostics & Backups endpoints.
	diag, err := c.Diagnostics(ctx)
	if err != nil || !diag.DBIntegrityOK {
		t.Fatalf("Diagnostics: %+v, %v", diag, err)
	}
	if _, err := c.Backups(ctx); err != nil {
		t.Fatalf("Backups: %v", err)
	}

	// DeleteStack & DeleteHouse cleanup.
	if err := c.DeleteStack(ctx, client.StackRef{House: "atlas", Stack: "Next.v2"}); err != nil {
		t.Fatalf("DeleteStack: %v", err)
	}
	if err := c.DeleteHouse(ctx, "atlas"); err != nil {
		t.Fatalf("DeleteHouse: %v", err)
	}
}
