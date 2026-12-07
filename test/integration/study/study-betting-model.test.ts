import { expect, test } from 'bun:test'
import { buildActionRailNodes } from '../../../app/features/study/public/spot/action-rail-model.ts'
import { replayTrainerPostflopAction } from '../../../app/features/practice/public/trainer/engine/betting.ts'
import { createStudySpotPreview } from '../../../app/data/public/spot-preview.ts'
import { prepareFullTreePlan } from '../../../app/services/implementations/full-tree-plan.ts'
import { simulateHandProgression, headsUpBettingNode } from '../../../app/data/public/hand-progression.ts'
import { cards, score, parseRange } from '../../../app/data/public/poker.js'
import { holdemPercentiles } from '../../../app/data/public/study-range-conditioning.ts'
import { studyHoldemSeatRanges } from '../../../app/features/study/public/ranges/range-overview.tsx'
import { analyzeStreetActions, ensureClosedNonFoldStreet } from '../../../app/data/public/hand-progression.ts'
import { prepareTableSolve } from '../../../app/data/public/gto-solver.ts'
import { computePreflopFallbackSpot } from '../../../app/data/public/preflop-spot.ts'
import { solveCustomSpotAsync } from '../../../app/data/public/browser-cfr.ts'
import { solveFullTree } from '../../../app/data/public/full-tree.ts'
import { getGtoWasmSync, nativeCardToJs } from '../../../app/data/public/wasm-solver.ts'
import { parseStudySearchParams } from '../../../app/features/study/public/url.ts'
import { parseStudySolverSettings, studyLiveMethod } from '../../../app/features/study/public/solver/settings.ts'
import { PROFILE_SPECS_LIST } from '../../../app/data/gto/profile-specs.ts'

const headsUp = { gametype: 'Cash6mGeneral_6mNL100R100', depth: '100', preflopActions: 'F-F-F-R2.25-F-C',
  board: 'Tc9cJc7s4h', flopActions: 'X-X', turnActions: 'X-X', riverActions: 'B33-R6' }

for (const precisionMode of ['fast', 'exact'] as const) {
  test(precisionMode + ' preserves posted chips, folded SB, minimum increment and raise-to after a reraise', async () => {
    const state = simulateHandProgression(headsUp)
    const node = headsUpBettingNode(state)!
    expect(node).toEqual({ price: 6000, increment: 4400, raises: 2, deadPot: 500, seats: [
      { behind: 96150, committed: 3850, street: 1600, dead: 0, lastActed: 1600 },
      { behind: 91750, committed: 8250, street: 6000, dead: 0, lastActed: 6000 },
    ] })
    let model = ''
    const result = await solveCustomSpotAsync({ board: headsUp.board, stack: 97.75, pot: 8.4,
      bettingNode: node, actor: 'OOP', oopRange: 'AsAh', ipRange: 'KsKh', precisionMode, iterationBudget: 2,
    }, undefined, undefined, trace => { model = trace.input.model })
    expect(model).toContain('state 0 0 0 1000 6000 4400 500 1 1 2')
    expect(model).toContain('seat 96150 3850 1600 0 0 1600 1')
    expect(result.actions.map(a => a.code)).toContain('R10.4')
    for (const a of result.actions) expect(simulateHandProgression({
      ...headsUp, riverActions: headsUp.riverActions + '-' + a.code,
    }).river.invalidAction).toBeUndefined()
  })
}

test('monotone flop range likelihood distinguishes nut, king-high and absent flush draws', () => {
  const strength = (board: string, hole: string) => {
    const [a,b] = (cards(hole) as number[]).sort((a,b) => a - b)
    return holdemPercentiles(cards(board) as number[]).get(a! * 52 + b!)!
  }
  const board = 'Tc9cJc'
  expect(strength(board, 'AcKs')).toBeGreaterThan(strength(board, 'AsKc'))
  expect(strength(board, 'AsKc')).toBeGreaterThan(strength(board, 'AsKs'))
  expect(strength(board, 'AcKs')).toBeCloseTo(strength('Th9hJh', 'AhKs'), 12)
})

