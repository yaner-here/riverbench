import type { RangeSpotPreset } from './practice-range-builder.tsx'
import { on } from 'remix/component'
import type { Handle } from 'remix/component'
import { ranks } from '../../../data/public/poker.js'
import { CardMini } from '../../../ui/public/icons.tsx'
import type { SpotSolutionPayload } from './practice-types.ts'
import { type RangeBrush, type RangeBuilderHistory } from './range-builder-engine.ts'
import type { GtoHandClassCell } from '../../../data/public/gto-library-types.ts'
import type { RangeBuilderAttemptRecord } from '../../../data/public/practice-records.ts'
import { practiceCopy } from './practice-copy.ts'

const BRUSH_META: Record<RangeBrush, { label: [string, string]; color: string }> = {
  Raise: { label: ['加注 / 下注', 'Raise / Bet'], color: 'var(--clr-R1)' },
  Call: { label: ['跟注', 'Call'], color: 'var(--clr-C)' },
  Check: { label: ['过牌', 'Check'], color: 'var(--clr-X)' },
  Fold: { label: ['弃牌 / 清除', 'Fold / Clear'], color: 'var(--clr-F)' },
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
    const copy = practiceCopy(handle)
    const { text } = copy
    const { weightPct, brush, grading, submitAndGrade, statusMsg, onBrushClick, onWeightPctClick } = handle.props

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
                background: brush === b ? BRUSH_META[b].color : 'var(--palette-paper-elevation4)',
                color: '#fff',
                outline: brush === b ? '2px solid #fff' : undefined,
              }}
              mix={on('click', () => onBrushClick(b))}
            >
              {text(...BRUSH_META[b].label)}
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

        <button
          type="button"
          disabled={grading}
          data-tst="btn-submit-range-builder"
          class="rw-btn rw-btn-lg rw-btn-primary w-full mt-1"
          mix={on('click', () => {
            void submitAndGrade()
          })}
        >
          {grading ? text('正在评分…', 'Grading…') : text('提交并检查范围', 'Submit and compare')}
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
    const copy = practiceCopy(handle)
    const { text } = copy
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
              ['summary', text('总结', 'Summary'), 'tab_summary'],
              ['hands', text('手牌', 'Hands'), 'tab_hands'],
              ['filters', text('筛选器', 'Filters'), 'tab_filters'],
              ['table', text('牌桌', 'Table'), 'tab_poker_table'],
              ['hint', text('提示', 'Hint'), 'tab_hint'],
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
                  <span class="text-text-secondary">{text('GTO 准确度', 'GTO accuracy')}</span>
                  <strong class="text-[20px] text-primary-main">{gradeResult.accuracyPct}%</strong>
                </div>
                {gradeResult.mistakes.length > 0 ? (
                  <div class="flex flex-col gap-1 max-h-[140px] overflow-y-auto pt-1 border-t border-white/10">
                    <div class="text-[11px] text-text-secondary">{text('偏差较大的牌型', 'Largest differences by hand class')}</div>
                    {gradeResult.mistakes.slice(0, 8).map((m) => (
                      <div key={m.hand} class="flex justify-between text-[11px]">
                        <strong>{m.hand}</strong>
                        <span class="text-error-main">{text('偏差', 'Loss')} {m.delta}%</span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div class="text-[11px] text-primary-main">{text('完美还原 GTO 范围！', 'Your range matches the GTO reference.')}</div>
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

            {attempts.length > 0 ? (
              <div class="flex flex-col gap-1 text-[11px]">
                <div class="text-text-secondary font-medium">{text('最近提交记录', 'Recent attempts')}</div>
                {attempts.slice(0, 4).map((a) => (
                  <div key={a.id} class="rw-surface-2 px-2.5 py-1.5 flex justify-between">
                    <span>{a.difficulty === 'easy' ? text('简易', 'Easy') : a.difficulty === 'medium' ? text('中级', 'Medium') : text('困难', 'Hard')} · {a.depth} BB</span>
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
              <strong>{text('当前选中', 'Selected')} {activeHand}</strong>
              <span class="text-text-secondary">{text(`${activeGtoCell?.combos ?? 0} 个组合`, `${activeGtoCell?.combos ?? 0} combos`)}</span>
            </div>
            <div class="text-[11px] text-text-secondary">
              {text('当前策略分配：', 'Your action mix:')}{Object.entries(history.present[activeHand] ?? { Fold: 1 }).map(([key, weight]) => `${copy.action(key)} ${Math.round(weight * 100)}%`).join(' · ')}
            </div>
            {activeGtoCell ? (
              <div class="flex flex-col gap-1 pt-1 border-t border-white/10">
                <div class="text-[11px] text-text-secondary">{text(`GTO 参考频率（EV ${activeGtoCell.ev} BB）`, `GTO reference frequencies (EV ${activeGtoCell.ev} BB)`)}</div>
                {Object.entries(activeGtoCell.probs).map(([code, p]) => (
                  <div key={code} class="flex justify-between">
                    <span>{copy.action(gtoSpot?.actions.find((action) => action.code === code)?.label ?? code)}</span>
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

        {inspectorTab === 'table' ? (
          <div class="rw-surface-2 p-3 flex flex-col gap-2 text-[12px]">
            <div class="flex justify-between">
              <span class="text-text-secondary">{text('行动方', 'Acting player')}</span>
              <strong>{sp.actorPos} ({sp.relPos})</strong>
            </div>
            <div class="flex justify-between">
              <span class="text-text-secondary">{text('对手', 'Opponent')}</span>
              <strong>{sp.villainPos}</strong>
            </div>
            <div class="flex justify-between">
              <span class="text-text-secondary">{text('底池', 'Pot')}</span>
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
            {text(`${sp.actorPos} 在 ${depth} BB ${copy.pot(sp.potType)} 场景的参考入池频率约为 `, `The reference play frequency for ${sp.actorPos} at ${depth} BB is `)}
            <strong class="text-primary-main">
              {gtoSpot ? `${((1 - (gtoSpot.actions.find((a) => a.kind === 'fold')?.totalFreq ?? 0)) * 100).toFixed(1)}%` : '—'}
            </strong>
            {text('。可从同花 Ax 和口袋对子开始构建范围。', '. Try building your range from suited Ax and pocket pairs.')}
          </div>
        ) : null}
      </div>
    )
  }
}
