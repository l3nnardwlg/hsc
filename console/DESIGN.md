# AGF HSC Console — Design System & UX Architecture (`DESIGN.md`)

**Status:** Authoritative Design Source of Truth  
**Scope:** `console/` (Self-Hosted Browser Management Console)  
**Product Identity:** *Git for code. HSC for knowledge.*

---

## 1. Design Philosophy

AGF HSC (Hierarchical Storage & Context) is self-hosted developer infrastructure for versioned, multi-agent knowledge synchronization (**HSCI Storage Architecture** + **Brain Sync Protocol**, RFC-0001).

The browser console is an operational control plane—comparable to **Linear**, **GitHub**, **Cloudflare**, and **Fly.io**—not a marketing dashboard or consumer SaaS app. Every screen must feel:

- **Precise:** Exact revision IDs, canonical `/H{...}/S{...}/C{...}/I` addresses, 6-hex `#ClientHash` identifiers, and truthful transport states.
- **Calm:** Restrained monochrome surfaces, subtle `1px` structural borders, and semantic color reserved strictly for state, hierarchy, or primary action.
- **Fast:** Sub-400ms interaction feedback (Doherty Threshold), instant keyboard command palette (`Ctrl/Cmd + K`), and live 3-second Brain Sync cache invalidation without full-page reloads.
- **Technical & Understandable:** A developer who has never encountered HSC before must understand how **Houses → Stacks → Chips → Index (`/I`)**, **Clients**, and **Agents** fit together simply by reading the hierarchy and interacting with empty states, breadcrumbs, and contextual actions.
- **Trustworthy:** Zero fabricated metrics, zero simulated RBAC controls, zero silent conflict overwrites, and zero external CDN or telemetry requests.

### Explicit Anti-Patterns (Never Build These)
- Decorative gradients, glowing orbs, glassmorphic cards, or generic AI-generated purple/indigo SaaS palettes.
- Oversized hero headings (`text-3xl`+) inside operational views.
- Competing primary buttons in the same view region.
- Fabricated sparklines, fake percentage deltas, placeholder telemetry, or disabled controls pretending a feature exists without explaining why it is locked.
- Forced multi-step product tour popups over an already initialized console.

---

## 2. Mandatory UX Reference Material & Evaluation

All interface decisions in `console/` synthesize two mandatory UX psychology references, applied contextually rather than mechanically:

1. **20 Design Laws Reference (Charles Liu / Digital Zoom Studio analysis)**  
   <https://digitalzoomstudio.net/2026/12/20-design-laws-for-claude-each-with-a-before-and-after-you-can-copy/>
2. **Laws of UX (Jon Yablonski)**  
   <https://lawsofux.com/>

### Contextual Application & Critical Evaluation for HSC

Not all twenty items carry identical empirical weight—some are robust perceptual/psychomotor findings (Fitts's Law, Hick's Law, Gestalt grouping, Von Restorff), while others are engineering heuristics (Occam's Razor, Pareto Principle, Parkinson's Law). In particular, per the 2025 Zeigarnik meta-analysis noted in Reference 1, unfinished checklists do not reliably create a raw memory advantage, **but they do increase task resumption**. We therefore use setup checklists strictly to surface *truthful remaining instance setup steps*—never artificial progress bars.

