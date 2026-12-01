import type { RangeBuilderHistory } from './range-builder-engine.ts'
import type { RangeSpotPreset } from './practice-range-builder.tsx'
import { on } from 'remix/component'
import type { Handle, Dispatched } from 'remix/component'
import { grid } from '../../../data/public/poker.js'
import { rangeStrategyActionKind } from '../../../data/public/range-strategies.ts'
import type { GtoGameModeItem, SpotSolutionPayload } from './practice-types.ts'
import { practiceCopy } from './practice-copy.ts'

const fallbackGameModes = [
  { id: 'Cash6mGeneral_6mNL50R50', name: 'Cash • 6Max • NL50' },
  { id: 'Cash6mGeneral_6mNL25R25', name: 'Cash • 6Max • NL25' },
]

type RangeBuilderToolbarProps = {
  gametype: string
  gameModes: GtoGameModeItem[]
  RANGE_SPOTS: readonly RangeSpotPreset[]
  activeSpotId: string
  gradeResult: { accuracyPct: number; mistakes: Array<{ hand: string; delta: number; }>; gradedCells: number; cellDeltas: Record<string, number>; } | null
  viewMode: 'user' | 'diff' | 'gto'
  onGametypeChange: (e: Dispatched<Event, HTMLSelectElement>) => void
  onActiveSpotIdClick: (s: RangeSpotPreset) => void
  onViewModeClick: (m: 'user' | 'diff' | 'gto') => void
}

export function RangeBuilderToolbar(handle: Handle<RangeBuilderToolbarProps>) {
  return () => {
    const copy = practiceCopy(handle)
    const { text } = copy
    const {
      gametype,
      gameModes,
      RANGE_SPOTS,
      activeSpotId,
      gradeResult,
      viewMode,
      onGametypeChange,
      onActiveSpotIdClick,
      onViewModeClick,
    } = handle.props
    const modes = gameModes.length ? gameModes : fallbackGameModes

    return (
      <div class="rw-surface rounded-xl border border-white/10 bg-paper-elevation1 p-3 flex items-center justify-between flex-wrap gap-2.5">
        <div class="flex items-center gap-2 flex-wrap">
          <select
            aria-label={text('选择赛制', 'Game format')}
            data-tst="gmf_selector_opener"
            value={gametype}
            class="min-w-0 max-w-full rounded border border-white/15 bg-paper-elevation3 px-2.5 py-1.5 text-[12px]"
            mix={on('change', onGametypeChange)}
          >
            {modes.some(({ id }) => id === gametype) ? null : (
              <option value={gametype}>{copy.modeName(fallbackGameModes.find(({ id }) => id === gametype)?.name ?? gametype)}</option>
            )}
            {modes.map((m) => (
              <option key={m.id} value={m.id}>{copy.modeName(m.name)}</option>
            ))}
          </select>

          <div class="flex items-center gap-1.5 flex-wrap">
            {RANGE_SPOTS.map((s) => (
              <button
                key={s.id}
                type="button"
                data-tst={s.tst}
                class="rw-filter-pill text-[11px]"
                aria-pressed={activeSpotId === s.id}
                style={activeSpotId === s.id ? { borderColor: 'var(--palette-primary-main)', color: 'var(--palette-primary-main)' } : undefined}
                mix={on('click', () => onActiveSpotIdClick(s))}
              >
                {text(s.label, s.labelEn)}
              </button>
            ))}
          </div>
        </div>

        {gradeResult ? (
          <div class="rw-toggle-group">
            {(
              [
                ['user', text('我的范围', 'My range')],
                ['gto', text('GTO 参考', 'GTO reference')],
                ['diff', text('对比差异', 'Difference')],
              ] as const
            ).map(([m, label]) => (
              <button
                key={m}
                type="button"
                class="rw-toggle-btn text-[12px]"
                aria-pressed={viewMode === m}
                mix={on('click', () => onViewModeClick(m))}
              >
                {label}
              </button>
            ))}
          </div>
        ) : null}
      </div>
    )
  }
}

type RangeBuilderGridProps = {
  paintedCount: number
  loadingSpot: boolean
  history: RangeBuilderHistory
  gtoSpot: SpotSolutionPayload | null
  gradeResult: { accuracyPct: number; mistakes: Array<{ hand: string; delta: number; }>; gradedCells: number; cellDeltas: Record<string, number>; } | null
  viewMode: 'user' | 'diff' | 'gto'
  activeHand: string
  onUndo: () => void
  onRedo: () => void
  onClearRange: () => void
  onStartPainting: (hand: string) => void
  onEnterCell: (hand: string) => void
}

