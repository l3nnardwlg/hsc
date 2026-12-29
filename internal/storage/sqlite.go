package storage

import (
	"context"
	"crypto/rand"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"sync"
	"time"

	"github.com/l3nnardwlg/hsc/internal/conflict"
	"github.com/l3nnardwlg/hsc/internal/events"
	"github.com/l3nnardwlg/hsc/internal/hsci"
	"github.com/l3nnardwlg/hsc/internal/metrics"
	"github.com/l3nnardwlg/hsc/internal/revision"
	"github.com/l3nnardwlg/hsc/migrations"

	_ "modernc.org/sqlite"
)

var (
	ErrNotFound      = errors.New("resource not found")
	ErrAlreadyExists = errors.New("resource already exists")
	ErrValidation    = errors.New("validation failed")
	ErrConflictBlock = errors.New("unresolved conflict blocks direct overwrite")
)

// Store implements the transactional HSCI SQLite WAL storage, revision, and conflict engine.
type Store struct {
	db                 *sql.DB
	dbPath             string
	backupDir          string
	strictHouseAliases bool
	maxIndexBytes      int
	writeMu            sync.Mutex
	bus                *events.Bus
	metrics            *metrics.Registry
}

// Options configures a new SQLite Store.
type Options struct {
	DatabasePath       string
	BackupDir          string
	BusyTimeoutMs      int
	StrictHouseAliases bool
	MaxIndexSizeKiB    int
	Bus                *events.Bus
	Metrics            *metrics.Registry
}

// Open initializes the SQLite WAL database, applies pragmas, and executes embedded migrations.
func Open(opts Options) (*Store, error) {
	if opts.BusyTimeoutMs <= 0 {
		opts.BusyTimeoutMs = 5000
	}
	if opts.MaxIndexSizeKiB <= 0 {
		opts.MaxIndexSizeKiB = 512
	}
	if opts.Bus == nil {
		opts.Bus = events.NewBus()
	}
	if opts.Metrics == nil {
		opts.Metrics = metrics.New()
	}

	if opts.DatabasePath != ":memory:" {
		if err := os.MkdirAll(filepath.Dir(opts.DatabasePath), 0o750); err != nil {
			return nil, err
		}
	}
	if opts.BackupDir != "" {
		_ = os.MkdirAll(opts.BackupDir, 0o750)
	}

	dsn := fmt.Sprintf(
		"file:%s?_pragma=journal_mode(WAL)&_pragma=synchronous(NORMAL)&_pragma=foreign_keys(1)&_pragma=busy_timeout(%d)",
		filepath.ToSlash(opts.DatabasePath),
		opts.BusyTimeoutMs,
	)
	if opts.DatabasePath == ":memory:" {
		dsn = "file::memory:?cache=shared&_pragma=foreign_keys(1)"
	}

	db, err := sql.Open("sqlite", dsn)
	if err != nil {
		return nil, err
	}
	db.SetMaxOpenConns(16)
	db.SetMaxIdleConns(8)
	db.SetConnMaxLifetime(0)

	s := &Store{
		db:                 db,
		dbPath:             opts.DatabasePath,
		backupDir:          opts.BackupDir,
		strictHouseAliases: opts.StrictHouseAliases,
		maxIndexBytes:      opts.MaxIndexSizeKiB * 1024,
		bus:                opts.Bus,
		metrics:            opts.Metrics,
	}

	if err := s.migrate(); err != nil {
		_ = db.Close()
		return nil, err
	}

	// Mark stale clients/agents from previous ungraceful process termination as disconnected on boot
	now := nowISO()
	s.writeMu.Lock()
	_, _ = s.db.Exec(`UPDATE clients SET connection_state = 'disconnected', sync_state = CASE WHEN queued_offline_changes > 0 THEN 'offline-queued' ELSE 'idle' END WHERE connection_state != 'disconnected'`)
	_, _ = s.db.Exec(`UPDATE agent_sessions SET connection_state = 'disconnected', last_activity_at = ? WHERE connection_state != 'disconnected'`, now)
	s.writeMu.Unlock()

	return s, nil
}

// DB exposes the underlying *sql.DB for sibling auth/acl/search packages within HSC Core.
func (s *Store) DB() *sql.DB {
	return s.db
}

// WithWriteLock serializes write transactions across packages to prevent SQLITE_BUSY under burst load.
func (s *Store) WithWriteLock(fn func(tx *sql.Tx) error) error {
	s.writeMu.Lock()
	defer s.writeMu.Unlock()

	tx, err := s.db.Begin()
	if err != nil {
		return err
	}
	if err := fn(tx); err != nil {
		_ = tx.Rollback()
		return err
	}
	return tx.Commit()
}

// Close checkpoints WAL and closes the database cleanly.
func (s *Store) Close() error {
	s.writeMu.Lock()
	defer s.writeMu.Unlock()
	if s.dbPath != ":memory:" {
		_, _ = s.db.Exec(`PRAGMA wal_checkpoint(TRUNCATE)`)
	}
	return s.db.Close()
}

// Ping checks database liveness and readiness.
func (s *Store) Ping(ctx context.Context) error {
	return s.db.PingContext(ctx)
}

func (s *Store) migrate() error {
	s.writeMu.Lock()
	defer s.writeMu.Unlock()

	_, err := s.db.Exec(`CREATE TABLE IF NOT EXISTS schema_migrations (version TEXT PRIMARY KEY, applied_at TEXT NOT NULL)`)
	if err != nil {
		return err
	}

	entries, err := fs.ReadDir(migrations.FS, ".")
	if err != nil {
		return err
	}
	var names []string
	for _, e := range entries {
		if !e.IsDir() && strings.HasSuffix(e.Name(), ".sql") {
			names = append(names, e.Name())
		}
	}
	sort.Strings(names)

	for _, name := range names {
		var exists int
		if err := s.db.QueryRow(`SELECT COUNT(1) FROM schema_migrations WHERE version = ?`, name).Scan(&exists); err != nil {
			return err
		}
		if exists > 0 {
			continue
		}
		sqlBytes, err := migrations.FS.ReadFile(name)
		if err != nil {
			return err
		}
		tx, err := s.db.Begin()
		if err != nil {
			return err
		}
		if _, err := tx.Exec(string(sqlBytes)); err != nil {
			_ = tx.Rollback()
			return fmt.Errorf("migration %s failed: %w", name, err)
		}
		if _, err := tx.Exec(`INSERT INTO schema_migrations(version, applied_at) VALUES (?, ?)`, name, nowISO()); err != nil {
			_ = tx.Rollback()
			return err
		}
		if err := tx.Commit(); err != nil {
			return err
		}
	}
	return nil
}

func nowISO() string {
	return time.Now().UTC().Format(time.RFC3339Nano)
}

func randomID(prefix string) string {
	var b [6]byte
	_, _ = rand.Read(b[:])
	return prefix + "_" + hex.EncodeToString(b[:])
}

