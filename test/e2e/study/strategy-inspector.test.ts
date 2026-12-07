import { describe, expect, test } from 'bun:test'
import { DEFAULT_SOLVED_NLH_SPOT as DEFAULT_OFFLINE_SPOT } from '../../../app/features/study/public/spot/default-solved-spot.ts'
import { cards, handClass, parseRange } from '../../../app/data/public/poker.js'
import { BB_VS_BTN_PRESET_ID, RANGE_STRATEGY_PRESETS, STUDY_OPENING_PRESETS } from '../../../app/data/public/range-strategy-presets.ts'
import { BB_VS_BTN_REFERENCE, BB_VS_BTN_REFERENCE_SOURCE, BTN_VS_BB_THREE_BET_REFERENCE } from '../../../app/data/public/bb-vs-btn-reference.ts'
import { strategyRangeText } from '../../../app/data/public/range-strategies.ts'
import { sleep } from '../support/chromium.ts'
import { openStudyRangeSettings, studyRangeTile, studyRangeInput, selectStudyRangeStreet, setStudyStreetRange, configureStudySolver } from '../support/study-controls.ts'
import { assertNoOverflow } from '../support/layout.ts'
import { setupWorkbenchBrowser } from '../support/workbench.ts'

describe('Study action rail and strategy inspector', () => {
  const getWorkbench = setupWorkbenchBrowser()

  test('Study deals upright community cards with a centered slide and fade', async () => {
    const { ctx, cdp: browser } = getWorkbench()
    if (!browser) return
    const spot = `${ctx.baseUrl}/study/strategy?gametype=Cash6mGeneral_6mNL25R25&depth=30&preflop_actions=F-F-F-R2.5-F-C&flop_actions=X-X`
    const table = '[data-tst="study-poker-table"]'
    const board = `${table} [data-tst="table-board"]`
    const slots = (selector: string) => `document.querySelectorAll('${selector} [data-board-card]')`
    try {
      await browser.setViewport(1440, 900)
      await browser.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }] })
      await browser.navigate(`${spot}&board=Ts7h3s&history_spot=2`)
      const positions = await browser.eval<{ cards: string[]; size: number[] }>(`(async () => {
        const row = document.querySelector('${board}');
        const slots = [...${slots(board)}];
        await Promise.allSettled(row.getAnimations({ subtree: true }).map(animation => animation.finished));
        const card = slots[0].firstElementChild.getBoundingClientRect();
        return { cards: slots.map(slot => slot.dataset.boardCard), size: [card.width, card.height] };
      })()`)
      expect(positions).toEqual({ cards: ['Ts', '7h', '3s'], size: [34, 48] })

      await browser.eval(`(() => {
        const row = document.querySelector('${board}');
        const oldSlots = [...${slots(board)}];
        const centerX = (box) => (box.left + box.right) / 2;
        const tableX = centerX(document.querySelector('${table}').getBoundingClientRect());
        const oldLeft = oldSlots[0].getBoundingClientRect().left;
        const observer = new MutationObserver(() => {
          const cards = [...${slots(board)}];
          if (cards.length !== 4) return;
          observer.disconnect();
          const animation = cards[3].getAnimations().find(animation => animation.animationName === 'rw-board-deal');
          if (!animation) { window.studyDeal = { error: 'Missing entry animation' }; return; }
          animation.pause();
          const duration = animation.effect.getTiming().duration;
          const frames = [0, 0.5, 1].map(fraction => {
            animation.currentTime = duration * fraction;
            const first = cards[0].getBoundingClientRect();
            const last = cards[3].getBoundingClientRect();
            return {
              shift: first.left - oldLeft,
              centerOffset: (first.left + last.right) / 2 - tableX,
              opacity: Number(getComputedStyle(cards[3]).opacity),
            };
          });
          animation.finish();
          window.studyDeal = { frames, reused: oldSlots.every((card, index) => cards[index] === card) };
        });
        observer.observe(row, { childList: true });
      })()`)
      await browser.clickSelector('[data-tst="btn-deal-random-turn"]')
      const deadline = Date.now() + 3_000
      while (Date.now() < deadline && !(await browser.eval('Boolean(window.studyDeal)'))) await sleep(25)
      const deal = await browser.eval<{ reused: boolean; frames: { shift: number; centerOffset: number; opacity: number }[] }>('window.studyDeal ?? null')
      expect(deal).toMatchObject({ reused: true })
      const [start, middle, end] = deal.frames
      expect(start!.shift).toBeCloseTo(0, 1)
      expect(middle!.shift).toBeLessThan(start!.shift)
      expect(end!.shift).toBeLessThan(middle!.shift)
      expect([start!.opacity, end!.opacity]).toEqual([0, 1])
      expect(middle!.opacity).toBeGreaterThan(0)
      expect(middle!.opacity).toBeLessThan(1)
      for (const frame of deal.frames) expect(Math.abs(frame.centerOffset)).toBeLessThanOrEqual(1)

      await browser.setViewport(320, 800)
      await browser.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] })
      await browser.navigate(`${spot}&board=Ts7h3sAd2c&turn_actions=X-X&history_spot=4`)
      expect(await browser.eval(`(() => {
        const row = document.querySelector('${board}');
        const cards = [...${slots(board)}].map(slot => slot.firstElementChild.getBoundingClientRect());
        const ring = row.closest('.rw-felt-ring').getBoundingClientRect();
        return {
          count: cards.length,
          upright: cards.every(card => card.height > card.width),
          centered: Math.abs(cards[0].left + cards.at(-1).right - ring.left - ring.right) < 2,
          inside: cards[0].left >= ring.left && cards.at(-1).right <= ring.right,
          animation: getComputedStyle(row.querySelector('[data-board-card]')).animationName,
        };
      })()`)).toEqual({ count: 5, upright: true, centered: true, inside: true, animation: 'rw-board-deal-fade' })
    } finally {
      await browser.send('Emulation.setEmulatedMedia', { features: [] })
      await browser.setViewport(1440, 900)
    }
  }, 25_000)

  test('Study fades the turn in reduced motion and honors the saved appearance override', async () => {
    const { ctx, cdp: browser } = getWorkbench()
    if (!browser) return
    const settings = `${ctx.baseUrl}/accounts/settings/`
    const readAppearance = async () => JSON.parse((await (await fetch(settings)).json()).appearanceJson)
    const original = await readAppearance()
    const spot = `${ctx.baseUrl}/study/strategy?gametype=Cash6mGeneral_6mNL25R25&depth=30&preflop_actions=F-F-F-R2.5-F-C&flop_actions=X-X&board=Ts7h3s&history_spot=2`
    try {
      await browser.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] })
      for (const [mode, motion] of [['system', 'rw-board-deal-fade'], ['full', 'rw-board-deal'], ['off', 'none']] as const) {
        await browser.navigate(`${ctx.baseUrl}/user/appearance`)
        await browser.clickSelector('[data-tst="appearance-tab-cards"]')
        const option = `[data-tst="board-deal-motion-${mode}"]`
        await browser.clickSelector(option)
        expect(await browser.eval(`document.querySelector('${option}').getAttribute('aria-pressed')`)).toBe('true')
        const deadline = Date.now() + 3_000
        while (Date.now() < deadline && (await readAppearance()).boardDealMotion !== mode) await sleep(40)
        expect((await readAppearance()).boardDealMotion).toBe(mode)

        await browser.navigate(spot)
        expect(await browser.eval('document.documentElement.dataset.boardDealMotion')).toBe(mode)
        const deal = await browser.eval(`new Promise(resolve => {
          const board = document.querySelector('[data-tst="study-poker-table"] [data-tst="table-board"]');
          const observer = new MutationObserver(() => {
            const cards = board.querySelectorAll('[data-board-card]');
            if (cards.length !== 4) return;
            const slot = cards[3];
            const [animation] = slot.getAnimations();
            observer.disconnect();
            clearTimeout(timeout);
            if (!animation) {
              resolve({ name: 'none', opacity: getComputedStyle(slot).opacity, moves: false });
              return;
            }
            animation.pause();
            animation.currentTime = 0;
            const opacity = getComputedStyle(slot).opacity;
            const initialWidth = slot.getBoundingClientRect().width;
            animation.finish();
            resolve({ name: animation.animationName, opacity, moves: slot.getBoundingClientRect().width > initialWidth });
          });
          const timeout = setTimeout(() => { observer.disconnect(); resolve(null); }, 3000);
          observer.observe(board, { childList: true });
          document.querySelector('[data-tst="btn-deal-random-turn"]').click();
        })`)
        expect(deal).toEqual({ name: motion, opacity: mode === 'off' ? '1' : '0', moves: mode === 'full' })
      }
    } finally {
      await fetch(settings, {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ appearance: original }),
      })
      await browser.eval("localStorage.removeItem('rwb:appearance-prefs')")
      await browser.send('Emulation.setEmulatedMedia', { features: [] })
    }
  }, 25_000)

  test('Study opens the library filters by default and allows collapsing them', async () => {
    const { ctx, cdp: browser } = getWorkbench()
    if (!browser) return
    await browser.navigate(`${ctx.baseUrl}/study/strategy?gametype=Cash6mGeneral_6mNL50R50&depth=100&preflop_actions=F-F-F-R2.5-F-C&board=AsKd7c`)
    await browser.clickSelector('[data-tst="gmf_selector_opener"]')
    const filters = '[data-tst="gmf-library-filters"]'
    expect(await browser.eval(`document.querySelector('${filters}')?.open`)).toBe(true)
    await browser.clickSelector(`${filters} summary`)
    expect(await browser.eval(`document.querySelector('${filters}')?.open`)).toBe(false)
  }, 15_000)

  test('Study colors AA on a two-ace flop after CO limp-calls BTN', async () => {
    const { ctx, cdp: browser } = getWorkbench()
    if (!browser) return
    const query = 'gametype=Cash6mGeneral_6mNL25R25&depth=30&preflop_actions=F-F-C-R3.5-F-F-C&board=9cAsAc&history_spot=7'
    const api = await (await fetch(ctx.baseUrl + '/solutions/spot-solution/?' + query)).json()
    expect(api.found).toBe(false)
    await browser.navigate(ctx.baseUrl + '/study/strategy?' + query)
    const deadline = Date.now() + 15_000
    let source = ''
    do {
      source = await browser.eval<string>(`document.querySelector('[data-tst="study-solve-status"]')?.textContent ?? ''`)
      if (source.includes('RiverBench GTO (WASM)')) break
      await sleep(50)
    } while (Date.now() < deadline)
    expect(source).toContain('RiverBench GTO (WASM)')
    expect(await browser.eval(`getComputedStyle(document.querySelector('.rw-matrix-13x13 button[data-hand="AA"]')).backgroundImage`)).toContain('linear-gradient')
    await browser.clickSelector('.rw-matrix-13x13 button[data-hand="AA"]')
    const frequencies = await browser.eval<number[]>(`[...document.querySelectorAll('[data-tst^="matrix-action-frequency-"]')].map((el) => parseFloat(el.textContent))`)
    expect(frequencies.reduce((sum, frequency) => sum + frequency, 0)).toBeCloseTo(100, 0)
    await browser.clickSelector('.rw-matrix-13x13 button[data-hand="72o"]')
    expect(await browser.eval(`document.querySelector('[data-tst="study-inline-nodelock"]').textContent`)).toContain('暂无已求解策略')
    expect(await browser.eval(`document.querySelectorAll('[data-tst^="matrix-action-frequency-"]').length`)).toBe(0)

    await browser.navigate(ctx.baseUrl + '/study/strategy?' + query + '&flop_actions=X-X')
    while (!(await browser.eval(`!!document.querySelector('[data-tst="matrix-closed-status"]')`)) && Date.now() < deadline) await sleep(50)
    expect(await browser.eval(`!!document.querySelector('[data-tst="matrix-closed-status"]')`)).toBe(true)
    expect(await browser.eval(`!!document.querySelector('[data-tst="study-right-inspector"], [data-tst="study-export-range"]')`)).toBe(false)
  }, 30_000)

  test('Study covers legal hands through six-way actions, folds and the final runout', async () => {
    const { ctx, cdp: browser } = getWorkbench()
    if (!browser) return
    const { identifier } = await browser.send<{ identifier: string }>('Page.addScriptToEvaluateOnNewDocument', {
      source: `(() => {
        const postMessage = Worker.prototype.postMessage;
        window.studyTestRequests = [];
        Worker.prototype.postMessage = function (message, ...args) {
          if (message.kind === 'solve') window.studyTestRequests.push(message.payload);
          return postMessage.call(this, message, ...args);
        };
      })()`,
    })
    const query = 'strategy_view=strategy&solution_type=custom&gametype=Cash6mGeneral_6mNL25R25&depth=30&board=Ac3hKh&preflop_actions=C-C-R4.5-C-C-C-C-C&history_spot=0'
    const status = `document.querySelector('[data-tst="study-solve-status"]')?.textContent ?? ''`
    const waitForSolve = async (requestCount: number) => {
      const deadline = Date.now() + 10_000
      while (Date.now() < deadline) {
        if (await browser.eval(`window.studyTestRequests.length >= ${requestCount} && (${status}).includes('RiverBench GTO (WASM)')`)) return
        await sleep(50)
      }
      throw new Error(`Study solve did not finish: ${await browser.eval(status)}`)
    }
    const solvedHands = () => browser.eval<string[]>(`[...document.querySelectorAll('.rw-matrix-13x13 button[data-hand]')]
      .filter(cell => getComputedStyle(cell).backgroundImage.includes('linear-gradient')).map(cell => cell.dataset.hand)`)
    try {
      await browser.navigate(`${ctx.baseUrl}/study/custom?${query}`)
      await waitForSolve(1)
      const latestRequest = () => browser.eval(`window.studyTestRequests.at(-1)`)
      expect(await latestRequest()).toMatchObject({
        board: 'Ac3hKh', actor: 'OOP', actorPos: 'SB', villainPos: 'CO',
        pot: 27, stack: 25.5, facingBetBb: 0, numOpponents: 5,
      })
      expect(await browser.eval(status)).toContain('6 人的双人模型')
      const sbHands = await solvedHands()
      expect(sbHands).toHaveLength(169)
      expect(sbHands).toContain('72o')
      await browser.clickSelector('[data-tst="matrix-display-ranges"]')
      expect(await browser.eval(`document.querySelector('.rw-matrix-13x13 button[data-hand="72o"] small').textContent`)).toBe('0.1%')
      await browser.clickSelector('[data-tst="matrix-display-strategy"]')

      await openStudyRangeSettings(browser)
      await browser.clickSelector('[data-tst="cfr_solve_btn"]')
      await waitForSolve(2)
      expect(await latestRequest()).toMatchObject({ board: 'Ac3hKh', pot: 27, stack: 25.5, numOpponents: 5 })

      await browser.clickSelector('[data-tst="board_picker_opener"]')
      await browser.clickSelector('[data-tst="board-picker-card-2d"]')
      await browser.clickSelector('[data-tst="board-picker-apply"]')
      await waitForSolve(3)
      expect(await latestRequest()).toMatchObject({ board: 'Ac3hKh2d', actorPos: 'SB', numOpponents: 5 })

      const strategyQuery = new URLSearchParams(query)
      strategyQuery.delete('solution_type')
      await browser.navigate(`${ctx.baseUrl}/study/strategy?${strategyQuery}`)
      await waitForSolve(1)
      await browser.clickSelector('.rw-rail-node[data-active="true"] [data-action-code="B33"]')
      await waitForSolve(2)
      expect(await latestRequest()).toMatchObject({
        board: 'Ac3hKh', actor: 'IP', actorPos: 'BB', villainPos: 'SB',
        pot: 27, stack: 25.5, facingBetBb: 8.9, numOpponents: 5,
      })
      expect(await browser.eval<string>(`window.studyTestRequests.at(-1).ipRange`)).toContain('AA:0.05')
      expect(await browser.eval(status)).toContain('未核实组合低权重')
      const bbHands = await solvedHands()
      expect(bbHands).toHaveLength(169)
      expect(bbHands).toContain('AA')
      expect(bbHands).toContain('Q4s')
      await browser.clickSelector('.rw-matrix-13x13 button[data-hand="AA"]')
      const frequencies = await browser.eval<number[]>(`[...document.querySelectorAll('[data-tst^="matrix-action-frequency-"]')].map(el => parseFloat(el.textContent))`)
      expect(frequencies.reduce((sum, frequency) => sum + frequency, 0)).toBeCloseTo(100, 0)

      const activeAction = (code: string) => browser.clickSelector(`.rw-rail-node[data-active="true"] [data-action-code="${code}"]`)
      for (const [i, [action, nextSeat, opponents]] of ([
        ['F', 'UTG', 4], ['C', 'HJ', 4], ['F', 'CO', 3], ['F', 'BTN', 2],
      ] as const).entries()) {
        await activeAction(action)
        await waitForSolve(i + 3)
        expect(await latestRequest()).toMatchObject({ actorPos: nextSeat, numOpponents: opponents })
        expect(await solvedHands()).toHaveLength(169)
      }
      await activeAction('F')
      expect(await browser.eval(`document.querySelector('[data-tst="study-previous-strategy"]')?.textContent`)).toContain('上一决策点')
      expect(await solvedHands()).toHaveLength(169)
      expect(await browser.eval(`document.querySelector('.rw-matrix-13x13 button[data-hand="AA"]')?.disabled`)).toBe(true)
      await browser.clickSelector('[data-tst="btn-pick-turn-card"]')
      await browser.clickSelector('[data-tst="board-picker-card-Ad"]')
      await browser.clickSelector('[data-tst="board-picker-apply"]')
      await waitForSolve(7)
      expect(await latestRequest()).toMatchObject({ board: 'Ac3hKhAd', actorPos: 'SB', numOpponents: 1 })
      expect(await solvedHands()).toHaveLength(169)
      expect(await browser.eval(`document.querySelector('[data-tst="study-previous-strategy"]') === null`)).toBe(true)
      const turnUrl = await browser.eval<string>('location.search')

      await activeAction('X')
      await waitForSolve(8)
      expect(await latestRequest()).toMatchObject({ actorPos: 'UTG', numOpponents: 1 })
      expect(await solvedHands()).toHaveLength(169)
      await activeAction('X')
      expect(await browser.eval(`document.querySelector('[data-tst="study-previous-strategy"]')?.textContent`)).toContain('UTG')
      expect(await solvedHands()).toHaveLength(169)
      await browser.clickSelector('[data-tst="btn-pick-river-card"]')
      await browser.clickSelector('[data-tst="board-picker-card-Ah"]')
      await browser.clickSelector('[data-tst="board-picker-apply"]')
      await waitForSolve(9)
      expect(await latestRequest()).toMatchObject({ board: 'Ac3hKhAdAh', actorPos: 'SB', numOpponents: 1 })
      expect(await solvedHands()).toHaveLength(168)
      expect(await browser.eval(`document.querySelector('.rw-matrix-13x13 button[data-hand="AA"] small').textContent`)).toBe('—')
      await activeAction('X')
      await waitForSolve(10)
      expect(await latestRequest()).toMatchObject({ actorPos: 'UTG', numOpponents: 1 })
      expect(await solvedHands()).toHaveLength(168)
      await activeAction('X')
      expect(await browser.eval(`!!document.querySelector('[data-tst="matrix-closed-status"]')`)).toBe(true)

      await browser.navigate(`${ctx.baseUrl}/study/custom${turnUrl}`)
      await waitForSolve(1)
      await openStudyRangeSettings(browser)
      expect(await browser.eval(`!!document.querySelector('${studyRangeInput}')`)).toBe(true)
    } finally {
      await browser.send('Page.removeScriptToEvaluateOnNewDocument', { identifier })
    }
  }, 85_000)

  test('Study uses the current seat range through a turn raise and river all-ins', async () => {
    const { ctx, cdp: browser } = getWorkbench()
    if (!browser) return
    const query = 'gametype=Cash6mGeneral_6mNL25R25&preflop_actions=C-C-R4.5-C-C-C-C-C'
    const activeNode = '.rw-rail-node[data-active="true"]'
    const act = (code: string) => browser.clickSelector(`${activeNode} [data-action-code="${code}"]`)
    const raise = () => browser.clickSelector(`${activeNode} [data-action-code^="R"]:not([data-action-code="RAI"])`)
    const status = `document.querySelector('[data-tst="study-solve-status"]')?.textContent ?? ''`
    const checkCoverage = async (board: string, seat: string, timeoutMs = 15_000) => {
      const deadline = Date.now() + timeoutMs
      let state: { seat: string; status: string; hands: string[] } | undefined
      while (Date.now() < deadline) {
        state = await browser.eval(`({
          seat: document.querySelector('${activeNode} strong')?.textContent ?? '',
          status: ${status},
          hands: [...document.querySelectorAll('.rw-matrix-13x13 button[data-hand]')]
            .filter(cell => getComputedStyle(cell).backgroundImage.includes('linear-gradient')).map(cell => cell.dataset.hand),
        })`)
        if (state?.seat === seat && state.status.includes('RiverBench GTO (WASM)')) break
        await sleep(50)
      }
      expect(state?.seat).toBe(seat)
      expect(state?.status).toContain('RiverBench GTO (WASM)')
      await openStudyRangeSettings(browser)
      const range = await browser.eval<string>(`document.querySelector('${studyRangeInput}').value`)
      await browser.clickSelector('[data-tst="study-range-settings-close"]')
      const support = new Map<string, number>()
      for (const { a, b } of parseRange(range, cards(board))) {
        const hand = handClass(a, b)
        support.set(hand, (support.get(hand) ?? 0) + 1)
      }
      const painted = new Set(state!.hands)
      expect(painted.size).toBeGreaterThan(0)
      for (const hand of painted) expect(support.has(hand)).toBe(true)
      const titles = await browser.eval<Record<string, string>>(`Object.fromEntries(
        [...document.querySelectorAll('.rw-matrix-13x13 button[data-hand]')].map(cell => [cell.dataset.hand, cell.title]))`)
      for (const [hand, count] of support) {
        if (!painted.has(hand)) expect(titles[hand]).toBe(`已求解 0 / ${count} 组合 · 求解抽样未覆盖`)
      }
    }

    const turnBoard = 'Qs7d2cJh'
    const riverBoard = `${turnBoard}9s`
    const deepQuery = query.replace('Cash6mGeneral_6mNL25R25', 'Cash6mGeneral_6mNL50R50')
    await browser.navigate(`${ctx.baseUrl}/study/strategy?${deepQuery}&depth=200&board=${turnBoard}&flop_actions=B33-C-F-F-F-F&history_spot=6`)
    await checkCoverage(turnBoard, 'SB')
    await act('B33')
    await checkCoverage(turnBoard, 'BB')
    await raise()
    await checkCoverage(turnBoard, 'SB')
    await act('C')
    await browser.clickSelector('[data-tst="btn-pick-river-card"]')
    await browser.clickSelector('[data-tst="board-picker-card-9s"]')
    await browser.clickSelector('[data-tst="board-picker-apply"]')
    await checkCoverage(riverBoard, 'SB')
    await act('B33')
    await checkCoverage(riverBoard, 'BB')
    await act('RAI')
    await checkCoverage(riverBoard, 'SB')
    expect(await browser.eval(`Array.from(document.querySelectorAll('${activeNode} [data-action-code]'), button => button.dataset.actionCode)`)).toEqual(['F', 'C'])
    await act('C')
    expect(await browser.eval(`!!document.querySelector('[data-tst="matrix-closed-status"]')`)).toBe(true)

    const quadsBoard = 'KcKd7sKhKs'
    await browser.navigate(`${ctx.baseUrl}/study/strategy?${query}&depth=30&board=${quadsBoard}&flop_actions=X-X-X-X-X-X&turn_actions=X-X-X-X-X-X&history_spot=12`)
    await checkCoverage(quadsBoard, 'SB', 40_000)
    await act('RAI')
    await checkCoverage(quadsBoard, 'BB', 40_000)
  }, 120_000)

  test('Study mirrors the settings range on every node of the same street and seat', async () => {
    const { ctx, cdp: browser } = getWorkbench()
    if (!browser) return
    const settingsKey = 'riverbench.study-solver-settings.v1'
    const historyThumbnail = '[data-tst="study-rail-range-thumbnail"]'
    const flopBb = `${historyThumbnail}[data-street="flop"][data-seat="BB"] canvas`
    const flopPixels = `(() => {
      const ctx = document.querySelector('${flopBb}')?.getContext('2d');
      return ctx && [ctx.getImageData(1, 1, 1, 1).data[1], ctx.getImageData(5, 1, 1, 1).data[1]];
    })()`
    const layout = `(() => {
      const rail = document.querySelector('.rw-action-rail');
      return [...rail.querySelectorAll('${historyThumbnail}')].map(tile => {
        const node = tile.previousElementSibling, picture = tile.getBoundingClientRect(), controls = node.getBoundingClientRect();
        return picture.top >= controls.bottom && picture.bottom <= rail.getBoundingClientRect().bottom
          && Math.abs(picture.left + picture.width/2 - controls.left - controls.width/2) < 1;
      });
    })()`

    try {
      await browser.setViewport(1440, 900)
      await browser.navigate(`${ctx.baseUrl}/practice/play`)
      await browser.eval(`localStorage.setItem('${settingsKey}', JSON.stringify({turn: {cache:'only'}}))`)
      await browser.navigate(`${ctx.baseUrl}/study/strategy?gametype=Cash6mGeneral_6mNL25R25&depth=30&preflop_actions=F-F-F-R2.5-F-C&board=Ts7h3sAd&flop_actions=X-B33-C&history_spot=3`)
      await openStudyRangeSettings(browser)
      await selectStudyRangeStreet(browser, 'flop')
      const matchesSettings = `(() => {
        const nodes = document.querySelectorAll('${historyThumbnail}[data-street="flop"]');
        return [...nodes].map(node => {
          const tile = document.querySelector('[data-tst="study-range-tile"][data-street="flop"][data-seat="' + node.dataset.seat + '"]');
          return node.querySelector('canvas').toDataURL() === tile.querySelector('canvas').toDataURL();
        });
      })()`
      expect(await browser.eval(matchesSettings)).toEqual([true, true, true])
      expect(await browser.eval(`[...document.querySelectorAll('${historyThumbnail}')].map(tile => tile.dataset.street)`))
        .toEqual(['preflop', 'preflop', 'preflop', 'preflop', 'preflop', 'preflop', 'flop', 'flop', 'flop'])
      expect(await browser.eval(`document.querySelectorAll('.rw-action-rail .rw-rail-node[data-active="true"]').length`)).toBe(1)
      expect(await browser.eval(`document.querySelectorAll('.rw-rail-step .rw-rail-node[data-active="true"]').length`)).toBe(0)
      expect(await browser.eval(layout)).toEqual(Array(9).fill(true))

      await setStudyStreetRange(browser, 'flop', 'BB', 'AdAc')
      const deadline = Date.now() + 6_000
      const savedPixels = `(() => { const pixels = ${flopPixels}; return pixels?.[0] > 180 && pixels?.[1] < 160; })()`
      while (Date.now() < deadline && !(await browser.eval(savedPixels))) await sleep(40)
      expect(await browser.eval(savedPixels)).toBe(true)
      expect(await browser.eval(matchesSettings)).toEqual([true, true, true])
      await browser.clickSelector('[data-tst="study-range-settings-close"]')

      await browser.setViewport(390, 844)
      expect(await browser.eval(layout)).toEqual(Array(9).fill(true))
      expect(await browser.eval(`(() => {
        const rail = document.querySelector('.rw-action-rail'); return rail.scrollWidth > rail.clientWidth;
      })()`)).toBe(true)
    } finally {
      await browser.eval(`localStorage.removeItem('${settingsKey}')`)
      await browser.setViewport(1440, 900)
    }
  }, 45_000)

  test('Study default flop shows the same preflop ranges in the action rail and settings', async () => {
    const { ctx, cdp: browser } = getWorkbench()
    if (!browser) return
    await browser.navigate(`${ctx.baseUrl}/study/strategy`)
    await openStudyRangeSettings(browser)
    const bbPreset = `[data-tst="study-range-preset"][data-strategy-id="preset:${BB_VS_BTN_PRESET_ID}"]`
    const source = '[data-tst="study-range-preview-source"]'
    expect(await browser.eval(`document.querySelector('${source}').textContent`)).toContain('BB 跟注范围')
    expect(await browser.eval(`document.querySelector('[data-preview-hand="AA"]').dataset.rangeWeight`)).toBe('0')
    expect(await browser.eval(`document.querySelector('${studyRangeInput}').value`)).toBe(BB_VS_BTN_REFERENCE.callRange)
    await selectStudyRangeStreet(browser, 'preflop')

    const ranges = await browser.eval<{ seat: string; matches: boolean; railHands: number; settingsHands: number }[]>(`(() => {
      const coveredHands = canvas => {
        const ctx = canvas.getContext('2d');
        const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
        let count = 0;
        for (let y = 1; y < 52; y += 4) {
          for (let x = 1; x < 52; x += 4) count += Number(data[(y * canvas.width + x) * 4 + 1] > 160);
        }
        return count;
      };
      return [...document.querySelectorAll('[data-tst="study-rail-range-thumbnail"][data-street="preflop"]')].map(tile => {
        const seat = tile.dataset.seat;
        const rail = tile.querySelector('canvas');
        const settings = document.querySelector('[data-tst="study-range-tile"][data-street="preflop"][data-seat="' + seat + '"] canvas');
        return { seat, matches: rail.toDataURL() === settings.toDataURL(), railHands: coveredHands(rail), settingsHands: coveredHands(settings) };
      });
    })()`)
    expect(ranges.map(({ seat }) => seat)).toEqual(['UTG', 'HJ', 'CO', 'BTN', 'SB', 'BB'])
    expect(ranges.filter(({ matches }) => !matches)).toEqual([])
    expect(await browser.eval(`Array.from(document.querySelectorAll('[data-tst="study-range-preset"][data-strategy-id^="preset:bb-vs-"]'), card => card.dataset.strategyId)`)).toEqual([`preset:${BB_VS_BTN_PRESET_ID}`])
    for (const { seat } of ranges) {
      await browser.clickSelector(studyRangeTile('preflop', seat))
      const value = await browser.eval(`document.querySelector('${studyRangeInput}').value`)
      if (seat === 'BB') {
        expect(value).toBe(BB_VS_BTN_REFERENCE.callRange)
        expect(await browser.eval(`document.querySelector('${source} a').href`)).toBe(BB_VS_BTN_REFERENCE_SOURCE)
      } else {
        const preset = RANGE_STRATEGY_PRESETS.find(({ id }) => id === `${seat.toLowerCase()}-rfi`)!
        expect(value).toBe(strategyRangeText(preset.grid, 'continue'))
        expect(await browser.eval(`document.querySelector('[data-tst="study-range-preview-source"]').textContent`)).toContain('系统预设')
      }
    }
    expect(await browser.eval(`document.querySelectorAll('[data-tst="study-range-preset"]').length`)).toBe(6)
    await browser.clickSelector(studyRangeTile('preflop', 'UTG'))
    await browser.clickSelector('[data-tst="study-range-action-call"]')
    expect(await browser.eval(`document.querySelector('[data-preview-hand="AA"]').dataset.rangeWeight`)).toBe('0')
    expect(await browser.eval(`document.querySelector('[data-tst="study-range-save"]').disabled`)).toBe(true)
    await browser.clickSelector('[data-tst="study-range-action-continue"]')
    await browser.clickSelector(studyRangeTile('preflop', 'BB'))
    await browser.clickSelector(bbPreset)
    expect(await browser.eval(`document.querySelector('[data-tst="study-range-action-continue"]').getAttribute('aria-pressed')`)).toBe('true')
    expect(await browser.eval(`document.querySelector('${studyRangeInput}').value`)).toBe(BB_VS_BTN_REFERENCE.range)
    await browser.clickSelector('[data-tst="study-range-action-call"]')
    await browser.clickSelector('[data-preview-hand="A4o"]')
    expect(await browser.eval(`document.querySelector('[data-tst="study-range-hand-decisions"]').textContent`))
      .toBe('A4o · 3-bet 23.3% · 跟注 38.2% · 弃牌 38.5%')
    expect(await browser.eval(`document.querySelector('${studyRangeInput}').value`)).toBe(BB_VS_BTN_REFERENCE.callRange)
    await browser.clickSelector('[data-tst="study-range-action-continue"]')
    expect(await browser.eval(`document.querySelector('${studyRangeInput}').value`)).toBe(BB_VS_BTN_REFERENCE.range)
    await browser.clickSelector('[data-tst="study-range-action-raise"]')
    expect(await browser.eval(`document.querySelector('${source}').textContent`)).toContain('3-bet 范围')
    expect(await browser.eval(`document.querySelector('[data-preview-hand="AA"]').dataset.rangeWeight`)).toBe('1')
  }, 30_000)

  test('Study loads BB 3-bet and BTN call separately on a three-bet flop', async () => {
    const { ctx, cdp: browser } = getWorkbench()
    if (!browser) return
    const query = 'gametype=Cash6mGeneral_6mNL25R25&depth=30&preflop_actions=F-F-F-R2.5-F-R8-C&board=Ts7h3s&history_spot=0'
    await browser.navigate(`${ctx.baseUrl}/study/strategy?${query}`)
    await openStudyRangeSettings(browser)
    const input = `document.querySelector('${studyRangeInput}')`
    const source = `document.querySelector('[data-tst="study-range-preview-source"]')`
    expect(await browser.eval(`${input}.value`)).toBe(BB_VS_BTN_REFERENCE.raiseRange)
    expect(await browser.eval(`${source}.textContent`)).toContain('BB 3-bet 范围')
    await browser.clickSelector(`[data-tst="study-range-preset"][data-strategy-id="preset:${BB_VS_BTN_PRESET_ID}"]`)
    expect(await browser.eval(`${input}.value`)).toBe(BB_VS_BTN_REFERENCE.range)
    await browser.clickSelector('[data-tst="study-range-action-raise"]')
    expect(await browser.eval(`${input}.value`)).toBe(BB_VS_BTN_REFERENCE.raiseRange)
    await browser.clickSelector(studyRangeTile('flop', 'BTN'))
    expect(await browser.eval(`${input}.value`)).toBe(BTN_VS_BB_THREE_BET_REFERENCE.callRange)
    expect(await browser.eval(`${source}.textContent`)).toContain('BTN 跟注 BB 3-bet 范围')
    expect(await browser.eval(`document.querySelectorAll('[data-tst="study-range-preset"]').length`)).toBe(6)
    expect(await browser.eval(`${input}.value`)).toBe(BTN_VS_BB_THREE_BET_REFERENCE.callRange)
    await browser.clickSelector('[data-tst="study-range-action-raise"]')
    expect(await browser.eval(`${input}.value`)).toBe(BTN_VS_BB_THREE_BET_REFERENCE.raiseRange)
    expect(await browser.eval(`${source}.textContent`)).toContain('4-bet 范围')
  }, 30_000)

  test('Study switches the SB opening chart between Raise + Limp and Limp only and saves its weights', async () => {
    const { ctx, cdp: browser } = getWorkbench()
    if (!browser) return
    await browser.navigate(`${ctx.baseUrl}/study/strategy?gametype=Cash6mGeneral_6mNL25R25&depth=30&preflop_actions=F-F-F-F&history_spot=4&board=`)
    await openStudyRangeSettings(browser)
    await browser.clickSelector(studyRangeTile('preflop', 'SB'))
    await browser.clickSelector('[data-tst="study-range-preset"][data-strategy-id="preset:sb-rfi"]')
    const weight = `Number(document.querySelector('[data-preview-hand="AA"]').dataset.rangeWeight)`
    expect(await browser.eval(weight)).toBe(1)
    await browser.clickSelector('[data-tst="study-range-action-call"]')
    expect(await browser.eval(weight)).toBeCloseTo(0.5, 6)
    await browser.clickSelector('[data-tst="study-range-save"]')
    await browser.clickSelector('[data-tst="study-range-settings-close"]')
    await browser.navigate(await browser.eval<string>('location.href'))
    await openStudyRangeSettings(browser)
    await browser.clickSelector(studyRangeTile('preflop', 'SB'))
    expect(await browser.eval(weight)).toBeCloseTo(0.5, 6)
    expect(await browser.eval(`document.querySelector('[data-tst="study-range-action-call"]').getAttribute('aria-pressed')`)).toBe('true')
  }, 30_000)

  test('Study opens range settings at the top and keeps the editor two lines tall', async () => {
    const { ctx, cdp: browser } = getWorkbench()
    if (!browser) return
    const copyButton = '[data-tst="study-range-copy"]'
    const dialog = '[data-tst="study-range-settings-dialog"]'
    const closeButton = '[data-tst="study-range-settings-close"]'
    const typed = 'AA:0.5,\nKQs'
    await browser.navigate(`${ctx.baseUrl}/study/strategy`)
    await browser.eval(`Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {
      writeText: async (text) => { window.copiedStudyRange = text; },
    } })`)
    try {
      for (const width of [1440, 390]) {
        await browser.setViewport(width, 700)
        const pageScroll = await browser.eval('window.scrollY')
        await openStudyRangeSettings(browser)
        expect(await browser.eval(`(() => {
          const field = document.querySelector('${studyRangeInput}');
          const style = getComputedStyle(field);
          const matrix = document.querySelector('[data-tst="study-range-preview"]').getBoundingClientRect();
          const editor = field.getBoundingClientRect();
          const button = document.querySelector('${copyButton}').getBoundingClientRect();
          const contentHeight = field.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom);
          return {
            visibleLines: Math.round(contentHeight / parseFloat(style.lineHeight) * 10) / 10,
            textOverflows: field.scrollHeight > field.clientHeight,
            belowPreview: editor.top >= matrix.bottom,
            copyToRight: button.left >= editor.right,
            dialogScroll: document.querySelector('${dialog}').scrollTop,
            pageScroll: window.scrollY,
            focus: document.activeElement.dataset.tst,
          };
        })()`)).toEqual({
          visibleLines: 2, textOverflows: true, belowPreview: true, copyToRight: true,
          dialogScroll: 0, pageScroll, focus: 'study-range-settings-close',
        })
        await browser.eval(`document.querySelector('${dialog}').scrollTop = document.querySelector('${dialog}').scrollHeight`)
        await browser.clickSelector(closeButton)
      }
      await openStudyRangeSettings(browser)
      await browser.eval(`(() => {
        const field = document.querySelector('${studyRangeInput}');
        field.value = ${JSON.stringify(typed)};
        field.dispatchEvent(new Event('input', { bubbles: true }));
      })()`)
      await browser.clickSelector(copyButton)
      expect(await browser.eval('window.copiedStudyRange')).toBe(typed)
      expect(await browser.eval(`document.querySelector('[data-tst="study-range-copy-status"]').textContent`)).toContain('已复制')
      expect(await browser.eval(`document.querySelector('[data-tst="study-range-save"]').disabled`)).toBe(false)
    } finally {
      await browser.setViewport(1440, 900)
      await browser.navigate(`${ctx.baseUrl}/practice/play`)
    }
  }, 30_000)

  test('Study repaints the historical UTG thumbnail when saving its preflop range', async () => {
    const { ctx, cdp: browser } = getWorkbench()
    if (!browser) return
    const settingsKey = 'riverbench.study-solver-settings.v1'
    const rail = '[data-tst="study-rail-range-thumbnail"][data-street="preflop"][data-seat="UTG"]'
    const tile = studyRangeTile('preflop', 'UTG')
    const readPixels = (selector: string) => browser.eval<number[]>(`(() => {
      const ctx = document.querySelector(${JSON.stringify(selector + ' canvas')}).getContext('2d');
      return [1, 5].map(x => ctx.getImageData(x, 1, 1, 1).data[1]);
    })()`)
    const { identifier } = await browser.send<{ identifier: string }>('Page.addScriptToEvaluateOnNewDocument', { source: `(() => {
      const fetchReal = window.fetch.bind(window);
      window.heldRangePlans = 0;
      window.fetch = (input, options) => {
        const url = new URL(typeof input === 'string' ? input : input.url ?? input, location.href);
        if (url.pathname === '/solutions/full-tree-plan/' && options?.method === 'POST') {
          window.heldRangePlans++;
          return new Promise((resolve, reject) => {
            options.signal?.addEventListener('abort', () => reject(options.signal.reason), { once: true });
          });
        }
        return fetchReal(input, options);
      };
    })()` })

    try {
      await browser.navigate(`${ctx.baseUrl}/practice/play`)
      await browser.eval(`localStorage.setItem('${settingsKey}', JSON.stringify({
        preflop: {algorithm:'full-cfr-plus', cache:'bypass', wasmBudget:{iterations:1}},
      }))`)
      await browser.navigate(`${ctx.baseUrl}/study/strategy?gametype=Cash6mGeneral_6mNL500R500&depth=100&preflop_actions=C&history_spot=1`)
      await openStudyRangeSettings(browser)
      const original = await readPixels(tile)
      expect(await readPixels(rail)).toEqual(original)

      await setStudyStreetRange(browser, 'preflop', 'UTG', 'AA', false)
      expect(await readPixels(rail)).toEqual(original)
      await browser.clickSelector(studyRangeTile('preflop', 'HJ'))
      await browser.clickSelector('[data-tst="study-range-confirm-save"]')

      const deadline = Date.now() + 3_000
      while (Date.now() < deadline && (await readPixels(rail))[0]! < 180) await sleep(40)
      const saved = await readPixels(tile)
      expect(saved[0]).toBeGreaterThan(180)
      expect(saved[1]).toBeLessThan(160)
      expect(await readPixels(rail)).toEqual(saved)
      expect(await browser.eval<number>('window.heldRangePlans')).toBeGreaterThan(0)

      await setStudyStreetRange(browser, 'preflop', 'UTG', '')
      const resetDeadline = Date.now() + 3_000
      while (Date.now() < resetDeadline && (await readPixels(rail))[0] !== original[0]) await sleep(40)
      expect(await readPixels(rail)).toEqual(original)
    } finally {
      await browser.send('Page.removeScriptToEvaluateOnNewDocument', { identifier })
      await browser.eval(`localStorage.removeItem('${settingsKey}')`)
    }
  }, 30_000)

  test('Study uses ranges saved for upcoming seats as the preflop action advances', async () => {
    const { ctx, cdp: browser } = getWorkbench()
    if (!browser) return
    const settingsKey = 'riverbench.study-solver-settings.v1'
    const activeNode = '.rw-rail-node[data-active="true"]'
    const thumbnail = '[data-tst="study-rail-range-thumbnail"]'
    const configured = [['HJ', 'AA:0.5,AKs'], ['CO', '22']] as const
    try {
      await browser.navigate(`${ctx.baseUrl}/practice/play`)
      await browser.eval(`localStorage.setItem('${settingsKey}', JSON.stringify({preflop: {cache:'bypass', wasmBudget:{iterations:1}}}))`)
      await browser.navigate(`${ctx.baseUrl}/study/strategy?gametype=Cash6mGeneral_6mNL25R25&depth=30&preflop_actions=&board=&history_spot=0`)
      await openStudyRangeSettings(browser)
      const expected = new Map<string, string>()
      for (const [seat, range] of configured) {
        await setStudyStreetRange(browser, 'preflop', seat, range)
        expected.set(seat, await browser.eval<string>(`document.querySelector('${studyRangeTile('preflop', seat)} canvas').toDataURL()`))
      }
      expect(expected.get('HJ')).not.toBe(expected.get('CO'))
      await browser.clickSelector('[data-tst="study-range-settings-close"]')
      for (const [seat] of configured) {
        const fold = `${activeNode} [data-action-code="F"]`
        const deadline = Date.now() + 8_000
        while (Date.now() < deadline && !await browser.eval(`Boolean(document.querySelector('${fold}'))`)) await sleep(40)
        await browser.clickSelector(fold)
        await openStudyRangeSettings(browser)
        expect(await browser.eval(`document.querySelector('${studyRangeTile('preflop', seat)} canvas').toDataURL()`)).toBe(expected.get(seat))
        await browser.clickSelector('[data-tst="study-range-settings-close"]')
      }
      expect(await browser.eval(`document.querySelector('${thumbnail}[data-seat="HJ"] canvas').toDataURL()`)).toBe(expected.get('HJ'))
    } finally {
      await browser.eval(`localStorage.removeItem('${settingsKey}')`)
    }
  }, 30_000)

  for (const [seat, prefix, nextSeat] of [['UTG', '', 'HJ'], ['BTN', 'F-F-F', 'SB']] as const) {
    test(`Study keeps the ${seat} starting range after Limp 1`, async () => {
      const { ctx, cdp: browser } = getWorkbench()
      if (!browser) return
      const key = 'riverbench.study-solver-settings.v1'
      const preset = RANGE_STRATEGY_PRESETS.find(p => p.id === seat.toLowerCase() + '-rfi')!
      const expectedRange = strategyRangeText(preset.grid, 'continue')
      const expectedCombos = parseRange(expectedRange).length
      const active = '.rw-rail-node[data-active="true"]'
      const thumbnail = '[data-tst="study-rail-range-thumbnail"]'
      const { identifier } = await browser.send<{ identifier: string }>('Page.addScriptToEvaluateOnNewDocument', {
        source: `const realFetch = window.fetch.bind(window);
          window.studyPlans = {};
          window.fetch = async (...args) => {
            const response = await realFetch(...args);
            const url = new URL(response.url);
            if (url.searchParams.has('full_tree_algorithm')) {
              const { plan } = await response.clone().json();
              if (plan) window.studyPlans[plan.actorPos] = plan.combinationsBySeat;
            }
            return response;
          };`,
      })
      const waitForOptions = async (actor: string, action: string) => {
        const ready = `document.querySelector('${active} strong')?.textContent === '${actor}' &&
          Boolean(document.querySelector('${active} [data-action-code="${action}"]')) &&
          !document.querySelector('[data-tst="study-stop-solve"]')`
        const deadline = Date.now() + 12_000
        while (Date.now() < deadline && !await browser.eval(ready)) await sleep(50)
        expect(await browser.eval(ready)).toBe(true)
        expect(await browser.eval(`Boolean(document.querySelector('${active} + ${thumbnail}'))`)).toBe(false)
      }
      try {
        await browser.navigate(`${ctx.baseUrl}/practice/play`)
        await browser.eval(`localStorage.setItem('${key}', JSON.stringify({preflop:{cache:'bypass',wasmBudget:{iterations:1}}}))`)
        await browser.navigate(`${ctx.baseUrl}/study/strategy?gametype=Cash6mGeneral_6mNL25R25&depth=30&board=&preflop_actions=${prefix}&history_spot=${prefix ? 3 : 0}`)
        await waitForOptions(seat, 'C')
        expect(await browser.eval(`window.studyPlans['${seat}']['${seat}']`)).toBe(expectedCombos)
        await openStudyRangeSettings(browser)
        if (seat === 'UTG') {
          for (const chart of STUDY_OPENING_PRESETS) {
            const value = strategyRangeText(chart.grid, 'continue')
            await browser.clickSelector(studyRangeTile('preflop', chart.actorPos))
            expect(await browser.eval(`document.querySelector('[data-tst="study-range-action-continue"]').getAttribute('aria-pressed')`)).toBe('true')
            expect(await browser.eval(`document.querySelector('${studyRangeInput}').value`)).toBe(value)
            expect(await browser.eval(`document.querySelector('[data-tst="study-range-preview-source"]').textContent`)).toContain('系统预设')
            expect(await browser.eval(`window.studyPlans.UTG['${chart.actorPos}']`)).toBe(parseRange(value).length)
          }
          await setStudyStreetRange(browser, 'preflop', 'UTG', '*')
          await waitForOptions('UTG', 'C')
          expect(await browser.eval('window.studyPlans.UTG.UTG')).toBe(1326)
          await setStudyStreetRange(browser, 'preflop', 'UTG', '')
          await waitForOptions('UTG', 'C')
          expect(await browser.eval('window.studyPlans.UTG.UTG')).toBe(expectedCombos)
        }
        await browser.clickSelector(studyRangeTile('preflop', seat))
        expect(await browser.eval(`document.querySelector('${studyRangeInput}').value`)).toBe(expectedRange)
        const original = await browser.eval<string>(`document.querySelector('${studyRangeTile('preflop', seat)} canvas').toDataURL()`)
        await browser.clickSelector('[data-tst="study-range-settings-close"]')
        await browser.clickSelector(`${active} [data-action-code="C"]`)
        await waitForOptions(nextSeat, 'F')
        expect(await browser.eval(`window.studyPlans['${nextSeat}']['${seat}']`)).toBe(expectedCombos)
        await openStudyRangeSettings(browser)
        await browser.clickSelector(studyRangeTile('preflop', seat))
        expect(await browser.eval(`document.querySelector('${studyRangeInput}').value`)).toBe(expectedRange)
        expect(await browser.eval(`document.querySelector('${thumbnail}[data-seat="${seat}"] canvas').toDataURL()`)).toBe(original)
        await browser.navigate(await browser.eval<string>('location.href'))
        await waitForOptions(nextSeat, 'F')
        expect(await browser.eval(`window.studyPlans['${nextSeat}']['${seat}']`)).toBe(expectedCombos)
        expect(await browser.eval(`document.querySelector('${thumbnail}[data-seat="${seat}"] canvas').toDataURL()`)).toBe(original)
      } finally {
        await browser.send('Page.removeScriptToEvaluateOnNewDocument', { identifier })
        await browser.eval(`localStorage.removeItem('${key}')`)
      }
    }, 40_000)
  }

  test('Study shows the current configured seat thumbnail only while solving', async () => {
    const { ctx, cdp: browser } = getWorkbench()
    if (!browser) return
    const settingsKey = 'riverbench.study-solver-settings.v1'
    const thumbnail = '.rw-rail-node[data-active="true"] + [data-tst="study-rail-range-thumbnail"]'
    const stop = '[data-tst="study-stop-solve"]'
    try {
      await browser.navigate(`${ctx.baseUrl}/practice/play`)
      await browser.eval(`localStorage.setItem('${settingsKey}', JSON.stringify({
        preflop: { algorithm: 'full-cfr-plus', cache: 'only', wasmBudget: { iterations: 1 } },
      }))`)
      await browser.navigate(`${ctx.baseUrl}/study/strategy?gametype=Cash6mGeneral_6mNL25R25&depth=30&preflop_actions=&board=&history_spot=0`)
      await openStudyRangeSettings(browser)
      await setStudyStreetRange(browser, 'preflop', 'UTG', 'AA')
      const hasCurrentThumbnail = `Boolean(document.querySelector('${thumbnail}'))`
      expect(await browser.eval(hasCurrentThumbnail)).toBe(false)
      await browser.navigate(await browser.eval<string>('location.href'))
      await openStudyRangeSettings(browser)
      expect(await browser.eval(`document.querySelector('${studyRangeInput}').value`)).toBe('AA')
      expect(await browser.eval(hasCurrentThumbnail)).toBe(false)
      await browser.eval(`(() => {
        const postMessage = Worker.prototype.postMessage;
        window.restoreRailWorker = () => { Worker.prototype.postMessage = postMessage; };
        Worker.prototype.postMessage = function(message, ...args) {
          if (message.kind === 'full-tree') return;
          return postMessage.call(this, message, ...args);
        };
      })()`)
      await configureStudySolver(browser, { 'preflop-cache': 'bypass' })
      const current = `document.querySelector('${thumbnail}[data-seat="UTG"][data-street="preflop"]')`
      const deadline = Date.now() + 8_000
      while (Date.now() < deadline && !await browser.eval(`Boolean(${current}?.querySelector('canvas'))`)) await sleep(40)
      expect(await browser.eval(`(() => {
        const tile = ${current};
        const ctx = tile?.querySelector('canvas')?.getContext('2d');
        if (!ctx) return false;
        const aa = ctx.getImageData(1, 1, 1, 1).data[1];
        const aks = ctx.getImageData(5, 1, 1, 1).data[1];
        return document.querySelector('${stop}') && tile.getAttribute('aria-label').includes('UTG')
          && aa > 180 && aks < 160
          && tile.getBoundingClientRect().top >= tile.previousElementSibling.getBoundingClientRect().bottom;
      })()`)).toBe(true)
      await browser.clickSelector(stop)
      await openStudyRangeSettings(browser)
      expect(await browser.eval(hasCurrentThumbnail)).toBe(false)
    } finally {
      await browser.eval(`window.restoreRailWorker?.(); localStorage.removeItem('${settingsKey}')`)
    }
  }, 30_000)

  test('Study keeps solve progress in the toolbar and across the action rail', async () => {
    const { ctx, cdp: browser } = getWorkbench()
    if (!browser) {
      console.warn('No headless Chrome/Edge executable found. Skipping Study progress check.')
      return
    }
    const spotUrl = `${ctx.baseUrl}/study/strategy?gametype=Cash6mGeneral_6mNL25R25&depth=30&preflop_actions=F-F-F-R2.5-F-C&board=Ts7h3s`
    await browser.setViewport(1440, 900)
    await browser.navigate(spotUrl)
    const statusRow = `document.querySelector('[data-tst="study-solve-header"]')`
    const value = `Number(${statusRow}.querySelector('[role="progressbar"]').getAttribute('aria-valuenow'))`
    const label = `${statusRow}.querySelector('[data-tst="study-solve-progress-value"]').textContent`
    const stop = `${statusRow}.querySelector('[data-tst="study-stop-solve"]')`
    const railProgress = `document.querySelector('[data-tst="study-rail-progress"]')`
    const railSpansWidth = `(() => {
      const progress = ${railProgress}.getBoundingClientRect();
      const rail = document.querySelector('.rw-action-rail').getBoundingClientRect();
      return progress.top === rail.bottom && progress.left === rail.left
        && progress.width === rail.width && progress.height > 0;
    })()`
    const exportReady = `Boolean(document.querySelector('[data-tst="study-export-range"]'))`
    const lookupDeadline = Date.now() + 20_000
    while (Date.now() < lookupDeadline && !await browser.eval(exportReady)) await sleep(40)
    expect(await browser.eval(exportReady)).toBe(true)
    expect(await browser.eval(`(() => {
      const status = ${statusRow};
      const toolbar = status.closest('.rw-spot-bar');
      if (!toolbar) return false;
      const rangeExport = toolbar.querySelector('[data-tst="study-export-range"]').getBoundingClientRect();
      const practice = toolbar.querySelector('[data-tst="shrtbtn_practice_spot"]').getBoundingClientRect();
      const text = status.querySelector('[role="status"]').getBoundingClientRect();
      const progress = status.querySelector('[role="progressbar"]').getBoundingClientRect();
      const solveArea = status.getBoundingClientRect();
      const separate = (before, after) => before.right <= after.left || before.bottom <= after.top;
      return separate(rangeExport, solveArea) && separate(text, progress) && separate(solveArea, practice)
        && progress.height > 0
        && !document.querySelector('[data-tst="study-controls"] [role="status"]');
    })()`)).toBe(true)
    expect(await browser.eval(value)).toBe(100)
    expect(await browser.eval(label)).toBe('100%')
    expect(await browser.eval(`Boolean(${stop})`)).toBe(false)
    expect(await browser.eval(railSpansWidth)).toBe(true)
    const railValue = `Number(${railProgress}.dataset.progress)`
    const railFill = `getComputedStyle(${railProgress}, '::before')`
    const railBackground = `getComputedStyle(${railProgress}).backgroundColor`
    const idleBackground = await browser.eval(railBackground)
    expect(await browser.eval(railValue)).toBe(100)
    expect(await browser.eval(`${railFill}.opacity`)).toBe('0')

    await openStudyRangeSettings(browser)
    const [starting, railStarting] = await browser.eval<[number, number]>(`(() => {
      window.studyRailFadeFinished = false;
      window.studyRailAdvanced = false;
      ${railProgress}.addEventListener('transitionrun', (event) => {
        if (event.propertyName === 'transform' && event.pseudoElement === '::before'
            && ${railProgress}.hasAttribute('data-solving')) window.studyRailAdvanced = true;
      });
      ${railProgress}.addEventListener('transitionend', (event) => {
        if (event.propertyName === 'opacity' && event.pseudoElement === '::before' && ${railValue} === 100) {
          window.studyRailFadeFinished = true;
        }
      });
      document.querySelector('[data-tst="cfr_solve_btn"]').click();
      return [${value}, ${railValue}];
    })()`)
    expect(starting).toBeGreaterThanOrEqual(0)
    expect(starting).toBeLessThan(100)
    expect(railStarting).toBe(starting)
    const deadline = Date.now() + 20_000
    while (Date.now() < deadline && !(await browser.eval(`${value} === 100 && !${stop}`))) await sleep(40)
    expect(await browser.eval(value)).toBe(100)
    expect(await browser.eval(label)).toBe('100%')
    expect(await browser.eval(`Boolean(${stop})`)).toBe(false)
    expect(await browser.eval(railValue)).toBe(100)
    if (await browser.eval(`matchMedia('(prefers-reduced-motion: no-preference)').matches`)) {
      const fadeDeadline = Date.now() + 1_500
      while (Date.now() < fadeDeadline && !await browser.eval('window.studyRailFadeFinished')) await sleep(40)
      expect(await browser.eval('window.studyRailAdvanced')).toBe(true)
      expect(await browser.eval('window.studyRailFadeFinished')).toBe(true)
    }
    expect(await browser.eval(`${railFill}.opacity`)).toBe('0')
    expect(await browser.eval(railBackground)).toBe(idleBackground)

    await browser.setViewport(390, 844)
    await assertNoOverflow(browser, 'Study spot toolbar @390x844')
    expect(await browser.eval(label)).toBe('100%')
    expect(await browser.eval(railSpansWidth)).toBe(true)
    await browser.setViewport(1440, 900)
    await browser.navigate(`${spotUrl}&flop_actions=X-X`)
    expect(await browser.eval(`Boolean(${statusRow}.querySelector('[role="progressbar"]'))`)).toBe(false)
    expect(await browser.eval(railSpansWidth)).toBe(true)
    expect(await browser.eval(`${railFill}.opacity`)).toBe('0')
    expect(await browser.eval(railBackground)).toBe(idleBackground)
  }, 55_000)

  test('Study shows made hands and draws for a live full-tree flop', async () => {
    const { ctx, cdp: browser } = getWorkbench()
    if (!browser) return
    try {
      await browser.setViewport(1440, 900)
      await browser.navigate(`${ctx.baseUrl}/study/strategy?gametype=Cash6mGeneral_6mNL25R25&depth=30&preflop_actions=F-F-F-R2.5-F-C&board=AsKd7c`)
      await configureStudySolver(browser, { 'flop-algorithm': 'full-cfr-plus', 'flop-cache': 'bypass', 'flop-wasm-iterations': '1' })
      const solved = `Boolean(document.querySelector('[data-tst="study-full-tree-evidence"]'))`
      const deadline = Date.now() + 12_000
      while (Date.now() < deadline && !await browser.eval(solved)) await sleep(40)
      expect(await browser.eval(solved)).toBe(true)
      await browser.clickSelector('[data-tst="tab_breakdown"]')
      const breakdown = await browser.eval(`(() => {
        const table = document.querySelector('#study-data-breakdown table');
        const labels = Array.from(table.querySelectorAll('thead th'), cell => cell.textContent.trim());
        const made = Array.from(table.querySelectorAll('tbody tr:has([data-kind="made"])'));
        const draws = table.querySelectorAll('tbody tr:has([data-kind="draw"])');
        return { labels, made: made.length, draws: draws.length,
          madeShare: made.reduce((sum, row) => sum + parseFloat(row.cells[3].textContent), 0) };
      })()`)
      expect(breakdown.labels).toEqual(expect.arrayContaining(['Check', 'Bet 1.8', 'Bet 4.1', 'Bet 6.9']))
      expect(breakdown.made).toBeGreaterThan(0)
      expect(breakdown.draws).toBeGreaterThan(0)
      expect(Math.abs(breakdown.madeShare - 100)).toBeLessThan(0.5)
    } finally {
      await browser.eval(`localStorage.removeItem('riverbench.study-solver-settings.v1')`)
    }
  }, 20_000)

  test('Appearance restores the gray Fold default in the panel and on the Study action rail', async () => {
    const { ctx, cdp: browser } = getWorkbench()
    if (!browser) return
    const settingsUrl = `${ctx.baseUrl}/accounts/settings/`
    const readSaved = async () => JSON.parse((await (await fetch(settingsUrl)).json()).appearanceJson)
    const original = await readSaved()
    const save = (appearance: unknown) => fetch(settingsUrl, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ appearance }),
    })
    const foldColor = `document.querySelector('[data-tst="color-picker-fold"]').value`
    const choosePreset = (id: string) => browser.eval(`(() => {
      const picker = document.querySelector('#appearance-preset-select');
      picker.value = ${JSON.stringify(id)};
      picker.dispatchEvent(new Event('change', { bubbles: true }));
    })()`)
    const waitForPreset = async (id: string) => {
      const deadline = Date.now() + 4_000
      while (Date.now() < deadline && (await readSaved()).preset !== id) await sleep(40)
      expect((await readSaved()).preset).toBe(id)
    }
    try {
      expect((await save({ ...original, preset: 'default', colors: { ...original.colors, fold: '#3f7197' } })).ok).toBe(true)
      await browser.navigate(`${ctx.baseUrl}/user/appearance`)
      expect(await browser.eval(foldColor)).toBe('#303036')
      await choosePreset('aqua')
      await waitForPreset('aqua')
      expect(await browser.eval(foldColor)).toBe('#1e88e5')
      await choosePreset('default')
      await waitForPreset('default')
      expect(await browser.eval(foldColor)).toBe('#303036')
      await choosePreset('aqua')
      await waitForPreset('aqua')
      await browser.clickSelector('[data-tst="appearance-reset-all"]')
      await waitForPreset('default')
      expect(await browser.eval(foldColor)).toBe('#303036')
      expect((await readSaved()).colors.fold).toBe('#303036')

      await browser.navigate(`${ctx.baseUrl}/study/strategy`)
      expect(await browser.eval(`getComputedStyle(document.querySelector('.rw-rail-action-pill[data-action-code="F"]')).backgroundColor`))
        .toBe('rgb(48, 48, 54)')
    } finally {
      await save(original)
      await browser.eval(`localStorage.removeItem('rwb:appearance-prefs')`)
    }
  }, 30_000)

  test('Study uses the saved action colors on first paint and after refreshing with an old preview', async () => {
    const { ctx, cdp: browser } = getWorkbench()
    const settingsUrl = ctx.baseUrl + '/accounts/settings/'
    const saved = await (await fetch(settingsUrl)).json()
    const original = JSON.parse(saved.appearanceJson)
    const colors = { ...original.colors, fold: '#123456', check: '#894512', small: '#654321' }
    const save = (appearance: unknown) => fetch(settingsUrl, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ appearance }),
    })
    const url = ctx.baseUrl + '/study/strategy?gametype=Cash6mGeneral_6mNL50R50&depth=100&board=AsKd7c&preflop_actions=F-F-F-R2.5-F-C'
    try {
      expect((await save({ ...original, colors })).ok).toBe(true)
      const html = await (await fetch(url)).text()
      const root = html.match(/<html\b[^>]*>/)?.[0]
      expect(root).toMatch(/--clr-F:\s*#123456/)
      expect(root).toMatch(/--clr-X:\s*#894512/)
      if (!browser) return

      await browser.navigate(url)
      const oldSlots = 'call check fold raise small medium large overbet range gradientStart gradientEnd oop ip oopPlus'.split(' ')
      const oldPreview = { version: 1, theme: 'dark', colors: Object.fromEntries(oldSlots.map(key => [key, '#111111'])) }
      await browser.eval(`localStorage.setItem('rw-v1-appearance-preview', JSON.stringify(${JSON.stringify(oldPreview)}))`)
      await browser.navigate(url)
      const renderedActions = `Boolean(document.querySelector('[data-tst="matrix-action-frequency-B33"]'))`
      const deadline = Date.now() + 8_000
      while (Date.now() < deadline && !await browser.eval(renderedActions)) await sleep(40)
      expect(await browser.eval(renderedActions)).toBe(true)
      const samples = await browser.eval(`(() => {
        const color = (selector, property) => getComputedStyle(document.querySelector(selector))[property]
        return {
          fold: color('.rw-rail-action-pill[data-action-code="F"]', 'backgroundColor'),
          matrixFold: getComputedStyle(document.querySelector('.rw-study-matrix')).getPropertyValue('--clr-F').trim(),
          check: color('.rw-rail-action-pill[data-action-code="X"]', 'backgroundColor'),
          checkLegend: color('[data-tst="matrix-action-frequency-X"]', 'color'),
          small: color('.rw-rail-action-pill[data-action-code="B33"]', 'backgroundColor'),
          smallLegend: color('[data-tst="matrix-action-frequency-B33"]', 'color'),
        }
      })()`)
      expect(samples).toEqual({
        fold: 'rgb(18, 52, 86)', matrixFold: colors.fold,
        check: 'rgb(137, 69, 18)', checkLegend: 'rgb(137, 69, 18)',
        small: 'rgb(101, 67, 33)', smallLegend: 'rgb(101, 67, 33)',
      })
    } finally {
      await save(original)
      if (browser) await browser.eval("localStorage.removeItem('rw-v1-appearance-preview')")
    }
  }, 20_000)

  test('Study renders larger raises in a darker shade', async () => {
    const { ctx, cdp: browser } = getWorkbench()
    if (!browser) {
      console.warn('No headless Chrome/Edge executable found. Skipping Study raise color check.')
      return
    }
    await browser.navigate(`${ctx.baseUrl}/study/strategy?gametype=Cash6mGeneral_6mNL50R50&depth=100&preflop_actions=F-F-F-R2.5-F-C&board=AsKd7c&flop_actions=B33`)
    const selector = '[data-tst="matrix-action-frequency-RAI"]'
    const raises = `[...document.querySelectorAll('[data-tst^="matrix-action-frequency-R"]')].filter(el => !el.matches('${selector}'))`
    // A cold WASM solve must finish before the legend contains the raise sizes.
    const deadline = Date.now() + 15_000
    while (Date.now() < deadline && await browser.eval(`${raises}.length`) < 2) await sleep(40)
    const shades = await browser.eval<Array<{ size: number; lightness: number; matchesDot: boolean }>>(`(() => {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 1;
      const context = canvas.getContext('2d');
      const lightness = (color) => {
        context.fillStyle = color;
        context.fillRect(0, 0, 1, 1);
        const [red, green, blue] = context.getImageData(0, 0, 1, 1).data;
        return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
      };
      return ${raises}.map(el => {
        const size = Number(el.dataset.tst.slice('matrix-action-frequency-R'.length));
        const textShade = lightness(getComputedStyle(el).color);
        const dotShade = lightness(getComputedStyle(el.parentElement.firstElementChild).backgroundColor);
        return { size, lightness: textShade, matchesDot: textShade === dotShade };
      }).sort((a, b) => a.size - b.size);
    })()`)
    expect(shades.length).toBeGreaterThanOrEqual(2)
    expect(shades.every((shade) => shade.matchesDot)).toBe(true)
    expect(shades[0]!.lightness).toBeGreaterThan(shades.at(-1)!.lightness + 20)
  }, 25_000)

  test('Study keeps every hand combo reachable in a bounded scrollable inspector', async () => {
    const { ctx, cdp: browser } = getWorkbench()
    if (!browser) {
      console.warn('No headless Chrome/Edge executable found. Skipping Study hand list check.')
      return
    }
    await browser.setViewport(1440, 900)
    const selector = '[data-tst="study-hand-list"]'
    const rowSelector = '[data-tst="study-combo-row"]'
    const countSelector = '[data-tst="study-hand-list-count"]'
    const inspectList = () => browser.eval<{
      count: number
      mounted: number
      height: number
      scrollTop: number
      maxScroll: number
      fillsPanel: boolean
    }>(`(() => {
      const list = document.querySelector('${selector}');
      const section = list.closest('[data-tst="study-section-hands"]');
      return {
        count: Number(list.dataset.comboCount),
        mounted: list.querySelectorAll('${rowSelector}').length,
        height: list.clientHeight,
        scrollTop: list.scrollTop,
        maxScroll: list.scrollHeight - list.clientHeight,
        fillsPanel: Math.abs(list.getBoundingClientRect().bottom - section.getBoundingClientRect().bottom) < 2,
      };
    })()`)
    const waitForList = async (condition: string) => {
      const deadline = Date.now() + 5000
      while (Date.now() < deadline) {
        if (await browser.eval(`(() => {
          const list = document.querySelector('${selector}');
          return Boolean(list && (${condition}));
        })()`)) return
        await sleep(25)
      }
      throw new Error('Study hand list condition timed out: ' + condition)
    }
    const assertRow = async (index: number, total: number, combo: string) => {
      const row = `${selector} ${rowSelector}[data-combo-index="${index}"]`
      await waitForList(`Boolean(list.querySelector('${rowSelector}[data-combo-index="${index}"]'))`)
      expect(await browser.eval(`(() => {
        const row = document.querySelector('${row}');
        const bounds = row.getBoundingClientRect();
        const viewport = row.closest('${selector}').getBoundingClientRect();
        const cards = [...row.querySelectorAll('.rw-card-mini')].map(el =>
          el.firstElementChild.textContent + el.dataset.suit);
        return {
          combo: cards.join(''),
          position: row.getAttribute('aria-posinset'),
          size: row.getAttribute('aria-setsize'),
          visible: bounds.bottom > viewport.top && bounds.top < viewport.bottom,
        };
      })()`)).toEqual({ combo, position: String(index + 1), size: String(total), visible: true })
    }
    const assertBoundedList = async (total: number) => {
      const viewport = await inspectList()
      expect(viewport).toMatchObject({ count: total, fillsPanel: true })
      expect(viewport.mounted).toBeGreaterThan(0)
      expect(viewport.mounted).toBeLessThanOrEqual(Math.ceil(viewport.height / 44) + 10)
      expect(viewport.mounted).toBeLessThan(total / 4)
      expect(viewport.maxScroll).toBeGreaterThan(0)
      return viewport
    }
    const { board, gametype, depth, preflopActions, combos } = ctx.denseStudySpot
    const url = new URL('/study/strategy', ctx.baseUrl)
    url.search = new URLSearchParams({ gametype, depth, board, preflop_actions: preflopActions }).toString()
    const denseList = `Number(list.dataset.comboCount) === ${combos.length}`
    await browser.navigate(url.href)
    await waitForList(denseList)
    expect(combos).toHaveLength(1176)
    expect(await browser.eval(`document.querySelector('${countSelector}').textContent.trim()`)).toBe('显示 1176 个组合')
    expect((await assertBoundedList(combos.length)).scrollTop).toBe(0)
    await assertRow(0, combos.length, combos[0]!.combo)
    await browser.eval(`(() => {
      const list = document.querySelector('${selector}');
      list.scrollTop = (list.scrollHeight - list.clientHeight) / 2;
    })()`)
    const middle = Math.floor(combos.length / 2)
    await assertRow(middle, combos.length, combos[middle]!.combo)
    const middleTop = (await assertBoundedList(combos.length)).scrollTop
    await browser.clickSelector('[data-tst="matrix-display-ranges"]')
    expect((await inspectList()).scrollTop).toBe(middleTop)
    await browser.clickSelector('[data-tst="matrix-display-strategy"]')
    expect((await inspectList()).scrollTop).toBe(middleTop)

    const scrollListToEnd = async () => {
      await browser.eval(`document.querySelector('${selector}').focus()`)
      for (const type of ['keyDown', 'keyUp']) {
        await browser.send('Input.dispatchKeyEvent', { type, key: 'End', code: 'End', windowsVirtualKeyCode: 35 })
      }
      await waitForList('Math.abs(list.scrollHeight - list.clientHeight - list.scrollTop) < 2')
      await assertRow(combos.length - 1, combos.length, combos.at(-1)!.combo)
      const viewport = await assertBoundedList(combos.length)
      expect(Math.abs(viewport.scrollTop - viewport.maxScroll)).toBeLessThan(2)
    }
    await scrollListToEnd()
    await browser.setViewport(390, 844)
    await assertNoOverflow(browser, 'Study virtual hand list @390x844')
    await scrollListToEnd()
    await browser.setViewport(1440, 900)

    await browser.clickSelector('[data-tst="board_picker_opener"]')
    await browser.clickSelector('[data-tst="board-picker-slot-0"]')
    await browser.clickSelector('[data-tst="board-picker-card-Ts"]')
    await browser.clickSelector('[data-tst="board-picker-apply"]')
    const originalCount = DEFAULT_OFFLINE_SPOT.combos.length
    await waitForList(`Number(list.dataset.comboCount) === ${originalCount} && list.scrollTop === 0`)
    await assertRow(0, originalCount, DEFAULT_OFFLINE_SPOT.combos[0]!.combo)

    const hand = '.rw-matrix-cell[data-hand="AKo"]'
    const scope = '[data-tst="study-section-hands"] [data-tst="study-hand-list-scope"]'
    const allCategories = '[data-tst="study-all-made-categories"]'
    const selectedCombos = DEFAULT_OFFLINE_SPOT.combos.filter((combo) => combo.hand === 'AKo')
    const pickTrips = () => browser.eval(`[...document.querySelector('${allCategories}').parentElement.querySelectorAll('button')]
      .find(button => button.textContent.trim() === '三条').click()`)
    const listContent = () => browser.eval<string>(`document.querySelector('${selector}').textContent`)
    await browser.clickSelector(hand)
    expect(await browser.eval(`document.querySelector('${scope}').textContent.trim()`)).toBe('查看范围组合')
    await assertRow(0, selectedCombos.length, selectedCombos[0]!.combo)
    await pickTrips()
    await waitForList('Number(list.dataset.comboCount) === 0')
    expect(await listContent()).toContain('没有符合筛选条件的组合')
    expect(await browser.eval(`document.querySelector('${hand}').getAttribute('aria-pressed')`)).toBe('true')

    await browser.clickSelector(scope)
    expect(await browser.eval(`document.querySelector('${scope}').textContent.trim()`)).toBe('仅看 AKo')
    expect((await inspectList()).count).toBe(DEFAULT_OFFLINE_SPOT.combos.filter((combo) => combo.handCategory === '三条').length)
    await browser.clickSelector(allCategories)
    expect((await inspectList()).count).toBe(originalCount)
    await browser.clickSelector(scope)
    await assertRow(0, selectedCombos.length, selectedCombos[0]!.combo)

    try {
      await browser.eval(`document.cookie = 'rw_locale=en; Path=/'`)
      await browser.navigate(url.href)
      await waitForList(denseList)
      expect(await browser.eval(`document.querySelector('${countSelector}').textContent.trim()`)).toBe('Showing 1176 combinations')
      expect(await browser.eval(`document.querySelector('${selector}').getAttribute('aria-label')`)).toBe('Hand combinations')
      await scrollListToEnd()
    } finally {
      await browser.eval(`document.cookie = 'rw_locale=zh; Path=/'`)
    }
  }, 30_000)

  test('Study orders matrix cards and keeps display controls open', async () => {
    const { ctx, cdp: browser } = getWorkbench()
    if (!browser) {
      console.warn('No headless Chrome/Edge executable found. Skipping Study matrix display check.')
      return
    }
    const display = '[data-tst="study-matrix-display"]'
    const filters = '[data-tst="study-section-filters"]'
    const nodelock = '[data-tst="study-inline-nodelock"]'
    const custom = '[data-tst="study-range-settings-dialog"]'
    const placement = `(() => {
      const matrix = document.querySelector('.rw-study-matrix-body .rw-matrix-13x13').getBoundingClientRect();
      const display = document.querySelector('${display}').getBoundingClientRect();
      const filters = document.querySelector('${filters}').getBoundingClientRect();
      if (display.bottom > filters.top || Math.abs(display.left - filters.left) > 1) return 'separate';
      if (display.left >= matrix.right && Math.abs(display.top - matrix.top) <= 1) return 'right';
      if (display.top >= matrix.bottom) return 'below';
      return 'overlap';
    })()`
    const labelCount = `document.querySelectorAll('.rw-study-matrix-body [data-hand] > :is(span, small)').length`
    await browser.setViewport(390, 844)
    await browser.navigate(`${ctx.baseUrl}/practice/play`)
    await browser.eval(`localStorage.setItem('riverbench.study-solver-settings.v1', JSON.stringify({ flop: { cache: 'only' } }))`)
    await browser.navigate(`${ctx.baseUrl}/study/strategy`)
    const solver = '[data-tst="study-solver-settings-dialog"]'
    expect(await browser.eval(`document.querySelector('${custom}, ${solver}')`)).toBeNull()
    expect(await browser.eval(`document.querySelector('[data-tst="study-matrix-compact"]')`)).toBeNull()
    expect(await browser.eval(labelCount)).toBe(0)
    expect(await browser.eval(placement)).toBe('below')
    await browser.setViewport(1440, 900)
    await sleep(80)
    expect(await browser.eval(labelCount)).toBe(338)
    expect(await browser.eval(placement)).toBe('right')
    expect(await browser.eval(`document.querySelector('${display}').getAttribute('aria-label')`)).toBe('显示内容')
    expect(await browser.eval(`[...document.querySelectorAll('${display} button')].map(button => button.textContent.trim())`)).toEqual(['策略', '范围', 'EV', 'EQ', 'EQR'])
    const search = 'input[aria-label="搜索矩阵手牌"]'
    const searchPlacement = `(() => {
      const card = document.querySelector('${filters}');
      const summary = card.querySelector(':scope > summary');
      const input = card.querySelector('${search}');
      if (!input || summary?.textContent.trim() !== '手牌筛选') return false;
      const bounds = input.getBoundingClientRect();
      return bounds.top >= summary.getBoundingClientRect().bottom
        && bounds.bottom <= input.nextElementSibling.getBoundingClientRect().top;
    })()`
    expect(await browser.eval(searchPlacement)).toBe(true)
    const cardOrder = `(() => {
      const controls = document.querySelector('.rw-study-matrix-controls');
      return [...controls.children].map(card => card.dataset.tst);
    })()`
    const expectedOrder = ['study-matrix-display', 'study-section-filters', 'study-inline-nodelock']
    expect(await browser.eval(cardOrder)).toEqual(expectedOrder)
    expect(await browser.eval(`document.querySelector('${display} > summary')`)).toBeNull()
    const expanded = `[document.querySelector('${filters}').open, document.querySelector('${nodelock}').open]`
    expect(await browser.eval(expanded)).toEqual([true, true])
    const filterHeight = `document.querySelector('${filters}').getBoundingClientRect().height`
    const expandedFilterHeight = await browser.eval<number>(filterHeight)
    await browser.clickSelector(`${filters} > summary`)
    expect(await browser.eval(expanded)).toEqual([false, true])
    expect(await browser.eval<number>(filterHeight)).toBeLessThan(expandedFilterHeight)
    await browser.clickSelector(`${display} [data-tst="matrix-display-ranges"]`)
    expect(await browser.eval(expanded)).toEqual([false, true])
    await browser.clickSelector(`${display} [data-tst="matrix-display-strategy"]`)
    await browser.clickSelector(`${nodelock} > summary`)
    expect(await browser.eval(expanded)).toEqual([false, false])
    await browser.clickSelector(`${filters} > summary`)
    expect(await browser.eval(expanded)).toEqual([true, false])
    await browser.clickSelector(`${nodelock} > summary`)
    expect(await browser.eval(expanded)).toEqual([true, true])
    const customOpen = `Boolean(document.querySelector('dialog${custom}[open]'))`
    expect(await browser.eval(customOpen)).toBe(false)
    await openStudyRangeSettings(browser)
    expect(await browser.eval(customOpen)).toBe(true)
    expect(await browser.eval(`document.querySelector('${solver}')`)).toBeNull()
    expect(await browser.eval(`(() => {
      const dialog = document.querySelector('${custom}');
      return [getComputedStyle(dialog).transitionProperty, getComputedStyle(dialog, '::backdrop').backdropFilter];
    })()`)).toEqual(['none', 'none'])
    expect(await browser.eval(`document.activeElement.dataset.tst`)).toBe('study-range-settings-close')
    await browser.clickSelector('[data-tst="study-range-settings-close"]')
    expect(await browser.eval(customOpen)).toBe(false)
    expect(await browser.eval(`document.activeElement.dataset.tst`)).toBe('study-range-settings-open')
    expect(await browser.eval(`document.querySelector('[aria-label="Study Views"]')`)).toBeNull()

    const setSearch = (query: string) => browser.eval(`(() => {
      const input = document.querySelector('${search}');
      input.value = ${JSON.stringify(query)};
      input.dispatchEvent(new Event('input', { bubbles: true }));
    })()`)
    const opacity = `document.querySelector('.rw-matrix-cell[data-hand="33"]').style.opacity`
    const initialOpacity = await browser.eval(opacity)
    await setSearch('AK')
    expect(await browser.eval(opacity)).toBe('0.22')
    await setSearch('')
    expect(await browser.eval(opacity)).toBe(initialOpacity)

    const cell = DEFAULT_OFFLINE_SPOT.matrix['33']!
    const value = `document.querySelector('.rw-matrix-cell[data-hand="33"] small').textContent`
    const activeLabels = `[...document.querySelectorAll('${display} button[aria-pressed="true"]')].map(button => button.textContent)`
    const strategy_view = `new URLSearchParams(location.search).get('strategy_view')`
    expect(await browser.eval(activeLabels)).toEqual(['策略'])
    expect(await browser.eval(value)).toBe(`+${cell.ev.toFixed(1)}`)
    const displays = [
      ['ranges', '范围', `${(cell.reach * 100).toFixed(0)}%`],
      ['ev', 'EV', cell.ev.toFixed(2)],
      ['eq', 'EQ', `${(cell.eq * 100).toFixed(0)}%`],
      ['eqr', 'EQR', `${(cell.eqr * 100).toFixed(0)}%`],
    ]
    for (const [id, label, expected] of displays) {
      await browser.clickSelector(`${display} [data-tst="matrix-display-${id}"]`)
      expect(await browser.eval(activeLabels)).toEqual([label])
      expect(await browser.eval(value)).toBe(expected)
      expect(await browser.eval(strategy_view)).toBe(id === 'ranges' ? 'ranges' : 'strategy')
    }
    await browser.clickSelector(`${display} [data-tst="matrix-display-strategy"]`)
    expect(await browser.eval(value)).toBe(`+${cell.ev.toFixed(1)}`)
    const handCell = '.rw-matrix-cell[data-hand="33"]'
    const background = `document.querySelector('${handCell}').style.background`
    const originalBackground = await browser.eval(background)
    expect(await browser.eval(labelCount)).toBe(338)
    const gridSelector = '.rw-study-matrix-body .rw-matrix-13x13'
    await browser.eval(`document.querySelector('${gridSelector}').style.width = '310px'`)
    await sleep(80)
    expect(await browser.eval(labelCount)).toBe(0)
    expect(await browser.eval(background)).toBe(originalBackground)
    expect(await browser.eval(`document.querySelector('${handCell}').getAttribute('aria-label')`)).toContain('33')
    await browser.clickSelector(handCell)
    expect(await browser.eval(`document.querySelector('${handCell}').getAttribute('aria-pressed')`)).toBe('true')
    await browser.clickSelector(handCell)
    await browser.eval(`document.querySelector('${gridSelector}').style.width = ''`)
    await sleep(80)
    expect(await browser.eval(labelCount)).toBe(338)
    await browser.setViewport(390, 844)
    expect(await browser.eval(labelCount)).toBe(0)
    expect(await browser.eval(placement)).toBe('below')
    expect(await browser.eval(searchPlacement)).toBe(true)
    expect(await browser.eval(cardOrder)).toEqual(expectedOrder)
    await assertNoOverflow(browser, 'Study display controls @390x844')
    await browser.setViewport(1440, 900)
    expect(await browser.eval(labelCount)).toBe(338)
    await browser.navigate(`${ctx.baseUrl}/study/ranges`)
    const rangesDeadline = Date.now() + 2_000
    while (Date.now() < rangesDeadline && await browser.eval(labelCount) !== 338) await sleep(40)
    expect(await browser.eval(activeLabels)).toEqual(['范围'])
    expect(await browser.eval(value)).toBe(`${(cell.reach * 100).toFixed(0)}%`)
    try {
      await configureStudySolver(browser, { 'flop-algorithm': 'full-cfr-plus', 'flop-cache': 'only' })
      expect(await browser.eval(cardOrder)).toEqual(expectedOrder)
      await openStudyRangeSettings(browser)
      expect(await browser.eval(`document.querySelector('${custom} [data-tst="cfr_solve_btn"]').disabled`)).toBe(true)
      expect(await browser.eval(`document.getElementById('study-range-settings-reason').textContent`)).toContain('缓存')
      expect(await browser.eval(`Boolean(document.querySelector('${studyRangeInput}:enabled'))`)).toBe(true)
      await configureStudySolver(browser, { 'flop-algorithm': 'full-cfr', 'flop-cache': 'prefer' })
      expect(await browser.eval(customOpen)).toBe(false)
    } finally {
      await browser.eval(`localStorage.removeItem('riverbench.study-solver-settings.v1')`)
    }
    await browser.navigate(`${ctx.baseUrl}/study/strategy?gametype=Cash6mGeneral_6mNL25R25&depth=30&preflop_actions=C-C-R2.5&history_spot=3`)
    expect(await browser.eval(cardOrder)).toEqual(expectedOrder)
    await openStudyRangeSettings(browser)
    await browser.clickSelector(studyRangeTile('preflop', 'BTN'))
    expect(await browser.eval(`Boolean(document.querySelector('${studyRangeInput}[data-seat="BTN"]:enabled'))`)).toBe(true)
    await browser.navigate(`${ctx.baseUrl}/study/strategy?gametype=Cash6mGeneral_6mNL25R25&depth=30&preflop_actions=F-F-F-R2.5-F`)
    await openStudyRangeSettings(browser)
    await browser.clickSelector(studyRangeTile('preflop', 'BB'))
    expect(await browser.eval(`document.querySelector('[data-tst="study-range-preview-source"]').textContent`)).toContain('默认范围')
    const premiumClasses = ['AA', 'AKs', 'AKo', 'KK', 'QQ']
    const premiumWeights = () => browser.eval<number[]>(`${JSON.stringify(premiumClasses)}.map(hand =>
      Number(document.querySelector('[data-preview-hand="' + hand + '"]').dataset.rangeWeight))`)
    expect(await premiumWeights()).toEqual([1, 1, 1, 1, 1])
    expect(await browser.eval<number>(`Number(document.querySelector('[data-preview-hand="72o"]').dataset.rangeWeight)`)).toBe(0)
    expect(await browser.eval(`[...document.querySelectorAll('[data-tst="study-range-street"]')]
      .map(row => [row.dataset.street, row.querySelectorAll('button canvas').length])`))
      .toEqual([['preflop', 6]])
    const rangeTabs = '[data-tst="study-range-overview"] [role="tab"]'
    expect(await browser.eval(`[...document.querySelectorAll('${rangeTabs}')].map(tab => tab.textContent.trim())`))
      .toEqual(['翻前', '翻牌', '转牌', '河牌'])
    await setStudyStreetRange(browser, 'preflop', 'BTN', 'AA')
    await setStudyStreetRange(browser, 'flop', 'BTN', 'AKs:0.5', false)
    expect(await browser.eval(`document.activeElement.matches('${studyRangeInput}')`)).toBe(true)
    await browser.clickSelector('[data-tst="study-range-save"]')
    expect(await browser.eval(`document.querySelectorAll('[data-tst="study-range-tile"][aria-current="true"]').length`)).toBe(0)
    expect(await browser.eval(`document.querySelector('[data-tst="study-range-tile"][aria-pressed="true"]').dataset.street`)).toBe('flop')
    await selectStudyRangeStreet(browser, 'preflop')
    expect(await browser.eval(`document.querySelector('[data-tst="study-range-tile"][aria-current="true"]').dataset.seat`)).toBe('BB')
    expect(await browser.eval(`document.querySelector('${studyRangeInput}').value`)).toBe('AA')
    await browser.eval(`document.querySelector('#study-range-tab-preflop').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }))`)
    expect(await browser.eval(`document.activeElement.id`)).toBe('study-range-tab-flop')
    expect(await browser.eval(`document.querySelector('${studyRangeInput}').value`)).toBe('AKs:0.5')
    await browser.setViewport(390, 844)
    expect(await browser.eval(`new Set([...document.querySelectorAll('[data-tst="study-range-tile"]')]
      .map(tile => tile.getBoundingClientRect().top)).size`)).toBe(1)
    expect(await browser.eval(`document.querySelector('${custom}').scrollWidth === document.querySelector('${custom}').clientWidth`)).toBe(true)
    await browser.setViewport(1440, 900)

    const solverKey = 'riverbench.study-solver-settings.v1'
    await browser.eval(`localStorage.setItem('${solverKey}', JSON.stringify({flop: {cache: 'only'}}))`)
    try {
      await browser.navigate(`${ctx.baseUrl}/study/strategy?gametype=Cash6mGeneral_6mNL25R25&depth=30&preflop_actions=F-F-F-R2.5-F-C&board=Ts7h3s`)
      await openStudyRangeSettings(browser)
      await browser.clickSelector(studyRangeTile('flop', 'BB'))
      expect(await browser.eval(`document.querySelector('[data-tst="study-range-preview-source"]').textContent`)).toContain('Poker Practice')
      expect(await premiumWeights()).toEqual([0, 0, 0, 0, 0])
    } finally {
      await browser.eval(`localStorage.removeItem('${solverKey}')`)
    }
  }, 45_000)

  test('Study keeps unavailable hand filters visible and disabled across streets', async () => {
    const { ctx, cdp: browser } = getWorkbench()
    if (!browser) {
      console.warn('No headless Chrome/Edge executable found. Skipping Study hand filter check.')
      return
    }
    await browser.navigate(`${ctx.baseUrl}/study/strategy`)
    const readFilters = () => browser.eval<Record<string, { disabled: boolean; pressed: boolean; opacity: number }>>(`(() => {
      const buttons = document.querySelectorAll('[data-tst="study-section-filters"] .rw-filter-pill');
      return Object.fromEntries([...buttons].map((button) => {
        const group = button.parentElement.previousElementSibling.textContent.trim();
        return [group + '/' + button.textContent.trim(), {
          disabled: button.matches(':disabled'),
          pressed: button.getAttribute('aria-pressed') === 'true',
          opacity: Number(getComputedStyle(button).opacity),
        }];
      }));
    })()`)
    const made = '成牌类别筛选/'
    const draw = '听牌类别筛选/'
    const suit = '花色阻断筛选/'
    const flop = await readFilters()
    expect(flop[made + '起手牌'].disabled).toBe(true)
    expect(flop[made + '起手牌'].opacity).toBeLessThanOrEqual(0.3)
    expect(flop[made + '三条'].disabled).toBe(false)
    expect(flop[made + '三条'].opacity).toBe(1)
    expect(flop[draw + '同花'].disabled).toBe(false)
    const clickFilter = (label: string) => browser.eval(`[...document.querySelectorAll('[data-tst="study-section-filters"] button')].find((button) => button.textContent.trim() === ${JSON.stringify(label)}).click()`)
    await clickFilter('起手牌')
    expect((await readFilters())[made + '起手牌'].pressed).toBe(false)
    await clickFilter('三条')
    expect((await readFilters())[made + '三条'].pressed).toBe(true)

    await browser.navigate(`${ctx.baseUrl}/study/strategy?gametype=Cash6mGeneral_6mNL50R50&depth=100&board=&preflop_actions=R2.5-F-F-F-F&history_spot=5`)
    const deadline = Date.now() + 5_000
    let preflop = await readFilters()
    while ((!preflop[made + '起手牌'] || preflop[made + '起手牌'].disabled) && Date.now() < deadline) {
      await sleep(40)
      preflop = await readFilters()
    }
    expect(Object.keys(preflop)).toEqual(Object.keys(flop))
    expect(preflop[made + '起手牌'].disabled).toBe(false)
    expect(preflop[made + '三条']).toMatchObject({ disabled: true, pressed: false })
    expect(preflop[draw + '同花'].disabled).toBe(true)
    expect(preflop[suit + '♠ 黑桃'].disabled).toBe(false)
  }, 20_000)

  test('Study edits and applies nodelock frequencies beside the Hold’em matrix', async () => {
    const { ctx, cdp: browser } = getWorkbench()
    if (!browser) {
      console.warn('No headless Chrome/Edge executable found. Skipping Study inline lock check.')
      return
    }
    await browser.setViewport(1440, 900)
    await browser.navigate(`${ctx.baseUrl}/study/strategy`)
    const panel = '[data-tst="study-inline-nodelock"]'
    const sliders = `${panel} input[type="range"]`
    const rangeValues = () => browser.eval<string[]>(`[...document.querySelectorAll('${sliders}')].map(input => input.value)`)
    expect(await browser.eval(`Boolean(document.querySelector('.rw-study-matrix-controls ${panel}'))`)).toBe(true)
    expect(await rangeValues()).toEqual([])
    await browser.clickSelector('.rw-matrix-cell[data-hand="33"]')
    const initialValues = await rangeValues()
    expect(initialValues).toHaveLength(DEFAULT_OFFLINE_SPOT.actions.length)
    expect(await browser.eval(`Boolean(document.querySelector('dialog[open]'))`)).toBe(false)
    const edit = () => browser.eval(`(() => {
      for (const input of document.querySelectorAll('${sliders}')) {
        input.value = input.dataset.tst.endsWith('-B75') ? '100' : '0';
        input.dispatchEvent(new Event('input', { bubbles: true }));
      }
    })()`)
    await edit()
    expect(await rangeValues()).toEqual(['0', '0', '100'])
    await browser.clickSelector(`${panel} > summary`)
    expect(await browser.eval(`document.querySelector('${panel}').open`)).toBe(false)
    await browser.clickSelector(`${panel} > summary`)
    expect(await rangeValues()).toEqual(['0', '0', '100'])
    await browser.clickSelector('.rw-matrix-cell[data-hand="AKs"]')
    await browser.clickSelector('.rw-matrix-cell[data-hand="33"]')
    expect(await rangeValues()).toEqual(initialValues)
    await edit()
    await browser.clickSelector(`${panel} [data-tst="study-apply-nodelock"]`)
    const frequency = `document.querySelector('[data-tst="matrix-action-frequency-B75"]')?.textContent`
    const deadline = Date.now() + 8_000
    while (Date.now() < deadline && await browser.eval(frequency) !== '100.0%') await sleep(40)
    expect(await browser.eval(frequency)).toBe('100.0%')
    expect(await browser.eval(`(() => {
      const cell = document.querySelector('.rw-matrix-cell[data-hand="33"]');
      return cell.getAttribute('aria-label') ?? cell.textContent;
    })()`)).toContain('🔒')
    await browser.clickSelector(`${panel} [data-tst="study-remove-nodelock"]`)
    await browser.waitForIdle()
    expect(await rangeValues()).toEqual(initialValues)
  }, 20_000)
})
