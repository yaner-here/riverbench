import { expect, test } from 'bun:test'
import { gradeRangeBuilderGrid, solveCustomSpotInBrowser } from '../app/data/public/browser-cfr.ts'
import { grid } from '../app/data/public/poker.js'
import { runRangeBuilderGrade } from '../app/data/public/solver-client.ts'
import {
  createRangeHistory,
  mapUserGridToSpotActions,
  paintRangeCell,
  pushRangeSnapshot,
  redoRangeHistory,
  undoRangeHistory,
} from '../app/actions/practice/public/range-builder-engine.ts'

test('Range Builder drag-paint undo/redo stack & GTO grading work end-to-end', async () => {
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

  const solved = solveCustomSpotInBrowser({
    board: '',
    pot: 1.5,
    stack: 100,
    oopRange: 'AA,KK,QQ,AKs',
    ipRange: 'AA,KK,QQ',
    iterations: 60,
    actor: 'OOP',
    facingBetBb: 1,
  })
  const mapped = mapUserGridToSpotActions({ AA: { [solved.actions[2]?.code ?? 'C']: 1 } }, solved.actions)
  const origWorker = globalThis.Worker
  ;(globalThis as any).Worker = undefined
  try {
    const grade = await runRangeBuilderGrade(mapped, solved.matrix, 'medium')
    expect(grade.gradedCells).toBe(169)
    expect(grade.accuracyPct).toBeGreaterThanOrEqual(0)
    expect(grade.accuracyPct).toBeLessThanOrEqual(100)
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

test('the grading denominator excludes untouched cells from the 169-hand grid', () => {
  const active = new Set(grid.slice(0, 20))
  const solution = Object.fromEntries(grid.map((hand) => [hand, { probs: { F: 0, R12: Number(active.has(hand)) } }]))
  const allWrong = Object.fromEntries([...active].map((hand) => [hand, { F: 1 }]))
  expect(gradeRangeBuilderGrid(allWrong, solution, 'medium')).toMatchObject({ gradedCells: 20, accuracyPct: 0 })
})