// SetSetting persists a key-value setting in `instance_settings`.
func (s *Store) SetSetting(key, value string) error {
	return s.WithWriteLock(func(tx *sql.Tx) error {
		_, err := tx.Exec(
			`INSERT INTO instance_settings(key, value, updated_at) VALUES (?, ?, ?)
			 ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
			key, value, nowISO(),
		)
		return err
	})
}

// GetSetting retrieves a persisted setting or fallback default.
func (s *Store) GetSetting(key, fallback string) string {
	var val string
	if err := s.db.QueryRow(`SELECT value FROM instance_settings WHERE key = ?`, key).Scan(&val); err != nil {
		return fallback
	}
	return val
}

// CreateHouseInput holds parameters for initializing a House and its initial Stack.
type CreateHouseInput struct {
	Alias             string
	Description       string
	InitialStackAlias string
	Actor             AuthorAttribution
}

// CreateHouse creates a new House and its default initial Stack atomically.
func (s *Store) CreateHouse(in CreateHouseInput) (House, error) {
	alias, err := hsci.ValidateHouseAlias(in.Alias, s.strictHouseAliases)
	if err != nil {
		return House{}, fmt.Errorf("%w: %v", ErrValidation, err)
	}
	initStack := strings.TrimSpace(in.InitialStackAlias)
	if initStack == "" {
		initStack = s.GetSetting("default_stack_name", "Core.v1")
	}
	initStack, err = hsci.ValidateStackAlias(initStack)
	if err != nil {
		return House{}, fmt.Errorf("%w: %v", ErrValidation, err)
	}

	now := nowISO()
	actorJSON, _ := json.Marshal(in.Actor)
	headRev := revision.NewID()
	desc := strings.TrimSpace(in.Description)
	if desc == "" {
		desc = "Shared project knowledge space."
	}

	var actEvt ActivityEvent
	var actSeq int64

	err = s.WithWriteLock(func(tx *sql.Tx) error {
		var count int
		if err := tx.QueryRow(`SELECT COUNT(1) FROM houses WHERE alias = ?`, alias).Scan(&count); err != nil {
			return err
		}
		if count > 0 {
			return fmt.Errorf("%w: house /H{%s} already exists", ErrAlreadyExists, alias)
		}

		if _, err := tx.Exec(
			`INSERT INTO houses(alias, description, default_stack, created_at, updated_at, updated_by_json)
			 VALUES (?, ?, ?, ?, ?, ?)`,
			alias, desc, initStack, now, now, string(actorJSON),
		); err != nil {
			return err
		}

		if _, err := tx.Exec(
			`INSERT INTO stacks(house_alias, alias, description, parent_stack_alias, head_revision_id, created_at, updated_at)
			 VALUES (?, ?, ?, NULL, ?, ?, ?)`,
			alias, initStack, "Initial knowledge stack", headRev, now, now,
		); err != nil {
			return err
		}

		actEvt = ActivityEvent{
			ID:          randomID("evt"),
			Type:        "house.created",
			Timestamp:   now,
			Actor:       in.Actor,
			HouseAlias:  alias,
			StackAlias:  initStack,
			HSCIAddress: hsci.FormatHouse(alias),
			Summary:     fmt.Sprintf("Created House /H{%s} with initial Stack S{%s}", alias, initStack),
		}
		var err error
		actSeq, err = insertActivityTx(tx, actEvt)
		return err
	})
	if err != nil {
		return House{}, err
	}

	actEvt.Seq = actSeq
	s.bus.PublishActivity(events.ActivityNotification{Seq: actSeq, Event: actEvt})

	return s.GetHouse(alias)
}

// UpdateHouseDescription updates a House's description and records an activity event.
func (s *Store) UpdateHouseDescription(houseAlias, description string, actor AuthorAttribution) (House, error) {
	house := hsci.NormalizeHouseAlias(houseAlias)
	desc := strings.TrimSpace(description)
	if desc == "" {
		return House{}, fmt.Errorf("%w: description cannot be empty", ErrValidation)
	}
	now := nowISO()
	actorJSON, _ := json.Marshal(actor)

	var actEvt ActivityEvent
	var actSeq int64
	err := s.WithWriteLock(func(tx *sql.Tx) error {
		res, err := tx.Exec(
			`UPDATE houses SET description = ?, updated_at = ?, updated_by_json = ? WHERE alias = ?`,
			desc, now, string(actorJSON), house,
		)
		if err != nil {
			return err
		}
		affected, _ := res.RowsAffected()
		if affected == 0 {
			return fmt.Errorf("%w: house /H{%s}", ErrNotFound, house)
		}
		actEvt = ActivityEvent{
			ID:          randomID("evt"),
			Type:        "house.updated",
			Timestamp:   now,
			Actor:       actor,
			HouseAlias:  house,
			HSCIAddress: hsci.FormatHouse(house),
			Summary:     fmt.Sprintf("Updated description for /H{%s}", house),
		}
		actSeq, err = insertActivityTx(tx, actEvt)
		return err
	})
	if err != nil {
		return House{}, err
	}
	actEvt.Seq = actSeq
	s.bus.PublishActivity(events.ActivityNotification{Seq: actSeq, Event: actEvt})
	return s.GetHouse(house)
}

// DeleteHouse deletes a House and cascades to its Stacks, Chips, Revisions, and Conflict Variants.
func (s *Store) DeleteHouse(houseAlias string, actor AuthorAttribution) error {
	house := hsci.NormalizeHouseAlias(houseAlias)
	now := nowISO()
	var actEvt ActivityEvent
	var actSeq int64
	err := s.WithWriteLock(func(tx *sql.Tx) error {
		res, err := tx.Exec(`DELETE FROM houses WHERE alias = ?`, house)
		if err != nil {
			return err
		}
		if n, _ := res.RowsAffected(); n == 0 {
			return fmt.Errorf("%w: house /H{%s}", ErrNotFound, house)
		}
		_, _ = tx.Exec(`DELETE FROM acl_rules WHERE house_alias = ?`, house)
		actEvt = ActivityEvent{
			ID:          randomID("evt"),
			Type:        "house.deleted",
			Timestamp:   now,
			Actor:       actor,
			HouseAlias:  house,
			HSCIAddress: hsci.FormatHouse(house),
			Summary:     fmt.Sprintf("Deleted House /H{%s}", house),
		}
		actSeq, err = insertActivityTx(tx, actEvt)
		return err
	})
	if err != nil {
		return err
	}
	actEvt.Seq = actSeq
	s.bus.PublishActivity(events.ActivityNotification{Seq: actSeq, Event: actEvt})
	return nil
}

// DeleteStack deletes a non-default Stack from a House.
func (s *Store) DeleteStack(houseAlias, stackAlias string, actor AuthorAttribution) error {
	house := hsci.NormalizeHouseAlias(houseAlias)
	now := nowISO()
	var actEvt ActivityEvent
	var actSeq int64
	err := s.WithWriteLock(func(tx *sql.Tx) error {
		var defaultStack string
		if err := tx.QueryRow(`SELECT default_stack FROM houses WHERE alias = ?`, house).Scan(&defaultStack); err != nil {
			if errors.Is(err, sql.ErrNoRows) {
				return fmt.Errorf("%w: house /H{%s}", ErrNotFound, house)
			}
			return err
		}
		if defaultStack == stackAlias {
			return fmt.Errorf("%w: cannot delete the default stack %q of house /H{%s}", ErrValidation, stackAlias, house)
		}
		res, err := tx.Exec(`DELETE FROM stacks WHERE house_alias = ? AND alias = ?`, house, stackAlias)
		if err != nil {
			return err
		}
		if n, _ := res.RowsAffected(); n == 0 {
			return fmt.Errorf("%w: stack /H{%s}/S{%s}", ErrNotFound, house, stackAlias)
		}
		_, _ = tx.Exec(`DELETE FROM acl_rules WHERE house_alias = ? AND stack_alias = ?`, house, stackAlias)
		actEvt = ActivityEvent{
			ID:          randomID("evt"),
			Type:        "stack.deleted",
			Timestamp:   now,
			Actor:       actor,
			HouseAlias:  house,
			StackAlias:  stackAlias,
			HSCIAddress: hsci.FormatStack(house, stackAlias),
			Summary:     fmt.Sprintf("Deleted Stack /H{%s}/S{%s}", house, stackAlias),
		}
		actSeq, err = insertActivityTx(tx, actEvt)
		return err
	})
	if err != nil {
		return err
	}
	actEvt.Seq = actSeq
	s.bus.PublishActivity(events.ActivityNotification{Seq: actSeq, Event: actEvt})
	return nil
}

// UpdateStackDescription updates a Stack's description.
func (s *Store) UpdateStackDescription(houseAlias, stackAlias, description string, actor AuthorAttribution) (Stack, error) {
	house := hsci.NormalizeHouseAlias(houseAlias)
	desc := strings.TrimSpace(description)
	if desc == "" {
		return Stack{}, fmt.Errorf("%w: description cannot be empty", ErrValidation)
	}
	now := nowISO()
	err := s.WithWriteLock(func(tx *sql.Tx) error {
		res, err := tx.Exec(`UPDATE stacks SET description = ?, updated_at = ? WHERE house_alias = ? AND alias = ?`, desc, now, house, stackAlias)
		if err != nil {
			return err
		}
		if n, _ := res.RowsAffected(); n == 0 {
			return fmt.Errorf("%w: stack /H{%s}/S{%s}", ErrNotFound, house, stackAlias)
		}
		return nil
	})
	if err != nil {
		return Stack{}, err
	}
	stacks, err := s.ListStacks(house)
	if err != nil {
		return Stack{}, err
	}
	for _, st := range stacks {
		if st.Alias == stackAlias {
			return st, nil
		}
	}
	return Stack{}, fmt.Errorf("%w: stack /H{%s}/S{%s}", ErrNotFound, house, stackAlias)
}

// UndeleteChip restores a previously soft-deleted Chip and broadcasts a Brain Sync delta.
func (s *Store) UndeleteChip(houseAlias, stackAlias, chipAlias string, actor AuthorAttribution, perms ChipPermissions) (Chip, error) {
	house := hsci.NormalizeHouseAlias(houseAlias)
	now := nowISO()
	canonicalAddr := hsci.FormatChip(house, stackAlias, chipAlias)
	var revID string
	var actEvt ActivityEvent
	var actSeq, deltaSeq int64
	err := s.WithWriteLock(func(tx *sql.Tx) error {
		if err := tx.QueryRow(
			`SELECT current_revision_id FROM chips WHERE house_alias = ? AND stack_alias = ? AND alias = ? AND deleted = 1`,
			house, stackAlias, chipAlias,
		).Scan(&revID); err != nil {
			if errors.Is(err, sql.ErrNoRows) {
				return fmt.Errorf("%w: deleted chip %s", ErrNotFound, canonicalAddr)
			}
			return err
		}
		if _, err := tx.Exec(
			`UPDATE chips SET deleted = 0, updated_at = ? WHERE house_alias = ? AND stack_alias = ? AND alias = ?`,
			now, house, stackAlias, chipAlias,
		); err != nil {
			return err
		}
		actEvt = ActivityEvent{
			ID:          randomID("evt"),
			Type:        "chip.restored",
			Timestamp:   now,
			Actor:       actor,
			HouseAlias:  house,
			StackAlias:  stackAlias,
			ChipAlias:   chipAlias,
			HSCIAddress: canonicalAddr,
			RevisionID:  revID,
			Summary:     fmt.Sprintf("Undeleted Chip %s", canonicalAddr),
		}
		var err error
		actSeq, err = insertActivityTx(tx, actEvt)
		if err != nil {
			return err
		}
		deltaSeq, err = insertSyncJournalTx(tx, "chip.updated", house, stackAlias, chipAlias, canonicalAddr, revID, map[string]string{
			"revisionId": revID,
			"summary":    "undeleted",
		}, now)
		return err
	})
	if err != nil {
		return Chip{}, err
	}
	s.metrics.IncSyncEvents()
	actEvt.Seq = actSeq
	s.bus.PublishActivity(events.ActivityNotification{Seq: actSeq, Event: actEvt})
	s.bus.PublishDelta(events.SyncDeltaNotification{
		Seq:         deltaSeq,
		EventType:   "chip.updated",
		HouseAlias:  house,
		StackAlias:  stackAlias,
		ChipAlias:   chipAlias,
		HSCIAddress: canonicalAddr,
		RevisionID:  revID,
		Timestamp:   now,
	})
	return s.GetChip(house, stackAlias, chipAlias, perms)
}

// GetHouse returns a single House with live aggregated Stack, Chip, Conflict, Client, and Agent counts.
func (s *Store) GetHouse(houseAlias string) (House, error) {
	norm := hsci.NormalizeHouseAlias(houseAlias)
	var h House
	var updatedByRaw string
	err := s.db.QueryRow(
		`SELECT alias, description, default_stack, created_at, updated_at, updated_by_json
		 FROM houses WHERE alias = ?`, norm,
	).Scan(&h.Alias, &h.Description, &h.DefaultStack, &h.CreatedAt, &h.UpdatedAt, &updatedByRaw)
	if errors.Is(err, sql.ErrNoRows) {
		return House{}, fmt.Errorf("%w: house /H{%s}", ErrNotFound, norm)
	}
	if err != nil {
		return House{}, err
	}
	_ = json.Unmarshal([]byte(updatedByRaw), &h.UpdatedBy)
	h.RFCAliasCompliant = hsci.IsRFCCompliantHouseAlias(h.Alias)

	_ = s.db.QueryRow(`SELECT COUNT(1) FROM stacks WHERE house_alias = ?`, h.Alias).Scan(&h.StackCount)
	_ = s.db.QueryRow(`SELECT COUNT(1) FROM chips WHERE house_alias = ? AND deleted = 0`, h.Alias).Scan(&h.ChipCount)
	_ = s.db.QueryRow(`SELECT COUNT(1) FROM chips WHERE house_alias = ? AND deleted = 0 AND conflict_status = 'conflicted'`, h.Alias).Scan(&h.OpenConflictsCount)
	_ = s.db.QueryRow(`SELECT COUNT(1) FROM agent_sessions WHERE current_house = ? AND connection_state != 'disconnected'`, h.Alias).Scan(&h.ConnectedAgentsCount)
	_ = s.db.QueryRow(`SELECT COUNT(1) FROM clients WHERE active_house = ? AND connection_state = 'connected'`, h.Alias).Scan(&h.ActiveClientsCount)
	return h, nil
}

// ListHouses returns all Houses ordered by most recently modified.
func (s *Store) ListHouses() ([]House, error) {
	rows, err := s.db.Query(`SELECT alias FROM houses ORDER BY updated_at DESC, alias ASC`)
	if err != nil {
		return nil, err
	}
	var aliases []string
	for rows.Next() {
		var a string
		if err := rows.Scan(&a); err != nil {
			_ = rows.Close()
			return nil, err
		}
		aliases = append(aliases, a)
	}
	_ = rows.Close()

	result := make([]House, 0, len(aliases))
	for _, a := range aliases {
		h, err := s.GetHouse(a)
		if err == nil {
			result = append(result, h)
		}
	}
	return result, nil
}

// CreateStackInput holds parameters for creating or branching a Stack.
type CreateStackInput struct {
	HouseAlias       string
	Alias            string
	Description      string
	ParentStackAlias *string
	Actor            AuthorAttribution
}

// CreateStack creates a new Stack within an existing House, validating optional parent lineage.
func (s *Store) CreateStack(in CreateStackInput) (Stack, error) {
	house := hsci.NormalizeHouseAlias(in.HouseAlias)
	stackAlias, err := hsci.ValidateStackAlias(in.Alias)
	if err != nil {
		return Stack{}, fmt.Errorf("%w: %v", ErrValidation, err)
	}

	var parent *string
	if in.ParentStackAlias != nil && strings.TrimSpace(*in.ParentStackAlias) != "" {
		p := strings.TrimSpace(*in.ParentStackAlias)
		if p == stackAlias {
			return Stack{}, fmt.Errorf("%w: stack cannot inherit from itself", ErrValidation)
		}
		parent = &p
	}

	now := nowISO()
	headRev := revision.NewID()
	desc := strings.TrimSpace(in.Description)
	if desc == "" {
		desc = "Versioned knowledge stack"
	}

	var actEvt ActivityEvent
	var actSeq, deltaSeq int64

	err = s.WithWriteLock(func(tx *sql.Tx) error {
		var hExists int
		if err := tx.QueryRow(`SELECT COUNT(1) FROM houses WHERE alias = ?`, house).Scan(&hExists); err != nil {
			return err
		}
		if hExists == 0 {
			return fmt.Errorf("%w: house /H{%s}", ErrNotFound, house)
		}

		var sExists int
		if err := tx.QueryRow(`SELECT COUNT(1) FROM stacks WHERE house_alias = ? AND alias = ?`, house, stackAlias).Scan(&sExists); err != nil {
			return err
		}
		if sExists > 0 {
			return fmt.Errorf("%w: stack /H{%s}/S{%s} already exists", ErrAlreadyExists, house, stackAlias)
		}

		if parent != nil {
			var pExists int
			if err := tx.QueryRow(`SELECT COUNT(1) FROM stacks WHERE house_alias = ? AND alias = ?`, house, *parent).Scan(&pExists); err != nil {
				return err
			}
			if pExists == 0 {
				return fmt.Errorf("%w: parent stack S{%s} does not exist in /H{%s}", ErrNotFound, *parent, house)
			}
		}

		if _, err := tx.Exec(
			`INSERT INTO stacks(house_alias, alias, description, parent_stack_alias, head_revision_id, created_at, updated_at)
			 VALUES (?, ?, ?, ?, ?, ?, ?)`,
			house, stackAlias, desc, parent, headRev, now, now,
		); err != nil {
			return err
		}

		actorJSON, _ := json.Marshal(in.Actor)
		_, _ = tx.Exec(`UPDATE houses SET updated_at = ?, updated_by_json = ? WHERE alias = ?`, now, string(actorJSON), house)

		summary := fmt.Sprintf("Created Stack /H{%s}/S{%s}", house, stackAlias)
		if parent != nil {
			summary = fmt.Sprintf("Branched Stack S{%s} inheriting from S{%s} in /H{%s}", stackAlias, *parent, house)
		}
		actEvt = ActivityEvent{
			ID:          randomID("evt"),
			Type:        "stack.created",
			Timestamp:   now,
			Actor:       in.Actor,
			HouseAlias:  house,
			StackAlias:  stackAlias,
			HSCIAddress: hsci.FormatStack(house, stackAlias),
			Summary:     summary,
		}
		var err error
		actSeq, err = insertActivityTx(tx, actEvt)
		if err != nil {
			return err
		}
		deltaSeq, err = insertSyncJournalTx(tx, "stack.created", house, stackAlias, "", hsci.FormatStack(house, stackAlias), headRev, actEvt, now)
		return err
	})
	if err != nil {
		return Stack{}, err
	}

	actEvt.Seq = actSeq
	s.bus.PublishActivity(events.ActivityNotification{Seq: actSeq, Event: actEvt})
	s.bus.PublishDelta(events.SyncDeltaNotification{
		Seq:         deltaSeq,
		EventType:   "stack.created",
		HouseAlias:  house,
		StackAlias:  stackAlias,
		HSCIAddress: hsci.FormatStack(house, stackAlias),
		RevisionID:  headRev,
		Timestamp:   now,
	})
	s.metrics.IncSyncEvents()

	stacks, err := s.ListStacks(house)
	if err != nil {
		return Stack{}, err
	}
	for _, st := range stacks {
		if st.Alias == stackAlias {
			return st, nil
		}
	}
	return Stack{}, ErrNotFound
}

// ListStacks returns all Stacks in a House, including inherited effective Chip counts.
func (s *Store) ListStacks(houseAlias string) ([]Stack, error) {
	house := hsci.NormalizeHouseAlias(houseAlias)
	rows, err := s.db.Query(
		`SELECT house_alias, alias, description, parent_stack_alias, head_revision_id, created_at, updated_at
		 FROM stacks WHERE house_alias = ? ORDER BY created_at ASC`, house,
	)
	if err != nil {
		return nil, err
	}
	var stacks []Stack
	for rows.Next() {
		var st Stack
		var parent sql.NullString
		if err := rows.Scan(&st.HouseAlias, &st.Alias, &st.Description, &parent, &st.HeadRevisionID, &st.CreatedAt, &st.UpdatedAt); err != nil {
			_ = rows.Close()
			return nil, err
		}
		if parent.Valid {
			p := parent.String
			st.ParentStackAlias = &p
		}
		stacks = append(stacks, st)
	}
	_ = rows.Close()

	for i := range stacks {
		chips, err := s.ListChips(house, stacks[i].Alias, ChipPermissions{CanRead: true})
		if err == nil {
			stacks[i].ChipCount = len(chips)
			for _, c := range chips {
				if c.ConflictStatus == "conflicted" {
					stacks[i].OpenConflictsCount++
				}
			}
		}
		_ = s.db.QueryRow(
			`SELECT COUNT(1) FROM clients WHERE active_house = ? AND active_stack = ? AND connection_state = 'connected'`,
			house, stacks[i].Alias,
		).Scan(&stacks[i].SubscribedClientsCount)
		_ = s.db.QueryRow(
			`SELECT COUNT(1) FROM agent_sessions WHERE current_house = ? AND current_stack = ? AND connection_state = 'active'`,
			house, stacks[i].Alias,
		).Scan(&stacks[i].ActiveAgentsCount)
	}
	return stacks, nil
}

// stackLineage resolves `[stackAlias, parent1, parent2, ...]` safely without loops.
func (s *Store) stackLineage(houseAlias, stackAlias string) ([]string, error) {
	visited := make(map[string]bool)
	var chain []string
	curr := stackAlias
	for curr != "" {
		if visited[curr] {
			break
		}
		visited[curr] = true
		var parent sql.NullString
		err := s.db.QueryRow(`SELECT parent_stack_alias FROM stacks WHERE house_alias = ? AND alias = ?`, houseAlias, curr).Scan(&parent)
		if errors.Is(err, sql.ErrNoRows) {
			if len(chain) == 0 {
				return nil, fmt.Errorf("%w: stack /H{%s}/S{%s}", ErrNotFound, houseAlias, stackAlias)
			}
			break
		}
		if err != nil {
			return nil, err
		}
		chain = append(chain, curr)
		if parent.Valid {
			curr = parent.String
		} else {
			curr = ""
		}
	}
	return chain, nil
}

// CreateChipInput holds parameters for creating a new Chip and its initial Index (`/I`).
type CreateChipInput struct {
	HouseAlias       string
	StackAlias       string
	Alias            string
	IndexContent     string
	Summary          string
	Tags             []string
	RelatedAddresses []string
	ApprovalState    string
	Actor            AuthorAttribution
}

// CreateChip creates a Chip and records its initial immutable Revision atomically.
func (s *Store) CreateChip(in CreateChipInput, perms ChipPermissions) (Chip, error) {
	house := hsci.NormalizeHouseAlias(in.HouseAlias)
	chipAlias, err := hsci.ValidateChipAlias(in.Alias)
	if err != nil {
		return Chip{}, fmt.Errorf("%w: %v", ErrValidation, err)
	}
	if len(in.IndexContent) > s.maxIndexBytes {
		return Chip{}, fmt.Errorf("%w: index payload exceeds max limit (%d bytes)", ErrValidation, s.maxIndexBytes)
	}

	now := nowISO()
	revID := revision.NewID()
	cHash := revision.ContentHash(in.IndexContent)
	canonicalAddr := hsci.FormatChip(house, in.StackAlias, chipAlias)
	cliRef := hsci.FormatCLIReference(house, in.StackAlias, chipAlias)
	approval := in.ApprovalState
	if approval == "" {
		if in.Actor.Kind == "agent" {
			approval = "agent-proposed"
		} else {
			approval = "human-approved"
		}
	}
	summary := strings.TrimSpace(in.Summary)
	if summary == "" {
		summary = fmt.Sprintf("Create Chip %s", chipAlias)
	}

	tags := in.Tags
	if tags == nil {
		tags = []string{}
	}
	related := in.RelatedAddresses
	if related == nil {
		related = []string{}
	}

	tagsJSON, _ := json.Marshal(tags)
	relatedJSON, _ := json.Marshal(related)
	authorJSON, _ := json.Marshal(in.Actor)

	var actEvt ActivityEvent
	var actSeq, deltaSeq int64

	err = s.WithWriteLock(func(tx *sql.Tx) error {
		var stExists int
		if err := tx.QueryRow(`SELECT COUNT(1) FROM stacks WHERE house_alias = ? AND alias = ?`, house, in.StackAlias).Scan(&stExists); err != nil {
			return err
		}
		if stExists == 0 {
			return fmt.Errorf("%w: stack /H{%s}/S{%s}", ErrNotFound, house, in.StackAlias)
		}

		var chipExists int
		if err := tx.QueryRow(`SELECT COUNT(1) FROM chips WHERE house_alias = ? AND stack_alias = ? AND alias = ? AND deleted = 0`, house, in.StackAlias, chipAlias).Scan(&chipExists); err != nil {
			return err
		}
		if chipExists > 0 {
			return fmt.Errorf("%w: chip %s already exists", ErrAlreadyExists, canonicalAddr)
		}

		if _, err := tx.Exec(
			`INSERT INTO chips(
				house_alias, stack_alias, alias, canonical_address, cli_reference,
				index_content, content_type, content_hash, current_revision_id, parent_revision_id,
				author_json, approval_state, tags_json, related_addresses_json, conflict_status,
				size_bytes, deleted, created_at, updated_at
			) VALUES (?, ?, ?, ?, ?, ?, 'markdown', ?, ?, NULL, ?, ?, ?, ?, 'clean', ?, 0, ?, ?)
			ON CONFLICT(house_alias, stack_alias, alias) DO UPDATE SET
				index_content = excluded.index_content,
				content_hash = excluded.content_hash,
				current_revision_id = excluded.current_revision_id,
				parent_revision_id = NULL,
				author_json = excluded.author_json,
				approval_state = excluded.approval_state,
				tags_json = excluded.tags_json,
				related_addresses_json = excluded.related_addresses_json,
				conflict_status = 'clean',
				size_bytes = excluded.size_bytes,
				deleted = 0,
				updated_at = excluded.updated_at`,
			house, in.StackAlias, chipAlias, canonicalAddr, cliRef,
			in.IndexContent, cHash, revID,
			string(authorJSON), approval, string(tagsJSON), string(relatedJSON),
			len(in.IndexContent), now, now,
		); err != nil {
			return err
		}

		if _, err := tx.Exec(
			`INSERT INTO revisions(
				id, house_alias, stack_alias, chip_alias, hsci_address, parent_revision_id,
				author_json, timestamp, summary, previous_content, content, content_hash,
				approval_state, is_conflict_variant
			) VALUES (?, ?, ?, ?, ?, NULL, ?, ?, ?, NULL, ?, ?, ?, 0)`,
			revID, house, in.StackAlias, chipAlias, canonicalAddr,
			string(authorJSON), now, summary, in.IndexContent, cHash, approval,
		); err != nil {
			return err
		}

		_, _ = tx.Exec(`UPDATE stacks SET head_revision_id = ?, updated_at = ? WHERE house_alias = ? AND alias = ?`, revID, now, house, in.StackAlias)
		_, _ = tx.Exec(`UPDATE houses SET updated_at = ?, updated_by_json = ? WHERE alias = ?`, now, string(authorJSON), house)

		actEvt = ActivityEvent{
			ID:          randomID("evt"),
			Type:        "chip.created",
			Timestamp:   now,
			Actor:       in.Actor,
			HouseAlias:  house,
			StackAlias:  in.StackAlias,
			ChipAlias:   chipAlias,
			HSCIAddress: canonicalAddr,
			RevisionID:  revID,
			Summary:     fmt.Sprintf("Created Chip %s (%s)", canonicalAddr, revID),
		}
		var err error
		actSeq, err = insertActivityTx(tx, actEvt)
		if err != nil {
			return err
		}
		deltaSeq, err = insertSyncJournalTx(tx, "chip.created", house, in.StackAlias, chipAlias, canonicalAddr, revID, map[string]string{
			"revisionId": revID,
			"summary":    summary,
		}, now)
		return err
	})
	if err != nil {
		return Chip{}, err
	}

	s.metrics.IncChipWrites()
	s.metrics.IncRevisionsCreated()
	s.metrics.IncSyncEvents()
	actEvt.Seq = actSeq
	s.bus.PublishActivity(events.ActivityNotification{Seq: actSeq, Event: actEvt})
	s.bus.PublishDelta(events.SyncDeltaNotification{
		Seq:         deltaSeq,
		EventType:   "chip.created",
		HouseAlias:  house,
		StackAlias:  in.StackAlias,
		ChipAlias:   chipAlias,
		HSCIAddress: canonicalAddr,
		RevisionID:  revID,
		Timestamp:   now,
	})

	return s.GetChip(house, in.StackAlias, chipAlias, perms)
}

// DeleteChip soft-deletes a Chip in `stackAlias`, records an activity event, and publishes a Brain Sync delta.
func (s *Store) DeleteChip(houseAlias, stackAlias, chipAlias, summary string, actor AuthorAttribution) error {
	house := hsci.NormalizeHouseAlias(houseAlias)
	now := nowISO()
	canonicalAddr := hsci.FormatChip(house, stackAlias, chipAlias)
	if strings.TrimSpace(summary) == "" {
		summary = fmt.Sprintf("Deleted Chip %s", canonicalAddr)
	}
	actorJSON, _ := json.Marshal(actor)

	var actEvt ActivityEvent
	var actSeq, deltaSeq int64

	err := s.WithWriteLock(func(tx *sql.Tx) error {
		res, err := tx.Exec(
			`UPDATE chips SET deleted = 1, conflict_status = 'clean', updated_at = ?
			 WHERE house_alias = ? AND stack_alias = ? AND alias = ? AND deleted = 0`,
			now, house, stackAlias, chipAlias,
		)
		if err != nil {
			return err
		}
		affected, _ := res.RowsAffected()
		if affected == 0 {
			return fmt.Errorf("%w: chip %s", ErrNotFound, canonicalAddr)
		}

		_, _ = tx.Exec(
			`UPDATE conflict_variants SET resolved = 1 WHERE house_alias = ? AND stack_alias = ? AND chip_alias = ? AND resolved = 0`,
			house, stackAlias, chipAlias,
		)
		_, _ = tx.Exec(`UPDATE stacks SET updated_at = ? WHERE house_alias = ? AND alias = ?`, now, house, stackAlias)
		_, _ = tx.Exec(`UPDATE houses SET updated_at = ?, updated_by_json = ? WHERE alias = ?`, now, string(actorJSON), house)

		actEvt = ActivityEvent{
			ID:          randomID("evt"),
			Type:        "chip.deleted",
			Timestamp:   now,
			Actor:       actor,
			HouseAlias:  house,
			StackAlias:  stackAlias,
			ChipAlias:   chipAlias,
			HSCIAddress: canonicalAddr,
			Summary:     summary,
		}
		actSeq, err = insertActivityTx(tx, actEvt)
		if err != nil {
			return err
		}
		deltaSeq, err = insertSyncJournalTx(tx, "chip.deleted", house, stackAlias, chipAlias, canonicalAddr, "", map[string]string{
			"summary": summary,
		}, now)
		return err
	})
	if err != nil {
		return err
	}

	s.metrics.IncChipWrites()
	s.metrics.IncSyncEvents()
	actEvt.Seq = actSeq
	s.bus.PublishActivity(events.ActivityNotification{Seq: actSeq, Event: actEvt})
	s.bus.PublishDelta(events.SyncDeltaNotification{
		Seq:         deltaSeq,
		EventType:   "chip.deleted",
		HouseAlias:  house,
		StackAlias:  stackAlias,
		ChipAlias:   chipAlias,
		HSCIAddress: canonicalAddr,
		Timestamp:   now,
	})
	return nil
}

// GetChip resolves a Chip in `stackAlias` (or via Stack inheritance from `parent_stack_alias` if not locally defined)
// along with all open sibling `{ClientHash}` conflict variants.
func (s *Store) GetChip(houseAlias, stackAlias, chipAlias string, perms ChipPermissions) (Chip, error) {
	house := hsci.NormalizeHouseAlias(houseAlias)
	lineage, err := s.stackLineage(house, stackAlias)
	if err != nil {
		return Chip{}, err
	}

	s.metrics.IncChipReads()

	for idx, candidateStack := range lineage {
		c, deleted, found, err := s.readRawChip(house, candidateStack, chipAlias)
		if err != nil {
			return Chip{}, err
		}
		if !found {
			continue
		}
		if deleted {
			return Chip{}, fmt.Errorf("%w: chip %s", ErrNotFound, hsci.FormatChip(house, stackAlias, chipAlias))
		}
		if idx > 0 {
			src := candidateStack
			c.InheritedFromStack = &src
			c.StackAlias = stackAlias
			c.CanonicalAddress = hsci.FormatChip(house, stackAlias, chipAlias)
			c.CLIReference = hsci.FormatCLIReference(house, stackAlias, chipAlias)
			c.ConflictStatus = "clean"
			c.ConflictVariants = []conflict.Variant{}
		}
		c.Permissions = perms
		return c, nil
	}

	return Chip{}, fmt.Errorf("%w: chip %s", ErrNotFound, hsci.FormatChip(house, stackAlias, chipAlias))
}

// ListChips returns all effective Chips in a Stack, merging inherited parent Stack Chips (copy-on-write semantics).
func (s *Store) ListChips(houseAlias, stackAlias string, perms ChipPermissions) ([]Chip, error) {
	house := hsci.NormalizeHouseAlias(houseAlias)
	lineage, err := s.stackLineage(house, stackAlias)
	if err != nil {
		return nil, err
	}

	seen := make(map[string]bool)
	var result []Chip

	for idx, candidateStack := range lineage {
		rows, err := s.db.Query(
			`SELECT alias, deleted FROM chips WHERE house_alias = ? AND stack_alias = ? ORDER BY alias ASC`,
			house, candidateStack,
		)
		if err != nil {
			return nil, err
		}
		type item struct {
			alias   string
			deleted int
		}
		var items []item
		for rows.Next() {
			var it item
			if err := rows.Scan(&it.alias, &it.deleted); err != nil {
				_ = rows.Close()
				return nil, err
			}
			items = append(items, it)
		}
		_ = rows.Close()

		for _, it := range items {
			if seen[it.alias] {
				continue
			}
			seen[it.alias] = true
			if it.deleted != 0 {
				continue
			}
			c, _, found, err := s.readRawChip(house, candidateStack, it.alias)
			if err == nil && found {
				if idx > 0 {
					src := candidateStack
					c.InheritedFromStack = &src
					c.StackAlias = stackAlias
					c.CanonicalAddress = hsci.FormatChip(house, stackAlias, it.alias)
					c.CLIReference = hsci.FormatCLIReference(house, stackAlias, it.alias)
					c.ConflictStatus = "clean"
					c.ConflictVariants = []conflict.Variant{}
				}
				c.Permissions = perms
				result = append(result, c)
			}
		}
	}

	sort.Slice(result, func(i, j int) bool {
		return result[i].Alias < result[j].Alias
	})
	return result, nil
}

func (s *Store) readRawChip(house, stack, chipAlias string) (Chip, bool, bool, error) {
	var c Chip
	var parentRev sql.NullString
	var authorRaw, tagsRaw, relatedRaw string
	var deleted int

	err := s.db.QueryRow(
		`SELECT house_alias, stack_alias, alias, canonical_address, cli_reference,
		        index_content, content_type, content_hash, current_revision_id, parent_revision_id,
		        author_json, approval_state, tags_json, related_addresses_json, conflict_status,
		        size_bytes, deleted, created_at, updated_at
		 FROM chips WHERE house_alias = ? AND stack_alias = ? AND alias = ?`,
		house, stack, chipAlias,
	).Scan(
		&c.HouseAlias, &c.StackAlias, &c.Alias, &c.CanonicalAddress, &c.CLIReference,
		&c.IndexContent, &c.ContentType, &c.ContentHash, &c.CurrentRevisionID, &parentRev,
		&authorRaw, &c.ApprovalState, &tagsRaw, &relatedRaw, &c.ConflictStatus,
		&c.SizeBytes, &deleted, &c.CreatedAt, &c.UpdatedAt,
	)
	if errors.Is(err, sql.ErrNoRows) {
		return Chip{}, false, false, nil
	}
	if err != nil {
		return Chip{}, false, false, err
	}
	if deleted != 0 {
		return Chip{}, true, true, nil
	}

	if parentRev.Valid {
		p := parentRev.String
		c.ParentRevisionID = &p
	}
	_ = json.Unmarshal([]byte(authorRaw), &c.Author)
	_ = json.Unmarshal([]byte(tagsRaw), &c.Tags)
	_ = json.Unmarshal([]byte(relatedRaw), &c.RelatedAddresses)
	if c.Tags == nil {
		c.Tags = []string{}
	}
	if c.RelatedAddresses == nil {
		c.RelatedAddresses = []string{}
	}

	variants, err := s.listOpenVariants(house, stack, chipAlias)
	if err != nil {
		return Chip{}, false, false, err
	}
	c.ConflictVariants = variants
	if len(variants) > 0 {
		c.ConflictStatus = "conflicted"
	} else {
		c.ConflictStatus = "clean"
	}

	return c, false, true, nil
}

func (s *Store) listOpenVariants(house, stack, chipAlias string) ([]conflict.Variant, error) {
	rows, err := s.db.Query(
		`SELECT id, client_hash, client_name, variant_address, base_revision_id, revision_id,
		        index_content, content_hash, author_json, summary, detected_at
		 FROM conflict_variants
		 WHERE house_alias = ? AND stack_alias = ? AND chip_alias = ? AND resolved = 0
		 ORDER BY detected_at ASC`,
		house, stack, chipAlias,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	variants := []conflict.Variant{}
	for rows.Next() {
		var v conflict.Variant
		var authorRaw string
		if err := rows.Scan(
			&v.ID, &v.ClientHash, &v.ClientName, &v.VariantAddress, &v.BaseRevisionID, &v.RevisionID,
			&v.IndexContent, &v.ContentHash, &authorRaw, &v.Summary, &v.DetectedAt,
		); err != nil {
			return nil, err
		}
		var author AuthorAttribution
		_ = json.Unmarshal([]byte(authorRaw), &author)
		v.Author = author
		variants = append(variants, v)
	}
	return variants, nil
}

// UpdateChipInput holds parameters for updating a Chip's Index (`/I`) with Optimistic Concurrency Control.
type UpdateChipInput struct {
	HouseAlias         string
	StackAlias         string
	ChipAlias          string
	ExpectedRevisionID string
	IndexContent       string
	Summary            string
	ApprovalState      string
	Tags               []string
	RelatedAddresses   []string
	Actor              AuthorAttribution
	// PreserveConflictOnMismatch instructs the Conflict Engine (Package 2.4) to store competing writes
	// as `{ClientHash}` sibling conflict variants instead of discarding the caller's data.
	PreserveConflictOnMismatch bool
}

// UpdateChipIndex updates a Chip's Index or branches a non-destructive `{ClientHash}` conflict variant
// when a concurrent modification is detected. Never silently overwrites!
func (s *Store) UpdateChipIndex(in UpdateChipInput, perms ChipPermissions) (Chip, error) {
	house := hsci.NormalizeHouseAlias(in.HouseAlias)
	if len(in.IndexContent) > s.maxIndexBytes {
		return Chip{}, fmt.Errorf("%w: index payload exceeds max limit (%d bytes)", ErrValidation, s.maxIndexBytes)
	}
	if strings.TrimSpace(in.ExpectedRevisionID) == "" {
		return Chip{}, fmt.Errorf("%w: expectedRevisionId (If-Match) is required to prevent blind overwrites", ErrValidation)
	}

	// Verify existence (including inherited Chip from parent Stack for copy-on-write materialization)
	inheritedChip, err := s.GetChip(house, in.StackAlias, in.ChipAlias, perms)
	if err != nil {
		return Chip{}, err
	}

	now := nowISO()
	summary := strings.TrimSpace(in.Summary)
	if summary == "" {
		summary = fmt.Sprintf("Update %s Index", in.ChipAlias)
	}
	approval := in.ApprovalState
	if approval == "" {
		if in.Actor.Kind == "agent" {
			approval = "agent-proposed"
		} else {
			approval = "human-approved"
		}
	}
	authorJSON, _ := json.Marshal(in.Actor)

	var actEvt ActivityEvent
	var actSeq, deltaSeq int64
	var detectedVariant *conflict.Variant
	var newRevID string
	canonicalAddr := hsci.FormatChip(house, in.StackAlias, in.ChipAlias)
	cliRef := hsci.FormatCLIReference(house, in.StackAlias, in.ChipAlias)

	err = s.WithWriteLock(func(tx *sql.Tx) error {
		var curRev, curContent, curConflictStatus, curTagsJSON, curRelatedJSON string
		err := tx.QueryRow(
			`SELECT current_revision_id, index_content, conflict_status, tags_json, related_addresses_json
			 FROM chips WHERE house_alias = ? AND stack_alias = ? AND alias = ? AND deleted = 0`,
			house, in.StackAlias, in.ChipAlias,
		).Scan(&curRev, &curContent, &curConflictStatus, &curTagsJSON, &curRelatedJSON)

		if errors.Is(err, sql.ErrNoRows) {
			// Copy-on-write materialization of an inherited Chip into the child Stack
			curRev = inheritedChip.CurrentRevisionID
			curContent = inheritedChip.IndexContent
			curConflictStatus = "clean"
			tb, _ := json.Marshal(inheritedChip.Tags)
			rb, _ := json.Marshal(inheritedChip.RelatedAddresses)
			curTagsJSON = string(tb)
			curRelatedJSON = string(rb)

			if _, err := tx.Exec(
				`INSERT INTO chips(
					house_alias, stack_alias, alias, canonical_address, cli_reference,
					index_content, content_type, content_hash, current_revision_id, parent_revision_id,
					author_json, approval_state, tags_json, related_addresses_json, conflict_status,
					size_bytes, deleted, created_at, updated_at
				) VALUES (?, ?, ?, ?, ?, ?, 'markdown', ?, ?, ?, ?, ?, ?, ?, 'clean', ?, 0, ?, ?)`,
				house, in.StackAlias, in.ChipAlias, canonicalAddr, cliRef,
				curContent, revision.ContentHash(curContent), curRev, inheritedChip.ParentRevisionID,
				string(authorJSON), inheritedChip.ApprovalState, curTagsJSON, curRelatedJSON,
				len(curContent), now, now,
			); err != nil {
				return err
			}
		} else if err != nil {
			return err
		}

		// Check Optimistic Concurrency & Open Conflict Status (Package 2.3 & 2.4)
		isMismatch := curRev != in.ExpectedRevisionID
		isAlreadyConflicted := curConflictStatus == "conflicted"

		if isMismatch || isAlreadyConflicted {
			if !in.PreserveConflictOnMismatch {
				if isAlreadyConflicted {
					return fmt.Errorf("%w: chip %s has unresolved conflict variants; resolve conflicts before overwriting", ErrConflictBlock, canonicalAddr)
				}
				return fmt.Errorf("%w: expected revision %s, but canonical head is %s", ErrConflictBlock, in.ExpectedRevisionID, curRev)
			}

			// Non-destructive Conflict Variant Preservation (RFC-0001 §4)
			clientHash := in.Actor.ClientHash
			if clientHash == "" {
				clientHash = shortClientHash(in.Actor.Handle)
			}
			clientName := in.Actor.ClientName
			if clientName == "" {
				clientName = in.Actor.DisplayName
			}

			variant := conflict.BuildVariant(
				house, in.StackAlias, in.ChipAlias,
				clientHash, clientName,
				in.ExpectedRevisionID,
				in.IndexContent, summary,
				in.Actor, now,
			)
			detectedVariant = &variant

			if _, err := tx.Exec(
				`INSERT INTO conflict_variants(
					id, house_alias, stack_alias, chip_alias, client_hash, client_name,
					variant_address, base_revision_id, revision_id, index_content, content_hash,
					author_json, summary, detected_at, resolved
				) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)`,
				variant.ID, house, in.StackAlias, in.ChipAlias, variant.ClientHash, variant.ClientName,
				variant.VariantAddress, variant.BaseRevisionID, variant.RevisionID,
				variant.IndexContent, variant.ContentHash, string(authorJSON), variant.Summary, now,
			); err != nil {
				return err
			}

			if _, err := tx.Exec(`UPDATE chips SET conflict_status = 'conflicted', updated_at = ? WHERE house_alias = ? AND stack_alias = ? AND alias = ?`, now, house, in.StackAlias, in.ChipAlias); err != nil {
				return err
			}

			if _, err := tx.Exec(
				`INSERT INTO revisions(
					id, house_alias, stack_alias, chip_alias, hsci_address, parent_revision_id,
					author_json, timestamp, summary, previous_content, content, content_hash,
					approval_state, is_conflict_variant, conflict_client_hash
				) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`,
				variant.RevisionID, house, in.StackAlias, in.ChipAlias, variant.VariantAddress, variant.BaseRevisionID,
				string(authorJSON), now, fmt.Sprintf("[Conflict Variant %s] %s", variant.ClientHash, summary),
				curContent, variant.IndexContent, variant.ContentHash, approval, variant.ClientHash,
			); err != nil {
				return err
			}

			_, _ = tx.Exec(`UPDATE clients SET sync_state = 'conflict-pending' WHERE client_hash = ?`, variant.ClientHash)

			actEvt = ActivityEvent{
				ID:          randomID("evt"),
				Type:        "conflict.detected",
				Timestamp:   now,
				Actor:       in.Actor,
				HouseAlias:  house,
				StackAlias:  in.StackAlias,
				ChipAlias:   in.ChipAlias,
				HSCIAddress: canonicalAddr,
				RevisionID:  variant.RevisionID,
				Summary:     fmt.Sprintf("Concurrent write conflict on %s preserved as {%s} without overwriting canonical %s", canonicalAddr, variant.ClientHash, curRev),
				Metadata: map[string]string{
					"canonicalRevision": curRev,
					"baseRevision":      in.ExpectedRevisionID,
					"variantAddress":    variant.VariantAddress,
				},
			}
			actSeq, err = insertActivityTx(tx, actEvt)
			if err != nil {
				return err
			}
			deltaSeq, err = insertSyncJournalTx(tx, "conflict.detected", house, in.StackAlias, in.ChipAlias, variant.VariantAddress, variant.RevisionID, variant, now)
			return err
		}

		// Clean Optimistic Concurrency Match -> Commit New Canonical Revision
		newRevID = revision.NewID()
		cHash := revision.ContentHash(in.IndexContent)
		if in.Tags != nil {
			tb, _ := json.Marshal(in.Tags)
			curTagsJSON = string(tb)
		}
		if in.RelatedAddresses != nil {
			rb, _ := json.Marshal(in.RelatedAddresses)
			curRelatedJSON = string(rb)
		}

		if _, err := tx.Exec(
			`UPDATE chips SET
				index_content = ?, content_hash = ?, current_revision_id = ?, parent_revision_id = ?,
				author_json = ?, approval_state = ?, tags_json = ?, related_addresses_json = ?,
				size_bytes = ?, updated_at = ?
			 WHERE house_alias = ? AND stack_alias = ? AND alias = ?`,
			in.IndexContent, cHash, newRevID, curRev,
			string(authorJSON), approval, curTagsJSON, curRelatedJSON,
			len(in.IndexContent), now,
			house, in.StackAlias, in.ChipAlias,
		); err != nil {
			return err
		}

		if _, err := tx.Exec(
			`INSERT INTO revisions(
				id, house_alias, stack_alias, chip_alias, hsci_address, parent_revision_id,
				author_json, timestamp, summary, previous_content, content, content_hash,
				approval_state, is_conflict_variant
			) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)`,
			newRevID, house, in.StackAlias, in.ChipAlias, canonicalAddr, curRev,
			string(authorJSON), now, summary, curContent, in.IndexContent, cHash, approval,
		); err != nil {
			return err
		}

		_, _ = tx.Exec(`UPDATE stacks SET head_revision_id = ?, updated_at = ? WHERE house_alias = ? AND alias = ?`, newRevID, now, house, in.StackAlias)
		_, _ = tx.Exec(`UPDATE houses SET updated_at = ?, updated_by_json = ? WHERE alias = ?`, now, string(authorJSON), house)

		actEvt = ActivityEvent{
			ID:          randomID("evt"),
			Type:        "chip.updated",
			Timestamp:   now,
			Actor:       in.Actor,
			HouseAlias:  house,
			StackAlias:  in.StackAlias,
			ChipAlias:   in.ChipAlias,
			HSCIAddress: canonicalAddr,
			RevisionID:  newRevID,
			Summary:     summary,
		}
		actSeq, err = insertActivityTx(tx, actEvt)
		if err != nil {
			return err
		}
		deltaSeq, err = insertSyncJournalTx(tx, "chip.updated", house, in.StackAlias, in.ChipAlias, canonicalAddr, newRevID, map[string]string{
			"revisionId":       newRevID,
			"parentRevisionId": curRev,
			"summary":          summary,
		}, now)
		return err
	})
	if err != nil {
		return Chip{}, err
	}

	actEvt.Seq = actSeq
	s.bus.PublishActivity(events.ActivityNotification{Seq: actSeq, Event: actEvt})

	updatedChip, getErr := s.GetChip(house, in.StackAlias, in.ChipAlias, perms)
	if getErr != nil {
		return Chip{}, getErr
	}

	if detectedVariant != nil {
		s.metrics.IncConflictsDetected()
		s.metrics.IncRevisionsCreated()
		s.metrics.IncSyncEvents()
		s.bus.PublishDelta(events.SyncDeltaNotification{
			Seq:         deltaSeq,
			EventType:   "conflict.detected",
			HouseAlias:  house,
			StackAlias:  in.StackAlias,
			ChipAlias:   in.ChipAlias,
			HSCIAddress: detectedVariant.VariantAddress,
			RevisionID:  detectedVariant.RevisionID,
			Timestamp:   now,
			Payload:     detectedVariant,
		})
		return updatedChip, &ConflictDetectedError{
			Message: fmt.Sprintf("concurrent write conflict on %s against expected revision %s", canonicalAddr, in.ExpectedRevisionID),
			Chip:    updatedChip,
			Variant: *detectedVariant,
		}
	}

	s.metrics.IncChipWrites()
	s.metrics.IncRevisionsCreated()
	s.metrics.IncSyncEvents()
	s.bus.PublishDelta(events.SyncDeltaNotification{
		Seq:         deltaSeq,
		EventType:   "chip.updated",
		HouseAlias:  house,
		StackAlias:  in.StackAlias,
		ChipAlias:   in.ChipAlias,
		HSCIAddress: canonicalAddr,
		RevisionID:  newRevID,
		Timestamp:   now,
	})

	return updatedChip, nil
}

// ResolveConflictInput holds parameters for merging open `{ClientHash}` conflict variants into a new canonical revision.
type ResolveConflictInput struct {
	HouseAlias                  string
	StackAlias                  string
	ChipAlias                   string
	ExpectedCanonicalRevisionID string
	ChosenContent               string
	ResolutionSummary           string
	ResolvedVariantIDs          []string
	Actor                       AuthorAttribution
}

// ResolveChipConflict resolves open conflict variants and commits an immutable merge revision.
func (s *Store) ResolveChipConflict(in ResolveConflictInput, perms ChipPermissions) (Chip, error) {
	house := hsci.NormalizeHouseAlias(in.HouseAlias)
	if len(in.ChosenContent) > s.maxIndexBytes {
		return Chip{}, fmt.Errorf("%w: index payload exceeds max limit", ErrValidation)
	}

	now := nowISO()
	mergeRevID := revision.NewID()
	cHash := revision.ContentHash(in.ChosenContent)
	canonicalAddr := hsci.FormatChip(house, in.StackAlias, in.ChipAlias)
	authorJSON, _ := json.Marshal(in.Actor)
	approval := "human-approved"
	if in.Actor.Kind == "agent" {
		approval = "agent-proposed"
	}

	var actEvt ActivityEvent
	var actSeq, deltaSeq int64

	err := s.WithWriteLock(func(tx *sql.Tx) error {
		var curRev, curContent string
		err := tx.QueryRow(
			`SELECT current_revision_id, index_content FROM chips WHERE house_alias = ? AND stack_alias = ? AND alias = ? AND deleted = 0`,
			house, in.StackAlias, in.ChipAlias,
		).Scan(&curRev, &curContent)
		if errors.Is(err, sql.ErrNoRows) {
			return fmt.Errorf("%w: chip %s", ErrNotFound, canonicalAddr)
		}
		if err != nil {
			return err
		}
		if curRev != in.ExpectedCanonicalRevisionID {
			return fmt.Errorf("%w: canonical revision moved to %s during resolution (expected %s)", ErrConflictBlock, curRev, in.ExpectedCanonicalRevisionID)
		}

		var resolvedHashes []string
		if len(in.ResolvedVariantIDs) == 0 {
			rows, err := tx.Query(`SELECT id, client_hash FROM conflict_variants WHERE house_alias = ? AND stack_alias = ? AND chip_alias = ? AND resolved = 0`, house, in.StackAlias, in.ChipAlias)
			if err != nil {
				return err
			}
			var ids []string
			for rows.Next() {
				var id, ch string
				if err := rows.Scan(&id, &ch); err == nil {
					ids = append(ids, id)
					resolvedHashes = append(resolvedHashes, ch)
				}
			}
			_ = rows.Close()
			in.ResolvedVariantIDs = ids
		} else {
			for _, vid := range in.ResolvedVariantIDs {
				var ch string
				if err := tx.QueryRow(`SELECT client_hash FROM conflict_variants WHERE id = ?`, vid).Scan(&ch); err == nil {
					resolvedHashes = append(resolvedHashes, ch)
				}
			}
		}

		for _, vid := range in.ResolvedVariantIDs {
			if _, err := tx.Exec(
				`UPDATE conflict_variants SET resolved = 1, resolved_in_revision_id = ? WHERE id = ? AND house_alias = ? AND stack_alias = ? AND chip_alias = ?`,
				mergeRevID, vid, house, in.StackAlias, in.ChipAlias,
			); err != nil {
				return err
			}
		}

		var remaining int
		if err := tx.QueryRow(
			`SELECT COUNT(1) FROM conflict_variants WHERE house_alias = ? AND stack_alias = ? AND chip_alias = ? AND resolved = 0`,
			house, in.StackAlias, in.ChipAlias,
		).Scan(&remaining); err != nil {
			return err
		}
		newStatus := "clean"
		if remaining > 0 {
			newStatus = "conflicted"
		}

		summary := strings.TrimSpace(in.ResolutionSummary)
		if summary == "" {
			summary = fmt.Sprintf("Resolved conflict variants {%s} into canonical %s", strings.Join(resolvedHashes, "}, {"), mergeRevID)
		}

		if _, err := tx.Exec(
			`UPDATE chips SET
				index_content = ?, content_hash = ?, current_revision_id = ?, parent_revision_id = ?,
				author_json = ?, approval_state = ?, conflict_status = ?, size_bytes = ?, updated_at = ?
			 WHERE house_alias = ? AND stack_alias = ? AND alias = ?`,
			in.ChosenContent, cHash, mergeRevID, curRev,
			string(authorJSON), approval, newStatus, len(in.ChosenContent), now,
			house, in.StackAlias, in.ChipAlias,
		); err != nil {
			return err
		}

		if _, err := tx.Exec(
			`INSERT INTO revisions(
				id, house_alias, stack_alias, chip_alias, hsci_address, parent_revision_id,
				author_json, timestamp, summary, previous_content, content, content_hash,
				approval_state, is_conflict_variant
			) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)`,
			mergeRevID, house, in.StackAlias, in.ChipAlias, canonicalAddr, curRev,
			string(authorJSON), now, summary, curContent, in.ChosenContent, cHash, approval,
		); err != nil {
			return err
		}

		_, _ = tx.Exec(`UPDATE stacks SET head_revision_id = ?, updated_at = ? WHERE house_alias = ? AND alias = ?`, mergeRevID, now, house, in.StackAlias)
		_, _ = tx.Exec(`UPDATE houses SET updated_at = ?, updated_by_json = ? WHERE alias = ?`, now, string(authorJSON), house)

		if newStatus == "clean" {
			_, _ = tx.Exec(
				`UPDATE clients SET sync_state = 'synced' WHERE sync_state = 'conflict-pending' AND active_house = ? AND active_stack = ? AND connection_state = 'connected'`,
				house, in.StackAlias,
			)
		}

		actEvt = ActivityEvent{
			ID:          randomID("evt"),
			Type:        "conflict.resolved",
			Timestamp:   now,
			Actor:       in.Actor,
			HouseAlias:  house,
			StackAlias:  in.StackAlias,
			ChipAlias:   in.ChipAlias,
			HSCIAddress: canonicalAddr,
			RevisionID:  mergeRevID,
			Summary:     summary,
		}
		var err2 error
		actSeq, err2 = insertActivityTx(tx, actEvt)
		if err2 != nil {
			return err2
		}
		deltaSeq, err2 = insertSyncJournalTx(tx, "conflict.resolved", house, in.StackAlias, in.ChipAlias, canonicalAddr, mergeRevID, map[string]string{
			"revisionId": mergeRevID,
			"summary":    summary,
		}, now)
		return err2
	})
	if err != nil {
		return Chip{}, err
	}

	s.metrics.IncConflictsResolved()
	s.metrics.IncRevisionsCreated()
	s.metrics.IncSyncEvents()
	actEvt.Seq = actSeq
	s.bus.PublishActivity(events.ActivityNotification{Seq: actSeq, Event: actEvt})
	s.bus.PublishDelta(events.SyncDeltaNotification{
		Seq:         deltaSeq,
		EventType:   "conflict.resolved",
		HouseAlias:  house,
		StackAlias:  in.StackAlias,
		ChipAlias:   in.ChipAlias,
		HSCIAddress: canonicalAddr,
		RevisionID:  mergeRevID,
		Timestamp:   now,
	})

	return s.GetChip(house, in.StackAlias, in.ChipAlias, perms)
}

// ListRevisions returns immutable revision history ordered newest-first.
func (s *Store) ListRevisions(houseAlias, stackAlias, chipAlias string) ([]Revision, error) {
	house := hsci.NormalizeHouseAlias(houseAlias)
	query := `SELECT seq, id, house_alias, stack_alias, chip_alias, hsci_address, parent_revision_id,
	                 author_json, timestamp, summary, previous_content, content, content_hash,
	                 approval_state, is_conflict_variant, conflict_client_hash, restored_from_revision_id
	          FROM revisions WHERE house_alias = ? AND stack_alias = ?`
	args := []interface{}{house, stackAlias}
	if chipAlias != "" {
		query += ` AND chip_alias = ?`
		args = append(args, chipAlias)
	}
	query += ` ORDER BY seq DESC LIMIT 200`

	rows, err := s.db.Query(query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	result := []Revision{}
	for rows.Next() {
		var r Revision
		var parentRev, prevContent, conflictHash, restoredFrom sql.NullString
		var authorRaw string
		var isConflict int
		if err := rows.Scan(
			&r.Seq, &r.ID, &r.HouseAlias, &r.StackAlias, &r.ChipAlias, &r.HSCIAddress, &parentRev,
			&authorRaw, &r.Timestamp, &r.Summary, &prevContent, &r.Content, &r.ContentHash,
			&r.ApprovalState, &isConflict, &conflictHash, &restoredFrom,
		); err != nil {
			return nil, err
		}
		if parentRev.Valid {
			p := parentRev.String
			r.ParentRevisionID = &p
		}
		if prevContent.Valid {
			pc := prevContent.String
			r.PreviousContent = &pc
		}
		r.IsConflictVariant = isConflict != 0
		if conflictHash.Valid {
			r.ConflictClientHash = conflictHash.String
		}
		if restoredFrom.Valid {
			r.RestoredFromRevisionID = restoredFrom.String
		}
		_ = json.Unmarshal([]byte(authorRaw), &r.Author)
		result = append(result, r)
	}
	return result, nil
}

// RestoreRevision restores an older revision by creating a NEW immutable head revision (Package 2.3).
func (s *Store) RestoreRevision(houseAlias, stackAlias, chipAlias, targetRevID, expectedCurRevID string, actor AuthorAttribution, perms ChipPermissions) (Chip, error) {
	house := hsci.NormalizeHouseAlias(houseAlias)
	var targetContent string
	err := s.db.QueryRow(
		`SELECT content FROM revisions WHERE id = ? AND house_alias = ?`,
		targetRevID, house,
	).Scan(&targetContent)
	if errors.Is(err, sql.ErrNoRows) {
		return Chip{}, fmt.Errorf("%w: revision %s", ErrNotFound, targetRevID)
	}
	if err != nil {
		return Chip{}, err
	}

	updated, err := s.UpdateChipIndex(UpdateChipInput{
		HouseAlias:                 house,
		StackAlias:                 stackAlias,
		ChipAlias:                  chipAlias,
		ExpectedRevisionID:         expectedCurRevID,
		IndexContent:               targetContent,
		Summary:                    fmt.Sprintf("Restore Index content from revision %s", targetRevID),
		ApprovalState:              "human-approved",
		Actor:                      actor,
		PreserveConflictOnMismatch: false,
	}, perms)
	if err != nil {
		return Chip{}, err
	}

	_ = s.WithWriteLock(func(tx *sql.Tx) error {
		_, err := tx.Exec(`UPDATE revisions SET restored_from_revision_id = ? WHERE id = ?`, targetRevID, updated.CurrentRevisionID)
		return err
	})
	return updated, nil
}

// ListOpenConflicts returns all Chips currently carrying unresolved `{ClientHash}` conflict variants.
func (s *Store) ListOpenConflicts(houseAlias string) ([]Chip, error) {
	query := `SELECT house_alias, stack_alias, alias FROM chips WHERE deleted = 0 AND conflict_status = 'conflicted'`
	var args []interface{}
	if houseAlias != "" {
		query += ` AND house_alias = ?`
		args = append(args, hsci.NormalizeHouseAlias(houseAlias))
	}
	rows, err := s.db.Query(query, args...)
	if err != nil {
		return nil, err
	}
	type ref struct{ h, st, c string }
	var refs []ref
	for rows.Next() {
		var r ref
		if err := rows.Scan(&r.h, &r.st, &r.c); err == nil {
			refs = append(refs, r)
		}
	}
	_ = rows.Close()

	out := make([]Chip, 0, len(refs))
	for _, r := range refs {
		if ch, err := s.GetChip(r.h, r.st, r.c, ChipPermissions{CanRead: true}); err == nil {
			out = append(out, ch)
		}
	}
	return out, nil
}

// ListActivity returns cursor-paginated activity events matching optional filters.
func (s *Store) ListActivity(cursor, limit int, eventType, houseAlias, searchQuery string) ([]ActivityEvent, int, *int, error) {
	if limit <= 0 || limit > 100 {
		limit = 20
	}
	if cursor < 0 {
		cursor = 0
	}

	where := `WHERE 1=1`
	var args []interface{}
	if eventType != "" && eventType != "all" {
		where += ` AND type = ?`
		args = append(args, eventType)
	}
	if houseAlias != "" {
		where += ` AND house_alias = ?`
		args = append(args, hsci.NormalizeHouseAlias(houseAlias))
	}
	if q := strings.TrimSpace(searchQuery); q != "" {
		like := "%" + strings.ToLower(q) + "%"
		where += ` AND (LOWER(summary) LIKE ? OR LOWER(COALESCE(hsci_address, '')) LIKE ? OR LOWER(COALESCE(revision_id, '')) LIKE ? OR LOWER(actor_json) LIKE ?)`
		args = append(args, like, like, like, like)
	}

	var total int
	if err := s.db.QueryRow(`SELECT COUNT(1) FROM activity_events `+where, args...).Scan(&total); err != nil {
		return nil, 0, nil, err
	}

	pageArgs := append(append([]interface{}{}, args...), limit, cursor)
	rows, err := s.db.Query(
		`SELECT seq, id, type, timestamp, actor_json, house_alias, stack_alias, chip_alias, hsci_address, revision_id, summary, metadata_json
		 FROM activity_events `+where+` ORDER BY seq DESC LIMIT ? OFFSET ?`,
		pageArgs...,
	)
	if err != nil {
		return nil, 0, nil, err
	}
	defer rows.Close()

	items := []ActivityEvent{}
	for rows.Next() {
		var e ActivityEvent
		var actorRaw string
		var h, st, ch, addr, rev, metaRaw sql.NullString
		if err := rows.Scan(&e.Seq, &e.ID, &e.Type, &e.Timestamp, &actorRaw, &h, &st, &ch, &addr, &rev, &e.Summary, &metaRaw); err != nil {
			return nil, 0, nil, err
		}
		_ = json.Unmarshal([]byte(actorRaw), &e.Actor)
		e.HouseAlias = h.String
		e.StackAlias = st.String
		e.ChipAlias = ch.String
		e.HSCIAddress = addr.String
		e.RevisionID = rev.String
		if metaRaw.Valid && metaRaw.String != "" {
			_ = json.Unmarshal([]byte(metaRaw.String), &e.Metadata)
		}
		items = append(items, e)
	}

	var nextCursor *int
	if cursor+limit < total {
		nc := cursor + limit
		nextCursor = &nc
	}
	return items, total, nextCursor, nil
}

// RecordActivity persists and broadcasts a custom activity event (e.g., client connect/disconnect, agent register, ACL change).
func (s *Store) RecordActivity(evt ActivityEvent) error {
	if evt.ID == "" {
		evt.ID = randomID("evt")
	}
	if evt.Timestamp == "" {
		evt.Timestamp = nowISO()
	}
	var seq int64
	err := s.WithWriteLock(func(tx *sql.Tx) error {
		var e error
		seq, e = insertActivityTx(tx, evt)
		return e
	})
	if err != nil {
		return err
	}
	evt.Seq = seq
	s.bus.PublishActivity(events.ActivityNotification{Seq: seq, Event: evt})
	return nil
}

// ListSyncDeltasSince returns missed Brain Sync journal entries for `(houseAlias, stackAlias)` since `sinceSeq`.
func (s *Store) ListSyncDeltasSince(houseAlias, stackAlias string, sinceSeq int64, limit int) ([]SyncJournalEntry, int64, error) {
	if limit <= 0 || limit > 500 {
		limit = 200
	}
	house := hsci.NormalizeHouseAlias(houseAlias)
	var headSeq int64
	_ = s.db.QueryRow(`SELECT COALESCE(MAX(seq), 0) FROM sync_journal`).Scan(&headSeq)

	rows, err := s.db.Query(
		`SELECT seq, event_type, house_alias, stack_alias, chip_alias, hsci_address, revision_id, payload_json, created_at
		 FROM sync_journal
		 WHERE house_alias = ? AND stack_alias = ? AND seq > ?
		 ORDER BY seq ASC LIMIT ?`,
		house, stackAlias, sinceSeq, limit,
	)
	if err != nil {
		return nil, headSeq, err
	}
	defer rows.Close()

	entries := []SyncJournalEntry{}
	for rows.Next() {
		var e SyncJournalEntry
		if err := rows.Scan(&e.Seq, &e.EventType, &e.HouseAlias, &e.StackAlias, &e.ChipAlias, &e.HSCIAddress, &e.RevisionID, &e.PayloadJSON, &e.CreatedAt); err != nil {
			return nil, headSeq, err
		}
		entries = append(entries, e)
	}
	return entries, headSeq, nil
}

// CurrentSyncSeq returns the latest monotonic sequence number in `sync_journal`.
func (s *Store) CurrentSyncSeq() int64 {
	var seq int64
	_ = s.db.QueryRow(`SELECT COALESCE(MAX(seq), 0) FROM sync_journal`).Scan(&seq)
	return seq
}

// CreateBackup performs an online atomic SQLite snapshot via `VACUUM INTO` (`Package 2.8`).
func (s *Store) CreateBackup() (string, error) {
	if s.dbPath == ":memory:" {
		return "", errors.New("cannot snapshot in-memory database")
	}
	if s.backupDir == "" {
		return "", errors.New("backup directory is not configured")
	}
	if err := os.MkdirAll(s.backupDir, 0o750); err != nil {
		return "", err
	}
	filename := fmt.Sprintf("hsc-snapshot-%s.db", time.Now().UTC().Format("20060102-150405"))
	dest := filepath.Join(s.backupDir, filename)
	escapedDest := strings.ReplaceAll(filepath.ToSlash(dest), "'", "''")

	s.writeMu.Lock()
	_, err := s.db.Exec(fmt.Sprintf("VACUUM INTO '%s'", escapedDest))
	s.writeMu.Unlock()
	if err != nil {
		return "", err
	}

	_ = s.SetSetting("last_backup_at", nowISO())
	_ = s.SetSetting("last_backup_path", dest)
	return dest, nil
}

// VerifyBackupIntegrity validates a snapshot file using `PRAGMA integrity_check` and copies it over a target DB path when offline restoring.
func VerifyBackupIntegrity(snapshotPath string) error {
	dsn := fmt.Sprintf("file:%s?mode=ro", filepath.ToSlash(snapshotPath))
	db, err := sql.Open("sqlite", dsn)
	if err != nil {
		return err
	}
	defer db.Close()

	var result string
	if err := db.QueryRow(`PRAGMA integrity_check`).Scan(&result); err != nil {
		return err
	}
	if strings.ToLower(strings.TrimSpace(result)) != "ok" {
		return fmt.Errorf("backup integrity check failed: %s", result)
	}
	return nil
}

// RestoreDatabaseFile validates `snapshotPath` and atomically replaces `targetDBPath` (used while server is stopped or re-opening).
func RestoreDatabaseFile(snapshotPath, targetDBPath string) error {
	if err := VerifyBackupIntegrity(snapshotPath); err != nil {
		return err
	}
	src, err := os.Open(snapshotPath)
	if err != nil {
		return err
	}
	defer src.Close()

	_ = os.Remove(targetDBPath + "-wal")
	_ = os.Remove(targetDBPath + "-shm")
	tmpPath := targetDBPath + ".restore.tmp"
	dst, err := os.OpenFile(tmpPath, os.O_CREATE|os.O_WRONLY|os.O_TRUNC, 0o640)
	if err != nil {
		return err
	}
	if _, err := io.Copy(dst, src); err != nil {
		_ = dst.Close()
		_ = os.Remove(tmpPath)
		return err
	}
	if err := dst.Sync(); err != nil {
		_ = dst.Close()
		return err
	}
	if err := dst.Close(); err != nil {
		return err
	}
	return os.Rename(tmpPath, targetDBPath)
}

// BackupSnapshot describes one SQLite backup file stored in the configured BackupDir.
type BackupSnapshot struct {
	Filename  string `json:"filename"`
	Path      string `json:"path"`
	SizeBytes int64  `json:"sizeBytes"`
	CreatedAt string `json:"createdAt"`
}

// ListBackups returns all `.db` backup snapshots in `BackupDir`, newest first.
func (s *Store) ListBackups() ([]BackupSnapshot, error) {
	if strings.TrimSpace(s.backupDir) == "" {
		return []BackupSnapshot{}, nil
	}
	entries, err := os.ReadDir(s.backupDir)
	if err != nil {
		if os.IsNotExist(err) {
			return []BackupSnapshot{}, nil
		}
		return nil, err
	}
	out := make([]BackupSnapshot, 0, len(entries))
	for _, e := range entries {
		if e.IsDir() || !strings.HasSuffix(e.Name(), ".db") {
			continue
		}
		info, err := e.Info()
		if err != nil {
			continue
		}
		out = append(out, BackupSnapshot{
			Filename:  e.Name(),
			Path:      filepath.Join(s.backupDir, e.Name()),
			SizeBytes: info.Size(),
			CreatedAt: info.ModTime().UTC().Format(time.RFC3339),
		})
	}
	sort.Slice(out, func(i, j int) bool {
		if out[i].CreatedAt == out[j].CreatedAt {
			return out[i].Filename > out[j].Filename
		}
		return out[i].CreatedAt > out[j].CreatedAt
	})
	return out, nil
}

// PruneBackups deletes the oldest backup snapshots when more than `keep` snapshots exist.
func (s *Store) PruneBackups(keep int) (int, error) {
	if keep <= 0 {
		return 0, nil
	}
	all, err := s.ListBackups()
	if err != nil {
		return 0, err
	}
	if len(all) <= keep {
		return 0, nil
	}
	removed := 0
	for _, snap := range all[keep:] {
		if err := os.Remove(snap.Path); err == nil {
			removed++
		}
	}
	return removed, nil
}

// StorageStats returns live storage footprint metrics for Settings -> Storage & Diagnostics.
func (s *Store) StorageStats() (usedBytes int64, totalChips int, totalRevisions int, openConflicts int) {
	if s.dbPath != ":memory:" {
		if st, err := os.Stat(s.dbPath); err == nil {
			usedBytes += st.Size()
		}
		if st, err := os.Stat(s.dbPath + "-wal"); err == nil {
			usedBytes += st.Size()
		}
	}
	_ = s.db.QueryRow(`SELECT COUNT(1) FROM chips WHERE deleted = 0`).Scan(&totalChips)
	_ = s.db.QueryRow(`SELECT COUNT(1) FROM revisions`).Scan(&totalRevisions)
	_ = s.db.QueryRow(`SELECT COUNT(1) FROM chips WHERE deleted = 0 AND conflict_status = 'conflicted'`).Scan(&openConflicts)
	return
}

// VerifyIntegrity runs SQLite's `PRAGMA integrity_check` against the live store.
func (s *Store) VerifyIntegrity() (string, error) {
	var result string
	if err := s.db.QueryRow(`PRAGMA integrity_check`).Scan(&result); err != nil {
		return "", err
	}
	if result != "ok" {
		return result, fmt.Errorf("sqlite integrity check failed: %s", result)
	}
	return result, nil
}

// WALCheckpoint flushes pending WAL frames into the main SQLite database file.
func (s *Store) WALCheckpoint() error {
	if s.dbPath == ":memory:" {
		return nil
	}
	_, err := s.db.Exec(`PRAGMA wal_checkpoint(PASSIVE)`)
	return err
}

func insertActivityTx(tx *sql.Tx, evt ActivityEvent) (int64, error) {
	actorJSON, _ := json.Marshal(evt.Actor)
	var metaStr interface{}
	if len(evt.Metadata) > 0 {
		mb, _ := json.Marshal(evt.Metadata)
		metaStr = string(mb)
	}
	res, err := tx.Exec(
		`INSERT INTO activity_events(id, type, timestamp, actor_json, house_alias, stack_alias, chip_alias, hsci_address, revision_id, summary, metadata_json)
		 VALUES (?, ?, ?, ?, NULLIF(?, ''), NULLIF(?, ''), NULLIF(?, ''), NULLIF(?, ''), NULLIF(?, ''), ?, ?)`,
		evt.ID, evt.Type, evt.Timestamp, string(actorJSON),
		evt.HouseAlias, evt.StackAlias, evt.ChipAlias, evt.HSCIAddress, evt.RevisionID,
		evt.Summary, metaStr,
	)
	if err != nil {
		return 0, err
	}
	return res.LastInsertId()
}

func insertSyncJournalTx(tx *sql.Tx, eventType, house, stack, chip, addr, revID string, payload interface{}, now string) (int64, error) {
	pb, _ := json.Marshal(payload)
	res, err := tx.Exec(
		`INSERT INTO sync_journal(event_type, house_alias, stack_alias, chip_alias, hsci_address, revision_id, payload_json, created_at)
		 VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
		eventType, house, stack, chip, addr, revID, string(pb), now,
	)
	if err != nil {
		return 0, err
	}
	return res.LastInsertId()
}

func shortClientHash(seed string) string {
	h := revision.ContentHash(seed)
	return h[:6]
}
