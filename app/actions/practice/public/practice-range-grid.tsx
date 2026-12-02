import { attrs, css, on, type Handle } from 'remix/component'
import { HandMatrix } from '../../../ui/public/hand-matrix.tsx'
import { rangeCellAppearance, type RangeBuilderHistory } from './range-builder-engine.ts'
import type { SpotSolutionPayload } from './practice-types.ts'
import { practiceCopy } from './practice-copy.ts'

export type RangeViewMode = 'user' | 'diff' | 'gto'

export interface RangeDraftAssessment {
  accuracyPct: number
  mistakes: Array<{ hand: string; delta: number }>
  gradedCells: number
  cellDeltas: Record<string, number>
}

type RangeBuilderGridProps = {
  paintedCount: number
  referenceStatus: 'idle' | 'loading' | 'unavailable' | 'error' | 'ready'
  referenceLabel?: string
  history: RangeBuilderHistory
  gtoSpot: SpotSolutionPayload | null
  gradeResult: RangeDraftAssessment | null
  viewMode: RangeViewMode
  activeHand: string
  onViewModeClick: (mode: RangeViewMode) => void
  onRetryReference: () => Promise<void>
  onSelectHand: (hand: string) => void
  onPaintHand: (hand: string) => void
  onUndo: () => void
  onRedo: () => void
  onClearRange: () => void
  onStartPainting: (hand: string) => void
  onEnterCell: (hand: string) => void
}

const compactRangeCells = css({
  containerType: 'inline-size',
  '@container (max-width: 440px)': {
    '& > .rw-matrix-cell': {
      padding: '1px',
      '& > span': { fontSize: 'clamp(6px, 2.55cqi, 11px)', lineHeight: 1, whiteSpace: 'nowrap' },
      '& > small': { fontSize: 'clamp(4.5px, 1.8cqi, 9px)', lineHeight: 1, whiteSpace: 'nowrap' },
    },
  },
  '@container (max-width: 260px)': {
    '& > .rw-matrix-cell': { paddingInline: 0 },
  },
})

export function RangeBuilderGrid(handle: Handle<RangeBuilderGridProps>) {
  return () => {
    const { text } = practiceCopy(handle)
    const {
      paintedCount,
      referenceStatus,
      referenceLabel,
      history,
      gtoSpot,
      gradeResult,
      viewMode,
      activeHand,
      onViewModeClick,
      onRetryReference,
      onSelectHand,
      onPaintHand,
      onUndo,
      onRedo,
      onClearRange,
      onStartPainting,
      onEnterCell,
    } = handle.props
    const readOnly = viewMode === 'gto'
    const views = [
      ['user', text('我的范围', 'My range')],
      ['gto', text('GTO 参考', 'GTO reference')],
      ['diff', text('范围评价', 'Range assessment')],
    ] as const

    return (
      <div class="rw-surface rw-matrix-wrap rounded-xl border border-white/10 bg-paper-elevation1 p-3 flex flex-col gap-3 select-none">
        <div class="rw-toggle-group self-start flex-wrap" role="group" aria-label={text('范围视图', 'Range view')}>
          {views.map(([mode, label]) => (
            <button
              key={mode}
              type="button"
              class="rw-toggle-btn text-[12px]"
              data-tst={`range-editor-view-${mode}`}
              aria-pressed={viewMode === mode}
              mix={on('click', () => onViewModeClick(mode))}
            >
              {label}
            </button>
          ))}
        </div>
        {viewMode !== 'user' ? (
          <div class="flex flex-wrap items-center gap-2 text-[12px] text-text-secondary">
            <span data-tst="range-editor-reference-context">
              {referenceLabel ?? text('此策略没有对应的参考场景', 'No reference scenario for this strategy')}
              {gtoSpot?.solverSource === 'sampled_mccfr' ? text(' · 预计算采样策略', ' · Precomputed sampled strategy') : null}
            </span>
            {referenceStatus === 'loading' ? <span role="status">{text('正在加载 GTO 参考…', 'Loading GTO reference…')}</span> : null}
            {referenceStatus === 'unavailable' && referenceLabel ? <span role="status">{text('此场景没有可用的 GTO 参考范围。', 'No GTO reference range is available for this scenario.')}</span> : null}
            {referenceStatus === 'error' ? <>
              <span role="status">{text('未能加载 GTO 参考范围。', 'Could not load the GTO reference range.')}</span>
              <button type="button" class="rw-btn rw-btn-sm rw-btn-outline" mix={on('click', () => void onRetryReference())}>
                {text('重试', 'Retry')}
              </button>
            </> : null}
          </div>
        ) : null}
        <div class="flex items-center justify-between flex-wrap gap-2 text-[12px]">
          {readOnly ? null : <div class="flex items-center gap-2">
            <span class="text-text-secondary">{text('已标记牌型', 'Painted classes')}</span>
            <strong class="text-primary-main">{paintedCount} / 169</strong>
          </div>}

          {readOnly ? null : <div class="flex items-center gap-1.5">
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
          </div>}
        </div>

        {(!readOnly || gtoSpot) && <HandMatrix
          layout="square"
          aria-label={readOnly ? text('GTO 参考范围矩阵', 'GTO reference range matrix') : text('169 格范围绘制矩阵', '169-class range grid')}
          mix={[compactRangeCells, attrs({ style: { marginInline: 'auto', touchAction: readOnly ? 'auto' : 'none' } })]}
          renderCell={(hand, idx) => {
            const cell = readOnly ? gtoSpot?.matrix[hand]?.probs : history.present[hand]
            const { background, markedPct } = rangeCellAppearance(cell)
            const delta = gradeResult?.cellDeltas[hand]

            let diffOutline: string | undefined
            if (viewMode === 'diff' && delta !== undefined) {
              if (delta > 30) diffOutline = '2px solid #e72341'
              else if (delta > 15) diffOutline = '2px solid #fff176'
              else if (markedPct > 0) diffOutline = '1px solid rgba(130,222,209,0.55)'
            } else if (activeHand === hand) {
              diffOutline = '2px solid #fff'
            }

            return (
              <button
                key={hand}
                type="button"
                data-tst={`range_table_cell_0_${idx}`}
                aria-pressed={activeHand === hand}
                class={readOnly ? 'rw-matrix-cell' : 'rw-matrix-cell cursor-crosshair'}
                style={{
                  background: `${background} no-repeat`,
                  outline: diffOutline,
                  zIndex: activeHand === hand ? 3 : undefined,
                }}
                mix={readOnly ? on('click', () => onSelectHand(hand)) : [
                  on('pointerdown', (e) => {
                    if (e.button !== 0) return
                    e.preventDefault()
                    e.currentTarget.focus()
                    onStartPainting(hand)
                  }),
                  on('pointerenter', () => onEnterCell(hand)),
                  on('click', (e) => {
                    if (e.detail === 0) onPaintHand(hand)
                  }),
                ]}
              >
                <span>{hand}</span>
                {viewMode === 'diff' && delta !== undefined && delta > 10 ? (
                  <small style={{ color: delta > 30 ? '#ff9ea8' : '#fff176' }}>Δ{Math.round(delta)}%</small>
                ) : markedPct > 0 ? (
                  <small>{Math.round(markedPct)}%</small>
                ) : null}
              </button>
            )
          }}
        />}
      </div>
    )
  }
}
