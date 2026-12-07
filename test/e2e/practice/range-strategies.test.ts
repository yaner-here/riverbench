import { expect, test } from 'bun:test'
import { computePreflopFallbackSpot } from '../../../app/data/public/preflop-spot.ts'
import { studyOpeningChartRange } from '../../../app/data/public/study-holdem-ranges.ts'
import { CASH_6MAX_100BB_OPENERS } from '../../../app/data/public/cash-6max-100bb-reference.ts'
import { grid as handClasses, parseRange } from '../../../app/data/public/poker.js'
import { createDrizzleStorageContext } from '../../../app/data/storage/index.ts'
import { createAppRouter } from '../../../app/router.ts'
import { findBrowserExecutable, sleep, launchBrowserAndConnect } from '../support/chromium.ts'
import { openStudyRangeSettings, studyRangeTile, selectStudyRangeStreet, setStudyStreetRange, configureStudySolver } from '../support/study-controls.ts'
import { assertNoOverflow } from '../support/layout.ts'

test.skipIf(!findBrowserExecutable())('Practice batch brush paints with the current action and weight and undoes the group in one step', async () => {
  const storage = createDrizzleStorageContext({ workbenchDbPath: ':memory:', gtoDbPath: ':memory:', seedDefaults: true })
  const app = createAppRouter({ storage })
  const server = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch: (request) => app.fetch(request) })
  let browser: Awaited<ReturnType<typeof launchBrowserAndConnect>> | undefined
  try {
    browser = await launchBrowserAndConnect(findBrowserExecutable()!)
    const { cdp } = browser
    const tst = (name: string) => `[data-tst="${name}"]`
    const select = (name: string) => cdp.clickSelector(tst(name))
    const batch = (group: string) => cdp.clickSelector(`${tst('range-brush-controls')} ${tst(`range-brush-batch-${group}`)}`)
    const markedHands = () => cdp.eval<Record<string, string>>(`Object.fromEntries(Array.from(
      document.querySelectorAll('[data-tst^="range_table_cell_0_"] small'),
      (weight) => [weight.previousElementSibling.textContent, weight.textContent],
    ))`)

    await cdp.navigate(new URL('/practice/range-builder', server.url).href)
    await select('range_table_cell_0_0')
    await cdp.clickSelector(`${tst('gwbtn_painter')} button:nth-child(2)`)
    await cdp.clickSelector('[role="group"][aria-label="画笔频率权重"] button:nth-child(3)')
    await batch('connectors')

    const painted = await markedHands()
    expect(Object.keys(painted)).toHaveLength(25)
    expect(painted).toMatchObject({ AA: '100%', AKs: '50%', AKo: '50%', '32s': '50%' })
    expect(painted.A2s).toBeUndefined()
    expect(await cdp.eval<string>(`document.querySelector('${tst('range_table_cell_0_1')}').getAttribute('style')`)).toContain('var(--clr-C)')

    await select('btn-rb-undo')
    expect(await markedHands()).toEqual({ AA: '100%' })
    await select('btn-rb-redo')
    expect(await markedHands()).toEqual(painted)
    await cdp.clickSelector(`${tst('gwbtn_painter')} button:nth-child(4)`)
    await batch('connectors')
    expect(await markedHands()).toEqual({ AA: '100%' })

    await cdp.setViewport(390, 844)
    await assertNoOverflow(cdp, 'Practice batch brush @390x844')
    await select('range-editor-view-gto')
    expect(await cdp.eval(`document.querySelector('${tst('range-brush-controls')}')`)).toBeNull()
    expect(cdp.exceptions).toEqual([])
  } finally {
    await browser?.closeBrowser()
    await server.stop(true)
    storage.close()
  }
}, 35_000)

