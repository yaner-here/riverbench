import { expect, test } from 'bun:test'
import { getProfileSpec, PROFILE_SPECS_LIST } from '../app/data/gto/profile-specs.ts'
import { analyzePreflopActions, simulateHandProgression, simulatePostflopStreet } from '../app/data/public/hand-progression.ts'
import { solveFullTree } from '../app/data/public/full-tree.ts'
import { getGtoWasmSync, jsCardToNative } from '../app/data/public/wasm-solver.ts'
import { solveCustomSpotInBrowser } from '../app/data/public/browser-cfr.ts'
import { deck } from '../app/data/public/poker.js'
import { cashStudyRake } from '../app/data/public/cash-study-rake.ts'
import { prepareFullTreePlan } from '../app/services/implementations/full-tree-plan.ts'
import { studyRanges } from '../app/services/implementations/study-ranges.ts'
import { parseStudySolverSettings, studyLiveMethod } from '../app/actions/study/public/study-solver-settings.ts'

const nl25 = 'Cash6mGeneral_6mNL25R25'

test('a later board card removes blocked Hold’em hands without changing earlier action likelihoods', () => {
  const profile = getProfileSpec(nl25)
  const spot = { gametype: nl25, depth: '30', preflopActions: 'F-C-C-R2.5-C-F-C-C', flopActions: 'B33-C-C-C' }
  const ranges = (board: string[]) => {
    const state = simulateHandProgression({ ...spot, board: board.join('') })
    return studyRanges(profile, state, board).hands[profile.smallBlindIndex]!
  }
  const flop = ranges(['5s', 'Ks', '6c'])
  const turn = ranges(['5s', 'Ks', '6c', 'Ad'])
  expect(turn.length).toBeLessThan(flop.length)
  expect(JSON.stringify(turn) === JSON.stringify(flop.filter(({ cards }) => !cards.includes('Ad')))).toBe(true)
})

test('the Omaha sample retains exactly the unblocked holdings when the next card is dealt', () => {
  for (const variant of ['PLO4', 'PLO5']) {
    const gametype = `${variant}Cash6m500zSimpleAI`
    const profile = getProfileSpec(gametype)
    const spot = { gametype, depth: '100', preflopActions: 'F-F-F-R2.5-F-C', flopActions: 'X-X' }
    const ranges = (board: string[]) => {
      const state = simulateHandProgression({ ...spot, board: board.join('') })
      return studyRanges(profile, state, board).hands[profile.buttonIndex]!
    }
    const flop = ranges(['As', 'Kd', '7c'])
    const turn = ranges(['As', 'Kd', '7c', '4h'])
    expect(turn.length).toBeGreaterThan(500)
    expect(JSON.stringify(turn) === JSON.stringify(flop.filter(({ cards }) => !cards.includes('4h')))).toBe(true)
  }
})

test('every Study ante profile counts dead and live blinds in the seat total', () => {
  for (const profile of PROFILE_SPECS_LIST.filter((item) => item.ante.totalBb > 0)) {
    const plan = prepareFullTreePlan({ gametype: profile.id, depth: String(profile.depthsBb[0]), preflopActions: '' }, 'dcfr', 1, null)
    const seat = plan.model.split('\n').filter((line) => line.startsWith('seat '))[profile.bigBlindIndex]!
    const [behind, total, live, dead] = seat.split(' ').slice(1, 5).map(Number) as [number, number, number, number]
    expect(total).toBe(live + dead)
    expect(behind + total).toBe(profile.depthsBb[0]! * 100)
    const root = solveFullTree(plan, getGtoWasmSync())
    expect(root.pot).toBe((profile.smallBlindBb + profile.bigBlindBb + profile.ante.totalBb +
      (profile.straddle?.amountBb ?? 0)) * 100)
    expect(root.sampledStudy?.trainingDealsPerSeed).toBeGreaterThan(0)
  }
}, 60_000)

test('Study rejects checking into a blind and under-minimum raises', () => {
  for (const preflopActions of ['X', 'R1.5']) {
    const replay = analyzePreflopActions(preflopActions, 6, 30, nl25)
    expect(replay.steps).toHaveLength(0)
    expect(replay.actorPos).toBe('UTG')
    expect(() => prepareFullTreePlan({ gametype: nl25, depth: '30', preflopActions }, 'cfr_plus', 1))
      .toThrow()
  }
})

test('one short all-in does not reopen raising for players who already acted', () => {
  const stacks = { SB: 100, BB: 100, BTN: 15 }
  const replay = simulatePostflopStreet('B100-C-RAI', ['SB', 'BB', 'BTN'], 10, stacks)
  expect(replay).toMatchObject({ actorPos: 'SB', facingBetBb: 5, canRaise: false })
  expect(simulatePostflopStreet('B100-C-RAI-R35', ['SB', 'BB', 'BTN'], 10, stacks).steps).toHaveLength(3)
  const small = simulatePostflopStreet('B100-C-RAI', ['SB', 'BB', 'BTN'], 10, { ...stacks, BTN: 10.04 })
  expect(small).toMatchObject({ actorPos: 'SB', facingBetBb: 0.04, canRaise: false })
})

