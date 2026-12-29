package mcp

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"strings"
	"sync"

	"github.com/l3nnardwlg/hsc/client"
)

func bytesReader(b []byte) io.Reader { return bytes.NewReader(b) }

// maxReadBytes caps what one read hands to a model, so a huge chip cannot flood its context.
const maxReadBytes = 100_000

// Bridge connects HSC to a model host: it owns the tools and attributes writes to the agent
// that the host announces during the MCP handshake.
type Bridge struct {
	Client *client.Client
	Cache  *client.Cache // optional: enables offline reads
	Name   string        // device name, shown in activity

	mu    sync.RWMutex
	agent string // e.g. "claude-code", learnt from initialize
}

// NewServer returns an MCP server wired to this bridge.
func (b *Bridge) NewServer(version string) *Server {
	return &Server{
		Name:    "hsc",
		Version: version,
		Instructions: "HSC is the shared knowledge base for this team and its AI agents. " +
			"Before starting work, use hsc_search or hsc_browse to find existing decisions. " +
			"Read with hsc_read. To change a chip, read it first and pass its revision as expectedRevision to hsc_write. " +
			"Addresses look like house/stack/chip.",
		OnInitialize: func(name, _ string) {
			b.mu.Lock()
			b.agent = sanitizeAgent(name)
			b.mu.Unlock()
		},
		Tools: b.tools(),
	}
}

func sanitizeAgent(n string) string {
	n = strings.TrimSpace(n)
	if n == "" {
		return "mcp-agent"
	}
	if len(n) > 64 {
		n = n[:64]
	}
	return n
}

// writer returns a client whose requests are attributed to the connected agent.
func (b *Bridge) writer() *client.Client {
	b.mu.RLock()
	defer b.mu.RUnlock()
	if b.agent == "" {
		return b.Client.WithAgent(client.AgentIdentity{Name: "mcp-agent"})
	}
	return b.Client.WithAgent(client.AgentIdentity{Name: b.agent})
}

func str(desc string) map[string]any { return map[string]any{"type": "string", "description": desc} }

func object(required []string, props map[string]any) map[string]any {
	return map[string]any{"type": "object", "properties": props, "required": required, "additionalProperties": false}
}

func (b *Bridge) tools() []Tool {
	return []Tool{
		{
			Name:        "hsc_search",
			Description: "Search the shared HSC knowledge base. Use this first to find existing decisions and context before starting work.",
			ReadOnly:    true,
			Schema:      object([]string{"query"}, map[string]any{"query": str("Words to search for")}),
			Handler:     b.search,
		},
		{
			Name:        "hsc_browse",
			Description: "List what exists. With no path: all houses. With 'house': its stacks. With 'house/stack': its chips and their revisions.",
			ReadOnly:    true,
			Schema:      object(nil, map[string]any{"path": str("Optional: 'house' or 'house/stack'")}),
			Handler:     b.browse,
		},
		{
			Name:        "hsc_read",
			Description: "Read one chip. Returns its current revision (needed for hsc_write) and its content.",
			ReadOnly:    true,
			Schema:      object([]string{"address"}, map[string]any{"address": str("Chip address: house/stack/chip")}),
			Handler:     b.read,
		},
		{
			Name: "hsc_write",
			Description: "Create a chip, or update an existing one. To update, first read it and pass its revision as expectedRevision. " +
				"If someone changed it in the meantime your text is NOT lost: it is saved as a conflict variant for a human to resolve, and this tool reports an error.",
			Schema: object([]string{"address", "content"}, map[string]any{
				"address":          str("Chip address: house/stack/chip"),
				"content":          str("Full new content of the chip (replaces the old content)"),
				"summary":          str("Short description of the change"),
				"expectedRevision": str("Revision you read; required when the chip already exists"),
			}),
			Handler: b.write,
		},
		{
			Name:        "hsc_history",
			Description: "Inspect recent revision history for a chip (house/stack/chip) or stack (house/stack) to understand why decisions changed.",
			ReadOnly:    true,
			Schema: object([]string{"address"}, map[string]any{
				"address": str("Chip address (house/stack/chip) or stack address (house/stack)"),
			}),
			Handler: b.history,
		},
		{
			Name:        "hsc_conflicts",
			Description: "List all chips that currently have unresolved conflict variants.",
			ReadOnly:    true,
			Schema:      object(nil, map[string]any{}),
			Handler:     b.conflicts,
		},
		{
			Name:        "hsc_diff",
			Description: "Compute a line-by-line diff between two chip revision IDs.",
			ReadOnly:    true,
			Schema: object([]string{"afterRevisionId"}, map[string]any{
				"beforeRevisionId": str("Earlier revision ID (optional)"),
				"afterRevisionId":  str("Later revision ID"),
			}),
			Handler: b.diffRevisions,
		},
		{
			Name:        "hsc_delete",
			Description: "Soft-delete a chip (recoverable via undelete).",
			Schema: object([]string{"address"}, map[string]any{
				"address": str("Chip address: house/stack/chip"),
				"summary": str("Short reason for deletion"),
			}),
			Handler: b.deleteChip,
		},
		{
			Name:        "hsc_restore",
			Description: "Restore a chip to a historical revision by committing a new head revision.",
			Schema: object([]string{"address", "targetRevisionId"}, map[string]any{
				"address":          str("Chip address: house/stack/chip"),
				"targetRevisionId": str("Historical revision ID from hsc_history"),
			}),
			Handler: b.restoreRevision,
		},
		{
			Name:        "hsc_create_stack",
			Description: "Create or branch a new Stack inside a House, optionally inheriting chips from parentStack.",
			Schema: object([]string{"house", "stack"}, map[string]any{
				"house":       str("House alias"),
				"stack":       str("New stack alias, e.g. Auth.v2"),
				"parentStack": str("Optional parent stack alias to inherit from"),
				"description": str("Optional stack description"),
			}),
			Handler: b.createStack,
		},
	}
}

