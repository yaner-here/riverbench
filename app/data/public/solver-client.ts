import {
  solveCustomSpotAsync,
  gradeRangeBuilderGrid,
  isCfrAbortError,
  type BrowserSolveRequest,
  type BrowserSolveResult,
} from './browser-cfr.ts'
import { preloadGtoWasm, resolveGtoWasmUrl, type WasmSolveTrace, type WasmTraceReceiver } from './wasm-solver.ts'
import type { LivePreflopOutcome, LivePreflopPlan, LivePreflopProgress } from './live-preflop.ts'
import { solveFullTree, type FullTreePlan, type FullTreeResult } from './full-tree.ts'
import type { CfrWorkerRequest } from './cfr-worker.ts'

export { isCfrAbortError }
export type { BrowserSolveRequest, BrowserSolveResult }

type PendingTask = {
  resolve: (value: any) => void
  reject: (err: Error) => void
  onProgress?: (pct: number) => void
  onWasmTrace?: WasmTraceReceiver
  cleanup?: () => void
}

let sharedWorker: Worker | null = null
let seq = 0
const pending = new Map<string, PendingTask>()

function createAbortError(): Error {
  if (typeof DOMException !== 'undefined') {
    return new DOMException('CFR solve aborted', 'AbortError')
  }
  const err = new Error('CFR solve aborted')
  err.name = 'AbortError'
  return err
}

function resolveWorkerHref(): string {
  let base = '/assets/app/data/public/cfr-worker.ts'
  if (typeof document !== 'undefined') {
    const meta = document.querySelector('meta[name="rw-cfr-worker"]')?.getAttribute('content')
    if (meta) base = meta
  }
  const wasmHref = resolveGtoWasmUrl()
  if (wasmHref && !base.includes('wasm=')) {
    const sep = base.includes('?') ? '&' : '?'
    return `${base}${sep}wasm=${encodeURIComponent(wasmHref)}`
  }
  return base
}

function takePending(id: string) {
  const entry = pending.get(id)
  pending.delete(id)
  entry?.cleanup?.()
  return entry
}

class WorkerTransportError extends Error {}

function failAllPending(reason: string) {
  for (const id of pending.keys()) takePending(id)?.reject(new WorkerTransportError(reason))
}

function getWorker(): Worker | null {
  if (typeof Worker === 'undefined') return null
  if (sharedWorker) return sharedWorker
  try {
    sharedWorker = new Worker(resolveWorkerHref(), { type: 'module' })
    const worker = sharedWorker
    sharedWorker.onmessage = (event) => {
      const msg = event.data as
        | { id: string; type: 'progress'; progress: number }
        | { id: string; type: 'done'; ok: true; result: unknown; wasmTrace?: WasmSolveTrace }
        | { id: string; type: 'done'; ok: false; aborted?: boolean; error: string; wasmTrace?: WasmSolveTrace }
      if (msg.type === 'progress') {
        pending.get(msg.id)?.onProgress?.(msg.progress)
        return
      }
      const entry = takePending(msg.id)
      if (!entry) return
      if (msg.wasmTrace) entry.onWasmTrace?.(msg.wasmTrace)
      if (msg.ok) entry.resolve(msg.result)
      else if (msg.aborted) entry.reject(createAbortError())
      else entry.reject(new Error(msg.error))
    }
    sharedWorker.onerror = () => {
      if (sharedWorker !== worker) return
      sharedWorker = null
      worker.terminate?.()
      failAllPending('CFR worker failed to load or execute')
    }
    sharedWorker.onmessageerror = () => {
      if (sharedWorker !== worker) return
      sharedWorker = null
      worker.terminate?.()
      failAllPending('CFR worker message serialization error')
    }
    return sharedWorker
  } catch {
    return null
  }
}

export async function runBrowserCfrSolve(
  req: BrowserSolveRequest,
  onProgress?: (pct: number) => void,
  options?: { signal?: AbortSignal; onWasmTrace?: WasmTraceReceiver },
): Promise<BrowserSolveResult> {
  const signal = options?.signal
  if (signal?.aborted) throw createAbortError()

  const worker = getWorker()
  const wasmHref = resolveGtoWasmUrl()
  const solveLocally = async () => {
    await preloadGtoWasm(wasmHref)
    return solveCustomSpotAsync(req, onProgress, signal, options?.onWasmTrace)
  }

  if (!worker) return solveLocally()
  const id = `cfr-${++seq}`
  try {
    return await new Promise<BrowserSolveResult>((resolve, reject) => {
      const onAbort = () => {
        const entry = takePending(id)
        if (!entry) return
        try {
          worker.postMessage({ id, kind: 'cancel' })
        } catch {
          // ignore worker disconnect during abort
        }
        entry.reject(createAbortError())
      }
      const cleanup = () => {
        signal?.removeEventListener('abort', onAbort)
      }
      if (signal) {
        signal.addEventListener('abort', onAbort, { once: true })
      }
      pending.set(id, { resolve, reject, onProgress, cleanup, onWasmTrace: options?.onWasmTrace })
      try {
        worker.postMessage({ id, kind: 'solve', payload: req, wasmHref, captureWasm: Boolean(options?.onWasmTrace) } satisfies CfrWorkerRequest)
      } catch (cause) {
        reject(new WorkerTransportError('Failed to send CFR request', { cause }))
      }
    })
  } catch (err) {
    takePending(id)
    if (signal?.aborted) throw createAbortError()
    if (err instanceof WorkerTransportError) return solveLocally()
    throw err
  }
}

