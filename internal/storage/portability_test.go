package storage_test

import (
	"testing"

	"github.com/l3nnardwlg/hsc/internal/storage"
)

func TestExportAndImportHouseRoundTrip(t *testing.T) {
	s := openMemory(t)
	if _, err := s.CreateHouse(storage.CreateHouseInput{
		Alias: "alpha", Description: "Alpha project", InitialStackAlias: "Core.v1", Actor: actor("lennard"),
	}); err != nil {
		t.Fatalf("CreateHouse alpha: %v", err)
	}
	if _, err := s.CreateChip(storage.CreateChipInput{
		HouseAlias: "alpha", StackAlias: "Core.v1", Alias: "Spec",
		IndexContent: "# Alpha Spec\n\nV1", Tags: []string{"spec"}, Summary: "init", Actor: actor("lennard"),
	}, defaultPerms()); err != nil {
		t.Fatalf("CreateChip: %v", err)
	}

	snap, err := s.ExportHouse("alpha")
	if err != nil {
		t.Fatalf("ExportHouse: %v", err)
	}
	if snap.FormatVersion != "hsc-export/1.0" || len(snap.Stacks) != 1 || len(snap.Stacks[0].Chips) != 1 {
		t.Fatalf("unexpected export: %+v", snap)
	}

	if _, err := s.CreateHouse(storage.CreateHouseInput{
		Alias: "beta", Description: "Beta target", InitialStackAlias: "Core.v1", Actor: actor("lennard"),
	}); err != nil {
		t.Fatalf("CreateHouse beta: %v", err)
	}

	res1, err := s.ImportHouse("beta", snap, actor("lennard"), defaultPerms())
	if err != nil {
		t.Fatalf("ImportHouse first: %v", err)
	}
	if res1.ChipsCreated != 1 || res1.ChipsUpdated != 0 {
		t.Fatalf("res1 = %+v, want 1 created", res1)
	}

	// Second identical import is idempotent (skipped).
	res2, err := s.ImportHouse("beta", snap, actor("lennard"), defaultPerms())
	if err != nil {
		t.Fatalf("ImportHouse second: %v", err)
	}
	if res2.ChipsSkipped != 1 || res2.ChipsCreated != 0 {
		t.Fatalf("res2 = %+v, want 1 skipped", res2)
	}

	got, err := s.GetChip("beta", "Core.v1", "Spec", defaultPerms())
	if err != nil || got.IndexContent != "# Alpha Spec\n\nV1" {
		t.Fatalf("imported chip mismatch: %+v, %v", got, err)
	}
}