func (b *Bridge) search(ctx context.Context, raw json.RawMessage) (Result, error) {
	var a struct {
		Query string `json:"query"`
	}
	if err := Decode(raw, &a); err != nil {
		return Result{}, err
	}
	if strings.TrimSpace(a.Query) == "" {
		return Errorf("query is empty"), nil
	}

	res, err := b.Client.Search(ctx, a.Query)
	if err != nil {
		if !client.IsOffline(err) || b.Cache == nil {
			return Errorf("search failed: %v", err), nil
		}
		hits, cerr := b.Cache.Search(ctx, a.Query, 20)
		if cerr != nil {
			return Errorf("search failed: %v", err), nil
		}
		var sb strings.Builder
		sb.WriteString("(server unreachable: results from the local cache, possibly stale)\n")
		for _, h := range hits {
			fmt.Fprintf(&sb, "chip  %s  %s\n", h.Ref, snippet(h.Content, 100))
		}
		if len(hits) == 0 {
			sb.WriteString("No results.\n")
		}
		return Result{Text: sb.String()}, nil
	}
	if len(res) == 0 {
		return Result{Text: "No results."}, nil
	}
	var sb strings.Builder
	for _, r := range res {
		addr := r.HSCIAddress
		if addr == "" {
			addr = r.Title
		}
		fmt.Fprintf(&sb, "%-6s %s  %s\n", r.Kind, addr, snippet(r.Subtitle, 100))
	}
	return Result{Text: sb.String()}, nil
}

