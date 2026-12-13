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
| `HSC_ENABLE_FIXTURES` | `false` | Set to `true` for standalone preview/evaluation of isolated RFC-0001 development fixtures |
| `HSC_API_BASE_URL` | `/api/v1` | Browser REST base path injected into `/runtime-config.js` |
| `HSC_WS_URL` | *(auto)* | Optional explicit Brain Sync WebSocket URL |

Example standalone preview with isolated RFC-0001 fixtures enabled:

```bash
HSC_ENABLE_FIXTURES=true docker compose up -d
```

## Local Development

```bash
cd console
npm install
npm run dev
```

In development (`npm run dev`), the console enables the isolated **Development Fixture Adapter** (`DEV FIXTURES` banner at top) populated with RFC-0001 sample data (`zeitgeist`, `guckloch`, `music-hall`, `ackerschnacker`, `infrastructure`, 10 registered clients, and 34 concurrent agent sessions). You can toggle between `dev-fixtures` and `live` (`/api/v1`) at any time from the top banner, account menu, or **Settings → Diagnostics**.

## Verification & Production Build

```bash
cd console
npm run typecheck
npm test
npm run build
```

`npm run build` outputs pure static assets into `console/dist/` with locally bundled Inter and JetBrains Mono WOFF2 fonts, zero external CDN dependencies, and zero Node.js runtime requirements in production.

In production builds (`vite build`), the development fixture adapter is disabled by default and the console connects strictly to the same-origin self-hosted HSC server (`/api/v1` and `ws(s)://<host>/api/v1/sync`). To build a standalone preview bundle with development fixtures enabled for UI review, set `VITE_HSC_ENABLE_FIXTURES=true`.

See [`../docs/web-console.md`](../docs/web-console.md) for the complete architecture guide, RFC-0001 alignment notes, design system reference, and missing backend endpoint inventory.
