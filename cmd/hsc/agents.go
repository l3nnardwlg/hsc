package main

import (
	"context"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"strings"
	"text/tabwriter"
	"time"

	"github.com/l3nnardwlg/hsc/client"
	"github.com/l3nnardwlg/hsc/client/mcp"
)

func (a *app) mcp(ctx context.Context, args []string) error {
	if len(args) == 0 || args[0] != "serve" {
		return usagef("usage: hsc mcp serve   (started by an AI tool, speaks MCP on stdin/stdout)")
	}
	fs := a.flags("mcp serve", "[--offline-cache=false]")
	useCache := fs.Bool("offline-cache", true, "answer reads from the local cache when the server is unreachable")
	if _, err := parse(fs, args[1:], 0, 0); err != nil {
		return err
	}

	cfg, c, err := a.session()
	if err != nil {
		return err
	}
	bridge := &mcp.Bridge{Client: c, Name: cfg.Name}
	if *useCache {
		if cache, err := a.openCache(); err == nil {
			defer cache.Close()
			bridge.Cache = cache
		} else {
			// Reads still work online; say so on stderr, never on stdout.
			fmt.Fprintf(a.io.err, "hsc: local cache unavailable (%v); continuing without offline reads\n", err)
		}
	}

	logf := a.logWriter()
	defer logf.Close()
	fmt.Fprintf(logf, "%s mcp serve started for %s\n", time.Now().Format("15:04:05"), cfg.Server)

	srv := bridge.NewServer(client.Version)
	// stdout carries only protocol messages.
	err = srv.Serve(ctx, a.io.in, a.io.out)
	fmt.Fprintf(logf, "%s mcp serve ended\n", time.Now().Format("15:04:05"))
	return err
}

func (a *app) agents(ctx context.Context, args []string) error {
	if len(args) == 0 {
		return usagef("usage: hsc agents list | hsc agents connect <claude-code|opencode|cursor|antigravity|windsurf|codex|generic>")
	}
	switch args[0] {
	case "list":
		return a.agentsList(ctx, args[1:])
	case "connect":
		return a.agentsConnect(args[1:])
	}
	return usagef("unknown subcommand %q (use list or connect)", args[0])
}

func (a *app) agentsList(ctx context.Context, args []string) error {
	fs := a.flags("agents list", "[--json]")
	asJSON := fs.Bool("json", false, "output as JSON")
	if _, err := parse(fs, args, 0, 0); err != nil {
		return err
	}
	cfg, c, err := a.session()
	if err != nil {
		return err
	}
	ss, err := c.AgentSessions(ctx)
	if err != nil {
		return explain(err, cfg)
	}
	if *asJSON {
		return writeJSONOut(a.io.out, ss)
	}
	if len(ss) == 0 {
		fmt.Fprintln(a.io.out, "No agent sessions yet. They appear once an agent writes through `hsc mcp serve`.")
		return nil
	}
	w := tabwriter.NewWriter(a.io.out, 0, 0, 2, ' ', 0)
	defer w.Flush()
	fmt.Fprintln(w, "AGENT\tDEVICE\tSTATE\tCONTEXT\tLAST ACTIVE")
	for _, s := range ss {
		ctxName := "-"
		if s.CurrentHouse != nil && s.CurrentStack != nil {
			ctxName = *s.CurrentHouse + "/" + *s.CurrentStack
		}
		fmt.Fprintf(w, "%s\t%s\t%s\t%s\t%s\n", s.AgentName, s.ParentClientName, s.ConnectionState, ctxName, s.LastActivityAt)
	}
	return nil
}

// agentsConnect prints the exact setup for an AI tool instead of editing that tool's config.
// Those files belong to the user and to other programs; a wrong automatic edit is worse than
// a one-line copy and paste.
func (a *app) agentsConnect(args []string) error {
	fs := a.flags("agents connect", "<claude-code|opencode|cursor|antigravity|generic>")
	pos, err := parse(fs, args, 1, 1)
	if err != nil {
		return err
	}
	exe, err := os.Executable()
	if err != nil || exe == "" {
		exe = "hsc"
	} else if resolved, err := filepath.EvalSymlinks(exe); err == nil {
		exe = resolved
	}
	cfg, _ := client.LoadConfig(a.dir)
	if !cfg.Connected() {
		fmt.Fprintln(a.io.err, "Note: this device is not connected yet. Run `hsc connect --server <url>` first.")
	}

	w := a.io.out
	switch strings.ToLower(pos[0]) {
	case "claude-code", "claude":
		fmt.Fprintf(w, "Add HSC to Claude Code (run once):\n\n    claude mcp add hsc -- %s mcp serve\n\n", quoteIfNeeded(exe))
	case "opencode":
		fmt.Fprintf(w, "Add this to opencode.json (project) or ~/.config/opencode/opencode.json (global):\n\n")
		fmt.Fprintf(w, "    {\n      \"mcp\": {\n        \"hsc\": {\n          \"type\": \"local\",\n          \"command\": [%q, \"mcp\", \"serve\"],\n          \"enabled\": true\n        }\n      }\n    }\n\n", exe)
	case "cursor", "antigravity", "windsurf":
		fmt.Fprintf(w, "Add this entry under mcpServers in your %s MCP configuration:\n\n", strings.ToLower(pos[0]))
		fmt.Fprintf(w, "    {\n      \"mcpServers\": {\n        \"hsc\": {\n          \"command\": %q,\n          \"args\": [\"mcp\", \"serve\"]\n        }\n      }\n    }\n\n", exe)
	case "codex":
		fmt.Fprintf(w, "Add HSC to Codex CLI (~/.codex/config.toml):\n\n")
		fmt.Fprintf(w, "    [mcp_servers.hsc]\n    command = %q\n    args = [\"mcp\", \"serve\"]\n\n", exe)
	case "generic":
		fmt.Fprintf(w, "Any MCP host: run this as a stdio server.\n\n    command: %s\n    args:    mcp serve\n\n", quoteIfNeeded(exe))
	default:
		return usagef("unknown tool %q (use claude-code, opencode, cursor, antigravity, windsurf, codex, or generic)", pos[0])
	}
	printWSLHint(w)
	fmt.Fprintln(w, "Tools offered to the agent: hsc_search, hsc_browse, hsc_read, hsc_write, hsc_history, hsc_conflicts, hsc_diff, hsc_delete, hsc_restore, hsc_create_stack.")
	fmt.Fprintln(w, "Writes are attributed to the agent by name, so you can tell who wrote what in the console.")
	return nil
}

func printWSLHint(w io.Writer) {
	if os.Getenv("WSL_DISTRO_NAME") != "" {
		fmt.Fprintln(w, "You are in WSL: this is a separate device with its own login. Run `hsc connect` here too.")
		fmt.Fprintln(w, "Tools running in Windows and tools running in WSL share knowledge through the server, not through files.")
		fmt.Fprintln(w)
	}
}

func quoteIfNeeded(p string) string {
	if strings.ContainsAny(p, " \t") {
		return `"` + p + `"`
	}
	return p
}
