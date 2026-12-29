package main

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"strings"
	"text/tabwriter"

	"github.com/l3nnardwlg/hsc/client"
)

func writeJSONOut(w io.Writer, v any) error {
	enc := json.NewEncoder(w)
	enc.SetIndent("", "  ")
	return enc.Encode(v)
}

func (a *app) status(ctx context.Context, args []string) error {
	fs := a.flags("status", "[--json]")
	asJSON := fs.Bool("json", false, "output as JSON")
	if _, err := parse(fs, args, 0, 0); err != nil {
		return err
	}
	cfg, err := client.LoadConfig(a.dir)
	if err != nil {
		return err
	}
	if *asJSON {
		out := map[string]any{
			"connected":  cfg.Connected(),
			"server":     cfg.Server,
			"device":     cfg.Name,
			"clientHash": cfg.ClientHash,
		}
		if cfg.Connected() {
			c := client.New(cfg.Server, cfg.ClientToken)
			if st, err := c.Status(ctx); err == nil {
				out["online"] = true
				out["instance"] = st.InstanceName
				out["serverVersion"] = st.Version
			} else {
				out["online"] = false
			}
		}
		return writeJSONOut(a.io.out, out)
	}
	if !cfg.Connected() {
		fmt.Fprintln(a.io.out, "Not connected. Run `hsc connect --server <url>`.")
		if cfg.Server != "" {
			fmt.Fprintf(a.io.out, "Last server: %s\n", cfg.Server)
		}
		return nil
	}

	c := client.New(cfg.Server, cfg.ClientToken)
	w := tabwriter.NewWriter(a.io.out, 0, 0, 2, ' ', 0)
	defer w.Flush()
	fmt.Fprintf(w, "Server:\t%s\n", cfg.Server)
	fmt.Fprintf(w, "Device:\t%s (#%s)\n", cfg.Name, cfg.ClientHash)

	st, err := c.Status(ctx)
	if err != nil {
		fmt.Fprintf(w, "Connection:\toffline (%v)\n", err)
		a.printCache(ctx, w)
		return nil
	}
	fmt.Fprintf(w, "Instance:\t%s (server %s)\n", st.InstanceName, st.Version)

	switch me, err := c.Me(ctx); {
	case err == nil:
		fmt.Fprintf(w, "Connection:\tonline, signed in as %s\n", me.Handle)
	case client.IsUnauthorized(err):
		fmt.Fprintln(w, "Connection:\tonline, but the server rejects this device (revoked or expired). Run `hsc connect` again.")
	default:
		fmt.Fprintf(w, "Connection:\tonline, identity check failed: %v\n", err)
	}
	a.printCache(ctx, w)
	return nil
}

func (a *app) printCache(ctx context.Context, w io.Writer) {
	cache, err := a.openCache()
	if err != nil {
		fmt.Fprintf(w, "Cache:\tunavailable (%v)\n", err)
		return
	}
	defer cache.Close()
	st, err := cache.Stats(ctx)
	if err != nil {
		fmt.Fprintf(w, "Cache:\tunreadable (%v)\n", err)
		return
	}
	last := "never"
	if st.LastSync != "" {
		last = st.LastSync
	}
	fmt.Fprintf(w, "Cache:\t%d chips in %d stacks, last sync %s\n", st.Chips, st.Stacks, last)
}

func (a *app) houses(ctx context.Context, args []string) error {
	fs := a.flags("houses", "[house | house/stack] [--json]")
	asJSON := fs.Bool("json", false, "output as JSON")
	pos, err := parse(fs, args, 0, 1)
	if err != nil {
		return err
	}
	cfg, c, err := a.session()
	if err != nil {
		return err
	}
	w := tabwriter.NewWriter(a.io.out, 0, 0, 2, ' ', 0)
	defer w.Flush()

	if len(pos) == 0 {
		hs, err := c.Houses(ctx)
		if err != nil {
			return explain(err, cfg)
		}
		if *asJSON {
			return writeJSONOut(a.io.out, hs)
		}
		if len(hs) == 0 {
			fmt.Fprintln(a.io.out, "No houses visible to this device.")
			return nil
		}
		fmt.Fprintln(w, "HOUSE\tSTACKS\tCHIPS\tDESCRIPTION")
		for _, h := range hs {
			fmt.Fprintf(w, "%s\t%d\t%d\t%s\n", h.Alias, h.StackCount, h.ChipCount, oneLine(h.Description, 60))
		}
		return nil
	}

	if !strings.Contains(pos[0], "/") {
		ss, err := c.Stacks(ctx, pos[0])
		if err != nil {
			return explain(err, cfg)
		}
		if *asJSON {
			return writeJSONOut(a.io.out, ss)
		}
		fmt.Fprintln(w, "STACK\tCHIPS")
		for _, s := range ss {
			fmt.Fprintf(w, "%s/%s\t%d\n", pos[0], s.Alias, s.ChipCount)
		}
		return nil
	}

	ref, err := client.ParseStackRef(pos[0])
	if err != nil {
		return usagef("%v", err)
	}
	cs, err := c.Chips(ctx, ref)
	if err != nil {
		return explain(err, cfg)
	}
	if *asJSON {
		return writeJSONOut(a.io.out, cs)
	}
	fmt.Fprintln(w, "CHIP\tREVISION\tSTATE\tAUTHOR")
	for _, ch := range cs {
		state := ch.ApprovalState
		if ch.ConflictStatus == "conflicted" {
			state += " (CONFLICT)"
		}
		fmt.Fprintf(w, "%s/%s\t%s\t%s\t%s\n", ref, ch.Alias, ch.CurrentRevisionID, state, ch.Author.DisplayName)
	}
	return nil
}