test('river strength counts only opponents compatible with the private blockers', () => {
  const board = cards('Tc9cJc7s4h') as number[]
  for (const hole of ['AcKs', 'AsKs', 'AcKc']) {
    const hand = cards(hole) as number[]
    const hero = score([...board, ...hand])
    const opponents = parseRange('*', [...board, ...hand])
    const equity = opponents.reduce((sum, { a, b }) => {
      const other = score([...board, a, b])
      return sum + (hero > other ? 1 : hero === other ? .5 : 0)
    }, 0) / opponents.length
    expect(holdemPercentiles(board).get(hand[0]! * 52 + hand[1]!)).toBeCloseTo(equity, 12)
  }
})

test('BTN and the original bettor can reraise HJ’s flop raise until a stack runs out', () => {
  const input = { ...headsUp, board: 'Tc9cJc', preflopActions: 'C-C-C-R2.5-C-F-C-C-F',
    turnActions: '', riverActions: '' }
  for (const [flopActions, actor] of [['B33-F-R19', 'BTN'], ['B33-F-R19-C', 'SB']] as const) {
    const plan = prepareFullTreePlan({ ...input, flopActions }, 'cfr', 1)
    const result = solveFullTree(plan, getGtoWasmSync())
    expect(plan.actorPos).toBe(actor)
    expect(result.rows[0]!.actions).toContain('raise:3400')
    expect(result.rows[0]!.actions).toContain('raise:9750')
  }
  const facingShove = prepareFullTreePlan({ ...input, flopActions: 'B33-F-R19-RAI-F' }, 'cfr', 1)
  expect(solveFullTree(facingShove, getGtoWasmSync()).rows[0]!.actions).toEqual(['fold', 'call'])
})

test('turn response on the reported line includes the legal minimum raise in native output', () => {
  const query = { ...headsUp, board: 'Tc9cJc7s', preflopActions: 'C-C-C-R2.5-C-F-C-C-F',
    flopActions: 'B33-F-R19-C-F', turnActions: 'X-B33', riverActions: '' }
  const plan = prepareFullTreePlan(query, 'cfr', undefined)
  expect(plan.conditionedActions).toBe(16)
  const effective = studyHoldemSeatRanges(simulateHandProgression(query), { preflop: {}, flop: {}, turn: {}, river: {} }, query)
  expect(prepareFullTreePlan(query, 'cfr', undefined, null, effective).model === plan.model).toBe(true)
  const custom = prepareFullTreePlan(query, 'cfr', undefined, null, { BTN: '*' })
  expect(custom.conditionedActions).toBeLessThan(plan.conditionedActions!)
  const result = solveFullTree(plan, getGtoWasmSync())
  const board = cards(query.board) as number[]
  const weak = result.rows.filter(row => {
    const hole = row.information_set.split('|')[0]!.split(',').filter(Boolean).map(id => nativeCardToJs(Number(id)))
    return hole.every(id => id % 4 !== 3) && Math.floor(score([...board, ...hole]) / 15 ** 5) === 0
  })
  expect(weak.length).toBeGreaterThan(0)
  const menu = result.rows[0]!.actions
  const min = menu.indexOf('raise:3560')
  const shove = menu.indexOf('raise:' + result.allInTo)
  expect(min).toBeGreaterThanOrEqual(0)
  expect(shove).toBeGreaterThanOrEqual(0)
  const mass = (action: number) => weak.reduce((sum, row) => sum + row.reach * row.probabilities[action]!, 0)
  expect(mass(menu.indexOf('fold'))).toBeGreaterThan(mass(min) + mass(shove))
  expect(mass(min)).toBeGreaterThan(mass(shove))
}, 30000)

test('rail selection and advancing the board replay raises at the original pot and stacks', () => {
  const state = simulateHandProgression({ ...headsUp, riverActions: '' })
  // The 5 BB pot permits B33-R3.2. The generic 10 BB starting pot would reject R3.2.
  expect(analyzeStreetActions('B33-R3.2', state.river).normalized).toBe('B33-R3.2')
  expect(ensureClosedNonFoldStreet('B33-R3.2', state.river)).toBe('B33-R3.2-C')
})

