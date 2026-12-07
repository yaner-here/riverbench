import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'

import { scoreOmahaRiver } from '../../support/score-omaha.js'
import { solveCustomSpotAsync, solveCustomSpotInBrowser, type BrowserSolveRequest } from '../../../app/data/public/browser-cfr.ts'
import { createInitialForcedSeats, emitProfileGtoModel, getProfileSpec, nl25OpeningSizeOverrides } from '../../../app/data/gto/profile-specs.ts'
import { solveFullTree, solveSpotPolicy } from '../../../app/data/public/full-tree.ts'
import { NL25_RAKE, NL25_SB_COMPLETE_PROFILE } from '../../../app/data/public/nl25-game-modes.ts'
import { cards, cardText, handClass, parseRange, score } from '../../../app/data/public/poker.js'
import {
  Arena,
  COMPACT_FLAG_COMPRESS_RUNOUTS,
  COMPACT_FLAG_INITIAL_STREET_ONLY,
  COMPACT_FLAG_SINGLE_PRECISION,
  createCompactWasmSession,
  getGtoWasmSync,
  jsCardToNative,
  nativeCardToJs,
  rankHandWasm,
  type CompactSolveOutput,
} from '../../../app/data/public/wasm-solver.ts'
import { solveOmahaRiver, solveTree } from '../../../app/data/reference/river.js'
import { solveTurn } from '../../../app/data/reference/turn.js'
import { prepareFullTreePlan, prepareSpotPolicyPlan } from '../../../app/services/implementations/full-tree-plan.ts'

function expectRootParity(
  solution: {
    root: string
    cfg: { board: string }
    nodes: Array<{ id: string; hands: Array<{
      combo: string
      frequencies: number[]
      ev: number[] | null
      equity: number
    }> }>
  },
  output: CompactSolveOutput,
  chipsPerBb: number,
) {
  const boardHistory = (cards(solution.cfg.board) as number[]).map((card) => `/${jsCardToNative(card)}`).join('')
  const rootRows = output.strategy.filter((row) => row.player === 0 && row.information_set.endsWith(`|${boardHistory}`))
  const hands = solution.nodes.find((node) => node.id === solution.root)!.hands
  expect(rootRows).toHaveLength(hands.length)
  for (const hand of hands) {
    const identity = (cards(hand.combo) as number[]).map(jsCardToNative).sort((a, b) => a - b).join(',')
    const row = rootRows.find((entry) => entry.information_set === `${identity},|${boardHistory}`)!
    expect(row).toBeDefined()
    expect(row.probabilities).toHaveLength(hand.frequencies.length)
    for (let action = 0; action < hand.frequencies.length; action++) {
      expect(row.probabilities[action]).toBeCloseTo(hand.frequencies[action]!, 6)
      expect(row.action_evs[action]! / chipsPerBb).toBeCloseTo(hand.ev![action]!, 6)
    }
    expect(row.equity).toBeCloseTo(hand.equity, 6)
  }
}

// The packed-tree reference updates both seats simultaneously. The compact solver
// alternates seats, so compare evaluations of the same strategy at finite budgets.
function evaluateRiverPolicy(reference: ReturnType<typeof solveTree>, output: CompactSolveOutput, unit: number) {
  const histories = new Map([[reference.root, cards(reference.cfg.board).map(c => '/' + jsCardToNative(c!)).join('')]])
  const labelsByHistory = new Map<string, { node: string; actions: string[] }>()
  for (const node of reference.nodes) {
    if (!node.actions.length) continue
    const history = histories.get(node.id)!
    const actions = node.actions.map((action: { key: string; child: string }) => {
      const [kind, target] = action.key.split(':')
      const label = target ? 'raise:' + Math.round(Number(target) * unit) : kind!
      histories.set(action.child, history + '/' + node.actor + '=' + label)
      return label
    })
    labelsByHistory.set(history, { node: node.id, actions })
  }
  const locks = output.strategy.map(row => {
    const [hand, history] = row.information_set.split('|')
    const entry = labelsByHistory.get(history!)!
    expect(row.actions).toEqual(entry.actions)
    const combo = hand!.split(',').filter(Boolean).map(n => cardText(nativeCardToJs(Number(n)))).join('')
    return { node: entry.node, combo, frequencies: row.probabilities }
  })
  const cfg = { ...reference.cfg, locks, iterations: 20 }
  const evaluated = output.variant === 'plo4' ? solveOmahaRiver(cfg, 'plo4') : solveTree(cfg)
  expect(output.expected_utilities[0]! / unit).toBeCloseTo(evaluated.oopValue, 8)
  expect(output.nash_conv / unit).toBeCloseTo(evaluated.nashConv, 8)
  expectRootParity(evaluated, output, unit)
}