func oneLine(s string, max int) string {
	s = strings.Join(strings.Fields(s), " ")
	if len(s) > max {
		return s[:max-1] + "…"
	}
	return s
}

func (a *app) read(ctx context.Context, args []string) error {
	fs := a.flags("read", "<house/stack/chip> [--offline] [--meta]")
	offline := fs.Bool("offline", false, "read from the local cache only")
	meta := fs.Bool("meta", false, "print revision and author before the content")
	pos, err := parse(fs, args, 1, 1)
	if err != nil {
		return err
	}
	ref, err := client.ParseChipRef(pos[0])
	if err != nil {
		return usagef("%v", err)
	}
	cfg, c, sessErr := a.session()

	var content, rev, author, source string
	if !*offline && sessErr == nil {
		ch, err := c.Chip(ctx, ref)
		switch {
		case err == nil:
			content, rev, author, source = ch.IndexContent, ch.CurrentRevisionID, ch.Author.DisplayName, "server"
			if cache, cerr := a.openCache(); cerr == nil {
				_ = cache.PutChip(ctx, ch)
				cache.Close()
			}
		case client.IsStatus(err, 404), client.IsUnauthorized(err):
			return explain(err, cfg)
		default:
			// Unreachable server: fall back to the cache and say so.
			cached, cerr := a.cachedChip(ctx, ref)
			if cerr != nil {
				return explain(err, cfg)
			}
			content, rev, author, source = cached.Content, cached.RevisionID, cached.Author, "cache (server unreachable)"
		}
	} else {
		if sessErr != nil && !*offline {
			return sessErr
		}
		cached, err := a.cachedChip(ctx, ref)
		if err != nil {
			return fmt.Errorf("%s is not in the local cache; run `hsc sync %s/%s` while online", ref, ref.House, ref.Stack)
		}
		content, rev, author, source = cached.Content, cached.RevisionID, cached.Author, "cache"
	}

	if *meta {
		fmt.Fprintf(a.io.out, "address:  %s\nrevision: %s\nauthor:   %s\nsource:   %s\n\n", ref, rev, author, source)
	} else if strings.HasPrefix(source, "cache (") {
		fmt.Fprintln(a.io.err, "hsc: server unreachable, showing the cached copy")
	}
	fmt.Fprint(a.io.out, content)
	if !strings.HasSuffix(content, "\n") {
		fmt.Fprintln(a.io.out)
	}
	return nil
}

func (a *app) cachedChip(ctx context.Context, ref client.ChipRef) (client.CachedChip, error) {
	cache, err := a.openCache()
	if err != nil {
		return client.CachedChip{}, err
	}
	defer cache.Close()
	return cache.Chip(ctx, ref)
}

