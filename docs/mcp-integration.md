# AI Agent Integration (MCP)

HSC exposes your shared knowledge base to any Model Context Protocol (MCP) host via `hsc mcp serve`. Every write is attributed to the connected agent by name, and optimistic concurrency ensures parallel agents never silently overwrite each other.

## Supported Tools

Run the matching command to get a copy-paste snippet with your exact binary path:

```bash
hsc agents connect claude-code
hsc agents connect opencode
hsc agents connect cursor
hsc agents connect antigravity
hsc agents connect windsurf
hsc agents connect codex
hsc agents connect generic
```

## Available MCP Tools

| Tool | Read-Only | Purpose |
| --- | :---: | --- |
| `hsc_search` | Yes | Full-text search across houses, stacks, and chips (falls back to offline cache) |
| `hsc_browse` | Yes | List houses, stacks in a house, or chips in a stack |
| `hsc_read` | Yes | Read chip content and current revision ID (capped at 100 KB) |
| `hsc_write` | No | Create a chip or update with `expectedRevision` (preserves conflicts on mismatch) |
| `hsc_history` | Yes | Inspect recent revision history for a chip or stack |
| `hsc_conflicts` | Yes | List all chips with unresolved conflict variants |
| `hsc_diff` | Yes | Compute a line-by-line diff between two revisions |
| `hsc_delete` | No | Soft-delete a chip (recoverable via `hsc undelete`) |
| `hsc_restore` | No | Restore a historical revision as a new head revision |
| `hsc_create_stack` | No | Create or branch a stack with optional parent inheritance |

## Windows + WSL Tip

Windows-native tools (e.g., Claude Code / Antigravity) and WSL tools (e.g., OpenCode) share context through the HSC server — not through shared local files. Run `hsc connect --server <url>` in each environment so each gets its own device identity.
