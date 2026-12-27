# AGF HSC — Self-Hosted Web Console Architecture & Integration Specification

**Status:** Console implemented (`console/`); auth-only backend foundation implemented (`server/`); HSCI API integration pending.
**Source Specifications:** [`readme.md`](../readme.md), [`infos.md`](../infos.md), [`plan1.md`](../plan1.md) (RFC-0001 Draft v0.1)

---

## 1. Architectural Alignment & Documented Specification Nuances

Per repository governance, the existing specification documents (`plan1.md`, `infos.md`, `readme.md`) were treated as the authoritative source of truth. The following nuances across those documents were identified and preserved transparently:

1. **HSCI Storage Model (`H` · `S` · `C` · `I`)**:
   - `readme.md` (initial 6-line commit) listed `House / Stack / Room`.
   - `plan1.md` (RFC-0001 §2) formalizes the **HSCI Storage Architecture**: a **House** corresponds to a building, a **Stack** to a floor, a **Chip** to a room, and the **Index (`I`)** holds the actual knowledge content:
     ```text
     /H{zeitgeist}/S{Auth.v1}/C{"Coreauth System"}/I
     ```
   - The Web Console uses **House, Stack, Chip** with canonical `/H{...}/S{...}/C{...}/I` addressing and raw `/I` inspection, plus CLI shorthand references from `infos.md` (`hsc read zeitgeist/auth.v1/decision`, `hsc watch zeitgeist/Auth.v1`).

2. **House Alias Character Rules (`[a-z0-9]+` vs. `music-hall` Fixture)**:
   - RFC-0001 §2 defines House aliases as *"ASCII-Buchstaben und Zahlen; zwingend lowercase"* (`^[a-z0-9]+$`), while RFC-0001 §7 lists exact character/punctuation rules under Open Architectural Decisions.
   - New House creation in the console enforces RFC-0001 §2 (`[a-z0-9]+` with automatic lowercasing). The requested development fixture `music-hall` is included in the isolated fixture store and explicitly badged `RFC-0001 §7 legacy hyphen` so engineers can inspect legacy/open alias handling transparently.

3. **Naming Evolution (`AGF Brain` in RFC-0001 vs. `AGF HSC` / `hsc`)**:
   - `plan1.md` uses the working title *AGF Brain* and *Brain Sync Protocol* (with §6 component names explicitly marked *"nicht beschlossen"*), whereas the repository, `readme.md`, and `infos.md` establish **HSC** and the `hsc` CLI.
   - The console uses **AGF HSC** (`hsc`) as the product and CLI identity while preserving **HSCI** addressing and **Brain Sync Protocol** (persistent WebSocket sync, active House/Stack context isolation, 3-second sync cadence, and `{ClientHash}` conflict variant preservation).

---

## 2. Frontend Stack & Design Decisions

| Layer | Choice | Rationale |
|---|---|---|
| UI Framework | React 18 + TypeScript 5.7 (`strict: true`) | Predictable component model, strict compile-time safety (`noUncheckedIndexedAccess`), tiny static output |
| Routing | React Router 7 | Client-side navigation and deep links for the console |
| Build Tool | Vite 6 | Compiles to static assets (`console/dist/`) embeddable directly into the `hsc` server binary or static container without a production Node.js runtime |
| Styling & Tokens | Tailwind CSS 3 + CSS Custom Properties | Semantic monochrome light/dark/system tokens (`#FFFFFF` / `#F5F5F5` / `#171717` / `#2563EB` light; `#0C0C0D` / `#141416` / `#F4F4F5` dark), subtle 1px borders, zero AI gradients |
| Typography | `@fontsource/inter` & `@fontsource/jetbrains-mono` | Locally bundled WOFF2 font subsets — zero Google Fonts or external CDN requests (airgap-safe) |
| Data & Tables | `@tanstack/react-query` & `@tanstack/react-table` | Deterministic cache invalidation on 3s Brain Sync events and high-density sortable tables for 32+ concurrent agents |
| Markdown | `react-markdown` + `remark-gfm` | Renders React VDOM directly (no `dangerouslySetInnerHTML`) with URI scheme sanitization (`javascript:`, `data:`, `vbscript:` blocked) |
| Diff Engine | Pure TypeScript LCS (`src/lib/diff.ts`) | Zero external diff library bloat; supports both unified and side-by-side split revision/conflict comparison |
| Tests | Vitest 4 + Testing Library | Fast local verification of HSCI grammar, non-destructive conflict invariants, diff computation, authentication screens, and UI views |

