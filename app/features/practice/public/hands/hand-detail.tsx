import { attrs, on, ref } from 'remix/component'
import type { Handle } from 'remix/component'

import type { PracticeAction, PracticeDecisionRecord } from '../../../../data/public/practice-records.ts'
import { closeTopLayerDialog, handleDialogBackdropClick } from '../../../../ui/public/dialog-utils.ts'
import { CardMini, GradeBadgeIcon, parseCards } from '../../../../ui/public/icons.tsx'
import { recordedStudyHref } from '../trainer/links.ts'
import type { PracticeHandItem, PracticeSub } from '../types.ts'
import { formatPracticeStreet, practiceCopy } from '../copy.ts'

export interface HandTurnStep extends PracticeAction {
  index: number
  decision?: PracticeDecisionRecord
  decisionNumber?: number
}

export const formatTurnStreet = formatPracticeStreet

const BOARD_CHARS_BY_STREET: Record<PracticeAction['street'], number> = { preflop: 0, flop: 6, turn: 8, river: 10 }

export function parseHandTurns(hand: PracticeHandItem): HandTurnStep[] {
  const decisions = new Map(hand.decisions.map((decision, order) => [
    decision.actionIndex, { decision, decisionNumber: order + 1 },
  ]))
  return hand.actions.map((step, index) => ({ ...step, index, ...decisions.get(index) }))
}

export function formatShortId(id: string): string {
  if (!id) return '—'
  return id.length > 8 ? `${id.slice(0, 8)}…` : id
}

