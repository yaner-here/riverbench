import { getUiLocale } from '../../../ui/public/locale-scope.tsx'
import { analyzeCopy } from './analyze-copy.ts'
import { analyzeReportCopy, reportMetricText } from './analyze-report-copy.ts'
import { on } from 'remix/component'
import type { Handle } from 'remix/component'
import type { GtoReportMetricRow } from '../../../data/public/hand-history-types.ts'

type GtoReportFiltersProps = {
  streetFilter: 'all' | 'flop' | 'turn' | 'river' | 'preflop'
  onChangeFilter: (next: {
    street?: 'all' | 'preflop' | 'flop' | 'turn' | 'river'
    diff?: 'all' | 'higher' | 'lower'
    values?: 'relative' | 'diff' | 'gto'
    format?: string
    statKey?: string
  }) => void
  diffFilter: 'all' | 'higher' | 'lower'
  valuesMode: 'relative' | 'diff' | 'gto'
  embedded: boolean | undefined
  formatFilter: string
}

export function GtoReportFilters(handle: Handle<GtoReportFiltersProps>) {
  return () => {
    const locale = getUiLocale(handle)
    const copy = analyzeCopy(locale)
    const report = analyzeReportCopy(locale)
    const { streetFilter, onChangeFilter, diffFilter, valuesMode, embedded, formatFilter } = handle.props

    return (
      <div class="rw-surface flex flex-wrap items-center justify-between gap-3 rounded-lg border border-white/10 bg-paper-elevation1 p-3">
        <div class="flex flex-wrap items-center gap-3">
          <div class="flex items-center gap-1.5">
            <span class="text-[11px] text-text-secondary">{report.stage}</span>
            <div class="rw-toggle-group">
              {(
                [
                  ['all', copy.all],
                  ['preflop', copy.breakdown.preflop],
                  ['flop', copy.breakdown.flop],
                  ['turn', copy.breakdown.turn],
                  ['river', copy.breakdown.river],
                ] as const
              ).map(([st, label]) => (
                <button
                  key={st}
                  type="button"
                  class="rw-toggle-btn h-7 px-2.5 text-[12px]"
                  aria-pressed={streetFilter === st}
                  data-tst={`report-street-${st}`}
                  mix={on('click', () => onChangeFilter({ street: st }))}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div class="flex items-center gap-1.5">
            <span class="text-[11px] text-text-secondary">{report.vsGto}</span>
            <div class="rw-toggle-group">
              {(
                [
                  ['all', copy.all],
                  ['higher', report.higher],
                  ['lower', report.lower],
                ] as const
              ).map(([df, label]) => (
                <button
                  key={df}
                  type="button"
                  class="rw-toggle-btn h-7 px-2.5 text-[12px]"
                  aria-pressed={diffFilter === df}
                  mix={on('click', () => onChangeFilter({ diff: df }))}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div class="flex items-center gap-1.5">
            <span class="text-[11px] text-text-secondary">{report.values}</span>
            <div class="rw-toggle-group">
              {(
                [
                  ['relative', 'Hero'],
                  ['diff', copy.difference],
                  ['gto', 'GTO'],
                ] as const
              ).map(([vm, label]) => (
                <button
                  key={vm}
                  type="button"
                  class="rw-toggle-btn h-7 px-2.5 text-[12px]"
                  aria-pressed={valuesMode === vm}
                  mix={on('click', () => onChangeFilter({ values: vm }))}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {!embedded ? (
          <label class="flex items-center gap-1.5 text-[12px] text-text-secondary">
            <span>{report.format}</span>
            <select
              aria-label={report.formatFilter}
              value={formatFilter}
              class="h-7 rounded-sm border border-white/15 bg-paper-elevation3 px-2 text-[12px] text-text-primary focus-visible:outline-2 focus-visible:outline-primary-main focus:border-primary-main"
              mix={on('change', (e) => onChangeFilter({ format: e.currentTarget.value }))}
            >
              <option value="" selected={formatFilter === ''}>
                {copy.all}
              </option>
              <option value="Cash" selected={formatFilter === 'Cash'}>
                {copy.formats.CASH}
              </option>
              <option value="MTT" selected={formatFilter === 'MTT'}>
                MTT
              </option>
              <option value="Hu SnG" selected={formatFilter === 'Hu SnG'}>
                Hu SnG
              </option>
            </select>
          </label>
        ) : null}
      </div>
    )
  }
}

type GtoReportMetricListProps = {
  loading: boolean
  metrics: GtoReportMetricRow[]
  activeMetric: GtoReportMetricRow | null
  diffColor: (diff: number | null) => 'var(--palette-text-secondary)' | 'var(--app-clr-mistake)' | 'var(--app-clr-best_move)'
  onChangeFilter: (next: {
    street?: 'all' | 'preflop' | 'flop' | 'turn' | 'river'
    diff?: 'all' | 'higher' | 'lower'
    values?: 'relative' | 'diff' | 'gto'
    format?: string
    statKey?: string
  }) => void
  valuesMode: 'relative' | 'diff' | 'gto'
  fmtDiff: (diff: number | null) => string
}

export function GtoReportMetricList(handle: Handle<GtoReportMetricListProps>) {
  return () => {
    const locale = getUiLocale(handle)
    const copy = analyzeCopy(locale)
    const { loading, metrics, activeMetric, diffColor, onChangeFilter, valuesMode, fmtDiff } = handle.props

    return (
      <div class="rw-surface flex flex-col gap-1.5 rounded-lg border border-white/10 bg-paper-elevation1 p-3">
        <div class="flex items-center justify-between px-1 pb-1">
          <strong class="text-[13px] font-semibold">{copy.reportMetrics}</strong>
          {loading ? <span class="text-[11px] text-text-secondary">{copy.refreshing}</span> : null}
        </div>
        {metrics.length > 0 ? (
          <div class="grid grid-cols-[minmax(0,1fr)_54px_54px_62px] items-center gap-1.5 px-3 pb-0.5 text-[11px] text-text-secondary">
            <span>{copy.metric}</span>
            <span class="text-right">Hero</span>
            <span class="text-right">GTO</span>
            <span class="text-right">{copy.difference}</span>
          </div>
        ) : null}
        {metrics.length === 0 ? (
          loading ? null : <div class="p-3 text-[12px] text-text-secondary">{copy.noMetrics}</div>
        ) : (
          metrics.map((m) => {
            const isActive = activeMetric?.statKey === m.statKey
            const valueColor = m.sampleCount === 0 ? 'var(--palette-text-secondary)' : diffColor(m.diffPct)
            return (
              <button
                key={m.statKey}
                type="button"
                data-tst={`open-stat-${m.statKey}`}
                aria-current={isActive ? 'page' : undefined}
                class={`grid grid-cols-[minmax(0,1fr)_54px_54px_62px] items-center gap-1.5 rounded-md border px-3 py-2 text-left text-[12px] transition-colors ${
                  isActive
                    ? 'border-primary-main/50 bg-primary-main/10 text-text-primary'
                    : 'border-white/5 bg-paper-elevation2 text-text-secondary hover:bg-paper-elevation4 hover:text-text-primary'
                }`}
                mix={on('click', () => onChangeFilter({ statKey: m.statKey }))}
              >
                <span class="truncate font-semibold">{reportMetricText(m, locale).label}</span>
                <span
                  class={`text-right tabular-nums ${valuesMode === 'relative' ? 'font-semibold' : 'font-medium'}`}
                  style={{ color: valueColor }}
                >
                  {m.sampleCount > 0 ? `${m.heroPct.toFixed(1)}%` : '—'}
                </span>
                <span
                  class={`text-right tabular-nums ${valuesMode === 'gto' ? 'font-semibold text-text-primary' : 'opacity-75'}`}
                >
                  {m.gtoPct !== null ? `${m.gtoPct.toFixed(1)}%` : '—'}
                </span>
                <span
                  data-tst={`stat-diff-${m.statKey}`}
                  class={`text-right tabular-nums ${valuesMode === 'diff' ? 'font-bold' : 'font-semibold'}`}
                  style={{ color: valueColor }}
                >
                  {m.sampleCount > 0 && m.diffPct !== null ? fmtDiff(m.diffPct) : '—'}
                </span>
              </button>
            )
          })
        )}
      </div>
    )
  }
}

type GtoReportMetricDetailProps = {
  activeMetric: GtoReportMetricRow
  diffColor: (diff: number | null) => 'var(--palette-text-secondary)' | 'var(--app-clr-mistake)' | 'var(--app-clr-best_move)'
  fmtDiff: (diff: number | null) => string
  focusedPos: string
  onFocusedPosClick: (b: {
    pos: string
    heroPct: number
    gtoPct: number | null
    diffPct: number | null
    sampleCount: number
  }) => void
}

export function GtoReportMetricDetail(handle: Handle<GtoReportMetricDetailProps>) {
  return () => {
    const locale = getUiLocale(handle)
    const copy = analyzeCopy(locale)
    const report = analyzeReportCopy(locale)
    const { activeMetric, diffColor, fmtDiff, focusedPos, onFocusedPosClick } = handle.props
    const metric = reportMetricText(activeMetric, locale)

    return (
      <div class="rw-surface flex flex-col gap-4 rounded-lg border border-white/10 bg-paper-elevation1 p-5">
        <div class="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div class="flex flex-wrap items-center gap-2">
              <h2 class="font-heading text-[20px] font-bold">{metric.label}</h2>
              <span class="rounded-sm bg-paper-elevation4 px-2 py-0.5 text-[11px] text-text-secondary">
                {copy.breakdown[activeMetric.street]}
              </span>
              {metric.benchmark ? (
                <span
                  data-tst="reports-benchmark-label"
                  class={`rounded-sm border px-2 py-0.5 text-[11px] ${
                    activeMetric.gtoPct !== null
                      ? 'border-white/10 bg-paper-elevation3 text-text-secondary'
                      : 'border-warning-main/40 bg-warning-main/10 text-warning-main'
                  }`}
                >
                  {metric.benchmark}
                </span>
              ) : null}
            </div>
            <div class="mt-0.5 text-[12px] text-text-secondary tabular-nums">
              {report.heroAverage}{' '}
              <strong style={{ color: activeMetric.sampleCount > 0 ? diffColor(activeMetric.diffPct) : 'var(--palette-text-secondary)' }}>
                {activeMetric.sampleCount > 0 ? `${activeMetric.heroPct.toFixed(1)}%` : '—'}
              </strong>{' '}
              · {report.benchmark} <strong>{activeMetric.gtoPct !== null ? `${activeMetric.gtoPct.toFixed(1)}%` : '—'}</strong> · {report.deviation}{' '}
              <strong style={{ color: activeMetric.sampleCount > 0 ? diffColor(activeMetric.diffPct) : 'var(--palette-text-secondary)' }}>
                {activeMetric.sampleCount > 0 && activeMetric.diffPct !== null ? fmtDiff(activeMetric.diffPct) : '—'}
              </strong>{' '}
              {report.sample(activeMetric.sampleCount)}
            </div>
          </div>
          <div class="flex items-center gap-3 text-[11px]">
            <span class="inline-flex items-center gap-1.5">
              <span class="inline-block h-2.5 w-2.5 rounded-sm bg-primary-main" />
              <span>Hero %</span>
            </span>
            <span class="inline-flex items-center gap-1.5">
              <span class="inline-block h-2.5 w-2.5 rounded-sm bg-[#3d7cb8]" />
              <span>GTO %</span>
            </span>
          </div>
        </div>

        {/* By Position Comparison Bar Chart */}
        <div
          data-tst="reports-position-chart"
          class="grid gap-3 rounded-lg border border-white/10 bg-paper-elevation2 p-4"
          style={{ gridTemplateColumns: `repeat(${Math.max(1, activeMetric.byPosition.length)}, minmax(0, 1fr))` }}
        >
          {activeMetric.byPosition.map((b) => {
            const gtoVal = b.gtoPct ?? 0
            const maxBar = Math.max(100, b.heroPct, gtoVal)
            const heroH = b.sampleCount > 0 ? Math.max(4, Math.round((b.heroPct / maxBar) * 120)) : 2
            const gtoH = b.gtoPct !== null ? Math.max(4, Math.round((gtoVal / maxBar) * 120)) : 2
            const isFocused = focusedPos === b.pos
            return (
              <button
                key={b.pos}
                type="button"
                class={`flex flex-col items-center justify-end gap-2 rounded-md p-2 transition-colors ${
                  isFocused ? 'bg-paper-elevation4 ring-1 ring-primary-main' : 'hover:bg-paper-elevation3'
                }`}
                mix={on('click', () => onFocusedPosClick(b))}
              >
                <div class="text-[10px] text-text-secondary tabular-nums">
                  {b.sampleCount > 0 ? `${b.heroPct.toFixed(0)}%` : '—'} / {b.gtoPct !== null ? `${b.gtoPct.toFixed(0)}%` : '—'}
                </div>
                <div class="flex h-[126px] items-end gap-1.5">
                  <span
                    class="w-3.5 rounded-t-sm bg-primary-main transition-all"
                    style={{ height: `${heroH}px`, opacity: b.sampleCount > 0 ? 1 : 0.25 }}
                    title={b.sampleCount > 0 ? `Hero ${b.heroPct}%` : report.noSample}
                  />
                  <span
                    class="w-3.5 rounded-t-sm bg-[#3d7cb8] transition-all"
                    style={{ height: `${gtoH}px`, opacity: b.gtoPct !== null ? 1 : 0.2 }}
                    title={b.gtoPct !== null ? `GTO ${b.gtoPct}%` : report.noBenchmark}
                  />
                </div>
                <span class="text-[12px] font-semibold">{b.pos}</span>
              </button>
            )
          })}
        </div>

        {/* Position Comparison Table */}
        <div class="overflow-x-auto">
          <table class="rw-data-table w-full text-[12px]">
            <thead>
              <tr>
                <th>{copy.position}</th>
                <th>{report.opportunities}</th>
                <th>Hero %</th>
                <th>GTO %</th>
                <th>{copy.difference}</th>
              </tr>
            </thead>
            <tbody>
              {activeMetric.byPosition.map((b) => (
                <tr
                  key={b.pos}
                  class={focusedPos === b.pos ? 'bg-paper-elevation4' : ''}
                >
                  <td class="font-semibold">{b.pos}</td>
                  <td>{b.sampleCount}</td>
                  <td
                    class="font-semibold"
                    style={{ color: b.sampleCount > 0 ? diffColor(b.diffPct) : 'var(--palette-text-secondary)' }}
                  >
                    {b.sampleCount > 0 ? `${b.heroPct.toFixed(1)}%` : '—'}
                  </td>
                  <td title={b.benchmarkSource === 'library' ? report.library
                    : b.benchmarkSource === 'reference' ? report.reference : undefined}>
                    {b.gtoPct !== null ? `${b.gtoPct.toFixed(1)}%` : '—'}
                  </td>
                  <td
                    class="font-semibold"
                    style={{ color: b.sampleCount > 0 ? diffColor(b.diffPct) : 'var(--palette-text-secondary)' }}
                  >
                    {b.sampleCount > 0 && b.diffPct !== null ? fmtDiff(b.diffPct) : '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Definition Box & Pro Tip */}
        <div class="grid gap-3 md:grid-cols-2">
          <div class="rw-surface-2 flex flex-col gap-1.5 p-3.5 text-[12px] leading-relaxed">
            <strong class="text-text-primary">{copy.definition}</strong>
            <p class="text-text-secondary">{metric.definition}</p>
          </div>
          <div class="rw-surface-2 flex flex-col gap-1.5 p-3.5 text-[12px] leading-relaxed">
            <strong class="text-primary-main">{copy.tip}</strong>
            <p class="text-text-secondary">{metric.proTip}</p>
            {metric.articleTitle ? (
              <div class="pt-1 text-[11px] text-text-secondary">
                {copy.reference}{' '}
                <a href={activeMetric.articleUrl || '/analyze/guide'} class="text-primary-main hover:underline">
                  {metric.articleTitle}
                </a>
              </div>
            ) : null}
          </div>
        </div>
      </div>
    )
  }
}
