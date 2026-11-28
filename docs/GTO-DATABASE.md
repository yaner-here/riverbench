# Precomputed GTO Decision Database Architecture

This project separates **read-only precomputed GTO lookup** from **real-time interactive solving**:

1. **Read-Only Native C++ Precomputed Library (`data/gto-library.sqlite`)**:
   - Solved offline by the C++17 `river-gto` engine (`native/gto/`) across 19 catalog profiles (`Cash` 6-Max/4-Max/HU/9-Max Ante/Straddle, `MTT`, `PKO`, `Spin & Go`, `HU SnG`, `PLO4`, `PLO5`), validated with SHA-256 manifests in `exports/gto-results/`, and packed via `scripts/build-gto-db.ts` (`bun run db:build-gto`).
   - Exposed strictly read-only through `/game-modes`, `/solutions/spot-solution`, `/solutions/board-usage`, and `/solutions/aggregated-reports` using Zstd-compressed payloads (`Bun.zstdCompressSync`).

2. **Client-Side Web Worker (`app/data/public/browser-cfr.ts`)**
   - The shared `river-gto.wasm` binary runs time-sliced CFR+ and compact DCFR in `cfr-worker.ts`. The browser uses it for custom spots, node locks, training, and out-of-catalog hand review. Heads-up turn precision mode includes river betting and legal runouts for the input combinations retained by the browser.

3. **Exact Reference Adapters (`app/data/reference/`)**
   - Bun uses the same `river-gto.wasm` binary for the river and turn APIs, PLO4/PLO5 offline river jobs (`scripts/solve-offline-river.ts`), and local benchmarks (`bun run solver:bench`). The adapters preserve public node IDs, input limits, and response formats. The offline tool archives the binary and adapter sources with their SHA-256 hashes.

Run `bun scripts/check-demo-gto-coverage.ts [path-to-gto-library.sqlite]` to report how many Analyze demo hands the selected library can grade. The check opens the library read-only. Without a path it uses `RW_GTO_DB` or the default local library.