test('URL parsing and plan validation agree on the first illegal action', () => {
  for (const [line, bad] of [['B33-X','X'],['X-X-C','C'],['B0','B0'],['B33-B75','B75']] as const) {
    const q = parseStudySearchParams('?gametype=' + headsUp.gametype + '&depth=100&board=Tc9cJc&preflop_actions=' + headsUp.preflopActions + '&flop_actions=' + line)
    expect(q.flopActions).toBe(line)
    expect(simulateHandProgression(q).flop.invalidAction).toBe(bad)
    expect(() => prepareFullTreePlan(q, 'dcfr', 1)).toThrow(bad)
  }
})

test('straddle sets the first full raise increment and PKO uses bounty utility for every solver setting', () => {
  const straddle = PROFILE_SPECS_LIST.find(p => p.straddle)!
  const q = { gametype: straddle.id, depth: String(straddle.depthsBb[0]), preflopActions: '' }
  const plan = prepareFullTreePlan(q, 'cfr', 1)
  expect(plan.model.split('\n').find(line => line.startsWith('state '))!.split(' ').slice(5,7)).toEqual(['200','200'])
  expect(() => prepareFullTreePlan({ ...q, preflopActions: 'R3' }, 'cfr', 1)).toThrow('R3')
  const pko = PROFILE_SPECS_LIST.find(p => p.defaultUtility === 'chip_ev_pko')!
  for (const algorithm of ['full-cfr','full-cfr-plus','full-dcfr']) {
    const method = studyLiveMethod(parseStudySolverSettings({ river: { algorithm } }).river,
      { canSample: true, canSolveHeadsUp: true, requiresTableUtility: true })
    expect(method.kind).toBe('sampled')
    if (method.kind !== 'sampled') throw Error('missing table utility')
    expect(method.algorithm).toBe(algorithm === 'full-dcfr' ? 'dcfr' : algorithm === 'full-cfr' ? 'cfr' : 'cfr_plus')
    expect(prepareFullTreePlan({ gametype: pko.id, depth: String(pko.depthsBb[0]), preflopActions: '' }, method.algorithm, 1).model).toContain('utility chip_ev_pko')
  }
})

test('five-way screenshot replays the eight actions and the same flop state in TS and WASM', () => {
  const spot = { gametype: 'Cash6mGeneral_6mNL25R25', depth: '30', preflopActions: 'C-C-R2.5-C-F-C-C-C',
    board: '5hKc7d' }
  const state = simulateHandProgression(spot)
  expect(state.currentActivePositions).toEqual(['BB', 'UTG', 'HJ', 'CO', 'BTN'])
  const request = prepareTableSolve(spot, { policy: 'bypass' }, state)
  expect(request.model).toMatchObject({ actorPos: 'BB', pot: 13, stack: 27.5, facingBetBb: 0, numOpponents: 4 })
  const plan = prepareFullTreePlan(spot, 'cfr', 1)
  expect(plan.trace).toContain('act 0 call act 1 call act 2 raise:250 act 3 call act 4 fold act 5 call act 0 call act 1 call flop 5s Kc 7h')
  const native = solveFullTree(plan, getGtoWasmSync())
  expect(native).toMatchObject({ chipsPerBb: 100, pot: 1300, stack: 2750, call: 0 })
  expect(native.rows[0]!.actions).toEqual(['check', 'raise:430', 'raise:980', 'raise:1630'])
})

test('a BB ante reduces both the available call and the live all-in target', () => {
  const spot = { gametype: 'Cash9mAnte_9mNL100R100', depth: '50', board: '', preflopActions: 'RAI-F-F-F-F-F-F-F' }
  const state = simulateHandProgression(spot)
  const request = prepareTableSolve(spot, { policy: 'bypass' }, state)
  expect(request.model).toMatchObject({ actorPos: 'BB', stack: 48, facingBetBb: 48 })
  expect(state.actorStreetStartStackBb).toBe(49)
  const preview = computePreflopFallbackSpot({ ...spot, historySpot: 8, solve: false })
  expect(preview.stackBb).toBe(48)
  expect(preview.actions.find(action => action.kind === 'call')?.sizeBb).toBe(48)
  const native = solveFullTree(prepareFullTreePlan(spot, 'cfr', 1), getGtoWasmSync())
  expect(native).toMatchObject({ pot: 5250, stack: 4800, call: 4800, allInTo: 4900 })
  expect(native.rows[0]!.actions).toEqual(['fold', 'call'])
})