| Principle | Source(s) | How It Governs the HSC Console |
|---|---|---|
| **Jakob's Law** | Laws of UX | Developers live in GitHub, Linear, and cloud consoles. Use familiar left-rail navigation, `Ctrl/Cmd+K` search/jump, breadcrumb context switchers, unified/split line diffs, and slide-over detail drawers. |
| **Von Restorff Effect** | Both | Establish **one clearly identifiable primary action per view** (`Button variant="primary"`). Secondary actions use neutral bordered surfaces; inline row utilities remain ghost controls until hovered/focused. |
| **Law of Proximity & Common Region** | Both | Group related controls inside a shared `Toolbar`, `Segmented` control, or `Card` boundary; separate distinct conceptual blocks (e.g., Client Transport State vs. Attached Agent Sessions) with clear spacing (`space-y-5` / `1px` dividers). |
| **Law of Similarity** | Both | Every filter bar, sortable table (`.hsc-table`), status indicator (`StatusDot` + `Badge`), modal, and drawer uses the exact same component primitives and visual grammar. |
| **Law of Uniform Connectedness** | Both | Connect HSCI lineage visually: breadcrumb chains (`Houses / H{...} / S{...} / C{...} / I`), Stack parent branch badges (`branched from Core.v1`), onboarding step connectors, and explicit Client ↔ Agent cross-links. |
| **Progressive Disclosure** | Both | Surface essential identity, health, and summary first; disclose raw `/I` payloads, revision diffs, client endpoint metadata, and scope matrices via tabs or slide-over inspection drawers. |
| **Tesler's Law & Postel's Law** | Both | Absorb protocol complexity in the UI: auto-normalize House aliases to lowercase (`RFC-0001 §2`), auto-quote Chip aliases containing spaces (`C{"Coreauth System"}`), pre-fill `hsc connect --server <origin>`, and accept full HSCI addresses or plain keywords in search. |
| **Paradox of the Active User** | Both | Developers do not read manuals first. Teach HSC architecture **in context** via inline HSCI address previews, educational empty states, and a truthful Overview readiness checklist—never mandatory tour popups. |
| **Recognition over Recall** | 20 Design Laws | Global Search (`Ctrl/Cmd+K`) immediately offers quick-jump destinations and recent/direct HSCI address resolution; Stack creation offers existing Stacks as branch parents; related Chip fields offer existing Chips. |
| **Cognitive Load, Miller's Law & Chunking** | Both | Keep navigation grouped into 4 scannable sections (*Overview*, *Knowledge*, *Fleet*, *Monitor & Admin*). Cap summary KPI strips at 4–5 high-signal metrics. Label statuses directly where they appear. |
| **Fitts's Law & Doherty Threshold (<400ms)** | Laws of UX | Interactive controls maintain comfortable hit targets (`36px` desktop, `44px` touch/mobile). Every copy, filter, tab switch, or mutation gives immediate visual feedback (`Copied`, optimistic/pending label, skeleton state). |
| **Zeigarnik & Goal-Gradient Effects** | Both | On new or partially configured instances, Overview displays a truthful readiness checklist (*Instance initialized → House created → First Chip committed → Client paired → Agent active*) showing exact completion (`3 of 5`) with direct action buttons, collapsible once complete. |
| **Default Effect (Ethical Guardrail)** | 20 Design Laws | Preselect safe, honest defaults (`Core.v1` initial Stack, non-destructive conflict variant preservation, `Unified` diff view, dark technical theme when unset). Never preselect destructive options or fabricate completion. |
| **Peak-End Rule** | Both | Make key workflow completions unmistakable and satisfying: conflict resolution summary, one-time token/key reveal with one-click copy, and device pairing approval (`/device`). |
| **Occam's Razor & Law of Prägnanz** | Both | Prefer flat, high-contrast status dots, tabular counters, and clean 1px-bordered surfaces over decorative charts or redundant wrapper cards. |

---

## 3. Design Tokens

Tokens live as CSS custom properties in [`src/styles/globals.css`](./src/styles/globals.css) and map to Tailwind semantic utilities in [`tailwind.config.ts`](./tailwind.config.ts). Never hardcode raw hex values (`#18181b`, `bg-zinc-900`, `text-blue-500`) inside view or component files.

### Color Architecture (WCAG AA ≥ 4.5:1 Verified)

| Semantic Token | CSS Variable | Dark Theme (`.dark` — Default Identity) | Light Theme (`:root`) | Usage |
|---|---|---|---|---|
| `bg` | `--hsc-bg` | `#0c0c0e` | `#ffffff` | App canvas background |
| `bg-subtle` | `--hsc-surface-subtle` | `#101013` | `#fafafa` | Sidebar rail, subtle footer strips |
| `bg-surface` | `--hsc-surface` | `#151518` | `#f4f4f5` | Table headers, code blocks, segmented tracks |
| `bg-elevated` | `--hsc-surface-elevated` | `#18181c` | `#ffffff` | Cards, tables, inputs, modals, drawers |
| `bg-hover` | `--hsc-surface-hover` | `#202026` | `#efefef` | Row/item hover surface |
| `bg-active` | `--hsc-surface-active` | `#282830` | `#e5e5e8` | Active pressed surface |
| `fg` | `--hsc-fg` | `#f4f4f5` | `#171717` | Primary text & headings |
| `fg-secondary` | `--hsc-fg-secondary` | `#a1a1aa` | `#525252` | Descriptions, labels, secondary metadata |
| `fg-muted` | `--hsc-fg-muted` | `#8e8e98` | `#5f6672` | Hints, placeholders, disabled chrome (AA-safe) |
| `border` | `--hsc-border` | `#26262c` | `#e5e5e5` | Standard `1px` structural hairline |
| `border-strong` | `--hsc-border-strong` | `#3a3a42` | `#d4d4d4` | Interactive control borders (inputs, buttons) |
| `border-subtle` | `--hsc-border-subtle` | `#1d1d22` | `#efefef` | Dense internal list dividers |
| `accent` | `--hsc-accent` | `#60a5fa` | `#2563eb` | Links, active nav text, focus rings |
| `accent-solid` | `--hsc-accent-solid` | `#2563eb` | `#2563eb` | Primary CTA button fill & brand emblem |
| `accent-solid-hover` | `--hsc-accent-solid-hover` | `#3b82f6` | `#1d4ed8` | Primary CTA hover fill |
| `accent-subtle` | `--hsc-accent-subtle` | `rgba(59, 130, 246, 0.14)` | `rgba(37, 99, 235, 0.08)` | Active nav pill & selected tree item |
| `accent-fg` | `--hsc-accent-fg` | `#ffffff` | `#ffffff` | Text/icons placed on `accent-solid` |
| `status-success` | `--hsc-success` | `#22c55e` | `#15803d` | Connected, synced, human-approved |
| `status-warning` | `--hsc-warning` | `#f59e0b` | `#b45309` | Reconnecting, conflict variant, lag |
| `status-error` | `--hsc-error` | `#f87171` | `#dc2626` | Offline, error banner, destructive revoke |

