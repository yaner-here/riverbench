import { describe, expect, test } from 'bun:test'
import { DEFAULT_SOLVED_NLH_SPOT as DEFAULT_OFFLINE_SPOT } from '../../app/features/study/public/spot/default-solved-spot.ts'
import { sleep, type CdpSession } from './support/chromium.ts'
import { openStudyRangeSettings } from './support/study-controls.ts'
import { readNavGeometry, assertNoOverflow, sweepVisibleButtons } from './support/layout.ts'
import { setupWorkbenchBrowser } from './support/workbench.ts'

describe('Workbench routes and interactions', () => {
  const getWorkbench = setupWorkbenchBrowser()

  async function verifyRouteBothViewports(session: CdpSession, route: string) {
    const { ctx } = getWorkbench()
    await session.setViewport(1440, 900)
    await session.navigate(`${ctx.baseUrl}${route}`)
    await assertNoOverflow(session, `${route} @1440x900`)
    await session.setViewport(768, 900)
    await assertNoOverflow(session, `${route} @768x900`)
    if (route !== '/login') {
      const variantHidden = await session.eval<boolean>(
        `(() => {
          const el = document.querySelector('.rw-variant-host');
          return !el || getComputedStyle(el).display === 'none';
        })()`,
      )
      expect(variantHidden).toBe(true)
    }
    await session.setViewport(1440, 900)
  }

  test(
    '1. HTTP baseline + Topbar header hover tabs stay mathematically centered with zero PLO jump and aligned mega-menus/popovers',
    async () => {
      const { ctx, cdp } = getWorkbench()
      const allRoutes = [
        '/',
        '/play',
        '/study/strategy',
        '/study/reports',
        '/solutions/plo',
        '/practice/play',
        '/practice/trainer',
        '/practice/range-builder',
        '/practice/drills',
        '/practice/sessions',
        '/practice/stats',
        '/practice/hands',
        '/analyze/hands',
        '/analyze/results',
        '/analyze/stats',
        '/analyze/uploads',
        '/analyze/reports',
        '/user/account',
        '/user/subscription',
        '/user/appearance',
        '/user/hotkeys',
        '/user/lang',
        '/login',
      ]

      for (const route of allRoutes) {
        const res = await fetch(`${ctx.baseUrl}${route}`)
        expect({ route, status: res.status }).toEqual({ route, status: 200 })
      }

      if (!cdp) {
        console.warn('No headless Chrome/Edge executable found; skipping CDP phase 1.')
        return
      }

      for (const route of ['/', '/play', '/study/strategy', '/practice/play']) {
        await cdp.setViewport(1440, 900)
        await cdp.navigate(`${ctx.baseUrl}${route}`)

        const base = await readNavGeometry(cdp)
        expect(base.popoversHidden).toBe(true)
        expect(base.megaVisible).toBe(false)
        expect(Math.abs(base.navCenterX - base.vw / 2)).toBeLessThanOrEqual(12)

        const tabs = [base.play, base.study, base.practice, base.analyze]
        for (const t of tabs) {
          expect(Math.abs(t.top - base.play.top)).toBeLessThanOrEqual(1)
          expect(Math.abs(t.height - base.play.height)).toBeLessThanOrEqual(1)
        }

        // Hover PLO -> PLO4/PLO5 expand LEFTWARD, 4 nav tabs have ZERO horizontal shift
        await cdp.hoverSelector('[data-tst="variant-switcher-plo"]', 140)
        const afterPloHover = await readNavGeometry(cdp)
        expect(afterPloHover.ploExpanded).toBe(true)
        expect(afterPloHover.plo4Rect!.width).toBeGreaterThan(20)
        expect(afterPloHover.plo5Rect!.width).toBeGreaterThan(20)
        expect(Math.abs(afterPloHover.play.left - base.play.left)).toBeLessThanOrEqual(0.5)
        expect(Math.abs(afterPloHover.study.left - base.study.left)).toBeLessThanOrEqual(0.5)
        expect(Math.abs(afterPloHover.practice.left - base.practice.left)).toBeLessThanOrEqual(0.5)
        expect(Math.abs(afterPloHover.analyze.right - base.analyze.right)).toBeLessThanOrEqual(0.5)

        await cdp.moveMouse(8, 8)
        await sleep(100)

        // Hover 学习 / 练习 / 分析 -> mega-menu centered under nav tabs, directly below header, zero tab shift
        for (const [group, openerSel] of [
          ['study', '[data-tst="study-menu-opener"]'],
          ['practice', '[data-tst="practice-menu-opener"]'],
          ['analyze', '[data-tst="analyze-menu-opener"]'],
        ] as const) {
          await cdp.hoverSelector(openerSel, 120)
          const hovered = await readNavGeometry(cdp)
          expect(hovered.megaVisible).toBe(true)
          expect(hovered.megaPane).toBe(group)
          expect(hovered.megaHostRect).not.toBeNull()
          expect(hovered.megaPanelRect).not.toBeNull()

          const hostRect = hovered.megaHostRect!
          const panelRect = hovered.megaPanelRect!
          const megaCenterX = (panelRect.left + panelRect.right) / 2

          expect(Math.abs(megaCenterX - hovered.navCenterX)).toBeLessThan(12)
          expect(panelRect.left).toBeGreaterThanOrEqual(0)
          expect(panelRect.right).toBeLessThanOrEqual(hovered.vw)
          expect(Math.abs(hostRect.top - hovered.headerBottom)).toBeLessThan(2)
          expect(Math.abs(panelRect.top - hovered.headerBottom)).toBeLessThan(12)

          expect(Math.abs(hovered.play.left - base.play.left)).toBeLessThanOrEqual(0.5)
          expect(Math.abs(hovered.analyze.right - base.analyze.right)).toBeLessThanOrEqual(0.5)
        }

        // Hover 游戏 -> closes mega-menu with zero shift
        await cdp.hoverSelector('[data-tst="play_menu_link_main"]', 120)
        const onPlay = await readNavGeometry(cdp)
        expect(onPlay.megaVisible).toBe(false)
        expect(Math.abs(onPlay.play.left - base.play.left)).toBeLessThanOrEqual(0.5)
        expect(Math.abs(onPlay.analyze.right - base.analyze.right)).toBeLessThanOrEqual(0.5)
      }

      // Header popovers, drawers, modals, and focus mode on /
      await cdp.navigate(`${ctx.baseUrl}/`)
      await cdp.clickSelector('[data-tst="help-menu-opener"]')
      expect(
        await cdp.eval<boolean>(`(() => {
          const m = document.querySelector('[data-tst="help-menu-opener"] + .rw-popover-menu');
          if (!m || m.hidden) return false;
          const r = m.getBoundingClientRect();
          return r.width > 100 && r.left >= 0 && r.right <= window.innerWidth;
        })()`),
      ).toBe(true)
      await cdp.pressEscape()

      await cdp.clickSelector('[data-tst="btn-account"]')
      const acctMenuCheck = await cdp.eval<{ visible: boolean; inBounds: boolean; logoutEnabled: boolean }>(
        `(() => {
          const m = document.querySelector('[data-tst="btn-account"] + .rw-popover-menu');
          const logout = document.querySelector('[data-tst="btn-logout"]');
          if (!m || m.hidden) return { visible: false, inBounds: false, logoutEnabled: false };
          const r = m.getBoundingClientRect();
          return {
            visible: r.width > 100,
            inBounds: r.left >= 0 && r.right <= window.innerWidth,
            logoutEnabled: Boolean(logout && !logout.disabled),
          };
        })()`,
      )
      expect(acctMenuCheck).toEqual({ visible: true, inBounds: true, logoutEnabled: true })
      await cdp.pressEscape()

      await cdp.clickSelector('[data-tst="btn_go_premium"]')
      expect(
        await cdp.eval<boolean>(`Boolean(document.querySelector('[data-tst="upgrade-modal"]')?.hasAttribute('open'))`),
      ).toBe(true)
      await cdp.clickSelector('[data-tst="upgrade-modal"] [aria-label="关闭"]')

      await cdp.clickSelector('[data-tst="upload-button"]')
      await cdp.waitForIdle(400)
      expect(await cdp.eval<string>(`window.location.pathname`)).toBe('/analyze/uploads')
      await cdp.navigate(`${ctx.baseUrl}/`)

      await cdp.clickSelector('[data-tst="appbar-focus-mode"]')
      expect(await cdp.eval<string>(`document.body.dataset.focusMode ?? ''`)).toBe('true')
      await cdp.clickSelector('[data-tst="appbar-focus-mode"]')
      expect(await cdp.eval<string>(`document.body.dataset.focusMode ?? ''`)).toBe('false')

      expect(cdp.exceptions).toEqual([])
      expect(cdp.failedRequests).toEqual([])
    },
    60000,
  )

  test(
    '2. Dashboard, Play, Study, and Practice pages render with zero overflow (1440 & 768) and all buttons work interactively',
    async () => {
      const { ctx, cdp } = getWorkbench()
      if (!cdp) {
        console.warn('No headless Chrome/Edge executable found; skipping CDP phase 2.')
        return
      }
      cdp.exceptions = []
      cdp.failedRequests = []

      // 1. Dashboard (/)
      await verifyRouteBothViewports(cdp, '/')
      await cdp.clickSelector('[data-tst="edit-dashboard-btn"]')
      expect(
        await cdp.eval<boolean>(
          `Boolean(document.querySelector('[data-tst="dashboard-settings-dialog"]')?.hasAttribute('open'))`,
        ),
      ).toBe(true)
      await cdp.eval(`document.querySelector('[data-tst="dashboard-settings-dialog"]')?.close()`)
      await sweepVisibleButtons(cdp, { skipTsts: ['edit-dashboard-btn'] })

      // 2. Play (/play)
      await verifyRouteBothViewports(cdp, '/play')
      await sweepVisibleButtons(cdp)

      // 3. Study Solutions (/study/study)
      await verifyRouteBothViewports(cdp, '/study/study')
      const controls = '[data-tst="study-controls"]'
      const inspector = '[data-tst="study-right-inspector"]'
      const reportPanel = '#study-data-reports'
      const reportFilters = `${reportPanel} [data-tst="study-report-filters"]`
      const dataTabLayout = `(() => {
        const tabs = document.querySelector('${inspector} [role="tablist"]');
        const panel = document.querySelector('${inspector} [role="tabpanel"]');
        return {
          title: tabs.querySelector('[aria-selected="true"]').textContent.trim(),
          spaced: panel.getBoundingClientRect().top - tabs.getBoundingClientRect().bottom >= 12,
          hasIntro: Boolean(panel.querySelector(':scope > div > h2, :scope > div > p')),
        };
      })()`
      const actionRailSpansWorkspace = `(() => {
        const panel = document.querySelector('[data-tst="study-action-panel"]');
        const grid = panel.parentElement;
        const rail = panel.querySelector('.rw-action-rail');
        const left = grid.querySelector('${controls}');
        const right = grid.querySelector('[data-tst="study-poker-table-panel"]');
        const { paddingLeft, paddingRight } = getComputedStyle(grid);
        const available = grid.clientWidth - parseFloat(paddingLeft) - parseFloat(paddingRight);
        const panelBox = panel.getBoundingClientRect();
        return Math.abs(panelBox.width - available) <= 1
          && Math.abs(rail.getBoundingClientRect().width - panel.clientWidth) <= 1
          && panelBox.bottom <= Math.min(left.getBoundingClientRect().top, right.getBoundingClientRect().top);
      })()`
      const handFilters = `${controls} [data-tst="study-section-filters"]`
      const filterPlacement = `(() => {
        const matrix = document.querySelector('${controls} .rw-matrix-13x13').getBoundingClientRect();
        const filters = document.querySelector('${handFilters}').parentElement.getBoundingClientRect();
        if (filters.left >= matrix.right && Math.abs(matrix.top - filters.top) <= 1) return 'right';
        if (filters.top >= matrix.bottom) return 'below';
        return 'overlap';
      })()`
      await cdp.setViewport(1440, 900)
      expect(await cdp.eval<boolean>(actionRailSpansWorkspace)).toBe(true)
      expect(await cdp.eval<string>(filterPlacement)).toBe('right')
      const dimmedHands = `Array.from(document.querySelectorAll('${controls} .rw-matrix-cell'))
        .filter((cell) => Number(cell.style.opacity) === 0.22).length`
      const unfiltered = await cdp.eval<number>(dimmedHands)
      const suitButtons = `${handFilters} .rw-study-hand-filters > div:last-child button`
      await cdp.clickSelector(`${suitButtons}:nth-of-type(2)`)
      expect(await cdp.eval<number>(dimmedHands)).toBeGreaterThan(unfiltered)
      await cdp.clickSelector(`${suitButtons}:first-of-type`)
      expect(await cdp.eval<number>(dimmedHands)).toBe(unfiltered)
      await cdp.eval(`document.querySelector('[data-tst="study-poker-table"]').dataset.testIdentity = 'original'`)
      await cdp.clickSelector(`${controls} [data-tst="matrix-display-ranges"]`)
      await cdp.clickSelector(`${inspector} [data-tst="tab_breakdown"]`)
      expect(await cdp.eval(dataTabLayout)).toEqual({ title: '成牌/听牌', spaced: true, hasIntro: false })
      const breakdownKinds = await cdp.eval<{ filter: boolean; made: string | null; draw: string | null }>(`(() => {
        const typeColor = (kind) => {
          const cell = document.querySelector('#study-data-breakdown .rw-breakdown-kind[data-kind="' + kind + '"]');
          return cell ? getComputedStyle(cell).color : null;
        };
        return {
          filter: Boolean(document.querySelector('[data-tst="study-breakdown-filters"]')),
          made: typeColor('made'),
          draw: typeColor('draw'),
        };
      })()`)
      expect(breakdownKinds.filter).toBe(false)
      expect(breakdownKinds.made).toBeTruthy()
      expect(breakdownKinds.draw).toBeTruthy()
      expect(breakdownKinds.made).not.toBe(breakdownKinds.draw)

      await cdp.clickSelector(`${inspector} [data-tst="tab_reports"]`)
      expect(await cdp.eval(dataTabLayout)).toEqual({ title: '翻牌聚合', spaced: true, hasIntro: false })
      expect(await cdp.eval(`Boolean(document.querySelector('${controls} [data-tst="matrix-display-ranges"][aria-pressed="true"]'))`)).toBe(true)
      await openStudyRangeSettings(cdp)
      await cdp.clickSelector('[data-tst="cfr_solve_btn"]')
      expect(await cdp.eval(`({
        railAndMatrix: Boolean(document.querySelector('[data-tst="study-action-panel"] .rw-action-rail') && document.querySelector('${controls} .rw-matrix-13x13')),
        report: Boolean(document.querySelector('${inspector} ${reportPanel}')),
        searchInReport: Boolean(document.querySelector('${reportFilters} input[aria-label="筛选翻牌面"]')),
        filtersOnLeft: Boolean(document.querySelector('${controls} [data-tst="study-report-filters"]')),
        tableIdentity: document.querySelector('[data-tst="study-poker-table"]')?.dataset.testIdentity,
        dataTab: new URLSearchParams(location.search).get('data_tab'),
      })`)).toEqual({ railAndMatrix: true, report: true, searchInReport: true, filtersOnLeft: false, tableIdentity: 'original', dataTab: 'reports' })
      await assertNoOverflow(cdp, 'Study Custom + Reports @1440x900')
      await cdp.setViewport(390, 844)
      await assertNoOverflow(cdp, 'Study Custom + Reports @390x844')
      expect(await cdp.eval<boolean>(actionRailSpansWorkspace)).toBe(true)
      expect(await cdp.eval<string>(filterPlacement)).toBe('below')
      await cdp.setViewport(768, 900)

      await cdp.clickSelector(`${inspector} [data-tst="tab_overview"]`)
      expect(await cdp.eval(dataTabLayout)).toMatchObject({ title: '总览', spaced: true })
      expect(await cdp.eval(`Boolean(document.querySelector('[data-tst="study-report-filters"]'))`)).toBe(false)
      expect(await cdp.eval(`({
        custom: new URLSearchParams(location.search).get('solution_type') === 'custom',
        rangeSelected: Boolean(document.querySelector('${controls} [data-tst="matrix-display-ranges"][aria-pressed="true"]')),
        filters: Boolean(document.querySelector('${controls} [data-tst="study-section-filters"]')),
        data: document.querySelectorAll('${inspector} [data-tst="study-section-hands"], ${inspector} [data-tst="study-section-summary"], ${inspector} [data-tst="study-section-blockers"]').length,
      })`)).toEqual({ custom: true, rangeSelected: true, filters: true, data: 3 })
      await openStudyRangeSettings(cdp)
      await cdp.clickSelector('[data-tst="study-return-to-library"]')
      await cdp.clickSelector(`${controls} [data-tst="matrix-display-strategy"]`)
      await cdp.clickSelector('[data-tst="gmf_selector_opener"]')
      expect(
        await cdp.eval<boolean>(
          `Boolean(document.querySelector('[data-tst="floating_gmf_selector"]')?.hasAttribute('open'))`,
        ),
      ).toBe(true)
      await cdp.eval(`document.querySelector('[data-tst="floating_gmf_selector"]')?.close()`)
      await sweepVisibleButtons(cdp, { skipTsts: ['gmf_selector_opener', 'study-range-settings-open', 'cfr_solve_btn', 'study-return-to-library'] })

      // The legacy report route keeps filters and results in the same panel.
      await cdp.setViewport(1440, 900)
      await cdp.navigate(`${ctx.baseUrl}/study/reports?gametype=Cash6mGeneral_6mNL50R50&depth=100&preflop_actions=F-F-F-R2.5-F-C&board=AsKd7c`)
      const reportInput = `${reportFilters} input[aria-label="筛选翻牌面"]`
      const boardLinks = `${reportPanel} button[aria-label^="打开翻牌 "]`
      const reportsDeadline = Date.now() + 3000
      while (Date.now() < reportsDeadline && !await cdp.eval(`Boolean(document.querySelector('${boardLinks}'))`)) {
        await sleep(30)
      }
      const reportLabels = await cdp.eval<string[]>(`Array.from(performance.getEntriesByType('resource')).filter(entry => entry.name.includes('aggregated-reports')).map(entry => entry.name)`)
      expect({
        rows: await cdp.eval(`document.querySelectorAll('${boardLinks}').length`),
        requestedReports: reportLabels.length > 0,
      }).toEqual({ rows: 3, requestedReports: true })
      await cdp.eval(`(() => {
        const search = document.querySelector('${reportInput}');
        search.value = 'QhJd9s';
        search.dispatchEvent(new Event('input', { bubbles: true }));
      })()`)
      await cdp.clickSelector(`${reportFilters} button[aria-label="降序，切换为升序"]`)
      await cdp.waitForIdle(400)
      expect(await cdp.eval(`Array.from(document.querySelectorAll('${boardLinks}'), button => button.getAttribute('aria-label'))`))
        .toEqual(['打开翻牌 QhJd9s'])
      expect(await cdp.eval(`Boolean(document.querySelector('${reportPanel} th[aria-sort="ascending"]'))`)).toBe(true)
      await cdp.clickSelector(boardLinks)
      expect(await cdp.eval(`const q = new URLSearchParams(location.search); [q.get('board'), q.get('data_tab')]`))
        .toEqual(['QhJd9s', 'reports'])

      // 3b. Individual standalone SVG files + no shared image sprite
      for (const svgPath of [
        '/svg/icon-study.svg',
        '/svg/suit-s.svg',
        '/svg/grade-best.svg',
        '/svg/logo-river-wordmark.svg',
      ]) {
        const res = await fetch(`${ctx.baseUrl}${svgPath}`)
        expect(res.status).toBe(200)
        expect(res.headers.get('content-type') || '').toContain('svg')
        const body = await res.text()
        expect(body).toContain('<svg')
        expect(body).not.toContain('<symbol')
      }

      // 3c. Study 6-max table (all 6 seats) & Preflop action progression (no premature jump to Flop)
      await cdp.navigate(`${ctx.baseUrl}/study/strategy?strategy_view=strategy&gametype=Cash6mGeneral_6mNL50R50&depth=100&history_spot=0`)
      const deadline6m = Date.now() + 3000
      while (Date.now() < deadline6m) {
        const ready = await cdp.eval<boolean>(
          `document.querySelectorAll('[data-tst^="table-seat-"]').length === 6 && Boolean(document.querySelector('.rw-rail-node[data-active="true"] button[data-rail-btn="true"]'))`,
        )
        if (ready) break
        await sleep(30)
      }
      const sixMaxSeats = await cdp.eval<string[]>(
        `Array.from(document.querySelectorAll('[data-tst^="table-seat-"]')).map((el) => el.getAttribute('data-tst'))`,
      )
      expect(sixMaxSeats).toEqual([
        'table-seat-UTG',
        'table-seat-HJ',
        'table-seat-CO',
        'table-seat-BTN',
        'table-seat-SB',
        'table-seat-BB',
      ])
      const activeFold = '.rw-rail-node[data-active="true"] button[data-action-code="F"]'
      await cdp.clickSelector(activeFold)
      await sleep(140)
      const afterUtgFold = await cdp.eval<{ activePos: string; search: string }>(
        `({ search: window.location.search, activePos: document.querySelector('.rw-rail-node[data-active="true"] strong')?.textContent?.trim() ?? '' })`,
      )
      expect(afterUtgFold.search).toContain('preflop_actions=F')
      expect(afterUtgFold.search).not.toContain('board=')
      expect(afterUtgFold.activePos).toBe('HJ')
      const foldedBorder = await cdp.eval<string | null>(`(async () => {
        const seat = document.querySelector('[data-tst="table-seat-UTG"][data-folded="true"]');
        if (!seat) return null;
        await Promise.all(seat.getAnimations().filter((animation) => animation instanceof CSSTransition)
          .map((transition) => transition.finished));
        return getComputedStyle(seat).borderTopColor;
      })()`)
      expect(foldedBorder).toBe('rgba(0, 0, 0, 0)')

      const actionLabelsFit = await cdp.eval<boolean>(`(() => {
        const pills = [...document.querySelectorAll('.rw-rail-action-pill')];
        return pills.length > 0 && pills.every((pill) =>
          getComputedStyle(pill).whiteSpace === 'nowrap' && pill.scrollWidth <= pill.clientWidth);
      })()`)
      expect(actionLabelsFit).toBe(true)

      await cdp.clickSelector('.rw-rail-node[data-active="true"] button[data-action-code^="R"]')
      await sleep(140)
      const afterHjRaise = await cdp.eval<{ search: string; activePos: string; tableActive: string; turnTick: number }>(
        `({
          search: window.location.search,
          activePos: document.querySelector('.rw-rail-node[data-active="true"] strong')?.textContent?.trim() ?? '',
          tableActive: document.querySelector('[data-tst="study-poker-table"]')?.getAttribute('data-active-seat') ?? '',
          turnTick: Number(document.querySelector('[data-tst="study-poker-table"]')?.getAttribute('data-turn-tick') ?? 0),
        })`,
      )
      expect(afterHjRaise.search).toContain('preflop_actions=F-R')
      expect(afterHjRaise.search).not.toContain('board=')
      expect(afterHjRaise.activePos).toBe('CO')
      expect(afterHjRaise.tableActive).toBe('CO')
      expect(afterHjRaise.turnTick).toBeGreaterThanOrEqual(2)

      // 3d. Study Flop X-X-...-X loop normalization & Deal Turn runout
      await cdp.navigate(
        `${ctx.baseUrl}/study/strategy?strategy_view=strategy&gametype=Cash6mGeneral_6mNL25R25&depth=30&board=Ts7h3s&preflop_actions=F-F-R2.5-F-F-R7-C&flop_actions=X-X-X-X-X-X-X-X-X-X-X-X-X&history_spot=13`,
      )
      const deadlineTurn = Date.now() + 3000
      while (Date.now() < deadlineTurn) {
        const ready = await cdp.eval<boolean>(
          `Boolean(document.querySelector('[data-tst="btn-deal-random-turn"]'))`,
        )
        if (ready) break
        await sleep(30)
      }
      const turnPromptBtn = await cdp.eval<boolean>(
        `Boolean(document.querySelector('[data-tst="btn-deal-random-turn"]'))`,
      )
      expect(turnPromptBtn).toBe(true)
      await cdp.clickSelector('[data-tst="btn-deal-random-turn"]')
      await sleep(160)
      const dealtSearch = await cdp.eval<string>(`window.location.search`)
      expect(dealtSearch).toMatch(/board=[2-9TJQKA][shdc][2-9TJQKA][shdc][2-9TJQKA][shdc][2-9TJQKA][shdc]/)

      // 3e. Study Visual Board Picker renders all 13x4 = 52 cards simultaneously without suit tabs
      await cdp.clickSelector('[data-tst="board_picker_opener"]')
      await sleep(80)
      const deckCardCount = await cdp.eval<number>(
        `document.querySelectorAll('[data-tst="board-picker-deck-grid"] button[data-tst^="board-picker-card-"]').length`,
      )
      expect(deckCardCount).toBe(52)
      await cdp.eval(`document.querySelector('dialog[open]')?.close()`)

      // 3f. All 169 matrix cells are square at desktop and narrow widths.
      for (const viewportWidth of [1440, 768, 390]) {
        await cdp.setViewport(viewportWidth, 900)
        const squareCount = await cdp.eval<number>(`Array.from(document.querySelectorAll('.rw-matrix-wrap .rw-matrix-cell'))
          .filter((cell) => {
            const { width, height } = cell.getBoundingClientRect();
            return width > 0 && width === height;
          }).length`)
        expect({ viewportWidth, squareCount }).toEqual({ viewportWidth, squareCount: 169 })
        const fontSizes = await cdp.eval<string[]>(`Array.from(
          document.querySelectorAll('.rw-matrix-cell[data-hand="A4s"] > span, .rw-matrix-cell[data-hand="A4s"] > small'),
          (label) => getComputedStyle(label).fontSize,
        )`)
        if (viewportWidth === 390) {
          expect(fontSizes).toEqual([])
        } else if (viewportWidth === 1440) {
          expect(fontSizes).toEqual(['14px', '9px'])
        }
      }
      await cdp.setViewport(1440, 900)

      // The action buttons above the matrix switch between range and hand frequencies.
      const defaultSpot = DEFAULT_OFFLINE_SPOT
      const spotQuery = new URLSearchParams({
        gametype: defaultSpot.gametype,
        depth: defaultSpot.depth,
        board: defaultSpot.board,
        preflop_actions: defaultSpot.preflopActions,
      })
      await cdp.navigate(`${ctx.baseUrl}/study/strategy?${spotQuery}`)
      const actionSummaryAboveMatrix = await cdp.eval<boolean>(`(() => {
        const summary = document.querySelector('[data-tst="matrix-action-summary"]');
        const matrix = document.querySelector('.rw-matrix-13x13');
        return Boolean(summary && matrix && summary.getBoundingClientRect().bottom <= matrix.getBoundingClientRect().top);
      })()`)
      expect(actionSummaryAboveMatrix).toBe(true)
      expect(await cdp.eval<boolean>(`Boolean(document.querySelector('.rw-matrix-tooltip'))`)).toBe(false)

      const matrixSession = cdp
      const readMatrixStats = () => matrixSession.eval<{ check: string; pressed: string | null }>(`({
        check: document.querySelector('[data-tst="matrix-action-frequency-X"]')?.textContent?.trim(),
        pressed: document.querySelector('.rw-matrix-cell[aria-pressed="true"]')?.getAttribute('data-hand') ?? null,
      })`)
      const rangeCheck = defaultSpot.actions.find((action) => action.code === 'X')!
      const rangeStats = { check: `${(rangeCheck.totalFreq * 100).toFixed(1)}%`, pressed: null }
      expect(await readMatrixStats()).toEqual(rangeStats)

      const a8sCell = '.rw-matrix-cell[data-hand="A8s"]'
      await cdp.hoverSelector(a8sCell)
      expect(await readMatrixStats()).toEqual(rangeStats)
      await cdp.clickSelector(a8sCell)
      const a8sStats = { check: '0.0%', pressed: 'A8s' }
      expect(await readMatrixStats()).toEqual(a8sStats)

      const ajsCell = '.rw-matrix-cell[data-hand="AJs"]'
      await cdp.hoverSelector(ajsCell)
      expect(await readMatrixStats()).toEqual(a8sStats)
      await cdp.clickSelector(ajsCell)
      const ajsCheck = defaultSpot.matrix.AJs!.probs.X!
      const ajsStats = {
        check: `${(ajsCheck * 100).toFixed(1)}%`,
        pressed: 'AJs',
      }
      expect(await readMatrixStats()).toEqual(ajsStats)

      const checkButton = '[data-tst="matrix-action-summary"] button:has([data-tst="matrix-action-frequency-X"])'
      const readAjsBackground = `document.querySelector('${ajsCell}')?.style.background`
      const ajsBackground = await cdp.eval<string>(readAjsBackground)
      await cdp.clickSelector(checkButton)
      expect(await cdp.eval<string>(readAjsBackground)).not.toBe(ajsBackground)
      expect(await readMatrixStats()).toEqual(ajsStats)
      await cdp.clickSelector(checkButton)
      expect(await cdp.eval<string>(readAjsBackground)).toBe(ajsBackground)

      await cdp.clickSelector(ajsCell)
      expect(await readMatrixStats()).toEqual(rangeStats)

      // 4. Study Reports & PLO
      for (const route of ['/study/reports', '/solutions/plo']) {
        await verifyRouteBothViewports(cdp, route)
        await sweepVisibleButtons(cdp, { skipTsts: ['cfr_solve_btn', 'hsboard_btn_prefill_ai'] })
      }

      // 5. Practice Hub (/practice/play)
      await verifyRouteBothViewports(cdp, '/practice/play')
      await sweepVisibleButtons(cdp)

      // 6. Practice Trainer (/practice/trainer) + Drills Dock
      await verifyRouteBothViewports(cdp, '/practice/trainer')
      await cdp.waitForIdle(1200)
      await cdp.clickSelector('[data-tst="trainer-drills-dock"]:not([open]) > summary')
      const sidebarReady = await cdp.eval<{ hasSidebar: boolean; hasNewBtn: boolean; hasImportBtn: boolean; hasExportBtn: boolean; drillCards: number }>(
        `({
          hasSidebar: Boolean(document.querySelector('[data-tst="trainer-drills-sidebar"]')),
          hasNewBtn: Boolean(document.querySelector('[data-tst="drills_table_new_drill"]')),
          hasImportBtn: Boolean(document.querySelector('[data-tst="btn_import_drills"]')),
          hasExportBtn: Boolean(document.querySelector('[data-tst="btn_export_drills"]')),
          drillCards: document.querySelectorAll('[data-tst="drill-card"]').length,
        })`,
      )
      expect(sidebarReady.hasSidebar).toBe(true)
      expect(sidebarReady.hasNewBtn).toBe(true)
      expect(sidebarReady.hasImportBtn).toBe(true)
      expect(sidebarReady.hasExportBtn).toBe(true)
      expect(sidebarReady.drillCards).toBeGreaterThan(0)

      // Open Create Drill modal from Trainer sidebar, create a custom drill, verify it renders & can be filtered
      await cdp.clickSelector('[data-tst="drills_table_new_drill"]')
      await sleep(60)
      expect(await cdp.eval<boolean>(`Boolean(document.querySelector('dialog[open]'))`)).toBe(true)
      await cdp.eval(`(() => {
        const input = document.querySelector('dialog[open] input[type="text"]');
        if (input) {
          input.value = 'Sidebar Custom Drill';
          input.dispatchEvent(new Event('input', { bubbles: true }));
        }
        const btns = Array.from(document.querySelectorAll('dialog[open] button'));
        btns.find((b) => (b.textContent || '').trim() === '保存预设')?.click();
      })()`)
      await sleep(180)
      await cdp.waitForIdle(1200)
      const createdVisible = await cdp.eval<boolean>(
        `(document.querySelector('[data-tst="trainer-drills-sidebar"]')?.textContent || '').includes('Sidebar Custom Drill')`,
      )
      expect(createdVisible).toBe(true)

      // Multi-select tag filter dropdown opens, selects 2 tags, filters cards, and closes cleanly
      expect(await cdp.eval<boolean>(`Boolean(document.querySelector('[data-tst="tags_dropdown_panel"]'))`)).toBe(false)
      await cdp.clickSelector('[data-tst="tags_opener"]')
      await sleep(50)
      const tagsDropInfo = await cdp.eval<{ open: boolean; checkboxes: number }>(
        `({
          open: Boolean(document.querySelector('[data-tst="tags_dropdown_panel"]')),
          checkboxes: document.querySelectorAll('[data-tst="tags_dropdown_panel"] input[type="checkbox"]').length,
        })`,
      )
      expect(tagsDropInfo.open).toBe(true)
      expect(tagsDropInfo.checkboxes).toBeGreaterThanOrEqual(2)
      await cdp.eval(`(() => {
        const boxes = Array.from(document.querySelectorAll('[data-tst="tags_dropdown_panel"] input[type="checkbox"]'));
        boxes[0]?.click();
        boxes[1]?.click();
      })()`)
      await sleep(50)
      const multiLabel = await cdp.eval<string>(`(document.querySelector('[data-tst="tags_opener"]')?.textContent || '').trim()`)
      expect(multiLabel).toContain('已选 2 项')
      await cdp.clickSelector('[data-tst="btn_clear_tags"]')
      await sleep(40)
      await cdp.clickSelector('[data-tst="btn_close_tags_dropdown"]')
      await sleep(40)
      expect(await cdp.eval<boolean>(`Boolean(document.querySelector('[data-tst="tags_dropdown_panel"]'))`)).toBe(false)

      await cdp.clickSelector('[data-tst="btn_trainer_settings"]')
      expect(await cdp.eval<boolean>(`Boolean(document.querySelector('dialog[open]'))`)).toBe(true)
      for (const tabLabel of ['牌面', '手牌', '模式', '显示', '游戏']) {
        await cdp.eval(`(() => {
          const btns = Array.from(document.querySelectorAll('dialog[open] button'));
          const target = btns.find((b) => (b.textContent || '').trim() === ${JSON.stringify(tabLabel)});
          target?.click();
        })()`)
        await sleep(20)
      }
      await cdp.eval(`document.querySelector('dialog[open]')?.close()`)
      await cdp.clickSelector('[data-tst="trainer-rng-dice"]')
      await cdp.clickSelector('[data-tst="btn-start-training"]')
      await sleep(200)
      await cdp.waitForIdle(1200)
      const actionBtnExists = await cdp.eval<boolean>(`Boolean(document.querySelector('[data-tst^="trainer-action-"]'))`)
      expect(actionBtnExists).toBe(true)
      await cdp.clickSelector('[data-tst^="trainer-action-"]')
      await sleep(100)
      await cdp.clickSelector('[data-tst="btn-stop-session"]')
      await cdp.clickSelector('[data-tst="btn-confirm-stop-session"]')
      await sleep(100)
      await sweepVisibleButtons(cdp, { skipTsts: ['btn-start-training', 'btn-stop-session', 'btn_trainer_settings'] })

      // 7. Practice Range Builder (/practice/range-builder)
      await verifyRouteBothViewports(cdp, '/practice/range-builder')
      await cdp.clickSelector('[data-tst="range_table_cell_0_0"]')
      await cdp.clickSelector('[data-tst="btn-rb-undo"]')
      await cdp.clickSelector('[data-tst="btn-rb-redo"]')
      await cdp.clickSelector('[data-tst="range_table_cell_0_1"]')
      await sweepVisibleButtons(cdp, { skipTsts: ['range-editor-view-gto', 'range-editor-view-diff'] })

      // 8. Practice Drills, Sessions (including clickable Session Detail), Stats, Hands
      for (const route of ['/practice/drills', '/practice/sessions', '/practice/stats', '/practice/hands']) {
        await verifyRouteBothViewports(cdp, route)
        await sweepVisibleButtons(cdp)
      }
      await cdp.navigate(`${ctx.baseUrl}/practice/sessions`)
      const firstRowTst = await cdp.eval<string | null>(
        `document.querySelector('[data-tst^="session-row-"]')?.getAttribute('data-tst') ?? null`,
      )
      expect(firstRowTst).toBeTruthy()
      await cdp.clickSelector(`[data-tst="${firstRowTst}"]`)
      await sleep(150)
      const detailOk = await cdp.eval<{ path: string; hasDetail: boolean; hasKpis: boolean }>(
        `({ path: window.location.pathname, hasDetail: Boolean(document.querySelector('[data-tst="session-detail-view"]')), hasKpis: Boolean(document.querySelector('[data-tst="session-detail-kpis"]')) })`,
      )
      expect(detailOk.path).toMatch(/^\/practice\/sessions\/.+/)
      expect(detailOk.hasDetail).toBe(true)
      expect(detailOk.hasKpis).toBe(true)
      // Verify Turn <-> 对局 <-> 对局集 cross-references inside Hand Detail dialog
      const hasFirstHandRow = await cdp.eval<boolean>(
        `Boolean(document.querySelector('[data-tst="session_detail_hand_row_0"]'))`,
      )
      if (hasFirstHandRow) {
        await cdp.clickSelector('[data-tst="session_detail_hand_row_0"]')
        await sleep(80)
        const refCheck = await cdp.eval<{ open: boolean; hasBreadcrumb: boolean; hasSessionRef: boolean; hasHandRef: boolean }>(
          `({
            open: Boolean(document.querySelector('[data-tst="hand-detail-dialog"][open]')),
            hasBreadcrumb: Boolean(document.querySelector('[data-tst="entity-ref-breadcrumb"]')),
            hasSessionRef: Boolean(document.querySelector('[data-tst="ref-link-session"]')),
            hasHandRef: Boolean(document.querySelector('[data-tst="ref-link-hand"]')),
          })`,
        )
        expect(refCheck).toEqual({ open: true, hasBreadcrumb: true, hasSessionRef: true, hasHandRef: true })
        await cdp.clickSelector('[data-tst="ref-link-hand"]')
        await sleep(120)
        expect(await cdp.eval<string>(`window.location.pathname`)).toBe('/practice/hands')
        await cdp.eval(`document.querySelector('dialog[open]')?.close()`)
      }
      await cdp.navigate(`${ctx.baseUrl}/practice/sessions`)
      await sweepVisibleButtons(cdp)

      expect(cdp.exceptions).toEqual([])
      expect(cdp.failedRequests).toEqual([])
    },
    60000,
  )

  test(
    '3. Analyze, User Settings, and Login pages render with zero overflow (1440 & 768) and all buttons work interactively',
    async () => {
      const { cdp } = getWorkbench()
      if (!cdp) {
        console.warn('No headless Chrome/Edge executable found; skipping CDP phase 3.')
        return
      }
      cdp.exceptions = []
      cdp.failedRequests = []

      // 9. Analyze Hands (/analyze/hands) — filter popovers at 1440x900 AND 768x900 + replay drawer
      await verifyRouteBothViewports(cdp, '/analyze/hands')
      for (const tst of [
        'hands-filter-streets-and-actions',
        'hands-filter-hands-details',
        'hands-filter-stats-and-results',
        'hands-filter-hole-cards',
        'hands-filter-game-type',
        'hands-filter-other',
      ]) {
        await cdp.clickSelector(`[data-tst="${tst}"]`)
        await assertNoOverflow(cdp, `/analyze/hands (${tst} open) @1440x900`)
        await cdp.setViewport(768, 900)
        await assertNoOverflow(cdp, `/analyze/hands (${tst} open) @768x900`)
        await cdp.setViewport(1440, 900)
      }
      await cdp.pressEscape()
      await cdp.clickSelector('[data-tst="analyze-saved-filters-btn"]')
      await cdp.pressEscape()
      await cdp.clickSelector('[data-tst="hands-columns-btn"]')
      await cdp.clickSelector('[data-tst="hands-density-btn"]')
      const hasReplay = await cdp.eval<boolean>(
        `Boolean(document.querySelector('[data-tst^="hands-table-row-replay-button-"]'))`,
      )
      if (hasReplay) {
        await cdp.clickSelector('[data-tst^="hands-table-row-replay-button-"]')
        const feltHeight = await cdp.eval<number>(
          `document.querySelector('dialog.rw-drawer[open] .rw-felt-box')?.getBoundingClientRect().height ?? 0`,
        )
        expect(feltHeight).toBeGreaterThanOrEqual(260)
        await sweepVisibleButtons(cdp, { skipTsts: ['hands-csv-export-btn'] })
      } else {
        await sweepVisibleButtons(cdp, { skipTsts: ['hands-csv-export-btn'] })
      }

      // 10. Analyze Unified Reports (Results + Stats + GTO Reports) & Uploads
      await verifyRouteBothViewports(cdp, '/analyze/reports')
      const unifiedSections = await cdp.eval<{ results: boolean; stats: boolean; gto: boolean }>(
        `({
          results: Boolean(document.querySelector('[data-tst="analyze-section-results"]')),
          stats: Boolean(document.querySelector('[data-tst="analyze-section-stats"]')),
          gto: Boolean(document.querySelector('[data-tst="analyze-section-gto-reports"]')),
        })`,
      )
      expect(unifiedSections).toEqual({ results: true, stats: true, gto: true })
      await sweepVisibleButtons(cdp, { skipTexts: ['删除', '清空'] })

      // Legacy aliases (/analyze/results, /analyze/stats) resolve to the same unified reports page
      for (const alias of ['/analyze/results', '/analyze/stats']) {
        await verifyRouteBothViewports(cdp, alias)
        expect(await cdp.eval<boolean>(`Boolean(document.querySelector('[data-tst="analyze-unified-reports"]'))`)).toBe(
          true,
        )
      }

      await verifyRouteBothViewports(cdp, '/analyze/uploads')
      await sweepVisibleButtons(cdp, { skipTexts: ['删除', '清空'] })

      // 11. User Settings pages
      await verifyRouteBothViewports(cdp, '/user/account')
      expect(await cdp.eval<string>(`document.querySelector('[data-tst="account-email"]')?.textContent ?? ''`)).toContain(
        'player@example.com',
      )
      await sweepVisibleButtons(cdp, { skipTsts: ['account-logout-btn', 'btn-logout'] })

      await verifyRouteBothViewports(cdp, '/user/subscription')
      await sweepVisibleButtons(cdp)

      await verifyRouteBothViewports(cdp, '/user/appearance')
      for (const tab of ['cards', 'text', 'seat', 'other', 'colors']) {
        await cdp.clickSelector(`[data-tst="appearance-tab-${tab}"]`)
        await sweepVisibleButtons(cdp, { skipTsts: ['appearance-reset-all'] })
      }
      await cdp.clickSelector('[data-tst="appearance-reset-all"]')

      await verifyRouteBothViewports(cdp, '/user/hotkeys')
      await cdp.clickSelector('[data-tst^="hotkey-bind-"]')
      expect(await cdp.eval<boolean>(`Boolean(document.querySelector('[data-tst="hotkey-capture-save"]'))`)).toBe(true)
      await cdp.pressEscape()
      await sweepVisibleButtons(cdp)

      await verifyRouteBothViewports(cdp, '/user/lang')
      await cdp.clickSelector('[data-tst="language-card-en"]')
      expect(await cdp.eval<string>(`document.documentElement.lang`)).toBe('en')
      await cdp.clickSelector('[data-tst="language-card-zh"]')
      expect(await cdp.eval<string>(`document.documentElement.lang`)).toBe('zh-CN')

      // 12. Login (/login)
      await verifyRouteBothViewports(cdp, '/login')
      await cdp.clickSelector('[data-tst="auth-tab-register"]')
      expect(await cdp.eval<boolean>(`Boolean(document.querySelector('[data-tst="register-form"]'))`)).toBe(true)
      await cdp.clickSelector('[data-tst="auth-tab-login"]')
      expect(await cdp.eval<boolean>(`Boolean(document.querySelector('[data-tst="login-form"]'))`)).toBe(true)

      expect(cdp.exceptions).toEqual([])
      expect(cdp.failedRequests).toEqual([])
    },
    60000,
  )
})
