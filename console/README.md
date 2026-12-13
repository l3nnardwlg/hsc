# AGF HSC Web Console

Self-hosted administration and knowledge exploration console for **AGF HSC** (*Git for code. HSC for knowledge.*).

## One-Command Docker Deployment

From the repository root (`hsc/`):

```bash
docker compose up -d
```

The console is served at `http://localhost:8480` inside a lightweight `nginx:1.27-alpine` static container (no Node.js runtime in production).

### Runtime Environment Variables

| Variable | Default | Description |
|---|---|---|
| `HSC_CONSOLE_PORT` | `8480` | Host port mapped to the console container |
| `HSC_BACKEND_URL` | *(empty)* | Upstream HSC server URL for `/api/v1/*` and WebSocket `/api/v1/sync` (e.g. `http://hsc-server:8480`) |
| `HSC_API_BASE_URL` | `/api/v1` | Browser REST base path injected into `/runtime-config.js` |
| `HSC_WS_URL` | *(auto)* | Optional explicit Brain Sync WebSocket URL |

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
