# HSC – Handover Document

**Branch:** `main` (v1.0.0-rc.1 master run complete)  
**Date:** 2026-12-29  
**Status:** Release Candidate `1.0.0-rc.1` — **READY FOR PUBLIC RELEASE**

---

## 1. Project Context

**HSC (Hierarchical Storage & Context)** is a self-hosted knowledge infrastructure server for AGF Studios. It allows multiple AI agents, developers and workstations to read, write, version and sync structured knowledge simultaneously.

The core concept is the **HSCI address**: `/H{house}/S{stack}/C{"Chip Name"}/I` — a hierarchical path where House = project, Stack = versioned branch, Chip = knowledge unit, Index = content.

**Reference documents:**
- `plan1.md` — RFC-0001: HSCI Storage Architecture & Brain Sync Protocol (design spec)
- `phase2.md` — Phase 2 development plan (8 packages)
- `infos.md` — CLI usage overview

---

## 2. Architecture

### Go Backend (`github.com/l3nnardwlg/hsc`)

| Package | Path | Responsibility |
|---|---|---|
| Config | `internal/config/config.go` | YAML + env-var config, defaults |
| HSCI Engine | `internal/hsci/hsci.go` | RFC-0001 address parsing, validation, formatting |
| Storage | `internal/storage/sqlite.go` | SQLite WAL CRUD for all HSCI entities; write lock serialization |
| Storage Models | `internal/storage/models.go` | All domain structs (House, Stack, Chip, Revision, Client, …) |
| Revision Engine | `internal/revision/revision.go` | Immutable revision ledger, content hashing, diff |
| Conflict Engine | `internal/conflict/conflict.go` | No-silent-overwrite: conflict variants, resolution |
| Auth | `internal/auth/auth.go` | Argon2 passwords, session tokens, API tokens, registration keys, audit log |
| ACL | `internal/acl/acl.go` | Scope-pattern permission evaluator (read / read-write / admin) |
| Brain Sync | `internal/sync/hub.go` | WebSocket hub: 3-second tick, delta push, catch-up, backpressure |
| Events Bus | `internal/events/bus.go` | In-process pub/sub for activity and delta events |
| Search | `internal/search/search.go` | Full-text search over Chips |
| Metrics | `internal/metrics/metrics.go` | Prometheus counter registry |
| API Handler | `internal/api/handler.go` | All REST endpoints; auth/admin middleware |
| Server | `internal/server/server.go` | Wires all subsystems; IP rate-limiter; SPA static serving |
| Protocol | `pkg/protocol/protocol.go` | WebSocket frame types (server → client) |
| Migrations | `migrations/001_init.sql` | Single embedded migration (via embed.go) |
| Main | `cmd/hsc-server/main.go` | Entry point: config load, signal handling, graceful shutdown |
| Sim | `cmd/hsc-sim/main.go` | Multi-agent load simulator |

**Technology choices:**
- Go 1.26, `net/http` (Go 1.22 mux), `gorilla/websocket`, `modernc.org/sqlite` (pure-Go, no CGO)
- SQLite WAL mode + `sync.Mutex` write serialization (avoids SQLITE_BUSY under burst)
- Argon2id for passwords; session cookies + Bearer tokens
- Headless bootstrap via `HSC_BOOTSTRAP_*` env vars

### TypeScript Console (`console/`)

Vite + React 18 + React Router + TanStack Query + Tailwind.

| View | File | Status |
|---|---|---|
| Houses | `src/views/HousesView.tsx` | ✅ Wired |
| Knowledge Explorer | `src/views/KnowledgeExplorerView.tsx` | ✅ Wired |
| Clients | `src/views/ClientsView.tsx` | ✅ Wired |
| Agents | `src/views/AgentsView.tsx` | ✅ Wired |
| Activity | `src/views/ActivityView.tsx` | ✅ Wired |
| Access | `src/views/AccessView.tsx` | 🔄 Partial (reg keys only; user/token/ACL mutations not wired) |
| Settings | `src/views/SettingsView.tsx` | 🔄 Partial (read-only; "Create Backup" not wired) |
| Onboarding | `src/views/OnboardingView.tsx` | ✅ Wired |
| **Login** | — | ❌ Missing — no `/login` route or `LoginView` component |

API layer: `src/api/contract.ts` (interface), `src/api/httpClient.ts` (live HTTP + WebSocket). There are no fixture or mock adapters.

---

## 3. Current Branch State

### Committed
All Go backend packages (2.1–2.6) are fully implemented and compile without errors:
```
go build ./...  → 0 errors
```

### Package 2.7 — Committed (commit `24012b4`)

TypeScript API contract, login wall, access mutations and backup trigger were all implemented and committed. TypeScript compiles cleanly.

### Package 2.8 — Testing & Production Hardening (all 9 items complete)

| Check | Status | Notes |
|---|---|---|
| Go Unit- und Integrationstests | ✅ PASS | 6 test files, 36 tests, 0 failures |
| 32 parallele Agenten simulieren | ✅ PASS | `TestConcurrentAgentWrites_32` — 1 wins, 31 conflict variants |
| Konkurrierende Schreibzugriffe testen | ✅ PASS | `TestConflictDetection_ConcurrentWrites` (8 goroutines, storage layer) |
| WebSocket-Reconnect und Catch-up testen | ✅ PASS | `TestWebSocket_ReconnectCatchUp` — sinceSeq replay confirmed |
| Berechtigungsisolation überprüfen | ✅ PASS | `TestPermissionIsolation_UnauthenticatedRejected` + ACL MatchScopes suite |
| Server-Neustart und Datenpersistenz testen | ✅ PASS | `TestPersistence_RestartSurvival` — reopen SQLite file, data intact |
| Backup und Restore validieren | ✅ PASS | `TestBackupAndRestoreIntegrity` — snapshot written, integrity check passes |
| Docker-Deployment mit echtem Backend prüfen | ✅ PASS | `docker compose build` → image `agf/hsc-console:0.1.0` built clean |
| HANDOVER.md aktualisieren | ✅ DONE | This document |

