import { describe, expect, test } from 'bun:test'
import { prepareWasmSolveContext } from '../../../app/data/public/browser-cfr/prepare.ts'
import { simulateHandProgression, simulatePostflopStreet } from '../../../app/data/public/hand-progression.ts'
import { prepareFullTreePlan } from '../../../app/services/implementations/full-tree-plan.ts'

const compact = { board: '2c3h4s', pot: 10, stack: 50, facingBetBb: 5, oopRange: 'KhKd', ipRange: 'QhQd' }
const table = { gametype: 'Cash6mGeneral_6mNL25R25', depth: '30', preflopActions: 'F-F-F-R2.5-C-C' }

describe('TypeScript inputs for WASM', () => {
  test.each([
    ['', 'preflop'], ['2c3h4s', 'flop'], ['2c3h4s5d', 'turn'], ['2c3h4s5d9c', 'river'],
  ] as const)('assigns board "%s" to %s', (board, street) => {
    expect(prepareWasmSolveContext({ ...compact, board }).street).toBe(street)
  })

  test.each(['2c', '2c3h', '2c3h4s5d9cTh', '2c2c4s'])('both solvers reject incomplete or invalid board %s', board => {
    expect(() => prepareWasmSolveContext({ ...compact, board })).toThrow()
    expect(() => prepareFullTreePlan({ ...table, board }, 'vanilla', 1)).toThrow('公共牌')
  })

  test('percentage raises use the pot after calling, absolute targets stay in BB, and the stack caps both', () => {
    const sizes = (context: ReturnType<typeof prepareWasmSolveContext>) =>
      context.uniqueActions.map(action => [action.code, action.sizeBb])
    expect(sizes(prepareWasmSolveContext({ ...compact, raiseSizes: [25, 75] })))
      .toEqual([['F', null], ['C', null], ['R10', 10], ['R20', 20]])
    for (const sizeUnit of ['bb', 'pot_pct'] as const) {
      const raiseSizes = sizeUnit === 'bb' ? [15, 25] : [50, 100]
      expect(sizes(prepareWasmSolveContext({ ...compact, sizeUnit, raiseSizes, stack: 18 })))
        .toEqual([['F', null], ['C', null], ['R15', 15], ['RAI', 18]])
    }
  })

  test('a reraise uses the street price even when the actor already contributed', () => {
    // OOP has put in 3 BB and faces 8 BB. The pot is 15 BB now and 20 BB after calling.
    const bettingNode = { price: 8000, increment: 5000, raises: 2, deadPot: 4000, seats: [
      { street: 3000, behind: 47000, committed: 3000, dead: 0, lastActed: 3000 },
      { street: 8000, behind: 42000, committed: 8000, dead: 0, lastActed: 8000 },
    ] }
    const ctx = prepareWasmSolveContext({ ...compact, bettingNode, raiseSizes: [100] })
    expect(ctx.uniqueActions.map(action => action.code)).toEqual(['F', 'C', 'R13', 'R28'])
  })

  test.each([
    ['Cash9mAnte_9mNL100R100', 'RAI-F-F-F-F-F-F-F', 48, 49, 48],
    ['Cash6mGeneral_6mNL25R25', 'RAI-F-F-F-F', 49, 50, 49],
    ['Cash6mGeneral_6mNL25R25', 'C-C-C-C-C', 49, 50, 0],
  ] as const)('computes the BB live stack and capped call at %s %s', (gametype, preflopActions, behind, cap, call) => {
    const state = simulateHandProgression({ gametype, depth: 50, preflopActions })
    expect(state.actorPos).toBe('BB')
    expect([state.actorStackBeforeBb, state.actorStreetStartStackBb, state.facingBetBb]).toEqual([behind, cap, call])
  })

  test('coverage deduplicates classes after board and opponent blockers', () => {
    const plan = prepareFullTreePlan({ ...table, board: '2c3h4s' }, 'vanilla', 1, null, {
      SB: 'AsQs,7c7d:0.25,7h7s:0.75,4s4d', BB: 'AsAh', BTN: 'JcJd',
    })
    expect(plan.actorPos).toBe('SB')
    expect(plan.combinationsBySeat.SB).toBe(2)
    expect(plan.actorRangeClasses).toBe(1)
  })

  test('an implicit uniform river range excludes every class containing a fully blocked rank', () => {
    const plan = prepareFullTreePlan({ ...table, board: 'AsAhAcAd2c', flopActions: 'X-X-X', turnActions: 'X-X-X' },
      'vanilla', 1, null, { SB: '*', BB: '*', BTN: '*' })
    expect(plan.combinationsBySeat.SB).toBe(47 * 46 / 2)
    expect(plan.actorRangeClasses).toBe(12 * 12)
  })
})

test('compact bet codes preserve distinct absolute amounts and fractional percentages', () => {
  for (const [sizeUnit, pot, betSizes, codes] of [
    ['bb', 10, [2.13, 2.4], ['R2.13', 'R2.4']],
    ['pot_pct', 100, [33.1, 33.4], ['B33.1', 'B33.4']],
    ['pot_pct', 10, [33, 75], ['B33', 'B75']],
  ] as const) {
    const ctx = prepareWasmSolveContext({ ...compact, pot, facingBetBb: 0, sizeUnit, betSizes: [...betSizes] })
    const bets = ctx.uniqueActions.filter(action => action.kind === 'bet')
    expect(bets.map(action => action.code)).toEqual([...codes])
    for (const bet of bets) {
      const street = simulatePostflopStreet(bet.code, ['BB', 'BTN'], pot, { BB: 50, BTN: 50 })
      expect(street.steps[0]).toMatchObject({ kind: 'bet', committedAfterBb: bet.sizeBb })
      expect(street.facingBetBb).toBe(bet.sizeBb!)
    }
  }
  expect(simulatePostflopStreet('R50.01', ['BB', 'BTN'], 10, { BB: 50, BTN: 50 }).invalidAction).toBe('R50.01')
  expect(simulatePostflopStreet('R2.13-R4.26', ['BB', 'BTN'], 10).steps.map(s => s.kind)).toEqual(['bet', 'raise'])
})

test('percentage sizing preserves a fractional all-in cap on bets and raises', () => {
  for (const [stack, facingBetBb] of [[10.04, 0], [10.04, 5], [0.73, 0]] as const) {
    const ctx = prepareWasmSolveContext({ ...compact, pot: 20, stack, facingBetBb, betSizes: [75], raiseSizes: [75] })
    expect(ctx.uniqueActions.at(-1)).toMatchObject({ kind: 'allin', code: 'RAI', sizeBb: stack })
  }
})
