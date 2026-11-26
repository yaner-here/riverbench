import { describe, expect, test } from 'bun:test'

import { gradeRangeBuilderGrid, solveCustomSpotInBrowser } from '../app/data/public/browser-cfr.ts'
import { router } from '../app/router.ts'

describe('Browser real-time CFR Web Worker solver', () => {
  test('computes valid equilibrium strategy, EV, equity, and nodelocking in browser engine', () => {
    const base = solveCustomSpotInBrowser({
      board: 'As Kd 7c 4h 2s',
      pot: 14.5,
      stack: 35,
      oopRange: 'AA,KK,QQ,AKs,AQs,KQs,77,44',
      ipRange: 'AA,KK,QQ,JJ,AKs,AQs,AQo,KQs,JTs',
      betSizes: [33, 75, 125],
      iterations: 200,
      actor: 'OOP',
    })

    expect(base.solvedInBrowser).toBe(true)
    expect(base.exactPrecomputed).toBe(false)
    expect(base.actions.map((a) => a.code)).toEqual(['X', 'B33', 'B75', 'B125'])
    expect(base.matrix.AA.combos).toBeGreaterThan(0)
    expect(base.combos.length).toBeGreaterThan(10)
    expect(base.breakdown.length).toBeGreaterThan(0)
    expect(base.blockers.length).toBe(5)

    // Test Nodelocking override locks AA exclusively to B125
    const locked = solveCustomSpotInBrowser({
      board: 'As Kd 7c 4h 2s',
      pot: 14.5,
      stack: 35,
      oopRange: 'AA,KK,QQ,AKs,AQs,KQs,77,44',
      ipRange: 'AA,KK,QQ,JJ,AKs,AQs,AQo,KQs,JTs',
      betSizes: [33, 75, 125],
      iterations: 160,
      actor: 'OOP',
      locks: [{ hand: 'AA', probs: { X: 0, B33: 0, B75: 0, B125: 1 } }],
    })
    expect(locked.matrix.AA.locked).toBe(true)
    expect(locked.matrix.AA.probs.B125).toBeCloseTo(1, 3)

    // Test Range Builder grading
    const userGrid: Record<string, Record<string, number>> = {
      AA: { ...base.matrix.AA.probs },
      KK: { ...base.matrix.KK.probs },
    }
    const grade = gradeRangeBuilderGrid(userGrid, base.matrix, 'medium')
    expect(grade.gradedCells).toBe(169)
    expect(grade.accuracyPct).toBeGreaterThanOrEqual(85)
  })

  test('serves cfr-worker.ts and solver-client.ts cleanly under Remix asset boundary', async () => {
    for (const p of [
      '/assets/app/data/public/browser-cfr.ts',
      '/assets/app/data/public/cfr-worker.ts',
      '/assets/app/data/public/solver-client.ts',
    ]) {
      const res = await router.fetch(new Request('http://127.0.0.1' + p))
      expect(res.status).toBe(200)
      expect(res.headers.get('content-type')).toContain('javascript')
    }
  })

  test('runBrowserCfrSolve falls back cleanly to main-thread solver if Web Worker fails', async () => {
    const { runBrowserCfrSolve } = await import('../app/data/public/solver-client.ts')
    const prevWorker = (globalThis as Record<string, unknown>).Worker
    class BrokenWorker {
      onerror: ((ev: unknown) => void) | null = null
      onmessage: ((ev: unknown) => void) | null = null
      onmessageerror: ((ev: unknown) => void) | null = null
      postMessage() {
        queueMicrotask(() => {
          this.onerror?.(new Error('404 failed'))
        })
      }
    }
    ;(globalThis as Record<string, unknown>).Worker = BrokenWorker
    try {
      const solved = await runBrowserCfrSolve({
        board: 'Tc2s2d8h',
        pot: 9.1,
        stack: 95,
        oopRange: 'AA,KK,QQ,AKs',
        ipRange: 'AA,KK,QQ,JJ,AKs',
        betSizes: [33, 75],
        iterations: 40,
        actor: 'IP',
      })
      expect(solved.solvedInBrowser).toBe(true)
      expect(solved.actions.length).toBeGreaterThanOrEqual(2)
    } finally {
      ;(globalThis as Record<string, unknown>).Worker = prevWorker
    }
  })
})
