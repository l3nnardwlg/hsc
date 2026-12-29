# Security Policy

## Supported Versions

| Version | Supported |
| --- | --- |
| `1.x` (`main`) | Yes |
| `< 1.0` | No — please upgrade to `1.0` |

## Reporting a Vulnerability

Please **do not** open public GitHub issues for security vulnerabilities.

Instead, report security issues privately using GitHub Security Advisories on this repository (`Security` -> `Advisories` -> `Report a vulnerability`), or contact the maintainers directly.

Please include:
- A clear description of the vulnerability and its potential impact
- Steps to reproduce or a minimal proof of concept
- Affected components (`hsc-server`, `hsc` CLI, MCP bridge, or Web Console)
- Any suggested mitigations if known

We aim to acknowledge reports within **48 hours** and provide a remediation plan or patch within **7 days** for critical issues.

## Security Architecture Highlights

- **Password Storage:** Argon2id with per-user random salt.
- **Transport:** Deploy behind a TLS-terminating reverse proxy (Caddy, Nginx, or Tailscale) in production; set `HSC_COOKIE_SECURE=true` (or `auto` with `X-Forwarded-Proto: https`).
- **Access Control:** House- and Stack-scoped ACLs with explicit token scope ceilings and a strictly read-only `auditor` role.
- **Data Safety:** Optimistic concurrency control with `{ClientHash}` conflict variants ensures concurrent agent writes never silently overwrite canonical knowledge.
- **Auditability:** Security-relevant actions (logins, denied ACL checks, device approvals, revocations, deletions) are recorded in the immutable audit log.