test.skipIf(!findBrowserExecutable())('Practice omits unverified UTG 100 BB references and summarizes the verified matrix', async () => {
  const storage = createDrizzleStorageContext({ workbenchDbPath: ':memory:', gtoDbPath: ':memory:', seedDefaults: true })
  const app = createAppRouter({ storage })
  const preview = computePreflopFallbackSpot({
    gametype: 'Cash6mGeneral_6mNL50R50', depth: '100', preflopActions: '', historySpot: 0, solve: false,
  })
  const sampled = {
    ...preview,
    exactPrecomputed: true,
    solverSource: 'sampled_mccfr',
    sampleEvidence: {
      sampledBrEvaluation: 'holdout', modelSha256: 'a'.repeat(64), continuation: 'Flop checkdown',
      livePositions: ['UTG', 'HJ', 'CO', 'BTN', 'SB', 'BB'], rangeSource: 'Uniform private deals',
      seeds: [1], trainingIterations: 1000, evaluationIterations: 1000, sampledNashConvBb100: 10,
    },
    matrix: Object.fromEntries(handClasses.map((hand) => [hand, {
      ...preview.matrix[hand], combos: hand === 'AKs' ? 4 : 12,
      probs: hand === 'AKs' ? { F: 0, 'R2.5': 1 } : { F: 1, 'R2.5': 0 },
    }])),
  }
  let reference: object | null = null
  const server = Bun.serve({
    hostname: '127.0.0.1', port: 0,
    fetch(request) {
      const { pathname } = new URL(request.url)
      if (/^\/solutions\/spot-solution\/?$/.test(pathname) && reference) {
        return Response.json({ found: true, precomputed: true, spot: reference })
      }
      return app.fetch(request)
    },
  })
  let browser: Awaited<ReturnType<typeof launchBrowserAndConnect>> | undefined
  try {
    browser = await launchBrowserAndConnect(findBrowserExecutable()!)
    const { cdp } = browser
    const tst = (name: string) => `[data-tst="${name}"]`
    const select = (name: string) => cdp.clickSelector(tst(name))
    const openReference = async () => {
      await cdp.navigate(new URL('/practice/range-builder', server.url).href)
      await select('range-editor-view-gto')
      const deadline = Date.now() + 8_000
      while (Date.now() < deadline) {
        const text = await cdp.eval<string>(`document.querySelector('.rw-matrix-wrap')?.innerText ?? ''`)
        if (text.includes('UTG') && !text.includes('正在加载')) return text
        await sleep(45)
      }
      throw new Error('Timed out waiting for the UTG 100 BB reference')
    }

    expect(await openReference()).toContain('没有可用的 GTO 参考范围')
    expect(await cdp.eval(`document.querySelector('${tst('range_table_cell_0_1')}')`)).toBeNull()
    await select('range-editor-view-diff')
    expect(await cdp.eval(`Boolean(document.querySelector('${tst('range-editor-assessment')}'))`)).toBe(false)

    reference = { ...sampled, sampleEvidence: { ...sampled.sampleEvidence, sampledBrEvaluation: undefined } }
    expect(await openReference()).toContain('没有可用的 GTO 参考范围')

    reference = sampled
    expect(await openReference()).toContain('预计算采样策略')
    expect(await cdp.eval(`document.querySelector('${tst('range_table_cell_0_1')}').textContent`)).toContain('100%')
    await select('tab_summary')
    expect(await cdp.eval(`document.querySelector('${tst('tab_summary')}').closest('.rw-surface').innerText`)).toContain('0.6%')
    await select('range-editor-view-user')
    expect(await cdp.eval(`document.querySelector('${tst('tab_summary')}').closest('.rw-surface').innerText`)).not.toContain('0.6%')
    expect(cdp.exceptions).toEqual([])
  } finally {
    await browser?.closeBrowser()
    await server.stop(true)
    storage.close()
  }
}, 35_000)

