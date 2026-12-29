package storage_test

import (
	"os"
	"path/filepath"
	"sync"
	"testing"

	"github.com/l3nnardwlg/hsc/internal/storage"
)

// openMemory returns an in-memory Store with strict house aliases disabled,
// ready for use in isolated tests.
func openMemory(t *testing.T) *storage.Store {
	t.Helper()
	s, err := storage.Open(storage.Options{
		DatabasePath:       ":memory:",
		StrictHouseAliases: false,
	})
	if err != nil {
		t.Fatalf("storage.Open in-memory: %v", err)
	}
	t.Cleanup(func() { _ = s.Close() })
	return s
}

func actor(handle string) storage.AuthorAttribution {
	return storage.AuthorAttribution{
		ID:          "user:" + handle,
		DisplayName: handle,
		Handle:      handle,
		Kind:        "human",
	}
}

func defaultPerms() storage.ChipPermissions {
	return storage.ChipPermissions{
		CanRead: true, CanWrite: true, CanApprove: true, CanResolveConflict: true,
	}
}

// ─── House CRUD ─────────────────────────────────────────────────────────────

func TestCreateAndGetHouse(t *testing.T) {
	s := openMemory(t)

	house, err := s.CreateHouse(storage.CreateHouseInput{
		Alias:             "zeitgeist",
		Description:       "Test house",
		InitialStackAlias: "Core.v1",
		Actor:             actor("lennard"),
	})
	if err != nil {
		t.Fatalf("CreateHouse: %v", err)
	}
	if house.Alias != "zeitgeist" {
		t.Errorf("alias = %q, want zeitgeist", house.Alias)
	}

	got, err := s.GetHouse("zeitgeist")
	if err != nil {
		t.Fatalf("GetHouse: %v", err)
	}
	if got.Alias != house.Alias {
		t.Errorf("GetHouse alias = %q, want %q", got.Alias, house.Alias)
	}
}

func TestCreateHouse_DuplicateRejected(t *testing.T) {
	s := openMemory(t)
	in := storage.CreateHouseInput{Alias: "dupe", InitialStackAlias: "S.v1", Actor: actor("a")}
	if _, err := s.CreateHouse(in); err != nil {
		t.Fatalf("first CreateHouse: %v", err)
	}
	if _, err := s.CreateHouse(in); err == nil {
		t.Error("expected error on duplicate house alias")
	}
}

// ─── Stack CRUD ─────────────────────────────────────────────────────────────

func TestCreateAndListStacks(t *testing.T) {
	s := openMemory(t)
	if _, err := s.CreateHouse(storage.CreateHouseInput{
		Alias: "h", InitialStackAlias: "S.v1", Actor: actor("a"),
	}); err != nil {
		t.Fatalf("CreateHouse: %v", err)
	}

	if _, err := s.CreateStack(storage.CreateStackInput{
		HouseAlias: "h", Alias: "S.v2", Description: "Second stack", Actor: actor("a"),
	}); err != nil {
		t.Fatalf("CreateStack: %v", err)
	}

	stacks, err := s.ListStacks("h")
	if err != nil {
		t.Fatalf("ListStacks: %v", err)
	}
	if len(stacks) < 2 {
		t.Errorf("expected at least 2 stacks, got %d", len(stacks))
	}
}

// ─── Chip CRUD ───────────────────────────────────────────────────────────────

func TestCreateAndGetChip(t *testing.T) {
	s := openMemory(t)
	if _, err := s.CreateHouse(storage.CreateHouseInput{
		Alias: "h", InitialStackAlias: "S.v1", Actor: actor("a"),
	}); err != nil {
		t.Fatalf("CreateHouse: %v", err)
	}

	chip, err := s.CreateChip(storage.CreateChipInput{
		HouseAlias:   "h",
		StackAlias:   "S.v1",
		Alias:        "My Decision",
		IndexContent: "# Decision\n\nWe chose Go.",
		Summary:      "initial",
		Actor:        actor("lennard"),
	}, defaultPerms())
	if err != nil {
		t.Fatalf("CreateChip: %v", err)
	}
	if chip.CurrentRevisionID == "" {
		t.Error("expected non-empty CurrentRevisionID after create")
	}

	got, err := s.GetChip("h", "S.v1", "My Decision", defaultPerms())
	if err != nil {
		t.Fatalf("GetChip: %v", err)
	}
	if got.IndexContent != "# Decision\n\nWe chose Go." {
		t.Errorf("content mismatch: %q", got.IndexContent)
	}
}

// ─── Revision History ────────────────────────────────────────────────────────

