# Precomputed GTO Decision Database Architecture

This project separates **read-only precomputed GTO lookup** from **real-time interactive solving**:

1. **Read-Only Native C++ Precomputed Library (`data/gto-library.sqlite`)**:
   - Solved offline by the C++17 `river-gto` engine (`native/gto/`) across 19 catalog profiles (`Cash` 6-Max/4-Max/HU/9-Max Ante/Straddle, `MTT`, `PKO`, `Spin & Go`, `HU SnG`, `PLO4`, `PLO5`), validated with SHA-256 manifests in `exports/gto-results/`, and packed via `scripts/build-gto-db.ts` (`bun run db:build-gto`).
   - Exposed strictly read-only through `/game-modes`, `/solutions/spot-solution`, `/solutions/board-usage`, and `/solutions/aggregated-reports` using Zstd-compressed payloads (`Bun.zstdCompressSync`).

2. **Client-Side Web Worker CFR+ (`app/data/public/browser-cfr.ts`)**:
   - Dynamic Custom AI solving, arbitrary turn/river runouts, Nodelocking, Range Builder grading, and out-of-catalog hand-history review execute directly in the user's browser via `'self'`-origin `cfr-worker.ts` without blocking the UI thread.

3. **Exact Reference Solvers (`app/data/solver-*.js`)**:
   - Exact zero-abstraction JS public-tree solvers (`solver-tree.js`, `solver-turn.js`, `solver-flop.js`) provide ground-truth NashConv verification, PLO4/PLO5 offline river solving (`scripts/solve-offline-river.ts`), and local benchmarks (`bun run solver:bench`).