export async function runRangeBuilderGrade(
  userProbs: Record<string, Record<string, number>>,
  gtoMatrix: Record<string, { probs: Record<string, number> }>,
  difficulty: 'easy' | 'medium' | 'hard' = 'medium',
) {
  const worker = getWorker()
  if (!worker) {
    return gradeRangeBuilderGrid(userProbs, gtoMatrix, difficulty)
  }
  const id = `rb-${++seq}`
  try {
    return await new Promise<ReturnType<typeof gradeRangeBuilderGrid>>((resolve, reject) => {
      pending.set(id, { resolve, reject })
      worker.postMessage({ id, kind: 'grade-range', payload: { userProbs, gtoMatrix, difficulty } })
    })
  } catch {
    takePending(id)
    return gradeRangeBuilderGrid(userProbs, gtoMatrix, difficulty)
  }
}

export async function runLivePreflopSolve(
  plan: LivePreflopPlan,
  onProgress: (percent: number) => void,
  signal: AbortSignal,
  onSamplingProgress: (progress: LivePreflopProgress) => void,
): Promise<LivePreflopOutcome> {
  if (signal.aborted) throw createAbortError()
  if (typeof Worker === 'undefined' || typeof WebAssembly === 'undefined') return { kind: 'unavailable' }
  let worker: Worker
  try {
    // Each solve owns its Worker so cancellation interrupts a synchronous WASM call.
    worker = new Worker(resolveWorkerHref(), { type: 'module' })
  } catch {
    return { kind: 'unavailable' }
  }
  return new Promise((resolve, reject) => {
    const close = () => {
      signal.removeEventListener('abort', abort)
      worker.terminate()
    }
    const abort = () => {
      close()
      reject(createAbortError())
    }
    const finish = (outcome: LivePreflopOutcome) => {
      close()
      resolve(outcome)
    }
    signal.addEventListener('abort', abort, { once: true })
    worker.onmessage = ({ data }) => {
      if (data.id !== 'live-preflop') return
      if (data.type === 'progress') {
        onProgress(data.progress)
      } else if (data.type === 'sampling-progress') {
        onSamplingProgress(data.progress)
      } else if (data.type === 'done') {
        if (data.ok) finish(data.result)
        else {
          close()
          reject(new Error(data.error))
        }
      }
    }
    worker.onerror = () => finish({ kind: 'unavailable' })
    worker.onmessageerror = () => finish({ kind: 'unavailable' })
    try {
      const request: CfrWorkerRequest = { id: 'live-preflop', kind: 'sample-preflop', plan, wasmHref: resolveGtoWasmUrl() }
      worker.postMessage(request)
    } catch {
      finish({ kind: 'unavailable' })
    }
  })
}

export async function runFullTreeSolve(plan: FullTreePlan, signal: AbortSignal, onProgress?: (percent: number) => void,
  onWasmTrace?: WasmTraceReceiver): Promise<FullTreeResult> {
  if (signal.aborted) throw createAbortError()
  if (typeof window === 'undefined') {
    const wasm = await preloadGtoWasm()
    signal.throwIfAborted()
    return solveFullTree(plan, wasm, onProgress, onWasmTrace)
  }
  if (typeof Worker === 'undefined' || typeof WebAssembly === 'undefined') throw new Error('浏览器无法启动全树求解器。')
  const worker = new Worker(resolveWorkerHref(), { type: 'module' })
  return new Promise((resolve, reject) => {
    const close = () => {
      signal.removeEventListener('abort', abort)
      worker.terminate()
    }
    const abort = () => {
      close()
      reject(createAbortError())
    }
    const fail = (message: string) => {
      close()
      reject(new Error(message))
    }
    signal.addEventListener('abort', abort, { once: true })
    worker.onmessage = ({ data }) => {
      if (data.id !== 'full-tree' || signal.aborted) return
      if (data.type === 'progress') {
        onProgress?.(data.progress)
        return
      }
      if (data.type !== 'done') return
      if (data.wasmTrace) onWasmTrace?.(data.wasmTrace)
      if (data.ok) {
        close()
        resolve(data.result as FullTreeResult)
      } else fail(data.error)
    }
    worker.onerror = () => fail('全树求解 Worker 执行失败。')
    worker.onmessageerror = () => fail('无法读取全树求解结果。')
    try {
      const request: CfrWorkerRequest = {
        id: 'full-tree', kind: 'full-tree', plan, wasmHref: resolveGtoWasmUrl(), captureWasm: Boolean(onWasmTrace),
      }
      worker.postMessage(request)
    } catch (error) {
      fail(error instanceof Error ? error.message : String(error))
    }
  })
}
