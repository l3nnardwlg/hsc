# Changelog

All notable changes to **HSC** are documented in this file.
The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added
- Governance and community files (`LICENSE`, `SECURITY.md`, `CONTRIBUTING.md`, `CODE_OF_CONDUCT.md`, issue/PR templates, Dependabot).
- Cross-platform release automation (GoReleaser, GitHub Actions Release & CodeQL workflows, `install.sh` / `install.ps1`).
- Production deployment templates for Caddy, Nginx, and systemd.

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
