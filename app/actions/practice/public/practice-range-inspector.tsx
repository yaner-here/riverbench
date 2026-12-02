import { on, type Handle } from 'remix/component'
import { ranks } from '../../../data/public/poker.js'
import type { SpotSolutionPayload } from './practice-types.ts'
import { rangeBrushColors, type RangeBrush, type RangeBuilderHistory } from './range-builder-engine.ts'
import type { RangeDraftAssessment } from './practice-range-grid.tsx'
import { practiceCopy } from './practice-copy.ts'

const BRUSH_LABELS: Record<RangeBrush, [string, string]> = {
  Raise: ['加注 / 下注', 'Raise / Bet'],
  Call: ['跟注', 'Call'],
  Check: ['过牌', 'Check'],
  Fold: ['弃牌 / 清除', 'Fold / Clear'],
}

type RangeBuilderBrushControlsProps = {
  weightPct: number
  brush: RangeBrush
  readOnly: boolean
  onBrushClick: (brush: RangeBrush) => void
  onWeightPctClick: (w: number) => void
}

export function RangeBuilderBrushControls(handle: Handle<RangeBuilderBrushControlsProps>) {
  return () => {
    const { text } = practiceCopy(handle)
    const { weightPct, brush, readOnly, onBrushClick, onWeightPctClick } = handle.props
    if (readOnly) return null

    return (
      <div class="rw-surface rounded-xl border border-white/10 bg-paper-elevation1 p-4 flex flex-col gap-3">
        <div class="flex items-center justify-between">
          <strong class="text-[14px]">{text('绘制画笔', 'Action brush')}</strong>
          <span class="text-[12px] text-primary-main font-semibold">{text('权重', 'Weight')} {weightPct}%</span>
        </div>

        <div class="grid grid-cols-2 gap-2" data-tst="gwbtn_painter">
          {(['Raise', 'Call', 'Check', 'Fold'] as const).map((b) => (
            <button
              key={b}
              type="button"
              aria-pressed={brush === b}
              class="rw-btn rw-btn-md justify-start px-3"
              style={{
                background: brush === b ? rangeBrushColors[b] : 'var(--palette-paper-elevation4)',
                color: '#fff',
                outline: brush === b ? '2px solid #fff' : undefined,
              }}
              mix={on('click', () => onBrushClick(b))}
            >
              {text(...BRUSH_LABELS[b])}
            </button>
          ))}
        </div>

        {/* Weight Preset Buttons */}
        <div class="flex flex-col gap-1.5 pt-1" role="group" aria-label={text('画笔频率权重', 'Brush frequency')}>
          <span class="text-[11px] text-text-secondary">{text('画笔权重', 'Brush weight')}</span>
          <div class="flex justify-between gap-1">
            {[0, 25, 50, 75, 100].map((w) => (
              <button
                key={w}
                type="button"
                class="rw-toggle-btn flex-1 text-[11px] h-6 px-1"
                aria-pressed={weightPct === w}
                mix={on('click', () => onWeightPctClick(w))}
              >
                {w}%
              </button>
            ))}
          </div>
        </div>

      </div>
    )
  }
}

type RangeBuilderInspectorProps = {
  inspectorTab: 'filters' | 'summary' | 'hands'
  gradeResult: RangeDraftAssessment | null
  raiseWeightSum: number
  callWeightSum: number
  activeHand: string
  history: RangeBuilderHistory
  paintCategory: (predicate: (hc: string) => boolean) => void
  gtoSpot: SpotSolutionPayload | null
  readOnly: boolean
  onInspectorTabClick: (id: 'filters' | 'summary' | 'hands') => void
}

