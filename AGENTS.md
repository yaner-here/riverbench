# River Workbench Agent Guide

This application follows the Remix 3 starter layout (`remix new`) unified on the **Bun** runtime with zero build steps.

## Commands

```sh
bun install
bun run dev
bun run start
bun test
bun run typecheck
bun run doctor
bun run routes
bun run assets
```

- `bun run dev` runs `server.ts` with `--watch` and enables `remix/assets` live file watching and external source maps.
- `bun run start` runs in production mode (`NODE_ENV=production`) with asset minification and content-based immutable fingerprinting — no separate build step is needed.
- `bun test` runs the full unit, router, SSR, CSS, progressive-enhancement, cache, and loopback HTTP test suite.
- `bun run typecheck` runs `tsc --noEmit` across `app/`, `scripts/`, `server.ts`, and `test/`.
- `bun run doctor` / `bun run routes` / `bun run assets` run Remix CLI diagnostics configured by `remix.json`.

## Building Features

Refer to `./.agents/skills/remix/SKILL.md` for the Remix mental model and how to find guides and API READMEs through `node_modules/remix/INDEX.md`.

## Project Layout

- `server.ts` adapts `Bun.serve` on loopback (`127.0.0.1`) to `router.fetch(request)` and handles graceful `SIGINT`/`SIGTERM` shutdown (`server.stop()`, `assets.close()`, `defaultSolveCache.close()`).
- `remix.json` shares asset-server access boundaries (`allowFiles: ["app/routes.ts", "app/**/public/**"]`) and strict `doctor` settings with the Remix CLI.
- `app/routes.ts` defines the single URL & HTTP method contract imported by controllers, UI links/forms, browser modules, and tests.
- `app/router.ts` configures middleware (`securityHeaders`, `staticFiles`, `cop`, `csp`, `solveCache`, `render`) and maps controllers, exporting `createAppRouter()` for isolated stateful tests.
- `app/actions/controller.tsx` handles top-level routes (`assets`, `home`, `play`); `app/actions/<route-key>/controller.tsx` (or `.ts`) handles nested route maps (`study`, `practice`, `analyze`, `tools`, `api`) alongside route-owned pages and colocated `public/` browser modules.
- `app/data/` owns CFR solvers, hand-history parsing, equity/ICM math, and SQLite Zstd/JSON caching (`solve-cache.ts`). Browser-safe domain helpers live in `app/data/public/` (`poker.js`, `history.js`).
- `app/ui/` holds shared components (`guide.tsx`) and shared browser-reachable UI & native `@layer` stylesheets (`app/ui/public/`).
- Root `public/` contains static files served unchanged from the app root (`favicon.svg`).

## Browser Support & Modern Web Policy

- **Baseline Widely Available** features require no fallbacks and may be used directly.
- **Newly Available** and **Limited Availability** features must follow `modern-web-guidance` progressive enhancement (`@supports` / feature detection) and lightweight inline JS fallbacks rather than adding external polyfill dependencies unless explicitly approved.
