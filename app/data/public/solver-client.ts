import {
  solveCustomSpotInBrowser,
  gradeRangeBuilderGrid,
  type BrowserSolveRequest,
  type BrowserSolveResult,
} from './browser-cfr.ts'

export type { BrowserSolveRequest, BrowserSolveResult }

type PendingTask = {
  resolve: (value: any) => void
  reject: (err: Error) => void
  onProgress?: (pct: number) => void
}

let sharedWorker: Worker | null = null
let seq = 0
const pending = new Map<string, PendingTask>()

function resolveWorkerHref(): string {
  if (typeof document !== 'undefined') {
    const meta = document.querySelector('meta[name="rw-cfr-worker"]')?.getAttribute('content')
    if (meta) return meta
  }
  return '/assets/app/data/public/cfr-worker.ts'
}

function failAllPending(reason: string) {
  for (const [id, entry] of pending.entries()) {
    pending.delete(id)
    entry.reject(new Error(reason))
  }
}

function getWorker(): Worker | null {
  if (typeof Worker === 'undefined') return null
  if (sharedWorker) return sharedWorker
  try {
    sharedWorker = new Worker(resolveWorkerHref(), { type: 'module' })
    sharedWorker.onmessage = (event) => {
      const msg = event.data as
        | { id: string; type: 'progress'; progress: number }
        | { id: string; type: 'done'; ok: true; result: unknown }
        | { id: string; type: 'done'; ok: false; error: string }
      const entry = pending.get(msg.id)
      if (!entry) return
      if (msg.type === 'progress') {
        entry.onProgress?.(msg.progress)
        return
      }
      pending.delete(msg.id)
      if (msg.ok) entry.resolve(msg.result)
      else entry.reject(new Error(msg.error))
    }
    sharedWorker.onerror = () => {
      sharedWorker = null
      failAllPending('CFR worker failed to load or execute')
    }
    sharedWorker.onmessageerror = () => {
      sharedWorker = null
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
): Promise<BrowserSolveResult> {
  const worker = getWorker()
  if (!worker) {
    return solveCustomSpotInBrowser(req, onProgress)
  }
  const id = `cfr-${++seq}`
  try {
    return await new Promise<BrowserSolveResult>((resolve, reject) => {
      pending.set(id, { resolve, reject, onProgress })
      worker.postMessage({ id, kind: 'solve', payload: req })
    })
  } catch {
    return solveCustomSpotInBrowser(req, onProgress)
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
    return gradeRangeBuilderGrid(userProbs, gtoMatrix, difficulty)
  }
}
