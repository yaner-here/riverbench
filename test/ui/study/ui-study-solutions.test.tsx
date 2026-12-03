/** @jsxImportSource remix/component */
import { describe, expect, test } from 'bun:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { projectRoot } from '../../support/project-root.ts'

import { solveCustomSpotInBrowser } from '../../../app/data/public/browser-cfr.ts'
import { cards, cardText } from '../../../app/data/public/poker.js'
import { classicRangeExport } from '../../../app/features/study/public/ranges/range-export.ts'
import { createDrizzleStorageContext } from '../../../app/data/storage/index.ts'
import { createAppRouter, router } from '../../../app/router.ts'
import { DEFAULT_GAME_MODES } from '../../../app/features/study/public/game-modes/catalog.ts'
import { defaultGmfFilters, filterGameModes } from '../../../app/features/study/public/game-modes/filters.ts'
import { normalizeRangeTextForCfr } from '../../../app/features/study/public/ranges/normalize.ts'
import { buildActionRailNodes } from '../../../app/features/study/public/spot/action-rail-model.ts'
import { normalizeBrowserSolve, normalizeSpotSolution } from '../../../app/features/study/public/spot/solution-model.ts'
import { actionColorMap, buildMatrixGradient } from '../../../app/features/study/public/strategy/matrix.ts'
import { buildPracticeTrainerHref, parseStudySearchParams } from '../../../app/features/study/public/url.ts'
import { DEFAULT_SOLVED_NLH_SPOT as DEFAULT_OFFLINE_SPOT } from '../../../app/features/study/public/spot/default-solved-spot.ts'

