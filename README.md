# RiverBench (Remix 3 + Bun)

**RiverBench** is a standalone Texas Hold'em & Omaha GTO study, training, and hand-history analysis workbench built directly on **Remix 3.3.0 + TypeScript + Bun + Drizzle SQLite**, with zero external bundler, strict `'self'` CSP compliance, a precomputed GTO SQLite library, and a real-time non-blocking browser Web Worker CFR solver.

---

## Breaking changes

Use `cfr`, `cfr_plus` or `dcfr` for the solver update rule. Catalog models and replay traces use v2. Spot solves declare a backend and sampled solves declare an update rule. Use the full-tree plan API for preflop Hold’em and Omaha. The dedicated preflop query parameters, worker message, and WASM exports have been removed. Rebuild the browser module with `bun run build`.

Use `/study/strategy`, `/study/plo`, `/practice/trainer`, `/practice/range-builder` and `/analyze/reports` for navigation. Read account preferences with `GET /accounts/settings/` and write them with `PATCH /accounts/settings/`. Use the numeric IDs returned by the practice API for subsequent reads. UUID write keys identify retries.

Start Workbench with a new `RW_WORKBENCH_DB` path and retain prior databases separately. Regenerate the offline strategy library with `bun run db:build-gto`. Model-specific lookups require a matching model ID. Use a new path for any solve cache whose primary key is text.

## Quick Start

Requires **Bun >= 1.3.14**, CMake, Ninja, and the Emscripten SDK. Activate the SDK so `emcmake` is on `PATH`.

```sh
bun install
bun run build
bun run start
```

Open [http://127.0.0.1:3150](http://127.0.0.1:3150).

- `bun run dev` builds the solver and starts the development server with file watching and source maps.
- Diagnostics & verification:

```sh
bun run typecheck
bun run doctor --strict
bun run routes
bun run assets
bun test
```

Run one layer with `bun run test:unit`, `test:integration`, `test:ui`, or `test:e2e`. The [test guide](test/README.md) lists suite locations and browser prerequisites.

### Windows PowerShell

Put Python 3, CMake, and Ninja on `PATH`. To install Emscripten SDK 4.0.23 locally, run these commands from the RiverBench checkout.

```powershell
git clone --depth 1 --branch 4.0.23 https://github.com/emscripten-core/emsdk.git .emsdk
& .\.emsdk\emsdk.ps1 install 4.0.23
& .\.emsdk\emsdk.ps1 activate 4.0.23
& .\.emsdk\emsdk_env.ps1
bun install
bun run dev
```

For an existing SDK, run `emsdk_env.ps1` from its directory in the PowerShell session used to start RiverBench. You can also set `EMSDK` to the root of an installed and activated SDK.

---

## Architecture & Assets

The server-side document in `app/shell/` composes the feature pages. Each page lives alongside its panels, state and presentation logic under `app/features/`. [Frontend directory guide (中文)](docs/FRONTEND.md)

- **Routes (`app/routes.ts`)**:
  - `/` (`home`) — **Dashboard** (`app/features/dashboard/public/page.tsx`)
  - `/login` — **Sign-in and registration** (`app/features/auth/public/page.tsx`)
  - `/play` — **Practice Table** (`app/features/play/public/page.tsx`)
  - `/study`, `/study/:section` (`strategy`, `study`, `ranges`, `breakdown`, `reports`, `custom`, `plans`, `coaching`, `spot`, `guide`) — **Study Workspace** (`app/features/study/public/page.tsx`)
  - `/practice`, `/practice/:section` (`play`, `trainer`, `range`, `range-builder`, `sessions`, `stats`, `drills`, `hands`, `guide`) — **Practice Workspace** (`app/features/practice/public/page.tsx`)
  - `/analyze`, `/analyze/:section` (`hands`, `results`, `stats`, `reports`, `uploads`, `guide`) — **Analyze Workspace** (`app/features/analyze/public/page.tsx`)
  - `/user`, `/user/:section` (`account`, `subscription`, `game-settings`, `appearance`, `hotkeys`, `lang`) — **Settings & Account** (`app/features/user/public/page.tsx`)
  - `/api/*` & Workbench REST APIs (`app/actions/api/controller.ts`, `app/actions/workbench-api/controller.ts`)
- **Shared UI & Native CSS Layers (`app/ui/public/`)**:
  - `app/ui/public/navigation/navigation.tsx` — `56px` sticky top navigation bar, collapsible `Hold'em / PLO4 / PLO5 / PLO` variant switcher, mega-menu dropdowns, Focus mode (`f`), Help `?` & Account menus, Upload Hand History drawer, and Plan/Code modal.
  - `app/ui/public/icons.tsx` — RiverBench wordmark & tools brand marks (`RiverWordmarkSvg`, `RiverToolsLogoSvg`), standalone `@tabler/icons` SVGs (`WorkbenchIcon`), suit badges (`CardMini`), and 5-level GTO grading badges (`GradeBadgeIcon`).
  - `app/ui/public/styles/` — Native CSS `@layer theme, base, components, rmx, utilities` tokens (`tokens.css`), shell layout (`shell.css`), and page stylesheets (`pages.css`).
- **Local Static Assets (`public/`)**:
  - Fonts (`public/fonts/`): `inter-latin.woff2`, `poppins-{500,600,700}-latin.woff2`, `caveat-600-latin.woff2`.
  - Brand Marks & SVG Art (`public/svg/`, `public/svg/art/`, `public/favicon.svg`).
- **Client & Server Solvers (`app/data/`)**:
  - Precomputed Zstd-compressed GTO library (`data/gto-library.sqlite`), multi-user isolated workbench SQLite (`data/workbench.sqlite`), and non-blocking time-sliced Browser Web Worker CFR+ solver (`app/data/public/browser-cfr.ts`, `cfr-worker.ts`, `solver-client.ts`).
  - Study and Trainer use the TypeScript service in `app/data/public/gto-solver.ts` for Hold’em preflop, heads-up and multiway postflop, PLO4 and PLO5. A table request carries the game profile, board, public action line, active seat ranges, algorithm, budget and optional node locks. Both pages can prefer the database, require a cache hit or bypass the cache. On a live table solve the API prepares the model and a browser worker executes WASM. Compact heads-up results can also reuse a stored response tree.
  - Build WASM and run `bun scripts/gto/cache-solution.ts REQUEST.json data/gto-library.sqlite` to publish an offline result. Table input accepts `{"location":{"gametype":"PLO5Cash6m500zSimpleAI","depth":"100","preflopActions":"F-F-F-R2.5-F-C","board":"Th4dAh"},"options":{"seatRanges":{"BB":"KhKsQsQd9h","BTN":"AsAdJsJd7c"}}}`. A serialized `GtoSolverRequest` also works. The publisher upserts compressed results by model digest. The HTTP read-back tests are in `test/integration/solver/table-solver.test.ts` and `shared-postflop.test.ts`.
