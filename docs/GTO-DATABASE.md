# Precomputed GTO Decision Database Architecture

This project separates **read-only GTO decision lookup** from **real-time interactive solving**:

1. **No Server-Side Dynamic Solver Cache**:
   - The backend exposes precomputed solution lookups (`/solutions/*`) strictly read-only against `data/gto-library.sqlite`.
   - Dynamic Custom AI solving, arbitrary turn/river runouts, Nodelocking, and Range Builder checks execute directly in the user's browser via a dedicated `'self'`-origin **Web Worker** (`app/data/public/cfr-worker.ts`).

2. **Storage Size Tradeoff & Balanced Compromise**:
   - Storing complete unabstracted 1,755-flop × multi-turn × multi-river game trees across multiple stack depths requires **~180–250 GB** per format.
   - Instead, `scripts/build-gto-db.ts` builds a **Balanced Compromise Library (~15–400 MB SQLite + Zstd)** containing:
     - **Game Modes** (`Cash` 6-Max/4-Max/HU/9-Max Ante, `MTT`, `Spin & Go`, `HU SnG`, `PLO4`, `PLO5`).
     - **Full Preflop Solution Trees** (`20bb / 30bb / 40bb / 50bb / 100bb / 200bb`) covering RFI, Facing Open, 3-Bet, 4-Bet, Squeeze, and Blind vs Blind Limp nodes.
     - **85 Stratified Canonical Flops** (`25 ⊂ 49 ⊂ 85` flop subsets across suit/pairing/connectivity/high-card classifications) + postflop decision chains (`OOP First`, `IP vs Check`, `IP vs C-Bet`, `OOP vs Bet`) + **Aggregated Flop Report rows** + flagship Turn/River continuation nodes.
     - **Zstd Blob Payloads (`Bun.zstdCompressSync`)**: full 13×13 class strategies (`EV`, `EQ`, `EQR`), individual suit-combo frequencies & EVs, blocker fold/EV shift metrics, and made-hand/draw breakdowns compress ~8–12× cleanly inside SQLite.

3. **Rebuilding Locally**:
   ```sh
   bun run db:build-gto
   ```
   Outputs `data/gto-library.sqlite` (typically ~18–25 MB) ready for read-only mounting by `server.ts`.