describe('Study Solution Browser, GMF, Reports & PLO UI', () => {
  test('SSR renders canonical Study, legacy Solutions and Play while removed sections return 404', async () => {
    const routesToCheck: Array<[string, string[]]> = [
      [
        '/study/strategy',
        [
          'rw-spot-bar',
          'rw-action-rail',
          'rw-matrix-13x13',
          'rw-felt-box',
          'data-tst="floating_gmf_selector"',
          'data-tst="gmf_selector_opener"',
          'data-tst="matrix-display-strategy"',
          'data-tst="matrix-display-ranges"',
          'data-tst="tab_breakdown"',
          'data-tst="tab_reports"',
          'data-tst="study-range-settings-open"',
          'data-tst="study-right-inspector"',
          '当前节点暂无策略数据。',
          'data-tst="study-section-filters"',
          'data-tst="study-poker-table"',
          'id="study-data-overview"',
        ],
      ],
      ['/study/reports', ['id="study-data-reports"', 'data-tst="study-report-filters"', '全部翻牌']],
      ['/solutions?strategy_view=strategy', ['id="study-data-overview"', 'rw-matrix-13x13']],
      ['/solutions?strategy_view=reports', ['翻牌聚合', '全部翻牌', '子集 25', '彩虹面', 'rw-matrix-13x13']],
      ['/study/breakdown', ['成牌/听牌', 'id="study-data-breakdown"', '当前节点暂无策略数据。', 'rw-matrix-13x13']],
      ['/study/custom?data_tab=reports', ['id="study-data-reports"', 'data-tst="study-report-filters"', 'data-tst="study-range-settings-open"']],
      ['/solutions/plo', ['PLO4', 'PLO5', 'PLO4Cash6m500zSimpleAI', 'data-tst="plo-custom-board"']],
      ['/play', ['本地扑克练习', '进入 GTO 训练器', '打开手牌复盘']],
    ]

    for (const [path, tokens] of routesToCheck) {
      const res = await router.fetch(new Request(`http://127.0.0.1${path}`))
      expect(res.status).toBe(200)
      const html = await res.text()
      for (const tok of tokens) {
        expect(html).toContain(tok)
      }
      expect(html).not.toContain('data-tst="study-range-settings-dialog"')
      expect(html).not.toContain('data-tst="study-solver-settings-dialog"')
      if (path === '/study/strategy') {
        expect(html).not.toContain('data-tst="study-report-filters"')
      }
      if (path === '/solutions/plo') {
        expect(html).not.toContain('data-tst="plo-study-result"')
      }
    }

    for (const removed of ['/study/plans', '/study/coaching', '/study/spot', '/coaching/previous', '/weekly-practice', '/study-plans/dashboard']) {
      const res = await router.fetch(new Request(`http://127.0.0.1${removed}`))
      expect({ removed, status: res.status }).toEqual({ removed, status: 404 })
    }
  })

  test('Study renders the same settled and current pot values as the Trainer for the recorded flop', async () => {
    const query = 'gametype=Cash6mGeneral_6mNL50R50&depth=100&preflop_actions=F-F-F-R2.5-F-R7-C&board=AsKd7c&flop_actions=B20'
    const response = await router.fetch(new Request('http://127.0.0.1/study/strategy?' + query))
    expect(response.status).toBe(200)
    const html = await response.text()
    expect(html.match(/<[^>]*data-tst="table-pot"[^>]*>/)?.[0]).toContain('data-amount-bb="17.4"')
    expect(html.match(/<[^>]*data-tst="table-collected-pot"[^>]*>/)?.[0]).toContain('data-amount-bb="14.5"')
    const chips = html.match(/<[^>]*data-tst="table-seat-chips"[^>]*>/g) ?? []
    expect(chips).toHaveLength(1)
    expect(chips[0]).toContain('data-chip-seat="BB"')
    expect(chips[0]).toContain('data-amount-bb="2.9"')
  })

  test('range export preserves different suit weights within the same hand class', () => {
    const result = classicRangeExport([
      { combo: 'AsAh', weight: 0.9 }, { combo: 'AdAc', weight: 0.0001 }, { combo: '8s7h', weight: 1 },
    ], '8s7h6d2c3s', { cards: (text) => cards(text).filter((card): card is number => typeof card === 'number'), cardText })
    expect(result).toEqual({ text: 'AsAh:0.9, AdAc:0.0001', count: 2 })
  })

  test('direct multiway preflop requests SSR the action preview before hydration', async () => {
    const res = await router.fetch(new Request(
      'http://127.0.0.1/study/strategy?gametype=Cash6mGeneral_6mNL50R50&depth=100&preflop_actions=R2.5-F-F-C-C&history_spot=5',
    ))
    expect(res.status).toBe(200)
    const html = await res.text()
    expect(html).toContain('data-tst="study-action-preview"')
    expect(html).toContain('aria-label="169 手牌矩阵（暂无策略）"')
    expect(html.match(/data-hand="[2-9TJQKA]{2}[so]?"/g)).toHaveLength(169)
    expect(html).toContain('data-tst="study-poker-table"')
    expect(html).toContain('data-action-code="C"')
    const cards = [...html.matchAll(/data-tst="(study-matrix-display|study-section-filters|study-inline-nodelock)"/g)]
    expect(cards.map(([, id]) => id)).toEqual(['study-matrix-display', 'study-section-filters', 'study-inline-nodelock'])
    expect(html).toMatch(/<button\b(?=[^>]*data-tst="matrix-display-strategy")(?=[^>]*\bdisabled(?:[\s=>]))/)
    expect(html).toMatch(/<fieldset\b(?=[^>]*rw-study-hand-filters)(?=[^>]*\bdisabled(?:[\s=>]))/)
    expect(html).not.toContain('data-tst="study-custom-settings"')
    expect(html).not.toContain('data-preview-hand="')
    expect(html).toContain('data-tst="study-range-settings-open"')
    expect(html).not.toContain('多人翻前暂不支持')
    expect(html).not.toContain('data-tst="study-apply-nodelock"')
    expect(html).not.toContain('data-tst="cfr_solve_btn"')
    expect(html).not.toContain('data-tst="shrtbtn_practice_spot"')
    expect(html).not.toContain('data-tst="matrix-action-frequency-')
  })

  test('direct postflop requests SSR the requested board without the bundled strategy', async () => {
    const response = await router.fetch(new Request(
      'http://127.0.0.1/study/strategy?gametype=Cash6mGeneral_6mNL25R25&depth=30&preflop_actions=F-C-C-R2.5-C-F-C-C&board=5sKs6c',
    ))
    expect(response.status).toBe(200)
    const html = await response.text()
    const boardHtml = html.match(/<div\b[^>]*data-tst="table-board"[^>]*>(.*?)<\/div>/s)?.[1] ?? ''
    const boardCards = [...boardHtml.matchAll(/data-suit="([shdc])"[^>]*><span>([2-9TJQKA])<\/span>/g)]
    expect(boardCards.map(([, suit, rank]) => rank + suit)).toEqual(['5s', 'Ks', '6c'])
    expect(html).toContain('aria-label="169 手牌矩阵（暂无策略）"')
    expect(html).toContain('正在载入当前节点…')
    for (const staleValue of ['Bet 1.81', '58.7%', 'data-tst="matrix-action-frequency-', 'data-tst="study-section-summary"',
      'data-tst="study-section-hands"', 'data-tst="shrtbtn_practice_spot"']) {
      expect(html).not.toContain(staleValue)
    }
  })

  test('Study client modules make zero /api/solve* calls and contain no paywall locks', async () => {
    const directory = join(projectRoot, 'app/features/study/public')
    const modules = [...new Bun.Glob('**/*.{ts,tsx}').scanSync(directory)]
    expect(modules).toContain('page.tsx')
    for (const file of modules) {
      const src = await Bun.file(join(directory, file)).text()
      expect(src).not.toMatch(/\/api\/solve/)
      expect(src).not.toMatch(/routes\.api\.solve/)
      expect(src).not.toContain('升级为高级版')
      expect(src).not.toContain('breakdown_table_upgrade_btn')
    }
  })

  test('parseStudySearchParams & buildPracticeTrainerHref preserve Study query parameters', () => {
    const parsed = parseStudySearchParams(
      '?strategy_view=reports&gametype=Cash6mGeneral_6mNL50R50&depth=100&board=AsKd7c&preflop_actions=F-F-F-R2.5-F-C&flop_actions=X&history_spot=1',
    )
    expect(parsed.tab).toBe('strategy')
    expect(parsed.dataTab).toBe('reports')
    expect(parsed.gametype).toBe('Cash6mGeneral_6mNL50R50')
    expect(parsed.depth).toBe('100')
    expect(parsed.board).toBe('AsKd7c')
    expect(parsed.flopActions).toBe('X')
    expect(parsed.historySpot).toBe(1)

    const aiParsed = parseStudySearchParams(
      '?solution_type=custom&dialogs=create-custom-solution',
    )
    expect(aiParsed.tab).toBe('custom')
    expect(aiParsed.openCreateDialog).toBe(true)
    const combined = parseStudySearchParams('?strategy_view=ranges&data_tab=reports', 'ranges')
    expect(combined.tab).toBe('ranges')
    expect(combined.dataTab).toBe('reports')

    const trainerUrl = buildPracticeTrainerHref({
      gametype: 'Cash6mGeneral_6mNL25R25',
      depth: '30',
      board: 'Ts7h3s',
      preflopActions: 'F-F-R2.5-F-F-R7-C',
      historySpot: 0,
      actorPos: 'CO',
      villainPos: 'BB',
    })
    expect(trainerUrl).toContain('/practice/trainer?')
    expect(trainerUrl).toContain('fh_start_spot=custom_spot')
    expect(trainerUrl).toContain('gametype=Cash6mGeneral_6mNL25R25')
    expect(trainerUrl).toContain('board=Ts7h3s')
    expect(trainerUrl).toContain('preflop_actions=F-F-R2.5-F-F-R7-C')
  })

  test('Study SSR opens the library filters by default', async () => {
    const response = await router.fetch(new Request('http://127.0.0.1/study/strategy'))
    expect(response.status).toBe(200)
    expect(await response.text()).toMatch(/<details [^>]*\bopen\b[^>]*data-tst="gmf-library-filters"/)
  })

  test('filterGameModes filters GMF catalog accurately across Format, Type, Players, Stack, Style, Search & Starred', () => {
    const starred = new Set(['Cash6mGeneral_6mNL25R25'])
    expect(
      filterGameModes(DEFAULT_GAME_MODES, { ...defaultGmfFilters(), format: 'Mtt' }, '', starred, false).map(
        (m) => m.id,
      ),
    ).toEqual(['Mtt8mClassic_Ante40', 'Mtt8mClassic_Regular25', 'Mtt8mAnte_60bb', 'Mtt8mPko_Pko40'])

    expect(
      filterGameModes(
        DEFAULT_GAME_MODES,
        { ...defaultGmfFilters(), format: 'Cash', stackBb: 30, preflopStyle: 'General' },
        'NL25',
        starred,
        true,
      ).map((m) => m.id),
    ).toEqual(['Cash6mGeneral_6mNL25R25'])

    expect(
      filterGameModes(DEFAULT_GAME_MODES, { ...defaultGmfFilters(), players: 9 }, '', starred, false).map(
        (m) => m.id,
      ),
    ).toEqual(['Cash9mAnte_9mNL100R100'])
  })

  test('bet codes use their configured pot-size color when the available actions change', () => {
    const bets = ['B125', 'B100', 'B75', 'B50', 'B33'].map((code) => ({
      code, label: code, kind: 'bet' as const, totalFreq: 0.2, combosCount: 1,
    }))
    const expected = {
      B125: 'var(--clr-overbet)', B100: 'var(--clr-large)', B75: 'var(--clr-medium)',
      B50: 'var(--clr-small)', B33: 'var(--clr-small)',
    }
    expect(actionColorMap(bets)).toEqual(expected)
    expect(actionColorMap([bets[0]!])).toEqual({ B125: expected.B125 })
  })

  test('Raise colors deepen with amount and share shades for equal sizes', () => {
    const actions = [
      { code: 'R9', sizeBb: 9 },
      { code: 'R2.6', sizeBb: null },
      { code: 'R2', sizeBb: 2 },
      { code: 'other-2.6', sizeBb: 2.6 },
    ].map((action) => ({ ...action, label: action.code, kind: 'raise' as const, totalFreq: 0.25, combosCount: 1 }))
    const colors = actionColorMap(actions)
    expect(colors.R2).toBe('color-mix(in srgb, var(--clr-R1), white 32.00%)')
    expect(colors['R2.6']).toBe('color-mix(in srgb, var(--clr-R1), white 16.00%)')
    expect(colors['other-2.6']).toBe(colors['R2.6'])
    expect(colors.R9).toBe('var(--clr-R1)')
    const gradient = buildMatrixGradient({ R2: 0.25, 'R2.6': 0.25, R9: 0.5 }, actions)
    expect(gradient).toContain(colors.R2!)
    expect(gradient).toContain(colors['R2.6']!)
    expect(gradient).toContain(colors.R9!)
  })

  test('buildActionRailNodes, buildMatrixGradient & normalizeBrowserSolve support Web Worker CFR + Nodelocking', () => {
    const rail = buildActionRailNodes(DEFAULT_OFFLINE_SPOT)
    expect(rail.preflopSteps.map((s) => s.pos)).toEqual(['UTG', 'HJ', 'CO', 'BTN', 'SB', 'BB'])
    expect(rail.flopSteps.length).toBe(1)
    expect(rail.flopSteps[0]?.options.map((o) => o.code)).toEqual(['X', 'B33', 'B75'])

    const grad = buildMatrixGradient(
      { X: 0.5, B33: 0.3, B75: 0.2 },
      DEFAULT_OFFLINE_SPOT.actions,
    )
    expect(grad).toContain('linear-gradient(90deg')
    expect(grad).toContain('var(--clr-X)')
    expect(grad).toContain('var(--clr-small)')
    expect(grad).toContain('var(--clr-medium)')

    const solved = solveCustomSpotInBrowser({
      board: 'Ts7h3sJh',
      pot: 14.5,
      stack: 23,
      oopRange: normalizeRangeTextForCfr('AA,KK,QQ,AKs,QJs'),
      ipRange: normalizeRangeTextForCfr('JJ+,AQs+,KQs,JTs'),
      betSizes: [33, 75],
      iterations: 120,
      actor: 'OOP',
      locks: [{ hand: 'AA', probs: { X: 0, B33: 1, B75: 0 } }],
    })
    const normalized = normalizeBrowserSolve(solved, {
      gametype: 'Cash6mGeneral_6mNL25R25',
      depth: '30',
      preflopActions: 'F-F-R2.5-F-F-R7-C',
      flopActions: 'X-B33-C',
      turnActions: '',
      riverActions: '',
      historySpot: 3,
    })
    expect(normalized.solvedInBrowser).toBe(true)
    expect(normalized.exactPrecomputed).toBe(false)
    expect(normalized.street).toBe('turn')
    expect(normalized.matrix.AA?.locked).toBe(true)
    expect(normalized.matrix.AA?.probs.B33).toBeCloseTo(1, 3)
  })

  test('queries the packaged GTO library via versionless solutions/game-modes endpoints and isolates saved spots CRUD', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'rw-study-v4-'))
    const wbPath = join(dir, 'wb.sqlite')
    const gtoPath = join(projectRoot, 'data/gto-library.sqlite')
    const storage = createDrizzleStorageContext({
      workbenchDbPath: wbPath,
      gtoDbPath: gtoPath,
      readonlyGto: true,
      seedDefaults: true,
    })
    const app = createAppRouter({ storage })
    try {
      const modesRes = await (await app.fetch(new Request('http://127.0.0.1/game-modes/'))).json()
      expect(modesRes.results.length).toBeGreaterThanOrEqual(12)

      const spotRes = await (
        await app.fetch(
          new Request(
            'http://127.0.0.1/solutions/spot-solution/?gametype=Cash6mGeneral_6mNL25R25&depth=30&preflop_actions=F-F-F-R2.5-F-C&board=Ts7h3s&history_spot=0',
          ),
        )
      ).json()
      expect(spotRes.found).toBe(true)
      expect(spotRes.precomputed).toBe(true)
      expect(spotRes.fallbackToClientSolver).toBe(false)
      expect(spotRes.spot.solverSource).toBe('baseline_fallback')
      const opening = await (await app.fetch(new Request(
        'http://127.0.0.1/solutions/spot-solution/?gametype=Cash6mGeneral_6mNL25R25&depth=30&history_spot=0',
      ))).json()
      expect(opening.spot.solverSource).toBe('sampled_mccfr')
      expect(opening.spot.sampleEvidence).toBeDefined()
      const norm = normalizeSpotSolution(spotRes.spot)
      expect(Object.keys(norm.matrix)).toHaveLength(169)

      // Custom turn card outside precomputed library signals Web Worker CFR fallback
      const missRes = await (
        await app.fetch(
          new Request(
            'http://127.0.0.1/solutions/spot-solution/?gametype=Cash6mGeneral_6mNL25R25&depth=30&preflop_actions=F-F-F-R2.5-F-C&board=Ts7h3s2d&history_spot=3',
          ),
        )
      ).json()
      expect(missRes.found).toBe(false)
      expect(missRes.fallbackToClientSolver).toBe(true)

      // Aggregated reports returns full 85-flop hybrid pool (native CFR + baseline fallback) and supports texture filters
      const repAll = await (
        await app.fetch(
          new Request(
            'http://127.0.0.1/solutions/aggregated-reports/?gametype=Cash6mGeneral_6mNL50R50&depth=100&preflop_actions=F-F-F-R2.5-F-C&subset=85',
          ),
        )
      ).json()
      expect(repAll.total).toBe(85)

      const repSub25 = await (
        await app.fetch(
          new Request(
            'http://127.0.0.1/solutions/aggregated-reports/?gametype=Cash6mGeneral_6mNL50R50&depth=100&preflop_actions=F-F-F-R2.5-F-C&subset=25&suitClass=rainbow',
          ),
        )
      ).json()
      expect(repSub25.total).toBeGreaterThan(0)
      expect(repSub25.total).toBeLessThan(repAll.total)

      // Saved Spots create, list & delete
      const createRes = await app.fetch(
        new Request('http://127.0.0.1/solutions/saved-spots/', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name: 'CO vs BB Ts7h3s',
            gametype: 'Cash6mGeneral_6mNL25R25',
            depth: '30',
            urlQuery: 'board=Ts7h3s',
            configJson: '{"board":"Ts7h3s"}',
            starred: true,
          }),
        }),
      )
      expect(createRes.status).toBe(201)
      const created = await createRes.json()
      const listRes = await (
        await app.fetch(new Request('http://127.0.0.1/solutions/saved-spots/'))
      ).json()
      expect(listRes.results.some((s: any) => s.id === created.id)).toBe(true)

      const delRes = await app.fetch(
        new Request(`http://127.0.0.1/solutions/saved-spots/${created.id}/`, { method: 'DELETE' }),
      )
      expect(delRes.status).toBe(200)
    } finally {
      storage.close()
      Bun.gc(true)
      rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 })
    }
  })
})
