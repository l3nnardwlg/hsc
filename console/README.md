# AGF HSC Web Console

Self-hosted administration and knowledge exploration console for **AGF HSC** (*Git for code. HSC for knowledge.*).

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