func (b *Bridge) browse(ctx context.Context, raw json.RawMessage) (Result, error) {
	var a struct {
		Path string `json:"path"`
	}
	if err := Decode(raw, &a); err != nil {
		return Result{}, err
	}
	path := strings.Trim(strings.TrimSpace(a.Path), "/")
	var sb strings.Builder

	switch {
	case path == "":
		hs, err := b.Client.Houses(ctx)
		if err != nil {
			return Errorf("could not list houses: %v", err), nil
		}
		if len(hs) == 0 {
			return Result{Text: "No houses are visible to this device."}, nil
		}
		for _, h := range hs {
			fmt.Fprintf(&sb, "%s  (%d stacks, %d chips)  %s\n", h.Alias, h.StackCount, h.ChipCount, snippet(h.Description, 80))
		}
	case !strings.Contains(path, "/"):
		ss, err := b.Client.Stacks(ctx, path)
		if err != nil {
			return Errorf("could not list stacks of %q: %v", path, err), nil
		}
		if len(ss) == 0 {
			// The server answers an unknown house with an empty list, so a typo looks the same
			// as an empty house. Say so, instead of letting the model assume the house is empty.
			return Result{Text: fmt.Sprintf("No stacks found in %q. Either it has none yet, or the house does not exist or is not visible to this device. Call hsc_browse with no path to list the houses.", path)}, nil
		}
		for _, s := range ss {
			fmt.Fprintf(&sb, "%s/%s  (%d chips)\n", path, s.Alias, s.ChipCount)
		}
	default:
		ref, err := client.ParseStackRef(path)
		if err != nil {
			return Errorf("%v", err), nil
		}
		cs, err := b.Client.Chips(ctx, ref)
		if err != nil {
			return Errorf("could not list chips of %q: %v", path, err), nil
		}
		for _, c := range cs {
			flag := ""
			if c.ConflictStatus == "conflicted" {
				flag = "  [CONFLICT: needs human resolution]"
			}
			fmt.Fprintf(&sb, "%s/%s  rev %s  by %s%s\n", ref, c.Alias, c.CurrentRevisionID, c.Author.DisplayName, flag)
		}
	}
	if sb.Len() == 0 {
		return Result{Text: "Nothing here yet."}, nil
	}
	return Result{Text: sb.String()}, nil
}

func (b *Bridge) read(ctx context.Context, raw json.RawMessage) (Result, error) {
	var a struct {
		Address string `json:"address"`
	}
	if err := Decode(raw, &a); err != nil {
		return Result{}, err
	}
	ref, err := client.ParseChipRef(a.Address)
	if err != nil {
		return Errorf("%v", err), nil
	}

	content, rev, author, note := "", "", "", ""
	ch, err := b.Client.Chip(ctx, ref)
	switch {
	case err == nil:
		content, rev, author = ch.IndexContent, ch.CurrentRevisionID, ch.Author.DisplayName
		if ch.ConflictStatus == "conflicted" {
			note = "WARNING: this chip has unresolved conflict variants; the text below is the canonical version."
		}
		if b.Cache != nil {
			_ = b.Cache.PutChip(ctx, ch)
		}
	case client.IsStatus(err, 404):
		return Errorf("%s does not exist. Use hsc_browse to see what exists, or hsc_write to create it.", ref), nil
	case client.IsOffline(err) && b.Cache != nil:
		cached, cerr := b.Cache.Chip(ctx, ref)
		if cerr != nil {
			return Errorf("server unreachable and %s is not in the local cache: %v", ref, err), nil
		}
		content, rev, author = cached.Content, cached.RevisionID, cached.Author
		note = "NOTE: server unreachable; this is the locally cached copy and may be stale. Do not write based on it."
	default:
		return Errorf("could not read %s: %v", ref, err), nil
	}

	truncated := false
	if len(content) > maxReadBytes {
		content, truncated = content[:maxReadBytes], true
	}
	var sb strings.Builder
	fmt.Fprintf(&sb, "address: %s\nrevision: %s\nauthor: %s\n", ref, rev, author)
	if note != "" {
		sb.WriteString(note + "\n")
	}
	sb.WriteString("\n" + content)
	if truncated {
		fmt.Fprintf(&sb, "\n\n[truncated at %d bytes]", maxReadBytes)
	}
	return Result{Text: sb.String()}, nil
}

