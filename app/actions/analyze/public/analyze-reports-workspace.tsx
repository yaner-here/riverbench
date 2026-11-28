import { on, type Handle } from 'remix/component'

import { ReportsView, type ReportsViewProps } from './analyze-reports-view.tsx'
import { ResultsView, type ResultsViewProps } from './analyze-results-view.tsx'
import { StatsView, type StatsViewProps } from './analyze-stats-view.tsx'
import type { HandResultsSummary, HandStatsSummary } from '../../../data/public/hand-history-types.ts'

type AnalyzeReportOverviewProps = {
  resultsData: HandResultsSummary | null
  statsData: HandStatsSummary | null
}

function AnalyzeReportOverview(handle: Handle<AnalyzeReportOverviewProps>) {
  return () => {
    const { resultsData, statsData } = handle.props
    const sampleCount = resultsData?.handsCount ?? statsData?.handsCount

    return (
      <div class="rw-surface flex flex-wrap items-center justify-between gap-3 rounded-lg border border-white/10 bg-paper-elevation1 px-4 py-3">
        <div class="flex flex-wrap items-baseline gap-2.5">
          <h1 class="font-heading text-[18px] font-bold">分析报告 · 结果 / 统计 / GTO 报告</h1>
          {sampleCount !== undefined ? (
            <span data-tst="reports-sample-count" class="text-[12px] text-text-secondary tabular-nums">
              共 {sampleCount} 手样本
            </span>
          ) : null}
        </div>
        <div class="flex flex-wrap items-center gap-1.5" role="navigation" aria-label="分析报告分区跳转">
          {(
            [
              ['analyze-section-results', '结果总览'],
              ['analyze-section-stats', '统计数据'],
              ['analyze-section-gto-reports', 'GTO 报告'],
            ] as const
          ).map(([anchorId, label]) => (
            <button
              key={anchorId}
              type="button"
              data-tst={`jump-${anchorId}`}
              class="rw-btn rw-btn-sm rw-btn-outline"
              mix={on('click', () => {
                document.getElementById(anchorId)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
              })}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
    )
  }
}

type AnalyzeReportsWorkspaceProps = {
  results: Omit<ResultsViewProps, 'embedded' | 'importingDemo' | 'onImportDemo'>
  stats: Omit<StatsViewProps, 'embedded' | 'importingDemo' | 'onImportDemo'>
  reports: Omit<ReportsViewProps, 'embedded'>
  importingDemo: boolean
  demoImportError: string
  hasActiveFilters: boolean
  onImportDemo: () => void
  resultsError: string
  statsError: string
  reportsError: string
  onRetryResults: () => void
  onRetryStats: () => void
  onRetryReports: () => void
}

function ReportLoadError(handle: Handle<{ label: string; message: string; onRetry: () => void }>) {
  return () => {
    const { label, message, onRetry } = handle.props
    return (
      <div class="rw-surface flex flex-wrap items-center justify-between gap-3 p-4">
        <p role="alert">{label}加载失败。{message}</p>
        <button type="button" class="rw-btn rw-btn-sm rw-btn-outline" mix={on('click', onRetry)}>
          重试
        </button>
      </div>
    )
  }
}

export function AnalyzeReportsWorkspace(handle: Handle<AnalyzeReportsWorkspaceProps>) {
  return () => {
    const {
      results, stats, reports, importingDemo, demoImportError, hasActiveFilters, onImportDemo,
      resultsError, statsError, reportsError, onRetryResults, onRetryStats, onRetryReports,
    } = handle.props
    const hasNoMatchingHands = results.data?.handsCount === 0 && stats.data?.handsCount === 0

    return (
      <div data-tst="analyze-unified-reports" class="flex flex-col gap-6">
        {/* Unified Header + Quick Section Anchors */}
        <AnalyzeReportOverview resultsData={results.data} statsData={stats.data} />

        {demoImportError ? (
          <p data-tst="reports-demo-error" role="alert" class="rw-surface p-4 text-[13px]">{demoImportError}</p>
        ) : null}
        {hasNoMatchingHands && hasActiveFilters ? (
          <p class="rw-surface p-4 text-[13px] text-text-secondary">当前筛选未匹配到手牌。</p>
        ) : null}

        {hasNoMatchingHands && !hasActiveFilters ? (
          <div class="rw-surface flex flex-col items-center gap-3 rounded-lg border border-white/10 bg-paper-elevation1 p-7 text-center">
            <div class="text-[15px] font-semibold">尚无站外手牌分析数据</div>
            <p class="text-[12px] text-text-secondary">
              导入手牌历史或一键加载示例手牌，即可在同一页面查看盈亏走势图、13×13 热力图、维度统计与 GTO 偏差报告。
            </p>
            <button
              type="button"
              class="rw-btn rw-btn-md rw-btn-primary"
              data-tst="reports-import-demo-btn"
              disabled={importingDemo}
              mix={on('click', onImportDemo)}
            >
              {importingDemo ? '正在导入…' : '一键导入示例手牌 (Demo Batch)'}
            </button>
          </div>
        ) : null}

        {/* Section 1: Results */}
        <section id="analyze-section-results" data-tst="analyze-section-results" class="scroll-mt-4">
          {resultsError ? (
            <ReportLoadError label="结果总览" message={resultsError} onRetry={onRetryResults} />
          ) : <ResultsView {...results} embedded importingDemo={importingDemo} onImportDemo={onImportDemo} />}
        </section>

        {/* Section 2: Stats */}
        <section
          id="analyze-section-stats"
          data-tst="analyze-section-stats"
          class="scroll-mt-4 border-t border-white/10 pt-5"
        >
          {statsError ? (
            <ReportLoadError label="统计数据" message={statsError} onRetry={onRetryStats} />
          ) : <StatsView {...stats} embedded importingDemo={importingDemo} onImportDemo={onImportDemo} />}
        </section>

        {/* Section 3: GTO Reports */}
        <section
          id="analyze-section-gto-reports"
          data-tst="analyze-section-gto-reports"
          class="scroll-mt-4 border-t border-white/10 pt-5"
        >
          {reportsError ? (
            <ReportLoadError label="GTO 报告" message={reportsError} onRetry={onRetryReports} />
          ) : <ReportsView {...reports} embedded />}
        </section>
      </div>
    )
  }
}
