# Security & Hardening Guide

## Authentication & Password Hygiene

- Passwords are stored using **Argon2id** with unique per-user salts.
- Users can rotate their own password in **Settings -> Security** or via `POST /api/v1/auth/password`; changing a password automatically revokes all other web sessions.
- Administrators can suspend accounts or reset passwords via `PATCH /api/v1/access/users/{id}` and `POST /api/v1/access/users/{id}/reset-password`.

## Roles & ACL Model

| Role | Capabilities |
| --- | --- |
| `owner` / `admin` | Full instance administration, user/key/ACL management, backups, diagnostics |
| `member` | Governed by House/Stack ACL rules and token scope ceilings |
| `auditor` | **Strictly read-only** across all houses/stacks; cannot be escalated by wildcard write rules |

## Production Hardening Checklist

1. **Always terminate TLS** in front of HSC (Caddy, Nginx, or Tailscale) and set `HSC_COOKIE_SECURE=true`.
2. **Bind to loopback** (`HSC_BIND_ADDR=127.0.0.1`) when running a reverse proxy on the same host.
3. **Use scoped API tokens** for CI/CD (`HSC_TOKEN`) rather than owner session credentials.
4. **Enable scheduled backups** (`HSC_BACKUP_INTERVAL_HOURS=6`, `HSC_BACKUP_RETENTION_COUNT=28`) and copy snapshots off-host.
5. **Review audit logs** regularly in the Web Console under **Access -> Audit Log**.
6. **Keep CORS strict**: leave `HSC_CORS_ORIGINS` empty when using the bundled Nginx proxy.