test('compact pot-sized raise adds the price to the pot after calling', async () => {
  const input = { board: 'As7c2d4s9h', pot: 10, stack: 50, facingBetBb: 5, oopRange: 'KhKd', ipRange: 'QhQd',
    iterationBudget: 1, raiseSizes: [100] }
  for (const options of [{}, { sizeUnit: 'bb' as const, raiseSizes: [25] }]) {
    let model = ''
    const result = await solveCustomSpotAsync({ ...input, ...options }, undefined, undefined, trace => { model = trace.input.model })
    expect(model).toContain('raises 1 1 to 25000')
    expect(result.actions.map(action => action.code)).toEqual(['F', 'C', 'R25'])
  }
  for (const board of ['As', 'AsKd', 'AsKdQcJhTs9d']) {
    await expect(solveCustomSpotAsync({ ...input, board })).rejects.toThrow('公共牌')
  }
})

test('a clicked BB-sized WASM bet reaches the same child in Study, Trainer and the native replay', async () => {
  const q = { gametype: 'Cash6mGeneral_6mNL25R25', depth: '30', board: '5hKc7d', preflopActions: 'F-F-F-R2.5-F-C',
    flopActions: '', turnActions: '', riverActions: '', historySpot: 0 }
  const state = simulateHandProgression(q)
  const result = await solveCustomSpotAsync({ board: q.board, pot: 5.5, stack: 27.5, bettingNode: headsUpBettingNode(state),
    actor: 'OOP', oopRange: 'AsAh', ipRange: 'QsQh', sizeUnit: 'bb', betSizes: [2.13, 2.4], iterationBudget: 2 })
  const bets = result.actions.filter(a => a.kind === 'bet')
  expect(bets.map(a => a.sizeBb)).toEqual([2.13, 2.4])
  const preview = createStudySpotPreview(q, state)
  for (const action of [...bets, { ...bets[0]!, code: 'B2' }]) {
    const rail = buildActionRailNodes({ ...preview, actions: [action] })
    const line = rail.flopSteps[0]!.options[0]!.nextActions
    const trainer = replayTrainerPostflopAction({ streetCommitted: {}, potBb: 5.5 }, 'BB', 27.5, action)
    expect(trainer.code).toBe(line)
    expect(trainer.addedBb).toBe(action.sizeBb!)
    const child = { ...q, flopActions: line, historySpot: 1 }
    const replay = simulateHandProgression(child)
    expect(replay.actorPos).toBe('BTN')
    expect(replay.facingBetBb).toBe(action.sizeBb!)
    const chips = Math.round(action.sizeBb! * 100)
    const plan = prepareFullTreePlan(child, 'cfr', 1, null, { BB: 'AsAh', BTN: 'QsQh' })
    expect(plan.trace).toContain('act 5 raise:' + chips)
    const native = solveFullTree(plan, getGtoWasmSync())
    expect([native.pot, native.call]).toEqual([550 + chips, chips])
    expect(native.rows[0]!.actions).toContain('raise:' + 2 * chips)
  }
})

test('PLO clips a custom shove to the pot, merges equal native bets, and carries their locks', async () => {
  const result = await solveCustomSpotAsync({ board: '2c3h4s5d9c', pot: 10, stack: 50, variant: 'plo4',
    oopRange: 'AsAh6c8c', ipRange: 'KhKd7s7h', iterationBudget: 2,
    customActions: [
      { code: 'X', kind: 'check', label: 'Check', totalFreq: 0, combosCount: 0 },
      { code: 'B100', kind: 'bet', sizeBb: 10, label: 'Bet 10', totalFreq: 0, combosCount: 0 },
      { code: 'RAI', kind: 'allin', sizeBb: 50, label: 'Allin 50', totalFreq: 0, combosCount: 0 },
    ],
    locks: [{ hand: 'AsAh8c6c', probs: { X: 0.25, B100: 0.25, RAI: 0.5 } }],
  })
  expect(result.actions.map(a => [a.kind, a.code])).toEqual([['check', 'X'], ['bet', 'B100']])
  expect(result.combos[0]!.probs.B100).toBeCloseTo(0.75)
})
