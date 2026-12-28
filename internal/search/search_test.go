package search

import (
	"testing"

	"github.com/l3nnardwlg/hsc/internal/storage"
)

func openTestStore(t *testing.T) *storage.Store {
	t.Helper()
	store, err := storage.Open(storage.Options{
		DatabasePath: ":memory:",
	})
	if err != nil {
		t.Fatalf("storage.Open: %v", err)
	}
	t.Cleanup(func() { _ = store.Close() })
	return store
}

func TestSearchFullTextAndACLFiltering(t *testing.T) {
	store := openTestStore(t)
	author := storage.AuthorAttribution{ID: "u1", DisplayName: "Alice", Handle: "alice", Kind: "human"}
	perms := storage.ChipPermissions{CanRead: true, CanWrite: true, CanApprove: true, CanResolveConflict: true}

	if _, err := store.CreateHouse(storage.CreateHouseInput{
		Alias:             "zeitgeist",
		Description:       "Core authentication platform",
		InitialStackAlias: "Auth.v1",
		Actor:             author,
	}); err != nil {
		t.Fatalf("CreateHouse zeitgeist: %v", err)
	}
	if _, err := store.CreateHouse(storage.CreateHouseInput{
		Alias:             "secret",
		Description:       "Restricted vault",
		InitialStackAlias: "main",
		Actor:             author,
	}); err != nil {
		t.Fatalf("CreateHouse secret: %v", err)
	}
	if _, err := store.CreateChip(storage.CreateChipInput{
		HouseAlias:   "zeitgeist",
		StackAlias:   "Auth.v1",
		Alias:        "TokenDesign",
		IndexContent: "JWT rotation strategy with argon2id",
		Tags:         []string{"security", "jwt"},
		Summary:      "initial",
		Actor:        author,
	}, perms); err != nil {
		t.Fatalf("CreateChip zeitgeist: %v", err)
	}
	if _, err := store.CreateChip(storage.CreateChipInput{
		HouseAlias:   "secret",
		StackAlias:   "main",
		Alias:        "VaultKeys",
		IndexContent: "JWT master secret rotation",
		Tags:         []string{"jwt"},
		Summary:      "initial",
		Actor:        author,
	}, perms); err != nil {
		t.Fatalf("CreateChip secret: %v", err)
	}

	eng := New(store.DB())

	// Empty query returns non-nil empty slice.
	empty, err := eng.Query("   ", nil)
	if err != nil {
		t.Fatalf("empty query error: %v", err)
	}
	if empty == nil || len(empty) != 0 {
		t.Fatalf("expected non-nil empty slice, got %#v", empty)
	}

	// Unfiltered search matches both houses' chips by full-text content.
	all, err := eng.Query("jwt", nil)
	if err != nil {
		t.Fatalf("query jwt: %v", err)
	}
	if len(all) != 2 {
		t.Fatalf("expected 2 chip matches for jwt, got %d: %+v", len(all), all)
	}

	// ACL-filtered search excludes restricted house.
	filtered, err := eng.Query("jwt", func(house, _ string) bool {
		return house == "zeitgeist"
	})
	if err != nil {
		t.Fatalf("filtered query jwt: %v", err)
	}
	if len(filtered) != 1 || filtered[0].Title != "TokenDesign" {
		t.Fatalf("expected only TokenDesign, got %+v", filtered)
	}

	// House and stack matches by alias/description.
	houseHits, err := eng.Query("zeitgeist", nil)
	if err != nil {
		t.Fatalf("query zeitgeist: %v", err)
	}
	foundHouse, foundStack := false, false
	for _, item := range houseHits {
		if item.Kind == "house" && item.Title == "zeitgeist" {
			foundHouse = true
		}
		if item.Kind == "stack" && item.HSCIAddress == "/H{zeitgeist}/S{Auth.v1}" {
			foundStack = true
		}
	}
	if !foundHouse || !foundStack {
		t.Fatalf("expected house and stack hits for zeitgeist, got %+v", houseHits)
	}
}