func (b *Bridge) write(ctx context.Context, raw json.RawMessage) (Result, error) {
	var a struct {
		Address          string `json:"address"`
		Content          string `json:"content"`
		Summary          string `json:"summary"`
		ExpectedRevision string `json:"expectedRevision"`
	}
	if err := Decode(raw, &a); err != nil {
		return Result{}, err
	}
	ref, err := client.ParseChipRef(a.Address)
	if err != nil {
		return Errorf("%v", err), nil
	}
	w := b.writer()
	opt := client.WriteOptions{Summary: a.Summary}

	if strings.TrimSpace(a.ExpectedRevision) == "" {
		// Without a revision this may only create. Silently overwriting something the agent has
		// never seen is the one thing a shared knowledge base must not allow.
		ch, err := w.CreateChip(ctx, ref, a.Content, opt)
		if err == nil {
			b.remember(ctx, ch)
			return Result{Text: fmt.Sprintf("Created %s at revision %s.", ref, ch.CurrentRevisionID)}, nil
		}
		var ae *client.APIError
		if errors.As(err, &ae) && ae.Status == 409 {
			return Errorf("%s already exists. Read it with hsc_read and pass its revision as expectedRevision to update it.", ref), nil
		}
		return Errorf("could not create %s: %v", ref, err), nil
	}

	ch, err := w.UpdateChip(ctx, ref, a.ExpectedRevision, a.Content, opt)
	var ce *client.ConflictError
	switch {
	case err == nil:
		b.remember(ctx, ch)
		return Result{Text: fmt.Sprintf("Updated %s to revision %s.", ref, ch.CurrentRevisionID)}, nil
	case errors.As(err, &ce):
		return Errorf("CONFLICT: %s changed since you read it (you had revision %s). Your text was NOT applied but was saved as %s so nothing is lost. "+
			"Read %s again, merge the changes, and write again with the new revision; a human can also resolve it in the HSC console.",
			ref, a.ExpectedRevision, orVariant(ce.Variant.VariantAddress), ref), nil
	default:
		return Errorf("could not update %s: %v", ref, err), nil
	}
}

func orVariant(s string) string {
	if s == "" {
		return "a conflict variant"
	}
	return s
}

func (b *Bridge) history(ctx context.Context, raw json.RawMessage) (Result, error) {
	var a struct {
		Address string `json:"address"`
	}
	if err := Decode(raw, &a); err != nil {
		return Result{}, err
	}
	var stackRef client.StackRef
	var chipAlias string
	if cr, err := client.ParseChipRef(a.Address); err == nil {
		stackRef = client.StackRef{House: cr.House, Stack: cr.Stack}
		chipAlias = cr.Chip
	} else if sr, serr := client.ParseStackRef(a.Address); serr == nil {
		stackRef = sr
	} else {
		return Errorf("address must be house/stack or house/stack/chip, got %q", a.Address), nil
	}

	revs, err := b.Client.Revisions(ctx, stackRef, chipAlias)
	if err != nil {
		return Errorf("could not load history for %s: %v", a.Address, err), nil
	}
	if len(revs) == 0 {
		return Result{Text: "No revisions found."}, nil
	}
	if len(revs) > 20 {
		revs = revs[:20]
	}
	var sb strings.Builder
	for _, r := range revs {
		tag := ""
		if r.IsConflictVariant {
			tag = " [CONFLICT]"
		}
		author := r.Author.DisplayName
		if author == "" {
			author = r.Author.Handle
		}
		fmt.Fprintf(&sb, "%s%s  %s  %s  %s  %s\n", r.ID, tag, r.ChipAlias, author, r.Timestamp, snippet(r.Summary, 80))
	}
	return Result{Text: sb.String()}, nil
}

func (b *Bridge) conflicts(ctx context.Context, _ json.RawMessage) (Result, error) {
	chips, err := b.Client.Conflicts(ctx)
	if err != nil {
		return Errorf("could not load conflicts: %v", err), nil
	}
	if len(chips) == 0 {
		return Result{Text: "No open conflicts."}, nil
	}
	var sb strings.Builder
	for _, ch := range chips {
		addr := ch.CanonicalAddress
		if addr == "" {
			addr = fmt.Sprintf("%s/%s/%s", ch.HouseAlias, ch.StackAlias, ch.Alias)
		}
		fmt.Fprintf(&sb, "%s  rev=%s  updated=%s\n", addr, ch.CurrentRevisionID, ch.UpdatedAt)
	}
	return Result{Text: sb.String()}, nil
}

func (b *Bridge) remember(ctx context.Context, ch client.Chip) {
	if b.Cache != nil {
		_ = b.Cache.PutChip(ctx, ch)
	}
}

func snippet(s string, max int) string {
	s = strings.Join(strings.Fields(s), " ")
	if len(s) > max {
		return s[:max-1] + "…"
	}
	return s
}
