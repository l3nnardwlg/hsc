# HSC — Hierarchical Storage & Context

> **Git for code. HSC for knowledge.**

HSC is a self-hosted knowledge infrastructure server, CLI client, MCP bridge, and web console built for teams and AI agents to read, write, version, and synchronize structured knowledge simultaneously without silent overwrites.

---

## Core Concepts (RFC-0001 / HSCI)

Every knowledge unit has a canonical **HSCI address**:

```
/H{house}/S{stack}/C{"Chip Name"}/I
```

| Entity | Meaning |
|---|---|
| **House** (`/H{...}`) | Top-level project or domain knowledge space |
| **Stack** (`/S{...}`) | Versioned branch within a House (supports parent Stack inheritance) |
| **Chip** (`/C{"..."}`) | Addressable unit of knowledge with tags, references, and permissions |
| **Index** (`/I`) | Immutable revision-controlled content payload of a Chip |

**No silent Last-Write-Wins:** concurrent writes against a stale base revision are automatically preserved as `{ClientHash}` conflict variants so zero confirmed agent or developer writes are ever lost.

---

## Architecture

- **`cmd/hsc-server`** — Pure-Go HTTP REST + Brain Sync WebSocket server backed by SQLite WAL (`modernc.org/sqlite`), Argon2id auth, House/Stack ACLs, Prometheus `/metrics`, and OpenAPI 3.1 (`/api/v1/openapi.json`).
- **`cmd/hsc` & `client/`** — Cross-platform CLI client with OAuth-style browser device login (`hsc connect`), local SQLite offline cache, live WebSocket sync (`hsc watch`), and stdio MCP bridge (`hsc mcp serve`).
- **`cmd/hsc-sim`** — Multi-agent concurrent load simulator.
- **`console/`** — Self-hosted React + TypeScript + Vite web console (Overview, Houses, Knowledge Explorer, Revisions, Clients, Agents, Activity, Access, Settings, Device Approval).

---

## Quickstart (Docker Compose)

```bash
cp .env.example .env
docker compose up -d --build
```

Open `http://localhost:8480` in your browser to complete the first-run onboarding wizard (or set `HSC_BOOTSTRAP_*` variables in `.env` for headless bootstrap).

---

## CLI & AI Agent (MCP) Quickstart

Build the CLI:

```bash
go build -o hsc ./cmd/hsc
```

Connect your workstation via browser device authorization:

```bash
hsc connect --server http://localhost:8480
hsc status
hsc doctor
```

Read, write, search, and inspect knowledge:

```bash
hsc houses
hsc houses zeitgeist/Core.v1 --json
hsc write zeitgeist/Core.v1/Decision --text "# Auth\nUse Argon2id." --summary "initial decision"
hsc read zeitgeist/Core.v1/Decision --meta
hsc history zeitgeist/Core.v1/Decision
hsc conflicts
hsc search "Argon2id"
hsc watch zeitgeist/Core.v1
hsc rm zeitgeist/Core.v1/Decision --summary "superseded"
```

Connect AI coding agents over MCP (`hsc_search`, `hsc_browse`, `hsc_read`, `hsc_write`, `hsc_history`, `hsc_conflicts`):

```bash
hsc agents connect claude-code
hsc agents connect opencode
hsc agents connect cursor
hsc agents connect antigravity
```

---

## API & Observability Endpoints

- `GET /healthz` — Process liveness check
- `GET /readyz` — SQLite WAL readiness check
- `GET /metrics` — Prometheus text exposition (`0.0.4`)
- `GET /api/v1/openapi.json` — OpenAPI 3.1 specification
- `GET /api/v1/sync` — Brain Sync WebSocket endpoint (`hsci-brainsync/0.2`)

---

## Development & Testing

```bash
# Run all Go unit & integration tests
go vet ./...
go test -race ./...

# Build all Go binaries
make build

# Run Web Console typecheck, tests, and production build
cd console
npm ci
npm run typecheck
npm test
npm run build
```
