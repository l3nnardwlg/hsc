package client

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"time"

	_ "modernc.org/sqlite" // pure-Go driver: no CGO, so Windows builds need no C toolchain
)

// Cache is the local SQLite copy of the chips this machine has seen, plus the sync position per
// stack. It lets reads work offline and lets sync resume from the last seen sequence number.
type Cache struct{ db *sql.DB }

const cacheSchema = `
CREATE TABLE IF NOT EXISTS chips (
    house       TEXT NOT NULL,
    stack       TEXT NOT NULL,
    alias       TEXT NOT NULL,
    content     TEXT NOT NULL,
    revision_id TEXT NOT NULL,
    approval    TEXT NOT NULL DEFAULT '',
    conflicted  INTEGER NOT NULL DEFAULT 0,
    author      TEXT NOT NULL DEFAULT '',
    updated_at  TEXT NOT NULL DEFAULT '',
    cached_at   TEXT NOT NULL,
    PRIMARY KEY (house, stack, alias)
);
CREATE TABLE IF NOT EXISTS sync_state (
    house      TEXT NOT NULL,
    stack      TEXT NOT NULL,
    last_seq   INTEGER NOT NULL DEFAULT 0,
    synced_at  TEXT NOT NULL,
    PRIMARY KEY (house, stack)
);
CREATE TABLE IF NOT EXISTS meta (
    key   TEXT PRIMARY KEY,
    value TEXT NOT NULL
);
`

// OpenCache opens (creating if needed) the cache at path. Use ":memory:" in tests.
func OpenCache(path string) (*Cache, error) {
	dsn := "file::memory:?_pragma=foreign_keys(1)"
	if path != ":memory:" {
		if err := os.MkdirAll(filepath.Dir(path), 0o700); err != nil {
			return nil, err
		}
		dsn = "file:" + filepath.ToSlash(path) + "?_pragma=journal_mode(WAL)&_pragma=synchronous(NORMAL)&_pragma=busy_timeout(5000)"
	}
	db, err := sql.Open("sqlite", dsn)
	if err != nil {
		return nil, err
	}
	// One connection: the cache is tiny, and this avoids "database is locked" between the
	// sync loop and concurrent CLI/MCP reads, and keeps ":memory:" a single database.
	db.SetMaxOpenConns(1)
	if _, err := db.Exec(cacheSchema); err != nil {
		_ = db.Close()
		return nil, fmt.Errorf("initialise cache %s: %w", path, err)
	}
	return &Cache{db: db}, nil
}

// Close releases the database.
func (c *Cache) Close() error { return c.db.Close() }

func now() string { return time.Now().UTC().Format(time.RFC3339Nano) }

// PutChip stores a chip, replacing an older copy.
func (c *Cache) PutChip(ctx context.Context, ch Chip) error {
	conflicted := 0
	if ch.ConflictStatus == "conflicted" {
		conflicted = 1
	}
	_, err := c.db.ExecContext(ctx, `
		INSERT INTO chips(house, stack, alias, content, revision_id, approval, conflicted, author, updated_at, cached_at)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
		ON CONFLICT(house, stack, alias) DO UPDATE SET
		    content = excluded.content, revision_id = excluded.revision_id, approval = excluded.approval,
		    conflicted = excluded.conflicted, author = excluded.author,
		    updated_at = excluded.updated_at, cached_at = excluded.cached_at`,
		ch.HouseAlias, ch.StackAlias, ch.Alias, ch.IndexContent, ch.CurrentRevisionID, ch.ApprovalState,
		conflicted, ch.Author.DisplayName, ch.UpdatedAt, now())
	return err
}

