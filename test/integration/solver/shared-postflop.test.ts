import { expect, test, spyOn } from 'bun:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createAppRouter } from '../../../app/router.ts'
import { openGtoLibrarySqlite } from '../../../app/data/storage/drizzle/connection.ts'
import { createDrizzleStorageContext } from '../../../app/data/storage/index.ts'
import { advanceGtoSolution, gtoSolver, preparePostflopModel, type GtoSolverRequest } from '../../../app/data/public/gto-solver.ts'
import { resolveTrainerSpotSolution } from '../../../app/features/practice/public/trainer/engine.ts'
import { cachePostflopSolution } from '../../../scripts/gto/cache-postflop.ts'

const location = { gametype: 'Cash6mGeneral_6mNL50R50', depth: '100', preflopActions: 'F-F-F-R2.5-F-C',
  flopActions: 'B33-R6.8', turnActions: '', riverActions: '', historySpot: 2, board: 'Th4dAh' }
const ranges = { BB: '6s5s,4c4h', BTN: 'KsJs,AsQh,KhJh' }
const model = preparePostflopModel(location, { board: location.board, actor: 'OOP', actorPos: 'BB', villainPos: 'BTN',
  pot: 9.1, displayPotBb: 14.1, stack: 95.7, facingBetBb: 5, oopRange: '*', ipRange: '*',
  iterations: 180, betSizes: [33, 75, 125] }, ranges)
const request: GtoSolverRequest = { location, model, policy: 'bypass', requireActionEvs: true, acceptPublishedProfile: false }

test('6s5s uses the same strategy through WASM, SQLite, the HTTP API and Trainer, then follows the priced response', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'rb-model-'))
  const path = join(dir, 'gto.sqlite')
  const writer = openGtoLibrarySqlite(path, { readonly: false })
  try {
    const first = await cachePostflopSolution(writer.db, request)
    const alternate = { ...request, model: { ...model, ipRange: 'KsJs' } }
    const second = await cachePostflopSolution(writer.db, alternate)
    expect(first).not.toBe(second)
    expect(await cachePostflopSolution(writer.db, alternate)).toBe(second)
    expect(writer.sqlite.query('select count(*) as n from gto_model_solutions').get()).toEqual({ n: 2 })
  } finally { writer.sqlite.close() }
  const storage = createDrizzleStorageContext({ workbenchDbPath: join(dir, 'workbench.sqlite'), gtoDbPath: path, readonlyGto: true })
  const app = createAppRouter({ storage })
  const fetchSpy = spyOn(globalThis, 'fetch').mockImplementation(Object.assign(async (url: RequestInfo | URL, init?: RequestInit) =>
    app.fetch(new Request(new URL(String(url), 'http://localhost'), init)), { preconnect: fetch.preconnect }))
  try {
    const wasm = await gtoSolver.solve(request)
    const api = await gtoSolver.solve({ ...request, policy: 'only' })
    const trainerRequest = { ...location, actorPos: 'BB', villainPos: 'BTN', heroRelPos: 'OOP' as const,
      heroRange: ranges.BB, villainRange: ranges.BTN, potBb: 14.1, stackBb: 95.7, committedBb: 1.8,
      isFacingBet: true, facingBetBb: 5, potType: 'SRP' }
    const trainer = await resolveTrainerSpotSolution(trainerRequest)
    expect(trainer.sourceMode).toBe('precomputed')
    const trainerWasm = await resolveTrainerSpotSolution({ ...trainerRequest, postflopCachePolicy: 'bypass' })
    expect(trainerWasm.sourceMode).toBe('browser-cfr')
    for (const spot of [api, trainer.spot, trainerWasm.spot]) {
      const hand = spot.combos.find(row => row.combo === '6s5s')!
      const reference = wasm.combos.find(row => row.combo === '6s5s')!
      expect(hand.probs).toEqual(reference.probs)
      expect(hand.actionEvs).toEqual(reference.actionEvs)
      expect(spot.actions).toEqual(wasm.actions)
    }
    await expect(gtoSolver.solve({ ...request, policy: 'only', model: { ...model, ipRange: 'AsQh' } })).rejects.toThrow('缓存')
    const raise = wasm.actions.find(action => action.kind === 'raise' && action.sizeBb === 11.8)!
    expect(raise).toBeDefined()
    for (const origin of [wasm, api]) {
      const cursor = advanceGtoSolution(origin, raise)!
      expect(cursor.ranges.BB).not.toBe(ranges.BB)
      const nextLocation = { ...location, flopActions: 'B33-R6.8-R11.8', historySpot: 3 }
      const next = preparePostflopModel(nextLocation, { ...model, actor: 'IP', actorPos: 'BTN', villainPos: 'BB',
        facingBetBb: 5 }, cursor.ranges)
      const calls = fetchSpy.mock.calls.length
      const child = await gtoSolver.solve({ ...request, model: next, location: nextLocation, continuation: cursor,
        policy: origin === api ? 'only' : 'prefer' })
      expect(fetchSpy.mock.calls.length).toBe(calls)
      expect(child.solverProvenance?.match).toBe('subtree')
      expect(child.solverCursor?.solutionId).toBe(cursor.solutionId)
      const row = cursor.tree!.strategy.find(row => row.information_set === '39,47,|' + cursor.history)!
      const actual = child.combos.find(combo => combo.combo === 'KsJs')!
      expect(child.actions.some(action => action.kind === 'raise')).toBe(true)
      for (const [i, action] of child.actions.entries()) {
        expect(actual.probs[action.code]).toBeCloseTo(row.probabilities[i]!, 4)
        expect(actual.actionEvs[action.code]).toBeCloseTo((row.action_evs[i]! + next.bettingNode!.seats[1]!.committed) / 1000, 2)
      }
      const called = advanceGtoSolution(child, child.actions.find(action => action.kind === 'call')!)!
      const turnLocation = { ...nextLocation, board: location.board + '2c', flopActions: nextLocation.flopActions + '-C', historySpot: 4 }
      const turn = await gtoSolver.solve({ ...request, location: turnLocation, continuation: called,
        model: preparePostflopModel(turnLocation, { ...model, facingBetBb: 0 }, ranges) })
      expect(turn.solverProvenance).toMatchObject({ source: 'wasm', match: 'resolve', parentId: called.solutionId })
      expect(turn.solverCursor!.ranges).toEqual(called.ranges)
      expect(turn.solverCursor!.solutionId).not.toBe(called.solutionId)
      const again = child.actions.find(action => action.kind === 'raise')!
      const last = advanceGtoSolution(child, again)!
      const endLocation = { ...nextLocation, flopActions: nextLocation.flopActions + '-R' + again.sizeBb, historySpot: 4 }
      const end = await gtoSolver.solve({ ...request, policy: 'prefer', location: endLocation, continuation: last,
        model: preparePostflopModel(endLocation, { ...model, facingBetBb: again.sizeBb! - 11.8 }, last.ranges) })
      expect(end.solverProvenance?.match).toBe('subtree')
      expect(end.actions.map(action => action.kind)).toEqual(['fold', 'call'])
    }
  } finally { fetchSpy.mockRestore(); storage.close(); rmSync(dir, { recursive: true, force: true }) }
})

