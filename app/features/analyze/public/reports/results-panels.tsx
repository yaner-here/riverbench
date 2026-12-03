import { getUiLocale } from '../../../../ui/public/i18n/locale-scope.tsx'
import { analyzeCopy } from '../copy.ts'
import { on } from 'remix/component'
import type { Handle } from 'remix/component'
import { grid } from '../../../../data/public/poker.js'
import { CardMini, GradeBadgeIcon } from '../../../../ui/public/icons.tsx'
import { getTagColorInfo } from '../filters/filter-state.ts'
import { toGradeBadgeKind } from '../hands/format.ts'
import { parseCardPairs } from '../replay/hand-replay.ts'
import type { HandHistoryRecord, HandResultsSummary } from '../../../../data/public/hand-history-types.ts'

type ResultsToolbarProps = {
  embedded: boolean | undefined
  summary: HandResultsSummary
  shareFeedback: string
  onShareFeedbackClick: () => Promise<void>
}

export function ResultsToolbar(handle: Handle<ResultsToolbarProps>) {
  return () => {
    const copy = analyzeCopy(getUiLocale(handle))
    const { embedded, summary, shareFeedback, onShareFeedbackClick } = handle.props

    return (
      <div class="flex flex-wrap items-center justify-between gap-2">
        {embedded ? (
          <h2 class="font-heading text-[16px] font-bold">{copy.resultsTitle(summary.handsCount)}</h2>
        ) : (
          <h1 class="font-heading text-[18px] font-bold">{copy.resultsTitle(summary.handsCount)}</h1>
        )}
        <div class="flex items-center gap-2">
          {shareFeedback ? <span class="text-[12px] text-primary-main">{shareFeedback}</span> : null}
          <button
            type="button"
            class="rw-btn rw-btn-sm rw-btn-outline"
            mix={on('click', onShareFeedbackClick)}
          >
            {copy.shareResults}
          </button>
        </div>
      </div>
    )
  }
}

type ResultsSummaryProps = {
  summary: HandResultsSummary
  fmtBb: (v: number | null) => string
}

export function ResultsSummary(handle: Handle<ResultsSummaryProps>) {
  return () => {
    const copy = analyzeCopy(getUiLocale(handle))
    const { summary, fmtBb } = handle.props

    return (
      <div class="rw-kpi-row tabular-nums">
        <div class="rw-kpi-box">
          <div class="rw-kpi-label">{copy.netBb}</div>
          <div
            class={`rw-kpi-value ${summary.netWonBb < 0 ? 'text-[var(--app-clr-mistake)]' : 'text-[var(--app-clr-best_move)]'}`}
          >
            {fmtBb(summary.netWonBb)}
          </div>
        </div>
        <div class="rw-kpi-box">
          <div class="rw-kpi-label">{copy.allInEvBb}</div>
          <div class="rw-kpi-value text-[var(--clr-yellow)]">
            {fmtBb(summary.allInEvBb)}
          </div>
        </div>
        <div class="rw-kpi-box">
          <div class="rw-kpi-label">{copy.showdownBb}</div>
          <div class="rw-kpi-value text-[var(--clr-blue)]">
            {fmtBb(summary.wonWithSdBb)}
          </div>
        </div>
        <div class="rw-kpi-box">
          <div class="rw-kpi-label">{copy.nonShowdownBb}</div>
          <div class="rw-kpi-value text-[var(--clr-error)]">
            {fmtBb(summary.wonWithoutSdBb)}
          </div>
        </div>
      </div>
    )
  }
}

type ResultsPositionBreakdownProps = {
  posStats: { pos: string; hands: number; net: number; ev: number | null; gto: number | null; }[]
  fmtBb: (v: number | null) => string
}