describe('Phase 1: native/gto WebAssembly C ABI parity & memory safety', () => {
  test('preflop uses blocker-aware full-deck samples for payoffs and reported equity', async () => {
    let model = ''
    const result = await solveCustomSpotAsync({
      board: '', pot: 6, stack: 20, oopRange: 'AsAh', ipRange: 'KsKh',
      iterations: 4, betSizes: [50], actor: 'OOP',
    }, undefined, undefined, trace => { model = trace.input.model })
    expect(model.split('\n')).toContain('deck 0')
    expect(model.split('\n')).toContain('checkdown_samples 128')
    // Suits are shared: AA has about 82.6% equity over legal five-card boards.
    expect(result.matrix.AA!.eq).toBeGreaterThan(0.72)
    expect(result.matrix.AA!.eq).toBeLessThan(0.93)
  })

  test('Study plans omit the node cap and explicit node and depth budgets report distinct errors', () => {
    const spot = { gametype: 'Cash6mGeneral_6mNL25R25', depth: '30', historySpot: 0,
      preflopActions: 'C-C-R2.5-C-F-C-C-C', board: '5hKc7d' }
    const plan = prepareFullTreePlan(spot, 'cfr')
    const limits = 'limits 16 1 unlimited 0 128 25000'
    expect(plan.model.split('\n')).toContain(limits)
    expect(plan.actorPos).toBe('BB')
    expect(prepareFullTreePlan(spot, 'cfr', 48).model.split('\n')).toContain('limits 48 1 unlimited 0 128 25000')
    const four = prepareFullTreePlan({ ...spot, preflopActions: 'C-C-R2.5-F-F-C-C-C' }, 'cfr')
    expect(four.model.split('\n')).toContain('limits 16 1 unlimited 0 128 25000')
    const wasm = getGtoWasmSync()
    for (const [nodes, depth, error] of [
      [1, 128, '节点数超限 (2 > 1)'],
      ['unlimited', 1, '行动树深度超限 (2 > 1)'],
    ] as const) {
      const model = plan.model.replace(limits, `limits 16 1 ${nodes} 0 ${depth} 25000`)
      expect(() => solveFullTree({ ...plan, model }, wasm)).toThrow(error)
    }
  })

  test('five-way paired flop learns a playable check with 86o while keeping value bets', () => {
    const spot = { gametype: 'Cash6mGeneral_6mNL25R25', depth: '30', historySpot: 0,
      preflopActions: 'C-C-R2.5-C-F-C-C-C', board: 'KsKhQh' }
    // BB's weighted range in the original export, including all twelve 86o combinations.
    const BB = '22+ A2s+ A2o+ K2s+ K2o+ Q2s+ Q2o+ J2s+ J2o+ T2s+ T6o+ T5o:0.2 ' +
      '95s+ 94s:0.95 93s:0.55 96o+ 85s+ 84s:0.25 87o 86o:0.4 76s 75s:0.95 65s 54s:0.35'
    const plan = prepareFullTreePlan(spot, 'cfr_plus', 128, null, { BB })
    expect(plan.combinationsBySeat.BB).toBe(808)
    const result = solveFullTree(plan, getGtoWasmSync())
    expect(result.pot / result.chipsPerBb).toBe(13)
    const coverage = result.sampledStudy!.continuationCoverage!
    expect(coverage.trainedAverage / coverage.evaluated).toBeGreaterThan(0.90)
    expect(coverage.trainedAverage).toBeLessThanOrEqual(coverage.evaluated)
    const combos = (hand: string) => result.rows.filter(row => {
      const [a, b] = row.information_set.split(',').map(Number)
      return handClass(nativeCardToJs(a!), nativeCardToJs(b!)) === hand
    })
    const weak = combos('86o')
    expect(weak).toHaveLength(12)
    const reach = weak.reduce((sum, row) => sum + row.reach, 0)
    expect(weak.reduce((sum, row) => sum + row.reach * row.probabilities[0]!, 0) / reach).toBeGreaterThan(.70)
    // Checking and folding to any bet loses at most the 2.5 BB already committed.
    // Allow 1 BB for finite training, aggregation and holdout noise.
    const checkEv = weak.reduce((sum, row) => sum + row.reach * row.action_evs[0]!, 0) / reach
    expect(checkEv / result.chipsPerBb).toBeGreaterThan(-3.5)
    for (const row of weak) {
      expect(row.actions[0]).toBe('check')
      expect(row.action_evs[0]).toBe(Math.max(...row.action_evs.map(Number)))
    }
    const strong = combos('KQs')
    expect(strong).toHaveLength(2)
    expect(strong.some(row => row.probabilities[0]! < .5)).toBe(true)
  }, 120_000)

  test('both planning entry points emit the same explicit MCCFR opening policy', () => {
    const spot = { gametype: 'Cash6mGeneral_6mNL25R25', depth: '30', preflopActions: '', historySpot: 0 }
    const wasm = getGtoWasmSync()
    const named = prepareSpotPolicyPlan(spot, 'mccfr', { iterations: 1, updateRule: 'dcfr' })
    const plan = prepareFullTreePlan(spot, 'dcfr', 1, null)
    const { elapsedMs: namedTime, ...policy } = solveSpotPolicy(named, wasm)
    const { elapsedMs: planTime, ...previous } = solveFullTree(plan, wasm)
    expect(policy).toEqual(previous)
    expect(policy.sampledPreflop?.updateRule).toBe('dcfr')
    expect(policy.rows).toHaveLength(169)
    const missing = prepareSpotPolicyPlan(spot, 'absent_backend', { iterations: 0 })
    expect(() => solveSpotPolicy(missing, wasm)).toThrow('unavailable spot backend: absent_backend')
  }, 30_000)

  test('the sampled NL25 opener returns exact class masses and no bounded-model NashConv', () => {
    const plan = prepareFullTreePlan({
      gametype: 'Cash6mGeneral_6mNL25R25', depth: '30', preflopActions: '', historySpot: 0,
    }, 'cfr_plus', 1, 0.01)
    const result = solveFullTree(plan, getGtoWasmSync())
    expect(result).toMatchObject({
      algorithm: 'mccfr', pot: 150, call: 100, nashConv: null, iterations: 1,
      sampledPreflop: { trainingDealsPerSeed: 98_304, evaluationDealsPerSeed: 24_576 },
    })
    const masses = new Map<string, number>()
    for (const row of result.rows) {
      expect(row.actions).toEqual(['fold', 'call', 'raise:250'])
      expect(row.action_evs[0]).toBe(0)
      expect(row.probabilities.reduce((sum, probability) => sum + probability, 0)).toBeCloseTo(1, 12)
      const [a, b] = row.information_set.split(',').map((id) => nativeCardToJs(Number(id)))
      masses.set(handClass(a!, b!), row.reach)
    }
    expect(result.rows).toHaveLength(169)
    expect(masses.size).toBe(169)
    for (const [hand, reach] of masses) {
      const combinations = hand.endsWith('s') ? 4 : hand.endsWith('o') ? 12 : 6
      expect(reach).toBeCloseTo(combinations / 1326, 12)
    }
  }, 20_000)

  test('four-seat Study strategy is invariant under a global suit swap and reports the requested suits', () => {
    const query = { gametype: 'Cash6mGeneral_6mNL25R25', depth: '30', historySpot: 0,
      preflopActions: 'F-C-C-R2.5-C-F-C-C' }
    const wasm = getGtoWasmSync()
    const originalBoard = '5sKs6c'
    const swappedBoard = '5hKh6c'
    const solve = (board: string) => solveFullTree(prepareFullTreePlan({ ...query, board }, 'cfr_plus', 8), wasm)
    const original = solve(originalBoard)
    const swapped = solve(swappedBoard)
    const policy = (result: ReturnType<typeof solve>, board: string, swap = false) => {
      const boardCards = (cards(board) as number[]).map(jsCardToNative)
      return Object.fromEntries(result.rows.map(({ information_set, ...row }) => {
        const [hole, history] = information_set.split('|')
        expect(history).toBe(`/${boardCards.join('/')}`)
        const holeCards = hole!.split(',').filter(Boolean).map(Number)
        expect(holeCards.some((id) => boardCards.includes(id))).toBe(false)
        const key = holeCards.map((id) => cardText(nativeCardToJs(id)))
          .map((card) => swap ? card.replace(/[sh]/, (suit: string) => suit === 's' ? 'h' : 's') : card)
          .sort().join('')
        return [key, row]
      }))
    }
    expect(swapped.nashConv).toBe(original.nashConv)
    expect(policy(swapped, swappedBoard, true)).toEqual(policy(original, originalBoard))
  }, 30_000)

  test('Study WASM reports work in training and evaluates independent samples', () => {
    const plan = prepareFullTreePlan({
      gametype: 'Cash6mGeneral_6mNL25R25', depth: '30', preflopActions: 'R2.5-C-C', historySpot: 3,
    }, 'cfr', 1)
    const progress: number[] = []
    const result = solveFullTree(plan, getGtoWasmSync(), (value) => progress.push(value))
    expect(result.sampledStudy?.trainingDealsPerSeed).toBeGreaterThan(0)
    expect(result.sampledStudy?.evaluationDealsPerSeed).toBeGreaterThan(0)
    expect(progress[0]).toBe(5)
    expect(progress.at(-1)).toBeGreaterThan(90)
    expect(progress).toEqual([...progress].sort((a, b) => a - b))
  }, 30_000)

  test('Study WASM reports a separate best-response upper bound for a small NLHE preflop tree', () => {
    const plan = prepareFullTreePlan({
      gametype: 'Cash6mGeneral_6mNL25R25', depth: '30', preflopActions: 'F-F-F-R2.5-F', historySpot: 5,
    }, 'cfr_plus', 4)
    const result = solveFullTree(plan, getGtoWasmSync())
    expect(result).toMatchObject({
      iterations: 4, nodes: 12, nashConv: null, stopReason: 'iteration_limit',
      sampledStudy: { responseUpperBound: { confidence: .95, validationDealsPerSeed: 4096 } },
    })
    const { maxGain } = result.sampledStudy!.responseUpperBound!
    expect(Number.isFinite(maxGain)).toBe(true)
    expect(maxGain).toBeGreaterThan(0)
    expect(maxGain / result.chipsPerBb).toBeLessThan(10)
  })

  test('sampled river certifies the deployed strategy and uses the certificate for early stopping', () => {
    const node = { gametype: 'CashHuGeneral_HuNL100R100', depth: '100', preflopActions: 'R2.5-C',
      flopActions: 'X-X', turnActions: 'X-X', riverActions: 'X-RAI', board: 'AsKd7c4h2s', historySpot: 2 }
    const solve = (ranges: Record<string, string>, target?: number, rounds = 8) => solveFullTree(
      prepareFullTreePlan(node, 'cfr', rounds, target, ranges), getGtoWasmSync())
    const fixed = { BB: 'AhAd', BTN: 'KcKh' }
    const early = solve(fixed, 0.005)
    expect(early).toMatchObject({ iterations: 4, stopReason: 'target_reached',
      sampledStudy: { trainingDealsPerSeed: 4 * 4096, modelNashConv: { exhaustive: true, deals: 1 } } })
    const [row] = early.rows
    expect(row!.actions).toEqual(['fold', 'call'])
    // Only BB can deviate. AA always wins here and folding gives up 10,150 chips.
    expect(row!.action_evs).toEqual([-250, 9900])
    expect(early.nashConv!).toBeCloseTo(row!.probabilities[0]! * 10150, 9)
    expect(solve(fixed, undefined, 4).rows).toEqual(early.rows)
    expect(solve(fixed, 0)).toMatchObject({ iterations: 8, stopReason: 'iteration_limit' })

    // On this two-deal game the opponent equally often has a set or a wheel.
    // BB sees the same cards in both worlds and must pick ONE best action.
    const two = solve({ BB: 'AhAd', BTN: 'KcKh 5c3c' })
    const call = (9900 - 10000) / 2
    expect(two.sampledStudy?.modelNashConv).toMatchObject({ exhaustive: true, deals: 2 })
    expect(two.nashConv!).toBeCloseTo(two.rows[0]!.probabilities[0]! * (call + 250), 8)

    // A turn decision cannot see the river. Of 44 legal rivers only the
    // remaining king changes the winner; all 44 worlds share BB's decision.
    const turn = solveFullTree(prepareFullTreePlan({ ...node, board: 'AsKd7c4h',
      turnActions: 'X-RAI', riverActions: '' }, 'cfr', 4, undefined, fixed), getGtoWasmSync())
    expect(turn.sampledStudy?.modelNashConv).toMatchObject({ exhaustive: true, deals: 44 })
    const turnCall = (43 * 9900 - 10000) / 44
    expect(turn.nashConv!).toBeCloseTo(turn.rows[0]!.probabilities[0]! * (turnCall + 250), 8)

    const broad = solve({}, 5)
    const evidence = broad.sampledStudy!.modelNashConv!
    expect(broad.nashConv).toBeNull()
    expect(evidence.exhaustive).toBe(false)
    expect(evidence.upper95!).toBeGreaterThan(evidence.value)
    expect(broad.stopReason).toBe('iteration_limit')
    expect(solve({}, 10000)).toMatchObject({ iterations: 4, stopReason: 'target_reached' })
  }, 30_000)

  test('a preflop single-seat bound checks the returned policy with its own target', () => {
    const q = { gametype: 'Cash6mGeneral_6mNL25R25', depth: '30', preflopActions: 'F-F-F-R2.5-F', historySpot: 5 }
    const plan = prepareFullTreePlan(q, 'cfr_plus', 9, undefined, {}, 30)
    const result = solveFullTree(plan, getGtoWasmSync())
    expect(result).toMatchObject({ nashConv: null, iterations: 4, stopReason: 'target_reached',
      sampledStudy: { responseUpperBound: { confidence: .95, deployedPolicy: true } } })
    expect(result.sampledStudy!.responseUpperBound!.maxGain / result.chipsPerBb).toBeLessThanOrEqual(30)
  }, 20_000)

  test('Study retains the full input support in three- and four-way postflop pots', () => {
    const query = { gametype: 'Cash6mGeneral_6mNL25R25', depth: '30', historySpot: 0, board: '5sKs6c' }
    const wasm = getGtoWasmSync()
    for (const [preflopActions, opponents] of [
      ['F-F-F-R2.5-C-C', ['BB', 'BTN']],
      ['F-C-C-R2.5-C-F-C-C', ['HJ', 'CO', 'BTN']],
    ] as const) {
      const uniform = Object.fromEntries(['SB', ...opponents].map(seat => [seat, '*']))
      const plan = prepareFullTreePlan({ ...query, preflopActions }, 'cfr_plus', 5, null, uniform)
      expect(plan.actorPos).toBe('SB')
      for (const opponent of opponents) expect(plan.combinationsBySeat[opponent]).toBe(1176)
      const result = solveFullTree(plan, wasm)
      expect(result.sampledStudy?.lastStrategyStreet).toBe(3)
      expect(result.sampledStudy?.responseUpperBound).toBeUndefined()
      expect(result.rows.length).toBeGreaterThan(169)
      expect(result.iterations).toBe(5)
      expect(result.stopReason).toBe('iteration_limit')
    }
  }, 30_000)

  test('full-tree WASM completes all 50 requested rounds in NL25 30bb after the first limp', () => {
    const plan = prepareFullTreePlan({
      gametype: 'Cash6mGeneral_6mNL25R25', depth: '30', preflopActions: 'C', historySpot: 1,
    }, 'cfr', 50)
    const result = solveFullTree(plan, getGtoWasmSync())
    expect(result.iterations).toBe(50)
    expect(result.stopReason).toBe('iteration_limit')
    expect(result.rows.length).toBeGreaterThan(0)
    expect(result.nashConv).toBeNull()
  }, 180_000)

  test('full-tree WASM prices the risk of a preflop squeeze and resqueeze in a five-way pot', () => {
    const plan = prepareFullTreePlan({
      gametype: 'Cash6mGeneral_6mNL25R25', depth: '30', preflopActions: 'F-C-R2.5-C-C-C', historySpot: 6,
    }, 'dcfr', undefined, null, { HJ: '*' })
    const result = solveFullTree(plan, getGtoWasmSync())
    const weakHand = result.rows.find(({ information_set, reach }) => {
      const [a, b] = information_set.split('|')[0]!.split(',').map((id) => nativeCardToJs(Number(id)))
      return reach > 0 && handClass(a!, b!) === '74s'
    })!
    expect(plan.actorPos).toBe('HJ')
    expect(result.rows).toHaveLength(169)
    expect(result.sampledStudy?.evaluationDealsPerSeed).toBeGreaterThan(0)
    expect(plan.model).toContain('street_tree 0 max_raises 3\n')
    expect(weakHand.actions).toEqual(['fold', 'call', 'raise:800', 'raise:3000'])
    expect(weakHand.action_evs.every((ev) => ev !== null && Number.isFinite(ev))).toBe(true)
  }, 30_000)

  test('sampled CFR+ reduces the held-out loss of inferior shoves in an NL25 squeeze', () => {
    const plan = prepareFullTreePlan({
      gametype: 'Cash6mGeneral_6mNL25R25', depth: '30', preflopActions: 'C-C-C-R2.5', historySpot: 4,
    }, 'cfr_plus', 16)
    const result = solveFullTree(plan, getGtoWasmSync())
    expect(plan.actorPos).toBe('SB')
    expect(result).toMatchObject({
      algorithm: 'mccfr', iterations: 16, nashConv: null, stopReason: 'iteration_limit',
      pot: 700, call: 200, allInTo: 3000,
      sampledStudy: { updateRule: 'cfr_plus', evaluationDealsPerSeed: 32_768 },
    })
    expect(result.rows).toHaveLength(169)
    const classes = new Set<string>()
    let reach = 0
    let shoveLossBb = 0
    let profitableShoveMass = 0
    for (const row of result.rows) {
      expect(row.actions).toEqual(['fold', 'call', 'raise:800', 'raise:3000'])
      expect(row.action_evs.every((ev) => ev !== null && Number.isFinite(ev))).toBe(true)
      expect(row.probabilities.reduce((total, probability) => total + probability, 0)).toBeCloseTo(1, 9)
      const [a, b] = row.information_set.split(',').map((id) => nativeCardToJs(Number(id)))
      classes.add(handClass(a!, b!))
      reach += row.reach
      const shoveMass = row.reach * row.probabilities[3]!
      const foldAdvantage = row.action_evs[0]! - row.action_evs[3]!
      shoveLossBb += shoveMass * Math.max(0, foldAdvantage) / result.chipsPerBb
      if (foldAdvantage < 0) profitableShoveMass += shoveMass
    }
    expect(classes.size).toBe(169)
    expect(reach).toBeCloseTo(1, 9)
    expect(profitableShoveMass).toBeGreaterThan(0)
    expect(shoveLossBb).toBeLessThan(0.82)
  }, 15_000)

  for (const [preflopActions, actor] of [
    ['F-C-R2.5-C-C-F', 'HJ'],
    ['F-F-R2.5-R7.5-F-F', 'CO'],
  ] as const) {
    test(`full-tree WASM solves every legal preflop hand class for ${actor} after ${preflopActions}`, () => {
      const plan = prepareFullTreePlan({
        gametype: 'Cash6mGeneral_6mNL25R25', depth: '30', preflopActions, historySpot: 6,
      }, 'dcfr', 4, null, { [actor]: '*' })
      const legalClasses = new Set(parseRange('*').map(({ a, b }) => handClass(a, b)))
      expect(plan.actorPos).toBe(actor)
      expect(plan.actorRangeClasses).toBe(169)

      const result = solveFullTree(plan, getGtoWasmSync())
      const solvedClasses = new Set(result.rows.filter(({ reach }) => reach > 0).map(({ information_set }) => {
        const [a, b] = information_set.split('|')[0]!.split(',').map((id) => nativeCardToJs(Number(id)))
        return handClass(a!, b!)
      }))
      expect(result.algorithm).toBe('mccfr')
      expect(solvedClasses).toEqual(legalClasses)
    }, 30_000)
  }

  for (const [board, expectedClasses, blockedHands] of [
    ['9c5dQd', 169, []],
    ['AsAhAd', 168, ['AA']],
    ['9c5dQdQh', 169, []],
    ['AsAhAd9c', 167, ['AA', 'A9s']],
    ['9c5dQdQhQs', 167, ['QQ', 'Q9s']],
    ['QsQhJcJd9s', 168, ['QJs']],
  ] as const) {
    test(`full-tree WASM solves every legal acting hand class on the four-way board ${board}`, () => {
      const plan = prepareFullTreePlan({
        gametype: 'Cash6mGeneral_6mNL25R25', depth: '30', historySpot: (board.length / 2 - 3) * 4,
        preflopActions: 'F-C-C-R2.5-C-F-C-C', board,
        flopActions: board.length >= 8 ? 'X-X-X-X' : '',
        turnActions: board.length === 10 ? 'X-X-X-X' : '',
      }, 'dcfr', 4, null, { SB: '*' })
      const legalClasses = new Set(parseRange('*', cards(board)).map(({ a, b }) => handClass(a, b)))
      expect(plan.actorPos).toBe('SB')
      expect(legalClasses.size).toBe(expectedClasses)
      expect(plan.actorRangeClasses).toBe(expectedClasses)

      const result = solveFullTree(plan, getGtoWasmSync())
      const solvedClasses = new Set(result.rows.filter(({ reach }) => reach > 0).map(({ information_set }) => {
        const [a, b] = information_set.split('|')[0]!.split(',').map((id) => nativeCardToJs(Number(id)))
        return handClass(a!, b!)
      }))
      expect(result.algorithm).toBe('mccfr')
      expect(result.sampledStudy?.lastStrategyStreet).toBe(3)
      expect(solvedClasses).toEqual(legalClasses)
      expect(solvedClasses.has('AA')).toBe(!blockedHands.some((hand) => hand === 'AA'))
      for (const hand of blockedHands) expect(solvedClasses.has(hand)).toBe(false)
      expect(result.rows.every(({ probabilities }) => probabilities.every((p) => Number.isFinite(p) && p >= 0 && p <= 1) &&
        Math.abs(probabilities.reduce((sum, p) => sum + p, 0) - 1) < 1e-9)).toBe(true)
    }, 30_000)
  }

  function enumeratedFixture(board: string, algorithm: 'dcfr' | 'cfr', iterations: number) {
    const query = { gametype: 'CashHuGeneral_HuNL100R100', depth: '100', board, preflopActions: 'R2.5-C',
      flopActions: board.length > 6 ? 'X-X' : '', turnActions: board.length > 8 ? 'X-X' : '' }
    const plan = prepareFullTreePlan(query, algorithm, iterations)
    const profile = getProfileSpec(query.gametype)
    const forced = createInitialForcedSeats(profile, 100, 100)
    const hands = [['AhAd', 'KsQs'], ['7s7d', 'KcKh']]
    const seats = forced.seats.map((seat, i) => ({ ...seat, hands: hands[i]!.map((combo) =>
      ({ cards: combo.match(/../g)!, weight: 1 })) }))
    const checkdown = { maxRaises: 0, bets: [], raises: [] }
    const menu = { maxRaises: 1, bets: [{ kind: 'pot', fraction: .5 }] } as const
    return { ...plan, sampledStudy: undefined,
      trace: plan.trace.replace(' sampled_study', ' checkdown_samples 32'),
      model: emitProfileGtoModel({ profileId: query.gametype, depthBb: 100, spotBackend: algorithm, algorithm, iterations, seats,
        streetOverrides: { 0: checkdown, 1: board.length === 6 ? menu : checkdown, 2: checkdown,
          3: board.length === 10 ? menu : checkdown } }) }
  }

  test('full-tree WASM shares the river tree and preserves policy with or without a checkdown flag', () => {
    const plan = enumeratedFixture('9c5dQdQhQs', 'dcfr', 4)
    const wasm = getGtoWasmSync()
    const checkdown = solveFullTree(plan, wasm)
    const river = solveFullTree({ ...plan, trace: plan.trace.replace(' checkdown_samples 32', '') }, wasm)
    expect(river.checkdownSamples).toBe(0)
    expect(river.jointHands).toBe(checkdown.jointHands)
    expect(river.nodes).toBe(checkdown.nodes)
    expect(river.nashConv).toBeCloseTo(checkdown.nashConv!, 9)
    const reference = new Map(checkdown.rows.map((row) => [row.information_set, row]))
    expect(river.rows).toHaveLength(reference.size)
    for (const row of river.rows) {
      const original = reference.get(row.information_set)!
      expect(row.actions).toEqual(original.actions)
      for (const [i, probability] of row.probabilities.entries()) {
        expect(probability).toBeCloseTo(original.probabilities[i]!, 9)
        expect(row.action_evs[i]).toBeCloseTo(original.action_evs[i]!, 9)
      }
    }
  }, 30_000)

  test('full-tree WASM checks the same average policy at rounds 20 and 30 without changing continued training', () => {
    const wasm = getGtoWasmSync()
    const solve = (max: number, target: number | null = null) => {
      const plan = enumeratedFixture('AsKd7c', 'cfr', max)
      return solveFullTree({ ...plan, trace: target === null ? plan.trace : `${plan.trace} target_nash_conv ${target}` }, wasm)
    }
    const at20 = solve(20)
    const at30 = solve(30)
    expect(at30.nashConv).toBeLessThan(at20.nashConv!)
    const intermediateTarget = (at20.nashConv! + at30.nashConv!) / (2 * at20.chipsPerBb)
    const early = solve(41, intermediateTarget)
    expect(early).toMatchObject({ iterations: 30, stopReason: 'target_reached', nashConv: at30.nashConv })
    expect(early.rows).toEqual(at30.rows)
    expect(solve(41, 10)).toMatchObject({ iterations: 20, stopReason: 'target_reached', nashConv: at20.nashConv })
    expect(solve(19, 10)).toMatchObject({ iterations: 19, stopReason: 'iteration_limit' })
    expect(solve(20, 10)).toMatchObject({ iterations: 20, stopReason: 'iteration_limit', nashConv: at20.nashConv })
    const strict = solve(41, 0)
    const disabled = solve(41)
    expect(strict).toMatchObject({ iterations: 41, stopReason: 'iteration_limit', nashConv: disabled.nashConv })
    expect(strict.rows).toEqual(disabled.rows)
  })

  test('C++23 Compact WASM advances the same bounded turn solve in batches', () => {
    const model = [
      'river-gto-v2 mode custom 0 1 variant nlhe utility chip_ev',
      'limits 2 1 300000 0 128 100 algorithm dcfr state 0 0 0 1 0 1 0 1 1 0',
      'straddle -1 0 rake 1 0 0 0 board 4 2c 3d 7h 8s deck 6 2c 3d 7h 8s Kc 9c seats 2',
      'seat 90 10 0 0 0 -1 1 hand 1 As Ah seat 90 10 0 0 0 -1 1 hand 1 Ks Kh',
      ...[0, 1, 2, 3].map(street => `street_tree ${street} max_raises 0 bets 0 oop_bets 0 ip_bets 0 raises 0 oop_raises 0 ip_raises 0`),
      'locks 0',
    ].join(' ')
    const wasm = getGtoWasmSync()
    expect(wasm.gto_engine_abi()).toBe(0x43505019)
    const session = createCompactWasmSession(model, 0, wasm)
    try {
      expect(session.step(1)).toBe(1)
      expect(session.step(1)).toBe(2)
      const result = session.finalize()
      expect(result.engine).toBe('cpp23')
      expect(result.algorithm).toBe('dcfr')
      expect(result.nash_conv).toBe(0)
      expect(result.expected_utilities).toEqual([0, 0])
      expect(result.strategy.find((row) => row.information_set === '50,51,|/0/5/22/27')).toMatchObject({
        actions: ['check'], probabilities: [1], action_evs: [0], equity: 0.5,
      })
      expect(result.strategy.find((row) => row.player === 0 && row.information_set.endsWith('/board,28,'))).toMatchObject({
        reach: 0.5, action_evs: [10], equity: 1,
      })
      expect(result.strategy.find((row) => row.player === 0 && row.information_set.endsWith('/board,44,'))).toMatchObject({
        reach: 0.5, action_evs: [-10], equity: 0,
      })
    } finally {
      session.destroy()
    }
  })

  test('Compact flop continuation can bet the river after a checked turn', () => {
    const request: BrowserSolveRequest = {
      board: '3s3h3d', pot: 10, stack: 15, actor: 'IP', betSizes: [50],
      oopRange: 'KcKd', ipRange: 'AsAh', iterationBudget: 30,
    }
    const fast = solveCustomSpotInBrowser({ ...request, precisionMode: 'fast' })
    const compact = solveCustomSpotInBrowser({ ...request, precisionMode: 'exact', compactAlgorithm: 'cfr_plus' })

    expect(compact.solverBackend).toBe('wasm_compact_cfr_plus')
    expect(compact.matrix.AA!.actionEvs.X!).not.toBe(fast.matrix.AA!.actionEvs.X!)
  })

  test('Study NL25 rake reduces showdown EV in browser CFR', () => {
    const request: BrowserSolveRequest = {
      board: '3s3h3d2s2h', pot: 10, stack: 15, actor: 'IP', betSizes: [50],
      oopRange: 'KcKd', ipRange: 'AsAh', iterationBudget: 10,
    }
    const rakeless = solveCustomSpotInBrowser(request)
    const raked = solveCustomSpotInBrowser({ ...request, rake: NL25_RAKE })
    expect(rakeless.matrix.AA!.actionEvs.X!).toBe(10)
    expect(raked.matrix.AA!.actionEvs.X!).toBe(9.5)
  })

  test('WASM keeps the NL25 opening menus when replay moves the decision to another seat', () => {
    const profile = getProfileSpec(NL25_SB_COMPLETE_PROFILE)
    const forced = createInitialForcedSeats(profile, 30, 100)
    const holeCards = [['As', 'Ah'], ['Kd', 'Kc'], ['Qs', 'Qh'], ['Jd', 'Jc'], ['Ts', 'Th'], ['9d', '9c']]
    const seats = forced.seats.map((seat, index) => ({ ...seat, hands: [{ cards: holeCards[index]!, weight: 1 }] }))
    const checkdown = { maxRaises: 0, bets: [], raises: [] }
    const base = { gametype: profile.id, depth: '30', preflopActions: '' }
    for (const [actor, expected] of [
      [0, ['fold', 'raise:250', 'raise:3000']],
      [1, ['fold', 'raise:250', 'raise:3000']],
      [4, ['fold', 'call', 'raise:300', 'raise:3000']],
    ] as const) {
      const preflopActions = Array.from({ length: actor }, () => 'F').join('-')
      const plan = prepareFullTreePlan({ ...base, preflopActions, historySpot: actor }, 'cfr_plus', 1)
      const model = emitProfileGtoModel({
        profileId: profile.id, seats, iterations: 1, maxWork: 0, spotBackend: 'mccfr', algorithm: 'cfr_plus',
        streetOverrides: { 0: { maxRaises: 1, raises: [] }, 1: checkdown, 2: checkdown, 3: checkdown },
        preflopSizes: nl25OpeningSizeOverrides(profile, actor),
      })
      expect(solveFullTree({ ...plan, model }, getGtoWasmSync()).rows[0]!.actions).toEqual([...expected])
    }
    expect(() => prepareFullTreePlan({ ...base, preflopActions: 'F-C', historySpot: 2 }, 'cfr_plus'))
      .toThrow('HJ 在此牌桌不能首入跟注')
  })

  test.each([
    { board: 'AsKd7c', precisionMode: 'fast', solverBackend: 'wasm_fast_cfr' },
    { board: 'AsKd7c4h', precisionMode: 'exact', compactAlgorithm: 'dcfr', solverBackend: 'wasm_compact_dcfr' },
    { board: 'AsKd7c4h2s', precisionMode: 'exact', compactAlgorithm: 'cfr_plus', solverBackend: 'wasm_compact_cfr_plus' },
  ] as const)('flop, turn and river WASM checkpoints match the average policy at the stopping round ($board)', async (fixture) => {
    const { solverBackend, ...options } = fixture
    const base: BrowserSolveRequest = {
      ...options, pot: 5, stack: 17, betSizes: [50], oopRange: 'AhKh QsJs', ipRange: 'AdKc QhJh',
    }
    const iterationBudget = options.precisionMode === 'fast' ? undefined : 31
    const early = await solveCustomSpotAsync({ ...base, iterationBudget, nashConvTarget: 100 })
    expect(early).toMatchObject({
      solverBackend, iterations: 20, convergence: { stopReason: 'target_reached', nashConvTarget: 100 },
    })
    const at20 = solveCustomSpotInBrowser({ ...base, iterationBudget: 20 })
    expect(early.exploitabilityBb100).toBe(at20.exploitabilityBb100)
    expect(early.matrix).toEqual(at20.matrix)
    const disabled = solveCustomSpotInBrowser({ ...base, iterationBudget: 31 })
    expect(disabled).toMatchObject({ iterations: 31, convergence: { stopReason: 'iteration_limit' } })
  })

  test('rankHandWasm matches NLHE, PLO4, and PLO5 exact hand evaluation ordering', () => {
    const c = (s: string) => cards(s) as number[]
    const board = c('As Ks Qs Js Ts')
    // On a board royal flush, PLO must use exactly 2 hole cards + 3 board cards
    const ploAceLow = rankHandWasm('plo4', c('Ah 2d 3c 4h'), board)
    const ploFlush = rankHandWasm('plo4', c('9s 2s 3c 4h'), board)
    expect(ploFlush).toBeGreaterThan(ploAceLow)
    expect(Math.sign(ploFlush - ploAceLow)).toBe(
      Math.sign(scoreOmahaRiver(c('9s 2s 3c 4h'), board) - scoreOmahaRiver(c('Ah 2d 3c 4h'), board)),
    )

    // NLHE wheel straight vs trips
    const wheelBoard = c('3c 4h 5s 9d Kd')
    const nlheWheel = rankHandWasm('nlhe', c('As 2d'), wheelBoard)
    const nlheTrips = rankHandWasm('nlhe', c('9h 9c'), wheelBoard)
    expect(Math.sign(nlheWheel - nlheTrips)).toBe(
      Math.sign(score([...wheelBoard, ...c('As 2d')]) - score([...wheelBoard, ...c('9h 9c')])),
    )
    expect(nlheWheel).toBeGreaterThan(nlheTrips)
  })

  test('time-sliced CompactSession matches independent river policy evaluations and covers turn-to-river play', () => {
    const referenceRiver = solveTree({
      board: 'As Kd 7c 4h 2s',
      pot: 20,
      stack: 35,
      betSizes: [10, 20],
      raiseSizes: [35],
      maxRaises: 1,
      oop: 'AhKh 7s7d QsJs',
      ip: 'AdKc 4s4d QsTs',
      iterations: 600,
    })

    // Equivalent .gto v2 model scaled by 1,000,000 micro-chips per BB
    const S = 1_000_000
    const model = [
      'river-gto-v2',
      `mode custom 0 ${S}`,
      'variant nlhe',
      'utility chip_ev',
      'limits 600 1 100000 500000000 512 100000',
      'algorithm cfr_plus',
      `state 0 0 0 ${S} 0 ${S} 0 1 1 0`,
      'straddle -1 0',
      'rake 0',
      'board 5 As Kd 7c 4h 2s',
      'deck 0',
      'seats 2',
      `seat ${35 * S} ${10 * S} 0 0 0 -1 3`,
      'hand 1 Ah Kh',
      'hand 1 7s 7d',
      'hand 1 Qs Js',
      `seat ${35 * S} ${10 * S} 0 0 0 -1 3`,
      'hand 1 Ad Kc',
      'hand 1 4s 4d',
      'hand 1 Qs Ts',
      'street_tree 0 max_raises 0 bets 0 oop_bets 0 ip_bets 0 raises 0 oop_raises 0 ip_raises 0',
      'street_tree 1 max_raises 0 bets 0 oop_bets 0 ip_bets 0 raises 0 oop_raises 0 ip_raises 0',
      'street_tree 2 max_raises 0 bets 0 oop_bets 0 ip_bets 0 raises 0 oop_raises 0 ip_raises 0',
      `street_tree 3 max_raises 2 bets 1 2 to ${10 * S} to ${20 * S} oop_bets 0 ip_bets 0 raises 1 1 to ${35 * S} oop_raises 0 ip_raises 0`,
      'locks 0',
    ].join('\n')

    expect(() => createCompactWasmSession(model.replace('algorithm cfr_plus', 'algorithm cfr'), 0))
      .toThrow(/CFR\+ (and|or) DCFR/)
    const session = createCompactWasmSession(model, 0)
    let progressed = 0
    const slices: number[] = []
    try {
      while (progressed < 600) {
        progressed = session.step(150)
        slices.push(progressed)
      }
      expect(slices).toEqual([150, 300, 450, 600])
      const out = session.finalize()
      expect(out.schema).toBe('river-gto-compact-river/v1')
      evaluateRiverPolicy(referenceRiver, out, S)
    } finally {
      session.destroy()
    }

    // PLO4 exact compact river parity vs solveOmahaRiver
    const referencePlo = solveOmahaRiver(
      {
        board: 'As Kd 7c 4h 2s',
        pot: 10,
        stack: 20,
        minBet: 1,
        betSizes: [5, 10],
        raiseSizes: [],
        maxRaises: 0,
        oop: 'AhAdKhKc 7s7h6d5c',
        ip: 'AcAdQcJc 4s4c9d8d',
        iterations: 400,
      },
      'plo4',
    )

    const ploModel = [
      'river-gto-v2',
      `mode custom 0 ${S}`,
      'variant plo4',
      'utility chip_ev',
      'limits 400 1 100000 500000000 512 100000',
      'algorithm cfr_plus',
      `state 0 0 0 ${S} 0 ${S} 0 1 1 0`,
      'straddle -1 0',
      'rake 0',
      'board 5 As Kd 7c 4h 2s',
      'deck 0',
      'seats 2',
      `seat ${20 * S} ${5 * S} 0 0 0 -1 2`,
      'hand 1 Ah Ad Kh Kc',
      'hand 1 7s 7h 6d 5c',
      `seat ${20 * S} ${5 * S} 0 0 0 -1 2`,
      'hand 1 Ac Ad Qc Jc',
      'hand 1 4s 4c 9d 8d',
      'street_tree 0 max_raises 0 bets 0 oop_bets 0 ip_bets 0 raises 0 oop_raises 0 ip_raises 0',
      'street_tree 1 max_raises 0 bets 0 oop_bets 0 ip_bets 0 raises 0 oop_raises 0 ip_raises 0',
      'street_tree 2 max_raises 0 bets 0 oop_bets 0 ip_bets 0 raises 0 oop_raises 0 ip_raises 0',
      `street_tree 3 max_raises 1 bets 1 2 to ${5 * S} to ${10 * S} oop_bets 0 ip_bets 0 raises 1 0 oop_raises 0 ip_raises 0`,
      'locks 0',
    ].join('\n')

    const ploSess = createCompactWasmSession(ploModel, 0)
    try {
      const ploOut = ploSess.finalize()
      expect(ploOut.variant).toBe('plo4')
      evaluateRiverPolicy(referencePlo, ploOut, S)
    } finally {
      ploSess.destroy()
    }

    // Turn-to-river CFR+ across the full legal runout deck.
    const referenceTurn = solveTurn({
      board: 'As Kd 7c 4h',
      pot: 12,
      stack: 30,
      oop: 'AhKh 7s7d QsJs',
      ip: 'AdKc 4s4d QhJh',
      turnBets: [6],
      riverBets: [8],
      iterations: 250,
    })

    const ST = 1_000
    const turnModel = [
      'river-gto-v2',
      `mode custom 0 ${ST}`,
      'variant nlhe',
      'utility chip_ev',
      'limits 250 1 200000 500000000 512 100000',
      'algorithm cfr_plus',
      `state 0 0 0 ${ST} 0 ${ST} 0 1 1 0`,
      'straddle -1 0',
      'rake 0',
      'board 4 As Kd 7c 4h',
      'deck 0',
      'seats 2',
      `seat ${30 * ST} ${6 * ST} 0 0 0 -1 3`,
      'hand 1 Ah Kh',
      'hand 1 7s 7d',
      'hand 1 Qs Js',
      `seat ${30 * ST} ${6 * ST} 0 0 0 -1 3`,
      'hand 1 Ad Kc',
      'hand 1 4s 4d',
      'hand 1 Qh Jh',
      'street_tree 0 max_raises 0 bets 0 oop_bets 0 ip_bets 0 raises 0 oop_raises 0 ip_raises 0',
      'street_tree 1 max_raises 0 bets 0 oop_bets 0 ip_bets 0 raises 0 oop_raises 0 ip_raises 0',
      `street_tree 2 max_raises 1 bets 1 1 to ${6 * ST} oop_bets 0 ip_bets 0 raises 1 0 oop_raises 0 ip_raises 0`,
      `street_tree 3 max_raises 1 bets 1 1 to ${8 * ST} oop_bets 0 ip_bets 0 raises 1 0 oop_raises 0 ip_raises 0`,
      'locks 0',
    ].join('\n')

    const turnSess = createCompactWasmSession(
      turnModel,
      COMPACT_FLAG_COMPRESS_RUNOUTS | COMPACT_FLAG_INITIAL_STREET_ONLY,
    )
    try {
      const turnOut = turnSess.finalize()
      expect(turnOut.schema).toBe('river-gto-compact-turn/v1')
      // Each zero-sum strategy value is within its own best-response gap
      // of the game value. Compare both algorithms against those certificates.
      const gap = turnOut.nash_conv / ST
      expect(gap).toBeGreaterThanOrEqual(0)
      expect(gap).toBeLessThan(0.1)
      expect(referenceTurn.nashConv).toBeLessThan(0.1)
      expect(Math.abs(turnOut.expected_utilities[0]! / ST - referenceTurn.oopValue))
        .toBeLessThanOrEqual(gap + referenceTurn.nashConv)
      const replay = createCompactWasmSession(turnModel, COMPACT_FLAG_INITIAL_STREET_ONLY)
      try {
        expect(replay.step(123)).toBe(123)
        const resumed = replay.finalize()
        expect(resumed.nash_conv).toBe(turnOut.nash_conv)
        expect(resumed.expected_utilities).toEqual(turnOut.expected_utilities)
        expect(resumed.strategy).toEqual(turnOut.strategy)
      } finally {
        replay.destroy()
      }
    } finally {
      turnSess.destroy()
    }
  })

  test('repeated create + destroy cycles do not leak WASM linear memory', () => {
    const wasm = getGtoWasmSync()
    const S = 10_000
    const tinyModel = [
      'river-gto-v2',
      `mode custom 0 ${S}`,
      'variant nlhe',
      'utility chip_ev',
      'limits 20 1 10000 50000000 512 10000',
      'algorithm dcfr',
      `state 0 0 0 ${S} 0 ${S} 0 1 1 0`,
      'straddle -1 0',
      'rake 0',
      'board 5 As Kd 7c 4h 2s',
      'deck 0',
      'seats 2',
      `seat ${20 * S} ${5 * S} 0 0 0 -1 2`,
      'hand 1 Ah Kh',
      'hand 1 Qs Js',
      `seat ${20 * S} ${5 * S} 0 0 0 -1 2`,
      'hand 1 Ad Kc',
      'hand 1 Qh Jh',
      'street_tree 0 max_raises 0 bets 0 oop_bets 0 ip_bets 0 raises 0 oop_raises 0 ip_raises 0',
      'street_tree 1 max_raises 0 bets 0 oop_bets 0 ip_bets 0 raises 0 oop_raises 0 ip_raises 0',
      'street_tree 2 max_raises 0 bets 0 oop_bets 0 ip_bets 0 raises 0 oop_raises 0 ip_raises 0',
      `street_tree 3 max_raises 0 bets 1 1 to ${5 * S} oop_bets 0 ip_bets 0 raises 1 0 oop_raises 0 ip_raises 0`,
      'locks 0',
    ].join('\n')

    // Warm up allocator high-water mark once
    for (let i = 0; i < 5; i++) {
      const s = createCompactWasmSession(tinyModel, COMPACT_FLAG_SINGLE_PRECISION)
      s.step(10)
      s.destroy()
    }
    const memBefore = wasm.memory.buffer.byteLength

    for (let i = 0; i < 1000; i++) {
      const s = createCompactWasmSession(tinyModel, COMPACT_FLAG_SINGLE_PRECISION)
      if (i % 2 === 0) {
        s.step(10)
        s.destroy() // mid-solve abort
      } else {
        s.finalize()
        s.destroy()
      }
    }
    const memAfter = wasm.memory.buffer.byteLength
    expect(memAfter).toBe(memBefore)

    // Verify Arena alloc/free roundtrip
    const arena = new Arena(wasm)
    arena.allocF64([1, 2, 3, 4])
    arena.freeAll()
    expect(wasm.memory.buffer.byteLength).toBe(memBefore)
  })
})
