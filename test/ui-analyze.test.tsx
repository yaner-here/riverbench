/** @jsxImportSource remix/component */
import { describe, expect, test } from 'bun:test'
import { createReplaySelection } from '../app/actions/analyze/public/analyze-replay-selection.ts'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { RemixNode } from 'remix/component'
import { renderToStream } from 'remix/component/server'

import { AnalyzeFilterBar } from '../app/actions/analyze/public/analyze-filters.tsx'
import { HandsTableView } from '../app/actions/analyze/public/analyze-hands-view.tsx'
import { HandReplayDrawer } from '../app/actions/analyze/public/analyze-replay-drawer.tsx'
import { ReportsView } from '../app/actions/analyze/public/analyze-reports-view.tsx'
import { ResultsView } from '../app/actions/analyze/public/analyze-results-view.tsx'
import { StatsView } from '../app/actions/analyze/public/analyze-stats-view.tsx'
import { UploadsView } from '../app/actions/analyze/public/analyze-uploads-view.tsx'
import {
  TAG_COLORS,
  buildApiFilterPayload,
  buildFilteredHandsCsv,
  buildHandsCsv,
  buildPracticeDeepLink,
  buildStudyDeepLink,
  createDefaultFilterState,
  parseActionsByStreet,
  parseCardPairs,
  parseHandReplay,
} from '../app/actions/analyze/public/analyze-types.ts'
import { DEMO_BATCHES } from '../app/actions/analyze/public/analyze-demo-hands.ts'
import { DEFAULT_COLUMNS } from '../app/actions/analyze/public/hand-columns.ts'
import { openGtoLibrarySqlite } from '../app/data/storage/drizzle/connection.ts'
import { gtoGameModes } from '../app/data/storage/drizzle/gto-schema.ts'
import { createDrizzleStorageContext } from '../app/data/storage/index.ts'
import { createAppRouter, router } from '../app/router.ts'
import type {
  AnalysisBatchRecord,
  GtoReportMetricRow,
  HandHistoryRecord,
  HandResultsSummary,
  HandStatsSummary,
} from '../app/data/public/hand-history-types.ts'

const resolveClientEntry = async (_id: string, component: { name: string }) => ({
  href: '/test/analyze.js',
  exportName: component.name,
  importMap: { imports: {} },
  preloads: [],
})

async function renderHtml(node: RemixNode) {
  return await new Response(renderToStream(node, { resolveClientEntry })).text()
}

test('CSV export consumes every filtered page and writes one header', async () => {
  const ids = Array.from({ length: 501 }, (_, index) => `hand-${index}`)
  const sizes: number[] = []
  const chunks = await buildFilteredHandsCsv(ids, async (pageIds) => {
    sizes.push(pageIds.length)
    return pageIds.toReversed().map((id) => makeSampleHand({ id }))
  })
  expect(sizes).toEqual([500, 1])
  expect(chunks.join('').trimEnd().split('\r\n').slice(1).map((row) => row.split(',')[0])).toEqual(ids.map((id) => `"${id}"`))
  expect(await buildFilteredHandsCsv([], async () => [])).toEqual([])
  await expect(buildFilteredHandsCsv(['deleted'], async () => [])).rejects.toThrow('手牌列表已变化')
})

test('stale replay responses cannot overwrite a newer selection or reopen a closed drawer', async () => {
  const requests = new Map<string, ReturnType<typeof Promise.withResolvers<HandHistoryRecord>>>()
  const displayed: Array<string | null> = []
  let errors = 0
  const replay = createReplaySelection({
    signal: new AbortController().signal,
    fetchHand: (id) => {
      const pending = Promise.withResolvers<HandHistoryRecord>()
      requests.set(id, pending)
      return pending.promise
    },
    showHand: (hand) => displayed.push(hand?.id ?? null),
    showError: () => { errors++ },
  })
  const first = replay.load('first')
  const second = replay.load('second')
  requests.get('second')!.resolve(makeSampleHand({ id: 'second' }))
  await second
  requests.get('first')!.resolve(makeSampleHand({ id: 'first' }))
  await first
  const failing = replay.load('failing')
  const closing = replay.load('closing')
  replay.select(null)
  requests.get('failing')!.reject(new Error('superseded'))
  requests.get('closing')!.resolve(makeSampleHand({ id: 'closing' }))
  await Promise.all([failing, closing])
  expect(displayed).toEqual(['second', null])
  expect(errors).toBe(0)
})

