# HSC server foundation

This is the first persistent backend milestone, implemented with TypeScript, Fastify, PostgreSQL, Argon2id, and SMTP verification email. It currently provides:

- PostgreSQL migrations for users, single-use email-verification tokens, and opaque sessions.
- Opt-in open registration (`REGISTRATION_ENABLED=true`), with startup validation that SMTP settings are complete.
- Email verification before login, password login, current-session lookup, and logout.
- HttpOnly, SameSite=Lax cookies; production cookies use Secure and the `__Host-` prefix.
- Exact configured-origin checks on browser state-changing requests and per-process registration/login rate limits.
- Liveness (`/health`) and PostgreSQL readiness (`/ready`) endpoints.

The API is mounted at `/api/v1`; the auth routes are `/auth/register`, `/auth/verify` (GET presents a confirmation form; POST consumes the token), `/auth/login`, `/auth/logout`, and `/auth/session`.

## Run locally

Requires Node.js 20+ and PostgreSQL. Copy `.env.example` to `.env`, set a real database URL, then:

```sh
npm ci
npm test
npm run build
npm start
```

Registration is disabled unless explicitly enabled. To enable it, configure all of `SMTP_HOST`, `SMTP_USER`, `SMTP_PASS`, and `SMTP_FROM`. `APP_ORIGIN` must be the exact origin serving the browser console; production requires HTTPS. Configure the reverse proxy to use HTTPS and avoid recording query strings for `/api/v1/auth/verify`, since the single-use token is in the verification URL.

The server runs the numbered SQL migration at startup under a PostgreSQL advisory lock. The migration is safe to rerun. `DATABASE_SSL=true` enables certificate-verified TLS to PostgreSQL. `TRUST_PROXY_HOPS` defaults to `0`; set it only to the known proxy hop count when deployed behind a trusted reverse proxy, since client IPs are used for rate limits.

Build the standalone server image from this directory with `docker build -t hsc-server .`.

## Scope and limitations

This is **not a production-ready HSC service** and should not be exposed publicly yet. It does not implement Houses, Stacks, Chips, revision history, authorization/roles, HSCI CRUD, agent/client APIs, synchronization/WebSockets, backups, account recovery, verification resend UI, or operational metrics. The React console's broader API contract therefore remains unsupported.

Rate-limit counters are in memory per server process, not shared across replicas. The registration response does not confirm whether an address has an account, but SMTP is sent inline, so response timing can still vary. Delivery failures are recorded as sanitized server log events while the response remains generic; there is no durable outbox or retry worker yet, so operators must monitor those events and users can retry registration. Deployments still need a correctly configured HTTPS reverse proxy, restricted database access, backups, and monitoring. The production cookie is Secure, so production must use HTTPS.