export function RangeBuilderInspector(handle: Handle<RangeBuilderInspectorProps>) {
  return () => {
    const copy = practiceCopy(handle)
    const { text } = copy
    const {
      inspectorTab,
      gradeResult,
      raiseWeightSum,
      callWeightSum,
      activeHand,
      history,
      paintCategory,
      gtoSpot,
      readOnly,
      onInspectorTabClick,
    } = handle.props
    const candidateGtoCell = gtoSpot?.matrix[activeHand]
    const activeGtoCell = candidateGtoCell && Object.values(candidateGtoCell.probs).some((p) => p > 0)
      ? candidateGtoCell : undefined
    const tabs = [
      ['summary', text('概览', 'Overview'), 'tab_summary'],
      ['hands', text('手牌', 'Hands'), 'tab_hands'],
      ['filters', text('批量编辑', 'Batch edit'), 'tab_filters'],
    ] as const

    return (
      <div class="rw-surface rounded-xl border border-white/10 bg-paper-elevation1 p-3.5 flex flex-col gap-3">
        <div class="rw-toggle-group w-full" role="group" aria-label={text('范围详情', 'Range details')}>
          {tabs.filter(([id]) => !readOnly || id !== 'filters').map(([id, label, tst]) => (
            <button
              key={id}
              type="button"
              data-tst={tst}
              class="rw-toggle-btn flex-1 px-1 text-[11px]"
              aria-pressed={inspectorTab === id}
              mix={on('click', () => onInspectorTabClick(id))}
            >
              {label}
            </button>
          ))}
        </div>

        {inspectorTab === 'summary' && (!readOnly || gtoSpot) ? (
          <div class="flex flex-col gap-2.5 text-[12px] tabular-nums">
            {gradeResult ? (
              <div data-tst="range-editor-assessment" class="rounded-lg border border-primary-main/35 bg-paper-elevation2 p-3 flex flex-col gap-2">
                <div class="flex items-center justify-between">
                  <span class="text-text-secondary">{text('GTO 匹配度', 'GTO match')}</span>
                  <strong data-tst="range-editor-assessment-score" class="text-[20px] text-primary-main">{gradeResult.accuracyPct}%</strong>
                </div>
                <div class="text-[11px] text-text-secondary">
                  {text(`已对比 ${gradeResult.gradedCells} 类手牌`, `Compared ${gradeResult.gradedCells} hand classes`)}
                </div>
                {gradeResult.mistakes.length > 0 ? (
                  <div class="flex flex-col gap-1 max-h-[140px] overflow-y-auto pt-1 border-t border-white/10">
                    <div class="text-[11px] text-text-secondary">{text('差异最大的牌型', 'Largest differences')}</div>
                    {gradeResult.mistakes.slice(0, 8).map((m) => (
                      <div key={m.hand} class="flex justify-between text-[11px]">
                        <strong>{m.hand}</strong>
                        <span class="text-error-main">{text(`${m.delta} 个百分点`, `${m.delta} pp`)}</span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div class="text-[11px] text-primary-main">{text('与所比较的 GTO 范围一致。', 'Matches the compared GTO range.')}</div>
                )}
              </div>
            ) : null}

            <div class="rw-surface-2 p-3 flex flex-col gap-1.5">
              <div class="flex justify-between">
                <span class="text-text-secondary">{text('加注 / 下注手型', 'Raise / bet classes')}</span>
                <strong>{((raiseWeightSum / 169) * 100).toFixed(1)}%</strong>
              </div>
              <div class="flex justify-between">
                <span class="text-text-secondary">{text('跟注 / 过牌手型', 'Call / check classes')}</span>
                <strong>{((callWeightSum / 169) * 100).toFixed(1)}%</strong>
              </div>
            </div>
          </div>
        ) : null}

        {inspectorTab === 'hands' && (!readOnly || gtoSpot) ? (
          <div class="rw-surface-2 p-3 flex flex-col gap-2 text-[12px] tabular-nums">
            <div class="flex justify-between">
              <strong>{text('当前选中', 'Selected')} {activeHand}</strong>
              {activeGtoCell ? <span class="text-text-secondary">{text(`${activeGtoCell.combos} 个组合`, `${activeGtoCell.combos} combos`)}</span> : null}
            </div>
            {!readOnly && <div class="text-[11px] text-text-secondary">
              {Object.entries(history.present[activeHand] ?? {}).map(([key, weight]) => `${copy.action(key)} ${Math.round(weight * 100)}%`).join(' · ') || text('草稿中未标记这类手牌', 'Unmarked in your draft')}
            </div>}
            {activeGtoCell ? (
              <div class="flex flex-col gap-1 pt-1 border-t border-white/10">
                <div class="text-[11px] text-text-secondary">{text('GTO 参考频率', 'GTO reference frequencies')}</div>
                {Object.entries(activeGtoCell.probs).map(([code, p]) => (
                  <div key={code} class="flex justify-between">
                    <span>{copy.action(gtoSpot?.actions.find((action) => action.code === code)?.label ?? code)}</span>
                    <strong>{(p * 100).toFixed(1)}%</strong>
                  </div>
                ))}
              </div>
            ) : readOnly ? <div class="text-[11px] text-text-secondary">{text('此牌型没有参考频率。', 'No reference frequencies for this hand class.')}</div> : null}
          </div>
        ) : null}

        {inspectorTab === 'filters' && !readOnly ? (
          <div class="flex flex-wrap gap-1.5 text-[11px]">
            <button
              type="button"
              class="rw-filter-pill"
              mix={on('click', () => paintCategory((hc) => hc.length === 2))}
            >
              {text('涂抹所有口袋对', 'Paint all pocket pairs')}
            </button>
            <button
              type="button"
              class="rw-filter-pill"
              mix={on('click', () => paintCategory((hc) => hc[0] === 'A' && hc.endsWith('s')))}
            >
              {text('涂抹同花 Ax', 'Paint suited Ax')}
            </button>
            <button
              type="button"
              class="rw-filter-pill"
              mix={on('click', () => paintCategory((hc) => hc.endsWith('s') && Math.abs(ranks.indexOf(hc[0]!) - ranks.indexOf(hc[1]!)) === 1))}
            >
              {text('涂抹同花连张', 'Paint suited connectors')}
            </button>
            <button
              type="button"
              class="rw-filter-pill"
              mix={on('click', () => paintCategory((hc) => 'AKQJT'.includes(hc[0]!) && 'AKQJT'.includes(hc[1]!)))}
            >
              {text('涂抹两张高牌', 'Paint broadways')}
            </button>
          </div>
        ) : null}
      </div>
    )
  }
}
