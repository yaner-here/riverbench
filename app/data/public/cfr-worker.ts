/// <reference lib="webworker" />
import {
  solveCustomSpotInBrowser,
  gradeRangeBuilderGrid,
  type BrowserSolveRequest,
} from './browser-cfr.ts'

export type CfrWorkerRequest =
  | { id: string; kind: 'solve'; payload: BrowserSolveRequest }
  | {
      id: string
      kind: 'grade-range'
      payload: {
        userProbs: Record<string, Record<string, number>>
        gtoMatrix: Record<string, { probs: Record<string, number> }>
        difficulty: 'easy' | 'medium' | 'hard'
      }
    }

self.onmessage = (event: MessageEvent<CfrWorkerRequest>) => {
  const msg = event.data
  try {
    if (msg.kind === 'solve') {
      const result = solveCustomSpotInBrowser(msg.payload, (progress) => {
        self.postMessage({ id: msg.id, type: 'progress', progress })
      })
      self.postMessage({ id: msg.id, type: 'done', ok: true, result })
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
    self.postMessage({
      id: reqId,
      type: 'done',
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    })
  }
}
