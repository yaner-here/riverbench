import { GradeDistributionBar } from '../../../../ui/public/poker/grade-distribution.tsx'
import { MetricCard } from '../../../../ui/public/display/metric-card.tsx'
import { getUiLocale } from '../../../../ui/public/i18n/locale-scope.tsx'
import { analyzeCopy } from '../copy.ts'
import type { StatsBreakdownTab } from './stats-view.tsx'
import { on } from 'remix/component'
import type { Handle } from 'remix/component'
import type { HandStatsBreakdownRow, HandStatsSummary } from '../../../../data/public/hand-history-types.ts'

function formatStat(value: number | null, digits: number, unit: '%' | ' bb') {
  return value === null ? '—' : value.toFixed(digits) + unit
}

type StatsSummaryProps = {
  stats: HandStatsSummary
}

export function StatsSummary(handle: Handle<StatsSummaryProps>) {
  return () => {
    const copy = analyzeCopy(getUiLocale(handle))
    const { stats } = handle.props

    return (
      <div class="grid gap-3 sm:grid-cols-2 lg:grid-cols-5 tabular-nums">
        <MetricCard label={copy.gtoScore} valueClass="text-primary-main" testId="statistics-gto-score">
          {formatStat(stats.gtoScorePct, 1, '%')}
        </MetricCard>
        <MetricCard label={copy.handsActions} testId="statistics-hands-count">
          {stats.handsCount} / {stats.movesCount}
        </MetricCard>
        <MetricCard label={copy.averageLossPer100} valueClass="text-[var(--app-clr-mistake)]"
          description={<div class="text-[11px] text-text-secondary">{copy.shareOfPot} {formatStat(stats.avgEvLossPotPct, 2, '%')}</div>}>
          {formatStat(stats.avgEvLossPer100HandsBb, 2, ' bb')}
        </MetricCard>
        <MetricCard label={copy.lossPer100Mistakes} testId="statistics-ev-loss-per-100-mistakes">
          {formatStat(stats.evLossPer100MistakesBb, 2, ' bb')}
        </MetricCard>
        <MetricCard label={copy.frequencyDiff} testId="statistics-frequency-diff">
          {formatStat(stats.freqDiffPct, 1, '%')}
        </MetricCard>
      </div>
    )
  }
}

type StatsBreakdownProps = {
  activeTab: StatsBreakdownTab
  activeRows: HandStatsBreakdownRow[]
  onActiveTabClick: (id: 'position' | 'street' | 'preflopAction' | 'aggression') => void
}

export function StatsBreakdown(handle: Handle<StatsBreakdownProps>) {
  return () => {
    const copy = analyzeCopy(getUiLocale(handle))
    const { activeTab, activeRows, onActiveTabClick } = handle.props

    return (
      <div class="rw-surface flex flex-col gap-3 rounded-lg border border-white/10 bg-paper-elevation1 p-4">
        <div class="rw-toggle-group w-fit" role="tablist" aria-label={copy.statsTabs}>
          {(
            [
              ['street', copy.street, 'statistics-tab-moves-by-street'],
              ['preflopAction', copy.preflopAction, 'statistics-tab-preflop-actions-table'],
              ['position', copy.position, 'statistics-tab-positions-table'],
              ['aggression', copy.aggression, 'statistics-tab-aggressor-defender-table'],
            ] as const
          ).map(([id, label, tst]) => (
            <button
              key={id}
              type="button"
              role="tab"
              data-tst={tst}
              class="rw-toggle-btn"
              aria-selected={activeTab === id}
              aria-pressed={activeTab === id}
              mix={on('click', () => onActiveTabClick(id))}
            >
              {label}
            </button>
          ))}
        </div>

        <div class="overflow-x-auto">
          <table class="rw-data-table w-full text-[12px]">
            <thead>
              <tr>
                <th>{copy.statDimension}</th>
                <th>{copy.handsActions}</th>
                <th>{copy.averageEvLoss}</th>
                <th>{copy.gtoScore}</th>
                <th class="min-w-[160px]">{copy.gradeDistribution}</th>
                <th>{copy.bestGrade}</th>
                <th>{copy.correctGrade}</th>
                <th>{copy.inaccuracyGrade}</th>
                <th>{copy.mistakeGrade}</th>
                <th>{copy.blunderGrade}</th>
              </tr>
            </thead>
            <tbody>
              {activeRows.length === 0 ? (
                <tr>
                  <td colSpan={10} class="px-4 py-6 text-center text-text-secondary">
                    {copy.noBreakdown}
                  </td>
                </tr>
              ) : (
                activeRows.map((row) => (
                  <tr key={row.key}>
                    <td class="font-semibold">{copy.breakdown[row.label] ?? row.label}</td>
                    <td>{row.totalMoves}</td>
                    <td>{formatStat(row.avgEvLossBb, 2, ' bb')}</td>
                    <td class="font-semibold text-primary-main">{formatStat(row.gtoScorePct, 1, '%')}</td>
                    <td>
                      {row.gtoScorePct === null ? '—' : <GradeDistributionBar label={`${copy.breakdown[row.label] ?? row.label} · ${copy.gradeDistribution}`}
                        percent={(grade) => row[`${grade}Pct`]} />}
                    </td>
                    <td class="text-[var(--app-clr-best_move)]">{formatStat(row.bestPct, 1, '%')}</td>
                    <td class="text-[var(--app-clr-correct_move)]">{formatStat(row.correctPct, 1, '%')}</td>
                    <td class="text-[var(--app-clr-inaccuracy)]">{formatStat(row.inaccuracyPct, 1, '%')}</td>
                    <td class="text-[var(--app-clr-mistake)]">{formatStat(row.mistakePct, 1, '%')}</td>
                    <td class="text-[var(--app-clr-blunder)]">{formatStat(row.blunderPct, 1, '%')}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    )
  }
}