func (a *app) write(ctx context.Context, args []string) error {
	fs := a.flags("write", "<house/stack/chip> [--file <path> | --text <content>] [--summary <text>] [--agent <name>]")
	file := fs.String("file", "", "read the content from this file (use - for stdin; default when stdin is piped)")
	text := fs.String("text", "", "content given inline")
	summary := fs.String("summary", "", "short description of the change")
	agent := fs.String("agent", "", "attribute the write to this AI agent instead of you")
	model := fs.String("model", "", "model name to record with --agent")
	pos, err := parse(fs, args, 1, 1)
	if err != nil {
		return err
	}
	ref, err := client.ParseChipRef(pos[0])
	if err != nil {
		return usagef("%v", err)
	}
	content, err := a.readContent(*file, *text)
	if err != nil {
		return err
	}
	cfg, c, err := a.session()
	if err != nil {
		return err
	}
	if *agent != "" {
		c = c.WithAgent(client.AgentIdentity{Name: *agent, Model: *model})
	}
	opt := client.WriteOptions{Summary: *summary}

	existing, err := c.Chip(ctx, ref)
	switch {
	case client.IsStatus(err, 404):
		ch, err := c.CreateChip(ctx, ref, content, opt)
		if err != nil {
			return explain(err, cfg)
		}
		a.remember(ctx, ch)
		fmt.Fprintf(a.io.out, "Created %s at revision %s.\n", ref, ch.CurrentRevisionID)
		return nil
	case err != nil:
		return explain(err, cfg)
	}

	ch, err := c.UpdateChip(ctx, ref, existing.CurrentRevisionID, content, opt)
	var ce *client.ConflictError
	if errors.As(err, &ce) {
		fmt.Fprintf(a.io.err, "Someone changed %s while you were writing.\n", ref)
		fmt.Fprintf(a.io.err, "Your text was NOT lost: it is stored as %s next to the current version.\n", orUnknown(ce.Variant.VariantAddress))
		fmt.Fprintln(a.io.err, "Resolve it in the console under Houses.")
		return errors.New("write saved as a conflict variant, not applied")
	}
	if err != nil {
		return explain(err, cfg)
	}
	a.remember(ctx, ch)
	fmt.Fprintf(a.io.out, "Updated %s to revision %s.\n", ref, ch.CurrentRevisionID)
	return nil
}

func orUnknown(s string) string {
	if s == "" {
		return "a conflict variant"
	}
	return s
}

func (a *app) remember(ctx context.Context, ch client.Chip) {
	if cache, err := a.openCache(); err == nil {
		_ = cache.PutChip(ctx, ch)
		cache.Close()
	}
}

// readContent picks the content source. Stdin is only used when asked for or when it is piped,
// so an interactive `hsc write x/y/z` never silently hangs waiting for input.
func (a *app) readContent(file, text string) (string, error) {
	if file != "" && text != "" {
		return "", usagef("use either --file or --text, not both")
	}
	switch {
	case text != "":
		return text, nil
	case file != "" && file != "-":
		raw, err := os.ReadFile(file)
		if err != nil {
			return "", err
		}
		return string(raw), nil
	case file == "-" || stdinIsPiped(a.io.in):
		raw, err := io.ReadAll(io.LimitReader(a.io.in, 8<<20))
		if err != nil {
			return "", err
		}
		return string(raw), nil
	}
	return "", usagef("no content: pass --file, --text, or pipe it on stdin")
}

func stdinIsPiped(r io.Reader) bool {
	f, ok := r.(*os.File)
	if !ok {
		return r != nil // tests inject a reader
	}
	fi, err := f.Stat()
	return err == nil && fi.Mode()&os.ModeCharDevice == 0
}

func (a *app) search(ctx context.Context, args []string) error {
	fs := a.flags("search", "<query> [--offline] [--json]")
	offline := fs.Bool("offline", false, "search the local cache only")
	asJSON := fs.Bool("json", false, "output as JSON")
	pos, err := parse(fs, args, 1, -1)
	if err != nil {
		return err
	}
	query := strings.Join(pos, " ")
	cfg, c, sessErr := a.session()

	if !*offline && sessErr == nil {
		res, err := c.Search(ctx, query)
		if err == nil {
			if *asJSON {
				return writeJSONOut(a.io.out, res)
			}
			if len(res) == 0 {
				fmt.Fprintln(a.io.out, "No results.")
			}
			for _, r := range res {
				fmt.Fprintf(a.io.out, "%-8s %s  %s\n", r.Kind, firstNonEmpty(r.HSCIAddress, r.Title), oneLine(r.Subtitle, 70))
			}
			return nil
		}
		if client.IsUnauthorized(err) {
			return explain(err, cfg)
		}
		fmt.Fprintln(a.io.err, "hsc: server unreachable, searching the local cache")
	} else if sessErr != nil && !*offline {
		return sessErr
	}

	cache, err := a.openCache()
	if err != nil {
		return err
	}
	defer cache.Close()
	hits, err := cache.Search(ctx, query, 20)
	if err != nil {
		return err
	}
	if len(hits) == 0 {
		fmt.Fprintln(a.io.out, "No results in the local cache.")
	}
	for _, h := range hits {
		fmt.Fprintf(a.io.out, "chip     %s  %s\n", h.Ref, oneLine(h.Content, 70))
	}
	return nil
}

