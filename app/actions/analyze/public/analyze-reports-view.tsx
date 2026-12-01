import { getUiLocale } from '../../../ui/public/locale-scope.tsx'
import { analyzeCopy } from './analyze-copy.ts'
import type { Handle } from 'remix/component'
import { GtoReportFilters, GtoReportMetricList, GtoReportMetricDetail } from './analyze-reports-ui.tsx'
import type { GtoReportMetricRow } from '../../../data/public/hand-history-types.ts'

export interface ReportsViewProps {
  metrics: GtoReportMetricRow[]
  loading: boolean
  embedded?: boolean
  streetFilter: 'all' | 'preflop' | 'flop' | 'turn' | 'river'
  diffFilter: 'all' | 'higher' | 'lower'
  valuesMode: 'relative' | 'diff' | 'gto'
  formatFilter: string
  selectedStatKey: string
  onChangeFilter: (next: {
    street?: 'all' | 'preflop' | 'flop' | 'turn' | 'river'
    diff?: 'all' | 'higher' | 'lower'
    values?: 'relative' | 'diff' | 'gto'
    format?: string
    statKey?: string
  }) => void
}

export function ReportsView(handle: Handle<ReportsViewProps>) {
  let focusedPos = ''

  return () => {
    const copy = analyzeCopy(getUiLocale(handle))
    const {
      metrics,
      loading,
      embedded,
      streetFilter,
      diffFilter,
      valuesMode,
      formatFilter,
      selectedStatKey,
      onChangeFilter,
    } = handle.props

    const activeMetric =
      metrics.find((m) => m.statKey === selectedStatKey) ?? metrics[0] ?? null

    const diffColor = (diff: number | null) =>
      diff === null
        ? 'var(--palette-text-secondary)'
        : diff > 0
          ? 'var(--app-clr-mistake)'
          : diff < 0
            ? 'var(--app-clr-best_move)'
            : 'var(--palette-text-secondary)'

    const fmtDiff = (diff: number | null) =>
      diff === null ? '—' : `${diff > 0 ? '+' : ''}${diff.toFixed(1)}%`

    const onFocusedPosClick = (b: { pos: string; heroPct: number; gtoPct: number | null; diffPct: number | null; sampleCount: number; }) => {
      focusedPos = focusedPos === b.pos ? '' : b.pos
      void handle.update()
    }

    return (
      <div class="flex flex-col gap-4">
        {embedded ? (
          <div class="flex items-center justify-between">
            <h2 class="font-heading text-[16px] font-bold">{copy.gtoReports}</h2>
            {loading ? <span class="text-[12px] text-text-secondary">{copy.refreshing}</span> : null}
          </div>
        ) : null}
        {/* Report Filter Toolbar */}
        <GtoReportFilters
          streetFilter={streetFilter}
          onChangeFilter={onChangeFilter}
          diffFilter={diffFilter}
          valuesMode={valuesMode}
          embedded={embedded}
          formatFilter={formatFilter}
        />

        {/* Left Metric List + Right Detail Chart */}
        <div class="grid gap-4 lg:grid-cols-[360px_minmax(0,1fr)]">
          {/* Metric Pills */}
          <GtoReportMetricList
            loading={loading}
            metrics={metrics}
            activeMetric={activeMetric}
            diffColor={diffColor}
            onChangeFilter={onChangeFilter}
            valuesMode={valuesMode}
            fmtDiff={fmtDiff}
          />

          {/* Selected Metric Chart + By Position + Definition & Pro Tip */}
          {activeMetric ? (
            <GtoReportMetricDetail
              activeMetric={activeMetric}
              diffColor={diffColor}
              fmtDiff={fmtDiff}
              focusedPos={focusedPos}
              onFocusedPosClick={onFocusedPosClick}
            />
          ) : (
            <div class="rw-surface p-8 text-center text-[13px] text-text-secondary">
              {copy.reportSelectMetric}
            </div>
          )}
        </div>
      </div>
    )
  }
}
