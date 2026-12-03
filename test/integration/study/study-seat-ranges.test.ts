import { afterAll, expect, test } from 'bun:test'

import { getProfileSpec } from '../../../app/data/gto/profile-specs.ts'
import { solveFullTree, type FullTreePlan } from '../../../app/data/public/full-tree.ts'
import { cards, cardText, handClass, parseRange } from '../../../app/data/public/poker.js'
import { cash6Max100BbChart } from '../../../app/data/public/cash-6max-100bb-reference.ts'
import { BB_VS_BTN_REFERENCE, BTN_VS_BB_THREE_BET_REFERENCE } from '../../../app/data/public/bb-vs-btn-reference.ts'
import { getGtoWasmSync, nativeCardToJs } from '../../../app/data/public/wasm-solver.ts'
import { createDrizzleStorageContext } from '../../../app/data/storage/index.ts'
import { createAppRouter } from '../../../app/router.ts'

const storage = createDrizzleStorageContext({ workbenchDbPath: ':memory:', gtoDbPath: ':memory:', seedDefaults: true })
const app = createAppRouter({ storage })
afterAll(() => storage.close())

const gametype = 'Cash6mGeneral_6mNL25R25'
const opening = { preflop_actions: '', board: '', history_spot: '0' }
const threeWayFlop = { preflop_actions: 'F-F-F-R2.5-C-C', board: '5hKs6d', history_spot: '0' }

function planRequest(node: Record<string, string>, seatRanges?: unknown) {
  const query = new URLSearchParams({
    gametype, depth: '30', cache_policy: 'bypass', full_tree_algorithm: 'cfr_plus', full_tree_iterations: '1', ...node,
  })
  const route = seatRanges === undefined ? 'spot-solution' : 'full-tree-plan'
  return app.fetch(new Request(`http://127.0.0.1/solutions/${route}/?${query}`, seatRanges === undefined ? {} : {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ seatRanges }),
  }))
}

async function readPlan(node: Record<string, string>, seatRanges?: Record<string, string>): Promise<FullTreePlan> {
  const response = await planRequest(node, seatRanges)
  const body = await response.json() as { plan?: FullTreePlan; error?: string }
  expect({ status: response.status, error: body.error }).toEqual({ status: 200, error: undefined })
  return body.plan!
}

function seatHands(plan: FullTreePlan, position: string, profile = gametype) {
  const lines = plan.model.split('\n')
  const seats = lines.flatMap((line, index) => line.startsWith('seat ') ? [index] : [])
  const start = seats[getProfileSpec(profile).seats.indexOf(position)]!
  const count = Number(lines[start]!.split(' ').at(-1))
  return lines.slice(start + 1, start + 1 + count).map((line) => {
    const [, weight, ...hole] = line.split(' ')
    return { combo: hole.toSorted().join(''), weight: Number(weight) }
  }).toSorted((a, b) => a.combo.localeCompare(b.combo))
}

function expectSeatRange(plan: FullTreePlan, seat: string, range: string, board: string) {
  const actual = seatHands(plan, seat).map(({ combo, weight }) => {
    const [a, b] = cards(combo)
    return `${handClass(a!, b!)}:${weight}`
  })
  const expected = parseRange(range, cards(board)).map(({ a, b, w }) => `${handClass(a, b)}:${w}`)
  expect(actual.sort()).toEqual(expected.sort())
}

function rootHole(informationSet: string) {
  return informationSet.split('|')[0]!.split(',').filter(Boolean).map((card) => nativeCardToJs(Number(card)))
}

function exactHoles(plan: FullTreePlan) {
  const output = solveFullTree(plan, getGtoWasmSync())
  return output.rows.map(({ information_set }) => rootHole(information_set).map(cardText).sort().join('')).sort()
}

