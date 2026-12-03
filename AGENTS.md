# RiverBench Agent Guide

This application follows the Remix 3 starter layout (`remix new`) on the **Bun** runtime. The browser solver is compiled to WASM.

## Commands

```sh
bun install
bun run build
bun run dev
bun run start
bun test
bun run typecheck
bun run doctor
bun run routes
bun run assets
```

- `bun run build` compiles the browser solver with Emscripten, CMake, and Ninja.
- `bun run dev` builds the solver, runs `server.ts` with `--watch`, and enables `remix/assets` live file watching and external source maps.
- Run `bun run build` before `bun run start`. Production mode (`NODE_ENV=production`) serves the built WASM with asset minification and content-based immutable fingerprinting.
- `bun test` runs the full unit, router, SSR, CSS, progressive-enhancement, cache, and loopback HTTP test suite.
- `bun run typecheck` runs `tsc --noEmit` across `app/`, `scripts/`, `server.ts`, and `test/`.
- `bun run doctor` / `bun run routes` / `bun run assets` run Remix CLI diagnostics configured by `remix.json`.

## Building Features

Refer to `./.agents/skills/remix/SKILL.md` for the Remix mental model and how to find guides and API READMEs through `node_modules/remix/INDEX.md`.

Use a separate Git worktree for each feature batch and make focused commits. After merging a feature branch and verifying the push to `main`, remove its worktree and delete the local branch.

## Project Layout

- `server.ts` adapts `Bun.serve` on loopback (`127.0.0.1`) to `router.fetch(request)` and handles graceful `SIGINT`/`SIGTERM` shutdown (`server.stop()`, `assets.close()`, `defaultSolveCache.close()`).
- `remix.json` shares asset-server access boundaries (`allowFiles: ["app/routes.ts", "app/**/public/**"]`) and strict `doctor` settings with the Remix CLI.
- `app/routes.ts` defines the single URL & HTTP method contract imported by controllers, UI links/forms, browser modules, and tests.
- `app/router.ts` wires service implementations into controllers and configures the middleware. Tests can substitute a service through `createAppRouter({ services })`.
- `app/actions/` owns route controllers, request validation, HTTP responses, and service calls. Controllers receive service interfaces through their factories.
- `test/` groups suites by unit, integration, UI rendering, and browser E2E. See the [test guide](test/README.md) for placement and commands.
- `app/shell/` renders the document and starts hydration from `public/entry.ts`.
- `app/features/<feature>/public/page.tsx` is the UI entry point for each workspace. Keep domain-specific components, state and helpers with the relevant subfeature. See [the frontend guide](docs/FRONTEND.md).
- `app/services/` holds interfaces by business area. `app/services/implementations/` holds the workflows that use repositories, domain helpers, and Workers.
- `app/data/` owns repository interfaces and Drizzle implementations, CFR and equity/ICM math, hand-history parsing, and the solve cache. Browser-safe domain helpers live in `app/data/public/`.
- `app/ui/` holds shared components (`guide.tsx`) and shared browser-reachable UI & native `@layer` stylesheets (`app/ui/public/`).
- Root `public/` contains static files served unchanged from the app root (`favicon.svg`).

## Browser Support & Modern Web Policy

- **Baseline Widely Available** features require no fallbacks and may be used directly.
- **Newly Available** and **Limited Availability** features must follow `modern-web-guidance` progressive enhancement (`@supports` / feature detection) and lightweight inline JS fallbacks rather than adding external polyfill dependencies unless explicitly approved.
