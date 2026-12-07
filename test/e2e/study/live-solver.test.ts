import { describe, expect, test } from 'bun:test'
import { BB_VS_BTN_REFERENCE } from '../../../app/data/public/bb-vs-btn-reference.ts'
import { CASH_6MAX_100BB_CHARTS } from '../../../app/data/public/cash-6max-100bb-reference.ts'
import { handClass, parseRange } from '../../../app/data/public/poker.js'
import { sleep } from '../support/chromium.ts'
import { openStudyRangeSettings, studyRangeInput, setStudyStreetRange, configureStudySolver, selectStudyAlgorithm } from '../support/study-controls.ts'
import { setupWorkbenchBrowser } from '../support/workbench.ts'

describe('Study live solver and settings', () => {
  const getWorkbench = setupWorkbenchBrowser()

  test('Study replaces the GTO lookup status after loading a decision', async () => {
    const { ctx, cdp: browser } = getWorkbench()
    if (!browser) {
      console.warn('No headless Chrome/Edge executable found. Skipping Study lookup status check.')
      return
    }
    const spot = 'gametype=Cash6mGeneral_6mNL50R50&depth=100&preflop_actions=F-F-F-R2.5-F-C'
    const status = `document.querySelector('[data-tst="study-solve-status"]')?.textContent ?? ''`
    for (const [query, expected] of [
      ['', /^策略来源：离线 GTO 数据库 · 基线近似$/],
      ['board=AsKd7c', /^策略来源：离线 GTO 数据库 · 原生 CFR · 范围未核实$/],
      ['board=AsKd7c&flop_actions=X', /^RiverBench GTO \(WASM\) · 单街 CFR\+ · \d+\.\d{3}s$/],
      ['board=&preflop_actions=R2.5-F-F-C-C&history_spot=5', /^策略来源：离线 GTO 数据库 · 多人翻前 · sample（MCCFR \+ CFR\+）/],
      ['board=AsKd7c&flop_actions=X-X', /^翻牌圈双方过牌结束/],
    ] as const) {
      const params = new URLSearchParams(spot)
      for (const [key, value] of new URLSearchParams(query)) params.set(key, value)
      await browser.navigate(`${ctx.baseUrl}/study/study${query ? `?${params}` : ''}`)
      const deadline = Date.now() + 20_000
      let displayed = await browser.eval<string>(status)
      while (!expected.test(displayed) && Date.now() < deadline) {
        await sleep(40)
        displayed = await browser.eval<string>(status)
      }
      expect(displayed).toMatch(expected)
      expect(displayed).not.toMatch(/ vs |底池 [\d.]+ bb/)
    }
  }, 60_000)

  test('Study hides strategy during lookup and solving', async () => {
    const { ctx, cdp: browser } = getWorkbench()
    if (!browser) return
    const hook = await browser.send<{ identifier: string }>('Page.addScriptToEvaluateOnNewDocument', { source: `
      const fetchSpot = window.fetch.bind(window);
      const pending = [];
      window.studyPendingLookups = pending;
      window.fetch = async (input, options) => {
        const url = new URL(typeof input === 'string' ? input : input.url ?? input, location.href);
        if (url.pathname === '/solutions/spot-solution/' && url.searchParams.get('board') === 'AsKd7c') {
          await new Promise((resolve) => pending.push(resolve));
        }
        return fetchSpot(input, options);
      };
      const post = Worker.prototype.postMessage;
      window.studyPendingSolves = [];
      Worker.prototype.postMessage = function(request, ...args) {
        if (request.kind === 'solve' && request.payload.board === 'AsKd7c' && !request.payload.includeActionLikelihoods) {
          window.studyPendingSolves.push(() => post.call(this, request, ...args));
        } else post.call(this, request, ...args);
      };
    ` })
    const waitFor = async (expression: string) => {
      const deadline = Date.now() + 12_000
      while (!(await browser.eval(expression)) && Date.now() < deadline) await sleep(40)
      expect(await browser.eval(expression)).toBe(true)
    }
    const frequencies = `Boolean(document.querySelector('[data-tst^="matrix-action-frequency-"]'))`
    const assertNoStrategy = async () => {
      expect(await browser.eval(frequencies)).toBe(false)
      expect(await browser.eval(`Boolean(document.querySelector('[data-tst="study-section-summary"], [data-tst="shrtbtn_practice_spot"]'))`)).toBe(false)
    }
    try {
      await browser.navigate(`${ctx.baseUrl}/study/strategy?gametype=Cash6mGeneral_6mNL50R50&depth=100&preflop_actions=F-F-F-R2.5-F-C&board=AsKd7c`)
      await waitFor('window.studyPendingLookups.length > 0')
      await assertNoStrategy()
      await browser.eval('window.studyPendingLookups.splice(0).forEach((release) => release())')
      await waitFor(frequencies)

      await browser.clickSelector('.rw-rail-node[data-active="true"] [data-action-code="X"]')
      await waitFor('window.studyPendingLookups.length > 0')
      await assertNoStrategy()
      await browser.eval('window.studyPendingLookups.splice(0).forEach((release) => release())')
      await waitFor('window.studyPendingSolves.length > 0')
      await assertNoStrategy()
      await browser.eval('window.studyPendingSolves.splice(0).forEach((release) => release())')
      await waitFor(frequencies)
    } finally {
      await browser.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: hook.identifier })
    }
  }, 35_000)

  test('Study starts live sampling with five players and gives priority to a matching offline sample', async () => {
    const { ctx, cdp: browser } = getWorkbench()
    if (!browser) return
    const query = 'gametype=Cash6mGeneral_6mNL50R50&depth=100&board='
    const status = '[data-tst="study-solve-status"]'
    const waitFor = async (selector: string) => {
      const expression = `!!document.querySelector(${JSON.stringify(selector)})`
      const deadline = Date.now() + 5000
      while (!(await browser.eval(expression)) && Date.now() < deadline) await sleep(40)
      expect(await browser.eval(expression)).toBe(true)
    }
    {
      const line = 'preflop_actions=R2.5-F-F-F-F&history_spot=5'
      const response = await fetch(`${ctx.baseUrl}/solutions/spot-solution/?${query}&${line}`)
      expect(await response.json()).toMatchObject({ found: true, spot: { solverSource: 'baseline_fallback' } })
      const sampled = await fetch(`${ctx.baseUrl}/solutions/spot-solution/?${query}&${line}&live_preflop=1`)
      expect(await sampled.json()).toMatchObject({ found: false, fallbackToClientSolver: true, spot: null,
        livePreflop: { livePositions: ['UTG', 'BB'] } })
      await browser.navigate(`${ctx.baseUrl}/study/study?${query}&${line}`)
      await waitFor('[data-tst="study-stop-solve"]')
      expect(await browser.eval<string>(`document.querySelector(${JSON.stringify(status)})?.textContent ?? ''`))
        .toContain('sample（MCCFR + CFR+）')
      await browser.clickSelector('[data-tst="study-stop-solve"]')
    }
    {
      const line = 'preflop_actions=F-RAI&history_spot=2'
      const api = await (await fetch(ctx.baseUrl + '/solutions/spot-solution/?' + query + '&' + line + '&live_preflop=1')).json()
      expect(api).toMatchObject({ found: false, fallbackToClientSolver: true,
        livePreflop: { livePositions: ['HJ', 'CO', 'BTN', 'SB', 'BB'] } })
      await browser.navigate(ctx.baseUrl + '/study/strategy?' + query + '&' + line)
      await waitFor('[data-tst="study-action-preview"]')
      await waitFor('[data-tst="study-stop-solve"]')
      expect(await browser.eval<string>("document.querySelector('" + status + "')?.textContent ?? ''")).toContain('sample（MCCFR + CFR+）')
      expect(await browser.eval(
        `(() => ({
          actions: [...document.querySelectorAll('.rw-rail-node[data-active="true"] button')].map((button) => button.textContent),
          hands: document.querySelectorAll('.rw-matrix-13x13 [data-hand]').length,
          neutralMatrix: [...document.querySelectorAll('.rw-matrix-13x13 [data-hand]')].every(
            (cell) => getComputedStyle(cell).backgroundImage === 'none' && !cell.matches('button') && !cell.querySelector('small'),
          ),
          frequencies: !!document.querySelector('[data-tst^="matrix-action-frequency-"]'),
          train: !!document.querySelector('[data-tst="shrtbtn_practice_spot"]'),
          exportRange: [...document.querySelectorAll('.rw-spot-bar button')].some((button) => button.textContent.includes('复制/导出范围')),
          lockEditor: !!document.querySelector('[data-tst="study-inline-nodelock"] input[type="range"]'),
          workerProgress: !!document.querySelector('[data-tst="study-solve-progress-value"]'),
        }))()`,
      )).toMatchObject({ actions: expect.arrayContaining(['Fold', 'Call']), hands: 169, neutralMatrix: true, frequencies: false,
        train: false, exportRange: false, lockEditor: false, workerProgress: false })
      await openStudyRangeSettings(browser)
      expect(await browser.eval(`Boolean(document.querySelector('dialog[data-tst="study-range-settings-dialog"][open] ${studyRangeInput}:enabled'))`)).toBe(true)
      await browser.clickSelector('[data-tst="study-range-settings-close"]')
      await browser.clickSelector('[data-tst="study-stop-solve"]')
      expect(await browser.eval<string>("document.querySelector('" + status + "')?.textContent ?? ''")).toBe('已停止实时采样')
    }

    const sampledLine = 'preflop_actions=R2.5-F-F-C-C&history_spot=5'
    const api = await (await fetch(ctx.baseUrl + '/solutions/spot-solution/?' + query + '&' + sampledLine + '&live_preflop=1')).json()
    expect(api).toMatchObject({ found: true, precomputed: true, fallbackToClientSolver: false, spot: {
      solverSource: 'sampled_mccfr', exactPrecomputed: false,
      sampleEvidence: { livePositions: ['UTG', 'BTN', 'SB', 'BB'], conditionalStatsAvailable: false },
    } })
    expect(api.livePreflop).toBeUndefined()
    await browser.navigate(ctx.baseUrl + '/study/strategy?' + query + '&' + sampledLine)
    await waitFor('[data-tst="study-sampled-evidence"]')
    try {
      // Zooming out increases the effective viewport in CSS pixels.
      for (const [width, height] of [[1440, 900], [1920, 1600], [768, 900]]) {
        await browser.setViewport(width, height)
        const { gap, rowGap } = await browser.eval<{ gap: number; rowGap: number }>(`(() => {
          const railPanel = document.querySelector('[data-tst="study-action-panel"]')
          const controls = document.querySelector('[data-tst="study-controls"]')
          return {
            gap: Math.round(controls.getBoundingClientRect().top - railPanel.getBoundingClientRect().bottom),
            rowGap: parseFloat(getComputedStyle(railPanel.parentElement).rowGap),
          }
        })()`)
        expect({ width, height, gap }).toEqual({ width, height, gap: rowGap })
      }
    } finally {
      await browser.setViewport(1440, 900)
    }
    expect(await browser.eval(`document.querySelector('[data-tst="study-solve-status"]').textContent`)).toContain('多人翻前 · sample（MCCFR + CFR+）')
    expect(await browser.eval(`document.querySelector('[data-tst="matrix-action-frequency-C"]').textContent`)).toBe('25.0%')
    expect(await browser.eval(`document.querySelector('[data-tst="study-sampled-evidence"]').textContent`)).toContain('未获得条件 EV 和权益')
    expect(await browser.eval(`document.querySelector('[data-tst="study-sampled-evidence"]').textContent`)).toContain('留出样本 NashConv')
    expect(await browser.eval(`document.querySelector('[data-tst="study-sampled-evidence"]').textContent`)).toContain('负值表示拟合响应')
    expect(await browser.eval(`!!document.querySelector('[data-tst="matrix-display-ev"], [data-tst="matrix-display-eq"]')`)).toBe(false)
    expect(await browser.eval(`getComputedStyle(document.querySelector('.rw-matrix-13x13 button[data-hand="AA"]')).backgroundImage`)).toContain('linear-gradient')
    await browser.clickSelector('[data-hand="AA"]')
    expect(await browser.eval(`!!document.querySelector('[data-tst="study-apply-nodelock"]')`)).toBe(false)
    await browser.clickSelector('.rw-rail-node[data-active="true"] [data-action-code="C"]')
    await waitFor('[data-tst="matrix-closed-status"]')
    expect(await browser.eval(`document.querySelector('[data-tst="matrix-closed-status"]').textContent`)).toContain('等待发出翻牌')
  }, 40_000)

  test('Study automatically starts a WASM Worker on a multiway miss, terminates it on a branch change, and renders a qualified live matrix', async () => {
    const { ctx, cdp: browser } = getWorkbench()
    if (!browser) return
    const query = 'gametype=Cash4mGeneral_4mNL50R50&depth=50&preflop_actions=R2.5-RAI-C&history_spot=3'
    const api = await (await fetch(ctx.baseUrl + '/solutions/spot-solution/?' + query + '&live_preflop=1')).json()
    expect(api).toMatchObject({ found: false, fallbackToClientSolver: true, spot: null,
      livePreflop: { livePositions: ['CO', 'BTN', 'SB', 'BB'] } })

    const hook = await browser.send<{ identifier: string }>('Page.addScriptToEvaluateOnNewDocument', { source: `
      const postWorkerMessage = Worker.prototype.postMessage;
      const terminateWorker = Worker.prototype.terminate;
      const sampleWorkers = new WeakMap();
      window.sampleTrace = { started: 0, terminated: [], finished: [] };
      Worker.prototype.postMessage = function(message, ...options) {
        if (message.kind === 'sample-preflop') {
          const sequence = ++window.sampleTrace.started;
          sampleWorkers.set(this, sequence);
          this.addEventListener('message', ({data}) => {
            if (data.type === 'done') window.sampleTrace.finished.push(sequence);
            if (sequence === 1 && data.type === 'progress' && data.progress === 15)
              document.querySelector('.rw-rail-node[data-active="true"] [data-action-code="C"]')?.click();
          });
        }
        return postWorkerMessage.call(this, message, ...options);
      };
      Worker.prototype.terminate = function() {
        if (sampleWorkers.has(this)) window.sampleTrace.terminated.push(sampleWorkers.get(this));
        return terminateWorker.call(this);
      };
    ` })
    try {
      await browser.navigate(ctx.baseUrl + '/study/strategy?' + query)
      const deadline = Date.now() + 20_000
      while (Date.now() < deadline && !(await browser.eval('!!document.querySelector("[data-tst=study-live-preflop-evidence]")'))) {
        await sleep(50)
      }
      expect(await browser.eval('window.sampleTrace')).toEqual({ started: 2, terminated: [1, 2], finished: [2] })
      expect(await browser.eval('location.search')).toContain('preflop_actions=R2.5-RAI-C-C')
      expect(await browser.eval('document.querySelector("[data-tst=study-solve-status]").textContent')).toContain('实时采样近似 · sample（MCCFR + CFR+）')
      expect(await browser.eval('document.querySelector("[data-tst=matrix-action-frequency-C]").textContent')).toBe('100.0%')
      expect(await browser.eval('!!document.querySelector("[data-tst=study-action-preview]")')).toBe(false)
    } finally {
      await browser.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: hook.identifier })
    }
  }, 40_000)

  test('Study switches algorithms on a multiway preflop decision', async () => {
    const { ctx, cdp: browser } = getWorkbench()
    if (!browser) return
    const query = 'gametype=Cash6mGeneral_6mNL50R50&depth=100&preflop_actions=R2.5-F-F-C-C&history_spot=5'
    const url = `${ctx.baseUrl}/solutions/spot-solution/?${query}&live_preflop=1&preflop_algorithm=mccfr`
    expect(await (await fetch(url)).json()).toMatchObject({ found: false, spot: null, livePreflop: { algorithm: 'mccfr' } })
    await browser.navigate(`${ctx.baseUrl}/study/study?${query}`)
    const status = `document.querySelector('[data-tst="study-solve-status"]')?.textContent ?? ''`
    const waitForStatus = async (fragment: string) => {
      const deadline = Date.now() + 12000
      let label = await browser.eval<string>(status)
      while (!label.includes(fragment) && Date.now() < deadline) {
        await sleep(40)
        label = await browser.eval<string>(status)
      }
      expect(label).toContain(fragment)
    }
    await waitForStatus('离线 GTO 数据库')
    try {
      await configureStudySolver(browser, { 'preflop-algorithm': 'mccfr' })
      await waitForStatus('MCCFR（Vanilla） · 种子')
      await configureStudySolver(browser, { 'preflop-algorithm': 'fast' })
      await waitForStatus('次迭代')
      expect(await browser.eval<string>(status)).toContain('快速 CFR+（摊牌近似）')
      expect(await browser.eval('!!document.querySelector("[data-tst^=matrix-action-frequency-]")')).toBe(true)
      await configureStudySolver(browser, { 'preflop-algorithm': 'sample', 'preflop-cache': 'bypass' })
      await waitForStatus('sample（MCCFR + CFR+） · 种子')
      await configureStudySolver(browser, { 'preflop-cache': 'only' })
      await waitForStatus('离线 GTO 数据库')
    } finally {
      await browser.eval(`localStorage.removeItem('riverbench.study-solver-settings.v1')`)
    }
  }, 35_000)

  test('Study applies per-street solver and cache settings from one dialog', async () => {
    const { ctx, cdp: browser } = getWorkbench()
    if (!browser) return
    const base = `${ctx.baseUrl}/study/strategy?gametype=Cash6mGeneral_6mNL50R50&depth=100&preflop_actions=F-F-F-R2.5-F-C`
    const status = `document.querySelector('[data-tst="study-solve-status"]')?.textContent ?? ''`
    const waitForStatus = async (fragment: string) => {
      const deadline = Date.now() + 15000
      let label = await browser.eval<string>(status)
      while (!label.includes(fragment) && Date.now() < deadline) {
        await sleep(40)
        label = await browser.eval<string>(status)
      }
      expect(label).toContain(fragment)
    }
    const spotRequests = `performance.getEntriesByType('resource').filter(entry => new URL(entry.name).pathname === '/solutions/spot-solution/').length`
    const dialog = '[data-tst="study-solver-settings-dialog"][open]'
    const cancel = `${dialog} [data-tst="study-solver-settings-cancel"]`
    const selectedTab = `document.querySelector('${dialog} [role="tab"][aria-selected="true"]')?.id`
    const expectPostflopOptions = async () => {
      for (const street of ['flop', 'turn', 'river']) {
        expect(await browser.eval(`(() => {
          const inputs = [...document.querySelectorAll('${dialog} [name="${street}-algorithm"]')];
          return { values: inputs.map(input => input.value), groups: new Set(inputs.map(input => input.closest('fieldset'))).size };
        })()`)).toEqual({ values: ['full-vanilla', 'fast', 'cfr_plus', 'dcfr', 'full-cfr-plus', 'full-dcfr'], groups: 1 })
      }
    }
    try {
      await browser.navigate(`${base}&board=AsKd7c`)
      await waitForStatus('离线 GTO 数据库')
      await browser.clickSelector('[data-tst="study-solver-settings-open"]')
      expect(await browser.eval(`[...document.querySelectorAll('${dialog} [role="tab"]')].map(tab => tab.textContent.trim())`))
        .toEqual(['翻前', '翻牌', '转牌', '河牌'])
      expect(await browser.eval(selectedTab)).toBe('study-solver-tab-flop')
      expect(await browser.eval(`[...document.querySelectorAll('${dialog} [role="tabpanel"]:not([hidden])')].map(panel => panel.id)`))
        .toEqual(['study-solver-panel-flop'])
      await browser.eval(`document.getElementById('study-solver-tab-flop').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }))`)
      expect(await browser.eval(selectedTab)).toBe('study-solver-tab-turn')
      expect(await browser.eval('document.activeElement.id')).toBe('study-solver-tab-turn')
      await browser.clickSelector('#study-solver-tab-flop')
      expect(await browser.eval(`(() => {
        const controls = document.querySelector('${dialog}');
        return [controls.querySelectorAll('select').length, controls.querySelectorAll('input[type=radio]:checked').length];
      })()`)).toEqual([0, 8])
      expect(await browser.eval<string>(`document.querySelector('${dialog}').textContent`)).not.toMatch(/高级算法|全树发牌|工作量倍率/)
      await browser.clickSelector('#study-solver-tab-preflop')
      expect(await browser.eval(`document.querySelector('${dialog} [name="preflop-algorithm"]:checked').value`)).toBe('full-cfr-plus')
      expect(await browser.eval(`[...document.querySelectorAll('#study-solver-panel-preflop [name="preflop-algorithm"]')]
        .filter(input => input.closest('label').getClientRects().length).map(input => input.value)`))
        .toEqual(['full-cfr-plus', 'full-vanilla', 'full-dcfr'])
      await browser.clickSelector('#study-solver-tab-flop')
      await expectPostflopOptions()
      expect(await browser.eval(`document.querySelectorAll('${dialog} [name$="-allow-auto-mccfr"]').length`)).toBe(0)
      for (const street of ['flop', 'turn', 'river']) {
        expect(await browser.eval(`document.querySelector('${dialog} [name="${street}-algorithm"]:checked').value`)).toBe('full-vanilla')
      }
      await browser.clickSelector('[data-tst="study-flop-cache-only"]')
      expect(await browser.eval(`document.querySelector('${dialog} [name="flop-cache"]:checked').value`)).toBe('only')
      await browser.clickSelector('#study-solver-tab-river')
      await browser.clickSelector('#study-solver-tab-flop')
      expect(await browser.eval(`document.querySelector('${dialog} [name="flop-cache"]:checked').value`)).toBe('only')
      await browser.eval(`document.getElementById('study-flop-wasm-iterations').value = '0'`)
      await browser.clickSelector('#study-solver-tab-river')
      await browser.clickSelector('[data-tst="study-solver-settings-apply"]')
      expect(await browser.eval(selectedTab)).toBe('study-solver-tab-flop')
      expect(await browser.eval('document.activeElement.id')).toBe('study-flop-wasm-iterations')
      await browser.clickSelector(cancel)
      await browser.clickSelector('[data-tst="study-solver-settings-open"]')
      expect(await browser.eval(`document.querySelector('${dialog} [name="flop-cache"]:checked').value`)).toBe('prefer')
      expect(await browser.eval(`document.getElementById('study-flop-wasm-iterations').value`)).toBe('')
      await browser.clickSelector(cancel)
      const count = await browser.eval<number>(spotRequests)
      await configureStudySolver(browser, {
        'flop-cache': 'bypass', 'flop-algorithm': 'fast', 'turn-cache': 'only',
        'river-cache': 'bypass', 'river-algorithm': 'cfr_plus',
        'flop-wasm-iterations': '1', 'river-wasm-iterations': '3',
      })
      await waitForStatus('RiverBench GTO (WASM) · 单街 CFR+')
      expect(await browser.eval<string>(status)).toMatch(/^RiverBench GTO \(WASM\) · 单街 CFR\+ · \d+\.\d{3}s$/)
      const evidence = '[data-tst="study-browser-solve-evidence"]'
      expect(await browser.eval(`document.querySelector('${evidence}').hidden`)).toBe(true)
      await browser.hoverSelector('[data-tst="study-browser-solve-source"]')
      expect(await browser.eval(`document.querySelector('${evidence}').hidden`)).toBe(false)
      const details = await browser.eval<string>(`document.querySelector('${evidence}').textContent`)
      expect(details).toContain('组合覆盖')
      expect(details).toMatch(/训练轮数\s*1 \/ 1 轮/)
      expect(details).not.toContain('求解耗时')
      expect(details).toMatch(/模型 NashConv\s*[\d.e+-]+ BBNashConv 目标0\.05 BB/)
      expect(await browser.eval(spotRequests)).toBe(count)
      await configureStudySolver(browser, { 'flop-wasm-iterations': '5' })
      await waitForStatus('RiverBench GTO (WASM) · 单街 CFR+')
      expect(await browser.eval<string>(`document.querySelector('${evidence}').textContent`)).toMatch(/训练轮数\s*5 \/ 5 轮/)
      expect(await browser.eval(spotRequests)).toBe(count)
      await browser.navigate(`${base}&board=AsKd7c4h&flop_actions=X-X`)
      await waitForStatus('离线缓存未命中')
      expect(await browser.eval(`!!document.querySelector('[data-tst="study-stop-solve"], [data-tst^="matrix-action-frequency-"]')`)).toBe(false)
      await browser.navigate(`${base}&board=AsKd7c4h2s&flop_actions=X-X&turn_actions=X-X`)
      await waitForStatus('RiverBench GTO (WASM) · Compact CFR+')
      expect(await browser.eval<string>(`document.querySelector('${evidence}').textContent`)).toMatch(/训练轮数\s*3 \/ 3 轮/)
      await configureStudySolver(browser, { 'river-wasm-nash-conv-target': '100' })
      await waitForStatus('RiverBench GTO (WASM) · Compact CFR+')
      expect(await browser.eval<string>(`document.querySelector('${evidence}').textContent`)).toMatch(/模型 NashConv\s*[\d.e+-]+ BBNashConv 目标100 BB/)
      await configureStudySolver(browser, { 'river-wasm-iterations': '31' })
      await waitForStatus('RiverBench GTO (WASM) · Compact CFR+')
      expect(await browser.eval(`document.querySelector('[data-tst="study-browser-solve-stop-reason"]')?.textContent`)).toBe('达到 NashConv 目标')
      expect(await browser.eval<string>(`document.querySelector('${evidence}').textContent`)).toMatch(/训练轮数\s*20 \/ 31 轮/)
      expect(await browser.eval(spotRequests)).toBe(0)
      await browser.navigate(`${ctx.baseUrl}/solutions/plo?variant=plo4`)
      await browser.clickSelector('[data-tst="study-solver-settings-open"]')
      await expectPostflopOptions()
      expect(await browser.eval(`document.getElementById('study-flop-wasm-iterations').value`)).toBe('5')
    } finally {
      await browser.eval(`localStorage.removeItem('riverbench.study-solver-settings.v1')`)
    }
  }, 90_000)

  test('Study uses a four-seat model for 72o and reports a budget error without inventing a heads-up strategy', async () => {
    const { ctx, cdp: browser } = getWorkbench()
    if (!browser) return
    const hook = await browser.send<{ identifier: string }>('Page.addScriptToEvaluateOnNewDocument', { source: `(() => {
      const fetchSpot = window.fetch.bind(window);
      window.multiwayPlanRequests = 0;
      window.fetch = (input, options) => {
        const url = new URL(typeof input === 'string' ? input : input.url ?? input, location.href);
        if ((url.pathname === '/solutions/spot-solution/' && url.searchParams.has('full_tree_algorithm')) ||
            (url.pathname === '/solutions/full-tree-plan/' && options?.method === 'POST')) {
          window.multiwayPlanRequests++;
          if (sessionStorage.getItem('force-study-budget-error') === 'yes') {
            return Promise.resolve(Response.json({ error: '全树求解超出模型预算' }, { status: 422 }));
          }
        }
        return fetchSpot(input, options);
      };
    })()` })
    const path = ctx.baseUrl + '/study/strategy?gametype=Cash6mGeneral_6mNL25R25&depth=30&board=5sKs6c&preflop_actions=F-C-C-R2.5-C-F-C-C&history_spot=0'
    const key = 'riverbench.study-solver-settings.v1'
    const status = `document.querySelector('[data-tst="study-solve-status"]')?.textContent ?? ''`
    const waitFor = async (fragment: string) => {
      const deadline = Date.now() + 45_000
      while (Date.now() < deadline && !(await browser.eval<string>(status)).includes(fragment)) await sleep(40)
      expect(await browser.eval<string>(status)).toContain(fragment)
    }
    try {
      await browser.navigate(path, 20_000)
      await waitFor('RiverBench GTO (WASM)')
      expect(await browser.eval('window.multiwayPlanRequests')).toBe(1)
      await openStudyRangeSettings(browser)
      await setStudyStreetRange(browser, 'flop', 'SB', 'AA,72o')
      await browser.clickSelector('[data-tst="study-range-settings-close"]')
      await waitFor('RiverBench GTO (WASM)')
      const evidence = await browser.eval<string>(`document.querySelector('[data-tst="study-full-tree-evidence"]').textContent`)
      expect(evidence).toContain('SB 18')
      for (const seat of ['HJ', 'CO', 'BTN']) expect(evidence).toMatch(new RegExp(seat + ' [0-9]{2,3}(?: |·|$)'))
      expect(await browser.eval('window.multiwayPlanRequests')).toBe(2)
      await browser.clickSelector('button[data-hand="72o"]')
      expect(await browser.eval(`document.querySelector('[data-tst="matrix-frequency-scope"]').textContent`)).toBe('72o')

      await browser.eval(`sessionStorage.setItem('force-study-budget-error', 'yes');
        localStorage.setItem('${key}', JSON.stringify({flop:{algorithm:'auto',cache:'bypass',wasmBudget:{iterations:5}}}))`)
      await browser.navigate(path + '&strategy_view=strategy', 20_000)
      await waitFor('全树求解超出模型预算')
      expect(await browser.eval('window.multiwayPlanRequests')).toBe(1)
      expect(await browser.eval(`document.querySelector('[data-tst="study-browser-solve-evidence"]') === null`)).toBe(true)
    } finally {
      await browser.eval(`sessionStorage.removeItem('force-study-budget-error'); localStorage.removeItem('${key}')`)
      await browser.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: hook.identifier })
    }
  }, 120_000)

  test('Study shows explicitly included weak hands on the reported postflop paths', async () => {
    const { ctx, cdp: browser } = getWorkbench()
    if (!browser) return
    const settingsKey = 'riverbench.study-solver-settings.v1'
    await browser.navigate(`${ctx.baseUrl}/study/strategy`)
    await browser.eval(`localStorage.setItem(${JSON.stringify(settingsKey)}, JSON.stringify({
      flop: { algorithm: 'fast', cache: 'bypass', wasmBudget: { iterations: 1 } },
      turn: { algorithm: 'fast', cache: 'bypass', wasmBudget: { iterations: 1 } },
    }))`)
    try {
      const status = `document.querySelector('[data-tst="study-solve-status"]')?.textContent ?? ''`
      const base = `${ctx.baseUrl}/study/strategy?strategy_view=strategy&gametype=Cash6mGeneral_6mNL25R25&depth=30&preflop_actions=F-F-F-R2.5-F-C`
      for (const [path, street, hand] of [
        ['board=Ts7h3s8h&flop_actions=B75-R8.2-C&turn_actions=X&history_spot=4', 'turn', 'A9o'],
        ['board=Jc8d3h&flop_actions=X&history_spot=1', 'flop', 'Q3s'],
        ['board=Jc5d4d&flop_actions=X&history_spot=1', 'flop', '32o'],
      ] as const) {
        await browser.navigate(`${base}&${path}`)
        await openStudyRangeSettings(browser)
        await setStudyStreetRange(browser, street, 'BB', 'QQ')
        await setStudyStreetRange(browser, street, 'BTN', `AA,${hand}:0.01`)
        await browser.clickSelector('[data-tst="study-range-settings-close"]')
        const deadline = Date.now() + 30_000
        let result = await browser.eval<string>(status)
        while (!result.includes('RiverBench GTO (WASM)') && Date.now() < deadline) {
          await sleep(50)
          result = await browser.eval<string>(status)
        }
        expect(result).toContain('单街 CFR+')
        expect(await browser.eval<string[]>(`Array.from(document.querySelectorAll('.rw-matrix-13x13 button[data-hand]'))
          .filter(cell => cell.style.opacity === '1').map(cell => cell.dataset.hand).sort()`)).toEqual(['AA', hand].sort())
        const scope = `document.querySelector('[data-tst="matrix-frequency-scope"]')?.textContent`
        expect(await browser.eval(scope)).toBe('整体范围')
        const cell = `.rw-matrix-cell[data-hand="${hand}"]`
        await browser.clickSelector(cell)
        expect(await browser.eval(scope)).toBe(hand)
      }
    } finally {
      await browser.eval(`localStorage.removeItem(${JSON.stringify(settingsKey)})`)
    }
  }, 105_000)

  test('Study keeps the same sampling model when changing training rules', async () => {
    const { ctx, cdp: browser } = getWorkbench()
    if (!browser) return
    const base = `${ctx.baseUrl}/study/strategy?gametype=Cash6mGeneral_6mNL25R25&depth=30`
    const preflop = `${base}&preflop_actions=F-F-C&history_spot=3`
    const postflop = `${base}&preflop_actions=F-F-F-R2.5-F-C`
    const status = `document.querySelector('[data-tst="study-solve-status"]')?.textContent ?? ''`
    const evidence = '[data-tst="study-full-tree-evidence"]'
    const fullTreeSource = '[data-tst="study-full-tree-source"]'
    const stop = `document.querySelector('[data-tst="study-stop-solve"]')`
    const waitForStatus = async (fragment: string) => {
      const deadline = Date.now() + 12_000
      let label = await browser.eval<string>(status)
      while (!label.includes(fragment) && Date.now() < deadline) {
        await sleep(40)
        label = await browser.eval<string>(status)
      }
      expect(label).toContain(fragment)
    }
    const assertAlgorithm = async () => {
      const prefix = `RiverBench GTO (WASM) · 采样 MCCFR · `
      await waitForStatus(prefix)
      const summary = (await browser.eval<string>(status)).trim()
      expect(summary.slice(prefix.length)).toMatch(/^\d+\.\d{3}s$/)
      expect(await browser.eval(`Boolean(${stop})`)).toBe(false)
      expect(await browser.eval(`!!document.querySelector('[data-tst^="matrix-action-frequency-"]')`)).toBe(true)
    }
    const fullRequests = `performance.getEntriesByType('resource').filter(entry => new URL(entry.name).searchParams.has('full_tree_algorithm')).length`
    try {
      await browser.navigate(preflop)
      await browser.eval(`(() => {
        const values = window.fullTreeProgress = [];
        window.railProgressMismatches = [];
        const header = document.querySelector('[data-tst="study-solve-header"]');
        const railProgress = document.querySelector('[data-tst="study-rail-progress"]');
        const observer = new MutationObserver(() => {
          if (!(${status}).includes('正在实时求解 · 全树 Vanilla CFR')) {
            if (values.length) observer.disconnect();
            return;
          }
          const bar = header.querySelector('[role="progressbar"]');
          const label = header.querySelector('[data-tst="study-solve-progress-value"]');
          const percent = bar?.getAttribute('aria-valuenow');
          if (percent === null || percent === undefined || !${stop}
              || label?.textContent !== percent + '%' || bar.getBoundingClientRect().height <= 0) return;
          if (railProgress.hidden || railProgress.dataset.progress !== percent) {
            window.railProgressMismatches.push([percent, railProgress.dataset.progress]);
          }
          if (values.at(-1) !== Number(percent)) values.push(Number(percent));
        });
        observer.observe(header, { subtree: true, childList: true, characterData: true, attributes: true,
          attributeFilter: ['aria-valuenow'] });
      })()`)
      await configureStudySolver(browser, {
        'preflop-algorithm': 'full-vanilla', 'preflop-cache': 'bypass', 'preflop-wasm-iterations': '2',
        'flop-algorithm': 'full-cfr-plus', 'flop-cache': 'prefer', 'flop-wasm-iterations': '2',
        'turn-algorithm': 'full-dcfr', 'turn-cache': 'only', 'turn-wasm-iterations': '2',
        'river-algorithm': 'full-vanilla', 'river-cache': 'bypass',
        'river-wasm-iterations': '3',
      })
      await assertAlgorithm()
      expect(await browser.eval(`document.querySelector('${evidence}').hidden`)).toBe(true)
      await browser.hoverSelector(fullTreeSource)
      expect(await browser.eval(`document.querySelector('${evidence}').hidden`)).toBe(false)
      const details = await browser.eval<string>(`document.querySelector('${evidence}').textContent`)
      expect(details).not.toContain('求解引擎')
      expect(details).toContain('更新规则Vanilla CFR')
      expect(details).not.toContain('NashConv 目标')
      expect(details).not.toContain('独立评估样本')
      await browser.hoverSelector(evidence)
      expect(await browser.eval(`document.querySelector('${evidence}').hidden`)).toBe(false)
      await browser.moveMouse(1, 1)
      await browser.eval(`document.querySelector('${fullTreeSource}').focus()`)
      expect(await browser.eval(`document.querySelector('${fullTreeSource}').getAttribute('aria-expanded')`)).toBe('true')
      await browser.eval(`document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`)
      expect(await browser.eval(`document.querySelector('${evidence}').hidden`)).toBe(true)
      const values = await browser.eval<number[]>('window.fullTreeProgress')
      expect(values[0]).toBe(0)
      expect(values.some((value) => value > 0 && value < 30)).toBe(true)
      expect(values.some((value) => value > 35 && value < 100)).toBe(true)
      expect(values).toEqual([...values].sort((a, b) => a - b))
      expect(await browser.eval('window.railProgressMismatches')).toEqual([])
      await browser.navigate(`${postflop}&board=AsKd7c`)
      await assertAlgorithm()
      const flopDetails = await browser.eval<string>(`document.querySelector('${evidence}').textContent`)
      expect(flopDetails).toContain('各座输入底牌')
      expect(flopDetails).not.toContain('下注模型')
      expect(flopDetails).not.toContain('发牌范围')
      await browser.navigate(`${postflop}&board=AsKd7c4h&flop_actions=X-X`)
      await waitForStatus('离线缓存未命中')
      expect(await browser.eval(fullRequests)).toBe(0)
      await configureStudySolver(browser, { 'turn-cache': 'bypass' })
      await assertAlgorithm()
      await browser.navigate(`${postflop}&board=AsKd7c4h2s&flop_actions=X-X&turn_actions=X-X`)
      await assertAlgorithm()
      expect(await browser.eval<string>(`document.querySelector('${evidence}').textContent`)).toMatch(/训练轮数\s*3 \/ 3 轮/)
      const stopReason = '[data-tst="study-full-tree-stop-reason"]'
      expect(await browser.eval(`document.querySelector('${stopReason}')?.textContent`)).toBe('达到训练样本预算')
      await configureStudySolver(browser, { 'river-wasm-iterations': '31' })
      await assertAlgorithm()
      await browser.hoverSelector(fullTreeSource)
      expect(await browser.eval(`document.querySelector('${stopReason}')?.textContent`)).toBe('达到训练样本预算')
      const sampledDetails = await browser.eval<string>(`document.querySelector('${evidence}').textContent`)
      expect(sampledDetails).toMatch(/训练轮数\s*31 \/ 31 轮/)
      expect(sampledDetails).toMatch(/NashConv 95% 上界≤ [\d,.]+ BB/)
      expect(sampledDetails).toContain('样本 NashConv')
      const openSettings = '[data-tst="study-solver-settings-open"]'
      const target = 'document.querySelector("#study-river-wasm-nash-conv-target")'
      const off = '#study-river-wasm-nash-conv-off'
      await browser.clickSelector(openSettings)
      expect(await browser.eval(`${target}.disabled`)).toBe(false)
      expect(await browser.eval(`document.querySelector('${off}').disabled`)).toBe(false)
      await browser.clickSelector('[data-tst="study-river-algorithm-dcfr"]')
      expect(await browser.eval(`${target}.disabled`)).toBe(false)
      await browser.clickSelector('[data-tst="study-solver-settings-cancel"]')
      await browser.clickSelector(openSettings)
      expect(await browser.eval(`${target}.disabled`)).toBe(false)
      await browser.clickSelector('[data-tst="study-solver-settings-cancel"]')
      // Published profiles carry no budget provenance. Request the default to use one.
      await configureStudySolver(browser, { 'flop-wasm-iterations': '' })
      await browser.navigate(`${ctx.baseUrl}/study/strategy?gametype=Cash6mGeneral_6mNL50R50&depth=100&preflop_actions=F-F-F-R2.5-F-C&board=AsKd7c`)
      await waitForStatus('离线 GTO 数据库')
      expect(await browser.eval(fullRequests)).toBe(0)
    } finally {
      await browser.eval(`localStorage.removeItem('riverbench.study-solver-settings.v1')`)
    }
  }, 120_000)

  for (const iterations of [undefined, 64]) {
    test(`Study solves the five-way 13 BB flop at ${iterations ?? 'default'} rounds in the browser`, async () => {
      const { ctx, cdp: browser } = getWorkbench()
      if (!browser) return
      const key = 'riverbench.study-solver-settings.v1'
      const rounds = iterations ?? 16
      const settings = { flop: { cache: 'bypass', wasmBudget: { iterations } } }
      try {
        await browser.navigate(ctx.baseUrl + '/practice/play')
        await browser.eval(`localStorage.setItem('${key}', JSON.stringify(${JSON.stringify(settings)}))`)
        await browser.navigate(ctx.baseUrl + '/study/strategy?gametype=Cash6mGeneral_6mNL25R25&depth=30' +
          '&preflop_actions=C-C-R2.5-C-F-C-C-C&board=5hKc7d&history_spot=0')
        const evidence = `document.querySelector('[data-tst="study-full-tree-evidence"]')?.textContent ?? ''`
        const deadline = Date.now() + 90_000
        let details = ''
        while (Date.now() < deadline) {
          details = await browser.eval<string>(evidence)
          if (details.includes(`${rounds} / ${rounds}`)) break
          const status = await browser.eval<string>(`document.querySelector('[data-tst="study-solve-status"]')?.textContent ?? ''`)
          if (status.includes('超出预算')) throw new Error(status)
          await sleep(100)
        }
        expect(details).toContain(`${rounds} / ${rounds}`)
        expect(details).not.toContain('求解引擎')
        expect(details).toContain('更新规则Vanilla CFR')
        // The sampler expands only visited branches. A better continuation
        // policy can complete the same round budget with fewer public nodes.
        expect(details).toMatch(/后续决策覆盖率[\d.]+%/)
        expect(details).toMatch(/模型节点[1-9][\d,]*/)
        const frequencies = await browser.eval<number[]>(`['X', 'B33', 'B75', 'B125'].map(code =>
          parseFloat(document.querySelector('[data-tst="matrix-action-frequency-' + code + '"]')?.textContent))`)
        expect(Math.abs(frequencies.reduce((sum, p) => sum + p, 0) - 100)).toBeLessThan(0.21)
      } finally {
        await browser.eval(`localStorage.removeItem('${key}')`)
      }
    }, 110_000)
  }

  test('Study sampled Vanilla CFR carries the four-seat turn through the sampled river', async () => {
    const { ctx, cdp: browser } = getWorkbench()
    if (!browser) return
    try {
      const path = ctx.baseUrl + '/study/strategy?gametype=Cash6mGeneral_6mNL25R25&depth=30' +
        '&preflop_actions=F-C-C-R2.5-C-F-C-C&flop_actions=B33-C-C-C'
      await browser.navigate(path + '&board=5sKs6c7d')
      await configureStudySolver(browser, {
        'turn-algorithm': 'full-vanilla', 'turn-cache': 'bypass', 'turn-wasm-iterations': '1',
        'river-algorithm': 'full-vanilla', 'river-cache': 'bypass', 'river-wasm-iterations': '1',
      })
      const readSolve = async () => {
        const selector = '[data-tst="study-full-tree-evidence"]'
        const deadline = Date.now() + 20_000
        while (Date.now() < deadline) {
          const details = await browser.eval<string>(`document.querySelector('${selector}')?.textContent ?? ''`)
          if (details.includes('更新规则Vanilla CFR')) return details
          await sleep(50)
        }
        throw new Error('Timed out waiting for the sampled Vanilla CFR result')
      }
      const turn = await readSolve()
      expect(turn).toContain('后续街策略分组')
      await browser.navigate(path + '&board=5sKs6c7d2h&turn_actions=X-X-X-X')
      const river = await readSolve()
      expect(river).not.toContain('后续街策略分组')
      for (const seat of ['HJ', 'CO', 'BTN', 'SB']) {
        const pattern = new RegExp(`\\b${seat} ([0-9,]+)`)
        const count = (details: string) => Number(details.match(pattern)?.[1]?.replaceAll(',', ''))
        expect(count(turn)).toBeLessThan(1128) // C(48, 2) before conditioning on the betting line.
        expect(count(river)).toBeGreaterThan(0)
        expect(count(river)).toBeLessThan(count(turn))
      }
    } finally {
      await browser.eval(`localStorage.removeItem('riverbench.study-solver-settings.v1')`)
    }
  }, 60_000)

  test('Study keeps a stable dialog width and adapts the solver and budget columns to the available space', async () => {
    const { ctx, cdp: browser } = getWorkbench()
    if (!browser) return
    await browser.navigate(`${ctx.baseUrl}/study/strategy?gametype=Cash6mGeneral_6mNL50R50&depth=100&preflop_actions=F-F-F-R2.5-F-C&board=AsKd7c`)
    await browser.clickSelector('[data-tst="study-solver-settings-open"]')
    try {
      for (const width of [1280, 640, 390]) {
        await browser.setViewport(width, 900)
        const layout = await browser.eval(`(() => {
          const panel = document.querySelector('#study-solver-panel-flop')
          const dialog = panel.closest('dialog')
          const rect = selector => panel.querySelector(selector).getBoundingClientRect()
          const primary = panel.querySelector('[name=flop-algorithm]').closest('fieldset').getBoundingClientRect()
          const execution = rect('.rw-solver-execution')
          const [compact, sampling] = [...panel.querySelectorAll('.rw-solver-options label')].map(el => el.getBoundingClientRect())
          const iterations = rect('[name=flop-wasm-iterations]'), target = rect('[name=flop-wasm-nash-conv-target]')
          const budget = rect('.rw-solver-budget'), cache = panel.querySelector('[name=flop-cache]').closest('fieldset').getBoundingClientRect()
          const apply = dialog.querySelector('[type=submit]').getBoundingClientRect()
          return {
            dialogWidth: dialog.offsetWidth, overflow: dialog.scrollWidth - dialog.clientWidth,
            splitMethods: execution.left > primary.right && Math.abs(execution.top - primary.top) < 1,
            stackedMethods: primary.left === execution.left && execution.top >= primary.bottom,
            primaryShare: primary.width / (primary.width + execution.width),
            equalButtons: compact.width === sampling.width && compact.left === sampling.left && compact.bottom <= sampling.top,
            descriptionsOnRight: [...panel.querySelectorAll('.rw-solver-options dd')].every(el => el.getBoundingClientRect().left > compact.right),
            twoColumns: target.left > iterations.right && Math.abs(target.top - iterations.top) < 1,
            stacked: target.left === iterations.left && target.top > iterations.bottom,
            gapAbove: budget.top - cache.bottom, gapBelow: apply.top - budget.bottom,
          }
        })()`)
        expect(layout).toMatchObject({ overflow: 0, equalButtons: true, descriptionsOnRight: true,
          twoColumns: width !== 390, stacked: width === 390,
          splitMethods: width !== 390, stackedMethods: width === 390 })
        if (width !== 390) expect(layout.primaryShare).toBeCloseTo(0.3, 3)
        expect(layout.gapAbove).toBeGreaterThanOrEqual(16)
        expect(layout.gapBelow).toBeGreaterThanOrEqual(16)
        await browser.clickSelector('#study-solver-tab-preflop')
        expect(await browser.eval('document.querySelector("#study-solver-settings-dialog").offsetWidth')).toBe(layout.dialogWidth)
        await browser.clickSelector('#study-solver-tab-flop')
      }
    } finally {
      await browser.setViewport(1440, 900)
      await browser.clickSelector('[data-tst="study-solver-settings-cancel"]')
    }
  })

  test('Study separates the primary rule from Compact and sampling and restores saved choices', async () => {
    const { ctx, cdp: browser } = getWorkbench()
    if (!browser) return
    const key = 'riverbench.study-solver-settings.v1'
    const check = (name: string) => browser.eval<boolean>(`document.querySelector('[name="flop-${name}"]').checked`)
    const click = (id: string) => browser.clickSelector(`[data-tst="study-${id}"]`)
    await browser.navigate(`${ctx.baseUrl}/study/strategy?gametype=Cash6mGeneral_6mNL50R50&depth=100&preflop_actions=F-F-F-R2.5-F-C&board=AsKd7c`)
    try {
      await click('solver-settings-open')
      expect(await browser.eval(`[...document.querySelectorAll('[name="flop-algorithm"]')].map(el => el.parentElement.textContent.trim())`))
        .toEqual(['CFR', 'CFR+', 'DCFR'])
      await click('flop-algorithm-cfr_plus')
      await click('flop-compact')
      expect(await check('sampling')).toBe(false)
      await click('flop-sampling')
      expect(await check('compact')).toBe(false)
      await click('flop-sampling')
      await click('flop-cache-only')
      await click('solver-settings-apply')
      expect(await browser.eval(`JSON.parse(localStorage.getItem('${key}')).flop.algorithm`)).toBe('exact-cfr-plus')
      await click('solver-settings-open')
      expect(await check('sampling')).toBe(false)
      await click('flop-compact')
      await click('solver-settings-cancel')
      await click('solver-settings-open')
      expect(await check('compact')).toBe(false)
      await click('flop-algorithm-vanilla')
      expect(await browser.eval(`document.querySelector('[name="flop-compact"]').disabled`)).toBe(true)
      await click('solver-settings-cancel')
    } finally {
      await browser.eval(`localStorage.removeItem('${key}')`)
    }
  })

  test('Study migrates saved solver settings and switches explicit algorithms on the same heads-up node', async () => {
    const { ctx, cdp: browser } = getWorkbench()
    if (!browser) return
    const key = 'riverbench.study-solver-settings.v1'
    const open = '[data-tst="study-solver-settings-open"]'
    const cancel = '[data-tst="study-solver-settings-cancel"]'
    const apply = '[data-tst="study-solver-settings-apply"]'
    const openRiver = async () => {
      await browser.clickSelector(open)
      await browser.clickSelector('#study-solver-tab-river')
    }
    const choose = (street: string, algorithm: string) => selectStudyAlgorithm(browser, street, algorithm)
    const checked = (street: string) => browser.eval<string>(`document.querySelector('[name="${street}-algorithm"]:checked').value`)
    const status = `document.querySelector('[data-tst="study-solve-status"]')?.textContent ?? ''`
    const fullTree = `Boolean(document.querySelector('[data-tst="study-full-tree-source"]'))`
    const singleStreet = `Boolean(document.querySelector('[data-tst="study-browser-solve-source"]'))`
    const plans = () => browser.eval<number>(`performance.getEntriesByType('resource')
      .filter(({ name }) => new URL(name).searchParams.has('full_tree_algorithm')).length`)
    const node = `(() => {
      const query = new URLSearchParams(location.search);
      const actor = document.querySelector('.rw-rail-node[data-active="true"] strong')?.textContent;
      return [...['board', 'preflop_actions', 'flop_actions', 'history_spot'].map(key => query.get(key)), actor];
    })()`
    const waitFor = async (expression: string) => {
      const deadline = Date.now() + 20_000
      while (!(await browser.eval<boolean>(expression))) {
        if (Date.now() >= deadline) throw new Error(`Unexpected Study status: ${await browser.eval(status)}`)
        await sleep(50)
      }
    }
    const line = '&preflop_actions=F-F-F-R2.5-F-C&board=AsKd7c4h2s&flop_actions=X-X&turn_actions=X-X&river_actions=X-RAI&history_spot=2'
    const path = `${ctx.baseUrl}/study/strategy?gametype=Cash6mGeneral_6mNL25R25&depth=30${line}`
    try {
      await browser.navigate(`${ctx.baseUrl}/practice/play`)
      await browser.eval(`localStorage.setItem('${key}', JSON.stringify({
        river: { algorithm: 'auto', cache: 'prefer', wasmBudget: { iterations: 1 } }
      }))`)
      await browser.navigate(path)
      await waitFor(`${fullTree} && (${status}).includes('采样 MCCFR')`)
      const original = await browser.eval<string[]>(node)
      const sampledPlans = await plans()
      expect(sampledPlans).toBeGreaterThan(0)

      await openRiver()
      expect(await checked('river')).toBe('vanilla')
      expect(await browser.eval(`document.getElementById('study-river-wasm-nash-conv-target').disabled`)).toBe(false)
      await browser.clickSelector('#study-solver-tab-turn')
      await choose('turn', 'fast')
      await browser.clickSelector(apply)
      expect(await plans()).toBe(sampledPlans)
      expect(await browser.eval(fullTree)).toBe(true)

      await openRiver()
      expect(await checked('river')).toBe('vanilla')
      expect(await checked('turn')).toBe('cfr_plus')
      await choose('river', 'cfr_plus')
      expect(await browser.eval(`document.getElementById('study-river-wasm-nash-conv-target').disabled`)).toBe(false)
      await browser.clickSelector(cancel)
      await openRiver()
      expect(await checked('river')).toBe('vanilla')

      await choose('river', 'cfr_plus')
      await browser.clickSelector(apply)
      await waitFor(`${singleStreet} && !${fullTree}`)
      expect(await plans()).toBe(sampledPlans)
      expect(await browser.eval(node)).toEqual(original)

      await openRiver()
      await choose('river', 'full-vanilla')
      await browser.clickSelector(apply)
      await waitFor(fullTree)
      expect(await plans()).toBe(sampledPlans)

      await openRiver()
      await choose('river', 'cfr_plus')
      await browser.clickSelector(apply)
      await waitFor(singleStreet)
      await browser.navigate(path)
      await waitFor(`${singleStreet} && !${fullTree}`)
      expect(await plans()).toBe(0)
      const saved = await browser.eval(`JSON.parse(localStorage.getItem('${key}'))`)
      expect(saved).toMatchObject({
        river: { algorithm: 'cfr_plus' }, turn: { algorithm: 'cfr_plus' }, flop: { algorithm: 'full-vanilla' },
      })

      await browser.navigate(`${ctx.baseUrl}/study/strategy?gametype=Cash6mGeneral_6mNL50R50&depth=100${line}`)
      // The saved one-iteration model cannot use an unversioned library strategy.
      await waitFor(`${singleStreet} && !${fullTree}`)
      expect(await plans()).toBe(0)
      await configureStudySolver(browser, { 'river-cache': 'only' })
      await browser.navigate(path)
      await waitFor(`(${status}).includes('离线缓存未命中')`)
      expect(await browser.eval(singleStreet)).toBe(false)
      expect(await plans()).toBe(0)
    } finally {
      await browser.eval(`localStorage.removeItem('${key}')`)
    }
  }, 65_000)

  test('Study leaves unsupported multiway Hold’em and Omaha nodes without silently switching solvers', async () => {
    const { ctx, cdp: browser } = getWorkbench()
    if (!browser) return
    const key = 'riverbench.study-solver-settings.v1'
    const headsUpOnly = '所选算法仅支持双人德州翻后'
    const hook = await browser.send<{ identifier: string }>('Page.addScriptToEvaluateOnNewDocument', { source: `(() => {
      window.studyWorkerSolves = [];
      const post = Worker.prototype.postMessage;
      Worker.prototype.postMessage = function (message, ...options) {
        if (['solve', 'full-tree'].includes(message?.kind)) window.studyWorkerSolves.push(message.kind);
        return post.call(this, message, ...options);
      }
    })()` })
    const waitForDisabled = async (scope: string, message = headsUpOnly) => {
      const status = `[...document.querySelectorAll('${scope}')].map(node => node.textContent).join(' ')`
      const deadline = Date.now() + 5000
      while (!(await browser.eval<string>(status)).includes(message) && Date.now() < deadline) await sleep(50)
      expect(await browser.eval<string>(status)).toContain(message)
      expect(await browser.eval(`window.studyWorkerSolves`)).toEqual([])
      expect(await browser.eval(`performance.getEntriesByType('resource')
        .some(({ name }) => new URL(name).searchParams.has('full_tree_algorithm'))`)).toBe(false)
    }
    try {
      await browser.navigate(`${ctx.baseUrl}/practice/play`)
      await browser.eval(`localStorage.setItem('${key}', JSON.stringify({
        preflop: { cache: 'only' },
        turn: { algorithm: 'fast', cache: 'bypass' }
      }))`)
      const line = 'gametype=Cash6mGeneral_6mNL25R25&depth=30&preflop_actions=F-C-C-R2.5-C-F-C-C' +
        '&board=5sKs6c7d&flop_actions=B33-C-C-C&history_spot=0'
      await browser.navigate(`${ctx.baseUrl}/study/strategy?${line}`)
      await waitForDisabled('[data-tst="study-solve-status"]')
      expect(await browser.eval(`new URLSearchParams(location.search).get('board')`)).toBe('5sKs6c7d')
      expect(await browser.eval(`Boolean(document.querySelector('[data-tst^="matrix-action-frequency-"]'))`)).toBe(false)
      await configureStudySolver(browser, { 'turn-algorithm': 'dcfr' })
      await waitForDisabled('[data-tst="study-solve-status"]', headsUpOnly)

      await browser.navigate(`${ctx.baseUrl}/solutions/plo?variant=plo4`)
      await browser.clickSelector('[data-tst="plo-preset-turn-ak74-ip"]')
      await waitForDisabled('[role="status"]', headsUpOnly)
      expect(await browser.eval(`document.querySelector('[data-tst="plo-preset-turn-ak74-ip"]').getAttribute('aria-pressed')`)).toBe('true')
      expect(await browser.eval(`Boolean(document.querySelector('[data-tst="plo-study-result"]'))`)).toBe(false)
    } finally {
      await browser.eval(`localStorage.removeItem('${key}')`)
      await browser.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: hook.identifier })
    }
  }, 35_000)

  test('Study solves the 30 BB UTG opener with the configured preflop range', async () => {
    const { ctx, cdp: browser } = getWorkbench()
    if (!browser) return
    const query = 'strategy_view=strategy&gametype=Cash6mGeneral_6mNL25R25&depth=30&history_spot=0'
    const status = `document.querySelector('[data-tst="study-solve-status"]')?.textContent ?? ''`
    try {
      await browser.navigate(`${ctx.baseUrl}/study/strategy?${query}`)
      await configureStudySolver(browser, {
        'preflop-algorithm': 'full-cfr-plus', 'preflop-cache': 'bypass', 'preflop-wasm-iterations': '1',
        'preflop-wasm-nash-conv-target': '0.01',
      })
      const deadline = Date.now() + 180_000
      let text = await browser.eval<string>(status)
      while (!text.includes('WASM) · 采样') && Date.now() < deadline) {
        await sleep(100)
        text = await browser.eval<string>(status)
      }
      expect(text).toContain('WASM) · 采样 MCCFR')
      await openStudyRangeSettings(browser)
      const range = await browser.eval<string>(`document.querySelector('${studyRangeInput}').value`)
      await browser.clickSelector('[data-tst="study-range-settings-close"]')
      const details = await browser.eval<string>(`document.querySelector('[data-tst="study-full-tree-evidence"]').textContent`)
      expect(range).toBe(CASH_6MAX_100BB_CHARTS.UTG.open.range)
      expect(details).toContain(`UTG ${parseRange(range).length}`)
      expect(details).toContain(`BB ${parseRange(BB_VS_BTN_REFERENCE.range).length}`)
      expect(await browser.eval(`document.querySelectorAll('button.rw-matrix-cell[data-hand]').length`)).toBe(169)

      const hands = [...new Set(parseRange(range).map(({ a, b }) => handClass(a, b)))].sort()
      expect(await browser.eval(`[...document.querySelectorAll('button.rw-matrix-cell[data-hand]')]
        .filter(cell => cell.style.opacity === '1').map(cell => cell.dataset.hand).sort()`)).toEqual(hands)
    } finally {
      await browser.eval(`localStorage.removeItem('riverbench.study-solver-settings.v1')`)
    }
  }, 195_000)

  test('Study solves the configured BTN hand classes after two limps and a CO raise', async () => {
    const { ctx, cdp: browser } = getWorkbench()
    if (!browser) return
    try {
      await browser.navigate(`${ctx.baseUrl}/study/strategy?gametype=Cash6mGeneral_6mNL25R25&depth=30&preflop_actions=C-C-R2.5&history_spot=3`)
      await configureStudySolver(browser, { 'preflop-algorithm': 'full-cfr-plus', 'preflop-cache': 'bypass' })
      const read = () => browser.eval<{ status: string; cells: number; scope: string }>(`({
        status: document.querySelector('[data-tst="study-solve-status"]')?.textContent ?? '',
        cells: [...document.querySelectorAll('button.rw-matrix-cell[data-hand] small')].filter(cell => cell.textContent.trim() !== '—').length,
        scope: document.querySelector('[data-tst="matrix-frequency-scope"]')?.textContent ?? '',
      })`)
      let result = await read()
      const deadline = Date.now() + 40_000
      while (!result.status.includes('RiverBench GTO (WASM) · 采样 MCCFR') && Date.now() < deadline) {
        await sleep(40)
        result = await read()
      }
      expect(result.status).toContain('RiverBench GTO (WASM) · 采样 MCCFR')
      await openStudyRangeSettings(browser)
      const range = await browser.eval<string>(`document.querySelector('${studyRangeInput}').value`)
      await browser.clickSelector('[data-tst="study-range-settings-close"]')
      const classCount = new Set(parseRange(range).map(({ a, b }) => handClass(a, b))).size
      expect(await browser.eval(`document.querySelector('[data-tst="study-full-tree-evidence"]').textContent`)).toContain(`${classCount}/${classCount}`)
      expect(result.cells).toBe(classCount)
      expect(result.scope).toBe('模型范围')
      for (const hand of ['AA', 'AKs']) {
        await browser.clickSelector(`button.rw-matrix-cell[data-hand="${hand}"]`)
        const actions = await browser.eval<{ hand: string; fold: number; raise: number; foldEv: number; raiseEv: number }>(`({
          hand: document.querySelector('[data-tst="matrix-frequency-scope"]')?.textContent?.trim(),
          fold: parseFloat(document.querySelector('[data-tst="matrix-action-frequency-F"]')?.textContent ?? ''),
          raise: parseFloat(document.querySelector('[data-tst="matrix-action-frequency-R8"]')?.textContent ?? ''),
          foldEv: parseFloat(document.querySelector('[data-tst="matrix-action-ev-F"]')?.textContent?.trim().slice(3) ?? ''),
          raiseEv: parseFloat(document.querySelector('[data-tst="matrix-action-ev-R8"]')?.textContent?.trim().slice(3) ?? ''),
        })`)
        expect(actions.hand).toBe(hand)
        expect(actions.fold).toBeLessThan(90)
        expect(Number.isFinite(actions.raise)).toBe(true)
        expect(Number.isFinite(actions.raiseEv)).toBe(true)
      }
    } finally {
      await browser.eval(`localStorage.removeItem('riverbench.study-solver-settings.v1')`)
    }
  }, 65_000)

  test('Study keeps a sampled Hold’em node lock when changing its WASM budget', async () => {
    const { ctx, cdp: browser } = getWorkbench()
    if (!browser) return
    const evidence = '[data-tst="study-full-tree-evidence"]'
    const frequency = '[data-tst="matrix-action-frequency-RAI"]'
    const lock = '[data-tst="study-inline-nodelock"]'
    const wait = async (condition: string) => {
      const deadline = Date.now() + 15_000
      while (!(await browser.eval(condition)) && Date.now() < deadline) await sleep(75)
      expect(await browser.eval(condition)).toBe(true)
    }
    try {
      const q = 'gametype=Cash6mGeneral_6mNL25R25&depth=30&preflop_actions=F-F-F-R2.5-F-C' +
        '&board=AsKd7c4h2s&flop_actions=X-X&turn_actions=X-X'
      await browser.navigate(`${ctx.baseUrl}/study/strategy?${q}`)
      await configureStudySolver(browser, { 'river-algorithm': 'full-vanilla', 'river-cache': 'bypass', 'river-wasm-iterations': '1' })
      await wait(`/训练轮数\\s*1 \\/ 1 轮/.test(document.querySelector('${evidence}')?.textContent ?? '')`)
      await browser.clickSelector('.rw-matrix-13x13 button[data-hand="QQ"]')
      expect(await browser.eval(`parseFloat(document.querySelector('${frequency}')?.textContent)`)).toBeLessThan(100)
      await browser.eval(`for (const input of document.querySelectorAll('${lock} input[type="range"]')) {
        input.value = input.dataset.tst.endsWith('-RAI') ? '100' : '0';
        input.dispatchEvent(new Event('input', { bubbles: true }));
      }`)
      await browser.clickSelector('[data-tst="study-apply-nodelock"]')
      const locked = `parseFloat(document.querySelector('${frequency}')?.textContent) === 100 &&
        !!document.querySelector('${lock}')?.textContent.includes('已锁定')`
      await wait(locked)
      await configureStudySolver(browser, { 'river-wasm-iterations': '2' })
      await wait(`/训练轮数\\s*2 \\/ 2 轮/.test(document.querySelector('${evidence}')?.textContent ?? '') && (${locked})`)
      await browser.clickSelector('[data-tst="study-remove-nodelock"]')
      await wait(`parseFloat(document.querySelector('${frequency}')?.textContent) < 100`)
      await configureStudySolver(browser, { 'river-algorithm': 'dcfr' })
      await wait(`!!document.querySelector('[data-tst="study-solve-status"]')?.textContent.includes('Compact DCFR')`)
    } finally {
      await browser.eval(`localStorage.removeItem('riverbench.study-solver-settings.v1')`)
    }
  }, 60_000)

  test('Study labels sampled Omaha bucket counts as evaluation deals', async () => {
    const { ctx, cdp: browser } = getWorkbench()
    if (!browser) return
    try {
      await browser.navigate(`${ctx.baseUrl}/solutions/plo?variant=plo4`)
      await configureStudySolver(browser, { 'preflop-cache': 'bypass', 'preflop-wasm-iterations': '1' })
      const table = '[data-tst="plo-study-result"][data-solver-backend="wasm_full_tree"] table'
      const loaded = `document.querySelector('${table}')?.querySelectorAll('tbody tr').length > 1 &&
        /训练轮数\\s*1 \\/ 1 轮/.test(document.querySelector('[data-tst="study-full-tree-evidence"]')?.textContent ?? '')`
      const deadline = Date.now() + 15_000
      while (!(await browser.eval(loaded)) && Date.now() < deadline) await sleep(75)
      expect(await browser.eval(loaded)).toBe(true)
      const report = await browser.eval<{ label: string; count: number; pair: number }>(`(() => {
        const table = document.querySelector('${table}');
        const rows = [...table.querySelector('tbody').rows];
        const amount = (row) => Number(row.cells[2].textContent.replaceAll(',', ''));
        return {
          label: table.tHead.rows[0].cells[2].textContent,
          count: rows.reduce((sum, row) => sum + amount(row), 0),
          pair: amount(rows.find(row => row.cells[0].textContent.trim() === 'AAxx (SS)')),
        };
      })()`)
      expect(report.label).toBe('评估样本')
      expect(report.count).toBe(4096)
      expect(report.pair).toBeGreaterThan(1)
    } finally {
      await browser.eval(`localStorage.removeItem('riverbench.study-solver-settings.v1')`)
    }
  }, 40_000)

  test('Study starts and stops live sampling on PLO4 and PLO5 preflop misses', async () => {
    const { ctx, cdp: browser } = getWorkbench()
    if (!browser) return
    const hook = await browser.send<{ identifier: string }>('Page.addScriptToEvaluateOnNewDocument', { source: `
      const post = Worker.prototype.postMessage;
      const terminate = Worker.prototype.terminate;
      window.sampleTrace = { variant: null, stopped: false };
      let liveWorker;
      Worker.prototype.postMessage = function(request, ...args) {
        if (request.kind === 'sample-preflop' && request.plan.livePositions.join(',') === 'BTN,SB,BB') {
          liveWorker = this;
          window.sampleTrace.variant = request.plan.variant;
          window.sampleTrace.stopped = false;
        }
        return post.call(this, request, ...args);
      };
      Worker.prototype.terminate = function() {
        if (this === liveWorker) window.sampleTrace.stopped = true;
        return terminate.call(this);
      };
    ` })
    try {
      for (const variant of ['plo4', 'plo5']) {
        const query = `gametype=${variant.toUpperCase()}Cash6m500zSimpleAI&depth=100&preflop_actions=F-F-F&history_spot=3&live_preflop=1`
        expect(await (await fetch(ctx.baseUrl + '/solutions/spot-solution/?' + query)).json())
          .toMatchObject({ found: false, livePreflop: { variant, livePositions: ['BTN', 'SB', 'BB'] } })
        await browser.navigate(`${ctx.baseUrl}/solutions/plo?variant=${variant}`)
        await browser.clickSelector('[data-tst="plo-preset-pre-btn"]')
        const deadline = Date.now() + 5000
        while (!(await browser.eval('!!document.querySelector("[data-tst=plo-stop-solve]")')) && Date.now() < deadline) {
          await sleep(40)
        }
        expect(await browser.eval('window.sampleTrace')).toEqual({ variant, stopped: false })
        expect(await browser.eval('!!document.querySelector("[data-tst=plo-study-result]")')).toBe(false)
        await browser.clickSelector('[data-tst="plo-stop-solve"]')
        expect(await browser.eval('window.sampleTrace')).toEqual({ variant, stopped: true })
        expect(await browser.eval('document.querySelector("#study [role=status]").textContent')).toBe('已停止实时采样')
      }
    } finally {
      await browser.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: hook.identifier })
    }
  }, 30_000)
})
