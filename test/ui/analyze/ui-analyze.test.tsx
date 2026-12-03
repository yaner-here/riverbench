/** @jsxImportSource remix/component */
import { describe, expect, test } from 'bun:test'
import type { RemixNode } from 'remix/component'
import { renderToStream } from 'remix/component/server'
import { AnalyzeFilterBar } from '../../../app/features/analyze/public/filters/filter-bar.tsx'
import { HandsTableView } from '../../../app/features/analyze/public/hands/hands-view.tsx'
import { HandReplayDrawer } from '../../../app/features/analyze/public/replay/drawer.tsx'
import { ReportsView } from '../../../app/features/analyze/public/reports/gto-reports.tsx'
import { ResultsView } from '../../../app/features/analyze/public/reports/results-view.tsx'
import { StatsView } from '../../../app/features/analyze/public/reports/stats-view.tsx'
import { UploadsView } from '../../../app/features/analyze/public/uploads/uploads-view.tsx'
import { TAG_COLORS, createDefaultFilterState } from '../../../app/features/analyze/public/filters/filter-state.ts'
import { buildPracticeDeepLink, buildStudyDeepLink } from '../../../app/features/analyze/public/hands/deep-links.ts'
import { DEFAULT_COLUMNS } from '../../../app/features/analyze/public/hands/hand-columns.ts'
import { router } from '../../../app/router.ts'
import { LocaleScope } from '../../../app/ui/public/i18n/locale-scope.tsx'
import type { AnalysisBatchRecord, GtoReportMetricRow, HandResultsSummary, HandStatsSummary } from '../../../app/data/public/hand-history-types.ts'
import { makeSampleHand } from '../../fixtures/analyze-hand.ts'

const resolveClientEntry = async (_id: string, component: { name: string }) => ({
  href: '/test/analyze.js',
  exportName: component.name,
  importMap: { imports: {} },
  preloads: [],
})

async function renderHtml(node: RemixNode) {
  return await new Response(renderToStream(node, { resolveClientEntry })).text()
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
      expect(html).toContain('现金桌')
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
        expect(html).toContain('分析报告 · 结果 / 统计 / GTO 报告')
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
        for (const text of ['翻前', '翻牌', '转牌', '河牌', 'OOP', 'IP', '仅 VPIP', '率先加注（RFI）', '面对 RFI', '跟注 RFI', '面对 RFI 弃牌', '面对 RFI 再加注']) {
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
    expect(resultsHtml).toContain('盈亏 (BB)')
    expect(resultsHtml).toContain('全下 EV (BB)')
    expect(resultsHtml).toContain('摊牌盈亏 (BB)')
    expect(resultsHtml).toContain('非摊牌盈亏 (BB)')
    expect(resultsHtml).toContain('results-heatmap-cell-AKs')
    expect(resultsHtml).toContain('盈亏走势图')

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
    const renderReports = (locale: 'zh' | 'en') => renderHtml(
      <LocaleScope locale={locale}>
        <ReportsView
          metrics={metrics}
          loading={false}
          streetFilter="all"
          diffFilter="all"
          valuesMode="relative"
          formatFilter=""
          selectedStatKey="VPIP"
          onChangeFilter={noop}
        />
      </LocaleScope>,
    )
    const reportsHtml = await renderReports('zh')
    expect(reportsHtml).toContain('open-stat-VPIP')
    expect(reportsHtml).toContain('stat-diff-VPIP')
    expect(reportsHtml).toContain('stat-diff-LIMP')
    expect(reportsHtml).toMatch(/stat-diff-VPIP[^>]*color:\s*var\(--app-clr-best_move\)[^>]*>-32\.6%/)
    expect(reportsHtml).toMatch(/stat-diff-LIMP[^>]*color:\s*var\(--app-clr-mistake\)[^>]*>\+41\.1%/)
    expect(reportsHtml).toContain('reports-position-chart')
    expect(reportsHtml).toContain('翻牌前自愿投入底池的频率')
    expect(reportsHtml).toContain('VPIP 专业提示测试')
    const englishReports = await renderReports('en')
    expect(englishReports).toContain('How often a player voluntarily puts money into the pot preflop')
    expect(englishReports).toContain('Practice preflop ranges by position')
    expect(englishReports).toContain('reports-position-chart')
  })
})
