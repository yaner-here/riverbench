import type { SpotSolutionModel } from '../../../../data/public/spot-solution.ts'
import type { BrowserSolveRequest } from '../../../../data/public/solver-client.ts'
import type { FullTreePlan, StudySeatRanges } from '../../../../data/public/full-tree.ts'
import { resolveGtoWasmUrl, type WasmSolveTrace } from '../../../../data/public/wasm-solver.ts'
import type { GtoSpotQuery } from '../../../../data/public/gto-library-types.ts'
import type { StudySolverSettings, StudyStreet } from '../solver/settings.ts'

export type StudyWasmRun = {
  phase: 'range-conditioning' | 'solve'
  workerInput: BrowserSolveRequest | Omit<FullTreePlan, 'model' | 'trace'>
  seatRanges?: StudySeatRanges
  wasm: WasmSolveTrace
}

export function formatStudySpotExport(
  spot: Required<Omit<GtoSpotQuery, 'modelId'>> & {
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
  provenance?: SpotSolutionModel['solverProvenance'],
) {
  return JSON.stringify({
    schemaVersion: 1,
    exportedAt: new Date().toISOString(),
    spot,
    solver: {
      status: failure ? 'failed' : runs.length ? 'completed' : 'no-wasm-run',
      settings,
      provenance,
      wasmUrl: resolveGtoWasmUrl(),
      runs,
      error: failure,
    },
  }, null, 2)
}