// ReplaceStack swaps the cached chips of a stack for a fresh snapshot, so chips deleted on the
// server disappear locally too.
func (c *Cache) ReplaceStack(ctx context.Context, ref StackRef, chips []Chip) error {
	tx, err := c.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if _, err := tx.ExecContext(ctx, `DELETE FROM chips WHERE house = ? AND stack = ?`, ref.House, ref.Stack); err != nil {
		return err
	}
	for _, ch := range chips {
		conflicted := 0
		if ch.ConflictStatus == "conflicted" {
			conflicted = 1
		}
		if _, err := tx.ExecContext(ctx, `
			INSERT INTO chips(house, stack, alias, content, revision_id, approval, conflicted, author, updated_at, cached_at)
			VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
			ref.House, ref.Stack, ch.Alias, ch.IndexContent, ch.CurrentRevisionID, ch.ApprovalState,
			conflicted, ch.Author.DisplayName, ch.UpdatedAt, now()); err != nil {
			return err
		}
	}
	return tx.Commit()
}

// DeleteChip removes a chip that no longer exists on the server.
func (c *Cache) DeleteChip(ctx context.Context, ref ChipRef) error {
	_, err := c.db.ExecContext(ctx, `DELETE FROM chips WHERE house = ? AND stack = ? AND alias = ?`,
		ref.House, ref.Stack, ref.Chip)
	return err
}

// Track marks a stack as one this machine syncs, without touching its sequence position.
func (c *Cache) Track(ctx context.Context, ref StackRef) error {
	_, err := c.db.ExecContext(ctx, `
		INSERT INTO sync_state(house, stack, last_seq, synced_at) VALUES (?, ?, 0, ?)
		ON CONFLICT(house, stack) DO UPDATE SET synced_at = excluded.synced_at`,
		ref.House, ref.Stack, now())
	return err
}

// Untrack stops syncing a stack and drops its cached chips.
func (c *Cache) Untrack(ctx context.Context, ref StackRef) error {
	tx, err := c.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if _, err := tx.ExecContext(ctx, `DELETE FROM chips WHERE house = ? AND stack = ?`, ref.House, ref.Stack); err != nil {
		return err
	}
	if _, err := tx.ExecContext(ctx, `DELETE FROM sync_state WHERE house = ? AND stack = ?`, ref.House, ref.Stack); err != nil {
		return err
	}
	return tx.Commit()
}

// ErrNotCached means the chip has never been synced to this machine.
var ErrNotCached = errors.New("not in the local cache")

// CachedChip is a chip as stored locally.
type CachedChip struct {
	Ref        ChipRef
	Content    string
	RevisionID string
	Approval   string
	Conflicted bool
	Author     string
	UpdatedAt  string
	CachedAt   string
}

// Chip reads one chip from the cache.
func (c *Cache) Chip(ctx context.Context, ref ChipRef) (CachedChip, error) {
	var out CachedChip
	var conflicted int
	err := c.db.QueryRowContext(ctx, `
		SELECT content, revision_id, approval, conflicted, author, updated_at, cached_at
		FROM chips WHERE house = ? AND stack = ? AND alias = ?`, ref.House, ref.Stack, ref.Chip,
	).Scan(&out.Content, &out.RevisionID, &out.Approval, &conflicted, &out.Author, &out.UpdatedAt, &out.CachedAt)
	if errors.Is(err, sql.ErrNoRows) {
		return CachedChip{}, ErrNotCached
	}
	if err != nil {
		return CachedChip{}, err
	}
	out.Ref, out.Conflicted = ref, conflicted != 0
	return out, nil
}

// Chips lists the cached chips of a stack, ordered by alias.
func (c *Cache) Chips(ctx context.Context, ref StackRef) ([]CachedChip, error) {
	rows, err := c.db.QueryContext(ctx, `
		SELECT alias, content, revision_id, approval, conflicted, author, updated_at, cached_at
		FROM chips WHERE house = ? AND stack = ? ORDER BY alias`, ref.House, ref.Stack)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []CachedChip
	for rows.Next() {
		var cc CachedChip
		var alias string
		var conflicted int
		if err := rows.Scan(&alias, &cc.Content, &cc.RevisionID, &cc.Approval, &conflicted, &cc.Author, &cc.UpdatedAt, &cc.CachedAt); err != nil {
			return nil, err
		}
		cc.Ref, cc.Conflicted = ChipRef{House: ref.House, Stack: ref.Stack, Chip: alias}, conflicted != 0
		out = append(out, cc)
	}
	return out, rows.Err()
}

// Search does a case-insensitive substring match over cached aliases and content.
func (c *Cache) Search(ctx context.Context, query string, limit int) ([]CachedChip, error) {
	if limit <= 0 {
		limit = 20
	}
	like := "%" + escapeLike(strings.ToLower(strings.TrimSpace(query))) + "%"
	rows, err := c.db.QueryContext(ctx, `
		SELECT house, stack, alias, content, revision_id, approval, conflicted, author, updated_at, cached_at
		FROM chips
		WHERE LOWER(alias) LIKE ? ESCAPE '\' OR LOWER(content) LIKE ? ESCAPE '\'
		ORDER BY updated_at DESC LIMIT ?`, like, like, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []CachedChip
	for rows.Next() {
		var cc CachedChip
		var conflicted int
		if err := rows.Scan(&cc.Ref.House, &cc.Ref.Stack, &cc.Ref.Chip, &cc.Content, &cc.RevisionID,
			&cc.Approval, &conflicted, &cc.Author, &cc.UpdatedAt, &cc.CachedAt); err != nil {
			return nil, err
		}
		cc.Conflicted = conflicted != 0
		out = append(out, cc)
	}
	return out, rows.Err()
}

func escapeLike(s string) string {
	return strings.NewReplacer(`\`, `\\`, `%`, `\%`, `_`, `\_`).Replace(s)
}

// LastSeq returns the highest sync sequence number applied for a stack (0 if never synced).
func (c *Cache) LastSeq(ctx context.Context, ref StackRef) (int64, error) {
	var seq int64
	err := c.db.QueryRowContext(ctx, `SELECT last_seq FROM sync_state WHERE house = ? AND stack = ?`,
		ref.House, ref.Stack).Scan(&seq)
	if errors.Is(err, sql.ErrNoRows) {
		return 0, nil
	}
	return seq, err
}

// SetLastSeq records the sync position. It never moves backwards.
func (c *Cache) SetLastSeq(ctx context.Context, ref StackRef, seq int64) error {
	_, err := c.db.ExecContext(ctx, `
		INSERT INTO sync_state(house, stack, last_seq, synced_at) VALUES (?, ?, ?, ?)
		ON CONFLICT(house, stack) DO UPDATE SET
		    last_seq = MAX(sync_state.last_seq, excluded.last_seq), synced_at = excluded.synced_at`,
		ref.House, ref.Stack, seq, now())
	return err
}

// Stats summarises the cache for `hsc status`.
type Stats struct {
	Chips    int
	Stacks   int
	LastSync string
}

// Stats counts cached chips and stacks.
func (c *Cache) Stats(ctx context.Context) (Stats, error) {
	var s Stats
	if err := c.db.QueryRowContext(ctx, `SELECT COUNT(1) FROM chips`).Scan(&s.Chips); err != nil {
		return s, err
	}
	if err := c.db.QueryRowContext(ctx, `SELECT COUNT(1) FROM sync_state`).Scan(&s.Stacks); err != nil {
		return s, err
	}
	var last sql.NullString
	if err := c.db.QueryRowContext(ctx, `SELECT MAX(synced_at) FROM sync_state`).Scan(&last); err != nil {
		return s, err
	}
	s.LastSync = last.String
	return s, nil
}

// Subscriptions lists the stacks this machine syncs.
func (c *Cache) Subscriptions(ctx context.Context) ([]StackRef, error) {
	rows, err := c.db.QueryContext(ctx, `SELECT house, stack FROM sync_state ORDER BY house, stack`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []StackRef
	for rows.Next() {
		var r StackRef
		if err := rows.Scan(&r.House, &r.Stack); err != nil {
			return nil, err
		}
		out = append(out, r)
	}
	return out, rows.Err()
}

// Clear removes all cached chips and sync state from the local SQLite cache.
func (c *Cache) Clear(ctx context.Context) error {
	tx, err := c.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if _, err := tx.ExecContext(ctx, `DELETE FROM chips`); err != nil {
		return err
	}
	if _, err := tx.ExecContext(ctx, `DELETE FROM sync_state`); err != nil {
		return err
	}
	return tx.Commit()
}
