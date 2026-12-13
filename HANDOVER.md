# HSC – Handover Document

**Branch:** `feat/hsc-core-phase2`  
**Date:** 2026-12-13  
**Status:** Phase 2 — Package 2.7 Web Console Integration, in progress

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

API layer: `src/api/contract.ts` (interface), `src/api/httpClient.ts` (live), `src/api/devFixtureClient.ts` (fixture stubs).

---

## 3. Current Branch State

### Committed
All Go backend packages (2.1–2.6) are fully implemented and compile without errors:
```
go build ./...  → 0 errors
```

### Uncommitted Changes (5 files — Package 2.7 API layer)

These changes extend the TypeScript API contract and both clients with methods that the Go backend already supports. TypeScript compiles cleanly (`tsc --noEmit → 0 errors`).

| File | What was added |
|---|---|
| `console/src/domain/types.ts` | `Chip.inheritedFromStack`, `InstanceStatus.authenticated`, `auditor` role, `OnboardingSetupPayload.adminEmail/adminPassword` |
| `console/src/api/contract.ts` | `login()`, `logout()`, `createUser()`, `createApiToken()`, `revokeApiToken()`, `createPermissionRule()`, `deletePermissionRule()`, `createBackup()`; extended `SyncStreamListener` event types |
| `console/src/api/httpClient.ts` | Implementations of all above |
| `console/src/api/devFixtureClient.ts` | Fixture stubs (mostly throw 501 NOT_IMPLEMENTED) |
| `console/src/state/ApiContext.tsx` | Sync stream handler now invalidates more React Query keys on delta/conflict/agent events; handles `handshake.ack` |

---

## 4. Open Tasks (Package 2.7)

### High priority — missing UI

**A. Login wall** _(not started)_
- `InstanceStatus.authenticated` is now in the domain type
- Need: `LoginView` component, `/login` route in `App.tsx`
- AppShell should redirect to `/login` when `status.authenticated === false && !status.onboardingRequired`
- `login()` and `logout()` are in the contract and clients — just need UI

**B. Access mutations** _(API ready, UI not wired)_
- `AccessView.tsx` tabs `users-groups`, `keys-tokens`, `permissions` need "Create" and "Delete" actions connected to: `createUser`, `createApiToken`, `revokeApiToken`, `createPermissionRule`, `deletePermissionRule`
- Currently only `createRegistrationKey` and `revokeRegistrationKey` are wired

**C. Backup trigger** _(API ready, UI not wired)_  
- `SettingsView.tsx` → "Backups" section needs a "Create Backup Now" button wired to `createBackup()`

### Medium priority

**D. Package 2.8 — Tests**
- Go unit/integration tests: storage, HSCI parser, conflict engine, auth, WebSocket hub
- No test files exist yet (`*.go` test files)

**E. hsc-sim validation** _(cmd/hsc-sim/main.go exists)_
- Multi-agent simulator exists; needs to be run against a live server and results reviewed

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