test('screenshot ranges retain a playable raise response and converge toward folding 6s5s', async () => {
  // Freeze the original Trainer priors so future changes to default ranges cannot hide a regression.
  const original = { ...location, gametype: 'Cash6mSimple_6mNL50R50' }
  const originalRanges = {
    BB: 'AA:0.05,KK:0.05,QQ:0.05,AKs:0.05,AKo:0.05,JJ,TT,99,88,77,66,55,44,33,22,AQs,AJs,ATs,A9s,A8s,A7s,A6s,A5s,A4s,A3s,A2s,KQs,KJs,KTs,K9s,K8s,QJs,QTs,Q9s,JTs,J9s,T9s,T8s,98s,87s,76s,65s,54s,AQo,AJo,ATo,KQo,KJo,QJo,JTo',
    BTN: 'AA,KK,QQ,JJ,TT,99,88,77,66,55,44,33,22,AKs,AQs,AJs,ATs,A9s,A8s,A7s,A6s,A5s,A4s,A3s,A2s,KQs,KJs,KTs,K9s,QJs,QTs,Q9s,JTs,J9s,T9s,98s,87s,76s,65s,54s,AKo,AQo,AJo,ATo,KQo,KJo,QJo',
  }
  const snapshot = { ...model, rake: undefined, iterationBudget: 256 }
  const solved = await gtoSolver.solve({ ...request, location: original,
    model: preparePostflopModel(original, snapshot, originalRanges) })
  expect(solved.rangeCoverage).toMatchObject({ heroInput: 244, villainInput: 228 })
  expect(solved.rangeCoverage!.villainSolved).toBeGreaterThan(6)
  expect(solved.combos.find(row => row.combo === '6s5s')!.probs.F).toBeGreaterThan(0.99)
  expect(solved.browserConvergence!.nashConvBb).toBeLessThan(0.02)
})