export function RangeBuilderGrid(handle: Handle<RangeBuilderGridProps>) {
  return () => {
    const copy = practiceCopy(handle)
    const { text } = copy
    const {
      paintedCount,
      loadingSpot,
      history,
      gtoSpot,
      gradeResult,
      viewMode,
      activeHand,
      onUndo,
      onRedo,
      onClearRange,
      onStartPainting,
      onEnterCell,
    } = handle.props

    return (
      <div class="rw-surface rw-matrix-wrap rounded-xl border border-white/10 bg-paper-elevation1 p-3 flex flex-col gap-3 select-none">
        <div class="flex items-center justify-between flex-wrap gap-2 text-[12px]">
          <div class="flex items-center gap-2">
            <span class="text-text-secondary">{text('已标记牌型', 'Painted classes')}</span>
            <strong class="text-primary-main">{paintedCount} / 169</strong>
            {loadingSpot ? <span class="text-text-secondary">{text('· 加载 GTO 参考中…', '· Loading GTO reference…')}</span> : null}
          </div>

          <div class="flex items-center gap-1.5">
            <button
              type="button"
              data-tst="btn-rb-undo"
              disabled={history.past.length === 0}
              class="rw-btn rw-btn-sm rw-btn-outline"
              title={text('撤销 (Ctrl+Z)', 'Undo (Ctrl+Z)')}
              mix={on('click', onUndo)}
            >
              {text('↶ 撤回 (', '↶ Undo (')}{history.past.length})
            </button>
            <button
              type="button"
              data-tst="btn-rb-redo"
              disabled={history.future.length === 0}
              class="rw-btn rw-btn-sm rw-btn-outline"
              title={text('重做 (Ctrl+Y)', 'Redo (Ctrl+Y)')}
              mix={on('click', onRedo)}
            >
              {text('↷ 重做 (', '↷ Redo (')}{history.future.length})
            </button>
            <button
              type="button"
              data-tst="btn-rb-reset"
              class="rw-btn rw-btn-sm rw-btn-secondary"
              mix={on('click', onClearRange)}
            >
              {text('重置', 'Reset')}
            </button>
          </div>
        </div>

        <div
          class="rw-matrix-13x13 mx-auto"
          role="group"
          aria-label={text('169格范围绘制矩阵', '169-class range grid')}
          style={{ touchAction: 'none' }}
        >
          {grid.map((hand, idx) => {
            const cell = history.present[hand] ?? {}
            const gtoProbs = gtoSpot?.matrix[hand]?.probs ?? {}
            const delta = gradeResult?.cellDeltas[hand]

            let rPct = 0
            let cPct = 0
            if (viewMode === 'gto') {
              for (const a of gtoSpot?.actions ?? []) {
                const p = (gtoProbs[a.code] ?? 0) * 100
                if (a.kind === 'call' || a.kind === 'check') cPct += p
                else if (a.kind !== 'fold') rPct += p
              }
            } else {
              for (const [k, v] of Object.entries(cell)) {
                const kind = rangeStrategyActionKind(k)
                if (kind === 'call' || kind === 'check') cPct += v * 100
                else if (kind === 'raise') rPct += v * 100
              }
            }
            rPct = Math.min(100, Math.round(rPct))
            cPct = Math.min(100 - rPct, Math.round(cPct))

            const bg =
              rPct + cPct > 0
                ? `linear-gradient(90deg, var(--clr-R1) 0% ${rPct}%, var(--clr-C) ${rPct}% ${rPct + cPct}%, var(--palette-paper-elevation4) ${rPct + cPct}% 100%)`
                : 'var(--palette-paper-elevation4)'

            let diffOutline: string | undefined
            if (viewMode === 'diff' && delta !== undefined) {
              if (delta > 30) diffOutline = '2px solid #e72341'
              else if (delta > 15) diffOutline = '2px solid #fff176'
              else if (rPct + cPct > 0) diffOutline = '1px solid rgba(130,222,209,0.55)'
            } else if (activeHand === hand) {
              diffOutline = '2px solid #fff'
            }

            return (
              <button
                key={hand}
                type="button"
                data-tst={`range_table_cell_0_${idx}`}
                aria-pressed={activeHand === hand}
                class="rw-matrix-cell cursor-crosshair"
                style={{
                  background: bg,
                  outline: diffOutline,
                  zIndex: activeHand === hand ? 3 : undefined,
                }}
                mix={[
                  on('pointerdown', (e) => {
                    e.preventDefault()
                    onStartPainting(hand)
                  }),
                  on('pointerenter', () => onEnterCell(hand)),
                ]}
              >
                <span>{hand}</span>
                {viewMode === 'diff' && delta !== undefined && delta > 10 ? (
                  <small style={{ color: delta > 30 ? '#ff9ea8' : '#fff176' }}>Δ{Math.round(delta)}%</small>
                ) : rPct + cPct > 0 ? (
                  <small>{rPct + cPct}%</small>
                ) : null}
              </button>
            )
          })}
        </div>
      </div>
    )
  }
}
