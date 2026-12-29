# Changelog

All notable changes to **HSC** are documented in this file.
The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.0.0-rc.1] - 2026-12-29

### Added
- **Governance & Release Engineering:** `LICENSE` (MIT), `SECURITY.md`, `CONTRIBUTING.md`, `CODE_OF_CONDUCT.md`, GitHub issue/PR templates, Dependabot, GoReleaser v2 (`.goreleaser.yaml`), GitHub Actions Release & CodeQL workflows, `scripts/install.sh` & `scripts/install.ps1`, OCI-labeled Dockerfiles, and Caddy/Nginx/systemd production deployment templates.
- **Security & Auth Hardening:** `HSC_COOKIE_SECURE` (`auto`/`true`/`false`), password validation and self-service `POST /api/v1/auth/password`, admin user role/status updates (`PATCH /api/v1/access/users/{id}`) & password resets (`POST /api/v1/access/users/{id}/reset-password`), expired session/device-code pruning, and scheduled SQLite online backups with retention pruning.
- **Storage & Portability:** `DELETE` house & non-default stack, `PATCH` stack description, chip `undelete`, portable House JSON `GET /export` & `POST /import`, `GET /api/v1/backups`, `GET /api/v1/diagnostics` with live SQLite `integrity_check`, and `hsc-server` ops flags (`--version`, `--check-config`, `--verify-db`, `--restore-from`).
- **Client, CLI & MCP Bridge:** Headless `HSC_SERVER`/`HSC_TOKEN` env auth, `hsc house`, `hsc stack`, `hsc diff`, `hsc restore`, `hsc undelete`, `hsc export`, `hsc import`, `hsc sync --all`, `hsc cache stats|clear`, `hsc whoami`, `hsc completion` (bash/zsh/fish/powershell), `--json` flags, `windsurf`/`codex` presets, and MCP tools `hsc_diff`, `hsc_delete`, `hsc_restore`, `hsc_create_stack`.
- **Web Console:** Keyboard chord navigation (`g o/h/c/a/s`), `ToastProvider`, `SettingsPasswordCard`, live backup snapshots list, DB integrity diagnostics badge, and expanded Vitest test suite.
- **Documentation:** Full public documentation suite in `docs/` (`architecture.md`, `deployment.md`, `cli-reference.md`, `mcp-integration.md`, `security.md`, `upgrading.md`) and updated `readme.md`.

## [0.2.0] - 2026-12-28

### Added
- Unified Go Core Server (`hsc-server`), Go Client Core (`client/`), CLI (`hsc`), MCP Bridge (`hsc mcp serve`), and redesigned Web Console on `main`.
- Device authorization flow (`hsc connect` + `/device` approval page).
- Soft-delete chips (`DELETE /api/v1/houses/{house}/stacks/{stack}/chips/{chip}`, `hsc rm`) and House description updates (`PATCH /api/v1/houses/{house}`).
- CLI commands `hsc history`, `hsc conflicts`, `--json` output flag, and `cursor` / `antigravity` agent presets.
- MCP tools `hsc_history` and `hsc_conflicts`.
- Keyboard shortcuts help modal (`?`) in Web Console.
- GitHub Actions CI workflow and `Makefile`.

### Fixed
- Enforced strict read-only ceiling for the `auditor` role in ACL evaluation.
- Added `X-Request-Id` propagation and `Permissions-Policy` response headers.

## [0.1.0] - 2026-12-13

### Added
- Initial self-hosted AGF HSC Web Console and Docker Compose stack.
- Phase 2 Go backend: HSCI parser/validator, SQLite WAL storage, immutable revision ledger, conflict variant preservation, Brain Sync WebSocket hub, Argon2id auth, ACLs, full-text search, and Prometheus metrics.
