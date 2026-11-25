# River Workbench (Remix 3 + Bun)

River Workbench is a local poker study, practice, and hand-history analysis application built with Remix and Bun.


---

## Quick Start

Requires **Bun >= 1.3.14**.

```sh
bun install
bun run start
```

Open [http://127.0.0.1:3150](http://127.0.0.1:3150).

- Development file watch & source maps: `bun run dev`
- Diagnostics & verification:

```sh
bun run typecheck
bun run doctor --strict
bun run routes
bun run assets
bun test
```

---

## Architecture & Assets

- **Routes (`app/routes.ts`)**:
  - `/` (`home`) — **Dashboard** (`app/actions/public/dashboard-view.tsx`)
  - `/play` — **RiverBench** (`app/actions/public/play-view.tsx`)
  - `/study`, `/study/:section` (`strategy`, `study`, `ranges`, `breakdown`, `reports`, `custom`, `plans`, `coaching`, `spot`, `guide`) — **Study Workspace** (`app/actions/study/public/study-view.tsx`)
  - `/practice`, `/practice/:section` (`play`, `trainer`, `range`, `range-builder`, `sessions`, `stats`, `drills`, `hands`, `guide`) — **Practice Workspace** (`app/actions/practice/public/practice-view.tsx`)
  - `/analyze`, `/analyze/:section` (`hands`, `results`, `stats`, `reports`, `uploads`, `guide`) — **Analyze Workspace** (`app/actions/analyze/public/analyze-view.tsx`)
  - `/user`, `/user/:section` (`account`, `subscription`, `game-settings`, `appearance`, `hotkeys`, `lang`) — **Settings & Account** (`app/actions/user/public/user-view.tsx`)
  - `/tools`, `/tools/equity`, `/tools/icm` — Progressive-enhanced **Equity & ICM Calculators** (`app/actions/tools/page.tsx`)
  - `/api/*` — Local CFR Solver & Hand Analysis REST endpoints (`app/actions/api/controller.ts`)
- **Shared Shell & Native CSS Layers (`app/ui/public/`)**:
  - `app/ui/public/navigation.tsx` — Exact `56px` sticky top navigation bar, `River Tools` dropdown, collapsible `Hold'em / PLO4 / PLO5 新的 / PLO` switcher, dropdown navigation and icon badges (`data-nav-icon-card`), Focus mode (`f`), Help `?` & Account menus, Upload Hand History slide-over drawer, and non-billing Upgrade preview modal.
  - `app/ui/public/icons.tsx` — Exact River Workbench & River Tools SVG marks, suit sprite `<defs>` (`suit-s/h/d/c`), navigation Heroicons, and 5-level GTO grading badges.
  - `app/ui/public/styles/` — Pure CSS `@layer theme, base, components, rmx, utilities` tokens (`tokens.css`), shell layout (`shell.css`), and page stylesheets (`pages.css`).
- **Local Static Assets (`public/`)**:
  - Fonts (`public/fonts/`): `inter-latin.woff2`, `poppins-{500,600,700}-latin.woff2`, `caveat-600-latin.woff2`.
  - App Icon (`public/favicon.svg`).

---

