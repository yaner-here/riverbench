import { describe, expect, test } from 'bun:test'

import { solveCustomSpotInBrowser } from '../app/data/public/browser-cfr.ts'

describe('Phase 3: WASM PLO4/PLO5 and exact Turn+River modes', () => {
  test('PLO4 and PLO5 river spots solve in browser engine with Omaha buckets', () => {
    for (const variant of ['plo4', 'plo5'] as const) {
      const res = solveCustomSpotInBrowser({
        board: 'As Kd 7c 4h 2s',
        pot: 10,
        stack: 40,
        variant,
        oopRange: '*',
        ipRange: '*',
        iterations: 60,
        actor: 'OOP',
      })
      expect(res.variant).toBe(variant)
      expect(res.solverBackend).toBe('wasm_fast_cfr')
      expect(res.ploBuckets && Object.keys(res.ploBuckets).length).toBeGreaterThan(0)
      expect(res.combos.length).toBeGreaterThan(0)
      // Pot-limit: no bet may exceed the pot
      for (const a of res.actions) if (a.sizeBb != null) expect(a.sizeBb).toBeLessThanOrEqual(10)
      const freqSum = res.actions.reduce((s, a) => s + a.totalFreq, 0)
      expect(freqSum).toBeCloseTo(1, 2)
    }
  })

  test('exact precision mode runs compact DCFR on turn and river boards', () => {
    for (const board of ['As Kd 7c 4h', 'As Kd 7c 4h 2s']) {
      const res = solveCustomSpotInBrowser({
        board,
        pot: 12,
        stack: 30,
        oopRange: 'AhKh,7s7d,QsJs,AcQc',
        ipRange: 'AdKc,4s4d,QhJh,TT',
        betSizes: [50],
        iterations: 60,
        precisionMode: 'exact',
        actor: 'OOP',
      })
      expect(res.solverBackend).toBe('wasm_compact_dcfr')
      expect(res.actions.length).toBeGreaterThanOrEqual(2)
      const freqSum = res.actions.reduce((s, a) => s + a.totalFreq, 0)
      expect(freqSum).toBeCloseTo(1, 2)
      expect(Number.isFinite(res.avgEv)).toBe(true)
      expect(res.exploitabilityBb100).toBeGreaterThanOrEqual(0)
    }
  })
})