function makeSampleHand(overrides: Partial<HandHistoryRecord> = {}): HandHistoryRecord {
  return {
    id: 'hand-1',
    userId: 'user-demo-player',
    batchId: 'batch-1',
    site: 'PokerStars',
    format: 'Cash',
    playersCount: 6,
    stakes: '0.5/1',
    rake: '1.5',
    heroNickname: 'Hero',
    heroPos: 'BTN',
    villainPos: 'BB',
    relPos: 'IP',
    holeCards: 'AsKs',
    handClass: 'AKs',
    board: 'Ah7d2c9s4h',
    streetReached: 'river',
    potType: 'SRP',
    heroPreflopAction: 'made_rfi',
    aggression: 'Raiser',
    effStackBb: 100,
    potBb: 49.1,
    winLossBb: 23.3,
    allInEvBb: 23.29,
    wonWithSdBb: 23.3,
    wonWithoutSdBb: 0,
    evLossBb: 0.04,
    evLossPct: 0.1,
    gtoResult: 'best',
    gtoScore: 94.0,
    freqDiffPct: 6.0,
    status: 'solved',
    actionsJson: JSON.stringify([
      { street: 'preflop', actions: [{ player: 'Hero', type: 'raise', amountBb: 2.5 }] },
      { street: 'flop', actions: [{ player: 'Hero', type: 'bet', amountBb: 1.8 }] },
      { street: 'turn', actions: [{ player: 'Hero', type: 'bet', amountBb: 6.0 }] },
      { street: 'river', actions: [{ player: 'Hero', type: 'bet', amountBb: 14.0 }] },
    ]),
    replayJson: JSON.stringify({
      hole: ['As', 'Ks'],
      board: ['Ah', '7d', '2c', '9s', '4h'],
      heroPos: 'BTN',
      villainPos: 'BB',
      potBb: 49.1,
      steps: [
        { street: 'preflop', player: 'Hero', type: 'raise', amount: 1.5, to: 2.5 },
        { street: 'flop', player: 'Hero', type: 'bet', amount: 1.8 },
        { street: 'turn', player: 'Hero', type: 'bet', amount: 6.0 },
        { street: 'river', player: 'Hero', type: 'bet', amount: 14.0 },
      ],
    }),
    rawText: 'PokerStars Hand #9101001',
    tag: 'Value Barrel',
    tagColor: 'green',
    note: 'Good triple barrel on dry Ace-high runout',
    playedAt: Date.UTC(2026, 10, 19),
    createdAt: Date.UTC(2026, 10, 19),
    ...overrides,
  }
}

function withIsolatedApp(run: (app: ReturnType<typeof createAppRouter>) => Promise<void>) {
  const dir = mkdtempSync(join(tmpdir(), 'rw-ui-analyze-'))
  const gtoPath = join(dir, 'gto.sqlite')
  const wbPath = join(dir, 'wb.sqlite')

  const gtoSeed = openGtoLibrarySqlite(gtoPath, { readonly: false })
  try {
    gtoSeed.db
      .insert(gtoGameModes)
      .values({
        id: 'Cash6mGeneral_6mNL50R50',
        variant: 'nlholdem',
        format: 'Cash',
        gameType: 'regular',
        players: 6,
        stackBb: 100,
        treeStyle: 'General',
        stakes: 'NL50',
        openSize: '2.5x',
        cashDrop: 'none',
        name: 'Cash • 6Max • NL50',
        isDefault: 1,
        nodeCount: 0,
        spotCount: 0,
      })
      .run()
  } finally {
    gtoSeed.sqlite.close()
  }

  const storage = createDrizzleStorageContext({
    workbenchDbPath: wbPath,
    gtoDbPath: gtoPath,
    readonlyGto: true,
    seedDefaults: true,
  })
  const app = createAppRouter({ storage })
  return run(app).finally(() => {
    storage.close()
    Bun.gc(true)
    try {
      rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 })
    } catch {}
  })
}

