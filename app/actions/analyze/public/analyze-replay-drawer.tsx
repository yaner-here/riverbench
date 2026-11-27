import { attrs, on, ref } from 'remix/component'
import type { Handle } from 'remix/component'

import { closeTopLayerDialog, handleDialogBackdropClick, isImeComposing } from '../../../ui/public/dialog-utils.ts'
import { CardMini, GradeBadgeIcon, WorkbenchIcon } from '../../../ui/public/icons.tsx'
import {
  TAG_COLORS,
  buildPracticeDeepLink,
  buildStudyDeepLink,
  formatHandDate,
  getTagColorInfo,
  gradeLabel,
  parseCardPairs,
  parseHandGrading,
  parseHandReplay,
  toGradeBadgeKind,
  type HandHistoryRow,
} from './analyze-types.ts'

export interface HandReplayDrawerProps {
  hand: HandHistoryRow | null
  savingNote: boolean
  solvingCfr?: boolean
  cfrProgressPct?: number
  onRunBrowserCfr?: (hand: HandHistoryRow) => void
  onCancelBrowserCfr?: () => void
  onClose: () => void
  onSaveNoteTag: (handId: string, patch: { note?: string; tag?: string; tagColor?: string }) => Promise<boolean | void>
}

const STREET_LABELS: Record<string, string> = {
  preflop: '翻前 Preflop',
  flop: '翻牌 Flop',
  turn: '转牌 Turn',
  river: '河牌 River',
  showdown: '摊牌 Showdown',
  summary: '结算 Summary',
}

const ACTION_LABELS: Record<string, string> = {
  'small-blind': '小盲 SB',
  'big-blind': '大盲 BB',
  ante: '前注 Ante',
  fold: '弃牌 Fold',
  check: '过牌 Check',
  call: '跟注 Call',
  bet: '下注 Bet',
  raise: '加注 Raise',
  refund: '退回 Uncalled',
  show: '亮牌 Show',
  muck: '盖牌 Muck',
  collect: '收池 Collect',
}