test('switching the solver keeps the NL25 opening rules and draw distribution', () => {
  const input = { gametype: nl25, depth: '30', preflopActions: '' }
  const a = prepareFullTreePlan(input, 'cfr_plus', 1, null)
  const b = prepareFullTreePlan(input, 'dcfr', 1, null)
  expect(a.trace).toBe(b.trace)
  expect(a.model.replace('algorithm cfr_plus', 'algorithm dcfr')).toBe(b.model)
})

test('all three NL25 30 BB UTG update rules affect the real WASM policy', () => {
  const input = { gametype: nl25, depth: '30', preflopActions: '' }
  const wasm = getGtoWasmSync()
  const policies = (['vanilla', 'cfr_plus', 'dcfr'] as const).map((algorithm) => {
    const output = solveFullTree(prepareFullTreePlan(input, algorithm, 1), wasm)
    expect(output.rows).toHaveLength(169)
    expect(output.sampledPreflop?.evaluationDealsPerSeed).toBe(24_576)
    expect(output.sampledPreflop?.updateRule).toBe(algorithm)
    expect(output.rows[0]?.actions).toEqual(['fold', 'call', 'raise:250'])
    return JSON.stringify(output.rows.map((row) => row.probabilities))
  })
  expect(new Set(policies).size).toBe(3)
}, 45_000)

test('explicit solver choices keep their solver family for every table', () => {
  const headsUp = { street: 'flop', canSample: true, canSolveHeadsUp: true } as const
  const sampledOnly = { ...headsUp, canSolveHeadsUp: false }
  for (const algorithm of ['fast', 'cfr_plus', 'dcfr']) {
    const { flop } = parseStudySolverSettings({ flop: { algorithm } })
    expect(studyLiveMethod(flop, headsUp)).toEqual({ kind: 'heads-up' })
    expect(studyLiveMethod(flop, sampledOnly)).toEqual({ kind: 'unavailable', reason: 'headsUpSolverOnly' })
  }
  const { flop } = parseStudySolverSettings({ flop: { algorithm: 'full-dcfr', allowAutoMccfr: false } })
  expect(studyLiveMethod(flop, { ...headsUp, preferHeadsUp: true })).toEqual({ kind: 'sampled', algorithm: 'dcfr' })
  expect(studyLiveMethod(flop, sampledOnly)).toEqual({ kind: 'sampled', algorithm: 'dcfr' })
  expect(studyLiveMethod(flop, { ...headsUp, canSample: false })).toEqual({ kind: 'unavailable', reason: 'missingLine' })
})

test('automatic MCCFR is opt-out on each street and selects the available live method', () => {
  const settings = parseStudySolverSettings({
    preflop: { algorithm: 'auto', allowAutoMccfr: false },
    flop: { algorithm: 'auto', cache: 'only' },
    turn: { algorithm: 'auto', allowAutoMccfr: false },
  })
  expect(settings.flop).toMatchObject({ cache: 'only', allowAutoMccfr: true })
  const saved = parseStudySolverSettings(JSON.parse(JSON.stringify(settings)))
  expect(saved).toEqual(settings)
  const headsUp = { street: 'flop', canSample: true, canSolveHeadsUp: true } as const
  expect(studyLiveMethod(settings.flop, headsUp)).toEqual({ kind: 'sampled', algorithm: 'vanilla' })
  expect(studyLiveMethod(settings.flop, { ...headsUp, preferHeadsUp: true })).toEqual({ kind: 'heads-up' })
  expect(studyLiveMethod(settings.turn, { ...headsUp, street: 'turn' })).toEqual({ kind: 'heads-up' })
  for (const street of ['preflop', 'turn'] as const) {
    expect(studyLiveMethod(settings[street], { street, canSample: true, canSolveHeadsUp: false }))
      .toEqual({ kind: 'unavailable', reason: 'autoMccfrUnavailable' })
  }
})

test('the tracked river rejects an oversized explicit raise and accepts an explicit shove', () => {
  const spot = { gametype: nl25, depth: '30', preflopActions: 'F-F-F-R2.5-F-C', board: '5sKs6c7d2h',
    flopActions: 'X-X', turnActions: 'X-X' }
  expect(() => prepareFullTreePlan({ ...spot, riverActions: 'B33-R100' }, 'vanilla', 1)).toThrow('R100')
  const plan = prepareFullTreePlan({ ...spot, riverActions: 'B33-RAI' }, 'vanilla', 1)
  const output = solveFullTree(plan, getGtoWasmSync())
  expect(output.call).toBe(2570)
  expect(output.rows[0]?.actions).toEqual(['fold', 'call'])
})

