import { describe, expect, test } from 'bun:test'
import type { CompactSolveRow } from '../../../app/data/public/wasm-solver.ts'
import { jsCardToNative } from '../../../app/data/public/wasm-solver.ts'
import { cards } from '../../../app/data/public/poker.js'
import type { StudyWasmRun } from '../../../app/features/study/public/spot/spot-export.ts'
import { sleep } from '../support/chromium.ts'
import { setupWorkbenchBrowser } from '../support/workbench.ts'

// Read the serialized native inputs, so a correct-looking UI export alone cannot pass this test.
function seatWeights(model: string, seatIndex: number) {
  const weights = new Map<string, number>()
  let seat = -1
  for (const line of model.split('\n')) {
    const [record, weight, a, b] = line.split(' ')
    if (record === 'seat') seat++
    if (record === 'hand' && seat === seatIndex) {
      const key = cards(a! + b!).map(id => jsCardToNative(id!)).sort((a, b) => a - b).join(',')
      weights.set(key, Number(weight))
    }
  }
  return weights
}

describe('sampled Hold’em Study continuation', () => {
  const getWorkbench = setupWorkbenchBrowser()
  test('BB Bet 1.8 on As Kd Tc passes its combo likelihoods to the BTN solve', async () => {
    const { ctx, cdp: browser } = getWorkbench()
    if (!browser) return
    const key = 'riverbench.study-solver-settings.v1'
    const exportSolve = async (actor: string) => {
      const button = '[data-tst="study-copy-spot"]:enabled'
      const deadline = Date.now() + 45_000
      const ready = `document.querySelector('.rw-rail-node[data-active="true"] strong')?.textContent === '${actor}' &&
        document.querySelector('[data-tst="study-solve-status"]')?.textContent.includes('WASM') && !!document.querySelector('${button}')`
      while (!await browser.eval(ready) && Date.now() < deadline) await sleep(100)
      expect(await browser.eval(ready)).toBe(true)
      await browser.eval('window.exportedStudy = null')
      await browser.clickSelector(button)
      while (!await browser.eval('!!window.exportedStudy') && Date.now() < deadline) await sleep(50)
      return browser.eval<{runs: StudyWasmRun[]; provenance: { match: string; solutionId: string; parentId?: string }}>(
        'JSON.parse(window.exportedStudy).solver')
    }
    try {
      await browser.navigate(ctx.baseUrl + '/practice/play')
      await browser.eval(`localStorage.setItem('${key}', JSON.stringify({
        flop: { algorithm: 'full-cfr-plus', cache: 'bypass', wasmBudget: {iterations: 8} }
      }))`)
      await browser.navigate(ctx.baseUrl + '/study/strategy?gametype=Cash6mGeneral_6mNL25R25&depth=30&preflop_actions=F-F-F-R2.5-F-C&board=AsKdTc')
      await browser.eval(`Object.defineProperty(navigator, 'clipboard', { configurable: true,
        value: { async writeText(text) { window.exportedStudy = text } } })`)
      const parent = await exportSolve('BB')
      await browser.clickSelector('.rw-rail-node[data-active="true"] [data-action-code="B33"]')
      const child = await exportSolve('BTN')
      expect(child.provenance).toMatchObject({match: 'resolve', parentId: parent.provenance.solutionId})
      const source = parent.runs[0]!.wasm
      const target = child.runs[0]!.wasm
      expect(seatWeights(target.input.model, 3)).toEqual(seatWeights(source.input.model, 3))
      const prior = seatWeights(source.input.model, 5)
      const posterior = seatWeights(target.input.model, 5)
      const { rows } = JSON.parse(source.outputJson!) as {rows: CompactSolveRow[]}
      const expected = new Map(rows.map(row => {
        const hole = row.information_set.split('|')[0]!.slice(0, -1)
        const p = row.probabilities[row.actions.indexOf('raise:180')]!
        return [hole, prior.get(hole)! * p]
      }))
      expect(expected.size).toBe(prior.size)
      const max = Math.max(...expected.values())
      expect(posterior).not.toEqual(prior)
      for (const [hole, weight] of expected) expect(posterior.get(hole) ?? 0).toBeCloseTo(weight / max, 10)
    } finally {
      await browser.eval(`localStorage.removeItem('${key}')`)
    }
  }, 110_000)
})
