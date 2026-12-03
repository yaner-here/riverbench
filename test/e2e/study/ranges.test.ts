import { describe, expect, test } from 'bun:test'
import { cards, cardText, handClass, parseRange } from '../../../app/data/public/poker.js'
import { cash6Max100BbChart } from '../../../app/data/public/cash-6max-100bb-reference.ts'
import { BB_VS_BTN_REFERENCE } from '../../../app/data/public/bb-vs-btn-reference.ts'
import type { BrowserSolveRequest } from '../../../app/data/public/solver-client.ts'
import { nativeCardToJs } from '../../../app/data/public/wasm-solver.ts'
import type { StudyWasmRun } from '../../../app/features/study/public/spot/spot-export.ts'
import { sleep } from '../support/chromium.ts'
import { openStudyRangeSettings, studyRangeTile, studyRangeInput, setStudyStreetRange, configureStudySolver } from '../support/study-controls.ts'
import { assertNoOverflow } from '../support/layout.ts'
import { setupWorkbenchBrowser } from '../support/workbench.ts'

describe('Study range editing and solving', () => {
  const getWorkbench = setupWorkbenchBrowser()

  test('Study restores saved flop seat ranges before its first solve on reopening', async () => {
    const { ctx, cdp: browser } = getWorkbench()
    if (!browser) return
    const studyUrl = `${ctx.baseUrl}/study/strategy`
    const settingsKey = 'riverbench.study-solver-settings.v1'
    const oopRange = 'AsAd,AhAc:0.6'
    const ipRange = 'KK'
    const hook = await browser.send<{ identifier: string }>('Page.addScriptToEvaluateOnNewDocument', { source: `(() => {
      const postMessage = Worker.prototype.postMessage;
      window.studyFlopRequests = [];
      const fetch = window.fetch.bind(window);
      window.studyLibraryLookups = [];
      window.fetch = (input, options) => {
        const url = new URL(typeof input === 'string' ? input : input.url ?? input, location.href);
        if (url.pathname === '/solutions/spot-solution/') window.studyLibraryLookups.push(url.searchParams.get('model_id'));
        return fetch(input, options);
      };
      Worker.prototype.postMessage = function (message, ...args) {
        if (message.kind === 'solve' && message.payload.board === 'Ts7h3s') window.studyFlopRequests.push(message.payload);
        return postMessage.call(this, message, ...args);
      };
    })()` })
    try {
      await browser.navigate(`${ctx.baseUrl}/practice/play`)
      await browser.eval(`localStorage.setItem('${settingsKey}', JSON.stringify({
        flop: { algorithm: 'fast', cache: 'prefer', wasmBudget: { iterations: 1 } },
      }))`)
      await browser.navigate(studyUrl)
      await openStudyRangeSettings(browser)
      await setStudyStreetRange(browser, 'flop', 'BB', oopRange)
      await setStudyStreetRange(browser, 'flop', 'BTN', ipRange)
      expect(await browser.eval(`document.querySelector('${studyRangeInput}').value`)).toBe(ipRange)

      await browser.navigate(`${ctx.baseUrl}/practice/play`)
      await browser.navigate(studyUrl)
      await openStudyRangeSettings(browser)
      await browser.clickSelector(studyRangeTile('flop', 'BB'))
      expect(await browser.eval(`document.querySelector('${studyRangeInput}').value`)).toBe(oopRange)
      await browser.clickSelector(studyRangeTile('flop', 'BTN'))
      expect(await browser.eval(`document.querySelector('${studyRangeInput}').value`)).toBe(ipRange)
      const deadline = Date.now() + 8_000
      while (Date.now() < deadline && !(await browser.eval('window.studyFlopRequests.length'))) await sleep(40)
      expect(await browser.eval('window.studyFlopRequests[0]')).toMatchObject({ actorPos: 'BB', oopRange, ipRange })
      expect(await browser.eval('window.studyLibraryLookups')).toEqual([expect.stringMatching(/^[a-f0-9]{64}$/)])
      const paintedHands = `[...document.querySelectorAll('button.rw-matrix-cell')]
        .filter(cell => cell.style.opacity === '1').map(cell => cell.dataset.hand)`
      const matrixDeadline = Date.now() + 8_000
      while (Date.now() < matrixDeadline && !(await browser.eval<string[]>(paintedHands)).length) await sleep(40)
      expect(await browser.eval(paintedHands)).toEqual(['AA'])

      await setStudyStreetRange(browser, 'flop', 'BB', '')
      await setStudyStreetRange(browser, 'flop', 'BTN', '')
      await browser.navigate(`${ctx.baseUrl}/practice/play`)
      await browser.navigate(studyUrl)
      await openStudyRangeSettings(browser)
      await browser.clickSelector(studyRangeTile('flop', 'BB'))
      const chart = cash6Max100BbChart('BTN')!
      expect(await browser.eval(`document.querySelector('${studyRangeInput}').value`)).toBe(BB_VS_BTN_REFERENCE.callRange)
      const defaultDeadline = Date.now() + 8_000
      while (Date.now() < defaultDeadline && !(await browser.eval('window.studyFlopRequests.length'))) await sleep(40)
      expect(await browser.eval('window.studyFlopRequests[0]')).toMatchObject({ oopRange: BB_VS_BTN_REFERENCE.callRange, ipRange: chart.open.range })
      expect(await browser.eval('window.studyLibraryLookups')).toEqual([expect.stringMatching(/^[a-f0-9]{64}$/)])
    } finally {
      await browser.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: hook.identifier })
      await browser.eval(`localStorage.removeItem('${settingsKey}')`)
    }
  }, 30_000)

  test('Study copies raw WASM calls and results for the current spot', async () => {
    const { ctx, cdp: browser } = getWorkbench()
    if (!browser) return
    const settingsKey = 'riverbench.study-solver-settings.v1'
    const copyButton = '[data-tst="study-copy-spot"]'
    const copyStatus = `document.querySelector('[data-tst="study-copy-spot-status"]')?.textContent ?? ''`
    const ready = `Boolean(document.querySelector('${copyButton}:enabled'))`
    const status = `document.querySelector('[data-tst="study-solve-status"]')?.textContent ?? ''`
    const waitFor = async (condition: string) => {
      const deadline = Date.now() + 30_000
      while (Date.now() < deadline) {
        if (await browser.eval<boolean>(condition)) return
        await sleep(50)
      }
      throw new Error(`Study never reached ${condition}: ${await browser.eval(status)}`)
    }
    const copySpot = async () => {
      await waitFor(ready)
      await browser.eval('window.studyClipboard.text = null')
      await browser.clickSelector(copyButton)
      await waitFor(`window.studyClipboard.text !== null && (${copyStatus}).includes('已复制到剪贴板')`)
      return JSON.parse(await browser.eval<string>('window.studyClipboard.text')) as {
        schemaVersion: number
        spot: { board: string; flopActions: string; actorPos: string }
        solver: { status: string; runs: StudyWasmRun[] }
      }
    }
    try {
      await browser.navigate(`${ctx.baseUrl}/practice/play`, 20_000)
      await browser.eval(`localStorage.setItem('${settingsKey}', JSON.stringify({
        flop: { algorithm: 'fast', cache: 'only', wasmBudget: { iterations: 1 } },
      }))`)
      await browser.navigate(`${ctx.baseUrl}/study/strategy?gametype=Cash6mGeneral_6mNL50R50&depth=100&preflop_actions=F-F-F-R2.5-F-C&board=AsKd7c&flop_actions=X&history_spot=1`, 20_000)
      await browser.eval(`(() => {
        const listener = new AbortController();
        const clipboard = window.studyClipboard = { text: null, denied: true, downloads: 0, restore() {
          listener.abort();
          delete navigator.clipboard;
          delete window.studyClipboard;
        } };
        Object.defineProperty(navigator, 'clipboard', {
          configurable: true,
          value: { async writeText(text) {
            if (clipboard.denied) throw new DOMException('Clipboard access denied', 'NotAllowedError');
            clipboard.text = text;
          } },
        });
        document.addEventListener('click', (event) => {
          if (!(event.target instanceof HTMLAnchorElement) || !event.target.hasAttribute('download')) return;
          clipboard.downloads++;
          event.preventDefault();
        }, { capture: true, signal: listener.signal });
      })()`)
      await waitFor(ready)
      await browser.clickSelector(copyButton)
      await waitFor(`(${copyStatus}).includes('复制失败')`)
      expect(await browser.eval(ready)).toBe(true)
      await browser.eval('window.studyClipboard.denied = false')
      expect(await copySpot()).toMatchObject({
        schemaVersion: 1, spot: { board: 'AsKd7c', flopActions: 'X', actorPos: 'BTN' },
        solver: { status: 'no-wasm-run', runs: [] },
      })

      await configureStudySolver(browser, { 'flop-cache': 'bypass' })
      await waitFor(`(${status}).includes('单街 CFR+') && ${ready}`)
      const compact = await copySpot()
      expect(compact.solver.status).toBe('completed')
      expect(compact.solver.runs.map((run) => run.phase)).toEqual(['solve'])
      expect(Object.keys(compact.solver.runs[0]!.seatRanges!).sort()).toEqual(['BB', 'BTN'])
      const compactWasm = compact.solver.runs.at(-1)!.wasm
      const create = compactWasm.calls.find((call) => call.function === 'gto_compact_create')
      expect(create?.arguments[1]).toBe(Buffer.byteLength(compactWasm.input.model))
      expect(create?.arguments[2]).toBe(compactWasm.input.flags)
      expect(compactWasm.calls.some((call) => call.function === 'gto_compact_finalize' && call.result === 0)).toBe(true)
      expect(JSON.parse(compactWasm.outputJson!).engine).toBe('cpp17')

      await configureStudySolver(browser, { 'flop-algorithm': 'full-cfr-plus' })
      await waitFor(`Boolean(document.querySelector('[data-tst="study-full-tree-evidence"]')) && ${ready}`)
      const fullTree = await copySpot()
      expect(fullTree.solver.status).toBe('completed')
      expect(fullTree.solver.runs.map((run) => run.phase)).toEqual(['solve'])
      expect(fullTree.solver.runs[0]!.seatRanges).toEqual(compact.solver.runs[0]!.seatRanges)
      const fullTreeWasm = fullTree.solver.runs[0]!.wasm
      const call = fullTreeWasm.calls.find((event) => event.function === 'gto_solve_full_tree')
      expect(call?.result).toBe(0)
      expect(call?.arguments[1]).toBe(Buffer.byteLength(fullTreeWasm.input.model))
      expect(call?.arguments[3]).toBe(Buffer.byteLength(fullTreeWasm.input.trace!))
      expect(JSON.parse(fullTreeWasm.outputJson!).rows.length).toBeGreaterThan(0)

      await configureStudySolver(browser, { 'flop-cache': 'only' })
      expect((await copySpot()).solver).toMatchObject({ status: 'no-wasm-run', runs: [] })
      expect(await browser.eval('window.studyClipboard.downloads')).toBe(0)
    } finally {
      await browser.eval(`localStorage.removeItem('${settingsKey}')`)
      await browser.eval('window.studyClipboard?.restore()')
    }
  }, 100_000)

  test('Study flop BB uses the range editor as the source for WASM input and matrix hands', async () => {
    const { ctx, cdp: browser } = getWorkbench()
    if (!browser) return
    const settingsKey = 'riverbench.study-solver-settings.v1'
    const board = '7s4c5h'
    const copyButton = '[data-tst="study-copy-spot"]'
    const closeRanges = '[data-tst="study-range-settings-close"]'
    const readRange = () => browser.eval<string>(`document.querySelector('${studyRangeInput}').value`)
    const paintedHands = () => browser.eval<string[]>(
      `[...document.querySelectorAll('button.rw-matrix-cell')].filter(cell => cell.style.opacity === '1').map(cell => cell.dataset.hand).sort()`,
    )
    const readSolve = async () => {
      const deadline = Date.now() + 25_000
      while (Date.now() < deadline) {
        if (await browser.eval(`Boolean(document.querySelector('${copyButton}:enabled')) && document.querySelector('[data-tst="study-solve-status"]')?.textContent.includes('RiverBench GTO (WASM)')`)) {
          await browser.eval('window.studyRangeExport = null')
          await browser.clickSelector(copyButton)
          const text = await browser.eval<string>('window.studyRangeExport')
          if (text) {
            const run = (JSON.parse(text).solver.runs as StudyWasmRun[]).at(-1)
            if (run?.wasm.outputJson) return run
          }
        }
        await sleep(50)
      }
      throw new Error('Study did not complete the BB flop solve')
    }
    const inputClassNames = (run: StudyWasmRun) => {
      const lines = run.wasm.input.model.split('\n')
      const seats = lines.flatMap((line, index) => line.startsWith('seat ') ? [index] : [])
      const bb = seats[5]!
      const count = Number(lines[bb]!.split(' ').at(-1))
      return { count, hands: [...new Set(lines.slice(bb + 1, bb + 1 + count).map((line) => {
        const [, , a, b] = line.split(' ')
        const [first, second] = cards(a! + b!)
        return handClass(first!, second!)
      }))].sort() }
    }
    try {
      await browser.navigate(`${ctx.baseUrl}/practice/play`)
      await browser.eval(`localStorage.setItem('${settingsKey}', JSON.stringify({ flop: { algorithm: 'full-vanilla', cache: 'bypass', wasmBudget: { iterations: 16 } } }))`)
      await browser.navigate(`${ctx.baseUrl}/study/strategy?gametype=Cash6mGeneral_6mNL25R25&depth=30&preflop_actions=F-F-F-R2.5-F-C&board=${board}&history_spot=0`)
      await browser.eval(`Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { async writeText(text) { window.studyRangeExport = text } } })`)
      await openStudyRangeSettings(browser)
      const bb = await readRange()
      await browser.clickSelector(studyRangeTile('flop', 'BTN'))
      const btn = await readRange()
      await setStudyStreetRange(browser, 'preflop', 'BB', '72o')
      await browser.clickSelector(closeRanges)
      const initial = await readSolve()
      expect(initial.seatRanges).toEqual({ BB: bb, BTN: btn })
      expect(bb.includes('*')).toBe(false)
      expect(inputClassNames(initial)).toMatchObject({ count: parseRange(BB_VS_BTN_REFERENCE.callRange, cards(board)).length })
      expect(await paintedHands()).toEqual(inputClassNames(initial).hands)
      expect(await paintedHands()).not.toContain('72o')
      expect(await browser.eval(`document.querySelector('button.rw-matrix-cell[data-hand="72o"]').title`)).toBe('不在当前输入范围内')

      await openStudyRangeSettings(browser)
      const strict = 'AhAc:0.5,AdAc,7s7h,72o:0'
      await setStudyStreetRange(browser, 'flop', 'BB', strict)
      await browser.clickSelector(closeRanges)
      const edited = await readSolve()
      expect(edited.seatRanges).toEqual({ BB: strict, BTN: btn })
      expect(inputClassNames(edited)).toEqual({ count: 2, hands: ['AA'] })
      const output = JSON.parse(edited.wasm.outputJson!) as { rows: { information_set: string }[] }
      expect(output.rows.map(({ information_set }) => information_set.split('|')[0]!.split(',').filter(Boolean)
        .map((card) => cardText(nativeCardToJs(Number(card)))).sort().join('')).sort()).toEqual(['AcAd', 'AcAh'])
      expect(await paintedHands()).toEqual(['AA'])
    } finally {
      await browser.eval(`localStorage.removeItem('${settingsKey}'); delete navigator.clipboard`)
    }
  }, 75_000)

  test('Study uses prefilled and edited seat ranges in the browser solver', async () => {
    const { ctx, cdp: browser } = getWorkbench()
    if (!browser) {
      console.warn('No headless Chrome/Edge executable found. Skipping Study range mode check.')
      return
    }
    await browser.setViewport(1440, 900)
    const spotUrl = `${ctx.baseUrl}/study/strategy?gametype=Cash6mGeneral_6mNL50R50&depth=100&preflop_actions=F-F-F-R2.5-F-R7-C&board=AsKd7c`
    await browser.navigate(`${spotUrl}&flop_actions=B20&history_spot=1`)
    await configureStudySolver(browser, { 'flop-algorithm': 'fast' })
    await openStudyRangeSettings(browser)
    const settings = '[data-tst="study-range-settings-dialog"]'
    const sizing = `${settings} input`
    const fieldValue = () => browser.eval<string>(`document.querySelector('${studyRangeInput}').value`)
    const currentNode = () => browser.eval(`(() => {
      const params = new URLSearchParams(location.search);
      return {
        board: params.get('board'),
        preflop: params.get('preflop_actions'),
        flop: params.get('flop_actions'),
        history: params.get('history_spot'),
        seat: document.querySelector('[data-tst="study-poker-table"]').dataset.activeSeat,
        pot: document.querySelector('[data-tst="table-pot"]').dataset.amountBb,
      };
    })()`)
    const initialNode = await currentNode()
    expect(initialNode).toEqual({ board: 'AsKd7c', preflop: 'F-F-F-R2.5-F-R7-C', flop: 'B20', history: '1', seat: 'BTN', pot: '17.4' })
    expect(await browser.eval(`[...document.querySelectorAll('${settings} input:not(${studyRangeInput})')].map(el => el.labels[0].firstElementChild.textContent)`))
      .toEqual(['下注尺度（底池百分比）'])
    expect(await browser.eval(`document.querySelector('${settings} [role="switch"]')`)).toBeNull()
    const defaultIpRange = await fieldValue()
    await browser.clickSelector(studyRangeTile('flop', 'BB'))
    const defaultOopRange = await fieldValue()
    expect(parseRange(defaultOopRange).map(({ a, b }) => handClass(a, b))).toContain('AKs')
    expect(defaultIpRange).toContain('AKs')
    await browser.eval(`(() => {
      const input = document.querySelector('${sizing}');
      input.value = '50';
      input.dispatchEvent(new Event('input', { bubbles: true }));
    })()`)

    await browser.eval(`(() => {
      const postMessage = Worker.prototype.postMessage;
      window.studyTestRangeRequests = [];
      Worker.prototype.postMessage = function (message, ...args) {
        if (message.kind === 'solve') {
          window.studyTestRangeRequests.push(message.payload);
        }
        return postMessage.call(this, message, ...args);
      };
    })()`)
    await setStudyStreetRange(browser, 'flop', 'BTN', 'AA:0.5,KK')
    const savedIpRequest = `window.studyTestRangeRequests.find(request =>
      request.board === 'AsKd7c' && request.actorPos === 'BTN' && request.ipRange === 'AA:0.5,KK')`
    const savedDeadline = Date.now() + 10_000
    while (Date.now() < savedDeadline && !(await browser.eval(savedIpRequest))) await sleep(40)
    expect(await browser.eval(savedIpRequest)).toMatchObject({ actor: 'IP', ipRange: 'AA:0.5,KK' })
    expect(await browser.eval('location.pathname')).toBe('/study/strategy')
    await setStudyStreetRange(browser, 'flop', 'BTN', '')

    const solve = async (expectedOopRange: string, expectedIpRange: string) => {
      const before = await browser.eval<number>('window.studyTestRangeRequests.length')
      await openStudyRangeSettings(browser)
      await browser.clickSelector('[data-tst="cfr_solve_btn"]')
      const deadline = Date.now() + 10_000
      while (Date.now() < deadline) {
        const request = await browser.eval<BrowserSolveRequest | undefined>(
          `window.studyTestRangeRequests.slice(${before}).find(request =>
            request.board === 'AsKd7c' && request.actorPos === 'BTN'
            && request.oopRange === ${JSON.stringify(expectedOopRange)} && request.ipRange === ${JSON.stringify(expectedIpRange)})`,
        )
        if (request) return request
        await sleep(50)
      }
      throw new Error('Study did not send the expected ranges to the worker')
    }
    const nodeRequest = {
      board: 'AsKd7c', actor: 'IP', actorPos: 'BTN', villainPos: 'BB',
      pot: 14.5, facingBetBb: 2.9, displayPotBb: 17.4, stack: 93, displayStackBb: 93,
      betSizes: [50], canRaise: true, numOpponents: 1,
    }
    expect(await solve(defaultOopRange, defaultIpRange)).toMatchObject(nodeRequest)
    await openStudyRangeSettings(browser)
    await setStudyStreetRange(browser, 'flop', 'BB', 'AA')
    await setStudyStreetRange(browser, 'flop', 'BTN', 'KK')
    await setStudyStreetRange(browser, 'turn', 'BTN', 'JJ')
    expect(await solve('AA', 'KK')).toMatchObject(nodeRequest)
    expect(await currentNode()).toEqual(initialNode)

    await openStudyRangeSettings(browser)
    expect(await fieldValue()).toBe('KK')
    await setStudyStreetRange(browser, 'flop', 'BB', '')
    await browser.eval(`document.querySelector('${studyRangeInput}').blur()`)
    expect(await fieldValue()).toBe(defaultOopRange)
    expect(await solve(defaultOopRange, 'KK')).toMatchObject(nodeRequest)
    expect(await currentNode()).toEqual(initialNode)
    await openStudyRangeSettings(browser)
    expect(await fieldValue()).toBe('KK')
    const previewAA = `document.querySelector('[data-preview-hand="AA"]').dataset.rangeWeight`
    await setStudyStreetRange(browser, 'flop', 'BB', 'AsAd,AhAc:0.6')
    expect(await browser.eval(`Number(${previewAA})`)).toBeCloseTo(0.2)
    await browser.setViewport(390, 844)
    await assertNoOverflow(browser, 'Study custom ranges @390x844')
    await browser.setViewport(1440, 900)

    await browser.navigate(`${spotUrl}&flop_actions=B20-C&history_spot=2&solution_type=custom`)
    await openStudyRangeSettings(browser)
    expect(await browser.eval(`document.querySelector('${settings} [data-tst="cfr_solve_btn"]').disabled`)).toBe(true)
    expect(await browser.eval(`Boolean(document.querySelector('${studyRangeInput}:enabled'))`)).toBe(true)
    expect(await browser.eval(`new URLSearchParams(location.search).get('flop_actions')`)).toBe('B20-C')
    expect(await browser.eval(`Boolean(document.querySelector('[data-tst="btn-pick-turn-card"]'))`)).toBe(true)
    await browser.eval(`localStorage.removeItem('riverbench.study-solver-settings.v1')`)
  }, 25_000)

  test('Study sends a saved BTN range from the Strategy page to the full-tree model', async () => {
    const { ctx, cdp: browser } = getWorkbench()
    if (!browser) return
    const studyUrl = `${ctx.baseUrl}/study/strategy?gametype=Cash6mGeneral_6mNL25R25&depth=30&preflop_actions=F-F-F-R2.5-F&history_spot=5`
    const settingsKey = 'riverbench.study-solver-settings.v1'
    const hook = await browser.send<{ identifier: string }>('Page.addScriptToEvaluateOnNewDocument', { source: `(() => {
      const fetch = window.fetch.bind(window);
      window.studyRangeCacheKeys = [];
      window.studySavedPlans = [];
      window.studySavedModels = [];
      window.fetch = (input, options) => {
        const url = new URL(typeof input === 'string' ? input : input.url ?? input, location.href);
        if (url.pathname === '/solutions/spot-solution/' && url.searchParams.get('cache_policy') === 'only') window.studyRangeCacheKeys.push(url.searchParams.get('model_id'));
        if (url.pathname === '/solutions/full-tree-plan/' && options?.method === 'POST') {
          window.studySavedPlans.push(JSON.parse(options.body).seatRanges);
        }
        return fetch(input, options);
      };
      const postMessage = Worker.prototype.postMessage;
      Worker.prototype.postMessage = function (message, ...args) {
        if (message.kind === 'full-tree') window.studySavedModels.push(message.plan.model);
        return postMessage.call(this, message, ...args);
      };
    })()` })
    const waitFor = async (condition: string) => {
      const deadline = Date.now() + 15_000
      while (!(await browser.eval<boolean>(condition))) {
        if (Date.now() >= deadline) throw new Error(`Waiting for ${condition}`)
        await sleep(40)
      }
    }
    try {
      await browser.navigate(`${ctx.baseUrl}/practice/play`)
      await browser.eval(`localStorage.setItem('${settingsKey}', JSON.stringify({
        preflop: { algorithm: 'full-cfr-plus', cache: 'prefer', wasmBudget: { iterations: 1 } }
      }))`)
      await browser.navigate(studyUrl)
      await waitFor('window.studySavedModels.length > 0')
      const [defaultModelKey] = await browser.eval<string[]>('window.studyRangeCacheKeys')
      expect(defaultModelKey).toMatch(/^[a-f0-9]{64}$/)
      await openStudyRangeSettings(browser)
      const range = 'AA,AKs,72o:0'
      await setStudyStreetRange(browser, 'preflop', 'BTN', range, false)
      const defaultPlans = await browser.eval<Record<string, string>[]>('window.studySavedPlans')
      expect(defaultPlans).toEqual([])
      await browser.clickSelector('[data-tst="study-range-save"]')
      await waitFor('window.studySavedModels.length > 1')
      expect(await browser.eval('window.studySavedPlans')).toEqual([{ BTN: range }])
      expect(await browser.eval('location.pathname')).toBe('/study/strategy')
      const model = await browser.eval<string>('window.studySavedModels.at(-1)')
      const lines = model.split('\n')
      const seats = lines.flatMap((line, index) => line.startsWith('seat ') ? [index] : [])
      const btn = seats[3]!
      expect(Number(lines[btn]!.split(' ').at(-1))).toBe(10)
      const hands = lines.slice(btn + 1, btn + 11).map((line) => {
        const [, , a, b] = line.split(' ')
        const [first, second] = cards(a! + b!)
        return handClass(first, second)
      })
      expect(hands.toSorted()).toEqual([...Array(6).fill('AA'), ...Array(4).fill('AKs')])
      expect(Number(lines[seats[5]!]!.split(' ').at(-1)))
        .toBe(parseRange(BB_VS_BTN_REFERENCE.range).length)

      const modelEvidence = `document.querySelector('[data-tst="study-full-tree-evidence"]')?.textContent`
      await waitFor(`${modelEvidence}?.includes('BTN 10')`)
      const original = await browser.eval<string>('window.studySavedModels[0]')
      const defaultCount = original.split('\n').filter(row => row.startsWith('seat '))[3]!.split(' ').at(-1)

      await browser.navigate(`${ctx.baseUrl}/practice/play`)
      await browser.navigate(studyUrl)
      await waitFor('window.studySavedModels.length > 0')
      const [savedModelKey] = await browser.eval<string[]>('window.studyRangeCacheKeys')
      expect(savedModelKey).toMatch(/^[a-f0-9]{64}$/)
      expect(savedModelKey).not.toBe(defaultModelKey)
      expect(await browser.eval('window.studySavedPlans')).toEqual([{ BTN: range }])
      await waitFor(`${modelEvidence}?.includes('BTN 10')`)
      await openStudyRangeSettings(browser)
      await setStudyStreetRange(browser, 'preflop', 'BTN', '')
      await waitFor(`${modelEvidence}?.includes('BTN ${defaultCount}')`)
    } finally {
      await browser.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: hook.identifier })
      await browser.eval(`localStorage.removeItem('${settingsKey}')`)
    }
  }, 50_000)

  test('Study edits and solves custom ranges per seat on six-seat openings and multiway flops', async () => {
    const { ctx, cdp: browser } = getWorkbench()
    if (!browser) return
    const gametype = 'Cash6mGeneral_6mNL25R25'
    const settingsKey = 'riverbench.study-solver-settings.v1'
    const tst = (name: string) => `[data-tst="${name}"]`
    const seatField = (seat: string) => `${studyRangeInput}[data-seat="${seat}"]`
    const control = (name: string) => `document.querySelector(${JSON.stringify(tst(name))})`
    const run = control('cfr_solve_btn')
    const reason = `document.getElementById('study-range-settings-reason')?.textContent ?? ''`
    const source = `Boolean(${control('study-full-tree-source')})`
    const status = `${control('study-solve-status')}?.textContent ?? ''`
    const waitFor = async (condition: string) => {
      const deadline = Date.now() + 20_000
      while (!(await browser.eval<boolean>(condition))) {
        if (Date.now() >= deadline) throw new Error(`Waiting for ${condition}. Study status: ${await browser.eval(status)}`)
        await sleep(40)
      }
    }
    const edit = () => openStudyRangeSettings(browser)
    const holes = `(() => {
      const cards = [...document.querySelectorAll('${tst('study-hand-list')} .rw-card-mini')];
      return cards.flatMap((card, index) => index % 2 ? [] :
        [[card, cards[index + 1]].map(value => value.firstElementChild.textContent + value.dataset.suit).sort().join('')]).sort();
    })()`
    const customPlans = () => browser.eval<Array<{ board: string | null; seatRanges: Record<string, string> }>>('window.studyCustomSeatPlans')
    const hook = await browser.send<{ identifier: string }>('Page.addScriptToEvaluateOnNewDocument', { source: `(() => {
      const fetch = window.fetch.bind(window);
      window.studyCustomSeatPlans = [];
      window.fetch = (input, options) => {
        const url = new URL(typeof input === 'string' ? input : input.url ?? input, location.href);
        if (url.pathname === '/solutions/full-tree-plan/' && options?.method === 'POST') {
          window.studyCustomSeatPlans.push({ board: url.searchParams.get('board'), ...JSON.parse(options.body) });
        }
        return fetch(input, options);
      };
    })()` })
    try {
      const saved = await fetch(`${ctx.baseUrl}/poker/practice/range-strategies/`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'Study seat range fixture', gametype, depth: '30', spotId: 'utg-rfi', grid: { KK: { R2: 0.5 } } }),
      })
      expect(saved.status).toBe(201)
      const strategy = await saved.json() as { id: number }
      await browser.navigate(`${ctx.baseUrl}/practice/play`)
      await browser.eval(`localStorage.setItem('${settingsKey}', JSON.stringify({
        preflop: { algorithm: 'full-cfr-plus', cache: 'prefer', wasmBudget: { iterations: 1 } },
        flop: { algorithm: 'fast', cache: 'prefer', wasmBudget: { iterations: 1 } }
      }))`)
      const root = `${ctx.baseUrl}/study/strategy?gametype=${gametype}&depth=30`
      await browser.navigate(`${root}&preflop_actions=&board=&history_spot=0`)
      await edit()
      expect(await browser.eval<string[]>(`[...document.querySelectorAll('[data-tst="study-range-tile"][data-street="preflop"]')].map(tile => tile.dataset.seat).sort()`))
        .toEqual(['BB', 'BTN', 'CO', 'HJ', 'SB', 'UTG'])
      const importCard = `${tst('study-range-strategy')}[data-strategy-id="${strategy.id}"]`
      await waitFor(`Boolean(document.querySelector('${importCard} canvas'))`)
      await browser.clickSelector(studyRangeTile('preflop', 'HJ'))
      await browser.clickSelector(importCard)
      await browser.clickSelector(tst('study-range-save'))
      const imported = await browser.eval<string>(`document.querySelector('${seatField('HJ')}').value`)
      expect(parseRange(imported).map(({ a, b, w }) => [handClass(a, b), w])).toEqual(Array(6).fill(['KK', 0.5]))
      const preflopRange = 'AsAd:0.75,AhAc:0.25'
      await setStudyStreetRange(browser, 'preflop', 'UTG', preflopRange)
      await setStudyStreetRange(browser, 'flop', 'UTG', 'QQ')
      await waitFor(`${run}?.disabled === false`)
      await browser.clickSelector(tst('cfr_solve_btn'))
      await waitFor(`${source} && ${holes}.length === 2`)
      expect(await browser.eval(holes)).toEqual(['AcAh', 'AdAs'])
      const plans = await customPlans()
      expect(plans.at(-1)?.seatRanges).toMatchObject({ UTG: preflopRange, HJ: imported })
      expect(Object.keys(plans.at(-1)!.seatRanges).sort()).toEqual(['BB', 'BTN', 'CO', 'HJ', 'SB', 'UTG'])

      await openStudyRangeSettings(browser)
      await browser.clickSelector(tst('study-return-to-library'))
      await waitFor(`window.studyCustomSeatPlans.length > ${plans.length} && ${source} && ${holes}.length === 2`)
      expect((await customPlans()).at(-1)?.seatRanges).toEqual(plans.at(-1)?.seatRanges)

      await browser.navigate(`${root}&preflop_actions=F-F-F-R2.5-C-C&board=5hKs6d&history_spot=0`)
      await edit()
      expect(await browser.eval<string[]>(`[...document.querySelectorAll('[data-tst="study-range-tile"][data-street="flop"]:not([data-folded])')].map(tile => tile.dataset.seat).sort()`))
        .toEqual(['BB', 'BTN', 'SB'])
      expect(await browser.eval<boolean>(`${run}.disabled`)).toBe(true)
      expect(await browser.eval<string>(reason)).toContain('MCCFR')
      const flopRanges = { SB: 'AsAd:0.75,AhAc:0.25,KhKs:0.5', BB: 'QhQc:0.5', BTN: 'JcJd:0.5' }
      for (const [seat, value] of Object.entries(flopRanges)) await setStudyStreetRange(browser, 'flop', seat, value)
      expect(await customPlans()).toEqual([])
      await configureStudySolver(browser, { 'flop-algorithm': 'full-cfr-plus', 'flop-wasm-iterations': '1' })
      await openStudyRangeSettings(browser)
      expect(await browser.eval<string>(`document.querySelector('${seatField('SB')}').value`)).toBe(flopRanges.SB)
      await waitFor(`${run}?.disabled === false`)
      await browser.clickSelector(tst('cfr_solve_btn'))
      await waitFor(`${source} && ${holes}.length === 2`)
      expect(await browser.eval(holes)).toEqual(['AcAh', 'AdAs'])
      expect((await customPlans()).at(-1)).toEqual({ board: '5hKs6d', seatRanges: flopRanges })

      await openStudyRangeSettings(browser)
      await setStudyStreetRange(browser, 'flop', 'SB', 'KhKs', false)
      expect(await browser.eval(`${control('study-range-save')}.disabled`)).toBe(true)
      await browser.clickSelector(tst('cfr_solve_btn'))
      expect(await browser.eval(`${control('study-range-confirm-save')}.disabled`)).toBe(true)
      await browser.clickSelector(tst('study-range-keep-editing'))
      expect(await browser.eval<string>(`document.querySelector('${seatField('SB')}').value`)).toBe('KhKs')

      await browser.navigate(`${root}&preflop_actions=F-F-F-R2.5-F-C&board=AsKd7c&history_spot=0`)
      await edit()
      const headsUpRanges = { BB: 'AhAc,AdAc', BTN: 'QhQc' }
      for (const [seat, value] of Object.entries(headsUpRanges)) await setStudyStreetRange(browser, 'flop', seat, value)
      await browser.clickSelector(tst('cfr_solve_btn'))
      await waitFor(`${source} && ${holes}.length === 2`)
      expect((await customPlans()).at(-1)?.seatRanges).toEqual(headsUpRanges)
    } finally {
      await browser.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: hook.identifier })
      await browser.eval(`localStorage.removeItem('${settingsKey}')`)
    }
  }, 70_000)

  test('Study keeps PLO4 and PLO5 custom ranges editable under solver restrictions and applies the exact holdings', async () => {
    const { ctx, cdp: browser } = getWorkbench()
    if (!browser) return
    const settingsKey = 'riverbench.study-solver-settings.v1'
    const run = "document.querySelector('[data-tst=cfr_solve_btn]')"
    const reason = `document.getElementById(${run}?.getAttribute('aria-describedby'))?.textContent ?? ''`
    const field = (seat: string) => `[data-tst="study-custom-seat-range"][data-seat="${seat}"]`
    const exactResult = `[...document.querySelectorAll('[data-tst="plo-study-result"][data-solver-backend="wasm_full_tree"] tbody td:first-child')].map(el => el.textContent.trim())`
    try {
      await browser.navigate(`${ctx.baseUrl}/practice/play`)
      await browser.eval(`localStorage.setItem('${settingsKey}', JSON.stringify({
        preflop: { algorithm: 'full-cfr-plus', cache: 'only', wasmBudget: { iterations: 1 } },
        flop: { algorithm: 'fast', cache: 'prefer', wasmBudget: { iterations: 1 } },
      }))`)
      for (const { variant, street, actor, other, holdings, restriction } of [
        { variant: 'plo4', street: 'preflop', actor: 'UTG', other: 'HJ', holdings: ['AcAdJhTh:0.75', 'QsQd9h8c:0.5'], restriction: '缓存' },
        { variant: 'plo5', street: 'flop', actor: 'BB', other: 'BTN', holdings: ['AcAdJhTh8s:0.75', 'QsQd9h8c6s:0.5'], restriction: 'MCCFR' },
      ]) {
        await browser.navigate(`${ctx.baseUrl}/solutions/plo?variant=${variant}`)
        if (street === 'flop') await browser.clickSelector('[data-tst="plo-preset-flop-ak7-oop"]')
        await openStudyRangeSettings(browser)
        const count = street === 'preflop' ? 6 : 2
        expect(await browser.eval<string[]>(`[...document.querySelectorAll('[data-tst="study-custom-seat-range"]:enabled')].map(input => input.value)`))
          .toEqual(Array(count).fill('*'))
        expect(await browser.eval<boolean>(`${run}.disabled`)).toBe(true)
        expect(await browser.eval<string>(reason)).toContain(restriction)
        for (const [index, seat] of [actor, other].entries()) {
          const selector = JSON.stringify(field(seat))
          await browser.eval(`(() => {
            const input = document.querySelector(${selector});
            input.value = ${JSON.stringify(holdings[index])};
            input.dispatchEvent(new Event('input', { bubbles: true }));
          })()`)
        }
        await configureStudySolver(browser, {
          [`${street}-algorithm`]: 'full-cfr-plus', [`${street}-cache`]: 'prefer', [`${street}-wasm-iterations`]: '1',
        })
        await openStudyRangeSettings(browser)
        expect(await browser.eval(`document.querySelector(${JSON.stringify(field(actor))})?.value`)).toBe(holdings[0])
        const deadline = Date.now() + 20_000
        while (Date.now() < deadline && !(await browser.eval<boolean>(`${run}?.disabled === false`))) await sleep(50)
        await browser.clickSelector('[data-tst="cfr_solve_btn"]')
        const solveDeadline = Date.now() + 20_000
        const exactlyOneBucket = `JSON.stringify(${exactResult}) === '["AAxx (SS)"]'`
        while (Date.now() < solveDeadline && !(await browser.eval<boolean>(exactlyOneBucket))) await sleep(50)
        const solved = await browser.eval<string[]>(exactResult)
        if (solved.length === 0) {
          const status = await browser.eval(`document.querySelector('#study [role="status"]')?.textContent`)
          throw new Error(`${variant} ${street} has no full-tree result. Study status: ${status}`)
        }
        expect(solved).toEqual(['AAxx (SS)'])
        if (street === 'preflop') {
          await openStudyRangeSettings(browser)
          await browser.clickSelector('[data-tst="study-return-to-library"]')
          const defaultDeadline = Date.now() + 20_000
          while (Date.now() < defaultDeadline && !(await browser.eval<boolean>(`${exactResult}.length > 1`))) await sleep(50)
          expect(await browser.eval<number>(`${exactResult}.length`)).toBeGreaterThan(1)
        }
      }
    } finally {
      await browser.eval(`localStorage.removeItem('${settingsKey}')`)
    }
  }, 100_000)

  test('Study runs exact Hold’em turns and custom Omaha rivers in the browser', async () => {
    const { ctx, cdp: browser } = getWorkbench()
    if (!browser) {
      console.warn('No headless Chrome/Edge executable found. Skipping Study solver interactions.')
      return
    }
    const waitFor = async (condition: string) => {
      const deadline = Date.now() + 25_000
      while (Date.now() < deadline) {
        if (await browser.eval<boolean>(condition)) return
        await sleep(40)
      }
      const state = await browser.eval(`({
        status: document.querySelector('[data-tst="study-solve-status"]')?.textContent,
        progress: document.querySelector('[data-tst="study-solve-progress-value"]')?.textContent,
        board: new URLSearchParams(location.search).get('board'),
      })`)
      throw new Error(`Timed out waiting for ${condition}. Study state: ${JSON.stringify(state)}`)
    }
    await browser.setViewport(1440, 900)
    const solveStatus = `document.querySelector('[data-tst="study-solve-status"]')?.textContent`
    await browser.navigate(`${ctx.baseUrl}/study/custom`)
    await openStudyRangeSettings(browser)
    await browser.clickSelector('[data-tst="cfr_solve_btn"]')
    await waitFor(`${solveStatus}.includes('RiverBench GTO (WASM) · 单街 CFR+')`)

    await browser.navigate(`${ctx.baseUrl}/study/strategy?board=AsKd7c4h&flop_actions=X-X&history_spot=2`)
    await waitFor(`performance.getEntriesByType('resource').some(entry => new URL(entry.name).pathname === '/solutions/spot-solution/')`)
    await openStudyRangeSettings(browser)
    await configureStudySolver(browser, { 'turn-algorithm': 'dcfr' })
    await openStudyRangeSettings(browser)
    await setStudyStreetRange(browser, 'turn', 'BB', 'AhKh,7s7d,QsJs,AcQc')
    await setStudyStreetRange(browser, 'turn', 'BTN', 'AdKc,4s4d,QhJh,TT')
    await browser.eval(`(() => {
      const labels = [...document.querySelectorAll('[data-tst="study-range-settings-dialog"] label')];
      const input = labels.find((el) => el.textContent.includes('下注尺度（底池百分比）')).querySelector('input');
      input.value = '50';
      input.dispatchEvent(new Event('input', { bubbles: true }));
    })()`)
    await browser.clickSelector('[data-tst="cfr_solve_btn"]')
    const exactTurnComplete = `${solveStatus}.includes('RiverBench GTO (WASM) · Compact DCFR')`
    await waitFor(exactTurnComplete)
    await browser.clickSelector('[data-tst="matrix-display-ranges"]')
    expect(await browser.eval(`new URLSearchParams(location.search).get('strategy_view')`)).toBe('ranges')
    expect(await browser.eval(`new URLSearchParams(location.search).get('solution_type')`)).toBe('custom')
    await browser.clickSelector('[data-tst="matrix-display-strategy"]')
    await browser.clickSelector('.rw-matrix-cell[data-hand="77"]')
    expect(await browser.eval(`document.querySelector('[data-tst="study-inline-nodelock"] input[type="range"]').matches(':enabled')`)).toBe(true)
    await browser.clickSelector('[data-tst="study-apply-nodelock"]')
    await waitFor(`(${exactTurnComplete}) && Boolean(document.querySelector('[data-tst="study-remove-nodelock"]'))`)

    await browser.clickSelector('[data-tst="board_picker_opener"]')
    await browser.eval(`[...document.querySelectorAll('dialog[open] button')]
      .find(button => button.textContent.trim() === '移除最后一张').click()`)
    await browser.clickSelector('[data-tst="board-picker-apply"]')
    expect(await browser.eval(`new URLSearchParams(location.search).get('board')`)).toBe('AsKd7c')
    await openStudyRangeSettings(browser)
    await browser.clickSelector('[data-tst="cfr_solve_btn"]')
    await waitFor(`${solveStatus}.includes('单街 CFR')`)

    await openStudyRangeSettings(browser)
    await browser.clickSelector('[data-tst="study-return-to-library"]')
    expect(await browser.eval(`new URLSearchParams(location.search).get('solution_type')`)).toBeNull()
    await browser.eval(`localStorage.removeItem('riverbench.study-solver-settings.v1')`)

    for (const variant of ['plo4', 'plo5']) {
      await browser.navigate(`${ctx.baseUrl}/solutions/plo?variant=${variant}`)
      await browser.clickSelector('[data-tst="plo-preset-river-ak742-ip"]')
      await waitFor(`Boolean(document.querySelector('[data-tst="plo-study-result"][data-solver-backend="wasm_compact_dcfr"]'))`)
      expect(await browser.eval(`document.querySelector('#study h1')?.textContent`)).toContain(variant.toUpperCase())

      await browser.clickSelector('[data-tst="plo-custom-board"]')
      await browser.clickSelector('[data-tst="board-picker-card-3s"]')
      await browser.clickSelector('[data-tst="board-picker-apply"]')
      await waitFor(`document.querySelector('[data-tst="shrtbtn_practice_spot"]')?.href.includes('board=AsKd7c4h3s')`)
      await browser.clickSelector('[data-tst="plo-edit-lock"]')
      await browser.eval(`(() => {
        for (const input of document.querySelectorAll('dialog[open] input[type="range"]')) {
          input.value = input.dataset.tst.endsWith('-X') ? '100' : '0';
          input.dispatchEvent(new Event('input', { bubbles: true }));
        }
      })()`)
      await browser.clickSelector('[data-tst="study-apply-nodelock"]')
      await waitFor(`Boolean(document.querySelector('tr[data-locked="true"]'))`)
      expect(await browser.eval(`document.querySelector('tr[data-locked="true"]')?.textContent`)).toContain('100.0%')
      await browser.clickSelector('[data-tst="plo-remove-lock"]')
      await waitFor(`!document.querySelector('tr[data-locked="true"]')`)
    }
  }, 100_000)
})