export function PracticeHandDetailDialog(handle: Handle<{
  hand: PracticeHandItem | null
  sessionName?: string
  contextView?: 'session-detail' | 'hands'
  selectedTurnIdx: number
  canPrevHand?: boolean
  canNextHand?: boolean
  dialogRef: (el: HTMLDialogElement | undefined) => void
  onSelectTurn: (idx: number) => void
  onPrevHand?: () => void
  onNextHand?: () => void
  onClose: () => void
  onOpenSession?: (sessionId: string, handId?: number, turnIdx?: number) => void
  onOpenHandInList?: (hand: PracticeHandItem, turnIdx?: number) => void
  onNavigate?: (sub: PracticeSub, query?: string, sessionId?: string) => void
}>) {
  let dialogEl: HTMLDialogElement | undefined

  return () => {
    const copy = practiceCopy(handle)
    const { text } = copy
    const hand = handle.props.hand
    const turns = hand ? parseHandTurns(hand) : []
    const clampedTurnIdx =
      turns.length > 0 ? Math.min(Math.max(0, handle.props.selectedTurnIdx), turns.length - 1) : 0
    const activeTurn = turns[clampedTurnIdx] ?? null
    const activeDecision = activeTurn?.decision
    const studyHref = recordedStudyHref(activeDecision?.spotUrl)
    const recordedBoard = hand?.board ?? ''
    const activeBoard = activeDecision?.board ?? (activeTurn ? recordedBoard.slice(0, BOARD_CHARS_BY_STREET[activeTurn.street]) : recordedBoard)
    const boardCards = parseCards(activeBoard)
    const ending = hand?.result
    const sessionLabel = hand
      ? handle.props.sessionName || text(`对局集 ${formatShortId(hand.sessionId)}`, `Session ${formatShortId(hand.sessionId)}`)
      : ''
    const sessionHref = hand
      ? `/practice/sessions/${encodeURIComponent(hand.sessionId)}?handId=${encodeURIComponent(hand.id)}${turns.length > 0 ? `&turn=${clampedTurnIdx}` : ''}`
      : '/practice/sessions'
    const handsHref = hand
      ? `/practice/hands?sessionId=${encodeURIComponent(hand.sessionId)}&handId=${encodeURIComponent(hand.id)}${turns.length > 0 ? `&turn=${clampedTurnIdx}` : ''}`
      : '/practice/hands'

    return (
      <dialog
        class="rw-dialog"
        data-tst="hand-detail-dialog"
        aria-label={text('对局与决策详情', 'Hand and decision details')}
        mix={[
          attrs({ closedby: 'any' } as Record<string, string>),
          ref((el) => {
            dialogEl = el
            handle.props.dialogRef(el)
          }),
          on('close', () => {
            handle.props.onClose()
          }),
          on('click', (e) => {
            handleDialogBackdropClick(e, () => closeTopLayerDialog(dialogEl))
          }),
        ]}
      >
        {hand ? (
          <div class="w-[min(640px,95vw)] p-5 flex flex-col gap-4">
            {/* Cross-Reference Entity Breadcrumb: 对局集 › 对局 › Turn */}
            <div
              data-tst="entity-ref-breadcrumb"
              class="flex items-center justify-between flex-wrap gap-2 rounded-lg border border-white/10 bg-paper-elevation1 px-3 py-2 text-[11px]"
            >
              <div class="flex items-center gap-1.5 flex-wrap min-w-0">
                {handle.props.contextView === 'session-detail' ? (
                  <span
                    data-tst="ref-link-session"
                    class="inline-flex items-center gap-1 rounded px-2 py-0.5 bg-paper-elevation3 border border-white/10 text-text-secondary font-medium"
                  >
                    <span>{text('对局集', 'Session')}</span>
                    <span class="max-w-[160px] truncate">{sessionLabel}</span>
                  </span>
                ) : (
                  <a
                    href={sessionHref}
                    data-tst="ref-link-session"
                    class="inline-flex items-center gap-1 rounded px-2 py-0.5 bg-paper-elevation3 border border-white/10 text-primary-main hover:border-primary-main/60 font-medium"
                    mix={on('click', (e) => {
                      if (handle.props.onOpenSession) {
                        e.preventDefault()
                        closeTopLayerDialog(dialogEl)
                        handle.props.onOpenSession(hand.sessionId, hand.id, clampedTurnIdx)
                      }
                    })}
                  >
                    <span>{text('对局集', 'Session')}</span>
                    <span class="max-w-[160px] truncate">{sessionLabel}</span>
                  </a>
                )}
                <span class="text-text-secondary" aria-hidden="true">›</span>
                {handle.props.contextView === 'hands' ? (
                  <span
                    data-tst="ref-link-hand"
                    class="inline-flex items-center gap-1 rounded px-2 py-0.5 bg-paper-elevation3 border border-white/10 text-text-secondary font-medium"
                  >
                    <span>{text('对局', 'Hand')}</span>
                    <span>{hand.holeCards} · {hand.heroPos}</span>
                  </span>
                ) : (
                  <a
                    href={handsHref}
                    data-tst="ref-link-hand"
                    class="inline-flex items-center gap-1 rounded px-2 py-0.5 bg-paper-elevation3 border border-white/10 text-text-primary hover:border-primary-main/60 font-medium"
                    mix={on('click', (e) => {
                      if (handle.props.onOpenHandInList) {
                        e.preventDefault()
                        closeTopLayerDialog(dialogEl)
                        handle.props.onOpenHandInList(hand, clampedTurnIdx)
                      }
                    })}
                  >
                    <span>{text('对局', 'Hand')}</span>
                    <span>{hand.holeCards} · {hand.heroPos}</span>
                  </a>
                )}
                {activeTurn ? (
                  <>
                    <span class="text-text-secondary" aria-hidden="true">›</span>
                    <span
                      data-tst="ref-badge-turn"
                      class="inline-flex items-center gap-1 rounded px-2 py-0.5 bg-primary-main/15 border border-primary-main/40 text-primary-main font-semibold tabular-nums"
                    >
                      {activeTurn.decisionNumber === undefined
                        ? text(`行动 #${activeTurn.index + 1} / ${turns.length}`, `Action #${activeTurn.index + 1} / ${turns.length}`)
                        : text(`决策 #${activeTurn.decisionNumber} / ${hand.decisions.length}`, `Decision #${activeTurn.decisionNumber} / ${hand.decisions.length}`)}
                    </span>
                  </>
                ) : null}
              </div>
              <button
                type="button"
                class="rw-icon-btn"
                aria-label={text('关闭', 'Close')}
                mix={on('click', () => closeTopLayerDialog(dialogEl))}
              >
                ✕
              </button>
            </div>

            {/* Hand Header */}
            <div class="flex items-center justify-between flex-wrap gap-2">
              <div class="flex items-center gap-2">
                {activeDecision ? <GradeBadgeIcon grade={activeDecision.grade} /> : null}
                <h2 class="text-[18px] font-bold">
                  {copy.pot(hand.potType)} · {hand.heroPos}
                </h2>
              </div>
              <span class="text-[11px] text-text-secondary tabular-nums">
                {new Date(hand.createdAt).toLocaleString(copy.dateLocale)} · {copy.format(hand.format)}
              </span>
            </div>

            <div
              class="flex items-center justify-between flex-wrap gap-2 text-[12px] rounded-lg bg-paper-elevation2 px-3 py-2.5"
              data-tst="practice-hand-result"
              data-hand-id={hand.id}
              data-hand-status={hand.status}
            >
              <span class="inline-flex items-center flex-wrap gap-2">
                <strong>{copy.handStatus(hand.status)}</strong>
                {ending && ending.kind !== 'exercise' ? (
                  <span>{ending.kind === 'showdown' ? text('摊牌', 'Showdown') : text('弃牌结束', 'Ended by fold')}</span>
                ) : null}
                {ending?.winner ? (
                  <span>{ending.winner === 'hero' ? text('Hero 获胜', 'Hero wins')
                    : ending.winner === 'villain' ? text('对手获胜', 'Opponent wins')
                    : text('平分底池', 'Split pot')}</span>
                ) : null}
              </span>
              {ending ? <span>{text(`结束底池 ${ending.potBb} BB`, `Final pot ${ending.potBb} BB`)}</span> : null}
              {ending && activeBoard !== hand.board && hand.board ? (
                <span class="w-full flex items-center flex-wrap gap-1" data-tst="practice-hand-final-board">
                  <span class="text-text-secondary mr-1">{text('最终牌面', 'Final board')}</span>
                  {parseCards(hand.board).map((c, i) => <CardMini key={i} rank={c.rank} suit={c.suit} />)}
                </span>
              ) : null}
            </div>

            {/* Hole Cards & Board */}
            <div class="flex items-center justify-between flex-wrap gap-3 rounded-lg bg-paper-elevation3 p-3">
              <div class="flex items-center gap-2">
                <span class="text-[12px] text-text-secondary">{text('底牌', 'Hole cards')}</span>
                {parseCards(hand.holeCards).map((c, i) => (
                  <CardMini key={i} rank={c.rank} suit={c.suit} tall />
                ))}
              </div>
              <div class="flex items-center gap-2" data-tst="practice-action-board" data-board={activeBoard}>
                <span class="text-[12px] text-text-secondary">{text('公共牌', 'Board')}</span>
                {boardCards.length > 0 ? (
                  boardCards.map((c, i) => <CardMini key={i} rank={c.rank} suit={c.suit} tall />)
                ) : (
                  <span class="text-[12px] text-text-secondary">{text('翻前场景', 'Preflop spot')}</span>
                )}
              </div>
            </div>

            {activeDecision ? <div class="grid grid-cols-3 gap-2 text-[12px] tabular-nums" data-tst="practice-decision-score">
              <div class="rw-surface-2 p-3">
                <div class="text-text-secondary text-[11px]">{text('GTO 得分', 'GTO score')}</div>
                <strong class="text-[16px] text-primary-main">{activeDecision.gtoScore.toFixed(1)}%</strong>
              </div>
              <div class="rw-surface-2 p-3">
                <div class="text-text-secondary text-[11px]">{text('EV 损失', 'EV loss')}</div>
                <strong class="text-[16px] text-error-main">
                  {activeDecision.evLossBb.toFixed(2)} BB ({activeDecision.evLossPotPct.toFixed(1)}%)
                </strong>
              </div>
              <div class="rw-surface-2 p-3">
                <div class="text-text-secondary text-[11px]">{text('频率差异', 'Frequency difference')}</div>
                <strong class="text-[16px]">{activeDecision.freqDiffPct.toFixed(1)}%</strong>
              </div>
            </div> : null}

            {/* Interactive Turns List + Selected Turn Inspector */}
            <div class="flex flex-col gap-2">
              <div class="flex items-center justify-between gap-2 text-[12px]">
                <span class="font-semibold text-text-primary">
                  {text(`行动 ${turns.length} 步 · 已评分 ${hand.decisions.length} 次`, `${turns.length} actions · ${hand.decisions.length} scored`)}
                </span>
                {turns.length > 1 ? (
                  <div class="flex items-center gap-1.5">
                    <button
                      type="button"
                      data-tst="btn-prev-turn"
                      class="rw-btn rw-btn-sm rw-btn-outline h-6 px-2 text-[11px]"
                      disabled={clampedTurnIdx <= 0}
                      mix={on('click', () => {
                        if (clampedTurnIdx > 0) handle.props.onSelectTurn(clampedTurnIdx - 1)
                      })}
                    >
                      {text('← 上一步', '← Previous action')}
                    </button>
                    <button
                      type="button"
                      data-tst="btn-next-turn"
                      class="rw-btn rw-btn-sm rw-btn-outline h-6 px-2 text-[11px]"
                      disabled={clampedTurnIdx >= turns.length - 1}
                      mix={on('click', () => {
                        if (clampedTurnIdx < turns.length - 1) handle.props.onSelectTurn(clampedTurnIdx + 1)
                      })}
                    >
                      {text('下一步 →', 'Next action →')}
                    </button>
                  </div>
                ) : null}
              </div>

              {turns.length === 0 ? (
                <div class="rounded-lg bg-paper-elevation2 px-3 py-3 text-[12px] text-text-secondary">
                  {text('本对局未记录行动。', 'No actions were recorded for this hand.')}
                </div>
              ) : (
                <>
                  <div class="max-h-[160px] overflow-y-auto flex flex-col gap-1 text-[12px]" data-tst="hand-turns-list">
                    {turns.map((step) => {
                      const isSelected = step.index === clampedTurnIdx
                      return (
                        <button
                          key={step.index}
                          type="button"
                          data-tst={`hand-turn-item-${step.index}`}
                          data-action-index={step.index}
                          data-decision-id={step.decision?.id}
                          aria-pressed={isSelected}
                          class="w-full text-left grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2 rounded border px-2.5 py-1.5 transition-colors"
                          style={
                            isSelected
                              ? {
                                  background: 'rgba(130,222,209, 0.1)',
                                  borderColor: 'var(--palette-primary-main)',
                                }
                              : {
                                  background: 'var(--palette-paper-elevation2)',
                                  borderColor: 'rgba(255,255,255,0.06)',
                                }
                          }
                          mix={on('click', () => handle.props.onSelectTurn(step.index))}
                        >
                          <span class="font-mono text-[11px] font-semibold text-primary-main tabular-nums">
                            #{step.index + 1}
                          </span>
                          <span class="truncate">
                            <strong class={step.isHero ? 'text-primary-main' : 'text-text-primary'}>
                              {step.actor === 'Villain' ? text('对手', 'Opponent') : step.actor}
                            </strong>{' '}
                            <span class="text-text-secondary text-[11px]">({copy.street(step.street)})</span>{' '}
                            <span class="font-medium">{copy.recordedAction(step) || text('未知动作', 'Unknown action')}</span>
                          </span>
                          {step.decision ? <GradeBadgeIcon grade={step.decision.grade} /> : null}
                        </button>
                      )
                    })}
                  </div>

                  {/* Active Turn Cross-Reference Detail Card */}
                  {activeTurn ? (
                    <div
                      data-tst="turn-detail-card"
                      data-action-index={activeTurn.index}
                      data-decision-id={activeDecision?.id}
                      class="rounded-lg border border-primary-main/30 bg-paper-elevation2 p-3 flex flex-col gap-2 text-[12px]"
                    >
                      <div class="flex items-center justify-between flex-wrap gap-2">
                        <div class="flex items-center gap-2">
                          <strong class="text-text-primary">
                            {activeTurn.actor === 'Villain' ? text('对手', 'Opponent') : activeTurn.actor} · {copy.street(activeTurn.street)} · {copy.recordedAction(activeTurn) || text('未知动作', 'Unknown action')}
                          </strong>
                          {activeDecision ? <span class="text-text-secondary">{copy.grade(activeDecision.grade)}</span> : null}
                        </div>
                      </div>
                      <div class="flex items-center flex-wrap gap-2 text-[11px] text-text-secondary tabular-nums">
                        <span data-tst="practice-action-pot-before">
                          {activeTurn.potAfterBb === undefined ? text('记录底池', 'Recorded pot') : text('行动前底池', 'Pot before')} {activeTurn.potBb} BB
                        </span>
                        {activeTurn.addedBb !== undefined ? (
                          <span data-tst="practice-action-added">{text('本次投入', 'Added')} {activeTurn.addedBb} BB</span>
                        ) : null}
                        {activeTurn.raiseToBb !== undefined ? (
                          <span>{text('加注至', 'Raised to')} {activeTurn.raiseToBb} BB</span>
                        ) : null}
                        {activeTurn.potAfterBb !== undefined ? (
                          <span data-tst="practice-action-pot-after">{text('行动后底池', 'Pot after')} {activeTurn.potAfterBb} BB</span>
                        ) : null}
                      </div>
                      {activeDecision?.answer?.frequencies ? (
                        <div class="flex flex-wrap gap-2 text-[11px] text-text-secondary" data-tst="practice-decision-frequencies">
                          <span>{text('提交的频率', 'Submitted frequencies')}</span>
                          {Object.entries(activeDecision.answer.frequencies).map(([code, value]) => <span key={code}>{copy.action(code)} {value}%</span>)}
                        </div>
                      ) : null}
                    </div>
                  ) : null}
                </>
              )}
            </div>

            {/* Footer: Prev/Next Hand + Study */}
            <div class="flex items-center justify-between flex-wrap gap-2 pt-2 border-t border-white/10">
              <div class="flex items-center gap-1.5">
                {handle.props.onPrevHand ? (
                  <button
                    type="button"
                    class="rw-btn rw-btn-sm rw-btn-outline"
                    disabled={!handle.props.canPrevHand}
                    mix={on('click', () => handle.props.onPrevHand?.())}
                  >
                    {text('← 上一局', '← Previous hand')}
                  </button>
                ) : null}
                {handle.props.onNextHand ? (
                  <button
                    type="button"
                    class="rw-btn rw-btn-sm rw-btn-outline"
                    disabled={!handle.props.canNextHand}
                    mix={on('click', () => handle.props.onNextHand?.())}
                  >
                    {text('下一局 →', 'Next hand →')}
                  </button>
                ) : null}
              </div>
              {studyHref ? <div class="flex items-center gap-2">
                <a
                  href={studyHref}
                  data-tst="practice-decision-study"
                  class="rw-btn rw-btn-md rw-btn-primary"
                >
                  {text('在学习页查看', 'Open in Study')}
                </a>
              </div> : null}
            </div>
          </div>
        ) : null}
      </dialog>
    )
  }
}