test('six-seat Study preflop overrides reach the full-tree WASM without changing its automatic plan', async () => {
  const automatic = await readPlan(opening)
  const custom = await readPlan(opening, { UTG: 'AsAd:0.75,AhAc:0.25', HJ: 'KhKd:0.5', CO: ' ' })
  expect(automatic.sampledOpening).toBe(true)
  expect(custom.sampledOpening).toBeUndefined()
  expect(custom).toMatchObject({
    actorPos: 'UTG', sampledStudy: true, actorRangeClasses: 1,
    combinationsBySeat: { UTG: 2, HJ: 1, CO: 1326 },
  })
  expect(seatHands(custom, 'UTG')).toEqual([{ combo: 'AcAh', weight: 0.25 }, { combo: 'AdAs', weight: 0.75 }])
  expect(seatHands(custom, 'HJ')).toEqual([{ combo: 'KdKh', weight: 0.5 }])
  expect(seatHands(custom, 'CO')).toEqual(seatHands(automatic, 'CO'))
  const result = solveFullTree(custom, getGtoWasmSync())
  expect(result.sampledStudy?.updateRule).toBe('cfr_plus')
  expect(result.rows.map(({ information_set }) => {
    const [a, b] = rootHole(information_set)
    return handClass(a!, b!)
  })).toEqual(['AA'])
  expect(await readPlan(opening)).toEqual(automatic)
}, 25_000)

test('Study passes the selected SB completion and BB defense frequencies to the WASM plan', async () => {
  const sb = cash6Max100BbChart('SB')!.open
  for (const [sbRange, bbRange] of [[sb.range, BB_VS_BTN_REFERENCE.range], [sb.callRange, BB_VS_BTN_REFERENCE.callRange]] as const) {
    const plan = await readPlan(opening, { SB: sbRange, BB: bbRange })
    expectSeatRange(plan, 'SB', sbRange, '')
    expectSeatRange(plan, 'BB', bbRange, '')
  }
}, 25_000)

test('NL25 30 BB BTN versus BB flop uses the opening preset and sourced call weights in the native model', async () => {
  const node = { preflop_actions: 'F-F-F-R2.5-F-C', board: 'Ts7h3s', history_spot: '0' }
  const plan = await readPlan(node)
  const chart = cash6Max100BbChart('BTN')!
  expectSeatRange(plan, 'BTN', chart.open.range, node.board)
  expectSeatRange(plan, 'BB', BB_VS_BTN_REFERENCE.callRange, node.board)
  const custom = await readPlan(node, { BB: 'AhAc:0.6' })
  const btnHands = parseRange(chart.open.range, cards(`${node.board}AhAc`)).length
  expect(custom.combinationsBySeat).toMatchObject({ BB: 1, BTN: btnHands })
  expect(seatHands(custom, 'BB').map(({ weight }) => weight)).toEqual([0.6])
}, 25_000)

test('NL25 30 BB three-bet flop sends separate BB raise and BTN call weights to the native model', async () => {
  const node = { preflop_actions: 'F-F-F-R2.5-F-R8-C', board: 'Ts7h3s', history_spot: '0' }
  const plan = await readPlan(node)
  expectSeatRange(plan, 'BTN', BTN_VS_BB_THREE_BET_REFERENCE.callRange, node.board)
  expectSeatRange(plan, 'BB', BB_VS_BTN_REFERENCE.raiseRange, node.board)
}, 25_000)

test('three-way Study flop applies exact weights after removing board blockers and restores original suits in WASM rows', async () => {
  const automatic = await readPlan(threeWayFlop)
  const ranges = { SB: 'AsAd:0.75,AhAc:0.25,KhKs:0.5', BB: 'QhQc:0.5', BTN: 'JcJd:0.5' }
  const custom = await readPlan(threeWayFlop, ranges)
  expect(custom).toMatchObject({
    actorPos: 'SB', actorRangeClasses: 1, canonicalSuitToOriginal: [1, 2, 3, 0],
    combinationsBySeat: { SB: 2, BB: 1, BTN: 1 },
  })
  expect(seatHands(custom, 'SB')).toEqual([{ combo: 'AcAh', weight: 0.75 }, { combo: 'AdAs', weight: 0.25 }])
  expect(seatHands(custom, 'BB')).toEqual([{ combo: 'QdQs', weight: 0.5 }])
  expect(seatHands(custom, 'BTN')).toEqual([{ combo: 'JdJh', weight: 0.5 }])
  expect(exactHoles(custom)).toEqual(['AcAh', 'AdAs'])

  const uniform = await readPlan(threeWayFlop, { SB: '*', BB: ' ' })
  expect(uniform.combinationsBySeat.SB).toBe(1176)
  // The native model supports an implicit uniform range as well as an explicit one.
  expect(seatHands(uniform, 'SB').every(({ weight }) => weight === 1)).toBe(true)
  expect(seatHands(uniform, 'BB')).toEqual(seatHands(automatic, 'BB'))
}, 25_000)

