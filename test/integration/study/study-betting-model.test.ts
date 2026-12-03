import { expect, test } from 'bun:test'
import { prepareFullTreePlan } from '../../../app/services/implementations/full-tree-plan.ts'
import { simulateHandProgression, headsUpBettingNode } from '../../../app/data/public/hand-progression.ts'
import { cards, score, parseRange } from '../../../app/data/public/poker.js'
import { holdemPercentiles } from '../../../app/data/public/study-range-conditioning.ts'
import { studyHoldemSeatRanges } from '../../../app/features/study/public/ranges/range-overview.tsx'
import { analyzeStreetActions, ensureClosedNonFoldStreet } from '../../../app/data/public/hand-progression.ts'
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
    const plan = prepareFullTreePlan({ ...input, flopActions }, 'vanilla', 1)
    const result = solveFullTree(plan, getGtoWasmSync())
    expect(plan.actorPos).toBe(actor)
    expect(result.rows[0]!.actions).toContain('raise:3400')
    expect(result.rows[0]!.actions).toContain('raise:9750')
  }
  const facingShove = prepareFullTreePlan({ ...input, flopActions: 'B33-F-R19-RAI-F' }, 'vanilla', 1)
  expect(solveFullTree(facingShove, getGtoWasmSync()).rows[0]!.actions).toEqual(['fold', 'call'])
})

test('turn response on the reported line includes the legal minimum raise in native output', () => {
  const query = { ...headsUp, board: 'Tc9cJc7s', preflopActions: 'C-C-C-R2.5-C-F-C-C-F',
    flopActions: 'B33-F-R19-C-F', turnActions: 'X-B33', riverActions: '' }
  const plan = prepareFullTreePlan(query, 'vanilla', undefined)
  expect(plan.conditionedActions).toBe(16)
  const effective = studyHoldemSeatRanges(simulateHandProgression(query), { preflop: {}, flop: {}, turn: {}, river: {} }, query)
  expect(prepareFullTreePlan(query, 'vanilla', undefined, null, effective).model === plan.model).toBe(true)
  const custom = prepareFullTreePlan(query, 'vanilla', undefined, null, { BTN: '*' })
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
  const plan = prepareFullTreePlan(q, 'vanilla', 1)
  expect(plan.model.split('\n').find(line => line.startsWith('state '))!.split(' ').slice(5,7)).toEqual(['200','200'])
  expect(() => prepareFullTreePlan({ ...q, preflopActions: 'R3' }, 'vanilla', 1)).toThrow('R3')
  const pko = PROFILE_SPECS_LIST.find(p => p.defaultUtility === 'chip_ev_pko')!
  for (const algorithm of ['fast','cfr_plus','dcfr']) {
    const method = studyLiveMethod(parseStudySolverSettings({ river: { algorithm } }).river,
      { canSample: true, canSolveHeadsUp: true, requiresTableUtility: true })
    expect(method.kind).toBe('sampled')
    if (method.kind !== 'sampled') throw Error('missing table utility')
    expect(method.algorithm).toBe(algorithm === 'dcfr' ? 'dcfr' : 'cfr_plus')
    expect(prepareFullTreePlan({ gametype: pko.id, depth: String(pko.depthsBb[0]), preflopActions: '' }, method.algorithm, 1).model).toContain('utility chip_ev_pko')
  }
})
