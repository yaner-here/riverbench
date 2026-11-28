import type { RangeSpotPreset } from './practice-range-builder.tsx'
import { on } from 'remix/component'
import type { Handle } from 'remix/component'
import { ranks } from '../../../data/public/poker.js'
import { CardMini } from '../../../ui/public/icons.tsx'
import type { SpotSolutionPayload } from './practice-types.ts'
import { type RangeBrush, type RangeBuilderHistory } from './range-builder-engine.ts'
import type { GtoHandClassCell } from '../../../data/public/gto-library-types.ts'
import type { RangeBuilderAttemptRecord } from '../../../data/public/practice-records.ts'

const BRUSH_META: Record<RangeBrush, { label: string; color: string }> = {
  Raise: { label: '加注 Raise / Bet', color: 'var(--clr-R1)' },
  Call: { label: '跟注 Call', color: 'var(--clr-C)' },
  Check: { label: '过牌 Check', color: 'var(--clr-X)' },
  Fold: { label: '弃牌 / 清除', color: 'var(--clr-F)' },
}

type RangeBuilderBrushControlsProps = {
  weightPct: number
  brush: RangeBrush
  grading: boolean
  submitAndGrade: () => Promise<void>
  statusMsg: string
  onBrushClick: (b: 'Raise' | 'Call' | 'Check' | 'Fold') => void
  onWeightPctClick: (w: number) => void
}

export function RangeBuilderBrushControls(handle: Handle<RangeBuilderBrushControlsProps>) {
  return () => {
    const { weightPct, brush, grading, submitAndGrade, statusMsg, onBrushClick, onWeightPctClick } = handle.props

    return (
      <div class="rw-surface rounded-xl border border-white/10 bg-paper-elevation1 p-4 flex flex-col gap-3">
        <div class="flex items-center justify-between">
          <strong class="text-[14px]">绘制画笔</strong>
          <span class="text-[12px] text-primary-main font-semibold">权重 {weightPct}%</span>
        </div>

        <div class="grid grid-cols-2 gap-2" data-tst="gwbtn_painter">
          {(['Raise', 'Call', 'Check', 'Fold'] as const).map((b) => (
            <button
              key={b}
              type="button"
              aria-pressed={brush === b}
              class="rw-btn rw-btn-md justify-start px-3"
              style={{
                background: brush === b ? BRUSH_META[b].color : 'var(--palette-paper-elevation4)',
                color: '#fff',
                outline: brush === b ? '2px solid #fff' : undefined,
              }}
              mix={on('click', () => onBrushClick(b))}
            >
              {BRUSH_META[b].label}
            </button>
          ))}
        </div>

        {/* Weight Preset Buttons */}
        <div class="flex flex-col gap-1.5 pt-1" role="group" aria-label="画笔频率权重">
          <span class="text-[11px] text-text-secondary">画笔权重</span>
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

        <button
          type="button"
          disabled={grading}
          data-tst="btn-submit-range-builder"
          class="rw-btn rw-btn-lg rw-btn-primary w-full mt-1"
          mix={on('click', () => {
            void submitAndGrade()
          })}
        >
          {grading ? '正在评分…' : '提交并检查范围'}
        </button>

        {statusMsg ? (
          <div role="status" class="rounded-lg border border-primary-main/30 bg-paper-elevation2 px-3 py-2 text-[12px] text-primary-main">
            {statusMsg}
          </div>
        ) : null}
      </div>
    )
  }
}

type RangeBuilderInspectorProps = {
  inspectorTab: 'table' | 'hint' | 'filters' | 'summary' | 'hands'
  gradeResult: { accuracyPct: number; mistakes: Array<{ hand: string; delta: number; }>; gradedCells: number; cellDeltas: Record<string, number>; } | null
  raiseWeightSum: number
  callWeightSum: number
  attempts: RangeBuilderAttemptRecord[]
  activeHand: string
  activeGtoCell?: GtoHandClassCell
  history: RangeBuilderHistory
  paintCategory: (predicate: (hc: string) => boolean) => void
  sp: RangeSpotPreset
  depth: string
  gtoSpot: SpotSolutionPayload | null
  onInspectorTabClick: (id: 'table' | 'hint' | 'filters' | 'summary' | 'hands') => void
}

