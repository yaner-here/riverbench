import { getUiLocale } from '../../../ui/public/locale-scope.tsx'
import { analyzeCopy } from './analyze-copy.ts'
import type { StatsBreakdownTab } from './analyze-stats-view.tsx'
import { on } from 'remix/component'
import type { Handle } from 'remix/component'
import type { HandStatsBreakdownRow, HandStatsSummary } from '../../../data/public/hand-history-types.ts'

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
        <div data-tst="statistics-gto-score" class="rw-kpi-box">
          <div class="rw-kpi-label">{copy.gtoScore}</div>
          <div class="rw-kpi-value text-primary-main">{formatStat(stats.gtoScorePct, 1, '%')}</div>
        </div>
        <div data-tst="statistics-hands-count" class="rw-kpi-box">
          <div class="rw-kpi-label">{copy.handsActions}</div>
          <div class="rw-kpi-value">
            {stats.handsCount} / {stats.movesCount}
          </div>
        </div>
        <div class="rw-kpi-box">
          <div class="rw-kpi-label">{copy.averageLossPer100}</div>
          <div class="rw-kpi-value text-[var(--app-clr-mistake)]">
            {formatStat(stats.avgEvLossPer100HandsBb, 2, ' bb')}
          </div>
          <div class="text-[11px] text-text-secondary">{copy.shareOfPot} {formatStat(stats.avgEvLossPotPct, 2, '%')}</div>
        </div>
        <div data-tst="statistics-ev-loss-per-100-mistakes" class="rw-kpi-box">
          <div class="rw-kpi-label">{copy.lossPer100Mistakes}</div>
          <div class="rw-kpi-value">{formatStat(stats.evLossPer100MistakesBb, 2, ' bb')}</div>
        </div>
        <div data-tst="statistics-frequency-diff" class="rw-kpi-box">
          <div class="rw-kpi-label">{copy.frequencyDiff}</div>
          <div class="rw-kpi-value">{formatStat(stats.freqDiffPct, 1, '%')}</div>
        </div>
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
                      {row.gtoScorePct === null ? '—' : <div class="rw-grade-bar" aria-label={`${copy.breakdown[row.label] ?? row.label} · ${copy.gradeDistribution}`}>
                        <span style={{ width: `${row.bestPct}%`, background: 'var(--app-clr-best_move)' }} />
                        <span style={{ width: `${row.correctPct}%`, background: 'var(--app-clr-correct_move)' }} />
                        <span style={{ width: `${row.inaccuracyPct}%`, background: 'var(--app-clr-inaccuracy)' }} />
                        <span style={{ width: `${row.mistakePct}%`, background: 'var(--app-clr-mistake)' }} />
                        <span style={{ width: `${row.blunderPct}%`, background: 'var(--app-clr-blunder)' }} />
                      </div>}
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
