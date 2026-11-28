import { equity, icm } from '../../data/public/poker.js'
import { normalizeTree, solveTree, version as treeVersion } from '../../data/reference/river.js'
import { normalizeTurn, solveTurn, version as turnVersion } from '../../data/reference/turn.js'
import { turnPosterior } from '../../data/reference/turn-posterior.js'
import type { SolveCache } from '../../data/solve-cache.ts'
import type { SolverService } from '../solver.ts'

const withCacheStatus = <Result extends object>({ result, cacheHit }: { result: Result; cacheHit: boolean }) => ({
  ...result,
  cacheHit,
})

export function createSolverService(cache: SolveCache): SolverService {
  return {
    versions: () => ({ treeSolver: treeVersion, turnSolver: turnVersion }),
    solveTree: (input) => withCacheStatus(cache(treeVersion, normalizeTree(input), solveTree)),
    solveTurn: (input) => withCacheStatus(cache(turnVersion, normalizeTurn(input), solveTurn)),
    turnPosterior(input) {
      const { result } = cache(turnVersion, normalizeTurn(input.config), solveTurn)
      const request = { limit: input.limit as number, oop: input.oop, ip: input.ip, pair: input.pair, sample: input.sample }
      return turnPosterior(result, input.nodeId, request)
    },
    equity: (input) => equity(input as Parameters<typeof equity>[0]),
    icm: (input) => ({ awards: icm(input as Parameters<typeof icm>[0]) }),
  }
}
