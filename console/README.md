# AGF HSC Web Console

Self-hosted administration and knowledge exploration console for **AGF HSC** (*Git for code. HSC for knowledge.*).

## One-Command Docker Deployment

From the repository root (`hsc/`):

```bash
cp .env.example .env   # optional, every value has a default
docker compose up -d --build
```

This starts the whole stack:

| Service | Image | Role |
|---|---|---|
| `hsc-server` | `Dockerfile.server` (Go, pure-Go SQLite, non-root) | API, Brain Sync WebSocket, SQLite in the `hsc-data` volume |
| `hsc-console` | `console/Dockerfile` (nginx) | Serves the UI and proxies `/api/v1` (REST + WebSocket) to `hsc-server` |

Open `http://<server-ip>:8480` and complete the first-run onboarding (instance name, administrator with password, first House). Only the console port is published; `hsc-server` is reachable inside the compose network only.

### Reverse proxy / TLS

Point your reverse proxy at the console port and forward `X-Forwarded-Proto`. The console keeps that header, so the server marks the session cookie `Secure` behind HTTPS. WebSocket upgrades on `/api/v1/sync` are handled by the console. If the proxy runs on the same host, set `HSC_BIND_ADDR=127.0.0.1` and set `HSC_PUBLIC_URL` to the public https URL.

Caddy example:

```
hsc.example.com {
  reverse_proxy 127.0.0.1:8480
}
```

### Environment variables (`.env`)

| Variable | Default | Description |
|---|---|---|
| `HSC_CONSOLE_PORT` | `8480` | Host port the console is published on |
| `HSC_BIND_ADDR` | `0.0.0.0` | Host interface for the published port (`127.0.0.1` behind a local reverse proxy) |
| `HSC_INSTANCE_NAME` | `hsc.local` | Instance name shown in the UI |
| `HSC_PUBLIC_URL` | `http://localhost:8480` | Public URL used for pairing commands |
| `HSC_LOG_LEVEL` | `info` | `debug`, `info`, `warn`, `error` |
| `HSC_BOOTSTRAP_ADMIN_*`, `HSC_BOOTSTRAP_HOUSE` | *(empty)* | Optional headless first-run setup instead of the onboarding wizard |

Console container only (`console/Dockerfile` defaults, set automatically by compose): `HSC_BACKEND_URL` (upstream for `/api/v1`), `HSC_API_BASE_URL`, `HSC_WS_URL`.

### Data and backups

All state lives in the `hsc-data` Docker volume (`/data/hsc.db` and `/data/backups`). Back it up with `docker run --rm -v hsc_hsc-data:/data -v "$PWD":/out alpine tar czf /out/hsc-data.tgz -C /data .`.

## Local Development

```bash
cd console
npm install
npm run dev
```

In development (`npm run dev`) the console talks to a real HSC server. Vite proxies nothing by default: set `VITE_HSC_API_BASE_URL` (and optionally `VITE_HSC_WS_URL`) to point at a running backend, or run the console behind the same origin as the server. The console contains no mock or fixture data.

## Verification & Production Build

```bash
cd console
npm run typecheck
npm test
npm run build
```

`npm run build` outputs pure static assets into `console/dist/` with locally bundled IBM Plex Sans and IBM Plex Mono WOFF2 fonts, zero external CDN dependencies, and zero Node.js runtime requirements in production.

The console connects strictly to the same-origin self-hosted HSC server (`/api/v1` and `ws(s)://<host>/api/v1/sync`).

See [`../docs/web-console.md`](../docs/web-console.md) for the complete architecture guide, RFC-0001 alignment notes, design system reference, and missing backend endpoint inventory.
