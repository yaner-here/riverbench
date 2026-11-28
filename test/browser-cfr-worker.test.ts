import { describe, expect, test } from 'bun:test'

import {
  gradeRangeBuilderGrid,
  isCfrAbortError,
  solveCustomSpotAsync,
  solveCustomSpotInBrowser,
} from '../app/data/public/browser-cfr.ts'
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

    // Genuine 2-player CFR+ verification: locking value hands (AA, KK, AKs) to 100% Check
    // removes traps/nut bets from B125, shifting Villain's counter-response and changing unlocked hands' action EVs!
    const lockedTraps = solveCustomSpotInBrowser({
      board: 'As Kd 7c 4h 2s',
      pot: 14.5,
      stack: 35,
      oopRange: 'AA,KK,QQ,AKs,AQs,KQs,77,44',
      ipRange: 'AA,KK,QQ,JJ,AKs,AQs,AQo,KQs,JTs',
      betSizes: [33, 75, 125],
      iterations: 200,
      actor: 'OOP',
      locks: [
        { hand: 'AA', probs: { X: 1, B33: 0, B75: 0, B125: 0 } },
        { hand: 'KK', probs: { X: 1, B33: 0, B75: 0, B125: 0 } },
        { hand: 'AKs', probs: { X: 1, B33: 0, B75: 0, B125: 0 } },
      ],
    })
    expect(lockedTraps.matrix['44'].actionEvs.B125).not.toBe(base.matrix['44'].actionEvs.B125)

    // Genuine tree-geometry EQR: on identical ranges, IP realizes strictly more equity than OOP (never hardcoded 1.08/0.93)
    const ipSym = solveCustomSpotInBrowser({
      board: 'As Kd 7c 4h 2s',
      pot: 10,
      stack: 30,
      oopRange: 'AA,KK,QQ,JJ,TT,99,AKs,KQs,76s,65s',
      ipRange: 'AA,KK,QQ,JJ,TT,99,AKs,KQs,76s,65s',
      betSizes: [50, 100],
      iterations: 200,
      actor: 'IP',
    })
    const oopSym = solveCustomSpotInBrowser({
      board: 'As Kd 7c 4h 2s',
      pot: 10,
      stack: 30,
      oopRange: 'AA,KK,QQ,JJ,TT,99,AKs,KQs,76s,65s',
      ipRange: 'AA,KK,QQ,JJ,TT,99,AKs,KQs,76s,65s',
      betSizes: [50, 100],
      iterations: 200,
      actor: 'OOP',
    })
    expect(ipSym.avgEqr).toBeGreaterThan(oopSym.avgEqr)
    // Polarized OOP range (nuts + bluffs vs condensed bluff-catchers) achieves > 1.0 EQR even OOP, proving EQR is never hardcoded
    const polarOop = solveCustomSpotInBrowser({
      board: 'As Kd 7c 4h 2s',
      pot: 10,
      stack: 30,
      oopRange: 'AA,77,65s,54s',
      ipRange: 'QQ,JJ,TT,99',
      betSizes: [75, 125],
      iterations: 200,
      actor: 'OOP',
    })
    expect(polarOop.avgEqr).toBeGreaterThan(1.1)

    // Test Range Builder grading (M10: scores only active GTO or user-painted cells, not empty 0-weight cells)
    const userGrid: Record<string, Record<string, number>> = {
      AA: { ...base.matrix.AA.probs },
      KK: { ...base.matrix.KK.probs },
    }
    const grade = gradeRangeBuilderGrid(userGrid, base.matrix, 'medium')
    expect(grade.gradedCells).toBe(8)
    expect(grade.accuracyPct).toBeLessThan(85)

    // M11: reach normalizes by actual combo count (pairs=6, suited=4, offsuit=12)
    const fullReach = solveCustomSpotInBrowser({
      board: '',
      pot: 6,
      stack: 100,
      oopRange: 'AA,AKs,AQo',
      ipRange: '',
      iterations: 40,
      actor: 'OOP',
    })
    expect(fullReach.matrix.AA.reach).toBe(1)
    expect(fullReach.matrix.AKs.reach).toBe(1)
    expect(fullReach.matrix.AQo.reach).toBe(1)
  })

  test('rejects empty or mutually blocked ranges and keeps the one legal AA suit combination', () => {
    const request = { board: '8s7h6d2c3s', pot: 6, stack: 12, betSizes: [50], iterations: 4 }
    expect(() => solveCustomSpotInBrowser({ ...request, oopRange: '8s7h', ipRange: 'KK' })).toThrow('OOP 范围')
    expect(() => solveCustomSpotInBrowser({ ...request, oopRange: 'QQ', ipRange: 'KK:0' })).toThrow('IP 范围')
    for (const precisionMode of ['fast', 'exact'] as const) {
      expect(() => solveCustomSpotInBrowser({ ...request, oopRange: 'AsAh', ipRange: 'AsKd', precisionMode }))
        .toThrow('双方范围没有可同时发出的底牌')
      const result = solveCustomSpotInBrowser({ ...request, oopRange: 'AsAh,AdAc', ipRange: 'AsKd', precisionMode })
      expect(result.combos.map((combo) => combo.combo)).toEqual(['AdAc'])
      expect(result.matrix.AA.combos).toBe(1)
    }
    const wide = solveCustomSpotInBrowser({ ...request, oopRange: '*', ipRange: 'AsAh' })
    expect(wide.combos.filter((combo) => combo.hand === 'AA').map((combo) => combo.combo)).toEqual(['AdAc'])
    expect(Object.values(wide.matrix).filter((cell) => cell.combos > 0)).toHaveLength(169)
  })

  test('retains all eligible fast flop classes and preserves small positive range weights', () => {
    const request = { board: 'Ts7h3s', pot: 6, stack: 12, betSizes: [50], iterations: 4 }
    const wide = solveCustomSpotInBrowser({ ...request, oopRange: '*', ipRange: 'KK,QQ,AKs' })
    expect(Object.values(wide.matrix).filter((cell) => cell.combos > 0)).toHaveLength(169)

    const tiny = solveCustomSpotInBrowser({ ...request, oopRange: 'AsAh:0.0001,KK', ipRange: 'QQ' })
    expect(tiny.matrix.AA.combos).toBeCloseTo(0.0001, 10)
    expect(tiny.matrix.AA.reach).toBeGreaterThan(0)
    expect(tiny.combos.find((combo) => combo.combo === 'AsAh')?.weight).toBe(0.0001)
    expect(Object.values(tiny.matrix.AA.probs).reduce((total, probability) => total + probability, 0)).toBeCloseTo(1, 3)
  })

  test('exact browser locks follow legal native targets regardless of requested size order', () => {
    const request = {
      board: '8s7h6d2c3s', pot: 6, stack: 20, oopRange: 'KhKc', ipRange: 'AdAc',
      precisionMode: 'exact' as const, iterations: 40,
    }
    for (const betSizes of [[100, 40], [40, 100]]) {
      const result = solveCustomSpotInBrowser({ ...request, betSizes, locks: [{ hand: 'KK', probs: { B100: 1 } }] })
      expect(result.matrix.KK.probs).toMatchObject({ B40: 0, B100: 1 })
      expect(result.matrix.KK.ev).toBeCloseTo(-6, 2)
    }
    const legal = solveCustomSpotInBrowser({
      ...request, betSizes: [10, 20, 30], locks: [{ hand: 'KK', probs: { B20: 1 } }],
    })
    expect(legal.actions.map((action) => action.code)).toEqual(['X', 'B20', 'B30'])
    expect(legal.matrix.KK.probs.B20).toBe(1)
  })

  test('enforces facing raise sizing/min-raise/allin dedup (H10), flop combo parity (H9), hand classification (M9), and Range Builder denominator (M10)', () => {
    // H10: uses raiseSizes, enforces min-raise (facing * 2), clamps to stack, deduplicates RAI
    const facing = solveCustomSpotInBrowser({
      board: 'As Kd 7c',
      pot: 6,
      stack: 15,
      oopRange: 'AA,KK,QQ',
      ipRange: 'AA,KK,QQ',
      betSizes: [33, 75],
      raiseSizes: [33, 200],
      facingBetBb: 6,
      iterations: 60,
      actor: 'OOP',
    })
    expect(facing.actions.map((a) => a.code)).toEqual(['F', 'C', 'R12', 'RAI'])
    expect(facing.actions[3]).toMatchObject({ code: 'RAI', kind: 'allin', sizeBb: 15 })

    const shortAllin = solveCustomSpotInBrowser({
      board: 'As Kd 7c',
      pot: 6,
      stack: 12,
      oopRange: 'AA,KK',
      ipRange: 'AA,KK',
      raiseSizes: [50, 150],
      facingBetBb: 6,
      iterations: 40,
      actor: 'OOP',
    })
    expect(shortAllin.actions.filter((a) => a.kind === 'allin')).toHaveLength(1)
    expect(shortAllin.actions.map((a) => a.code)).toEqual(['F', 'C', 'RAI'])

    // H9: odd-indexed suited villain combos are not skipped in flop Monte Carlo equity
    const mcFlop = solveCustomSpotInBrowser({
      board: '2h 7h 9d',
      pot: 10,
      stack: 90,
      oopRange: 'QcQs',
      ipRange: 'AhKh',
      iterations: 40,
      runoutsSample: 24,
      actor: 'OOP',
    })
    // AhKh has flush draw + 2 overcards vs QQ -> QQ equity is clearly below 0.65 (not defaulted 0.5)
    expect(mcFlop.combos[0]!.eq).toBeGreaterThan(0.51)
    expect(mcFlop.combos[0]!.eq).toBeLessThan(0.65)

    // M9: straight (including wheel), double-trips full house, and strict 2-overcard draw detection
    const straightCheck = solveCustomSpotInBrowser({
      board: '3c 4h 5s',
      pot: 10,
      stack: 90,
      oopRange: 'As2d',
      ipRange: '77',
      iterations: 40,
      actor: 'OOP',
    })
    expect(straightCheck.combos.find((c) => c.combo === 'As2d')?.handCategory).toBe('顺子')

    const overcardCheck = solveCustomSpotInBrowser({
      board: 'Qs 8d 3c',
      pot: 10,
      stack: 90,
      oopRange: 'Ac4d,AcKd',
      ipRange: '77',
      iterations: 40,
      actor: 'OOP',
    })
    expect(overcardCheck.combos.find((c) => c.combo === 'Ac4d')?.drawCategory).toBe('无听牌')
    expect(overcardCheck.combos.find((c) => c.combo === 'AcKd')?.drawCategory).toBe('两张高牌')

    const doubleTrips = solveCustomSpotInBrowser({
      board: '3h 9s 9d 9c 2h',
      pot: 10,
      stack: 90,
      oopRange: '3s3d',
      ipRange: 'AA',
      iterations: 40,
      actor: 'OOP',
    })
    expect(doubleTrips.combos[0]?.handCategory).toBe('葫芦/四条')

    // M10: 20 wrong painted cells out of 20 active GTO cells must score 0%, not ~88%
    const activeHands = Object.keys(facing.matrix).slice(0, 20)
    const mockMatrix = Object.fromEntries(
      Object.keys(facing.matrix).map((hc) => [
        hc,
        activeHands.includes(hc) ? { probs: { F: 0, C: 0, R12: 1 } } : { probs: { F: 0, C: 0, R12: 0 } },
      ]),
    )
    const wrongUser = Object.fromEntries(activeHands.map((hc) => [hc, { F: 1, C: 0, R12: 0 }]))
    const m10 = gradeRangeBuilderGrid(wrongUser, mockMatrix, 'medium')
    expect(m10.gradedCells).toBe(20)
    expect(m10.accuracyPct).toBe(0)
  })

  test('serves cfr-worker.ts, solver-client.ts, wasm-solver.ts, and river-gto.wasm cleanly under Remix asset boundary with wasm-unsafe-eval CSP', async () => {
    for (const p of [
      '/assets/app/data/public/browser-cfr.ts',
      '/assets/app/data/public/cfr-worker.ts',
      '/assets/app/data/public/solver-client.ts',
      '/assets/app/data/public/wasm-solver.ts',
    ]) {
      const res = await router.fetch(new Request('http://127.0.0.1' + p))
      expect(res.status).toBe(200)
      expect(res.headers.get('content-type')).toContain('javascript')
    }
    const wasmRes = await router.fetch(new Request('http://127.0.0.1/assets/app/data/public/river-gto.wasm'))
    expect(wasmRes.status).toBe(200)
    expect(wasmRes.headers.get('content-type')).toContain('wasm')

    const docRes = await router.fetch(new Request('http://127.0.0.1/'))
    expect(docRes.headers.get('Content-Security-Policy')).toContain("'wasm-unsafe-eval'")
    const docHtml = await docRes.text()
    expect(docHtml).toContain('meta name="rw-gto-wasm"')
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

  test('a synchronous Worker send failure cleans up before falling back', async () => {
    const { runBrowserCfrSolve, runRangeBuilderGrade } = await import('../app/data/public/solver-client.ts')
    const environment = globalThis as Record<string, unknown>
    const previous = environment.Worker
    const messages: string[] = []
    let reset = () => {}
    class ThrowingWorker {
      onerror: (() => void) | null = null
      constructor() {
        reset = () => this.onerror?.()
      }
      postMessage({ kind }: { kind: string }) {
        messages.push(kind)
        throw new Error('send failed')
      }
    }
    environment.Worker = ThrowingWorker
    const controller = new AbortController()
    try {
      const result = await runBrowserCfrSolve({
        board: 'Tc2s2d8h', pot: 9.1, stack: 95, oopRange: 'AA,KK', ipRange: 'AA,QQ',
        betSizes: [33], iterations: 10, actor: 'IP',
      }, undefined, { signal: controller.signal })
      expect(result.solvedInBrowser).toBe(true)
      await runRangeBuilderGrade({ AA: { C: 1 } }, { AA: { probs: { C: 1 } } })
      controller.abort()
      expect(messages).toEqual(['solve', 'grade-range'])
    } finally {
      reset()
      environment.Worker = previous
    }
  })

  test('solveCustomSpotAsync matches sync math, yields to event loop, and aborts cleanly via AbortController', async () => {
    const req = {
      board: 'Ts 7h 3s',
      pot: 14.5,
      stack: 97,
      oopRange: 'QQ+,AKs,AKo,AQs,KQs,JTs,T9s,98s',
      ipRange: 'JJ+,AQs+,AQo,KQs,QJs,JTs,T9s,87s',
      betSizes: [33, 75, 125],
      iterations: 240,
      actor: 'OOP' as const,
    }
    const syncRes = solveCustomSpotInBrowser(req)
    const asyncProgress: number[] = []
    const asyncRes = await solveCustomSpotAsync(req, (pct) => asyncProgress.push(pct))

    expect(asyncRes.spotKey).toBe(syncRes.spotKey)
    expect(asyncRes.actions.map((a) => a.totalFreq)).toEqual(syncRes.actions.map((a) => a.totalFreq))
    expect(asyncRes.matrix.AA.probs).toEqual(syncRes.matrix.AA.probs)
    expect(asyncRes.avgEv).toBe(syncRes.avgEv)
    expect(asyncRes.avgEq).toBe(syncRes.avgEq)
    expect(asyncProgress.length).toBeGreaterThan(1)

    // Verify cooperative event-loop yielding on heavy wildcard solve
    let timerTicks = 0
    const timer = setInterval(() => {
      timerTicks++
    }, 5)
    try {
      await solveCustomSpotAsync({
        board: 'Ts 7h 3s',
        pot: 14.5,
        stack: 97,
        oopRange: '*',
        ipRange: '*',
        iterations: 400,
        runoutsSample: 24,
        actor: 'OOP',
      })
      expect(timerTicks).toBeGreaterThan(0)
    } finally {
      clearInterval(timer)
    }

    // Verify cancellation via AbortController does not fall back to main thread
    const { runBrowserCfrSolve } = await import('../app/data/public/solver-client.ts')
    const ctrl = new AbortController()
    const prevWorker = (globalThis as Record<string, unknown>).Worker
    const posted: unknown[] = []
    let workerInst: FakeWorker | null = null
    class FakeWorker {
      onerror: ((ev: unknown) => void) | null = null
      onmessage: ((ev: unknown) => void) | null = null
      onmessageerror: ((ev: unknown) => void) | null = null
      constructor() {
        workerInst = this
      }
      postMessage(msg: unknown) {
        posted.push(msg)
      }
    }
    ;(globalThis as Record<string, unknown>).Worker = FakeWorker
    try {
      const p = runBrowserCfrSolve(req, undefined, { signal: ctrl.signal })
      ctrl.abort()
      let caught: unknown = null
      try {
        await p
      } catch (err) {
        caught = err
      }
      expect(isCfrAbortError(caught)).toBe(true)
      expect(posted.some((m) => (m as { kind?: string }).kind === 'cancel')).toBe(true)
    } finally {
      ;(workerInst as FakeWorker | null)?.onerror?.(new Error('test cleanup'))
      ;(globalThis as Record<string, unknown>).Worker = prevWorker
    }
  })
})