export function HandReplayDrawer(handle: Handle<HandReplayDrawerProps>) {
  let dialogEl: HTMLDialogElement | undefined
  let lastHandId: string | null = null
  let stepIndex = 0
  let noteDraft = ''
  let tagDraft = ''
  let tagColorDraft = ''

  handle.queueTask(() => {
    if (handle.signal.aborted) return
    const onDocKeyDown = (e: KeyboardEvent) => {
      if (!dialogEl?.open || !handle.props.hand || isImeComposing(e)) return
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        e.target instanceof HTMLSelectElement
      ) {
        return
      }
      const parsed = parseHandReplay(handle.props.hand)
      if (!parsed.steps.length) return
      if (e.key === 'ArrowLeft') {
        e.preventDefault()
        stepIndex = Math.max(0, stepIndex - 1)
        void handle.update()
      } else if (e.key === 'ArrowRight') {
        e.preventDefault()
        stepIndex = Math.min(parsed.steps.length - 1, stepIndex + 1)
        void handle.update()
      }
    }
    document.addEventListener('keydown', onDocKeyDown, { signal: handle.signal })
  })

  return () => {
    const {
      hand,
      savingNote,
      solvingCfr = false,
      cfrProgressPct = 0,
      onRunBrowserCfr,
      onCancelBrowserCfr,
      onClose,
      onSaveNoteTag,
    } = handle.props
    if (hand && hand.id !== lastHandId) {
      lastHandId = hand.id
      stepIndex = 0
      noteDraft = hand.note
      tagDraft = hand.tag
      tagColorDraft = hand.tagColor
    } else if (!hand && lastHandId !== null) {
      lastHandId = null
    }

    handle.queueTask(() => {
      if (handle.signal.aborted || !dialogEl) return
      if (hand && !dialogEl.open) {
        dialogEl.showModal()
      } else if (!hand && dialogEl.open) {
        closeTopLayerDialog(dialogEl)
      }
    })

    const replay = hand ? parseHandReplay(hand) : null
    const steps = replay?.steps ?? []
    const clampedStep = steps.length ? Math.max(0, Math.min(stepIndex, steps.length - 1)) : 0
    const currentStep = steps[clampedStep] ?? null
    const visibleBoardPairs = replay
      ? parseCardPairs(replay.board.slice(0, currentStep?.boardVisibleCount ?? replay.board.length).join(''))
      : []
    const heroHolePairs = hand ? parseCardPairs(hand.holeCards) : []
    const streetFirstIndex = new Map<string, number>()
    steps.forEach((s, idx) => {
      if (!streetFirstIndex.has(s.street) && ['preflop', 'flop', 'turn', 'river', 'showdown'].includes(s.street)) {
        streetFirstIndex.set(s.street, idx)
      }
    })

    const shownCards = new Map<string, Array<[string, 's' | 'h' | 'd' | 'c']>>()
    const holeCount = replay?.hole.length || 2
    for (let i = 0; i <= clampedStep && i < steps.length; i++) {
      const s = steps[i]!
      if (s.type === 'show' && s.shownCards?.length === holeCount && s.player !== hand?.heroNickname) {
        shownCards.set(s.player, parseCardPairs(s.shownCards.join('')))
      }
    }

    return (
      <dialog
        class="rw-drawer"
        aria-label="手牌实录回放"
        mix={[
          attrs({ closedby: 'any' } as Record<string, string>),
          ref((el) => {
            dialogEl = el
          }),
          on('close', () => {
            if (handle.props.hand) handle.props.onClose()
          }),
          on('click', (e) => {
            handleDialogBackdropClick(e, () => closeTopLayerDialog(dialogEl))
          }),
        ]}
      >
        {hand && replay ? (
          <div class="flex h-full flex-col gap-4 overflow-y-auto p-5">
            {/* Header */}
            <div class="flex items-center justify-between gap-2 border-b border-white/10 pb-3">
              <div class="min-w-0">
                <div class="flex items-center gap-2">
                  <h2 class="truncate font-heading text-[16px] font-bold">手牌实录回放</h2>
                  <span class="rounded-sm bg-paper-elevation4 px-2 py-0.5 text-[11px] font-semibold text-primary-main">
                    {hand.site} · {hand.format}
                  </span>
                </div>
                <div class="mt-0.5 text-[11px] text-text-secondary tabular-nums">
                  {formatHandDate(hand.playedAt)} · {hand.stakes} · {hand.potType} · 有效 {hand.effStackBb} bb
                </div>
              </div>
              <button
                type="button"
                class="rw-icon-btn"
                aria-label="关闭回放"
                mix={on('click', () => {
                  if (dialogEl?.open) closeTopLayerDialog(dialogEl)
                  else onClose()
                })}
              >
                <WorkbenchIcon name="close" />
              </button>
            </div>

            {/* Felt Table Visual */}
            <div class="rw-felt-box shrink-0">
              <div class="rw-felt-ring">
                <div class="text-[11px] font-semibold text-text-secondary tabular-nums">
                  {currentStep ? STREET_LABELS[currentStep.street] ?? currentStep.street : '总览'} · POT{' '}
                  {currentStep ? currentStep.potEstimateBb.toFixed(1) : replay.potBb.toFixed(1)} BB
                </div>
                <div class="flex min-h-[30px] items-center gap-1.5">
                  {visibleBoardPairs.length > 0 ? (
                    visibleBoardPairs.map(([rk, st], k) => <CardMini key={k} rank={rk} suit={st} />)
                  ) : (
                    <span class="text-[11px] text-text-secondary">翻前阶段（尚未发公共牌）</span>
                  )}
                </div>
              </div>

              {/* Villain / Opponents Top Seat */}
              <div class="rw-felt-seat top-2 left-1/2 -translate-x-1/2">
                {shownCards.size > 0 ? (
                  <div class="flex flex-wrap items-center justify-center gap-2">
                    {[...shownCards.entries()].map(([playerName, pairs]) => (
                      <div key={playerName} class="flex flex-col items-center gap-1">
                        <div class="text-[11px] font-semibold">
                          {playerName}
                          {shownCards.size === 1 && replay.villainPos ? ` (${replay.villainPos})` : ''}
                        </div>
                        <div class="flex justify-center gap-1">
                          {pairs.map(([rk, st], i) => (
                            <CardMini key={i} rank={rk} suit={st} />
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div class="font-semibold">Villain ({replay.villainPos})</div>
                )}
              </div>

              {/* Hero Bottom Seat */}
              <div class="rw-felt-seat bottom-2 left-1/2 -translate-x-1/2" data-hero="true">
                <div class="flex items-center justify-center gap-1.5">
                  <span class="font-semibold">Hero ({hand.heroPos})</span>
                  <span class="flex gap-1">
                    {heroHolePairs.map(([rk, st], i) => (
                      <CardMini key={i} rank={rk} suit={st} />
                    ))}
                  </span>
                </div>
              </div>
            </div>

            {/* Step Controls & Street Jumps (ArrowLeft / ArrowRight supported) */}
            <div class="flex flex-col gap-2 rounded-lg border border-white/10 bg-paper-elevation3 p-3">
              <div class="flex flex-wrap items-center justify-between gap-2">
                <div class="flex items-center gap-1.5" role="group" aria-label="回放步进控制">
                  <button
                    type="button"
                    class="rw-btn rw-btn-sm rw-btn-outline"
                    disabled={clampedStep <= 0}
                    mix={on('click', () => {
                      stepIndex = 0
                      void handle.update()
                    })}
                  >
                    第一步
                  </button>
                  <button
                    type="button"
                    class="rw-btn rw-btn-sm rw-btn-outline"
                    data-tst="replay-prev-step"
                    disabled={clampedStep <= 0}
                    mix={on('click', () => {
                      stepIndex = Math.max(0, clampedStep - 1)
                      void handle.update()
                    })}
                  >
                    ← 上一步
                  </button>
                  <button
                    type="button"
                    class="rw-btn rw-btn-sm rw-btn-primary"
                    data-tst="replay-next-step"
                    disabled={clampedStep >= steps.length - 1}
                    mix={on('click', () => {
                      stepIndex = Math.min(steps.length - 1, clampedStep + 1)
                      void handle.update()
                    })}
                  >
                    下一步 →
                  </button>
                  <button
                    type="button"
                    class="rw-btn rw-btn-sm rw-btn-outline"
                    disabled={clampedStep >= steps.length - 1}
                    mix={on('click', () => {
                      stepIndex = Math.max(0, steps.length - 1)
                      void handle.update()
                    })}
                  >
                    最后一步
                  </button>
                </div>
                <span class="text-[11px] text-text-secondary tabular-nums">
                  {steps.length ? `第 ${clampedStep + 1} / ${steps.length} 步` : '0 步'} · 支持 ← / → 键盘切换
                </span>
              </div>

              {streetFirstIndex.size > 0 ? (
                <div class="flex flex-wrap gap-1.5" role="group" aria-label="街道快捷跳转">
                  {[...streetFirstIndex.entries()].map(([street, idx]) => (
                    <button
                      key={street}
                      type="button"
                      class="rw-toggle-btn h-6 px-2.5 text-[11px]"
                      aria-pressed={currentStep?.street === street}
                      mix={on('click', () => {
                        stepIndex = idx
                        void handle.update()
                      })}
                    >
                      {STREET_LABELS[street] ?? street}
                    </button>
                  ))}
                </div>
              ) : null}

              {currentStep ? (
                <div
                  role="status"
                  class="rounded-sm border border-primary-main/30 bg-paper-elevation2 px-3 py-2 text-[12px]"
                >
                  <span class="font-semibold text-primary-main">
                    {STREET_LABELS[currentStep.street] ?? currentStep.street}
                  </span>
                  <span class="mx-1.5 text-text-secondary">·</span>
                  <span class="font-semibold">{currentStep.player}</span>
                  <span class="mx-1.5 text-text-secondary">→</span>
                  <span>{ACTION_LABELS[currentStep.type] ?? currentStep.type}</span>
                  {currentStep.to != null ? (
                    <span class="ml-1 text-text-secondary tabular-nums">to {currentStep.to}</span>
                  ) : currentStep.amount != null ? (
                    <span class="ml-1 text-text-secondary tabular-nums">{currentStep.amount}</span>
                  ) : null}
                  {currentStep.allIn ? <span class="ml-1.5 text-warning-main font-semibold">(All-In)</span> : null}
                </div>
              ) : null}
            </div>

            {/* EV & GTO Score Details */}
            {(() => {
              const grading = parseHandGrading(hand.replayJson)
              const canBrowserCfr = Boolean(onRunBrowserCfr && hand.board.length >= 6)
              return (
                <div class="flex flex-col gap-2">
                  <div class="flex flex-wrap items-center justify-between gap-2 rounded-sm border border-white/10 bg-paper-elevation2 px-3 py-2 text-[11px]">
                    <div class="flex flex-wrap items-center gap-2">
                      <span
                        data-tst="replay-grading-source"
                        class={`rounded-xs border px-1.5 py-0.5 font-semibold ${
                          grading?.source === 'browser-cfr'
                            ? 'border-primary-main/40 bg-primary-main/15 text-primary-main'
                            : grading?.source === 'native-cfr'
                              ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                              : 'border-white/15 bg-paper-elevation4 text-text-secondary'
                        }`}
                      >
                        {grading?.label ?? (hand.status === 'solved' ? '预计算 GTO 库' : '未解算')}
                      </span>
                      <span class="text-text-secondary">
                        {grading?.provenance ?? '未记录评分来源；可点击右侧按钮在浏览器 Web Worker 中运行真实 CFR 求解。'}
                      </span>
                    </div>
                    {canBrowserCfr ? (
                      solvingCfr ? (
                        <button
                          type="button"
                          class="rw-btn rw-btn-sm rw-btn-outline"
                          data-tst="replay-cancel-cfr-btn"
                          mix={on('click', () => onCancelBrowserCfr?.())}
                        >
                          浏览器 CFR 计算中 {cfrProgressPct}% · 取消
                        </button>
                      ) : (
                        <button
                          type="button"
                          class="rw-btn rw-btn-sm rw-btn-primary"
                          data-tst="replay-run-cfr-btn"
                          mix={on('click', () => onRunBrowserCfr?.(hand))}
                        >
                          {grading?.source === 'browser-cfr' ? '重新运行浏览器 CFR' : '浏览器 CFR 实算本手'}
                        </button>
                      )
                    ) : null}
                  </div>

                  <div class="grid grid-cols-2 gap-2 text-[12px] sm:grid-cols-4 tabular-nums">
                    <div class="rw-kpi-box">
                      <div class="rw-kpi-label">GTO 评分</div>
                      <div class="mt-1 flex items-center gap-1.5 font-semibold text-primary-main">
                        <GradeBadgeIcon grade={toGradeBadgeKind(hand.gtoResult)} />
                        <span>{hand.gtoScore.toFixed(1)}%</span>
                      </div>
                      <div class="text-[10px] text-text-secondary">{gradeLabel(hand.gtoResult)}</div>
                    </div>
                    <div class="rw-kpi-box">
                      <div class="rw-kpi-label">EV 损失</div>
                      <div class="mt-1 text-[15px] font-semibold text-error-main">{hand.evLossBb.toFixed(2)} bb</div>
                      <div class="text-[10px] text-text-secondary">占底池 {hand.evLossPct.toFixed(1)}%</div>
                    </div>
                    <div class="rw-kpi-box">
                      <div class="rw-kpi-label">实际盈亏</div>
                      <div
                        class="mt-1 text-[15px] font-semibold"
                        style={{
                          color: hand.winLossBb < 0 ? 'var(--app-clr-mistake)' : 'var(--app-clr-best_move)',
                        }}
                      >
                        {hand.winLossBb > 0 ? `+${hand.winLossBb.toFixed(2)}` : hand.winLossBb.toFixed(2)} bb
                      </div>
                      <div class="text-[10px] text-text-secondary">All-in EV {hand.allInEvBb.toFixed(2)} bb</div>
                    </div>
                    <div class="rw-kpi-box">
                      <div class="rw-kpi-label">频率差异</div>
                      <div class="mt-1 text-[15px] font-semibold">{hand.freqDiffPct.toFixed(1)}%</div>
                      <div class="text-[10px] text-text-secondary">底池 {hand.potBb.toFixed(1)} bb</div>
                    </div>
                  </div>
                </div>
              )
            })()}

            {/* Full Recorded Action Timeline */}
            <div class="flex shrink-0 flex-col gap-1.5 rounded-lg border border-white/10 bg-paper-elevation1 p-3">
              <div class="text-[12px] font-semibold text-text-secondary">实录行动时间线</div>
              <div class="flex max-h-40 flex-col gap-1 overflow-y-auto text-[12px]">
                {steps.map((s, idx) => (
                  <button
                    key={idx}
                    type="button"
                    class={`flex items-center justify-between rounded-sm px-2 py-1 text-left transition-colors ${
                      idx === clampedStep
                        ? 'bg-primary-main/15 text-text-primary'
                        : 'text-text-secondary hover:bg-paper-elevation3'
                    }`}
                    mix={on('click', () => {
                      stepIndex = idx
                      void handle.update()
                    })}
                  >
                    <span class="truncate">
                      <span class="mr-1.5 text-[10px] opacity-70 tabular-nums">#{idx + 1}</span>
                      <span class="font-medium">{s.player}</span> · {ACTION_LABELS[s.type] ?? s.type}
                      {s.to != null ? ` → ${s.to}` : s.amount != null ? ` ${s.amount}` : ''}
                    </span>
                    <span class="ml-2 shrink-0 text-[10px] opacity-75">{s.street}</span>
                  </button>
                ))}
              </div>
            </div>

            {/* Inline Tag Color & Note Editor (PATCH /hand-history/hands/note/) */}
            <div class="flex flex-col gap-2.5 rounded-lg border border-white/10 bg-paper-elevation3 p-3">
              <div class="flex items-center justify-between">
                <strong class="text-[12px] font-semibold">手牌标签与复盘笔记</strong>
                {tagColorDraft ? (
                  <span class="inline-flex items-center gap-1 text-[11px] text-text-secondary">
                    <span
                      class="inline-block h-2.5 w-2.5 rounded-full"
                      style={{ backgroundColor: getTagColorInfo(tagColorDraft)?.hex ?? '#888' }}
                    />
                    {getTagColorInfo(tagColorDraft)?.label}
                  </span>
                ) : null}
              </div>
              <div class="flex flex-wrap gap-1.5">
                {TAG_COLORS.map((tc) => (
                  <button
                    key={tc.id}
                    type="button"
                    title={tc.label}
                    aria-label={`标签颜色 ${tc.label}`}
                    aria-pressed={tagColorDraft === tc.id}
                    class={`h-5 w-5 rounded-full border-2 transition-transform ${
                      tagColorDraft === tc.id ? 'scale-110 border-white' : 'border-transparent opacity-75 hover:opacity-100'
                    }`}
                    style={{ backgroundColor: tc.hex }}
                    mix={on('click', () => {
                      tagColorDraft = tagColorDraft === tc.id ? '' : tc.id
                      void handle.update()
                    })}
                  />
                ))}
              </div>
              <input
                type="text"
                placeholder="自定义标签文字（如：River Bluff Catch）…"
                aria-label="标签文字"
                value={tagDraft}
                class="h-8 rounded-sm border border-white/15 bg-paper-elevation2 px-2.5 text-[12px] text-text-primary focus-visible:outline-2 focus-visible:outline-primary-main focus:border-primary-main"
                mix={on('input', (e) => {
                  tagDraft = e.currentTarget.value
                  void handle.update()
                })}
              />
              <textarea
                rows={2}
                placeholder="添加本手牌复盘笔记…"
                aria-label="复盘笔记内容"
                value={noteDraft}
                class="rounded-sm border border-white/15 bg-paper-elevation2 p-2 text-[12px] text-text-primary focus-visible:outline-2 focus-visible:outline-primary-main focus:border-primary-main"
                mix={on('input', (e) => {
                  noteDraft = e.currentTarget.value
                  void handle.update()
                })}
              />
              <div class="flex items-center justify-between gap-2">
                <button
                  type="button"
                  class="rw-btn rw-btn-sm rw-btn-primary"
                  disabled={savingNote}
                  mix={on('click', () => {
                    void onSaveNoteTag(hand.id, {
                      note: noteDraft,
                      tag: tagDraft,
                      tagColor: tagColorDraft,
                    })
                  })}
                >
                  {savingNote ? '保存中…' : '保存标签与笔记'}
                </button>
                <div class="flex items-center gap-2">
                  <a href={buildStudyDeepLink(hand)} class="rw-btn rw-btn-sm rw-btn-secondary">
                    在 Study 中学习
                  </a>
                  <a href={buildPracticeDeepLink(hand)} class="rw-btn rw-btn-sm rw-btn-outline">
                    在 Practice 中练习
                  </a>
                </div>
              </div>
            </div>
          </div>
        ) : null}
      </dialog>
    )
  }
}
