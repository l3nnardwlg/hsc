package main

import (
	"bufio"
	"context"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"time"

	"github.com/l3nnardwlg/hsc/client"
)

const logName = "hsc.log"

// logWriter appends to the client log. Failing to open it must never stop a sync.
func (a *app) logWriter() io.WriteCloser {
	if err := os.MkdirAll(a.dir, 0o700); err == nil {
		if f, err := os.OpenFile(filepath.Join(a.dir, logName), os.O_APPEND|os.O_CREATE|os.O_WRONLY, 0o600); err == nil {
			return f
		}
	}
	return nopCloser{io.Discard}
}

type nopCloser struct{ io.Writer }

func (nopCloser) Close() error { return nil }

// stacksFor resolves the stacks to sync: the ones named on the command line, else the ones
// already tracked in the cache.
func (a *app) stacksFor(ctx context.Context, cache *client.Cache, named []string) ([]client.StackRef, error) {
	var refs []client.StackRef
	for _, n := range named {
		ref, err := client.ParseStackRef(n)
		if err != nil {
			return nil, usagef("%v", err)
		}
		refs = append(refs, ref)
	}
	if len(refs) > 0 {
		return refs, nil
	}
	tracked, err := cache.Subscriptions(ctx)
	if err != nil {
		return nil, err
	}
	if len(tracked) == 0 {
		return nil, usagef("no stack given and none synced yet. Try: hsc sync <house>/<stack>")
	}
	return tracked, nil
}

func (a *app) syncCmd(ctx context.Context, args []string) error {
	fs := a.flags("sync", "[house/stack ...] [--all]")
	all := fs.Bool("all", false, "sync every accessible stack across all houses")
	pos, err := parse(fs, args, 0, -1)
	if err != nil {
		return err
	}
	cfg, c, err := a.session()
	if err != nil {
		return err
	}
	cache, err := a.openCache()
	if err != nil {
		return err
	}
	defer cache.Close()
	if *all {
		chips, stacks, err := client.SyncAll(ctx, c, cache)
		if err != nil {
			return explain(err, cfg)
		}
		fmt.Fprintf(a.io.out, "Synced %d chips from %d stack(s).\n", chips, stacks)
		return nil
	}
	refs, err := a.stacksFor(ctx, cache, pos)
	if err != nil {
		return err
	}
	n, err := client.SyncOnce(ctx, c, cache, refs)
	if err != nil {
		return explain(err, cfg)
	}
	fmt.Fprintf(a.io.out, "Synced %d chips from %d stack(s).\n", n, len(refs))
	return nil
}

func (a *app) watch(ctx context.Context, args []string) error {
	fs := a.flags("watch", "[house/stack ...] [-q]")
	quiet := fs.Bool("q", false, "do not print events, only log them")
	pos, err := parse(fs, args, 0, -1)
	if err != nil {
		return err
	}
	cfg, c, err := a.session()
	if err != nil {
		return err
	}
	cache, err := a.openCache()
	if err != nil {
		return err
	}
	defer cache.Close()
	refs, err := a.stacksFor(ctx, cache, pos)
	if err != nil {
		return err
	}
	for _, r := range refs {
		if err := cache.Track(ctx, r); err != nil {
			return err
		}
	}

	logf := a.logWriter()
	defer logf.Close()
	out := io.MultiWriter(logf)
	if !*quiet {
		out = io.MultiWriter(logf, a.io.out)
	}
	names := make([]string, len(refs))
	for i, r := range refs {
		names[i] = r.String()
	}
	fmt.Fprintf(a.io.out, "Watching %s on %s (Ctrl-C to stop)\n", strings.Join(names, ", "), cfg.Server)

	s := &client.Syncer{Client: c, Cache: cache, Stacks: refs, OnEvent: func(e client.Event) { fmt.Fprintln(out, describeEvent(e)) }}
	if err := s.Run(ctx); err != nil {
		return explain(err, cfg)
	}
	return context.Canceled
}

func describeEvent(e client.Event) string {
	ts := e.At.Format("15:04:05")
	switch e.Kind {
	case client.EventConnected:
		return ts + " connected"
	case client.EventDisconnected:
		if e.Err != nil {
			return fmt.Sprintf("%s disconnected (%v), retrying", ts, e.Err)
		}
		return ts + " disconnected, retrying"
	case client.EventSnapshot:
		return fmt.Sprintf("%s %s: loaded %d chips", ts, e.Stack, e.Count)
	case client.EventCatchup:
		return fmt.Sprintf("%s %s: caught up on %d missed changes", ts, e.Stack, e.Count)
	case client.EventChip:
		return fmt.Sprintf("%s %s updated (rev %s)", ts, e.Chip, e.RevisionID)
	case client.EventDeleted:
		return fmt.Sprintf("%s %s deleted", ts, e.Chip)
	case client.EventConflict:
		return fmt.Sprintf("%s CONFLICT on %s: a concurrent write was preserved", ts, e.Chip)
	case client.EventError:
		return fmt.Sprintf("%s error: %v", ts, e.Err)
	}
	return ts + " " + string(e.Kind)
}

