import type { equity, icm } from '../data/public/poker.js'
import type { solveTree } from '../data/reference/river.js'
import type { solveTurn } from '../data/reference/turn.js'
import type { turnPosterior } from '../data/reference/turn-posterior.js'

type SolverInput = Record<string, unknown>

export interface SolverService {
  versions(): { treeSolver: string; turnSolver: string }
  solveTree(input: SolverInput): ReturnType<typeof solveTree> & { cacheHit: boolean }
  solveTurn(input: SolverInput): ReturnType<typeof solveTurn> & { cacheHit: boolean }
  turnPosterior(input: SolverInput): ReturnType<typeof turnPosterior>
  equity(input: SolverInput): ReturnType<typeof equity>
  icm(input: SolverInput): { awards: ReturnType<typeof icm> }
}
