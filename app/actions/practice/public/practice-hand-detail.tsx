import { attrs, on, ref } from 'remix/component'
import type { Handle } from 'remix/component'

import { routes } from '../../../routes.ts'
import { closeTopLayerDialog, handleDialogBackdropClick } from '../../../ui/public/dialog-utils.ts'
import { CardMini, GradeBadgeIcon, parseCards, type GradeKind } from '../../../ui/public/icons.tsx'
import type { PracticeHandItem, PracticeSub } from './practice-types.ts'
import { formatPracticeStreet, practiceCopy } from './practice-copy.ts'

export interface HandTurnStep {
  index: number
  street: string
  actor: string
  label: string
  code: string
  potBb?: number
  isHero: boolean
  grade?: GradeKind
  evLossBb?: number
}

export const formatTurnStreet = formatPracticeStreet

export function parseHandTurns(hand: PracticeHandItem): HandTurnStep[] {
  let raw: unknown[] = []
  try {
    const parsed = JSON.parse(hand.actionsJson || '[]')
    if (Array.isArray(parsed)) raw = parsed
  } catch {
    raw = []
  }
  return raw
    .filter((x): x is Record<string, unknown> => Boolean(x && typeof x === 'object'))
    .map((step, index) => {
      const isHero = Boolean(step.isHero)
      return {
        index,
        street: String(step.street ?? 'spot'),
        actor: String(step.actor ?? (isHero ? hand.heroPos : 'Villain')),
        label: String(step.label ?? step.code ?? ''),
        code: String(step.code ?? ''),
        potBb: typeof step.potBb === 'number' && Number.isFinite(step.potBb) ? step.potBb : undefined,
        isHero,
        grade: typeof step.grade === 'string' ? (step.grade as GradeKind) : undefined,
        evLossBb: typeof step.evLossBb === 'number' && Number.isFinite(step.evLossBb) ? step.evLossBb : undefined,
      }
    })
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
  onOpenSession?: (sessionId: string, handId?: string, turnIdx?: number) => void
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
                      {text('决策 #', 'Decision #')}{activeTurn.index + 1} / {turns.length}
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
                <GradeBadgeIcon grade={hand.grade} />
                <h2 class="text-[18px] font-bold">
                  {copy.grade(hand.grade)} · {copy.pot(hand.potType)} · {hand.heroPos}
                </h2>
              </div>
              <span class="text-[11px] text-text-secondary tabular-nums">
                {new Date(hand.createdAt).toLocaleString(copy.dateLocale)} · {copy.format(hand.format)}
              </span>
            </div>

            {/* Hole Cards & Board */}
            <div class="flex items-center justify-between flex-wrap gap-3 rounded-lg bg-paper-elevation3 p-3">
              <div class="flex items-center gap-2">
                <span class="text-[12px] text-text-secondary">{text('底牌', 'Hole cards')}</span>
                {parseCards(hand.holeCards).map((c, i) => (
                  <CardMini key={i} rank={c.rank} suit={c.suit} tall />
                ))}
              </div>
              <div class="flex items-center gap-2">
                <span class="text-[12px] text-text-secondary">{text('公共牌', 'Board')}</span>
                {parseCards(hand.board).length > 0 ? (
                  parseCards(hand.board).map((c, i) => <CardMini key={i} rank={c.rank} suit={c.suit} tall />)
                ) : (
                  <span class="text-[12px] text-text-secondary">{text('翻前场景', 'Preflop spot')}</span>
                )}
              </div>
            </div>

            {/* Hand KPIs */}
            <div class="grid grid-cols-3 gap-2 text-[12px] tabular-nums">
              <div class="rw-surface-2 p-3">
                <div class="text-text-secondary text-[11px]">{text('GTO 得分', 'GTO score')}</div>
                <strong class="text-[16px] text-primary-main">{hand.gtoScore.toFixed(1)}%</strong>
              </div>
              <div class="rw-surface-2 p-3">
                <div class="text-text-secondary text-[11px]">{text('EV 损失', 'EV loss')}</div>
                <strong class="text-[16px] text-error-main">
                  {hand.evLossBb.toFixed(2)} bb ({hand.evLossPotPct.toFixed(1)}%)
                </strong>
              </div>
              <div class="rw-surface-2 p-3">
                <div class="text-text-secondary text-[11px]">{text('频率差异', 'Frequency difference')}</div>
                <strong class="text-[16px]">{hand.freqDiffPct.toFixed(1)}%</strong>
              </div>
            </div>

            {/* Interactive Turns List + Selected Turn Inspector */}
            <div class="flex flex-col gap-2">
              <div class="flex items-center justify-between gap-2 text-[12px]">
                <span class="font-semibold text-text-primary">
                  {text(`本局决策（共 ${turns.length} 个）`, `Decisions in this hand (${turns.length})`)}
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
                      {text('← 上一个决策', '← Previous decision')}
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
                      {text('下一个决策 →', 'Next decision →')}
                    </button>
                  </div>
                ) : null}
              </div>

              {turns.length === 0 ? (
                <div class="rounded-lg bg-paper-elevation2 px-3 py-3 text-[12px] text-text-secondary">
                  {text('本对局未记录逐步决策。', 'No decisions were recorded for this hand.')}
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
                          aria-pressed={isSelected}
                          class="w-full text-left grid grid-cols-[72px_110px_minmax(0,1fr)_auto] items-center gap-2 rounded border px-2.5 py-1.5 transition-colors"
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
                            {text('决策 #', 'Decision #')}{step.index + 1}
                          </span>
                          <span class="truncate">
                            <strong class={step.isHero ? 'text-primary-main' : 'text-text-primary'}>
                              {step.actor === 'Villain' ? text('对手', 'Opponent') : step.actor}
                            </strong>{' '}
                            <span class="text-text-secondary text-[11px]">({copy.street(step.street)})</span>
                          </span>
                          <span class="font-medium truncate">{copy.action(step.label) || text('未知动作', 'Unknown action')}</span>
                          <span class="text-text-secondary text-right tabular-nums text-[11px]">
                            {step.potBb !== undefined ? text(`底池 ${step.potBb} BB`, `Pot ${step.potBb} BB`) : ''}
                          </span>
                        </button>
                      )
                    })}
                  </div>

                  {/* Active Turn Cross-Reference Detail Card */}
                  {activeTurn ? (
                    <div
                      data-tst="turn-detail-card"
                      class="rounded-lg border border-primary-main/30 bg-paper-elevation2 p-3 flex flex-col gap-2 text-[12px]"
                    >
                      <div class="flex items-center justify-between flex-wrap gap-2">
                        <div class="flex items-center gap-2">
                          <span class="rw-badge-new">{text('决策 #', 'Decision #')}{activeTurn.index + 1}</span>
                          <strong class="text-text-primary">
                            {activeTurn.actor === 'Villain' ? text('对手', 'Opponent') : activeTurn.actor} · {copy.street(activeTurn.street)} · {copy.action(activeTurn.label) || text('未知动作', 'Unknown action')}
                          </strong>
                          {activeTurn.grade ? <GradeBadgeIcon grade={activeTurn.grade} /> : null}
                        </div>
                        <div class="flex items-center gap-2 text-[11px] text-text-secondary tabular-nums">
                          {activeTurn.potBb !== undefined ? <span>{text('底池', 'Pot')} {activeTurn.potBb} bb</span> : null}
                          {activeTurn.evLossBb !== undefined ? (
                            <span class={activeTurn.evLossBb > 0.1 ? 'text-error-main font-semibold' : 'text-primary-main'}>
                              {text('EV 损失', 'EV loss')} {activeTurn.evLossBb.toFixed(2)} bb
                            </span>
                          ) : null}
                        </div>
                      </div>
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
              <div class="flex items-center gap-2">
                <a
                  href={hand.spotUrl || routes.study.strategy.href()}
                  class="rw-btn rw-btn-md rw-btn-primary"
                >
                  {text('在学习页查看', 'Open in Study')}
                </a>
              </div>
            </div>
          </div>
        ) : null}
      </dialog>
    )
  }
}