func TestRevisionHistory(t *testing.T) {
	s := openMemory(t)
	if _, err := s.CreateHouse(storage.CreateHouseInput{
		Alias: "h", InitialStackAlias: "S.v1", Actor: actor("a"),
	}); err != nil {
		t.Fatalf("CreateHouse: %v", err)
	}
	chip, err := s.CreateChip(storage.CreateChipInput{
		HouseAlias: "h", StackAlias: "S.v1", Alias: "chip",
		IndexContent: "v1", Summary: "initial", Actor: actor("a"),
	}, defaultPerms())
	if err != nil {
		t.Fatalf("CreateChip: %v", err)
	}

	for i, content := range []string{"v2", "v3"} {
		updated, err := s.UpdateChipIndex(storage.UpdateChipInput{
			HouseAlias:         "h",
			StackAlias:         "S.v1",
			ChipAlias:          "chip",
			ExpectedRevisionID: chip.CurrentRevisionID,
			IndexContent:       content,
			Summary:            "update",
			Actor:              actor("a"),
		}, defaultPerms())
		if err != nil {
			t.Fatalf("UpdateChipIndex #%d: %v", i+1, err)
		}
		chip = updated
	}

	revs, err := s.ListRevisions("h", "S.v1", "chip")
	if err != nil {
		t.Fatalf("ListRevisions: %v", err)
	}
	if len(revs) < 3 {
		t.Errorf("expected ≥ 3 revisions (create + 2 updates), got %d", len(revs))
	}
}

// ─── Conflict Detection ───────────────────────────────────────────────────────

func TestConflictDetection_ConcurrentWrites(t *testing.T) {
	s := openMemory(t)
	if _, err := s.CreateHouse(storage.CreateHouseInput{
		Alias: "h", InitialStackAlias: "S.v1", Actor: actor("a"),
	}); err != nil {
		t.Fatalf("CreateHouse: %v", err)
	}
	chip, err := s.CreateChip(storage.CreateChipInput{
		HouseAlias:   "h",
		StackAlias:   "S.v1",
		Alias:        "shared",
		IndexContent: "baseline",
		Summary:      "initial",
		Actor:        actor("seed"),
	}, defaultPerms())
	if err != nil {
		t.Fatalf("CreateChip: %v", err)
	}

	baseRev := chip.CurrentRevisionID
	const numConcurrent = 8
	var (
		wg         sync.WaitGroup
		muOK       sync.Mutex
		okCount    int
		cfvCount   int
	)

	for i := 0; i < numConcurrent; i++ {
		wg.Add(1)
		agentHandle := "agent-concurrent"
		content := "content"
		go func() {
			defer wg.Done()
			act := storage.AuthorAttribution{
				ID: "agent-id", Handle: agentHandle, Kind: "agent",
				ClientHash: "hashXX",
			}
			_, err := s.UpdateChipIndex(storage.UpdateChipInput{
				HouseAlias:                 "h",
				StackAlias:                 "S.v1",
				ChipAlias:                  "shared",
				ExpectedRevisionID:         baseRev,
				IndexContent:               content,
				Summary:                    "concurrent write",
				Actor:                      act,
				PreserveConflictOnMismatch: true,
			}, defaultPerms())

			muOK.Lock()
			defer muOK.Unlock()
			if err == nil {
				okCount++
			} else {
				// ConflictDetectedError or similar
				cfvCount++
			}
		}()
	}
	wg.Wait()

	// Exactly one write must win; the rest become conflict variants
	if okCount == 0 {
		t.Error("expected at least one write to succeed")
	}
	if okCount > 1 {
		t.Errorf("expected exactly one canonical winner, got %d", okCount)
	}
	if cfvCount != numConcurrent-1 {
		t.Logf("canonical wins: %d, conflict variants: %d (total: %d)", okCount, cfvCount, numConcurrent)
	}

	// Verify open conflicts appear in list
	conflicts, err := s.ListOpenConflicts("h")
	if err != nil {
		t.Fatalf("ListOpenConflicts: %v", err)
	}
	conflicted := false
	for _, c := range conflicts {
		if c.Alias == "shared" {
			conflicted = true
		}
	}
	if !conflicted {
		t.Error("expected shared chip to appear in open conflicts list")
	}
}

// ─── Persistence across Store Close/Reopen ───────────────────────────────────

func TestPersistence_RestartSurvival(t *testing.T) {
	dir := t.TempDir()
	dbPath := filepath.Join(dir, "hsc.db")

	// --- First Store session: write data
	s1, err := storage.Open(storage.Options{DatabasePath: dbPath})
	if err != nil {
		t.Fatalf("open s1: %v", err)
	}
	if _, err := s1.CreateHouse(storage.CreateHouseInput{
		Alias: "persist", InitialStackAlias: "S.v1", Actor: actor("a"),
	}); err != nil {
		t.Fatalf("CreateHouse in s1: %v", err)
	}
	if _, err := s1.CreateChip(storage.CreateChipInput{
		HouseAlias: "persist", StackAlias: "S.v1", Alias: "survived",
		IndexContent: "this data must survive", Summary: "initial", Actor: actor("a"),
	}, defaultPerms()); err != nil {
		t.Fatalf("CreateChip in s1: %v", err)
	}
	if err := s1.Close(); err != nil {
		t.Fatalf("close s1: %v", err)
	}

	// --- Second Store session: verify data exists
	s2, err := storage.Open(storage.Options{DatabasePath: dbPath})
	if err != nil {
		t.Fatalf("open s2 (restart): %v", err)
	}
	defer s2.Close()

	chip, err := s2.GetChip("persist", "S.v1", "survived", defaultPerms())
	if err != nil {
		t.Fatalf("GetChip after restart: %v", err)
	}
	if chip.IndexContent != "this data must survive" {
		t.Errorf("content after restart: %q, want %q", chip.IndexContent, "this data must survive")
	}
}

