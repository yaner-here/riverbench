import type { StatsBreakdownTab } from './analyze-stats-view.tsx'
import { on } from 'remix/component'
import type { Handle } from 'remix/component'
import type { HandStatsBreakdownRow, HandStatsSummary } from '../../../data/public/hand-history-types.ts'

const BREAKDOWN_LABELS: Record<string, string> = {
  preflop: '翻前 Preflop',
  flop: '翻牌 Flop',
  turn: '转牌 Turn',
  river: '河牌 River',
  Raiser: '加注者 Raiser',
  Caller: '跟注者 Caller',
  Blind: '盲注位 Blind',
  None: '未入池 None',
  Walk: 'Walk (大盲保池)',
}

function formatStat(value: number | null, digits: number, unit: '%' | ' bb') {
  return value === null ? '—' : value.toFixed(digits) + unit
}

type StatsSummaryProps = {
  stats: HandStatsSummary
}

export function StatsSummary(handle: Handle<StatsSummaryProps>) {
  return () => {
    const { stats } = handle.props

    return (
      <div class="grid gap-3 sm:grid-cols-2 lg:grid-cols-5 tabular-nums">
        <div data-tst="statistics-gto-score" class="rw-kpi-box">
          <div class="rw-kpi-label">GTO 评分%</div>
          <div class="rw-kpi-value text-primary-main">{formatStat(stats.gtoScorePct, 1, '%')}</div>
        </div>
        <div data-tst="statistics-hands-count" class="rw-kpi-box">
          <div class="rw-kpi-label">手牌 / 行动</div>
          <div class="rw-kpi-value">
            {stats.handsCount} / {stats.movesCount}
          </div>
        </div>
        <div class="rw-kpi-box">
          <div class="rw-kpi-label">平均EV损失 (/100手)</div>
          <div class="rw-kpi-value text-[var(--app-clr-mistake)]">
            {formatStat(stats.avgEvLossPer100HandsBb, 2, ' bb')}
          </div>
          <div class="text-[11px] text-text-secondary">底池占比 {formatStat(stats.avgEvLossPotPct, 2, '%')}</div>
        </div>
        <div data-tst="statistics-ev-loss-per-100-mistakes" class="rw-kpi-box">
          <div class="rw-kpi-label">EV损失 / 100错误</div>
          <div class="rw-kpi-value">{formatStat(stats.evLossPer100MistakesBb, 2, ' bb')}</div>
        </div>
        <div data-tst="statistics-frequency-diff" class="rw-kpi-box">
          <div class="rw-kpi-label">频率差异%</div>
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
    const { activeTab, activeRows, onActiveTabClick } = handle.props

    return (
      <div class="rw-surface flex flex-col gap-3 rounded-lg border border-white/10 bg-paper-elevation1 p-4">
        <div class="rw-toggle-group w-fit" role="tablist" aria-label="统计维度切换">
          {(
            [
              ['street', '街', 'statistics-tab-moves-by-street'],
              ['preflopAction', '翻牌前动作', 'statistics-tab-preflop-actions-table'],
              ['position', '位置', 'statistics-tab-positions-table'],
              ['aggression', '翻前激进度', 'statistics-tab-aggressor-defender-table'],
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
                <th>维度类别</th>
                <th>手牌/行动</th>
                <th>平均EV损失</th>
                <th>GTO 评分%</th>
                <th class="min-w-[160px]">评分分布条</th>
                <th>完美%</th>
                <th>好%</th>
                <th>不准确%</th>
                <th>错误%</th>
                <th>巨大错误%</th>
              </tr>
            </thead>
            <tbody>
              {activeRows.length === 0 ? (
                <tr>
                  <td colSpan={10} class="px-4 py-6 text-center text-text-secondary">
                    暂无分布统计
                  </td>
                </tr>
              ) : (
                activeRows.map((row) => (
                  <tr key={row.key}>
                    <td class="font-semibold">{BREAKDOWN_LABELS[row.label] ?? row.label}</td>
                    <td>{row.totalMoves}</td>
                    <td>{formatStat(row.avgEvLossBb, 2, ' bb')}</td>
                    <td class="font-semibold text-primary-main">{formatStat(row.gtoScorePct, 1, '%')}</td>
                    <td>
                      {row.gtoScorePct === null ? '—' : <div class="rw-grade-bar" aria-label={`${row.label} 评分分布`}>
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
