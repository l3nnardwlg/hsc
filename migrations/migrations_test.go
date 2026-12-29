package migrations

import (
	"io/fs"
	"sort"
	"strings"
	"testing"
)

func TestEmbeddedMigrationsPresentAndOrdered(t *testing.T) {
	entries, err := fs.ReadDir(FS, ".")
	if err != nil {
		t.Fatalf("ReadDir embedded migrations: %v", err)
	}
	var sqlFiles []string
	for _, e := range entries {
		if !e.IsDir() && strings.HasSuffix(e.Name(), ".sql") {
			sqlFiles = append(sqlFiles, e.Name())
		}
	}
	if len(sqlFiles) < 2 {
		t.Fatalf("expected >= 2 SQL migration files, got %v", sqlFiles)
	}
	if !sort.StringsAreSorted(sqlFiles) {
		t.Fatalf("migration files not sorted: %v", sqlFiles)
	}
	for _, f := range sqlFiles {
		data, err := fs.ReadFile(FS, f)
		if err != nil || len(strings.TrimSpace(string(data))) == 0 {
			t.Fatalf("migration %s empty or unreadable: %v", f, err)
		}
	}
}
