# HSC CLI Reference

Install `hsc` from GitHub Releases:

```bash
# Linux / macOS
curl -fsSL https://raw.githubusercontent.com/l3nnardwlg/hsc/main/scripts/install.sh | sh

# Windows (PowerShell)
irm https://raw.githubusercontent.com/l3nnardwlg/hsc/main/scripts/install.ps1 | iex
```

## Authentication & Diagnostics

| Command | Description |
| --- | --- |
| `hsc connect --server <url>` | Pair this machine via browser device authorization (`login` alias) |
| `hsc logout` | Clear stored credentials on this machine |
| `hsc status [--json]` | Show server connectivity, identity, and local cache stats |
| `hsc whoami [--json]` | Show the currently authenticated identity |
| `hsc doctor` | Run end-to-end diagnostics (config, HTTP, auth, WebSocket, cache) |
| `hsc version [--json]` | Print client version and platform |

## Knowledge Management

| Command | Description |
| --- | --- |
| `hsc houses [house \| house/stack] [--json]` | List houses, stacks, or chips |
| `hsc house <create\|edit\|delete> <alias>` | Manage houses |
| `hsc stack <create\|edit\|delete> <house/stack>` | Manage stacks (supports `--parent`) |
| `hsc read <house/stack/chip> [--offline] [--meta]` | Print a chip's content |
| `hsc write <house/stack/chip> [--text \| --file] [--summary]` | Create or update a chip |
| `hsc rm <house/stack/chip> [--summary]` | Soft-delete a chip and evict from cache |
| `hsc undelete <house/stack/chip>` | Restore a soft-deleted chip |
| `hsc history <house/stack[/chip]> [-n N] [--json]` | View revision history |
| `hsc diff <before-rev> <after-rev> [--json]` | Show line-by-line diff between revisions |
| `hsc restore <house/stack/chip> <rev-id>` | Restore historical revision as new head |
| `hsc conflicts [--json]` | List chips with open conflict variants |
| `hsc search <query> [--offline] [--json]` | Full-text search across knowledge |
| `hsc export <house> [--out file.json]` | Export a house as portable JSON |
| `hsc import <target-house> <file.json>` | Idempotently import a house JSON snapshot |

## Sync, Cache & AI Agents

| Command | Description |
| --- | --- |
| `hsc sync [house/stack ...] [--all]` | Refresh local SQLite cache over REST |
| `hsc watch [house/stack ...] [-q]` | Keep stacks synced live over WebSocket |
| `hsc cache <stats\|clear>` | Inspect or clear the local SQLite cache |
| `hsc logs [-n N]` | Tail the client log |
| `hsc agents list [--json]` | List connected AI agent sessions |
| `hsc agents connect <tool>` | Print MCP setup for `claude-code`, `opencode`, `cursor`, `antigravity`, `windsurf`, `codex`, `generic` |
| `hsc mcp serve` | Run the stdio MCP server for AI hosts |
| `hsc completion <bash\|zsh\|fish\|powershell>` | Generate shell completion script |

## Headless / CI Environment Variables

- `HSC_SERVER` — Override server base URL without interactive `hsc connect`.
- `HSC_TOKEN` — Provide a scoped API token or client token for CI pipelines.
- `HSC_HOME` — Override config/cache directory.
