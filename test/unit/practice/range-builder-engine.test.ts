import { expect, test } from 'bun:test'
import { gradeRangeBuilderGrid } from '../../../app/data/public/browser-cfr.ts'
import { grid } from '../../../app/data/public/poker.js'
import { runRangeBuilderGrade } from '../../../app/data/public/solver-client.ts'
import {
  createRangeHistory,
  mapUserGridToSpotActions,
  paintRangeCell,
  pushRangeSnapshot,
  rangePaintGroups,
  redoRangeHistory,
  undoRangeHistory,
} from '../../../app/features/practice/public/range-builder/engine.ts'

test.each([
  ['connectors', 24, ['AKo', 'T9o', '32s'], ['A2s', 'TT', 'T8s']],
  ['pairs', 13, ['AA', 'TT', '22'], ['AKs', 'AKo']],
  ['suited', 78, ['AKs', 'A2s', '32s'], ['AA', 'AKo']],
  ['highCard', 105, ['A2s', 'T9o', 'TT'], ['99', '98s']],
  ['twoHighCards', 25, ['ATo', 'QJs', 'TT'], ['A9s', 'T9o', '99']],
  ['suitedAces', 12, ['AKs', 'A2s'], ['AA', 'AKo', 'KQs']],
  ['suitedConnectors', 12, ['AKs', '32s'], ['AKo', 'A2s', 'T8s']],
] as const)('%s selects the expected Hold’em hand classes', (group, count, included, excluded) => {
  const hands = rangePaintGroups[group]
  expect(hands).toHaveLength(count)
  for (const hand of included) expect(hands).toContain(hand)
  for (const hand of excluded) expect(hands).not.toContain(hand)
})

test('undo and redo restore the painted range grid', () => {
  let h = createRangeHistory({})
  const s1 = paintRangeCell(h.present, 'AA', 'R2.5', 'Raise', 100)
  h = pushRangeSnapshot(h, s1)
  const s2 = paintRangeCell(h.present, 'KK', 'R2.5', 'Raise', 50)
  h = pushRangeSnapshot(h, s2)
  expect(Object.keys(h.present)).toEqual(['AA', 'KK'])

  h = undoRangeHistory(h)
  expect(Object.keys(h.present)).toEqual(['AA'])
  h = undoRangeHistory(h)
  expect(Object.keys(h.present)).toEqual([])
  h = redoRangeHistory(h)
  expect(Object.keys(h.present)).toEqual(['AA'])
})

test('without a Worker, range grading scores one correct and one wrong cell at 50 percent', async () => {
  const actions = [{ code: 'F', kind: 'fold' }, { code: 'R3', kind: 'raise' }]
  const mapped = mapUserGridToSpotActions({ AA: { Raise: 1 } }, actions)
  const raise = { probs: { F: 0, R3: 1 } }
  const origWorker = globalThis.Worker
  ;(globalThis as any).Worker = undefined
  try {
    expect(await runRangeBuilderGrade(mapped, { AA: raise, KK: raise }, 'medium')).toEqual({
      accuracyPct: 50,
      gradedCells: 2,
      mistakes: [{ hand: 'KK', delta: 100 }],
    })
  } finally {
    globalThis.Worker = origWorker
  }
})

test('painting a third action keeps a normalized range cell', () => {
  let cellState = paintRangeCell({}, 'AKs', 'R2.5', 'Raise', 60)
  cellState = paintRangeCell(cellState, 'AKs', 'C', 'Call', 40)
  cellState = paintRangeCell(cellState, 'AKs', 'R7.5', 'Raise', 50)
  const sum = Object.values(cellState.AKs ?? {}).reduce((a, b) => a + b, 0)
  expect(sum).toBeCloseTo(1, 3)
})

test('reference comparison keeps explicit raise sizes and maps unmatched weights once', () => {
  const actions = [{ code: 'F', kind: 'fold' }, { code: 'R2.5', kind: 'raise' }, { code: 'R4', kind: 'raise' }]
  const mapped = mapUserGridToSpotActions({ AA: { R4: 1 }, KK: { Raise: 0.3, R4: 0.5 } }, actions)
  expect(mapped.AA).toEqual({ 'R2.5': 0, R4: 1, F: 0 })
  expect(mapped.KK).toEqual({ 'R2.5': 0.3, R4: 0.5, F: 0.2 })
})

test('live assessment counts differences below the practice grading tolerance', () => {
  const draft = { AA: { F: 0.05, R3: 0.95 } }
  const reference = { AA: { probs: { F: 0, R3: 1 } } }
  expect(gradeRangeBuilderGrid(draft, reference, 'exact')).toEqual({
    accuracyPct: 95,
    gradedCells: 1,
    mistakes: [{ hand: 'AA', delta: 5 }],
  })
})

test('the grading denominator excludes untouched cells from the 169-hand grid', () => {
  const active = new Set(grid.slice(0, 20))
  const solution = Object.fromEntries(grid.map((hand) => [hand, { probs: { F: 0, R12: Number(active.has(hand)) } }]))
  const allWrong = Object.fromEntries([...active].map((hand) => [hand, { F: 1 }]))
  expect(gradeRangeBuilderGrid(allWrong, solution, 'medium')).toMatchObject({ gradedCells: 20, accuracyPct: 0 })
})