test.skipIf(!findBrowserExecutable())('Practice compares the live draft and previews saved ranges, and Study solves with their weights in Chromium', async () => {
  const storage = createDrizzleStorageContext({ workbenchDbPath: ':memory:', gtoDbPath: ':memory:', seedDefaults: true })
  const app = createAppRouter({ storage })
  const referencePreview = computePreflopFallbackSpot({
    gametype: 'Cash6mGeneral_6mNL50R50', depth: '100', preflopActions: 'F-F-F-R2.5-F', historySpot: 5, solve: false,
  })
  const raiseCode = referencePreview.actions.find(({ kind }) => kind === 'raise')!.code
  const reference = {
    ...referencePreview,
    exactPrecomputed: true,
    solverSource: 'sampled_mccfr',
    sampleEvidence: { sampledBrEvaluation: 'holdout' },
    matrix: { AKs: { ...referencePreview.matrix.AKs, combos: 4, reach: 1, probs: { [raiseCode]: 0.75, C: 0.25 } } },
  }
  const referenceRequests: URLSearchParams[] = []
  const attemptRequests: string[] = []
  const server = Bun.serve({
    hostname: '127.0.0.1', port: 0,
    fetch(request) {
      const { pathname, searchParams } = new URL(request.url)
      if (/^\/poker\/practice\/range-builder\/?$/.test(pathname)) attemptRequests.push(request.method)
      if (/^\/solutions\/spot-solution\/?$/.test(pathname) && !searchParams.has('board')) {
        referenceRequests.push(searchParams)
        if (searchParams.get('gametype') === reference.gametype && searchParams.get('depth') === reference.depth &&
          searchParams.get('preflop_actions') === reference.preflopActions && searchParams.get('history_spot') === '5') {
          return Response.json({ found: true, precomputed: true, fallbackToClientSolver: false, spot: reference })
        }
      }
      return app.fetch(request)
    },
  })
  let browser: Awaited<ReturnType<typeof launchBrowserAndConnect>> | undefined
  try {
    browser = await launchBrowserAndConnect(findBrowserExecutable()!)
    const { cdp } = browser
    const tst = (name: string) => '[data-tst="' + name + '"]'
    const control = (name: string) => `document.querySelector(${JSON.stringify(tst(name))})`
    const waitFor = async (condition: string) => {
      const deadline = Date.now() + 12_000
      while (Date.now() < deadline) {
        if (await cdp.eval<boolean>(condition)) return
        await sleep(45)
      }
      throw new Error('Range strategy condition timed out: ' + condition)
    }
    const setControl = async (name: string, value: string, event: 'input' | 'change') => {
      await cdp.eval(`(() => {
        const field = ${control(name)};
        field.value = ${JSON.stringify(value)};
        field.dispatchEvent(new Event(${JSON.stringify(event)}, { bubbles: true }));
      })()`)
    }
    const waitForOption = async (name: string, value: string) => {
      await waitFor(`Array.from(${control(name)}?.options ?? []).some(option => option.value === ${JSON.stringify(value)})`)
    }
    const readStrategies = async () => {
      const response = await fetch(new URL('/poker/practice/range-strategies/', server.url))
      expect(response.status).toBe(200)
      return (await response.json() as {
        results: Array<{ id: string; name: string; spotId: string; grid: Record<string, Record<string, number>> }>
      }).results
    }
    const paint = async (handIndex: number, brush: 1 | 2 | 3 | 4, weight: 25 | 50 | 75 | 100) => {
      await cdp.clickSelector(tst('gwbtn_painter') + ' button:nth-child(' + brush + ')')
      await cdp.clickSelector('[role="group"][aria-label="画笔频率权重"] button:nth-child(' + (weight / 25 + 1) + ')')
      await cdp.clickSelector(tst('range_table_cell_0_' + handIndex))
    }
    const save = async (title: string) => {
      await setControl('range-strategy-name', title, 'input')
      await waitFor(control('range-strategy-save') + '?.disabled === false')
      await cdp.clickSelector(tst('range-strategy-save'))
      await waitFor(`Array.from(document.querySelectorAll('${tst('range-strategy-load')}')).some(card => card.innerText.includes(${JSON.stringify(title)}))`)
    }
    const thumbnail = (card: string) => `${card} canvas${tst('range-strategy-thumbnail')}`
    const checkThumbnail = async (
      card: string, hand: string, samples: Array<[fraction: number, color: string]>,
    ) => {
      const selector = JSON.stringify(thumbnail(card))
      const index = handClasses.indexOf(hand)
      await waitFor(`(() => {
        const canvas = document.querySelector(${selector});
        if (!canvas) return false;
        const context = canvas.getContext('2d');
        const style = getComputedStyle(canvas);
        const gap = 4;
        const cell = (canvas.width - 12 * gap) / 13;
        const left = (${index} % 13) * (cell + gap);
        const middle = Math.floor(Math.floor(${index} / 13) * (cell + gap) + cell / 2);
        const swatch = document.createElement('canvas');
        swatch.width = swatch.height = 1;
        const color = swatch.getContext('2d');
        return ${JSON.stringify(samples)}.every(([fraction, property]) => {
          color.clearRect(0, 0, 1, 1);
          color.fillStyle = style.getPropertyValue(property).trim();
          color.fillRect(0, 0, 1, 1);
          const expected = color.getImageData(0, 0, 1, 1).data;
          const pixel = context.getImageData(Math.floor(left + fraction * cell), middle, 1, 1).data;
          return expected[3] > 0 && pixel.every((part, index) => part === expected[index]);
        });
      })()`)
      expect(await cdp.eval(`document.querySelectorAll(${selector}).length`)).toBe(1)
      expect(await cdp.eval(`document.querySelector(${selector}).childElementCount`)).toBe(0)
    }
    const mixedPreview: Array<[number, string]> = [
      [0.35, '--clr-R1'], [0.63, '--clr-R1'], [0.9, '--clr-C'],
    ]
    const editedPreview: Array<[number, string]> = [
      [0.35, '--clr-R1'], [0.63, '--clr-C'], [0.9, '--palette-paper-elevation4'],
    ]
    const readScore = () => cdp.eval<string | undefined>(control('range-editor-assessment-score') + '?.textContent.trim()')

    const practiceUrl = new URL('/practice/range-builder', server.url).href
    // The first route render compiles the shared client entry before CDP navigation.
    const warmup = await app.fetch(new Request(practiceUrl))
    await warmup.text()
    expect(warmup.ok).toBe(true)
    const legacy = await fetch(new URL('/poker/practice/range-strategies/', server.url), {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Saved BB defense', spotId: 'bb-vs-btn-srp',
        gametype: reference.gametype, depth: reference.depth, grid: { AA: { [raiseCode]: 1 } } }),
    })
    expect(legacy.ok).toBe(true)
    const [savedDefense] = await readStrategies()
    await cdp.navigate(practiceUrl)
    await cdp.clickSelector(tst('range-strategy-new'))
    expect(await cdp.eval(control('range-strategy-library') + '.innerText')).toMatch(/\p{Script=Han}/u)
    expect(await cdp.eval(`Array.from(document.querySelectorAll('[data-tst^="range-strategy-preset-bb-vs-"]'), card => card.dataset.tst)`)).toEqual(['range-strategy-preset-bb-vs-btn-srp'])
    await cdp.clickSelector(`${tst('range-strategy-load')}[data-strategy-id="${savedDefense.id}"]`)
    await cdp.clickSelector(tst('btn-rb-reset'))
    await paint(1, 1, 75)
    await paint(1, 2, 25)
    expect(referenceRequests).toHaveLength(0)
    await cdp.clickSelector(tst('range-editor-view-diff'))
    await waitFor(control('range-editor-assessment-score') + '?.textContent.trim() === "100%"')
    expect(referenceRequests).toHaveLength(1)
    expect(await cdp.eval(control('range-editor-reference-context') + '.textContent')).toMatch(/BB.*BTN.*100/)
    await paint(1, 1, 25)
    expect(await readScore()).toBe('50%')
    expect(await cdp.eval(control('range_table_cell_0_1') + '.textContent')).toContain('Δ50%')
    await cdp.clickSelector(tst('btn-rb-undo'))
    expect(await readScore()).toBe('100%')
    await cdp.clickSelector(tst('range-editor-view-gto'))
    await cdp.clickSelector(tst('range_table_cell_0_1'))
    await cdp.clickSelector(tst('range-editor-view-diff'))
    expect(await readScore()).toBe('100%')
    expect(referenceRequests).toHaveLength(1)
    expect(attemptRequests).toEqual([])
    expect(await readStrategies()).toEqual([savedDefense])
    await cdp.clickSelector(tst('range-editor-view-user'))
    await save('Weighted BB defense')
    const strategies = await readStrategies()
    expect(strategies).toHaveLength(1)
    const strategy = strategies[0]!
    expect(strategy).toMatchObject({ name: 'Weighted BB defense', spotId: 'bb-vs-btn-srp' })
    expect(Object.values(strategy.grid.AKs!).sort()).toEqual([0.25, 0.75])

    await cdp.navigate(practiceUrl)
    const savedCard = `${tst('range-strategy-load')}[data-strategy-id="${strategy.id}"]`
    await waitFor(`Boolean(document.querySelector('${savedCard}'))`)
    await checkThumbnail(savedCard, 'AKs', mixedPreview)
    await cdp.clickSelector(savedCard)
    expect(await cdp.eval(`document.querySelector('${savedCard}').getAttribute('aria-pressed')`)).toBe('true')
    expect(await cdp.eval(control('range-strategy-name') + '.value')).toBe(strategy.name)
    expect(await cdp.eval(control('range_table_cell_0_1') + '.textContent')).toContain('100%')

    const canvases = 'canvas[data-tst="range-strategy-thumbnail"]'
    await cdp.eval(`(() => {
      const previews = Array.from(document.querySelectorAll('${canvases}'));
      const prototype = CanvasRenderingContext2D.prototype;
      const original = new Map();
      window.rangePreviewProbe = { previews, paints: 0 };
      for (const name of ['clearRect', 'fillRect', 'drawImage', 'putImageData']) {
        original.set(name, prototype[name]);
        prototype[name] = function (...args) {
          if (previews.includes(this.canvas)) window.rangePreviewProbe.paints++;
          return original.get(name).apply(this, args);
        };
      }
      window.rangePreviewProbe.restore = () => {
        for (const [name, method] of original) prototype[name] = method;
      };
    })()`)
    await paint(1, 1, 50)
    await cdp.clickSelector(tst('btn-rb-undo'))
    await paint(1, 1, 50)
    expect(await cdp.eval(`(() => {
      const { previews, paints, restore } = window.rangePreviewProbe;
      restore();
      const mounted = Array.from(document.querySelectorAll('${canvases}'));
      return { sameOrder: mounted.length === previews.length && mounted.every((canvas, index) =>
        canvas === previews[index]), paints };
    })()`)).toEqual({ sameOrder: true, paints: 0 })
    await checkThumbnail(savedCard, 'AKs', mixedPreview)
    await save('Weighted BB defense revised')
    const edited = await readStrategies()
    expect(edited).toHaveLength(1)
    expect(edited[0]).toMatchObject({ id: strategy.id, name: 'Weighted BB defense revised' })
    expect(Object.values(edited[0]!.grid.AKs!).sort()).toEqual([0.25, 0.5])
    await checkThumbnail(savedCard, 'AKs', editedPreview)

    await cdp.eval(`(() => {
      const root = document.documentElement;
      window.previousRaiseColor = root.style.getPropertyValue('--clr-R1');
      root.style.setProperty('--clr-R1', '#2471a3');
      window.dispatchEvent(new CustomEvent('rwb:appearance-change'));
    })()`)
    await checkThumbnail(savedCard, 'AKs', editedPreview)
    await cdp.eval(`(() => {
      document.documentElement.style.setProperty('--clr-R1', window.previousRaiseColor);
      window.dispatchEvent(new CustomEvent('rwb:appearance-change'));
    })()`)

    await cdp.clickSelector('button[data-tst^="range-strategy-preset-"]')
    expect(await cdp.eval(control('range_table_cell_0_0') + '.textContent')).toContain('100%')
    await paint(0, 4, 100)
    await save('Edited common preset')
    const saved = await readStrategies()
    expect(saved).toHaveLength(2)
    expect(saved.find((item) => item.id === strategy.id)).toEqual(edited[0])
    expect(saved.find((item) => item.name === 'Edited common preset')?.grid.AA).toBeUndefined()

    await cdp.setViewport(390, 844)
    await assertNoOverflow(cdp, 'Practice saved strategies @390x844')
    await checkThumbnail(savedCard, 'AKs', editedPreview)
    const clippedHands = await cdp.eval<string[]>(`Array.from(
      document.querySelectorAll('[data-tst^="range_table_cell_0_"] > span'),
    ).filter(label => label.scrollWidth > label.clientWidth + 1).map(label => label.textContent)`)
    expect(clippedHands).toEqual([])
    await cdp.setViewport(1440, 900)
    await cdp.eval("document.cookie = 'rw_locale=en; Path=/'")
    await cdp.navigate(practiceUrl)
    await waitFor(`Boolean(document.querySelector('${savedCard}'))`)
    expect(await cdp.eval(control('range-strategy-library') + '.innerText')).not.toMatch(/\p{Script=Han}/u)
    expect(attemptRequests).toEqual([])

    const studyUrl = new URL('/study/strategy', server.url)
    const solverSettingsKey = 'riverbench.study-solver-settings.v1'
    await cdp.eval(`localStorage.setItem('${solverSettingsKey}', JSON.stringify({preflop: {cache: 'only'}}))`)
    studyUrl.search = 'gametype=Cash6mGeneral_6mNL50R50&depth=100&preflop_actions=&board=&history_spot=0'
    await cdp.navigate(studyUrl.href, 15_000)
    await openStudyRangeSettings(cdp)
    for (const seat of [...CASH_6MAX_100BB_OPENERS, 'BB'] as const) {
      await cdp.clickSelector(studyRangeTile('preflop', seat))
      expect(await cdp.eval(`${control('study-street-range-input')}.value`)).toBe(studyOpeningChartRange(seat)!)
    }
    await cdp.eval(`localStorage.removeItem('${solverSettingsKey}')`)
    studyUrl.search = 'gametype=Cash6mGeneral_6mNL50R50&depth=100&preflop_actions=F-F-F-R2.5-F-C&board=AsKd7c'
    await cdp.navigate(studyUrl.href, 15_000)
    await configureStudySolver(cdp, { 'flop-algorithm': 'fast', 'flop-cache': 'bypass', 'flop-wasm-iterations': '2' })
    await openStudyRangeSettings(cdp)
    const previewSizes = []
    for (const width of [1440, 760, 390]) {
      await cdp.setViewport(width, 900)
      const sizes = await cdp.eval<{ matrix: number; height: number; available: number; font: number; bar: number; gap: number }>(`(() => {
        const matrix = ${control('study-range-preview')};
        const body = matrix.closest('.rw-study-range-dialog-body');
        const cell = matrix.firstElementChild;
        const rect = matrix.getBoundingClientRect();
        return {
          matrix: rect.width,
          height: rect.height,
          available: body.getBoundingClientRect().right - parseFloat(getComputedStyle(body).paddingRight) - rect.left,
          font: parseFloat(getComputedStyle(cell.firstElementChild).fontSize),
          bar: parseFloat(getComputedStyle(cell, '::after').height),
          gap: parseFloat(getComputedStyle(matrix).columnGap),
        };
      })()`)
      expect(sizes.matrix).toBeCloseTo(sizes.height, 0)
      expect(sizes.matrix).toBeCloseTo(sizes.available, 0)
      expect(sizes.font / sizes.matrix).toBeCloseTo(0.027, 4)
      expect(sizes.bar / sizes.matrix).toBeCloseTo(0.005, 4)
      expect(sizes.gap / sizes.matrix).toBeCloseTo(0.005, 4)
      previewSizes.push(sizes.matrix)
    }
    expect(previewSizes[0]!).toBeGreaterThan(previewSizes[1]!)
    expect(previewSizes[1]!).toBeGreaterThan(previewSizes[2]!)
    await cdp.setViewport(1440, 900)
    expect(await cdp.eval(`${control('study-saved-range-import')}.querySelector('summary') === null`)).toBe(true)
    await cdp.clickSelector(`${tst('study-range-preset')}[data-strategy-id="preset:utg-rfi"]`)
    await waitFor(`document.querySelector('[data-preview-hand="A5s"]').dataset.rangeWeight === '1'`)
    expect(await cdp.eval(`${control('study-street-range-input')}.value`)).toContain('A5s:1')
    const confirmOpen = `${control('study-range-confirm')}.open`
    await cdp.clickSelector(studyRangeTile('flop', 'BTN'))
    expect(await cdp.eval(confirmOpen)).toBe(true)
    expect(await cdp.eval(`${control('study-street-range-input')}.dataset.seat`)).toBe('BB')
    await cdp.clickSelector(tst('study-range-keep-editing'))
    expect(await cdp.eval(confirmOpen)).toBe(false)
    const importCard = `${tst('study-range-strategy')}[data-strategy-id="${strategy.id}"]`
    await checkThumbnail(importCard, 'AKs', editedPreview)
    expect(await cdp.eval(`document.querySelectorAll('${tst('study-range-strategy')} canvas').length`)).toBe(2)
    expect(await cdp.eval(control('study-saved-range-import') + '.innerText')).not.toMatch(/\p{Script=Han}/u)
    expect(await cdp.eval(`(() => {
      const card = document.querySelector('${importCard}');
      const thumbnail = card.querySelector('canvas').getBoundingClientRect();
      const name = card.querySelector('strong').getBoundingClientRect();
      card.focus();
      return thumbnail.bottom <= name.top;
    })()`)).toBe(true)
    await cdp.send('Input.dispatchKeyEvent', {
      type: 'keyDown', key: 'Enter', code: 'Enter', text: '\r', windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13,
    })
    await cdp.send('Input.dispatchKeyEvent', {
      type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13,
    })
    await waitFor(`document.querySelector('${importCard}').getAttribute('aria-pressed') === 'true'`)
    expect(await cdp.eval(`document.querySelectorAll('[data-tst="study-range-preview"] [data-preview-hand]').length`)).toBe(169)
    expect(await cdp.eval(`Boolean(${control('study-range-side')} || ${control('study-range-apply')})`)).toBe(false)
    await cdp.clickSelector(tst('study-range-action-call'))
    const aksWeight = `Number(document.querySelector('[data-tst="study-range-preview"] [data-preview-hand="AKs"]').dataset.rangeWeight)`
    expect(await cdp.eval<number>(aksWeight)).toBe(0.25)
    await cdp.clickSelector(tst('study-range-save'))
    await waitFor('Boolean(' + control('study-street-range-input') + '?.value?.startsWith("AKs"))')
    const oopRange = await cdp.eval<string>(control('study-street-range-input') + '.value')
    expect(parseRange(oopRange).map(({ w }) => w)).toEqual([0.25, 0.25, 0.25, 0.25])

    await cdp.clickSelector(studyRangeTile('flop', 'BTN'))
    await cdp.clickSelector(importCard)
    await cdp.clickSelector(tst('study-range-action-raise'))
    expect(await cdp.eval<number>(aksWeight)).toBe(0.5)
    const ipRange = await cdp.eval<string>(control('study-street-range-input') + '.value')
    expect(parseRange(ipRange).map(({ w }) => w)).toEqual([0.5, 0.5, 0.5, 0.5])
    await selectStudyRangeStreet(cdp, 'turn')
    expect(await cdp.eval(confirmOpen)).toBe(true)
    expect(await cdp.eval(`${control('study-street-range-input')}.dataset.street`)).toBe('flop')
    await cdp.clickSelector(tst('study-range-confirm-save'))
    expect(await cdp.eval(`${control('study-street-range-input')}.dataset.street`)).toBe('turn')
    await selectStudyRangeStreet(cdp, 'flop')
    expect(await cdp.eval(control('study-street-range-input') + '.value')).toBe(ipRange)
    await setStudyStreetRange(cdp, 'flop', 'BTN', 'KK', false)
    await cdp.clickSelector(tst('study-range-settings-close'))
    expect(await cdp.eval(confirmOpen)).toBe(true)
    await cdp.pressEscape()
    expect(await cdp.eval(confirmOpen)).toBe(false)
    expect(await cdp.eval(control('study-street-range-input') + '.value')).toBe('KK')
    await cdp.pressEscape()
    expect(await cdp.eval(confirmOpen)).toBe(true)
    await cdp.clickSelector(tst('study-range-keep-editing'))
    await cdp.clickPoint(2, 2)
    expect(await cdp.eval(confirmOpen)).toBe(true)
    await cdp.clickSelector(tst('study-range-discard'))
    expect(await cdp.eval(`${control('study-range-settings-dialog')}.open`)).toBe(false)

    await openStudyRangeSettings(cdp)
    await cdp.clickSelector(studyRangeTile('flop', 'BTN'))
    expect(await cdp.eval(control('study-street-range-input') + '.value')).toBe(ipRange)
    await cdp.clickSelector(studyRangeTile('flop', 'BB'))
    expect(await cdp.eval(control('study-street-range-input') + '.value')).toBe(oopRange)

    await cdp.eval(`(() => {
      const postMessage = Worker.prototype.postMessage;
      window.rangeStrategySolveRequests = [];
      Worker.prototype.postMessage = function (message, ...args) {
        if (message.kind === 'solve') {
          const { oopRange, ipRange } = message.payload;
          window.rangeStrategySolveRequests.push({ oopRange, ipRange });
        }
        return postMessage.call(this, message, ...args);
      };
    })()`)
    await setStudyStreetRange(cdp, 'flop', 'BB', 'QQ', false)
    await waitFor(control('cfr_solve_btn') + '?.disabled === false')
    await cdp.clickSelector(tst('cfr_solve_btn'))
    expect(await cdp.eval(confirmOpen)).toBe(true)
    expect(await cdp.eval<number>('window.rangeStrategySolveRequests.length')).toBe(0)
    await cdp.clickSelector(tst('study-range-discard'))
    await waitFor('window.rangeStrategySolveRequests.length > 0')
    const requests = await cdp.eval<Array<{ oopRange: string; ipRange: string }>>('window.rangeStrategySolveRequests')
    expect(requests).toContainEqual({ oopRange, ipRange })

    await cdp.setViewport(390, 844)
    await openStudyRangeSettings(cdp)
    expect(await cdp.eval(`document.querySelector('[data-tst="study-range-settings-dialog"]').scrollWidth
      === document.querySelector('[data-tst="study-range-settings-dialog"]').clientWidth`)).toBe(true)
    await assertNoOverflow(cdp, 'Study saved-range import @390x844')

    await cdp.setViewport(1440, 900)
    await cdp.navigate(new URL('/practice/trainer', server.url).href, 15_000)
    await cdp.clickSelector(tst('btn_trainer_settings'))
    await cdp.clickSelector(tst('trainer-start-spot-preflop'))
    await cdp.clickSelector(tst('trainer-saved-range-import') + ' > summary')
    await cdp.clickSelector(`${tst('trainer-range-preset')}[data-strategy-id="preset:utg-rfi"]`)
    await cdp.clickSelector(tst('trainer-range-apply'))
    expect(await cdp.eval(control('trainer-hero-range-input') + '.value')).toContain('A5s:1')
    await cdp.clickSelector(`${tst('trainer-range-strategy')}[data-strategy-id="${strategy.id}"]`)
    await setControl('trainer-range-action', 'raise', 'change')
    await setControl('trainer-range-side', 'opponent', 'change')
    await cdp.clickSelector(tst('trainer-range-apply'))
    expect(await cdp.eval(control('trainer-opponent-range-input') + '.value')).toBe(ipRange)
    expect(await cdp.eval(control('trainer-hero-range-input') + '.value')).toContain('A5s:1')
    expect(cdp.exceptions).toEqual([])
  } finally {
    await browser?.closeBrowser()
    await server.stop(true)
    storage.close()
  }
}, 90_000)
