# Contributing to HSC

Thank you for your interest in contributing to **HSC (Hierarchical Storage & Context)**.

## Prerequisites

- **Go** 1.24+ (see `go.mod`)
- **Node.js** 20+ and **npm** (for `console/`)
- **Docker** & **Docker Compose** (optional, for full-stack testing)

## Local Development

```bash
# Run Go backend tests
go vet ./...
go test -race ./...

# Build all Go binaries (hsc-server, hsc, hsc-sim)
make build

# Run Web Console checks and dev server
cd console
npm ci
npm run typecheck
npm test
npm run dev
```

## Commit Conventions

We use [Conventional Commits](https://www.conventionalcommits.org/):

- `feat(scope): ...` — new feature
- `fix(scope): ...` — bug fix
- `test(scope): ...` — adding or improving tests
- `docs(scope): ...` — documentation updates
- `ci: ...` / `chore: ...` — tooling, CI, and maintenance

Common scopes: `server`, `api`, `storage`, `acl`, `auth`, `sync`, `client`, `cli`, `mcp`, `console`, `deploy`.

## Pull Request Checklist

1. Keep pull requests focused on a single feature or fix.
2. Add unit or integration tests for new behavior.
3. Ensure `go vet ./...`, `go test ./...`, `cd console && npm run typecheck && npm test && npm run build` all pass.
4. Update documentation (`readme.md`, `docs/`, or `openapi.go`) when adding user-facing commands or API endpoints.
