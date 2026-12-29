package api

import "net/http"

const openAPISpecJSON = `{
  "openapi": "3.1.0",
  "info": {
    "title": "AGF HSC Core API",
    "version": "1.0.0-rc.1",
    "description": "Self-hosted HSCI Storage Architecture & Brain Sync Protocol REST + WebSocket API (RFC-0001)."
  },
  "paths": {
    "/healthz": { "get": { "summary": "Process liveness check" } },
    "/readyz": { "get": { "summary": "SQLite WAL readiness check" } },
    "/metrics": { "get": { "summary": "Prometheus metrics exposition" } },
    "/api/v1/instance/status": { "get": { "summary": "Instance connectivity, auth, and onboarding status" } },
    "/api/v1/onboarding/complete": { "post": { "summary": "Initialize primary owner administrator and first House" } },
    "/api/v1/auth/login": { "post": { "summary": "Authenticate user with handle/email and password" } },
    "/api/v1/auth/logout": { "post": { "summary": "Terminate active web session" } },
    "/api/v1/auth/me": { "get": { "summary": "Return currently authenticated principal metadata" } },
    "/api/v1/auth/password": { "post": { "summary": "Change current user password and revoke other sessions" } },
    "/api/v1/auth/device/start": { "post": { "summary": "Start OAuth-style device authorization flow for CLI pairing" } },
    "/api/v1/auth/device/token": { "post": { "summary": "Poll device code to exchange for client credentials" } },
    "/api/v1/auth/device/lookup": { "get": { "summary": "Look up pending device authorization request by user code" } },
    "/api/v1/auth/device/decision": { "post": { "summary": "Approve or deny a pending device authorization request" } },
    "/api/v1/search": { "get": { "summary": "ACL-filtered full-text search across Houses, Stacks, Chips, Clients, and Agents" } },
    "/api/v1/houses": {
      "get": { "summary": "List accessible Houses" },
      "post": { "summary": "Create a new House and initial Stack" }
    },
    "/api/v1/houses/{house}": {
      "get": { "summary": "Get single House metadata and counts" },
      "patch": { "summary": "Update House description" },
      "delete": { "summary": "Delete House and cascade stacks/chips (admin only)" }
    },
    "/api/v1/houses/{house}/export": { "get": { "summary": "Export House, Stacks, and Chips as portable JSON" } },
    "/api/v1/houses/{house}/import": { "post": { "summary": "Import portable House JSON snapshot idempotently" } },
    "/api/v1/houses/{house}/stacks": {
      "get": { "summary": "List Stacks in House" },
      "post": { "summary": "Create or branch a Stack with optional parent inheritance" }
    },
    "/api/v1/houses/{house}/stacks/{stack}": {
      "patch": { "summary": "Update Stack description" },
      "delete": { "summary": "Delete non-default Stack (admin only)" }
    },
    "/api/v1/houses/{house}/stacks/{stack}/chips": {
      "get": { "summary": "List effective Chips in Stack including inherited parent Chips" },
      "post": { "summary": "Create a Chip and initial immutable Index (/I) revision" }
    },
    "/api/v1/houses/{house}/stacks/{stack}/chips/{chip}": {
      "get": { "summary": "Get Chip Index, metadata, permissions, and open conflict variants" },
      "delete": { "summary": "Soft-delete a Chip and broadcast a Brain Sync deletion delta" }
    },
    "/api/v1/houses/{house}/stacks/{stack}/chips/{chip}/undelete": {
      "post": { "summary": "Restore a previously soft-deleted Chip" }
    },
    "/api/v1/houses/{house}/stacks/{stack}/chips/{chip}/index": {
      "put": { "summary": "Commit new Chip Index revision with If-Match OCC or preserve {ClientHash} conflict variant" }
    },
    "/api/v1/houses/{house}/stacks/{stack}/chips/{chip}/conflicts/resolve": {
      "post": { "summary": "Resolve open {ClientHash} conflict variants into a canonical merge revision" }
    },
    "/api/v1/houses/{house}/stacks/{stack}/chips/{chip}/restore": {
      "post": { "summary": "Restore historical revision by committing a new head revision" }
    },
    "/api/v1/houses/{house}/stacks/{stack}/revisions": {
      "get": { "summary": "List immutable revisions and conflict variant entries" }
    },
    "/api/v1/conflicts": { "get": { "summary": "List all Chips with unresolved conflict variants" } },
    "/api/v1/revisions/diff": { "get": { "summary": "Compute LCS line diff between two revisions" } },
    "/api/v1/clients/register": { "post": { "summary": "Pair HSC client via registration key or user auth" } },
    "/api/v1/clients": { "get": { "summary": "List registered HSC clients" } },
    "/api/v1/clients/{id}": {
      "patch": { "summary": "Rename registered client" },
      "delete": { "summary": "Revoke client credentials and close sessions" }
    },
    "/api/v1/agents/sessions": {
      "get": { "summary": "List concurrent AI agent sessions" },
      "post": { "summary": "Register or update an agent session" }
    },
    "/api/v1/activity": { "get": { "summary": "Cursor-paginated chronological activity ledger" } },
    "/api/v1/sync": { "get": { "summary": "Persistent Brain Sync WebSocket endpoint (hsci-brainsync/0.2)" } },
    "/api/v1/access": { "get": { "summary": "List identities, keys, tokens, ACLs, audit log, and capabilities" } },
    "/api/v1/access/users": { "post": { "summary": "Create local user account" } },
    "/api/v1/access/users/{id}": { "patch": { "summary": "Update user role or active/suspended status (admin only)" } },
    "/api/v1/access/users/{id}/reset-password": { "post": { "summary": "Reset user password and revoke sessions (admin only)" } },
    "/api/v1/access/registration-keys": { "post": { "summary": "Generate pre-authorized client registration key" } },
    "/api/v1/access/registration-keys/{id}": { "delete": { "summary": "Revoke registration key" } },
    "/api/v1/access/tokens": { "post": { "summary": "Create scoped API token" } },
    "/api/v1/access/tokens/{id}": { "delete": { "summary": "Revoke API token" } },
    "/api/v1/access/permissions": { "post": { "summary": "Create House or Stack ACL rule" } },
    "/api/v1/access/permissions/{id}": { "delete": { "summary": "Delete ACL rule" } },
    "/api/v1/settings": { "get": { "summary": "Get server settings and runtime diagnostics" } },
    "/api/v1/settings/general": { "patch": { "summary": "Update instance general settings" } },
    "/api/v1/diagnostics": { "get": { "summary": "Get live database integrity, memory, backup, and sync diagnostics (admin only)" } },
    "/api/v1/backups": { "get": { "summary": "List available SQLite backup snapshots (admin only)" } },
    "/api/v1/backups/create": { "post": { "summary": "Trigger online atomic SQLite VACUUM INTO snapshot" } }
  }
}`

func serveOpenAPI(w http.ResponseWriter, _ *http.Request) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	_, _ = w.Write([]byte(openAPISpecJSON))
}
