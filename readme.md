# AGF HSC

HSC is a self-hosted knowledge system for people, developer tools, and AI agents. It organizes knowledge as Houses, versioned Stacks, and addressable Chips:

```text
/H{house}/S{stack}/C{chip}/I
```

## Current status

This repository contains a feature-rich React web console, isolated development fixtures, and the first persistent backend milestone. The backend currently supports user registration, email verification, login, and sessions backed by PostgreSQL. It does **not** yet implement HSCI knowledge storage or connect the console's views to authenticated accounts:

- Users and sessions are persisted; Houses, Stacks, Chips, revisions, and sync are not.
- The console now has sign-in and self-registration screens; HSCI data API calls are still unsupported.
- The fixture adapter is for local evaluation only and must not be used as production data.
- The RFC is a draft; unresolved design choices are tracked in [plan1.md](./plan1.md).

The backend's implemented scope and deployment limitations are described in [server/README.md](./server/README.md). See [docs/web-console.md](./docs/web-console.md) for the UI architecture and remaining backend API contract.

## Start the current development deployment

Requires Docker Compose. Create a local environment file, generate a database password, and set the HTTPS origin that will serve the app:

```sh
cp .env.example .env
openssl rand -hex 32
# Put the generated value in HSC_DB_PASSWORD and set HSC_APP_ORIGIN in .env.
docker compose up --build -d
```

The stack starts PostgreSQL, the auth-only backend, and the static console. PostgreSQL and the backend are not published to the host; the console binds to `127.0.0.1:8480` by default for a local HTTPS reverse proxy. Configure SMTP in `.env` before setting `HSC_REGISTRATION_ENABLED=true`; set `HSC_TRUST_PROXY_HOPS` to the known proxy hop count when using a reverse proxy. The console's sign-in and registration forms use the account endpoints at `/api/v1/auth/*`.

This is **not ready for public production use**. Do not expose the port directly to the Internet. Open registration requires working SMTP; HSCI CRUD APIs, per-user authorization, backups, account recovery, and operational hardening are still missing.

For an isolated fixture preview, enable the explicit development fixture mode:

```sh
HSC_ENABLE_FIXTURES=true docker compose up --build -d
```

Fixtures are demo data only and must not be treated as persisted HSC knowledge.

## Frontend development

Requires Node.js 20+ and npm:

```sh
cd console
npm ci
npm run dev
npm run typecheck
npm test
npm run build
```

The console's production build disables fixtures by default. `npm run build` only builds static frontend assets; it does not build the backend or database.

## Product direction

The intended product is a self-hosted HSC service with user accounts, open self-registration, persistent knowledge, revision history, conflict-safe writes, and live synchronization. The account-auth foundation is the first backend step, not a production-ready release.

The architecture proposal is in [infos.md](./infos.md); the initial short project notes are in [plan1.md](./plan1.md). Both describe an evolving design, not completed backend functionality.
