import { expect, test, spyOn } from 'bun:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createAppRouter } from '../../../app/router.ts'
import { openGtoLibrarySqlite } from '../../../app/data/storage/drizzle/connection.ts'
import { createDrizzleStorageContext } from '../../../app/data/storage/index.ts'
import { gtoSolver, prepareTableSolve, gtoModelId } from '../../../app/data/public/gto-solver.ts'
import { resolveTrainerSpotSolution, lookupHandStrategy } from '../../../app/features/practice/public/trainer/engine.ts'
import { cacheGtoSolution } from '../../../scripts/gto/cache-solution.ts'

const base = { depth: '100', flopActions: '', turnActions: '', riverActions: '', historySpot: 0 }
const cash = 'Cash6mGeneral_6mNL50R50'
const cases: [string, string, string, Record<string, string>][] = [
  [cash, 'F-F-F', '', { BTN: 'AsAd', SB: 'KsKd', BB: 'QsQd' }],
  [cash, 'F-F-F-R2.5-C-C', 'Th4dAh', { BTN: 'AsAd', SB: 'KsKd', BB: 'QsQd' }],
  ['PLO4Cash6m500zSimpleAI', 'F-F-F-R2.5-F-C', 'Th4dAh', { BTN: 'AsAdJsJd', BB: 'KhKsQsQd' }],
  ['PLO5Cash6m500zSimpleAI', 'F-F-F-R2.5-F-C', 'Th4dAh', { BTN: 'AsAdJsJd7c', BB: 'KhKsQsQd9h' }],
  ['PLO4Cash6m500zSimpleAI', 'F-F-F', '', { BTN: 'AsAdJsJd', SB: '2s2h3s3h', BB: 'KhKsQsQd' }],
  ['PLO5Cash6m500zSimpleAI', 'F-F-F', '', { BTN: 'AsAdJsJd7c', SB: '2s2h3s3h4c', BB: 'KhKsQsQd9h' }],
  [cash, '', '', { UTG: 'AcAd', HJ: 'KcKd', CO: 'QcQd', BTN: 'JcJd', SB: 'TcTd', BB: '9c9d' }],
]
for (const [gametype, preflopActions, board, ranges] of cases) {
  test(`${gametype} ${board || 'preflop'} (${Object.keys(ranges).length} seats) shares WASM and published SQLite strategy across Study and Trainer`, async () => {
    const dir = mkdtempSync(join(tmpdir(), 'rb-table-'))
    const path = join(dir, 'gto.sqlite')
    const location = { ...base, gametype, preflopActions, board }
    const budget = { iterations: 4 }
    const req = prepareTableSolve(location, { policy: 'bypass', seatRanges: ranges, budget })
    const writer = openGtoLibrarySqlite(path, { readonly: false })
    let id: string
    try { id = await cacheGtoSolution(writer.db, req) } finally { writer.sqlite.close() }
    const storage = createDrizzleStorageContext({ workbenchDbPath: join(dir, 'practice.sqlite'), gtoDbPath: path, readonlyGto: true })
    const router = createAppRouter({ storage })
    const fetchSpy = spyOn(globalThis, 'fetch').mockImplementation(Object.assign((url: RequestInfo | URL, init?: RequestInit) =>
      router.fetch(new Request(new URL(String(url), 'http://localhost'), init)), { preconnect: fetch.preconnect }))
    try {
      const ask = { ...location, stackBb: 100, potBb: 7.5, actorPos: req.model.actorPos!, villainPos: req.model.villainPos!,
        heroRelPos: 'OOP' as const, potType: 'SRP', seatRanges: ranges, budget }
      const cached = await resolveTrainerSpotSolution({ ...ask, cachePolicy: 'only' })
      expect(cached.spot.solverProvenance).toEqual({ source: 'database', solutionId: id, match: 'model' })
      expect(fetchSpy).toHaveBeenCalledTimes(1)
      const live = await resolveTrainerSpotSolution({ ...ask, cachePolicy: 'bypass' })
      expect(live.spot.solverProvenance?.solutionId).toBe(id)
      expect(live.sourceMode).toBe('browser-cfr')
      const study = await gtoSolver.solve({ ...req, policy: 'prefer' })
      const actorHand = (ranges as Record<string, string>)[ask.actorPos]!.match(/../g)!
      const solved = lookupHandStrategy(live.spot, actorHand)
      expect(solved.source).not.toBe('unavailable')
      expect(solved.probs).toEqual(lookupHandStrategy(cached.spot, actorHand).probs)
      expect(solved.actionEvs).toEqual(lookupHandStrategy(study, actorHand).actionEvs)
      expect(Object.keys(solved.actionEvs).length).toBe(study.actions.length)
      expect(study.actions).toEqual(live.spot.actions)
      expect(cached.spot.fullTreeEvidence).toEqual(study.fullTreeEvidence)
      const changed = prepareTableSolve(location, { policy: 'only', seatRanges: { ...ranges, BB: '*' }, budget })
      expect(await gtoModelId(changed)).not.toBe(id)
      await expect(gtoSolver.solve(changed)).rejects.toThrow('缓存')
    } finally { fetchSpy.mockRestore(); storage.close(); rmSync(dir, { recursive: true, force: true }) }
  }, 30000)
}