export function RangeBuilderInspector(handle: Handle<RangeBuilderInspectorProps>) {
  return () => {
    const {
      inspectorTab,
      gradeResult,
      raiseWeightSum,
      callWeightSum,
      attempts,
      activeHand,
      activeGtoCell,
      history,
      paintCategory,
      sp,
      depth,
      gtoSpot,
      onInspectorTabClick,
    } = handle.props

    return (
      <div class="rw-surface rounded-xl border border-white/10 bg-paper-elevation1 p-3.5 flex flex-col gap-3">
        <div class="rw-toggle-group w-full">
          {(
            [
              ['summary', '总结', 'tab_summary'],
              ['hands', '手牌', 'tab_hands'],
              ['filters', '筛选器', 'tab_filters'],
              ['table', '牌桌', 'tab_poker_table'],
              ['hint', '提示', 'tab_hint'],
            ] as const
          ).map(([id, label, tst]) => (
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

        {inspectorTab === 'summary' ? (
          <div class="flex flex-col gap-2.5 text-[12px] tabular-nums">
            {gradeResult ? (
              <div class="rounded-lg border border-primary-main/35 bg-paper-elevation2 p-3 flex flex-col gap-2">
                <div class="flex items-center justify-between">
                  <span class="text-text-secondary">GTO 准确度</span>
                  <strong class="text-[20px] text-primary-main">{gradeResult.accuracyPct}%</strong>
                </div>
                {gradeResult.mistakes.length > 0 ? (
                  <div class="flex flex-col gap-1 max-h-[140px] overflow-y-auto pt-1 border-t border-white/10">
                    <div class="text-[11px] text-text-secondary">偏差较大的牌型</div>
                    {gradeResult.mistakes.slice(0, 8).map((m) => (
                      <div key={m.hand} class="flex justify-between text-[11px]">
                        <strong>{m.hand}</strong>
                        <span class="text-error-main">偏差 {m.delta}%</span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div class="text-[11px] text-primary-main">完美还原 GTO 范围！</div>
                )}
              </div>
            ) : null}

            <div class="rw-surface-2 p-3 flex flex-col gap-1.5">
              <div class="flex justify-between">
                <span class="text-text-secondary">Raise/Bet 类</span>
                <strong>{((raiseWeightSum / 169) * 100).toFixed(1)}%</strong>
              </div>
              <div class="flex justify-between">
                <span class="text-text-secondary">Call/Check 类</span>
                <strong>{((callWeightSum / 169) * 100).toFixed(1)}%</strong>
              </div>
            </div>

            {attempts.length > 0 ? (
              <div class="flex flex-col gap-1 text-[11px]">
                <div class="text-text-secondary font-medium">最近提交记录</div>
                {attempts.slice(0, 4).map((a) => (
                  <div key={a.id} class="rw-surface-2 px-2.5 py-1.5 flex justify-between">
                    <span>{a.difficulty} · {a.depth}bb</span>
                    <strong class="text-primary-main">{a.accuracyPct}%</strong>
                  </div>
                ))}
              </div>
            ) : null}
          </div>
        ) : null}

        {inspectorTab === 'hands' ? (
          <div class="rw-surface-2 p-3 flex flex-col gap-2 text-[12px] tabular-nums">
            <div class="flex justify-between">
              <strong>当前选中 {activeHand}</strong>
              <span class="text-text-secondary">{activeGtoCell?.combos ?? 0} 个组合</span>
            </div>
            <div class="text-[11px] text-text-secondary">
              当前策略分配：{JSON.stringify(history.present[activeHand] ?? { Fold: 1 })}
            </div>
            {activeGtoCell ? (
              <div class="flex flex-col gap-1 pt-1 border-t border-white/10">
                <div class="text-[11px] text-text-secondary">GTO 参考频率（EV {activeGtoCell.ev} bb）</div>
                {Object.entries(activeGtoCell.probs).map(([code, p]) => (
                  <div key={code} class="flex justify-between">
                    <span>{code}</span>
                    <strong>{(p * 100).toFixed(1)}%</strong>
                  </div>
                ))}
              </div>
            ) : null}
          </div>
        ) : null}

        {inspectorTab === 'filters' ? (
          <div class="flex flex-wrap gap-1.5 text-[11px]">
            <button
              type="button"
              class="rw-filter-pill"
              mix={on('click', () => paintCategory((hc) => hc.length === 2))}
            >
              涂抹所有口袋对
            </button>
            <button
              type="button"
              class="rw-filter-pill"
              mix={on('click', () => paintCategory((hc) => hc[0] === 'A' && hc.endsWith('s')))}
            >
              涂抹同花 Ax
            </button>
            <button
              type="button"
              class="rw-filter-pill"
              mix={on('click', () => paintCategory((hc) => hc.endsWith('s') && Math.abs(ranks.indexOf(hc[0]!) - ranks.indexOf(hc[1]!)) === 1))}
            >
              涂抹同花连张
            </button>
            <button
              type="button"
              class="rw-filter-pill"
              mix={on('click', () => paintCategory((hc) => 'AKQJT'.includes(hc[0]!) && 'AKQJT'.includes(hc[1]!)))}
            >
              涂抹双高张
            </button>
          </div>
        ) : null}

        {inspectorTab === 'table' ? (
          <div class="rw-surface-2 p-3 flex flex-col gap-2 text-[12px]">
            <div class="flex justify-between">
              <span class="text-text-secondary">行动方</span>
              <strong>{sp.actorPos} ({sp.relPos})</strong>
            </div>
            <div class="flex justify-between">
              <span class="text-text-secondary">对手</span>
              <strong>{sp.villainPos}</strong>
            </div>
            <div class="flex justify-between">
              <span class="text-text-secondary">底池</span>
              <strong>{sp.potBb} BB</strong>
            </div>
            {sp.board ? (
              <div class="flex items-center gap-1.5 pt-1">
                {Array.from({ length: Math.floor(sp.board.length / 2) }, (_, idx) => {
                  const r = sp.board[idx * 2]!
                  const s = sp.board[idx * 2 + 1] as 's' | 'h' | 'd' | 'c'
                  return <CardMini key={`${r}${s}-${idx}`} rank={r} suit={s} />
                })}
              </div>
            ) : null}
          </div>
        ) : null}

        {inspectorTab === 'hint' ? (
          <div class="rw-surface-2 p-3 text-[12px] text-text-secondary leading-relaxed">
            提示：{sp.actorPos} 在 {depth}bb {sp.potType} 场景下的总入池比例约为{' '}
            <strong class="text-primary-main">
              {gtoSpot ? `${((1 - (gtoSpot.actions.find((a) => a.kind === 'fold')?.totalFreq ?? 0)) * 100).toFixed(1)}%` : '—'}
            </strong>
            。可点击「提示」结合同花 Ax 与口袋对子先涂抹核心范围再提交对比。
          </div>
        ) : null}
      </div>
    )
  }
}
