/// <reference lib="webworker" />
import {
  solveCustomSpotAsync,
  gradeRangeBuilderGrid,
  isCfrAbortError,
  type BrowserSolveRequest,
} from './browser-cfr.ts'
import { preloadGtoWasm, type WasmSolveTrace } from './wasm-solver.ts'
import { sampleLivePreflop, type LivePreflopPlan } from './live-preflop.ts'
import { solveFullTree, type FullTreePlan } from './full-tree.ts'

export type CfrWorkerRequest =
  | { id: string; kind: 'solve'; payload: BrowserSolveRequest; wasmHref?: string; captureWasm?: boolean }
  | { id: string; kind: 'sample-preflop'; plan: LivePreflopPlan; wasmHref: string }
  | { id: string; kind: 'full-tree'; plan: FullTreePlan; wasmHref: string; captureWasm?: boolean }
  | { id: string; kind: 'cancel' }
  | {
      id: string
      kind: 'grade-range'
      payload: {
        userProbs: Record<string, Record<string, number>>
        gtoMatrix: Record<string, { probs: Record<string, number> }>
        difficulty: 'easy' | 'medium' | 'hard'
      }
    }

const activeSolves = new Map<string, AbortController>()

self.onmessage = async (event: MessageEvent<CfrWorkerRequest>) => {
  const msg = event.data
  let wasmTrace: WasmSolveTrace | undefined
  const onWasmTrace = 'captureWasm' in msg && msg.captureWasm ? (trace: WasmSolveTrace) => { wasmTrace = trace } : undefined
  try {
    if (msg.kind === 'full-tree') {
      const wasm = await preloadGtoWasm(msg.wasmHref)
      const result = solveFullTree(msg.plan, wasm,
        (progress) => self.postMessage({ id: msg.id, type: 'progress', progress }), onWasmTrace)
      self.postMessage({ id: msg.id, type: 'done', ok: true, result, wasmTrace })
      return
    }
    if (msg.kind === 'sample-preflop') {
      const wasm = await preloadGtoWasm(msg.wasmHref)
      const result = sampleLivePreflop(msg.plan, wasm,
        (progress) => self.postMessage({ id: msg.id, type: 'progress', progress }),
        (progress) => self.postMessage({ id: msg.id, type: 'sampling-progress', progress }))
      self.postMessage({ id: msg.id, type: 'done', ok: true, result })
      return
    }
    if (msg.kind === 'cancel') {
      const ctrl = activeSolves.get(msg.id)
      if (ctrl) {
        ctrl.abort()
        activeSolves.delete(msg.id)
      }
      return
    }
    if (msg.kind === 'solve') {
      const ctrl = new AbortController()
      activeSolves.set(msg.id, ctrl)
      try {
        await preloadGtoWasm(msg.wasmHref)
        const result = await solveCustomSpotAsync(
          msg.payload,
          (progress) => {
            if (!ctrl.signal.aborted) {
              self.postMessage({ id: msg.id, type: 'progress', progress })
            }
          },
          ctrl.signal,
          onWasmTrace,
        )
        self.postMessage({ id: msg.id, type: 'done', ok: true, result, wasmTrace })
      } finally {
        activeSolves.delete(msg.id)
      }
      return
    }
    if (msg.kind === 'grade-range') {
      const result = gradeRangeBuilderGrid(
        msg.payload.userProbs,
        msg.payload.gtoMatrix,
        msg.payload.difficulty,
      )
      self.postMessage({ id: msg.id, type: 'done', ok: true, result })
      return
    }
    const reqId = (msg as { id?: string }).id ?? ''
    self.postMessage({ id: reqId, type: 'done', ok: false, error: 'Unsupported worker command' })
  } catch (error) {
    const reqId = (msg as { id?: string }).id ?? ''
    if (isCfrAbortError(error)) {
      self.postMessage({ id: reqId, type: 'done', ok: false, aborted: true, error: 'CFR solve cancelled' })
      return
    }
    self.postMessage({
      id: reqId,
      type: 'done',
      ok: false,
      error: error instanceof Error ? error.message : String(error),
      wasmTrace,
    })
  }
}
