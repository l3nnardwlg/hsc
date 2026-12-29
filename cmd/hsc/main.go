// Command hsc is the HSC client: it connects this machine to an HSC server, keeps a local copy
// of the knowledge in sync, and exposes it to AI agents over MCP.
package main

import (
	"context"
	"errors"
	"flag"
	"fmt"
	"io"
	"os"
	"os/signal"
	"strings"
	"syscall"
	"time"

	"github.com/l3nnardwlg/hsc/client"
)

type streams struct {
	in       io.Reader
	out, err io.Writer
}

// app carries everything a command needs, so tests can run commands against a temp directory
// and an in-process server without touching the real user config.
type app struct {
	dir string
	io  streams

	openBrowser  func(url string) error
	pollInterval time.Duration // overrides the server's device-login poll interval (tests)
}

// usageError marks a mistake in how the command was called (exit status 2).
type usageError struct{ msg string }

func (e usageError) Error() string { return e.msg }

func usagef(format string, a ...any) error { return usageError{fmt.Sprintf(format, a...)} }

// errHelp is returned after -h so the caller exits 0 without printing an error.
var errHelp = errors.New("help requested")

type command struct {
	name    string
	summary string
	run     func(a *app, ctx context.Context, args []string) error
}

func commands() []command {
	return []command{
		{"connect", "Connect this machine to an HSC server", (*app).connect},
		{"login", "Alias for connect", (*app).connect},
		{"logout", "Forget the stored credentials on this machine", (*app).logout},
		{"status", "Show connection and sync status", (*app).status},
		{"whoami", "Show the currently authenticated identity", (*app).whoami},
		{"houses", "List houses, or the stacks/chips inside one", (*app).houses},
		{"house", "house create|edit|delete <alias>", (*app).houseCmd},
		{"stack", "stack create|edit|delete <house/stack>", (*app).stackCmd},
		{"read", "Print a chip: hsc read house/stack/chip", (*app).read},
		{"write", "Create or update a chip", (*app).write},
		{"rm", "Soft-delete a chip: hsc rm house/stack/chip", (*app).rm},
		{"undelete", "Restore a soft-deleted chip", (*app).undeleteCmd},
		{"restore", "Restore a chip to a historical revision", (*app).restoreCmd},
		{"diff", "Show line diff between two revisions", (*app).diffCmd},
		{"history", "Show revision history for a chip or stack", (*app).history},
		{"conflicts", "List chips with unresolved conflict variants", (*app).conflicts},
		{"export", "Export a house as portable JSON", (*app).exportCmd},
		{"import", "Import a house JSON snapshot", (*app).importCmd},
		{"search", "Search the knowledge base", (*app).search},
		{"sync", "Refresh the local cache once", (*app).syncCmd},
		{"cache", "cache stats|clear", (*app).cacheCmd},
		{"watch", "Keep stacks in sync live (Ctrl-C to stop)", (*app).watch},
		{"agents", "agents list | agents connect <tool>", (*app).agents},
		{"mcp", "mcp serve: expose HSC to AI agents over MCP", (*app).mcp},
		{"doctor", "Diagnose connection problems", (*app).doctor},
		{"logs", "Show the client log", (*app).logs},
		{"completion", "Generate shell completion script (bash|zsh|fish|powershell)", (*app).completionCmd},
		{"version", "Print the client version", (*app).version},
	}
}

func (a *app) usage() {
	fmt.Fprintln(a.io.err, "hsc - HSC client\n\nUsage: hsc <command> [flags]\n\nCommands:")
	for _, c := range commands() {
		fmt.Fprintf(a.io.err, "  %-9s %s\n", c.name, c.summary)
	}
	fmt.Fprintln(a.io.err, "\nRun `hsc <command> -h` for a command's flags.")
}

// run executes one invocation and returns the process exit status.
func (a *app) run(ctx context.Context, args []string) int {
	if len(args) == 0 || args[0] == "-h" || args[0] == "--help" || args[0] == "help" {
		a.usage()
		if len(args) == 0 {
			return 2
		}
		return 0
	}
	for _, c := range commands() {
		if c.name != args[0] {
			continue
		}
		err := c.run(a, ctx, args[1:])
		switch {
		case err == nil, errors.Is(err, errHelp):
			return 0
		case errors.As(err, new(usageError)):
			fmt.Fprintf(a.io.err, "hsc %s: %v\n", c.name, err)
			return 2
		case errors.Is(err, context.Canceled):
			return 130
		default:
			fmt.Fprintf(a.io.err, "hsc %s: %v\n", c.name, err)
			return 1
		}
	}
	fmt.Fprintf(a.io.err, "hsc: unknown command %q\n\n", args[0])
	a.usage()
	return 2
}

// flags builds a FlagSet that reports problems itself and does not exit the process.
func (a *app) flags(name, usage string) *flag.FlagSet {
	fs := flag.NewFlagSet(name, flag.ContinueOnError)
	fs.SetOutput(a.io.err)
	fs.Usage = func() {
		fmt.Fprintf(a.io.err, "Usage: hsc %s %s\n\nFlags:\n", name, usage)
		fs.PrintDefaults()
	}
	return fs
}

// parse reads flags that may appear before or after positional arguments, which is how people
// actually type `hsc write a/b/c --file notes.md`. It enforces min..max positionals (max < 0
// means unlimited).
func parse(fs *flag.FlagSet, args []string, min, max int) ([]string, error) {
	var pos []string
	for {
		if err := fs.Parse(args); err != nil {
			if errors.Is(err, flag.ErrHelp) {
				return nil, errHelp
			}
			return nil, usageError{err.Error()}
		}
		if fs.NArg() == 0 {
			break
		}
		pos = append(pos, fs.Arg(0))
		args = fs.Args()[1:]
	}
	if len(pos) < min || (max >= 0 && len(pos) > max) {
		var b strings.Builder
		fs.SetOutput(&b)
		fs.Usage()
		fs.SetOutput(io.Discard)
		return nil, usageError{fmt.Sprintf("wrong number of arguments\n%s", strings.TrimSpace(b.String()))}
	}
	return pos, nil
}

// session loads the stored credentials and returns a ready client.
func (a *app) session() (client.Config, *client.Client, error) {
	cfg, err := client.LoadConfig(a.dir)
	if err != nil {
		return cfg, nil, err
	}
	if !cfg.Connected() {
		return cfg, nil, client.ErrNotConnected
	}
	return cfg, client.New(cfg.Server, cfg.ClientToken), nil
}

func (a *app) openCache() (*client.Cache, error) {
	return client.OpenCache(client.CachePath(a.dir))
}

// explain turns low-level failures into something a person can act on.
func explain(err error, cfg client.Config) error {
	if err == nil {
		return nil
	}
	switch {
	case client.IsUnauthorized(err), errors.Is(err, client.ErrAuthRejected):
		return fmt.Errorf("the server no longer accepts this machine's credentials (revoked or expired). Run `hsc connect --server %s` again", cfg.Server)
	case client.IsOffline(err):
		return fmt.Errorf("cannot reach %s: %w", cfg.Server, err)
	}
	return err
}

func main() {
	dir, err := client.ConfigDir()
	if err != nil {
		fmt.Fprintln(os.Stderr, "hsc:", err)
		os.Exit(1)
	}
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	a := &app{
		dir:         dir,
		io:          streams{in: os.Stdin, out: os.Stdout, err: os.Stderr},
		openBrowser: openBrowser,
	}
	code := a.run(ctx, os.Args[1:])
	stop()
	os.Exit(code)
}