// ─── Backup and Restore ──────────────────────────────────────────────────────

func TestBackupAndRestoreIntegrity(t *testing.T) {
	dir := t.TempDir()
	dbPath := filepath.Join(dir, "hsc.db")

	s, err := storage.Open(storage.Options{
		DatabasePath: dbPath,
		BackupDir:    filepath.Join(dir, "backups"),
	})
	if err != nil {
		t.Fatalf("open store: %v", err)
	}
	defer s.Close()

	if _, err := s.CreateHouse(storage.CreateHouseInput{
		Alias: "bkp", InitialStackAlias: "S.v1", Actor: actor("a"),
	}); err != nil {
		t.Fatalf("CreateHouse: %v", err)
	}

	snapshotPath, err := s.CreateBackup()
	if err != nil {
		t.Fatalf("CreateBackup: %v", err)
	}
	if snapshotPath == "" {
		t.Fatal("expected non-empty snapshot path")
	}
	if _, statErr := os.Stat(snapshotPath); statErr != nil {
		t.Fatalf("snapshot file not found at %s: %v", snapshotPath, statErr)
	}

	if err := storage.VerifyBackupIntegrity(snapshotPath); err != nil {
		t.Errorf("VerifyBackupIntegrity: %v", err)
	}
}

// ─── Permission Isolation ────────────────────────────────────────────────────

func TestChipPermissions_FlaggedInResponse(t *testing.T) {
	s := openMemory(t)
	if _, err := s.CreateHouse(storage.CreateHouseInput{
		Alias: "h", InitialStackAlias: "S.v1", Actor: actor("a"),
	}); err != nil {
		t.Fatalf("CreateHouse: %v", err)
	}
	if _, err := s.CreateChip(storage.CreateChipInput{
		HouseAlias:   "h",
		StackAlias:   "S.v1",
		Alias:        "flagged-chip",
		IndexContent: "content",
		Summary:      "initial",
		Actor:        actor("a"),
	}, defaultPerms()); err != nil {
		t.Fatalf("CreateChip: %v", err)
	}

	// ChipPermissions are stored on the returned Chip, allowing the API layer to enforce them.
	readOnlyPerms := storage.ChipPermissions{CanRead: true, CanWrite: false}
	chip, err := s.GetChip("h", "S.v1", "flagged-chip", readOnlyPerms)
	if err != nil {
		t.Fatalf("GetChip: %v", err)
	}
	if chip.Permissions.CanWrite {
		t.Error("expected Permissions.CanWrite = false on returned chip")
	}
	if !chip.Permissions.CanRead {
		t.Error("expected Permissions.CanRead = true on returned chip")
	}
}

// ─── Full-Text Search ─────────────────────────────────────────────────────────

func TestStorageStats(t *testing.T) {
	s := openMemory(t)
	if _, err := s.CreateHouse(storage.CreateHouseInput{
		Alias: "h", InitialStackAlias: "S.v1", Actor: actor("a"),
	}); err != nil {
		t.Fatalf("CreateHouse: %v", err)
	}
	for _, alias := range []string{"chip1", "chip2", "chip3"} {
		if _, err := s.CreateChip(storage.CreateChipInput{
			HouseAlias:   "h",
			StackAlias:   "S.v1",
			Alias:        alias,
			IndexContent: "content of " + alias,
			Summary:      "initial",
			Actor:        actor("a"),
		}, defaultPerms()); err != nil {
			t.Fatalf("CreateChip %s: %v", alias, err)
		}
	}

	_, totalChips, _, _ := s.StorageStats()
	if totalChips < 3 {
		t.Errorf("expected ≥ 3 chips in storage stats, got %d", totalChips)
	}
}

func TestListAndPruneBackups(t *testing.T) {
	dir := t.TempDir()
	dbPath := filepath.Join(dir, "live.db")
	backupDir := filepath.Join(dir, "backups")
	s, err := storage.Open(storage.Options{DatabasePath: dbPath, BackupDir: backupDir})
	if err != nil {
		t.Fatalf("Open: %v", err)
	}
	defer s.Close()

	for _, name := range []string{"hsc-20260101.db", "hsc-20260102.db", "hsc-20260103.db"} {
		if err := os.WriteFile(filepath.Join(backupDir, name), []byte("sqlite-mock"), 0o640); err != nil {
			t.Fatalf("write snapshot: %v", err)
		}
	}
	snaps, err := s.ListBackups()
	if err != nil || len(snaps) != 3 {
		t.Fatalf("ListBackups = %d, %v; want 3", len(snaps), err)
	}
	removed, err := s.PruneBackups(1)
	if err != nil || removed != 2 {
		t.Fatalf("PruneBackups(1) = %d, %v; want 2", removed, err)
	}
	after, _ := s.ListBackups()
	if len(after) != 1 {
		t.Fatalf("remaining backups = %d, want 1", len(after))
	}
}