func (a *app) logs(_ context.Context, args []string) error {
	fs := a.flags("logs", "[-n <lines>]")
	n := fs.Int("n", 50, "number of lines to show")
	if _, err := parse(fs, args, 0, 0); err != nil {
		return err
	}
	f, err := os.Open(filepath.Join(a.dir, logName))
	if errors.Is(err, os.ErrNotExist) {
		fmt.Fprintln(a.io.out, "No log yet. `hsc watch` writes one.")
		return nil
	}
	if err != nil {
		return err
	}
	defer f.Close()

	if *n <= 0 {
		*n = 50
	}
	ring := make([]string, 0, *n)
	sc := bufio.NewScanner(f)
	sc.Buffer(make([]byte, 64*1024), 1<<20)
	for sc.Scan() {
		if len(ring) == *n {
			ring = ring[1:]
		}
		ring = append(ring, sc.Text())
	}
	for _, l := range ring {
		fmt.Fprintln(a.io.out, l)
	}
	return sc.Err()
}

func (a *app) version(_ context.Context, args []string) error {
	fs := a.flags("version", "[--json]")
	asJSON := fs.Bool("json", false, "output as JSON")
	if _, err := parse(fs, args, 0, 0); err != nil {
		return err
	}
	if *asJSON {
		return writeJSONOut(a.io.out, map[string]string{
			"version": client.Version,
			"os":      runtime.GOOS,
			"arch":    runtime.GOARCH,
		})
	}
	fmt.Fprintf(a.io.out, "hsc %s (%s/%s)\n", client.Version, runtime.GOOS, runtime.GOARCH)
	return nil
}

func (a *app) whoami(ctx context.Context, args []string) error {
	fs := a.flags("whoami", "[--json]")
	asJSON := fs.Bool("json", false, "output as JSON")
	if _, err := parse(fs, args, 0, 0); err != nil {
		return err
	}
	cfg, c, err := a.session()
	if err != nil {
		return err
	}
	me, err := c.Me(ctx)
	if err != nil {
		return explain(err, cfg)
	}
	if *asJSON {
		return writeJSONOut(a.io.out, me)
	}
	fmt.Fprintf(a.io.out, "%s (%s) on %s\n", me.Handle, me.DisplayName, cfg.Server)
	return nil
}

// doctor runs each check independently and reports all of them, so one failure does not hide
// the others. It exits non-zero if any check failed.
func (a *app) doctor(ctx context.Context, args []string) error {
	fs := a.flags("doctor", "")
	if _, err := parse(fs, args, 0, 0); err != nil {
		return err
	}
	failed := 0
	report := func(ok bool, name, detail string) {
		mark := "ok  "
		if !ok {
			mark, failed = "FAIL", failed+1
		}
		fmt.Fprintf(a.io.out, "[%s] %-22s %s\n", mark, name, detail)
	}
	info := func(name, detail string) { fmt.Fprintf(a.io.out, "[info] %-22s %s\n", name, detail) }

	info("client", fmt.Sprintf("hsc %s on %s/%s", client.Version, runtime.GOOS, runtime.GOARCH))
	if os.Getenv("WSL_DISTRO_NAME") != "" {
		info("environment", "WSL ("+os.Getenv("WSL_DISTRO_NAME")+"); share one server with Windows tools by using the same server URL")
	}

	cfg, err := client.LoadConfig(a.dir)
	if err != nil {
		report(false, "config", err.Error())
		return errors.New("some checks failed")
	}
	report(true, "config directory", a.dir)
	if !cfg.Connected() {
		report(false, "credentials", "not connected; run `hsc connect --server <url>`")
		return errors.New("some checks failed")
	}
	report(true, "credentials", fmt.Sprintf("%s as %s", cfg.Name, cfg.Identity))

	c := client.New(cfg.Server, cfg.ClientToken)
	checkCtx, cancel := context.WithTimeout(ctx, 20*time.Second)
	defer cancel()

	st, err := c.Status(checkCtx)
	if err != nil {
		report(false, "server reachable", fmt.Sprintf("%s: %v", cfg.Server, err))
		if strings.HasPrefix(cfg.Server, "https://") {
			info("hint", "if the server has no TLS certificate, reconnect with an http:// address")
		}
		info("hint", "behind Tailscale? check `tailscale status` and that the server host is online")
		return errors.New("some checks failed")
	}
	report(true, "server reachable", fmt.Sprintf("%s (server %s)", st.InstanceName, st.Version))

	if me, err := c.Me(checkCtx); err != nil {
		var ae *client.APIError
		detail := err.Error()
		if errors.As(err, &ae) && ae.Status == http.StatusUnauthorized {
			detail = "the server rejects this device's token (revoked or expired); run `hsc connect` again"
		}
		report(false, "authentication", detail)
	} else {
		report(true, "authentication", "signed in as "+me.Handle)
		if hs, err := c.Houses(checkCtx); err != nil {
			report(false, "house access", err.Error())
		} else {
			report(true, "house access", fmt.Sprintf("%d house(s) visible", len(hs)))
		}
	}

	if d, err := c.PingSync(checkCtx); err != nil {
		report(false, "live sync (WebSocket)", err.Error())
		info("hint", "a reverse proxy must forward WebSocket upgrades on /api/v1/sync")
	} else {
		report(true, "live sync (WebSocket)", fmt.Sprintf("handshake in %s", d.Round(time.Millisecond)))
	}

	if cache, err := a.openCache(); err != nil {
		report(false, "local cache", err.Error())
	} else {
		stats, serr := cache.Stats(ctx)
		cache.Close()
		if serr != nil {
			report(false, "local cache", serr.Error())
		} else {
			report(true, "local cache", fmt.Sprintf("%d chips in %d stacks", stats.Chips, stats.Stacks))
		}
	}

	if failed > 0 {
		return fmt.Errorf("%d check(s) failed", failed)
	}
	fmt.Fprintln(a.io.out, "\nEverything looks good.")
	return nil
}