---

## 3. Clean Separation of Concerns

```text
console/src/
├── domain/types.ts          # Pure HSCI, Brain Sync, Client, Agent, Access, and Settings models
├── lib/
│   ├── hsci.ts              # Canonical HSCI parser, formatter, CLI formatter, RFC-0001 validators
│   ├── diff.ts              # Pure TypeScript LCS line diff engine
│   └── format.ts            # UTC timestamps, relative durations, byte sizes
├── api/
│   ├── contract.ts          # Typed HscApiClient interface & structured HscApiError
│   ├── httpClient.ts        # Production same-origin HTTP (/api/v1) + WebSocket (/api/v1/sync) client
│   └── devFixtureClient.ts  # Explicit development-only adapter (disabled in production builds)
├── fixtures/devFixtures.ts  # Isolated development fixture store (5 Houses, 10 Clients, 34 Agents)
├── state/
│   ├── ThemeContext.tsx     # Light / Dark / System theme engine
│   └── ApiContext.tsx       # Adapter boundary + Brain Sync 3s WebSocket listener
├── components/
│   ├── ui/                  # Reusable Badge, StatusDot, Button, CopyButton, Modal, DiffViewer, MarkdownView
│   └── shell/               # AppShell, GlobalSearchModal (Ctrl/Cmd+K), ConnectClientModal
└── views/                   # Houses, KnowledgeExplorer, RevisionHistory, Clients, Agents, Activity, Access, Settings, Onboarding
```

### Key Safety Guarantees
- **No Silent Conflict Overwrites**: `updateChipIndex` sends `If-Match: <expectedRevisionId>` and blocks direct overwrites whenever open `{ClientHash}` conflict variants exist.
- **No Simulated Production Security Controls**: In `AccessView`, RBAC write controls check `capabilities.permissionsWrite` from the server and lock to read-only inspection rather than faking permission changes.
- **Truthful Connectivity States**: Server reachability, WebSocket Brain Sync state, client connection state (`connected` / `reconnecting` / `disconnected`), client sync state (`synced` / `offline-queued` / `conflict-pending`), and agent activity are tracked and displayed independently.
- **Delivery vs. Comprehension**: `AgentsView` reports `readsDelivered` and `writesCommitted` without claiming semantic understanding.

---

## 4. Backend Endpoint Contract & Implementation Status (`server/`)

The first backend milestone in `server/` implements PostgreSQL-backed accounts, email verification, login/session endpoints, liveness, and readiness. The console now has sign-in and registration screens connected to those auth routes. The backend does not yet implement the HSCI endpoints below, client/agent APIs, or WebSocket sync. See [`server/README.md`](../server/README.md) for the implemented auth API and deployment limitations.

