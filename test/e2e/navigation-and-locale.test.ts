import { describe, expect, test } from 'bun:test'
import { SAMPLE_POKERSTARS_HAND } from '../fixtures/sample-hand-history.ts'
import { sleep, launchBrowserAndConnect } from './support/chromium.ts'
import { readNavGeometry } from './support/layout.ts'
import { setupWorkbenchBrowser } from './support/workbench.ts'

describe('Workspace navigation and language', () => {
  const getWorkbench = setupWorkbenchBrowser()

  test('Study hover links to strategy and the Reports route opens flop aggregates', async () => {
    const { ctx, cdp: browser } = getWorkbench()
    if (!browser) {
      console.warn('No headless Chrome/Edge executable found. Skipping Study navigation check.')
      return
    }
    await browser.setViewport(1440, 900)
    await browser.navigate(ctx.baseUrl)
    await browser.hoverSelector('[data-tst="study-menu-opener"]')
    const menu = '.rw-megamenu-panel[data-pane="study"]'
    expect((await readNavGeometry(browser)).megaVisible).toBe(true)
    expect(await browser.eval(`Array.from(document.querySelectorAll('${menu} .rw-megamenu-tile'), tile => tile.getAttribute('href'))`))
      .toEqual(['/study/strategy'])

    await browser.clickSelector(`${menu} [data-tst="study-menu-link-StudySolutions"]`)
    expect(await browser.eval('location.pathname')).toBe('/study/strategy')
    expect(await browser.eval('Boolean(document.querySelector(".rw-matrix-13x13"))')).toBe(true)
    expect(await browser.eval('Boolean(document.querySelector("#study-data-overview"))')).toBe(true)
    expect(await browser.eval('Boolean(document.querySelector("#study-data-reports"))')).toBe(false)

    await browser.clickSelector('[data-tst="tab_reports"]')
    expect(await browser.eval('new URLSearchParams(location.search).get("data_tab")')).toBe('reports')
    expect(await browser.eval('Boolean(document.querySelector("#study-data-reports [data-tst=study-report-filters]"))')).toBe(true)

    const reportQuery = 'gametype=Cash6mGeneral_6mNL50R50&depth=100&preflop_actions=F-F-F-R2.5-F-C&board=AsKd7c'
    await browser.navigate(`${ctx.baseUrl}/study/reports?${reportQuery}`)
    const boards = '#study-data-reports button[aria-label^="打开翻牌 "]'
    const deadline = Date.now() + 5000
    while (Date.now() < deadline && await browser.eval(`document.querySelectorAll('${boards}').length`) !== 3) {
      await sleep(30)
    }
    expect(await browser.eval('location.pathname')).toBe('/study/reports')
    expect(await browser.eval('document.querySelector("[data-tst=tab_reports]").getAttribute("aria-selected")')).toBe('true')
    expect(await browser.eval(`Array.from(document.querySelectorAll('${boards}'), button => button.getAttribute('aria-label')).sort()`))
      .toEqual(['打开翻牌 AsKd7c', '打开翻牌 QhJd9s', '打开翻牌 Ts7h3s'])
  }, 15_000)

  test('Practice navigation, landing page and guide follow the selected language after navigation and reload', async () => {
    const { ctx, cdp: browser } = getWorkbench()
    if (!browser) return

    const panel = '.rw-megamenu-panel[data-pane="practice"]'
    const guideLink = `${panel} a[href="/practice/guide"]`
    const guideArticle = '[data-guide-group="practice"]:not([hidden])'
    const guideHeading = `${guideArticle} h1`
    const hasChinese = /\p{Script=Han}/u
    const waitFor = async (expression: string) => {
      const deadline = Date.now() + 5_000
      while (Date.now() < deadline) {
        if (await browser.eval(expression)) return
        await sleep(25)
      }
      throw new Error(`Localized Practice page did not finish updating: ${expression}`)
    }
    await browser.setViewport(1440, 900)
    try {
      for (const { locale, lang, hubTitle, guideTitle } of [
        { locale: 'en', lang: 'en', hubTitle: 'Practice', guideTitle: 'Practice Guide' },
        { locale: 'zh', lang: 'zh-CN', hubTitle: '站内练习', guideTitle: '训练指南' },
      ]) {
        await browser.navigate(`${ctx.baseUrl}/user/lang`)
        await browser.clickSelector(`[data-tst="language-card-${locale}"]`)
        expect(await browser.eval('document.documentElement.lang')).toBe(lang)
        expect(await browser.eval('document.documentElement.dataset.locale')).toBe(locale)
        expect(await browser.eval('localStorage.getItem("rwb:locale")')).toBe(locale)

        await browser.hoverSelector('[data-tst="practice-menu-opener"]')
        const subtitles = await browser.eval<string[]>(`Array.from(document.querySelectorAll('${panel} .rw-megamenu-sub'), node => node.textContent.trim())`)
        expect(subtitles).toHaveLength(4)
        expect(subtitles.every((text) => text.length > 2 && hasChinese.test(text) === (locale === 'zh'))).toBe(true)
        if (locale === 'zh') {
          expect(subtitles).toEqual(['与 GTO 对手练习', '编辑、保存并评价范围', '回顾对局集、手牌和逐步决策', '查看整体练习表现'])
        }
        expect(await browser.eval(`document.querySelector('${guideLink}').textContent.trim()`)).toBe(guideTitle)

        await browser.clickSelector(guideLink)
        await waitFor(`location.pathname === '/practice/guide' && !!document.querySelector('${guideHeading}')`)
        expect(await browser.eval(`document.querySelector('${guideHeading}').textContent.trim()`)).toBe(guideTitle)
        expect(await browser.eval('document.title')).toBe(`${guideTitle} - RiverBench`)
        const guideCopy = await browser.eval<string>(`document.querySelector('${guideArticle}').innerText`)
        expect(guideCopy.length).toBeGreaterThan(300)
        if (locale === 'en') expect(guideCopy).not.toMatch(hasChinese)
        expect(await browser.eval(`Boolean(document.querySelector('${guideArticle} .rw-guide-back'))`)).toBe(false)

        await browser.navigate(`${ctx.baseUrl}/practice/play`)
        for (let visit = 0; visit < 2; visit++) {
          expect(await browser.eval('document.documentElement.lang')).toBe(lang)
          expect(await browser.eval('document.querySelector("#practice h1").textContent.trim()')).toBe(hubTitle)
          const cards = await browser.eval<string[]>(`Array.from(document.querySelectorAll('[data-tst^="practice_dashboard_link_"]'), node => node.innerText.trim())`)
          expect(cards).toHaveLength(4)
          expect(cards.every((text) => text.length > 2 && hasChinese.test(text) === (locale === 'zh'))).toBe(true)
          expect(cards.join(' ')).toContain('GTO')
          if (visit === 0) {
            const openedAt = await browser.eval<number>('performance.timeOrigin')
            const staleLocale = locale === 'en' ? 'zh' : 'en'
            await browser.eval(`localStorage.setItem('rwb:locale', ${JSON.stringify(staleLocale)})`)
            await browser.send('Page.reload')
            await waitFor(`performance.timeOrigin !== ${openedAt} && localStorage.getItem('rwb:locale') === ${JSON.stringify(locale)} && !!document.querySelector('#practice h1')`)
          }
        }

        for (const [route, selector, chinese, english] of [
          ['/practice/range-builder', '#practice h1', '范围构建', 'Range Builder'],
          ['/practice/sessions', '#practice h1', '对局集', 'Sessions'],
          ['/practice/stats', '#practice h1', '练习统计', 'Practice stats'],
          ['/study/custom', '[data-tst="study-solver-settings-open"]', '求解算法设置', 'Solver algorithm settings'],
          ['/analyze/uploads', '#analyze h1', '上传与分析记录', 'Hand history uploads'],
          ['/analyze/reports', '#analyze h1', '分析报告 · 结果 / 统计 / GTO 报告', 'Analysis reports · Results / Statistics / GTO reports'],
        ]) {
          await browser.navigate(`${ctx.baseUrl}${route}`)
          expect(await browser.eval('document.documentElement.lang')).toBe(lang)
          const label = await browser.eval(`document.querySelector(${JSON.stringify(selector)})?.textContent.trim()`)
          expect(label).toBe(locale === 'zh' ? chinese : english)
        }

        await browser.navigate(`${ctx.baseUrl}/practice/hands`)
        const { id, sessionId } = ctx.practiceHand
        const row = `tr[data-hand-id="${id}"]`
        const idCell = `${row} [data-tst="practice-hand-id"]`
        await waitFor(`Boolean(document.querySelector('${idCell}'))`)
        expect(await browser.eval(`document.querySelector('[data-tst="practice-hand-id-header"]').textContent.trim()`))
          .toBe(locale === 'zh' ? '对局 ID' : 'Hand ID')
        expect(Number.isSafeInteger(id)).toBe(true)
        expect(await browser.eval(`document.querySelector('${idCell}').textContent.trim()`)).toBe(String(id))
        expect(await browser.eval(`document.querySelector('${row} [data-tst^="hand_row_session_link_"]').getAttribute('href')`))
          .toBe(`/practice/sessions/${sessionId}?handId=${id}`)

        await browser.navigate(`${ctx.baseUrl}/study/custom`)
        await browser.clickSelector('[data-tst="study-solver-settings-open"]')
        const solverDialog = '[data-tst="study-solver-settings-dialog"][open]'
        expect(await browser.eval(`document.querySelector('${solverDialog} h2')?.textContent.trim()`))
          .toBe(locale === 'zh' ? '求解算法设置' : 'Solver algorithm settings')
        await browser.clickSelector('[data-tst="study-solver-settings-cancel"]')
        expect(await browser.eval(`!!document.querySelector('${solverDialog}')`)).toBe(false)
      }
    } finally {
      await browser.navigate(`${ctx.baseUrl}/user/lang`)
      await browser.clickSelector('[data-tst="language-card-zh"]')
    }
  }, 30_000)

  test('Study matrix filters, node locking, range export, and solver views follow the interface language', async () => {
    const { ctx, cdp: browser } = getWorkbench()
    if (!browser) return

    const display = '[data-tst="study-matrix-display"]'
    const filters = '[data-tst="study-section-filters"]'
    const nodelock = '[data-tst="study-inline-nodelock"]'
    const hand = '.rw-study-matrix-body .rw-matrix-cell[data-hand="33"]'
    let exportedRange: string | undefined
    await browser.setViewport(1440, 900)
    try {
      for (const { locale, displayLabel, filterLabel, searchLabel, lockLabel, frequencies, apply, exportLabel, evidenceLabel, customRiver, preflop } of [
        {
          locale: 'zh', displayLabel: '显示内容', filterLabel: '手牌筛选', searchLabel: '搜索矩阵手牌',
          lockLabel: '节点锁定', frequencies: '33 动作频率', apply: '锁定并重算', exportLabel: '导出手牌范围',
          evidenceLabel: '采样依据', customRiver: '自定义河牌', preflop: '翻前',
        },
        {
          locale: 'en', displayLabel: 'Matrix display', filterLabel: 'Hand filters', searchLabel: 'Search matrix hands',
          lockLabel: 'Node locking', frequencies: '33 action frequencies', apply: 'Lock and solve again', exportLabel: 'Export hand range',
          evidenceLabel: 'Sampling evidence', customRiver: 'Custom river', preflop: 'Preflop',
        },
      ]) {
        await browser.navigate(`${ctx.baseUrl}/user/lang`)
        await browser.clickSelector(`[data-tst="language-card-${locale}"]`)
        await browser.navigate(`${ctx.baseUrl}/study/strategy`)

        expect(await browser.eval(`document.querySelector('${display}').getAttribute('aria-label')`)).toBe(displayLabel)
        expect(await browser.eval(`document.querySelector('${filters} > summary').textContent.trim()`)).toBe(filterLabel)
        expect(await browser.eval(`document.querySelector('${nodelock} > summary').textContent.trim()`)).toBe(lockLabel)
        const search = `${filters} input[aria-label="${searchLabel}"]`
        const opacity = `document.querySelector('${hand}').style.opacity`
        const initialOpacity = await browser.eval(opacity)
        const setSearch = (query: string) => browser.eval(`(() => {
          const field = document.querySelector(${JSON.stringify(search)})
          field.value = ${JSON.stringify(query)}
          field.dispatchEvent(new Event('input', { bubbles: true }))
        })()`)
        await setSearch('AK')
        expect(await browser.eval(opacity)).toBe('0.22')
        await setSearch('')
        expect(await browser.eval(opacity)).toBe(initialOpacity)

        await browser.clickSelector(hand)
        expect(await browser.eval(`document.querySelector('${hand}').getAttribute('aria-pressed')`)).toBe('true')
        expect(await browser.eval(`document.querySelector('${nodelock} fieldset').getAttribute('aria-label')`)).toBe(frequencies)
        expect(await browser.eval(`document.querySelector('${nodelock} [data-tst="study-apply-nodelock"]').textContent.trim()`)).toBe(apply)
        await browser.clickSelector('[data-tst="study-export-range"]')
        const dialog = 'dialog[open]'
        expect(await browser.eval(`document.querySelector('${dialog}').getAttribute('aria-label')`)).toBe(exportLabel)
        const range = await browser.eval<string>(`document.querySelector('${dialog} textarea').value`)
        expect(range.length).toBeGreaterThan(0)
        if (exportedRange === undefined) exportedRange = range
        else expect(range).toBe(exportedRange)
        await browser.pressEscape()

        const sampledQuery = 'gametype=Cash6mGeneral_6mNL50R50&depth=100&board=&preflop_actions=R2.5-F-F-C-C&history_spot=5'
        await browser.navigate(`${ctx.baseUrl}/study/strategy?${sampledQuery}`)
        const sampledSummary = '[data-tst="study-sampled-evidence"] > summary'
        const summaryLabel = `document.querySelector('${sampledSummary}')?.textContent.trim()`
        const deadline = Date.now() + 5_000
        while (Date.now() < deadline && !(await browser.eval(summaryLabel))) await sleep(40)
        expect(await browser.eval(summaryLabel)).toBe(`${evidenceLabel} · UTG / BTN / SB / BB`)
        expect(await browser.eval(`document.querySelector('[data-tst="matrix-action-frequency-C"]')?.textContent`)).toBe('25.0%')

        await browser.navigate(`${ctx.baseUrl}/solutions/plo?variant=plo4`)
        expect(await browser.eval(`document.querySelector('[data-tst="plo-custom-board"]')?.textContent.trim()`)).toBe(customRiver)
        expect(await browser.eval(`document.querySelector('[data-tst="plo-preset-pre-utg"]')?.textContent.trim()`)).toBe(`${preflop} · UTG RFI`)
      }
    } finally {
      await browser.navigate(`${ctx.baseUrl}/user/lang`)
      await browser.clickSelector('[data-tst="language-card-zh"]')
    }
  }, 30_000)

  test('browser startup keeps the saved account language with absent or retired locale preferences', async () => {
    const { ctx, browserExe } = getWorkbench()
    if (!browserExe) return

    const credentials = { email: 'fresh-locale@rwb.local', password: 'password123' }
    const register = await fetch(`${ctx.baseUrl}/auth/register/`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...credentials, displayName: 'English account' }),
    })
    expect(register.status).toBe(201)
    const session = register.headers.getSetCookie().find((cookie) => cookie.startsWith('rw_session='))?.split(';')[0]
    expect(session).toBeDefined()

    const saved = await fetch(`${ctx.baseUrl}/accounts/settings/`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: session! },
      body: JSON.stringify({ locale: 'en' }),
    })
    expect(saved.status).toBe(200)
    expect(await saved.json()).toMatchObject({ locale: 'en' })

    const { cdp: fresh, closeBrowser: closeFresh } = await launchBrowserAndConnect(browserExe)
    try {
      await fresh.navigate(`${ctx.baseUrl}/login`)
      expect(await fresh.eval('document.documentElement.lang')).toBe('zh-CN')
      expect(await fresh.eval('document.cookie')).not.toMatch(/(?:^|;\s*)rw_locale=/)
      expect(await fresh.eval('localStorage.getItem("rwb:locale")')).toBeNull()

      const login = await fresh.eval(`(async () => {
        const response = await fetch('/auth/login/', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(${JSON.stringify(credentials)}),
        })
        const body = await response.json()
        return { status: response.status, locale: body.settings?.locale }
      })()`)
      expect(login).toEqual({ status: 200, locale: 'en' })

      const nextDocument = await fresh.eval<string>(`fetch('/practice/play').then(response => response.text())`)
      expect(nextDocument).toMatch(/<html\b[^>]*\blang="en"/)
      expect(nextDocument).toContain('<title>Practice - RiverBench</title>')
      await fresh.navigate(`${ctx.baseUrl}/practice/play`)
      expect(await fresh.eval('document.documentElement.lang')).toBe('en')
      expect(await fresh.eval('document.querySelector("#practice h1").textContent.trim()')).toBe('Practice')

      await fresh.eval(`(() => {
        document.cookie = 'rw_locale=ja; Path=/'
        localStorage.setItem('rwb:locale', 'fr')
      })()`)
      await fresh.navigate(`${ctx.baseUrl}/user/lang`)
      expect(await fresh.eval('document.documentElement.lang')).toBe('en')
      expect(await fresh.eval(`Array.from(document.querySelectorAll('[data-tst^="language-card-"]'), card => card.dataset.tst).sort()`))
        .toEqual(['language-card-en', 'language-card-zh'])
      expect(await fresh.eval(`document.querySelector('[data-tst="language-card-en"]').getAttribute('aria-pressed')`)).toBe('true')
      expect(await fresh.eval(`fetch('/accounts/settings/').then(response => response.json()).then(settings => settings.locale)`)).toBe('en')
    } finally {
      await closeFresh()
    }
  }, 20_000)

  test('Hand replay localizes pot odds and equity while the recorded action advances', async () => {
    const { ctx, cdp: browser } = getWorkbench()
    if (!browser) {
      console.warn('No headless Chrome/Edge executable found. Skipping replay odds check.')
      return
    }

    const upload = await fetch(`${ctx.baseUrl}/hand-history/upload/`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: SAMPLE_POKERSTARS_HAND, filename: 'replay-odds.txt' }),
    })
    expect(upload.status).toBe(201)
    const { hands } = (await upload.json()) as { hands: Array<{ id: string }> }
    try {
      for (const [locale, title, jumpStreet, unknownCards, callAndPot, method] of [
        ['zh', '手牌实录回放', '街道快捷跳转', '1 名对手按随机底牌', '跟注 3 BB · 底池 9 BB', '精确枚举'],
        ['en', 'Hand replay', 'Jump to a street', 'assigned random hole cards', 'Call 3 BB · Pot 9 BB', 'Exact enumeration'],
      ] as const) {
        await browser.setViewport(1440, 900)
        await browser.navigate(`${ctx.baseUrl}/user/lang`)
        await browser.clickSelector(`[data-tst="language-card-${locale}"]`)
        await browser.navigate(`${ctx.baseUrl}/analyze/hands`)
        await browser.clickSelector(`[data-tst="hands-table-row-replay-button-${hands[0]!.id}"]`)
        expect(await browser.eval(`document.querySelector('dialog.rw-drawer[open] h2').textContent`)).toBe(title)
        await browser.eval(`Promise.all([...document.querySelector('dialog.rw-drawer[open]').getAnimations()]
          .filter(animation => animation instanceof CSSTransition).map(animation => animation.finished.catch(() => {})))`)

        const oddsText = () => browser.eval<string>(`document.querySelector('[data-tst="replay-odds"]').textContent`)
        const preflop = await oddsText()
        expect(preflop).toContain(unknownCards)

        await browser.clickSelector(`[aria-label="${jumpStreet}"] button:nth-child(4)`)
        await browser.clickSelector('[data-tst="replay-next-step"]')
        const facingBet = await oddsText()
        expect(facingBet).toContain('25.0%')
        expect(facingBet).toContain(callAndPot)
        expect(facingBet).toContain(unknownCards)

        await browser.clickSelector('[data-tst="replay-next-step"]')
        const settled = await oddsText()
        expect(settled).toContain('100.0%')
        expect(settled).toContain(method)

        await browser.setViewport(390, 844)
        await browser.clickSelector(`[aria-label="${jumpStreet}"] button:first-child`)
        expect(await oddsText()).toBe(preflop)
        expect(await browser.eval<string[]>(`(() => {
          const drawer = document.querySelector('dialog.rw-drawer[open] > div')
          return [drawer, ...drawer.querySelectorAll('div, dl')].filter((el) => el.scrollWidth > el.clientWidth + 1)
            .map((el) => el.className + ' ' + el.scrollWidth + '/' + el.clientWidth)
        })()`)).toEqual([])
        await browser.pressEscape()
      }
    } finally {
      await browser.setViewport(1440, 900)
      await browser.navigate(`${ctx.baseUrl}/user/lang`)
      await browser.clickSelector('[data-tst="language-card-zh"]')
    }
  }, 30_000)

  test('Study and Practice share board selection with duplicate-card protection', async () => {
    const { ctx, cdp: browser } = getWorkbench()
    if (!browser) {
      console.warn('No headless Chrome/Edge executable found. Skipping shared board picker check.')
      return
    }

    await browser.setViewport(1440, 900)
    await browser.navigate(`${ctx.baseUrl}/study/study?board=AsKd7c`)
    await browser.clickSelector('[data-tst="board_picker_opener"]')
    await browser.clickSelector('[data-tst="board-picker-slot-0"]')
    expect(await browser.eval(`document.querySelectorAll('[data-tst="board-picker-deck-grid"] button').length`)).toBe(52)
    expect(await browser.eval(`document.querySelector('[data-tst="board-picker-card-As"]').getAttribute('aria-pressed')`)).toBe('true')
    expect(await browser.eval(`document.querySelector('[data-tst="board-picker-card-Kd"]').disabled`)).toBe(true)
    await browser.clickSelector('[data-tst="board-picker-card-Ah"]')
    expect(await browser.eval(`new URLSearchParams(location.search).get('board')`)).toBe('AsKd7c')
    await browser.clickSelector('[data-tst="board-picker-apply"]')
    expect(await browser.eval(`new URLSearchParams(location.search).get('board')`)).toBe('AhKd7c')

    await browser.navigate(`${ctx.baseUrl}/practice/trainer`)
    await browser.clickSelector('[data-tst="btn_trainer_settings"]')
    await browser.clickSelector('[data-tst="tab_board"]')
    await browser.clickSelector('[data-tst="trainer-board-picker-slot-0"]')
    expect(await browser.eval(`document.querySelectorAll('[data-tst="trainer-board-picker-deck-grid"] button').length`)).toBe(52)
    await browser.clickSelector('[data-tst="trainer-board-picker-card-As"]')
    expect(await browser.eval(`document.querySelector('[data-tst="trainer-board-picker-slot-0"]').textContent`)).toBe('As')
    expect(await browser.eval(`document.querySelector('[data-tst="trainer-board-picker-deck-grid"]')`)).toBeNull()
    await browser.clickSelector('[data-tst="trainer-board-picker-slot-1"]')
    expect(await browser.eval(`document.querySelector('[data-tst="trainer-board-picker-card-As"]').disabled`)).toBe(true)
    await browser.clickSelector('[data-tst="trainer-board-picker-slot-0"]')
    expect(await browser.eval(`document.querySelector('[data-tst="trainer-board-picker-card-As"]').disabled`)).toBe(false)
    expect(await browser.eval(`document.querySelector('[data-tst="trainer-board-picker-card-As"]').getAttribute('aria-pressed')`)).toBe('true')
    await browser.clickSelector('[data-tst="trainer-board-picker-card-Kd"]')
    expect(await browser.eval(`document.querySelector('[data-tst="trainer-board-picker-slot-0"]').textContent`)).toBe('Kd')
  }, 30_000)

  test('Practice inspector keeps its compact strategy matrix read-only', async () => {
    const { ctx, cdp: browser } = getWorkbench()
    if (!browser) {
      console.warn('No headless Chrome/Edge executable found. Skipping shared matrix inspector check.')
      return
    }

    await browser.setViewport(1440, 900)
    await browser.navigate(`${ctx.baseUrl}/practice/trainer`)
    await browser.clickSelector('[data-tst="btn-start-training"]')

    const actions = '[data-tst^="trainer-action-"]'
    const actionDeadline = Date.now() + 10_000
    while (!await browser.eval(`Boolean(document.querySelector('${actions}'))`) && Date.now() < actionDeadline) {
      await sleep(50)
    }
    await browser.clickSelector(actions)

    const matrix = '[aria-label="检查器策略矩阵"]'
    const displayDeadline = Date.now() + 5_000
    while (!await browser.eval(`Boolean(document.querySelector('${matrix}'))`) && Date.now() < displayDeadline) {
      await sleep(50)
    }
    const displayed = await browser.eval(`(() => {
      const cells = [...document.querySelectorAll('${matrix} > *')]
      return {
        count: cells.length,
        labels: [0, 1, 13, 168].map((index) => cells[index]?.textContent.trim()),
        highlighted: cells.filter((cell) => cell.dataset.heroHand === 'true').length,
        buttons: document.querySelectorAll('${matrix} button').length,
      }
    })()`)
    expect(displayed).toEqual({ count: 169, labels: ['AA', 'AKs', 'AKo', '22'], highlighted: 1, buttons: 0 })
  }, 30_000)
})
