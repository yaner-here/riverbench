import * as s from 'remix/data-schema'
import { createController } from 'remix/router'

import type { AppContext } from '../../router.ts'
import { routes } from '../../routes.ts'
import type { SolverService } from '../../services/solver.ts'
import { json } from '../workbench-api/request.ts'

const jsonObjectSchema = s.record(s.string(), s.any())

function jsonAction(run: (body: Record<string, unknown>) => unknown) {
  return async (context: AppContext) => {
    try {
      const raw: unknown = await context.request.json()
      const parsed = s.parseSafe(jsonObjectSchema, raw)
      if (!parsed.success) throw Error('需要 JSON 对象。')
      return json(run(parsed.value))
    } catch (error) {
      return json({ error: error instanceof Error ? error.message : '请求失败。' }, 400)
    }
  }
}

export function createSolverController(service: SolverService) {
  return createController(routes.api, {
    actions: {
      health() {
        return json({ ok: true, ...service.versions(), local: true })
      },
      solveTree: jsonAction((body) => service.solveTree(body)),
      solveTurn: jsonAction((body) => service.solveTurn(body)),
      turnPosterior: jsonAction((body) => service.turnPosterior(body)),
      equity: jsonAction((body) => service.equity(body)),
      icm: jsonAction((body) => service.icm(body)),
    },
  })
}
