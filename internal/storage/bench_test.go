package storage_test

import (
	"fmt"
	"testing"

	"github.com/l3nnardwlg/hsc/internal/storage"
)

func BenchmarkCreateAndGetChip(b *testing.B) {
	s, err := storage.Open(storage.Options{DatabasePath: ":memory:"})
	if err != nil {
		b.Fatalf("Open: %v", err)
	}
	defer s.Close()
	a := storage.AuthorAttribution{ID: "u1", DisplayName: "Bench", Handle: "bench", Kind: "human"}
	perms := storage.ChipPermissions{CanRead: true, CanWrite: true, CanApprove: true, CanResolveConflict: true}
	if _, err := s.CreateHouse(storage.CreateHouseInput{Alias: "bench", InitialStackAlias: "Core.v1", Actor: a}); err != nil {
		b.Fatalf("CreateHouse: %v", err)
	}

	b.ResetTimer()
	for i := 0; i < b.N; i++ {
		alias := fmt.Sprintf("Chip-%d", i)
		if _, err := s.CreateChip(storage.CreateChipInput{
			HouseAlias:   "bench",
			StackAlias:   "Core.v1",
			Alias:        alias,
			IndexContent: "# Benchmark Chip\n\nStructured context payload.",
			Summary:      "bench",
			Actor:        a,
		}, perms); err != nil {
			b.Fatalf("CreateChip: %v", err)
		}
		if _, err := s.GetChip("bench", "Core.v1", alias, perms); err != nil {
			b.Fatalf("GetChip: %v", err)
		}
	}
}