describe('Analyze Workspace SSR & UI parity', () => {
  test('all canonical Analyze routes render 200 with unified 3-item left rail, active aria-current, and merged reports view', async () => {
    const railHrefs = ['/analyze/v4/hands/table', '/analyze/reports', '/analyze/v4/uploads/all']
    const cases: Array<[string, string, string, boolean]> = [
      ['/analyze/v4/hands/table', '/analyze/v4/hands/table', '手牌', false],
      ['/analyze/v4/hands/results', '/analyze/reports', '分析报告', true],
      ['/analyze/v4/hands/stats', '/analyze/reports', '分析报告', true],
      ['/analyze/reports/general/preflop/VPIP', '/analyze/reports', '分析报告', true],
      ['/analyze/results', '/analyze/reports', '分析报告', true],
      ['/analyze/stats', '/analyze/reports', '分析报告', true],
      ['/analyze/reports', '/analyze/reports', '分析报告', true],
      ['/analyze/v4/uploads/all', '/analyze/v4/uploads/all', '上传', false],
    ]

    for (const [url, activeHref, label, isUnifiedReports] of cases) {
      const res = await router.fetch(new Request(`http://127.0.0.1${url}`))
      expect(res.status).toBe(200)
      const html = await res.text()
      expect(html).toContain('class="rw-left-rail"')
      expect(html).toContain(label)
      expect(html).toContain('Cash')
      expect(html).toContain('MTT')
      expect(html).toContain('RiverBench')
      for (const target of railHrefs) {
        expect(html).toContain(`href="${target}"`)
      }
      expect(html).toMatch(new RegExp(`href="${activeHref}"[^>]*aria-current="page"`))
      if (isUnifiedReports) {
        expect(html).toContain('data-tst="analyze-unified-reports"')
        expect(html).toContain('data-tst="analyze-section-results"')
        expect(html).toContain('data-tst="analyze-section-stats"')
        expect(html).toContain('data-tst="analyze-section-gto-reports"')
        expect(html).toContain('data-tst="winnings-chart"')
        expect(html).toContain('data-tst="statistics-gto-score"')
        expect(html).toContain('GTO 报告 · GTO Reports')
      }
    }
  })

  test('all 6 filter popovers and Saved Filters dropdown render complete filter options', async () => {
    const baseFilters = createDefaultFilterState()
    const noop = () => {}

    for (const popoverId of ['streets', 'details', 'stats', 'holeCards', 'gameType', 'other'] as const) {
      const html = await renderHtml(
        <AnalyzeFilterBar
          filters={baseFilters}
          openPopover={popoverId}
          totalMatched={12}
          savedFilters={[
            {
              id: 'sf-1',
              userId: 'user-demo-player',
              scope: 'analyze',
              name: '3-Bet IP Spots',
              filterJson: JSON.stringify({ potTypes: ['3-Bet'], relPos: 'IP' }),
              createdAt: Date.now(),
            },
          ]}
          savedMenuOpen={popoverId === 'other'}
          savingFilter={false}
          onTogglePopover={noop}
          onClosePopovers={noop}
          onChangeFilters={noop}
          onApplyFilters={noop}
          onResetFilters={noop}
          onToggleSavedMenu={noop}
          onSaveFilter={noop}
          onLoadSavedFilter={noop}
          onDeleteSavedFilter={noop}
        />,
      )

      expect(html).toContain('应用筛选')
      expect(html).toContain('已筛选出12个牌局')
      if (popoverId === 'streets') {
        for (const text of ['翻前', '翻牌', '转牌', '河牌', 'OOP', 'IP', '仅 VPIP', '做了 RFI', '面对 RFI', '跟注的 RFI', '弃牌给 RFI', '加注 vs RFI']) {
          expect(html).toContain(text)
        }
      }
      if (popoverId === 'details') {
        for (const text of ['起始筹码范围', '加注者', '跟注者', '25+']) {
          expect(html).toContain(text)
        }
      }
      if (popoverId === 'stats') {
        for (const text of ['最佳行动', '正确行动', '存疑超低频行动', '错误行动', '巨大错误', '完全解算', '不支持筹码深度']) {
          expect(html).toContain(text)
        }
      }
      if (popoverId === 'holeCards') {
        expect(html).toContain('filter-hole-card-AA')
        expect(html).toContain('filter-hole-card-AKs')
        expect(html).toContain('filter-hole-card-72o')
      }
      if (popoverId === 'gameType') {
        for (const text of ['PokerStars', 'GGPoker', 'WPT', 'RiverBench', '单挑', '6Max', '8Max', '9Max', 'Spin &amp; Go']) {
          expect(html).toContain(text)
        }
      }
      if (popoverId === 'other') {
        for (const tc of TAG_COLORS) expect(html).toContain(tc.label)
        expect(html).toContain('3-Bet IP Spots')
      }
    }
  })

  test('HandsTableView, HandReplayDrawer, ResultsView, StatsView, UploadsView, and ReportsView render complete data-backed UI', async () => {
    const sample = makeSampleHand()
    const noop = () => {}
    const noopAsync = async () => {}

    const handsHtml = await renderHtml(
      <HandsTableView
        rows={[sample]}
        total={1}
        loading={false}
        importingDemo={false}
        columns={DEFAULT_COLUMNS}
        visibleColumnKeys={DEFAULT_COLUMNS.filter((c) => c.defaultVisible).map((c) => c.key)}
        sortBy="playedAt"
        sortDir="desc"
        density="normal"
        page={1}
        pageSize={50}
        savingNote={false}
        onSort={noop}
        onToggleDensity={noop}
        onToggleColumn={noop}
        onReorderColumn={noop}
        onMoveColumnStep={noop}
        onResetColumns={noop}
        onPageChange={noop}
        onOpenReplay={noop}
        onSaveNoteTag={noopAsync}
        onImportDemo={noop}
      />,
    )
    expect(handsHtml).toContain('hands-table-summary-row')
    expect(handsHtml).toContain('hands-table-row-study-button')
    expect(handsHtml).toContain('hands-table-row-practice-button')
    expect(handsHtml).toContain(buildStudyDeepLink(sample)!.replaceAll('&', '&amp;'))
    expect(handsHtml).toContain(buildPracticeDeepLink(sample)!.replaceAll('&', '&amp;'))
    expect(handsHtml).toContain('Value Barrel')
    expect(handsHtml).toContain('导出 CSV')

    const replayHtml = await renderHtml(
      <HandReplayDrawer hand={sample} savingNote={false} onClose={noop} onSaveNoteTag={noopAsync} />,
    )
    expect(replayHtml).toContain('aria-label="手牌实录回放"')
    expect(replayHtml).toContain('rw-felt-box')
    expect(replayHtml).toContain('支持 ← / → 键盘切换')
    expect(replayHtml).toContain('Good triple barrel')

    const resultsData: HandResultsSummary = {
      handsCount: 1,
      netWonBb: 23.3,
      allInEvBb: 23.29,
      wonWithSdBb: 23.3,
      wonWithoutSdBb: 0,
      series: [{ index: 1, handId: sample.id, cumWonBb: 23.3, cumEvBb: 23.29, cumSdBb: 23.3, cumNoSdBb: 0 }],
      matrix: { AKs: { hand: 'AKs', count: 1, winLossBb: 23.3, evBb: 23.29 } },
      recentHands: [sample],
    }
    const resultsHtml = await renderHtml(
      <ResultsView data={resultsData} loading={false} importingDemo={false} onOpenReplay={noop} onImportDemo={noop} />,
    )
    expect(resultsHtml).toContain('WIN/LOSS (BB)')
    expect(resultsHtml).toContain('ALL-IN EV (BB)')
    expect(resultsHtml).toContain('WON WITH SD (bb)')
    expect(resultsHtml).toContain('WON WITHOUT SD (bb)')
    expect(resultsHtml).toContain('results-heatmap-cell-AKs')
    expect(resultsHtml).toContain('Winnings Graph')

    const statsData: HandStatsSummary = {
      handsCount: 1,
      movesCount: 2,
      gtoScorePct: 94.0,
      avgEvLossPer100HandsBb: 4.0,
      avgEvLossPotPct: 0.1,
      evLossPer100MistakesBb: 0,
      freqDiffPct: 6.0,
      byStreet: [
        {
          key: 'river',
          label: 'river',
          totalMoves: 1,
          bestPct: 100,
          correctPct: 0,
          inaccuracyPct: 0,
          mistakePct: 0,
          blunderPct: 0,
          avgEvLossBb: 0.04,
          gtoScorePct: 94,
        },
      ],
      byPreflopAction: [],
      byPosition: [],
      byAggression: [],
    }
    const statsHtml = await renderHtml(
      <StatsView data={statsData} loading={false} importingDemo={false} onImportDemo={noop} />,
    )
    expect(statsHtml).toContain('statistics-tab-moves-by-street')
    expect(statsHtml).toContain('statistics-tab-preflop-actions-table')
    expect(statsHtml).toContain('statistics-tab-positions-table')
    expect(statsHtml).toContain('statistics-tab-aggressor-defender-table')
    expect(statsHtml).toContain('94.0%')

    const batches: AnalysisBatchRecord[] = [
      {
        id: 'b-1',
        userId: 'u-1',
        source: 'PokerStars',
        filename: 'session.txt',
        handCount: 4,
        gradedCount: 4,
        avgGtoScore: 88.5,
        netWonBb: 15.2,
        allInEvBb: 14.9,
        status: 'completed',
        createdAt: Date.UTC(2026, 10, 19),
      },
    ]
    const uploadsHtml = await renderHtml(
      <UploadsView
        batches={batches}
        quota={{ usedHands: 4, limitHands: 100000, totalHands: 4, totalMoves: 8, correctMoves: 7, mistakeMoves: 1 }}
        loading={false}
        uploading={false}
        uploadMessage=""
        uploadError=""
        onUploadFiles={noopAsync}
        onUploadText={async () => true}
        onDeleteBatch={noopAsync}
        onViewBatchHands={noop}
        onImportDemo={noop}
      />,
    )
    expect(uploadsHtml).toContain('session.txt')
    expect(uploadsHtml).toContain('已分析')
    expect(uploadsHtml).toContain('accept=".txt,.hh"')
    expect(uploadsHtml).toContain('4 / 100,000 手牌')

    const metrics: GtoReportMetricRow[] = [
      {
        statKey: 'VPIP',
        label: 'VPIP',
        street: 'preflop',
        heroPct: 37.5,
        gtoPct: 70.1,
        diffPct: -32.6,
        sampleCount: 8,
        byPosition: [{ pos: 'BTN', heroPct: 50, gtoPct: 43.2, diffPct: 6.8, sampleCount: 2 }],
        definition: 'VPIP 定义测试',
        proTip: 'VPIP 专业提示测试',
        articleTitle: 'Preflop Range Morphology',
        articleUrl: '/analyze/guide',
      },
      {
        statKey: 'LIMP',
        label: 'LIMP',
        street: 'preflop',
        heroPct: 47.3,
        gtoPct: 6.2,
        diffPct: 41.1,
        sampleCount: 8,
        byPosition: [{ pos: 'BTN', heroPct: 20, gtoPct: 0, diffPct: 20, sampleCount: 2 }],
        definition: 'LIMP 定义测试',
        proTip: 'LIMP 专业提示测试',
        articleTitle: 'SB Limp Strategy',
        articleUrl: '/study/guide',
      },
    ]
    const reportsHtml = await renderHtml(
      <ReportsView
        metrics={metrics}
        loading={false}
        streetFilter="all"
        diffFilter="all"
        valuesMode="relative"
        formatFilter=""
        selectedStatKey="VPIP"
        onChangeFilter={noop}
      />,
    )
    expect(reportsHtml).toContain('open-stat-VPIP')
    expect(reportsHtml).toContain('stat-diff-VPIP')
    expect(reportsHtml).toContain('stat-diff-LIMP')
    expect(reportsHtml).toMatch(/stat-diff-VPIP[^>]*color:\s*var\(--app-clr-best_move\)[^>]*>-32\.6%/)
    expect(reportsHtml).toMatch(/stat-diff-LIMP[^>]*color:\s*var\(--app-clr-mistake\)[^>]*>\+41\.1%/)
    expect(reportsHtml).toContain('reports-position-chart')
    expect(reportsHtml).toContain('VPIP 定义测试')
    expect(reportsHtml).toContain('VPIP 专业提示测试')
  })

  test('pure helpers parse cards, actions, replay board steps, and CSV safely', () => {
    expect(parseCardPairs('AsKd')).toEqual([
      ['A', 's'],
      ['K', 'd'],
    ])
    expect(parseCardPairs('Ah 7d 2c 9s 4h')).toHaveLength(5)
    const sample = makeSampleHand()
    expect(parseActionsByStreet(sample.actionsJson)).toEqual({
      preflop: 'R2.5',
      flop: 'B1.8',
      turn: 'B6',
      river: 'B14',
    })
    const replay = parseHandReplay(sample)
    expect(replay.steps.map((s) => s.boardVisibleCount)).toEqual([0, 3, 4, 5])
    const csv = buildHandsCsv([makeSampleHand({ note: '=SUM(A1:A2)', tag: '+evil', winLossBb: -15.5 })])
    expect(csv).toContain(`"'=SUM(A1:A2)"`)
    expect(csv).toContain(`"'+evil"`)
    expect(csv).toContain(`"-15.5"`)
    expect(csv).not.toContain(`"'-15.5"`)
  })

  test('H27/H28/M20: parseHandReplay tracks 4-bet pot + dead-blind accurately, stack buckets align [b, b+1), and Practice deep link includes heroPos', async () => {
    const { applyClientRangeRefinements } = await import('../app/actions/analyze/public/analyze-types.ts')
    const fourBetHand = makeSampleHand({
      stakes: '0.5/1',
      potBb: 45.5,
      replayJson: JSON.stringify({
        hole: ['Ad', 'Qd'],
        board: ['Qs', '9c', '4d'],
        heroPos: 'UTG',
        villainPos: 'BTN',
        potBb: 45.5,
        steps: [
          { street: 'preflop', player: 'PlayerSB', type: 'small-blind', amount: 0.5 },
          { street: 'preflop', player: 'PlayerBB', type: 'big-blind', amount: 1.0 },
          { street: 'preflop', player: 'DeadPlayer', type: 'dead-blind', amount: 1.0 },
          { street: 'preflop', player: 'Hero', type: 'raise', amount: 1.5, to: 2.5 },
          { street: 'preflop', player: 'Villain', type: 'raise', amount: 5.5, to: 8.0 },
          { street: 'preflop', player: 'Hero', type: 'raise', amount: 14.0, to: 22.0 },
          { street: 'preflop', player: 'Villain', type: 'call', amount: 14.0 },
          { street: 'flop', player: 'Hero', type: 'bet', amount: 14.0 },
          { street: 'flop', player: 'Villain', type: 'fold' },
          { street: 'flop', player: 'Hero', type: 'refund', amount: 14.0 },
        ],
      }),
    })
    const replay = parseHandReplay(fourBetHand)
    const lastStep = replay.steps[replay.steps.length - 1]!
    expect(lastStep.potEstimateBb).toBe(46.5) // 45.5 + 1.0 dead-blind

    // H28: effStackBuckets [10, 11) alignment
    const f = createDefaultFilterState()
    f.effStackBuckets = [10]
    const matched = applyClientRangeRefinements(
      [makeSampleHand({ id: 'in', effStackBb: 10.6 }), makeSampleHand({ id: 'out', effStackBb: 11.0 })],
      f,
    )
    expect(matched.map((r) => r.id)).toEqual(['in'])

    // M20: Practice deep link includes heroPos and fh_start_spot=preflop when no board
    const pfLink = buildPracticeDeepLink(makeSampleHand({ board: '', heroPos: 'CO' }))
    expect(pfLink).toContain('heroPos=CO')
    expect(pfLink).toContain('fh_start_spot=preflop')
  })
})

