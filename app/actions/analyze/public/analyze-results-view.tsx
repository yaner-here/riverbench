import { on } from 'remix/component'
import type { Handle } from 'remix/component'
import { getUiLocale } from '../../../ui/public/locale-scope.tsx'
import { analyzeCopy } from './analyze-copy.ts'
import {
  ResultsToolbar,
  ResultsSummary,
  ResultsPositionBreakdown,
  ResultsHeatmap,
  ResultsHandsTable,
} from './analyze-results-ui.tsx'
import { WinningsChart } from './analyze-winnings-chart.tsx'
import type { HandHistoryRecord, HandResultsSummary } from '../../../data/public/hand-history-types.ts'

export interface ResultsViewProps {
  data: HandResultsSummary | null
  loading: boolean
  importingDemo: boolean
  embedded?: boolean
  selectedHandClass?: string
  drillHands?: HandHistoryRecord[] | null
  drillLoading?: boolean
  onSelectHandClass?: (hc: string) => void
  onOpenReplay: (hand: HandHistoryRecord) => void
  onOpenReplayById?: (handId: string) => void
  onImportDemo: () => void
}

export function ResultsView(handle: Handle<ResultsViewProps>) {
  let showNet = true
  let showEv = true
  let showSd = true
  let showNoSd = true
  let heatmapMode: 'all' | 'wins' | 'losses' = 'all'
  let localSelectedHandClass = ''
  let activePointIdx: number | null = null
  let lastSeriesSig = ''
  let tablePage = 1
  let shareFeedback = ''

  return () => {
    const copy = analyzeCopy(getUiLocale(handle))
    const {
      data,
      loading,
      importingDemo,
      embedded,
      selectedHandClass: propSelectedHandClass,
      drillHands,
      drillLoading,
      onSelectHandClass,
      onOpenReplay,
      onOpenReplayById,
      onImportDemo,
    } = handle.props
    const summary: HandResultsSummary = data ?? {
      handsCount: 0,
      netWonBb: 0,
      allInEvBb: 0,
      wonWithSdBb: 0,
      wonWithoutSdBb: 0,
      series: [],
      matrix: {},
      recentHands: [],
    }

    const selectedHandClass = propSelectedHandClass ?? localSelectedHandClass
    const setSelectedHandClass = (nextHc: string) => {
      tablePage = 1
      if (onSelectHandClass) {
        onSelectHandClass(nextHc)
      } else {
        localSelectedHandClass = nextHc
        void handle.update()
      }
    }

    const series = summary.series
    const seriesSig = `${series.length}:${series[0]?.handId ?? ''}:${series.at(-1)?.handId ?? ''}`
    if (seriesSig !== lastSeriesSig) {
      lastSeriesSig = seriesSig
      activePointIdx = null
      tablePage = 1
    }
    const hasAllInEv = summary.allInEvBb !== null
    let minV = -1
    let maxV = 1
    for (const point of series) {
      if (showNet) {
        minV = Math.min(minV, point.cumWonBb)
        maxV = Math.max(maxV, point.cumWonBb)
      }
      if (showEv && hasAllInEv && point.cumEvBb !== null) {
        minV = Math.min(minV, point.cumEvBb)
        maxV = Math.max(maxV, point.cumEvBb)
      }
      if (showSd) {
        minV = Math.min(minV, point.cumSdBb)
        maxV = Math.max(maxV, point.cumSdBb)
      }
      if (showNoSd) {
        minV = Math.min(minV, point.cumNoSdBb)
        maxV = Math.max(maxV, point.cumNoSdBb)
      }
    }
    const span = Math.max(1, maxV - minV)
    const W = 720
    const H = 220
    const padX = 44
    const padY = 20
    const plotW = W - padX * 2
    const plotH = H - padY * 2
    const toX = (i: number) =>
      series.length <= 1 ? padX + plotW / 2 : padX + (i / (series.length - 1)) * plotW
    const toY = (v: number) => padY + plotH - ((v - minV) / span) * plotH
    const zeroY = toY(0)

    const pointsFor = (key: 'cumWonBb' | 'cumEvBb' | 'cumSdBb' | 'cumNoSdBb') =>
      series.flatMap((point, index) => {
        const value = point[key]
        return value === null ? [] : [`${toX(index).toFixed(1)},${toY(value).toFixed(1)}`]
      }).join(' ')

    const selectedPoint =
      activePointIdx != null && series[activePointIdx] ? series[activePointIdx]! : series.at(-1) ?? null

    // Use full-dataset server byPosition when available; fallback to recentHands for isolated unit tests
    const posStats =
      Array.isArray(summary.byPosition) && summary.byPosition.length > 0
        ? summary.byPosition
        : ['UTG', 'HJ', 'CO', 'BTN', 'SB', 'BB'].map((pos) => {
            const subset = summary.recentHands.filter((h) => h.heroPos === pos)
            const net = subset.reduce((s, h) => s + h.winLossBb, 0)
            const ev = subset.some((hand) => hand.allInEvBb === null)
              ? null
              : subset.reduce((sum, hand) => sum + (hand.allInEvBb ?? 0), 0)
            const solvedSub = subset.filter((h) => h.status === 'solved')
            const gto = solvedSub.length ? solvedSub.reduce((s, h) => s + h.gtoScore, 0) / solvedSub.length : null
            return { pos, hands: subset.length, net, ev, gto }
          })

    const filteredTableHands = selectedHandClass
      ? (drillHands ?? summary.recentHands.filter((h) => h.handClass === selectedHandClass))
      : summary.recentHands
    const resultsPageSize = 50
    const resultsTotalPages = Math.max(1, Math.ceil(filteredTableHands.length / resultsPageSize))
    const clampedTablePage = Math.max(1, Math.min(tablePage, resultsTotalPages))
    const pagedTableHands = filteredTableHands.slice(
      (clampedTablePage - 1) * resultsPageSize,
      clampedTablePage * resultsPageSize,
    )

    const fmtBb = (v: number | null) => v === null ? '—' : `${v > 0 ? '+' : ''}${v.toFixed(2)}`

    const onShareFeedbackClick = async () => {
      const txt = `${copy.resultsTitle(summary.handsCount)} · ${copy.netBb} ${fmtBb(summary.netWonBb)} · ${copy.allInEvBb} ${fmtBb(summary.allInEvBb)} · ${copy.showdownBb} ${fmtBb(summary.wonWithSdBb)} · ${copy.nonShowdownBb} ${fmtBb(summary.wonWithoutSdBb)}`
      try {
        await navigator.clipboard?.writeText(txt)
        shareFeedback = copy.summaryCopied
      } catch {
        shareFeedback = txt
      }
      void handle.update()
    }
    const toggleSeries = (key: 'net' | 'ev' | 'sd' | 'noSd') => {
      if (key === 'net') showNet = !showNet
      if (key === 'ev') showEv = !showEv
      if (key === 'sd') showSd = !showSd
      if (key === 'noSd') showNoSd = !showNoSd
      void handle.update()
    }
    const onSelectChartPoint = (idx: number) => {
      activePointIdx = idx
      void handle.update()
    }
    const onHeatmapModeClick = (mode: 'all' | 'wins' | 'losses') => {
      heatmapMode = mode
      void handle.update()
    }
    const onPreviousPage = () => {
      tablePage = Math.max(1, clampedTablePage - 1)
      void handle.update()
    }
    const onNextPage = () => {
      tablePage = Math.min(resultsTotalPages, clampedTablePage + 1)
      void handle.update()
    }

    return (
      <div class="flex flex-col gap-4">
        {/* Top KPI Strip */}
        <ResultsToolbar
          embedded={embedded}
          summary={summary}
          shareFeedback={shareFeedback}
          onShareFeedbackClick={onShareFeedbackClick}
        />

        <ResultsSummary summary={summary} fmtBb={fmtBb} />

        {!embedded && summary.handsCount === 0 && !loading ? (
          <div class="rw-surface flex flex-col items-center gap-3 rounded-lg border border-white/10 bg-paper-elevation1 p-8 text-center">
            <div class="text-[15px] font-semibold">{copy.noAnalysis}</div>
            <p class="text-[12px] text-text-secondary">{copy.startAnalysis}</p>
            <button
              type="button"
              class="rw-btn rw-btn-md rw-btn-primary"
              disabled={importingDemo}
              mix={on('click', () => onImportDemo())}
            >
              {importingDemo ? copy.importing : copy.importDemo}
            </button>
          </div>
        ) : null}

        {/* Multi-series SVG Chart + Position Breakdown */}
        <div class="grid gap-4 lg:grid-cols-[minmax(0,1.6fr)_minmax(280px,1fr)]">
          <WinningsChart
            showNet={showNet}
            showEv={showEv && hasAllInEv}
            showSd={showSd}
            showNoSd={showNoSd}
            W={W}
            H={H}
            padX={padX}
            zeroY={zeroY}
            padY={padY}
            maxV={maxV}
            minV={minV}
            series={series}
            pointsFor={pointsFor}
            toX={toX}
            toY={toY}
            selectedPoint={selectedPoint}
            fmtBb={fmtBb}
            summary={summary}
            onOpenReplay={onOpenReplay}
            onOpenReplayById={onOpenReplayById}
            onToggleSeries={toggleSeries}
            onSelectChartPoint={onSelectChartPoint}
          />

          {/* Position Breakdown */}
          <ResultsPositionBreakdown posStats={posStats} fmtBb={fmtBb} />
        </div>

        {/* 13x13 Starting Hand Win/Loss Heatmap Matrix */}
        <ResultsHeatmap
          selectedHandClass={selectedHandClass}
          setSelectedHandClass={setSelectedHandClass}
          heatmapMode={heatmapMode}
          summary={summary}
          fmtBb={fmtBb}
          onHeatmapModeClick={onHeatmapModeClick}
        />

        {/* Filtered Hands Summary Table */}
        <ResultsHandsTable
          selectedHandClass={selectedHandClass}
          filteredTableHands={filteredTableHands}
          summary={summary}
          resultsTotalPages={resultsTotalPages}
          clampedTablePage={clampedTablePage}
          drillLoading={drillLoading}
          pagedTableHands={pagedTableHands}
          fmtBb={fmtBb}
          onOpenReplay={onOpenReplay}
          onPreviousPage={onPreviousPage}
          onNextPage={onNextPage}
        />
      </div>
    )
  }
}
