# HSC — Hierarchical Storage & Context

> **Git for code. HSC for knowledge.**

[![CI](https://github.com/l3nnardwlg/hsc/actions/workflows/ci.yml/badge.svg)](https://github.com/l3nnardwlg/hsc/actions/workflows/ci.yml)
[![CodeQL](https://github.com/l3nnardwlg/hsc/actions/workflows/codeql.yml/badge.svg)](https://github.com/l3nnardwlg/hsc/actions/workflows/codeql.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

HSC is a self-hosted knowledge infrastructure server, CLI client, MCP bridge, and web console built for teams and AI agents to read, write, version, and synchronize structured knowledge simultaneously — **without silent overwrites**.

---

## Core Concepts (RFC-0001 / HSCI)

Every knowledge unit has a canonical **HSCI address**:

```
/H{house}/S{stack}/C{"Chip Name"}/I
```

| Entity | Meaning |
| --- | --- |
| **House** (`/H{...}`) | Top-level project or domain knowledge space |
| **Stack** (`/S{...}`) | Versioned branch within a House (supports parent Stack inheritance) |
| **Chip** (`/C{"..."}`) | Addressable unit of knowledge with tags, references, and ACL permissions |
| **Index** (`/I`) | Immutable revision-controlled content payload of a Chip |

**No silent Last-Write-Wins:** concurrent writes against a stale base revision are automatically preserved as `{ClientHash}` conflict variants so zero confirmed agent or developer writes are ever lost.

---

## Quickstart

### 1. Deploy the Server (Docker Compose)

```bash
cp .env.example .env
docker compose up -d --build
```

Open `http://localhost:8480` to complete first-run onboarding (or configure `HSC_BOOTSTRAP_*` in `.env` for headless setup).

### 2. Install the `hsc` CLI

```bash
# Linux / macOS
curl -fsSL https://raw.githubusercontent.com/l3nnardwlg/hsc/main/scripts/install.sh | sh

# Windows (PowerShell)
irm https://raw.githubusercontent.com/l3nnardwlg/hsc/main/scripts/install.ps1 | iex

# Or build from source
go build -o hsc ./cmd/hsc
```

### 3. Connect & Use

```bash
hsc connect --server http://localhost:8480
hsc doctor
hsc houses
hsc write zeitgeist/Core.v1/Decision --text "# Auth\nUse Argon2id." --summary "initial decision"
hsc read zeitgeist/Core.v1/Decision --meta
hsc history zeitgeist/Core.v1/Decision
hsc watch zeitgeist/Core.v1
```

### 4. Connect AI Agents via MCP

```bash
hsc agents connect claude-code   # or: opencode, cursor, antigravity, windsurf, codex, generic
```

---

## Documentation

- [Architecture & RFC-0001](docs/architecture.md)
- [Production Deployment (Docker, Caddy, Nginx, Tailscale, systemd)](docs/deployment.md)
- [CLI Reference](docs/cli-reference.md)
- [AI Agent / MCP Integration](docs/mcp-integration.md)
- [Security & Hardening](docs/security.md)
- [Upgrading, Backup & Restore Runbook](docs/upgrading.md)
- [Changelog](CHANGELOG.md) · [Contributing](CONTRIBUTING.md) · [Security Policy](SECURITY.md)

---

## Development & Verification

```bash
go vet ./...
go test -race ./...
make build

cd console
npm ci
npm run typecheck
npm test
npm run build
```