describe('Analyze Workspace SQLite API end-to-end persistence', () => {
  test('uploads Demo Batches across PokerStars/GGPoker/RiverBench and powers filters, notes, stats, results, reports, and saved filters', async () => {
    await withIsolatedApp(async (app) => {
      // 1. Upload all 3 demo batches
      const batchIds: string[] = []
      for (const demo of DEMO_BATCHES) {
        const upRes = await app.fetch(
          new Request('http://127.0.0.1/hand-history/upload/', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(demo),
          }),
        )
        expect(upRes.status).toBe(201)
        const upJson = await upRes.json()
        expect(upJson.hands.length).toBeGreaterThan(0)
        batchIds.push(upJson.batch.id)
      }

      // 2. Check batches & quota
      const batchesRes = await (
        await app.fetch(new Request('http://127.0.0.1/hand-history/analysis-batches/'))
      ).json()
      expect(batchesRes.results).toHaveLength(3)
      expect(batchesRes.quota.totalHands).toBe(8)

      // 3. Check 24 columns metadata
      const colsRes = await (
        await app.fetch(new Request('http://127.0.0.1/hand-history/reports/columns/'))
      ).json()
      expect(colsRes.columns).toHaveLength(24)

      // 4. Filter by formatGroup & sites & heroPreflopActions
      const fState = createDefaultFilterState()
      fState.formatGroup = 'RIVERBENCH'
      const arenaHands = await (
        await app.fetch(
          new Request('http://127.0.0.1/hand-history/hands/', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(buildApiFilterPayload(fState)),
          }),
        )
      ).json()
      expect(arenaHands.total).toBe(2)

      // 5. Update inline note & tag color via PATCH /hand-history/hands/note/
      const targetId = arenaHands.rows[0].id
      const patchRes = await app.fetch(
        new Request('http://127.0.0.1/hand-history/hands/note/', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ id: targetId, note: 'Check turn c-bet bluff', tag: 'HU Review', tagColor: 'purple' }),
        }),
      )
      expect(patchRes.status).toBe(200)
      const patched = await patchRes.json()
      expect(patched.tagColor).toBe('purple')
      expect(patched.note).toBe('Check turn c-bet bluff')

      const tagFiltered = await (
        await app.fetch(
          new Request('http://127.0.0.1/hand-history/hands/', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ tagColors: ['purple'] }),
          }),
        )
      ).json()
      expect(tagFiltered.total).toBe(1)
      expect(tagFiltered.rows[0].id).toBe(targetId)

      // 6. Results, Stats, and Reports endpoints
      const resultsRes = await (
        await app.fetch(
          new Request('http://127.0.0.1/hand-history/hands/results/', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({}),
          }),
        )
      ).json()
      expect(resultsRes.handsCount).toBe(8)
      expect(resultsRes.series).toHaveLength(8)

      const statsRes = await (
        await app.fetch(
          new Request('http://127.0.0.1/hand-history/hand-statistics/', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({}),
          }),
        )
      ).json()
      expect(statsRes.handsCount).toBe(8)
      expect(statsRes.byStreet).toHaveLength(4)

      const reportsRes = await (
        await app.fetch(
          new Request('http://127.0.0.1/hand-history/reports/', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ street: 'all', diff: 'all' }),
          }),
        )
      ).json()
      expect(reportsRes.metrics).toHaveLength(12)

      // 7. Saved Filters CRUD (/poker/saved-filters/?scope=analyze)
      const saveFilterRes = await app.fetch(
        new Request('http://127.0.0.1/poker/saved-filters/', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            scope: 'analyze',
            name: 'Purple Tagged',
            filterJson: JSON.stringify({ tagColors: ['purple'] }),
          }),
        }),
      )
      expect(saveFilterRes.status).toBe(201)
      const savedFilter = await saveFilterRes.json()

      const listFiltersRes = await (
        await app.fetch(new Request('http://127.0.0.1/poker/saved-filters/?scope=analyze'))
      ).json()
      expect(listFiltersRes.results.some((r: any) => r.id === savedFilter.id)).toBe(true)

      const delFilterRes = await app.fetch(
        new Request(`http://127.0.0.1/poker/saved-filters/?id=${encodeURIComponent(savedFilter.id)}`, {
          method: 'DELETE',
        }),
      )
      expect(delFilterRes.status).toBe(200)

      // 8. Delete batch cascades hands
      const delBatchRes = await app.fetch(
        new Request(`http://127.0.0.1/hand-history/analysis-batches/?id=${encodeURIComponent(batchIds[2]!)}`, {
          method: 'DELETE',
        }),
      )
      expect(delBatchRes.status).toBe(200)

      const remainingHands = await (
        await app.fetch(
          new Request('http://127.0.0.1/hand-history/hands/', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({}),
          }),
        )
      ).json()
      expect(remainingHands.total).toBe(6)
    })
  })
})