for (const [cards, actorHole, opponentHole, wrongWidth] of [
  [4, 'AcAdJhTh', 'QsQd9h8c', 'AcAdJhTh7s'],
  [5, 'AcAdJhTh7s', 'QsQd9h8c6s', 'AcAdJhTh'],
] as const) {
  test(`PLO${cards} Study sends exact preflop holdings to WASM and rejects a different hole-card count`, async () => {
    const profile = `PLO${cards}Cash6m500zSimpleAI`
    const node = { ...opening, gametype: profile, depth: '100' }
    const plan = await readPlan(node, { UTG: `${actorHole}:0.75`, HJ: `${opponentHole}:0.5` })
    const sorted = (hole: string) => hole.match(/.{2}/g)!.sort().join('')
    expect(plan).toMatchObject({ actorPos: 'UTG', sampledStudy: true, combinationsBySeat: { UTG: 1, HJ: 1 } })
    expect(seatHands(plan, 'UTG', profile)).toEqual([{ combo: sorted(actorHole), weight: 0.75 }])
    expect(seatHands(plan, 'HJ', profile)).toEqual([{ combo: sorted(opponentHole), weight: 0.5 }])
    expect(exactHoles(plan)).toEqual([sorted(actorHole)])
    expect((await planRequest(node, { UTG: wrongWidth })).status).toBe(422)
  }, 25_000)
}

test('PLO5 Study can deal two disjoint exact flop holdings with four action-conditioned folded seats', async () => {
  const plan = await readPlan({
    gametype: 'PLO5Cash6m500zSimpleAI', depth: '100', board: 'AsKd7c',
    preflop_actions: 'F-F-F-R2.5-F-C', history_spot: '0',
  }, { BB: 'AcAdJhTh8s:0.75', BTN: 'QsQd9h8c6s:0.5' })
  expect(plan).toMatchObject({ actorPos: 'BB', combinationsBySeat: { BB: 1, BTN: 1 } })
  expect(exactHoles(plan)).toEqual(['8sAcAdJhTh'])
}, 25_000)

test('custom full-tree plan rejects malformed, empty, blocked and misassigned ranges', async () => {
  for (const payload of [[], { SB: 1 }]) {
    expect((await planRequest(threeWayFlop, payload)).status).toBe(400)
  }
  for (const ranges of [
    { SB: 'AA,invalid' }, { SB: 'AA:0' }, { SB: 'KhKs' }, { UTG: 'AA' }, { MP: 'AA' }, { SB: 'AsAd', BB: 'AsAh' },
  ]) {
    const response = await planRequest(threeWayFlop, ranges)
    expect({ ranges, status: response.status }).toEqual({ ranges, status: 422 })
    const body = await response.json()
    expect(body.error).toBeTruthy()
    expect(body.plan).toBeUndefined()
  }
})

test('coverage counts the classes actually serialized after required opponent blockers', async () => {
  const plan = await readPlan(threeWayFlop, { SB: 'AsQs,7c7d', BB: 'AsAh', BTN: 'JcJd' })
  expect(plan.actorRangeClasses).toBe(1)
  expect(plan.combinationsBySeat.SB).toBe(1)
  expect(exactHoles(plan)).toEqual(['7c7d'])
})