### Theme Persistence
- `ThemeContext` supports `'dark'`, `'light'`, and `'system'`, persisted under `localStorage['hsc.console.theme']`.
- Fresh sessions default to `'dark'` to preserve HSC's dark technical identity while honoring one-click switching to `'light'` or `'system'` in the sidebar footer.

---

## 4. Typography System

Fonts are bundled locally (`@fontsource/ibm-plex-sans` and `@fontsource/ibm-plex-mono`) so air-gapped self-hosted deployments make zero external font requests.

### Font Roles
- **UI Sans (`IBM Plex Sans`):** Navigation, page titles, section headers, prose descriptions, button labels, status badges, and Markdown body text.
- **Technical Mono (`IBM Plex Mono`, ligatures disabled):** Strictly reserved for technical identifiers and payloads:
  - Canonical HSCI addresses (`/H{zeitgeist}/S{Auth.v1}/C{"Coreauth System"}/I`)
  - Conflict variant addresses (`...{a1b2c3}/I`) and `#ClientHash` tags
  - Revision IDs, API token prefixes, device user codes (`BCDF-GHJK`), CLI commands (`hsc watch ...`)
  - IP addresses, hostnames, byte sizes, latency, and `tabular-nums` counters.

### Type Scale (Strict 12px Floor)
| Tailwind Class | Size / Line-Height | Weight | Usage |
|---|---|---|---|
| `text-xl` | `20px / 28px` | `600` (`font-semibold`) | `PageHeader` title (`h1`) and primary KPI numbers (`tabular-nums`) |
| `text-base` | `16px / 24px` | `600` (`font-semibold`) | Selected Chip title, onboarding step title |
| `text-sm` | `14px / 20px` | `500–600` | Card/Modal/Drawer titles (`h2`), Markdown prose |
| `text-xs` | `13px / 20px` | `400–500` | **Default console UI density:** tables, inputs, buttons, tree items |
| `text-2xs` | `12px / 16px` | `400–500` | Table headers (`uppercase tracking-wider`), badges, timestamps, field hints |

*Rule:* Never use `text-[10px]` or `text-[11px]`. Nothing renders smaller than `12px` (`text-2xs`).

---

## 5. Spacing & Layout System

- **Shell Geometry:** Fixed desktop sidebar (`--hsc-sidebar-width: 15rem` / `240px`), sticky topbar (`--hsc-topbar-height: 3rem` / `48px`), responsive mobile drawer below `lg` (`1024px`).
- **Page Container:** Centered `max-w-page` (`1280px`) with `px-4 py-6 lg:px-8 lg:py-7`.
- **Vertical Rhythm:** Top-level views stack sections with `space-y-5` (`20px`). Form fields stack with `space-y-4` (`16px`), and internal field label-to-input gaps use `space-y-1.5` (`6px`).
- **Border Radius:** Restrained technical radii—`rounded` (`6px`) for buttons, inputs, badges, and inline code; `rounded-md` (`8px`) for cards, tables, modals, and panels. Never use oversized `rounded-2xl` / `rounded-3xl` cards.

---

## 6. Component Conventions

