import { openGtoLibrarySqlite, type GtoDb } from '../../app/data/storage/drizzle/connection.ts'
import { gtoModelSolutions } from '../../app/data/storage/drizzle/gto-schema.ts'
import { gtoSolver, type GtoSolverRequest } from '../../app/data/public/gto-solver.ts'
import type { GtoSpotPayload } from '../../app/data/public/gto-library-types.ts'

/** Offline publisher. Readers only ever see a complete solution for a model digest. */
export async function cachePostflopSolution(db: GtoDb, request: GtoSolverRequest) {
  if (request.continuation || request.fullTree || !request.model.board) throw new Error('Expected a compact postflop root request')
  const spot = await gtoSolver.solve({ ...request, policy: 'bypass' })
  const cursor = spot.solverCursor!
  const { solverCursor, solverProvenance, solvedInBrowser, browserSolveRequest, browserConvergence, ...values } = spot
  const payload: GtoSpotPayload = { ...values, modelId: cursor.solutionId,
    solverSource: 'native_cfr', strategyTree: cursor.tree, convergence: browserConvergence, historyTrail: [] }
  const payloadZstd = Buffer.from(Bun.zstdCompressSync(new TextEncoder().encode(JSON.stringify(payload))))
  await db.insert(gtoModelSolutions).values({ modelId: cursor.solutionId, payloadZstd })
    .onConflictDoUpdate({ target: gtoModelSolutions.modelId, set: { payloadZstd } })
  return cursor.solutionId
}

if (import.meta.main) {
  const [file, database] = Bun.argv.slice(2)
  if (!file || !database) throw new Error('Usage: bun scripts/gto/cache-postflop.ts REQUEST.json DATABASE.sqlite')
  const request = await Bun.file(file).json() as GtoSolverRequest
  const { db, sqlite } = openGtoLibrarySqlite(database, { readonly: false })
  try { console.log(await cachePostflopSolution(db, request)) } finally { sqlite.close() }
}
