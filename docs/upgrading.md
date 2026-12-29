# Upgrading, Backup & Restore Runbook

## Creating an Online Backup

While `hsc-server` is running (zero downtime):

- **Web Console:** `Settings -> Backups -> Create Backup Now`
- **API:** `POST /api/v1/backups/create` (admin session)
- **Automated:** set `HSC_BACKUP_INTERVAL_HOURS=6` and `HSC_BACKUP_RETENTION_COUNT=14` in `.env`

Snapshots are created with atomic SQLite `VACUUM INTO` and verified with `PRAGMA integrity_check`.

## Verifying a Snapshot

```bash
hsc-server --verify-db /data/backups/hsc-backup-20261229T120000Z.db
```

## Restoring from a Snapshot

1. Stop `hsc-server`:
   ```bash
   docker compose stop hsc-server
   ```
2. Run atomic verified restore:
   ```bash
   hsc-server --restore-from /data/backups/<snapshot>.db
   ```
3. Start `hsc-server` and confirm `/readyz` and `/api/v1/diagnostics` report `dbIntegrityOk: true`:
   ```bash
   docker compose up -d hsc-server
   ```

## Upgrading HSC

1. Create a fresh backup snapshot before upgrading.
2. Pull the new images or binaries:
   ```bash
   docker compose pull
   docker compose up -d
   ```
3. Embedded SQL schema migrations run automatically and idempotently on startup.
4. Verify health via `GET /healthz`, `GET /readyz`, and `hsc doctor`.