| Method & Path | Purpose | Notes / Headers |
|---|---|---|
| `GET /api/v1/instance/status` | Header connectivity, version, user identity, summary counts | Used for health & onboarding detection |
| `GET /api/v1/search?q=<query>` | Global search across Houses, Stacks, Chips, Clients, Agents | Console also resolves `/H{}/S{}/C{}/I` locally |
| `GET /api/v1/houses` | List all Houses with Stack/Chip/Agent/Conflict counts | |
| `POST /api/v1/houses` | Create a House (`alias`, `description`, `initialStackAlias`) | Must enforce RFC-0001 lowercase validation |
| `GET /api/v1/houses/:house` | Fetch single House metadata | |
| `GET /api/v1/houses/:house/stacks` | List versioned Stacks in a House | |
| `POST /api/v1/houses/:house/stacks` | Create or branch a Stack (`alias`, `parentStackAlias`) | |
| `GET /api/v1/houses/:house/stacks/:stack/chips` | List Chips and open `{ClientHash}` conflict variants | |
| `POST /api/v1/houses/:house/stacks/:stack/chips` | Create a new Chip and initial Index (`/I`) revision | |
| `GET /api/v1/houses/:house/stacks/:stack/chips/:chip` | Fetch single Chip Index, metadata, permissions, conflicts | |
| `PUT /api/v1/houses/:house/stacks/:stack/chips/:chip/index` | Commit new Chip Index revision | Requires `If-Match: <expectedRevisionId>`; return `409` on conflict |
| `POST /api/v1/houses/:house/stacks/:stack/chips/:chip/conflicts/resolve` | Resolve sibling `{ClientHash}` variants into canonical head | Atomic transactional resolution |
| `GET /api/v1/houses/:house/stacks/:stack/revisions?chip=<chip>` | List chronological revision history (including conflict variants) | |
| `POST /api/v1/houses/:house/stacks/:stack/chips/:chip/restore` | Restore historical revision as a new head revision | Guarded by `expectedCurrentRevisionId` |
| `GET /api/v1/clients` | List registered HSC clients, connection state, sync state | |
| `PATCH /api/v1/clients/:id` | Rename registered HSC client | |
| `DELETE /api/v1/clients/:id` | Revoke client credentials and close active WebSocket leases | |
| `GET /api/v1/agents/sessions` | List concurrent agent sessions, subscriptions, I/O counters | Designed for 32+ concurrent sessions |
| `GET /api/v1/activity?cursor=&limit=&type=&house=&q=` | Cursor-paginated activity ledger | |
| `WS /api/v1/sync` | Persistent Brain Sync WebSocket stream (RFC-0001 §3) | Emits `sync.tick` (3s) & `activity.event` frames |
| `GET /api/v1/access` | Fetch users, groups, service accounts, agent policies, ACLs, audit log, and `capabilities` flags | |
| `POST /api/v1/access/registration-keys` | Generate pre-authorized client registration key | Returns one-time `plainTextSecret` |
| `DELETE /api/v1/access/registration-keys/:id` | Revoke registration key | |
| `GET /api/v1/settings` | Read instance settings & runtime diagnostics | |
| `PATCH /api/v1/settings/general` | Update instance name & default Stack alias | |
| `POST /api/v1/onboarding/complete` | Complete first-run instance, admin, and initial House setup | |
| `POST /api/v1/auth/device` | CLI browser pairing flow (`hsc connect --server <url>`) | Referenced in `infos.md` |

---

## 5. Local Development & Production Deployment

### Local Development
```bash
cd console
npm install
npm run dev
```

### Type Checking, Automated Tests & Static Build
```bash
cd console
npm run typecheck
npm test
npm run build
```

### One-Command Self-Hosted Docker Deployment

The Compose stack now builds PostgreSQL, the auth foundation, and the static console. Configure `.env` first:

```bash
cp .env.example .env
# Set HSC_DB_PASSWORD to a generated secret and HSC_APP_ORIGIN to the HTTPS origin.
docker compose up -d
```

The console binds to loopback by default (`HSC_BIND_ADDRESS=127.0.0.1`) for access through a TLS-terminating reverse proxy. The backend and database have no host-published ports. Production startup requires an HTTPS `HSC_APP_ORIGIN`. To enable self-registration, configure SMTP and set `HSC_REGISTRATION_ENABLED=true`; without complete SMTP configuration the backend fails startup rather than silently accepting signups.

- **Current server scope**: Account registration, email verification, login, logout, session lookup, `/health`, and PostgreSQL-backed `/ready`. The console's existing HSCI API contract remains unsupported.
- **Fixture preview**: To evaluate the UI with isolated RFC-0001 fixtures inside Docker, run `HSC_ENABLE_FIXTURES=true docker compose up -d`. This does not provide persisted knowledge.
- **Healthcheck**: Built-in `GET /healthz` endpoint monitored by Docker `HEALTHCHECK`.

This deployment is not yet a public product release. Authentication is not integrated into the console, and HSCI CRUD, per-user authorization, WebSocket synchronization, backups, and account recovery remain outstanding.

### Serving Static Assets Directly from `hsc` Binary or External Proxy
Alternatively, serve `console/dist/` directly from the `hsc` Go/Rust server binary or reverse proxy (`caddy` / `nginx`) with SPA fallback to `index.html`, forwarding `/api/v1/*` and WebSocket upgrades on `/api/v1/sync` to the HSC server daemon.
