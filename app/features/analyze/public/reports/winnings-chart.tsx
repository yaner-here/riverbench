import { getUiLocale } from '../../../../ui/public/i18n/locale-scope.tsx'
import { analyzeCopy } from '../copy.ts'
import { on, type Handle } from 'remix/component'
import type { HandHistoryRecord, HandResultsSummary } from '../../../../data/public/hand-history-types.ts'

type WinningsChartProps = {
  showNet: boolean
  showEv: boolean
  showSd: boolean
  showNoSd: boolean
  W: 720
  H: 220
  padX: 44
  zeroY: number
  padY: 20
  maxV: number
  minV: number
  series: HandResultsSummary['series']
  pointsFor: (key: 'cumWonBb' | 'cumEvBb' | 'cumSdBb' | 'cumNoSdBb') => string
  toX: (i: number) => number
  toY: (v: number) => number
  selectedPoint: HandResultsSummary['series'][number] | null
  fmtBb: (v: number | null) => string
  summary: HandResultsSummary
  onOpenReplay: (hand: HandHistoryRecord) => void
  onOpenReplayById?: (handId: string) => void
  onToggleSeries: (key: 'net' | 'ev' | 'sd' | 'noSd') => void
  onSelectChartPoint: (idx: number) => void
}

export function WinningsChart(handle: Handle<WinningsChartProps>) {
  return () => {
    const copy = analyzeCopy(getUiLocale(handle))
    const {
      showNet,
      showEv,
      showSd,
      showNoSd,
      W,
      H,
      padX,
      zeroY,
      padY,
      maxV,
      minV,
      series,
      pointsFor,
      toX,
      toY,
      selectedPoint,
      fmtBb,
      summary,
      onOpenReplay,
      onOpenReplayById,
      onToggleSeries,
      onSelectChartPoint,
    } = handle.props

    const stride = Math.max(1, Math.ceil(series.length / W))
    const markers = series.filter((point, index) => index % stride === 0 ||
      point.index === selectedPoint?.index || index === series.length - 1)

    return (
      <div
        data-tst="winnings-chart"
        class="rw-surface flex flex-col gap-3 rounded-lg border border-white/10 bg-paper-elevation1 p-4"
      >
        <div class="flex flex-wrap items-center justify-between gap-2">
          <strong class="text-[14px] font-semibold">{copy.winningsChart}</strong>
          <div class="flex flex-wrap items-center gap-2 text-[11px]">
            {(
              [
                [copy.netWon, showNet, '#5ab966', 'net'],
                [copy.allInEv, showEv, '#ffa726', 'ev'],
                [copy.showdown, showSd, '#23b5ef', 'sd'],
                [copy.nonShowdown, showNoSd, '#f55353', 'noSd'],
              ] as const
            ).map(([label, active, color, key]) => (
              <button
                key={key}
                type="button"
                aria-pressed={active}
                disabled={key === 'ev' && summary.allInEvBb === null}
                class={`inline-flex items-center gap-1.5 rounded-sm border px-2 py-1 transition-opacity ${
                  active ? 'border-white/20 bg-paper-elevation3 opacity-100' : 'border-white/5 opacity-45'
                }`}
                mix={on('click', () => onToggleSeries(key))}
              >
                <span class="inline-block h-2 w-2 rounded-full" style={{ backgroundColor: color }} />
                <span>{label}</span>
              </button>
            ))}
          </div>
        </div>

        {summary.allInEvBb === null ? (
          <p class="text-[12px] text-text-secondary">{copy.noAllInEv}</p>
        ) : null}
        {stride > 1 ? (
          <label class="flex items-center gap-2 text-[12px] text-text-secondary">
            {copy.chooseHand}
            <input
              type="range"
              min={1}
              max={series.length}
              value={selectedPoint?.index ?? series.length}
              mix={on('input', (event) => onSelectChartPoint(event.currentTarget.valueAsNumber - 1))}
            />
          </label>
        ) : null}
        <svg
          viewBox={`0 0 ${W} ${H}`}
          class="h-[220px] w-full rounded-md bg-paper-elevation2"
          role="img"
          aria-label={copy.winningsChartLabel}
        >
          <line
            x1={padX}
            y1={zeroY}
            x2={W - padX}
            y2={zeroY}
            stroke="rgba(255,255,255,0.18)"
            stroke-dasharray="4 4"
          />
          <text x="8" y={padY + 4} fill="rgba(255,255,255,0.55)" font-size="10">
            {maxV.toFixed(1)}
          </text>
          <text x="8" y={zeroY + 3} fill="rgba(255,255,255,0.65)" font-size="10">
            0
          </text>
          <text x="8" y={H - padY + 3} fill="rgba(255,255,255,0.55)" font-size="10">
            {minV.toFixed(1)}
          </text>

          {series.length >= 1 ? (
            <>
              {showNoSd ? (
                <polyline fill="none" stroke="#f55353" stroke-width="1.8" points={pointsFor('cumNoSdBb')} />
              ) : null}
              {showSd ? (
                <polyline fill="none" stroke="#23b5ef" stroke-width="1.8" points={pointsFor('cumSdBb')} />
              ) : null}
              {showEv ? (
                <polyline fill="none" stroke="#ffa726" stroke-width="2" points={pointsFor('cumEvBb')} />
              ) : null}
              {showNet ? (
                <polyline fill="none" stroke="#5ab966" stroke-width="2.5" points={pointsFor('cumWonBb')} />
              ) : null}

              {markers.map((p) => (
                <circle
                  key={p.handId}
                  cx={toX(p.index - 1)}
                  cy={toY(p.cumWonBb)}
                  r={selectedPoint?.index === p.index ? '5' : '3.5'}
                  fill={selectedPoint?.index === p.index ? '#82ded1' : '#5ab966'}
                  class="cursor-pointer"
                  mix={on('click', () => onSelectChartPoint(p.index - 1))}
                />
              ))}
            </>
          ) : null}
        </svg>

        {selectedPoint ? (
          <div class="flex flex-wrap items-center justify-between gap-2 rounded-sm border border-white/10 bg-paper-elevation2 px-3 py-1.5 text-[11px] tabular-nums">
            <span>
              <strong>{copy.chartHand(selectedPoint.index)}</strong> · {copy.netWon}{' '}
              <strong class="text-primary-main">{fmtBb(selectedPoint.cumWonBb)}</strong> · {copy.allInEv}{' '}
              <strong>{fmtBb(selectedPoint.cumEvBb)}</strong> · {copy.showdown}{' '}
              <strong>{fmtBb(selectedPoint.cumSdBb)}</strong> · {copy.nonShowdown}{' '}
              <strong>{fmtBb(selectedPoint.cumNoSdBb)}</strong>
            </span>
            {(() => {
              const matched = summary.recentHands.find((h) => h.id === selectedPoint.handId)
              if (matched) {
                return (
                  <button
                    type="button"
                    class="rw-btn rw-btn-sm rw-btn-outline"
                    mix={on('click', () => onOpenReplay(matched))}
                  >
                    {copy.replayHand}
                  </button>
                )
              }
              if (onOpenReplayById) {
                return (
                  <button
                    type="button"
                    class="rw-btn rw-btn-sm rw-btn-outline"
                    mix={on('click', () => onOpenReplayById(selectedPoint.handId))}
                  >
                    {copy.replayHand}
                  </button>
                )
              }
              return null
            })()}
          </div>
        ) : null}
      </div>
    )
  }
}
