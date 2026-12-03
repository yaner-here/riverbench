import { describe, expect, test } from 'bun:test'
import { router } from '../../../app/router.ts'

describe('CFR Worker assets and transport', () => {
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
    const { runBrowserCfrSolve } = await import('../../../app/data/public/solver-client.ts')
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

  test('a worker-reported solve error is returned without retrying the model', async () => {
    const { runBrowserCfrSolve } = await import('../../../app/data/public/solver-client.ts')
    const environment = globalThis as Record<string, unknown>
    const previous = environment.Worker
    let release = () => {}
    class RejectingWorker {
      onmessage?: (event: { data: unknown }) => void
      onerror?: () => void
      constructor() { release = () => this.onerror?.() }
      postMessage({ id }: { id: string }) {
        this.onmessage?.({ data: { id, type: 'done', ok: false, error: 'native model rejected' } })
      }
    }
    environment.Worker = RejectingWorker
    try {
      await expect(runBrowserCfrSolve({
        board: 'AsKd7c4h2s', pot: 6, stack: 20, oopRange: 'AA', ipRange: 'KK',
      })).rejects.toThrow('native model rejected')
    } finally {
      release()
      environment.Worker = previous
    }
  })

  test('a synchronous Worker send failure cleans up before falling back', async () => {
    const { runBrowserCfrSolve, runRangeBuilderGrade } = await import('../../../app/data/public/solver-client.ts')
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
})