export function ResultsPositionBreakdown(handle: Handle<ResultsPositionBreakdownProps>) {
  return () => {
    const copy = analyzeCopy(getUiLocale(handle))
    const { posStats, fmtBb } = handle.props

    return (
      <div
        data-tst="results-breakdown"
        class="rw-surface flex flex-col gap-3 rounded-lg border border-white/10 bg-paper-elevation1 p-4"
      >
        <strong class="text-[14px] font-semibold">{copy.positionResults}</strong>
        <div class="overflow-x-auto">
          <table class="rw-data-table w-full text-[12px]">
            <thead>
              <tr>
                <th>{copy.position}</th>
                <th>{copy.hands}</th>
                <th>{copy.netBb}</th>
                <th>{copy.allInEv}</th>
                <th>{copy.gtoScore}</th>
              </tr>
            </thead>
            <tbody>
              {posStats.map((row) => (
                <tr key={row.pos} data-tst={`results-breakdown-row-${row.pos}`}>
                  <td class="font-semibold">{row.pos}</td>
                  <td>{row.hands}</td>
                  <td
                    style={{
                      color: row.net < 0 ? 'var(--app-clr-mistake)' : 'var(--app-clr-best_move)',
                    }}
                  >
                    {fmtBb(row.net)}
                  </td>
                  <td>{fmtBb(row.ev)}</td>
                  <td class="text-primary-main">{row.gto === null ? '—' : `${row.gto.toFixed(1)}%`}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    )
  }
}

type ResultsHeatmapProps = {
  selectedHandClass: string
  setSelectedHandClass: (nextHc: string) => void
  heatmapMode: 'all' | 'wins' | 'losses'
  summary: HandResultsSummary
  fmtBb: (v: number | null) => string
  onHeatmapModeClick: (mode: 'all' | 'wins' | 'losses') => void
}

export function ResultsHeatmap(handle: Handle<ResultsHeatmapProps>) {
  return () => {
    const copy = analyzeCopy(getUiLocale(handle))
    const {
      selectedHandClass,
      setSelectedHandClass,
      heatmapMode,
      summary,
      fmtBb,
      onHeatmapModeClick,
    } = handle.props

    return (
      <div
        data-tst="results-heatmap"
        class="rw-surface flex flex-col gap-3 rounded-lg border border-white/10 bg-paper-elevation1 p-4"
      >
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div class="flex items-center gap-2">
            <strong class="text-[14px] font-semibold">{copy.heatmap}</strong>
            {selectedHandClass ? (
              <button
                type="button"
                class="rw-btn rw-btn-sm rw-btn-outline"
                mix={on('click', () => setSelectedHandClass(''))}
              >
                {copy.focusHand(selectedHandClass)} ×
              </button>
            ) : null}
          </div>
          <div class="rw-toggle-group">
            {(
              [
                ['all', copy.all],
                ['wins', copy.winning],
                ['losses', copy.losing],
              ] as const
            ).map(([mode, label]) => (
              <button
                key={mode}
                type="button"
                class="rw-toggle-btn"
                aria-pressed={heatmapMode === mode}
                mix={on('click', () => onHeatmapModeClick(mode))}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div class="rw-matrix-13x13 max-w-[780px]" role="group" aria-label={copy.heatmapGroup}>
          {grid.map((hc) => {
            const cell = summary.matrix[hc]
            const val = cell?.winLossBb ?? 0
            const visibleByMode =
              heatmapMode === 'all' ||
              (heatmapMode === 'wins' && cell && val > 0) ||
              (heatmapMode === 'losses' && cell && val < 0)
            const intensity = cell ? Math.min(0.85, 0.22 + Math.min(1, Math.abs(val) / 25) * 0.63) : 0
            const bg = !cell || !visibleByMode
              ? 'var(--palette-paper-elevation3)'
              : val > 0
                ? `rgba(34, 197, 94, ${intensity.toFixed(2)})`
                : val < 0
                  ? `rgba(239, 68, 68, ${intensity.toFixed(2)})`
                  : 'rgba(167, 167, 177, 0.22)'
            return (
              <button
                key={hc}
                type="button"
                data-tst={`results-heatmap-cell-${hc}`}
                aria-pressed={selectedHandClass === hc}
                title={copy.heatmapCell(hc, cell?.count ?? 0, cell ? fmtBb(val) : undefined)}
                class="rw-matrix-cell"
                style={{ background: bg, opacity: visibleByMode ? 1 : 0.35 }}
                mix={on('click', () => setSelectedHandClass(selectedHandClass === hc ? '' : hc))}
              >
                <span>{hc}</span>
                <small>{cell ? fmtBb(val) : ''}</small>
              </button>
            )
          })}
        </div>
      </div>
    )
  }
}

type ResultsHandsTableProps = {
  selectedHandClass: string
  filteredTableHands: HandHistoryRecord[]
  summary: HandResultsSummary
  resultsTotalPages: number
  clampedTablePage: number
  drillLoading: boolean | undefined
  pagedTableHands: HandHistoryRecord[]
  fmtBb: (v: number | null) => string
  onOpenReplay: (hand: HandHistoryRecord) => void
  onPreviousPage: () => void
  onNextPage: () => void
}

export function ResultsHandsTable(handle: Handle<ResultsHandsTableProps>) {
  return () => {
    const copy = analyzeCopy(getUiLocale(handle))
    const {
      selectedHandClass,
      filteredTableHands,
      summary,
      resultsTotalPages,
      clampedTablePage,
      drillLoading,
      pagedTableHands,
      fmtBb,
      onOpenReplay,
      onPreviousPage,
      onNextPage,
    } = handle.props

    return (
      <div
        data-tst="results-hands-table"
        class="rw-data-table-wrap rounded-lg border border-white/10 bg-paper-elevation1 overflow-x-auto"
      >
        <div class="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 px-4 py-2.5">
          <strong class="text-[13px] font-semibold">
            {selectedHandClass
              ? `${selectedHandClass} 匹配 ${filteredTableHands.length} 手牌谱`
              : summary.handsCount > summary.recentHands.length
                ? `最近 ${filteredTableHands.length} 手牌谱（共筛选 ${summary.handsCount} 手）`
                : `共筛选出 ${filteredTableHands.length} 手牌谱`}
          </strong>
          {resultsTotalPages > 1 ? (
            <div class="flex items-center gap-1.5 text-[12px] tabular-nums">
              <button
                type="button"
                class="rw-btn rw-btn-sm rw-btn-outline"
                disabled={clampedTablePage <= 1}
                mix={on('click', onPreviousPage)}
              >
                ‹
              </button>
              <span class="px-1 text-text-secondary">
                {clampedTablePage} / {resultsTotalPages}
              </span>
              <button
                type="button"
                class="rw-btn rw-btn-sm rw-btn-outline"
                disabled={clampedTablePage >= resultsTotalPages}
                mix={on('click', onNextPage)}
              >
                ›
              </button>
            </div>
          ) : null}
        </div>
        <table class="rw-data-table w-full text-[12px]">
          <thead>
            <tr>
              <th>{copy.note}</th>
              <th>{copy.result}</th>
              <th>{copy.position}</th>
              <th>{copy.hands}</th>
              <th>{copy.board}</th>
              <th>{copy.winnings}</th>
              <th>{copy.allInEv}</th>
              <th>{copy.actions}</th>
            </tr>
          </thead>
          <tbody>
            {drillLoading ? (
              <tr>
                <td colSpan={8} class="px-4 py-6 text-center text-text-secondary">
                  {copy.loadingHandDetails(selectedHandClass)}
                </td>
              </tr>
            ) : pagedTableHands.length === 0 ? (
              <tr>
                <td colSpan={8} class="px-4 py-6 text-center text-text-secondary">
                  {copy.noHandDetails}
                </td>
              </tr>
            ) : (
              pagedTableHands.map((h) => {
                const hole = parseCardPairs(h.holeCards)
                const board = parseCardPairs(h.board)
                const tc = getTagColorInfo(h.tagColor)
                return (
                  <tr key={h.id} data-tst={`results-hands-table-row-${h.id}`}>
                    <td>
                      <span class="inline-flex items-center gap-1.5 text-text-secondary">
                        {tc ? (
                          <span class="inline-block h-2.5 w-2.5 rounded-full" style={{ backgroundColor: tc.hex }} />
                        ) : null}
                        <span class="max-w-[110px] truncate">{h.note || h.tag || '—'}</span>
                      </span>
                    </td>
                    <td>
                      <span class="inline-flex items-center gap-1">
                        <GradeBadgeIcon grade={toGradeBadgeKind(h.gtoResult)} />
                        <span>{h.gtoScore.toFixed(0)}%</span>
                      </span>
                    </td>
                    <td class="font-semibold">{h.heroPos}</td>
                    <td>
                      <span class="inline-flex gap-1">
                        {hole.map(([rk, st], k) => (
                          <CardMini key={k} rank={rk} suit={st} />
                        ))}
                      </span>
                    </td>
                    <td>
                      {board.length ? (
                        <span class="inline-flex gap-1">
                          {board.map(([rk, st], k) => (
                            <CardMini key={k} rank={rk} suit={st} />
                          ))}
                        </span>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td
                      class={`font-semibold ${h.winLossBb < 0 ? 'text-[var(--app-clr-mistake)]' : 'text-[var(--app-clr-best_move)]'}`}
                    >
                      {fmtBb(h.winLossBb)}
                    </td>
                    <td>{fmtBb(h.allInEvBb)}</td>
                    <td>
                      <button
                        type="button"
                        class="rw-btn rw-btn-sm rw-btn-outline"
                        mix={on('click', () => onOpenReplay(h))}
                      >
                        {copy.replay}
                      </button>
                    </td>
                  </tr>
                )
              })
            )}
          </tbody>
        </table>
      </div>
    )
  }
}
