# HSC Architecture (RFC-0001)

HSC (**Hierarchical Storage & Context**) provides versioned, conflict-safe knowledge storage and real-time synchronization for humans and AI coding agents.

## 1. HSCI Addressing

Every knowledge unit has a canonical HSCI address:

```
/H{house}/S{stack}/C{"Chip Name"}/I
```

- **House (`/H{alias}`)**: Lowercase alphanumeric project namespace (e.g., `zeitgeist`).
- **Stack (`/S{alias}`)**: Versioned branch inside a House (e.g., `Auth.v1`). Stacks may declare a `parentStackAlias` to inherit Chips cleanly without duplicating content.
- **Chip (`/C{"alias"}`)**: Named knowledge unit with tags, cross-references, approval state, and permissions.
- **Index (`/I`)**: Immutable revision-controlled content payload (Markdown or structured text).

## 2. Optimistic Concurrency & Conflict Variants

HSC **never** performs silent Last-Write-Wins:

1. Every write carries `expectedRevisionId` (or `If-Match` HTTP header).
2. If another human or agent committed a newer revision first, the server preserves the concurrent payload as a sibling conflict variant:
   ```
   /H{zeitgeist}/S{Auth.v1}/C{"Coreauth System"}{ClientHash}/I
   ```
3. The server returns HTTP `409 CONFLICT_VARIANT_PRESERVED` with both the canonical Chip and the saved variant, and broadcasts a `conflict.detected` Brain Sync frame.
4. Authorized users or agents resolve variants into a single canonical merge revision via `/conflicts/resolve`.

## 3. Brain Sync Protocol (`hsci-brainsync/0.2`)

Clients connect to `GET /api/v1/sync` over WebSocket (authenticated via session cookie or Bearer token):

- **Handshake:** `handshake` -> `handshake.ack` with current monotonic sequence number.
- **Subscriptions:** `subscribe` with `houseAlias`, `stackAlias`, and optional `sinceSeq`.
- **Catch-up:** Missed deltas are replayed in order from `sync_journal` on reconnect.
- **Live Push & Heartbeat:** Writes publish `sync.delta` / `conflict.detected` immediately; periodic `sync.tick` frames detect stale connections.

## 4. Storage Engine

HSC Core runs on embedded pure-Go SQLite (`modernc.org/sqlite`) in WAL mode with serialized write locking, zero external DB dependencies, online atomic backups (`VACUUM INTO`), and portable House JSON export/import.