test('entering a river bet preserves the rules used to compute that bet EV', () => {
  const input = { gametype: nl25, depth: '30', preflopActions: 'F-C-C-R2.5-C-F-C-C', board: '5sKs6c7d2h',
    flopActions: 'X-X-X-X', turnActions: 'X-X-X-X' }
  const a = prepareFullTreePlan(input, 'cfr_plus', 1, null)
  const b = prepareFullTreePlan({ ...input, riverActions: 'B33' }, 'cfr_plus', 1, null)
  const rule = (p: typeof a) => p.model.split('\n').slice(p.model.split('\n').findIndex((line) => line.startsWith('street_tree 3')), -2)
  expect(rule(a)).toEqual(rule(b))
  expect(rule(a).join(' ')).toContain('max_raises 2')
  expect(getProfileSpec(nl25).rake?.capBb).toBe(4)
})

test('multiplayer action-conditioned models keep all seats and distinguish who bet and called', () => {
  const q = { gametype: nl25, depth: '30', preflopActions: 'F-C-C-R2.5-C-F-C-C', board: '5sKs6c7d' }
  const checked = prepareFullTreePlan({ ...q, flopActions: 'X-X-X-X' }, 'vanilla', 1)
  const betCalled = prepareFullTreePlan({ ...q, flopActions: 'B33-C-C-C' }, 'vanilla', 1)
  const weights = (model: string) => model.split('\n').filter((line) => line.startsWith('hand '))
  expect(checked.conditionedActions).toBe(betCalled.conditionedActions)
  expect(weights(checked.model)).not.toEqual(weights(betCalled.model))
  const res = solveFullTree(betCalled, getGtoWasmSync())
  expect(res.sampledStudy?.lastStrategyStreet).toBe(3)
  expect(res.nashConv).toBeNull()
  expect(res.rows.length).toBeGreaterThan(100)
}, 30_000)

test('one runner change draws real Omaha holdings from the full opening deck', () => {
  for (const variant of ['PLO4', 'PLO5'] as const) {
    const p = prepareFullTreePlan({ gametype: `${variant}Cash6m500zSimpleAI`, depth: '100', preflopActions: '' }, 'vanilla', 1)
    const out = solveFullTree(p, getGtoWasmSync())
    expect(out.rows.length).toBeGreaterThan(8)
    expect(out.rows.every((row) => row.equity !== undefined)).toBe(true)
    expect(out.sampledStudy?.evaluationDealsPerSeed).toBeGreaterThan(2_000)
  }
}, 30_000)

test('single-street turn pricing is invariant under a global suit swap and rejects a fake multiplayer solve', () => {
  const q = { pot: 20, stack: 40, actor: 'OOP', facingBetBb: 20, canRaise: false, iterations: 3 } as const
  const a = { ...q, board: 'QsJs7c2d', oopRange: 'AsKs,AdAh', ipRange: 'QcQh,7s7d' }
  const b = { ...q, board: 'QhJh7c2d', oopRange: 'AhKh,AdAs', ipRange: 'QcQs,7h7d' }
  expect(solveCustomSpotInBrowser(a).matrix.AKs).toEqual(solveCustomSpotInBrowser(b).matrix.AKs)
  expect(() => solveCustomSpotInBrowser({ ...a, numOpponents: 3 })).toThrow('双人求解')
  expect(cashStudyRake('Cash6mGeneral_6mNL50R50')).toEqual(getProfileSpec('Cash6mGeneral_6mNL50R50').rake ?? undefined)
})

test('node locks use the same sampled river model', () => {
  const p = prepareFullTreePlan({ gametype: 'CashHuGeneral_HuNL100R100', depth: '100', board: 'AsKd7c4d2h',
    preflopActions: 'R2.5-C', flopActions: 'X-X', turnActions: 'X-X' }, 'vanilla', 1)
  const wasm = getGtoWasmSync()
  const root = solveFullTree(p, wasm)
  const suits = ['s', 'h', 'd', 'c']
  const original = [0, 1].map((i) => `Q${suits[p.canonicalSuitToOriginal?.[i] ?? i]}`)
  const key = original.map((card) => jsCardToNative(deck.indexOf(card)))
    .sort((a, b) => a - b).join(',') + ',|'
  const menu = root.rows[0]!.actions
  const choices = menu.map((action, i) => `${action} ${i === 0 ? 1 : 0}`).join(' ')
  const trace = `${p.trace} study_locks 1 Qs Qh ${menu.length} ${choices}`
  const result = solveFullTree({ ...p, trace }, wasm)
  const locked = result.rows.find((row) => row.probabilities[0] === 1 &&
    row.information_set.startsWith(key))
  expect(locked).toBeDefined()
}, 25_000)
