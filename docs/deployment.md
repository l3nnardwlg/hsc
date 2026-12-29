# Deployment Guide

## Option 1: Docker Compose (Recommended)

```bash
cp .env.example .env
# Edit .env: set HSC_PUBLIC_URL, HSC_INSTANCE_NAME, and HSC_BIND_ADDR=127.0.0.1 behind a reverse proxy
docker compose up -d --build
```

- `hsc-server` runs internally on port `8480` with persistent volume `hsc-data:/data`.
- `hsc-console` (Nginx) serves the SPA and proxies `/api/v1` (REST + WebSocket) to `hsc-server`.

## Option 2: Production HTTPS Reverse Proxy

### Caddy (Automatic Let's Encrypt)
Use [deploy/caddy/Caddyfile](../deploy/caddy/Caddyfile). Set `HSC_BIND_ADDR=127.0.0.1` and `HSC_COOKIE_SECURE=true` in `.env`.

### Nginx
Use [deploy/nginx/hsc.conf](../deploy/nginx/hsc.conf), which forwards `Upgrade` and `Connection "upgrade"` headers on `/api/v1/sync` for Brain Sync WebSockets.

### Tailscale
Bind HSC to your Tailnet IP or localhost with `tailscale serve https / http://127.0.0.1:8480` — zero public ports exposed.

## Option 3: Bare-Metal Linux (systemd)

1. Download `hsc-server` from GitHub Releases to `/usr/local/bin/hsc-server`.
2. Create system user `hsc` and data directory `/var/lib/hsc`.
3. Install [deploy/systemd/hsc-server.service](../deploy/systemd/hsc-server.service) to `/etc/systemd/system/`.
4. Validate config before starting:
   ```bash
   hsc-server --check-config
   systemctl enable --now hsc-server
   ```

## Scheduled Backups

Enable automatic online SQLite backups with retention pruning via `.env`:

```bash
HSC_BACKUP_INTERVAL_HOURS=6
HSC_BACKUP_RETENTION_COUNT=28
```
