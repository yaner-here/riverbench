import { prepareFullTreePlan } from '../../app/services/implementations/full-tree-plan.ts'
import { openGtoLibrarySqlite, type GtoDb } from '../../app/data/storage/drizzle/connection.ts'
import { gtoModelSolutions } from '../../app/data/storage/drizzle/gto-schema.ts'
import { gtoSolver, prepareTableSolve, type GtoSolverRequest } from '../../app/data/public/gto-solver.ts'
import type { GtoSpotPayload } from '../../app/data/public/gto-library-types.ts'

/** Offline publisher. Readers only ever see a complete solution for a model digest. */
export async function cacheGtoSolution(db: GtoDb, request: GtoSolverRequest) {
  if (request.continuation) throw new Error('Expected a root request')
  const spot = await gtoSolver.solve({ ...request, policy: 'bypass' }, { localPlan: prepareFullTreePlan })
  const id = spot.solverProvenance!.solutionId
  const { solverCursor, solverProvenance, solvedInBrowser, browserSolveRequest, browserConvergence, ...values } = spot
  const payload: GtoSpotPayload = { ...values, modelId: id,
    solverSource: 'native_cfr', strategyTree: solverCursor?.tree, convergence: browserConvergence, historyTrail: [] }
  const payloadZstd = Buffer.from(Bun.zstdCompressSync(new TextEncoder().encode(JSON.stringify(payload))))
  await db.insert(gtoModelSolutions).values({ modelId: id, payloadZstd })
    .onConflictDoUpdate({ target: gtoModelSolutions.modelId, set: { payloadZstd } })
  return id
}

export async function publishSolutionFile() {
  const [file, database] = Bun.argv.slice(2)
  if (!file || !database) throw new Error('Usage: bun scripts/gto/cache-solution.ts REQUEST.json DATABASE.sqlite')
  const input = await Bun.file(file).json() as GtoSolverRequest | {
    location: GtoSolverRequest['location']
    options?: Omit<Parameters<typeof prepareTableSolve>[1], 'policy'>
  }
  const request = 'model' in input ? input : prepareTableSolve(input.location, { ...input.options, policy: 'bypass' })
  const { db, sqlite } = openGtoLibrarySqlite(database, { readonly: false })
  try { console.log(await cacheGtoSolution(db, request)) } finally { sqlite.close() }
}

if (import.meta.main) await publishSolutionFile()
