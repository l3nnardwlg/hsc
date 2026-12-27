# AGF HSC Web Console

Self-hosted administration and knowledge exploration console for **AGF HSC** (*Git for code. HSC for knowledge.*).

## Docker Deployment

See the repository [deployment setup](../readme.md#start-the-current-development-deployment). The root Compose file now starts PostgreSQL, the auth-only backend, and the static console. Configure `.env` first; the console binds to loopback by default. The console's sign-in and registration screens are connected, but HSCI data APIs are still outstanding.

### Console Runtime Variables

| Variable | Default | Description |
|---|---|---|
| `HSC_CONSOLE_PORT` | `8480` | Host port mapped to the console container |
| `HSC_BIND_ADDRESS` | `127.0.0.1` | Host interface to bind; use a TLS reverse proxy for public access |
| `HSC_BACKEND_URL` | Compose internal service | Upstream HSC server URL for `/api/v1/*` and WebSocket `/api/v1/sync` |
| `HSC_ENABLE_FIXTURES` | `false` | Set to `true` for standalone preview/evaluation of isolated RFC-0001 development fixtures |

After configuring `.env` as described in the root deployment guide, enable isolated RFC-0001 fixtures:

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

See [`../docs/web-console.md`](../docs/web-console.md) for the architecture guide, RFC-0001 alignment notes, and remaining backend endpoint inventory. See [`../server/README.md`](../server/README.md) for the auth service scope and limitations.
