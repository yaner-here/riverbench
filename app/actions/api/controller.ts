import * as s from 'remix/data-schema'
import { createController } from 'remix/router'

import { analyzeHistory, analyzerSample } from '../../data/analyzer.js'
import {
  flopSampleVersion,
  requireFixedFlopSample,
  solveFlopStudySample,
} from '../../data/flop-study-sample.js'
import { equity, icm } from '../../data/public/poker.js'
import type { SolveCache } from '../../data/solve-cache.ts'
import { normalize, solve, version } from '../../data/solver.js'
import {
  normalizeTree,
  solveTree,
  version as treeVersion,
} from '../../data/solver-tree.js'
import {
  normalizeTurn,
  solveTurn,
  version as turnVersion,
} from '../../data/solver-turn.js'
import { studyStreet } from '../../data/street.js'
import { turnPosterior } from '../../data/turn-posterior.js'
import { SolveCacheKey } from '../../middleware/solve-cache.ts'
import type { AppContext } from '../../router.ts'
import { routes } from '../../routes.ts'

const jsonObjectSchema = s.record(s.string(), s.any())
type JsonObject = Record<string, any>

function json(body: unknown, status = 200) {
  return Response.json(body, {
    status,
    headers: { 'Cache-Control': 'no-store' },
  })
}

function jsonAction(run: (body: JsonObject, cached: SolveCache) => unknown) {
  return async (context: AppContext) => {
    try {
      const raw: unknown = await context.request.json()
      const parsed = s.parseSafe(jsonObjectSchema, raw)
      if (!parsed.success) throw Error('需要 JSON 对象。')
      const cached = context.get(SolveCacheKey)
      return json(run(parsed.value as JsonObject, cached))
    } catch (error) {
      return json({ error: error instanceof Error ? error.message : '请求失败。' }, 400)
    }
  }
}

const reply = <R extends object>(r: { result: R; cacheHit: boolean }) => ({
  ...r.result,
  cacheHit: r.cacheHit,
})

export default createController(routes.api, {
  actions: {
    health() {
      return json({
        ok: true,
        solver: version,
        treeSolver: treeVersion,
        turnSolver: turnVersion,
        local: true,
      })
    },
    analyzerSample() {
      return json(analyzerSample)
    },
    solve: jsonAction((v, cached) => reply(cached(version, normalize(v), solve))),
    solveTree: jsonAction((v, cached) => reply(cached(treeVersion, normalizeTree(v), solveTree))),
    solveTurn: jsonAction((v, cached) => reply(cached(turnVersion, normalizeTurn(v), solveTurn))),
    solveFlopSample: jsonAction((v, cached) =>
      reply(cached(flopSampleVersion, requireFixedFlopSample(v), solveFlopStudySample)),
    ),
    turnPosterior: jsonAction((v, cached) => {
      const { result } = cached(turnVersion, normalizeTurn(v.config), solveTurn)
      const request = { limit: v.limit, oop: v.oop, ip: v.ip, pair: v.pair, sample: v.sample }
      return turnPosterior(result, v.nodeId, request)
    }),
    study: jsonAction((v) => studyStreet(v)),
    analyze: jsonAction((v) => analyzeHistory(v)),
    equity: jsonAction((v) => equity(v as Parameters<typeof equity>[0])),
    icm: jsonAction((v) => ({ awards: icm(v as Parameters<typeof icm>[0]) })),
  },
})
