import { type PreparedWasmContext, prepareWasmSolveContext } from './browser-cfr/prepare.ts'
import {
  type GtoWasmExports,
  type WasmTraceReceiver,
  createCompactWasmSession,
  COMPACT_FLAG_INITIAL_STREET_ONLY,
  getGtoWasmSync,
  preloadGtoWasm,
} from './wasm-solver.ts'
import { buildCompactModelFromContext } from './browser-cfr/model.ts'
import type { BrowserSolveRequest, BrowserSolveResult } from './browser-cfr/types.ts'
import { assembleFromCompactOutput } from './browser-cfr/result.ts'
import { throwIfAborted, yieldToEventLoop, nowMs } from './browser-cfr/runtime.ts'

export type { CompactBrowserAlgorithm, BrowserSolveRequest, BrowserRangeCoverage, BrowserSolveResult } from './browser-cfr/types.ts'
export { compactRangeCaps, classifyOmahaBucket } from './browser-cfr/ranges.ts'
export { isCfrAbortError } from './browser-cfr/runtime.ts'
export { gradeRangeBuilderGrid } from './browser-cfr/range-grading.ts'

function createCompactSolveSession(ctx: PreparedWasmContext, wasm: GtoWasmExports, onWasmTrace?: WasmTraceReceiver) {
  const built = buildCompactModelFromContext(ctx)
  const sess = createCompactWasmSession(built.modelText, COMPACT_FLAG_INITIAL_STREET_ONLY, wasm, onWasmTrace)
  return { built, sess }
}

/**
 * Synchronous extensive-form CFR+/DCFR solver powered by `native/gto` WebAssembly SIMD.
 */
export function solveCustomSpotInBrowser(
  req: BrowserSolveRequest,
  onProgress?: (pct: number) => void,
): BrowserSolveResult {
  const wasm = getGtoWasmSync()
  const ctx = prepareWasmSolveContext(req)
  const { built, sess } = createCompactSolveSession(ctx, wasm)
  try {
    let complete = false
    while (!complete) {
      const done = sess.step(25)
      complete = sess.isDone()
      onProgress?.(complete ? 100 : Math.round((done / ctx.iterations) * 100))
    }
    return assembleFromCompactOutput(ctx, sess.finalize(), built)
  } finally {
    sess.destroy()
  }
}

/**
 * Cooperative time-sliced async CFR+/DCFR solver powered by `native/gto` WebAssembly SIMD.
 */
export async function solveCustomSpotAsync(
  req: BrowserSolveRequest,
  onProgress?: (pct: number) => void,
  signal?: AbortSignal,
  onWasmTrace?: WasmTraceReceiver,
): Promise<BrowserSolveResult> {
  throwIfAborted(signal)
  const wasm = await preloadGtoWasm()
  throwIfAborted(signal)

  const ctx = prepareWasmSolveContext(req)
  let lastPct = -1
  const emitProgress = (pct: number) => {
    const clamped = Math.max(1, Math.min(99, Math.round(pct)))
    if (onProgress && clamped !== lastPct) {
      lastPct = clamped
      onProgress(clamped)
    }
  }

  emitProgress(5)
  await yieldToEventLoop()
  throwIfAborted(signal)
  const { built, sess } = createCompactSolveSession(ctx, wasm, onWasmTrace)
  try {
    let sliceStart = nowMs()
    while (true) {
      throwIfAborted(signal)
      const done = sess.step(ctx.street === 'river' ? 10 : 1)
      emitProgress(10 + (done / ctx.iterations) * 88)
      if (sess.isDone()) break
      if (nowMs() - sliceStart >= 8) {
        await yieldToEventLoop()
        sliceStart = nowMs()
      }
    }
    throwIfAborted(signal)
    return assembleFromCompactOutput(ctx, sess.finalize(), built)
  } finally {
    sess.destroy()
  }
}