func firstNonEmpty(vals ...string) string {
	for _, v := range vals {
		if v != "" {
			return v
		}
	}
	return ""
}

func (a *app) history(ctx context.Context, args []string) error {
	fs := a.flags("history", "<house/stack | house/stack/chip> [-n <limit>] [--json]")
	limit := fs.Int("n", 20, "maximum number of revisions to show")
	asJSON := fs.Bool("json", false, "output as JSON")
	pos, err := parse(fs, args, 1, 1)
	if err != nil {
		return err
	}
	cfg, c, err := a.session()
	if err != nil {
		return err
	}

	var stackRef client.StackRef
	var chipAlias string
	if cr, err := client.ParseChipRef(pos[0]); err == nil {
		stackRef = client.StackRef{House: cr.House, Stack: cr.Stack}
		chipAlias = cr.Chip
	} else if sr, serr := client.ParseStackRef(pos[0]); serr == nil {
		stackRef = sr
	} else {
		return usagef("expected <house/stack> or <house/stack/chip>, got %q", pos[0])
	}

	revs, err := c.Revisions(ctx, stackRef, chipAlias)
	if err != nil {
		return explain(err, cfg)
	}
	if *limit > 0 && len(revs) > *limit {
		revs = revs[:*limit]
	}
	if *asJSON {
		return writeJSONOut(a.io.out, revs)
	}
	if len(revs) == 0 {
		fmt.Fprintln(a.io.out, "No revisions found.")
		return nil
	}

	w := tabwriter.NewWriter(a.io.out, 0, 0, 2, ' ', 0)
	defer w.Flush()
	fmt.Fprintln(w, "REVISION\tCHIP\tAUTHOR\tTIME\tSUMMARY")
	for _, r := range revs {
		revLabel := r.ID
		if r.IsConflictVariant {
			revLabel += " (CONFLICT)"
		}
		author := firstNonEmpty(r.Author.DisplayName, r.Author.Handle, "unknown")
		fmt.Fprintf(w, "%s\t%s\t%s\t%s\t%s\n", revLabel, r.ChipAlias, author, r.Timestamp, oneLine(r.Summary, 60))
	}
	return nil
}

func (a *app) conflicts(ctx context.Context, args []string) error {
	fs := a.flags("conflicts", "[--json]")
	asJSON := fs.Bool("json", false, "output as JSON")
	if _, err := parse(fs, args, 0, 0); err != nil {
		return err
	}
	cfg, c, err := a.session()
	if err != nil {
		return err
	}
	chips, err := c.Conflicts(ctx)
	if err != nil {
		return explain(err, cfg)
	}
	if *asJSON {
		return writeJSONOut(a.io.out, chips)
	}
	if len(chips) == 0 {
		fmt.Fprintln(a.io.out, "No open conflicts.")
		return nil
	}
	w := tabwriter.NewWriter(a.io.out, 0, 0, 2, ' ', 0)
	defer w.Flush()
	fmt.Fprintln(w, "ADDRESS\tREVISION\tUPDATED\tAUTHOR")
	for _, ch := range chips {
		addr := firstNonEmpty(ch.CanonicalAddress, fmt.Sprintf("%s/%s/%s", ch.HouseAlias, ch.StackAlias, ch.Alias))
		author := firstNonEmpty(ch.Author.DisplayName, ch.Author.Handle, "unknown")
		fmt.Fprintf(w, "%s\t%s\t%s\t%s\n", addr, ch.CurrentRevisionID, ch.UpdatedAt, author)
	}
	return nil
}

func (a *app) rm(ctx context.Context, args []string) error {
	fs := a.flags("rm", "<house/stack/chip> [--summary <reason>]")
	summary := fs.String("summary", "", "short reason for deleting the chip")
	pos, err := parse(fs, args, 1, 1)
	if err != nil {
		return err
	}
	ref, err := client.ParseChipRef(pos[0])
	if err != nil {
		return usagef("%v", err)
	}
	cfg, c, err := a.session()
	if err != nil {
		return err
	}
	if err := c.DeleteChip(ctx, ref, *summary); err != nil {
		return explain(err, cfg)
	}
	if cache, err := a.openCache(); err == nil {
		_ = cache.DeleteChip(ctx, ref)
		_ = cache.Close()
	}
	fmt.Fprintf(a.io.out, "Deleted %s.\n", ref)
	return nil
}