### Buttons (`src/components/ui/Button.tsx`)
- **`primary`:** High-contrast `bg-accent-solid text-accent-fg`. **At most one primary button per view** (e.g., *New House* on Houses, *Connect client* on Clients, *Commit Revision* in Editor).Note: Topbar global *Connect client* uses `secondary` so it never competes with the active view's primary CTA.
- **`secondary`:** `bg-bg-elevated border-border-strong text-fg`. Default for toolbar actions, cancel buttons, and secondary workflows.
- **`ghost`:** Borderless utility actions inside table rows, tree headers, and drawers.
- **`danger`:** Reserved exclusively for explicit destructive confirmation actions (*Revoke Client Access*, *Delete Rule*).

### Inputs & Fields (`src/components/ui/Field.tsx`)
- Always wrap form controls in `<Field label="..." htmlFor="..." hint="..." error="...">` using `<Input>`, `<Select>`, or `<Textarea>`.
- Use `<SearchInput>` for list filtering—never place an absolute `<Search>` icon over a raw `<input>` without `pl-9`.
- Set `mono` on `<Input>` / `<Textarea>` whenever the user enters an HSCI alias, address, scope pattern, hostname, or code.

### Tables & Cards (`src/components/ui/Layout.tsx` & `.hsc-table`)
- Lists of 4+ structured entities default to `.hsc-table` inside `<Card>` (`overflow-x-auto` for narrow viewports).
- Where spatial overview helps exploration (such as **Houses**), provide a `<Segmented>` view switcher between **Table** and **Cards**, persisting the user's preference in `localStorage`.
- Interactive rows must support both pointer click and keyboard activation (`tabIndex={0}`, `Enter` / `Space`, visible focus outline).

### Status Indicators (`src/components/ui/Badge.tsx`)
- Pair color with explicit text labels (never rely on color alone):
  - **`StatusDot`:** Live connection/session state (`Connected` = pulsing green, `Reconnecting` / `Idle` = amber, `Offline` / `Error` = red, `Disconnected` = neutral gray).
  - **`Badge`:** Semantic classification (`success`, `warning`, `error`, `accent`, `neutral`, `mono`).

### Modals vs. Drawers (`Modal.tsx` & `Drawer.tsx`)
- **`Modal`:** Short, focused creation or confirmation transactions (Create House, Create Stack, Create Chip, Connect Client, Revoke Confirmation).
- **`Drawer` (Right Slide-Over):** Contextual entity inspection where keeping the underlying table/list context matters (**Client Detail Drawer**, **Agent Session Detail Drawer**). Both lock background scroll, close on `Escape` or backdrop click, and trap/restore focus cleanly.

---

## 7. Interaction & Keyboard Patterns

HSC supports keyboard-first developer workflows:

| Shortcut | Scope | Action |
|---|---|---|
| `Ctrl + K` / `Cmd + K` | Global | Open Global Search & Direct HSCI Address Jump palette |
| `/` | List Views (when no input focused) | Focus the active view's filter `SearchInput` |
| `Escape` | Global | Close active Modal, Drawer, dropdown menu, or mobile nav |
| `↑` / `↓` + `Enter` | Global Search | Highlight and navigate to result or parsed HSCI route |
| `Enter` / `Space` | Interactive Table Rows | Open House Explorer or Client/Agent Detail Drawer |
| `Ctrl + Enter` / `Cmd + Enter` | Chip Editor / Conflict Resolver | Commit new Chip Index revision or resolved conflict |

### Destructive Actions
- Destructive mutations (revoking a client, revoking registration keys/tokens, deleting ACL rules) must clearly state **what will stop working** and **what remains preserved** (e.g., revoking a client terminates WebSocket leases immediately while preserving historical HSCI revisions).

---

## 8. Accessibility Requirements

- **Contrast:** Every text/background pair in both `.dark` and `:root` light mode must meet WCAG 2.1 AA (`≥ 4.5:1` normal text, `≥ 3:1` UI components).
- **Focus Visibility:** Global `:focus-visible` `2px solid var(--hsc-accent)` with `2px` offset; never suppress outlines without providing an equivalent focus ring.
- **Touch & Responsive Targets:** Coarse pointers enforce `16px` minimum input font size (preventing mobile zoom) and `44px` minimum tap targets on navigation and drawer controls. Responsive layouts must work cleanly from `360px` mobile viewports up to `1440px+` desktop monitors without horizontal page overflow.
- **Semantics:** All icon-only buttons require `aria-label`; modals and drawers require `role="dialog"` and `aria-modal="true"`; form validation errors use `role="alert"` and `aria-invalid`; filter toggles use `aria-pressed`.
- **Reduced Motion:** `prefers-reduced-motion: reduce` disables pulse animations and transitions automatically.

