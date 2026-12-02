import type { BrowserSolveRequest } from '../../../data/public/solver-client.ts'
import type { FullTreePlan } from '../../../data/public/full-tree.ts'
import { resolveGtoWasmUrl, type WasmSolveTrace } from '../../../data/public/wasm-solver.ts'
import type { GtoSpotQuery } from '../../../data/public/gto-library-types.ts'
import type { StudySolverSettings, StudyStreet } from './study-solver-settings.ts'

export type StudyWasmRun = {
  phase: 'range-conditioning' | 'solve'
  workerInput: BrowserSolveRequest | Omit<FullTreePlan, 'model' | 'trace'>
  wasm: WasmSolveTrace
}

export function downloadStudySpot(
  spot: Required<GtoSpotQuery> & {
    playersCount: number
    street: StudyStreet
    actorPos: string | null
    villainPos: string
    potBb: number
    facingBetBb: number
    stacksBb: Readonly<Record<string, number>>
    activeSeats: readonly string[]
  },
  settings: StudySolverSettings[StudyStreet],
  runs: readonly StudyWasmRun[],
  failure?: string,
) {
  const exportedAt = new Date().toISOString()
  const payload = {
    schemaVersion: 1,
    exportedAt,
    spot,
    solver: {
      status: failure ? 'failed' : runs.length ? 'completed' : 'no-wasm-run',
      settings,
      wasmUrl: resolveGtoWasmUrl(),
      runs,
      error: failure,
    },
  }
  const url = URL.createObjectURL(new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' }))
  const link = document.createElement('a')
  link.href = url
  link.download = `riverbench-study-${spot.street}-${spot.board || 'no-board'}-${exportedAt.replaceAll(':', '-')}.json`
  document.body.append(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