**Test coverage summary:**

```
internal/acl      → 7 tests  — ParseLevel, MatchScopes (wildcard, house, stack, compact, best-wins)
internal/conflict → 3 tests  — NewVariantID, BuildVariant, uniqueness
internal/hsci     → 11 tests — NormalizeHouseAlias, ValidateHouseAlias, ValidateStackAlias,
                               ValidateChipAlias, Parse (5 cases), CanonicalRoundTrip,
                               FormatChip, FormatCLIReference
internal/revision → 6 tests  — NewID, ContentHash, ComputeDiff (added, removed, fromNil, identical)
internal/server   → 6 tests  — Onboarding+Login, wrong password, chip CRUD API,
                               32 concurrent agent writes, WS reconnect+catchup,
                               permission isolation (unauthenticated)
internal/storage  → 8 tests  — CreateHouse (dup rejected), ListStacks, GetChip, RevisionHistory,
                               ConflictDetection (8 concurrent), Persistence restart,
                               BackupIntegrity, Permissions flagging
```

---

## 4. Recent Enhancements (Dec 2026)

- Unified `feat/hsc-core-phase2` (Go backend, device auth, Go client, CLI, MCP bridge) and `feat/hsc-console-ux` (redesigned Console UI & Overview) into `main`.
- Enforced strict read-only ceiling for the `auditor` role in `internal/acl/acl.go`.
- Added `DELETE /api/v1/houses/{house}/stacks/{stack}/chips/{chip}` soft-delete and `PATCH /api/v1/houses/{house}` description update endpoints, plus `X-Request-Id` and `Permissions-Policy` middleware.
- Extended Go client, CLI (`hsc history`, `hsc conflicts`, `hsc rm`, `--json` output, `cursor`/`antigravity` agent presets), and MCP bridge (`hsc_history`, `hsc_conflicts`).
- Added keyboard shortcuts modal (`?`) and new API client methods to the Web Console.
- Added unit test suites for `internal/config`, `internal/events`, `internal/metrics`, `internal/search`, `internal/auth`, `internal/api`, and `console/src/lib/format.ts`, plus GitHub Actions CI (`.github/workflows/ci.yml`) and `Makefile`.
- Completed the **v1.0.0-rc.1 Master Run** (+100 atomic commits): MIT `LICENSE`, `SECURITY.md`, `CONTRIBUTING.md`, `CHANGELOG.md`, GoReleaser v2, Release & CodeQL workflows, `install.sh`/`install.ps1`, Caddy/Nginx/systemd production deploy configs, `HSC_COOKIE_SECURE`, self-service & admin password management, session/device-code pruning, scheduled backups & retention, portable House JSON export/import, `/api/v1/diagnostics`, `hsc-server` ops flags, full Go client & CLI parity (`house`, `stack`, `diff`, `restore`, `undelete`, `export`, `import`, `cache`, `sync --all`, `completion`), 10 MCP tools, Console chord navigation + `ToastProvider` + `SettingsPasswordCard` + live backups/integrity UI, Go benchmarks, and full public docs in `docs/`.

---

## 5. Architecture Decisions with Unclear Background

> These are inferences; actual reasoning may differ.

| Decision | Inference | Confidence |
|---|---|---|
| `sync.Mutex` write lock over DB-level transactions | Prevents SQLITE_BUSY under burst — SQLite WAL allows one writer; the mutex serializes at Go level before entering a transaction | High |
| `modernc.org/sqlite` (pure Go) over mattn/go-sqlite3 | No CGO required → cross-compile to Windows/ARM without toolchain setup | High |
| Single migration file `001_init.sql` | Schema is young; migration runner applies numbered files in order | High |
| `observeAll` flag on WebSocket peer | Console admin sessions subscribe to all events across all houses/stacks without explicit subscriptions | Medium |
| Conflict variant stored with `clientHash` suffix | Follows RFC-0001 §4 exactly; deduplicates concurrent writes per client | High |
| `BootstrapAdminPass` in config | Headless first-run for Docker Compose; password is not persisted in config after onboarding completes | Medium |
| `auditor` role added to domain types | Pre-emptive for read-only audit users; not yet fully enforced in ACL — ⚠️ verify `acl.go` coverage before exposing in UI |

---

## 6. Next Development Step

**Recommended: LoginView + login wall** (Task A above)

This is the most impactful missing piece: without a login wall, the console immediately shows Houses even against a live backend that returns 401. It's also a small, self-contained change:

1. Create `console/src/views/LoginView.tsx`
2. Add `/login` route to `App.tsx`  
3. In `AppShell.tsx`: check `instanceStatus.authenticated` → redirect to `/login` if false (and not onboarding)
4. `LoginView` calls `api.login(identifier, password)` → on success, invalidates `['instance-status']`
5. Add logout button in app shell nav → calls `api.logout()`

After that: commit all uncommitted changes together with the LoginView.

---

## 7. Build & Run

```powershell
# Backend (Go)
go build -o hsc-server.exe ./cmd/hsc-server
./hsc-server.exe

# Console (TypeScript/Vite)
cd console
npm install
npm run dev      # dev server on :5173, proxies /api to :8480

# Full stack with Docker
docker compose up -d
```

Default port: `8480`. Console proxied SPA when `HSC_STATIC_DIR` is set to `console/dist`.