---

## 9. Loading, Error & Empty-State Conventions

1. **Loading States:** Use `<SkeletonRows>` (or structured card skeletons) matching the target layout height so pages do not jump during initial fetch. Never flash an empty state while `isLoading` is true.
2. **Error States:** Use `<ApiErrorBanner error={error} onRetry={...} />`, exposing the truthful HTTP/error code (`SERVER_UNREACHABLE`, `FORBIDDEN`, etc.), affected endpoint, and a retry action.
3. **Empty States:** Every `<EmptyState>` must distinguish between:
   - **Zero entities on instance** (educational + primary creation CTA explaining how the entity fits into HSC), and
   - **Zero matches for active filters** (offering a one-click *Reset filters* button).

---

## 10. HSC-Specific Navigation & Architecture Patterns

1. **Canonical HSCI Addressing Must Remain Verbatim:**
   - House: `/H{zeitgeist}` (strict lowercase `[a-z0-9]+` per RFC-0001 §2; legacy hyphens badged transparently per §7)
   - Stack: `/H{zeitgeist}/S{Auth.v1}`
   - Chip Index: `/H{zeitgeist}/S{Auth.v1}/C{"Coreauth System"}/I`
   - Conflict Variant: `/H{zeitgeist}/S{Auth.v1}/C{"Coreauth System"}{a1b2c3}/I`
   - CLI Shorthand: `hsc read zeitgeist/Auth.v1/"Coreauth System"` and `hsc watch zeitgeist/Auth.v1`
2. **Information Architecture:**
   - **Overview (`/overview`, default `/`):** Instance health, Brain Sync status, HSCI inventory (Houses/Stacks/Chips/Revisions), Fleet summary (Clients/Agents), unresolved conflicts queue, recent activity, and contextual readiness checklist for new instances.
   - **Houses (`/houses`) → Knowledge Explorer (`/houses/:house/stacks/:stack/chips/:chip`):** Card/Table Houses directory leading into the split Stack/Chip tree + multi-mode Chip workspace (*Rendered*, *Raw `/I`*, *Edit*, *Revisions*, *Resolve Conflicts*) with clickable related-Chip links and one-click HSCI/CLI copy.
   - **Fleet (`/clients`, `/agents`, `/device`):** Sortable client & agent tables with slide-over detail drawers, bidirectional parent-client ↔ child-agent links, guided *Connect Client* modal (Windows Desktop/CLI, Linux/macOS CLI, Headless registration key), and RFC 8628 `/device` user-code approval flow.
   - **Monitor & Admin (`/activity`, `/access`, `/settings`):** Live pausable activity ledger, capability-honest RBAC & token management, and server/storage/backup diagnostics.

---

## 11. Acceptable vs. Unacceptable Implementation Examples

### Example A — Primary Action Hierarchy (Von Restorff Effect)
- **Unacceptable:** Topbar has a bright primary `"Connect client"` button, PageHeader has a bright primary `"New House"` button, and every table row has a bright `"Open"` button—three competing focal points.
- **Acceptable:** Topbar `"Connect client"` uses `variant="secondary"`; the active page owns the single `variant="primary"` CTA (`"New House"`), and table rows navigate cleanly via row click/Enter with a subtle hover chevron.

### Example B — Empty States (Paradox of the Active User)
- **Unacceptable:** Rendering a single table cell `"No clients match the current filter."` on a brand-new HSC server where zero clients have ever been registered.
- **Acceptable:** Detecting `clients.length === 0` and rendering an educational `<EmptyState>` explaining that workstations and headless hosts pair via `hsc connect` or the Windows Setup Assistant, with a primary `"Connect first client"` CTA opening the guided pairing workflow.

### Example C — Technical Metadata & Honest Metrics
- **Unacceptable:** Displaying a fake `"99.98% uptime"` badge, a fabricated CPU sparkline, or an enabled `"Edit House ACLs"` button with no `onClick` handler.
- **Acceptable:** Displaying `formatUptime(settings.diagnostics.uptimeSeconds)` directly from `/api/v1/settings`, hiding or honestly locking controls based on `access.capabilities.*`, and wiring enabled `"Add Rule"` / `"Add User"` buttons to real `/api/v1/access/*` endpoints.
