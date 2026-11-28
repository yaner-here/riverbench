import type { ParsedReplay, ReplayStepItem } from './analyze-types.ts'
import { on } from 'remix/component'
import type { Handle, Dispatched } from 'remix/component'
import { showdownEquity } from '../../../data/public/poker.js'
import { CardMini, GradeBadgeIcon } from '../../../ui/public/icons.tsx'
import {
  REPLAY_BOARD_SIZES,
  TAG_COLORS,
  buildPracticeDeepLink,
  buildStudyDeepLink,
  getTagColorInfo,
  gradeLabel,
  toGradeBadgeKind,
} from './analyze-types.ts'
import type { HandGradingProvenance, HandHistoryRecord } from '../../../data/public/hand-history-types.ts'

const STREET_LABELS: Record<string, string> = {
  preflop: '翻前 Preflop',
  flop: '翻牌 Flop',
  turn: '转牌 Turn',
  river: '河牌 River',
  showdown: '摊牌 Showdown',
  summary: '结算 Summary',
}

const ACTION_LABELS: Record<string, string> = {
  deal: '发公共牌',
  'small-blind': '小盲 SB',
  'big-blind': '大盲 BB',
  straddle: 'Straddle',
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

type ReplayTableProps = {
  currentStep: ReplayStepItem
  replay: ParsedReplay
  visibleBoardPairs: [string, 's' | 'h' | 'd' | 'c'][]
  shownCards: Map<string, [string, 's' | 'h' | 'd' | 'c'][]>
  hand: HandHistoryRecord
  heroHolePairs: [string, 's' | 'h' | 'd' | 'c'][]
}

export function ReplayTable(handle: Handle<ReplayTableProps>) {
  return () => {
    const { currentStep, replay, visibleBoardPairs, shownCards, hand, heroHolePairs } = handle.props

    return (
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
    )
  }
}

type ReplayEquity = { equity: number; exact: boolean; unknownOpponents: number }

type ReplayControlsProps = {
  clampedStep: number
  steps: ReplayStepItem[]
  streetFirstIndex: Map<string, number>
  currentStep: ReplayStepItem
  odds: ReplayEquity | null
  onFirstStep: () => void
  onPreviousStep: () => void
  onNextStep: () => void
  onLastStep: () => void
  onSelectStep: (idx: number) => void
}

export function createReplayOddsCalculator() {
  const cache = new Map<string, ReplayEquity | null>()
  return (hand: HandHistoryRecord, replay: ParsedReplay, stepIndex: number): ReplayEquity | null => {
    const step = replay.steps[stepIndex]
    if (!step || replay.hole.length !== 2 || !hand.heroNickname) return null

    const folded = new Set<string>()
    const revealed = new Map<string, string>()
    // On Hero's fold step, show the equity they had when facing the decision.
    for (const action of replay.steps.slice(0, stepIndex + 1)) {
      if (action.type === 'fold' && (action !== step || action.player !== hand.heroNickname)) folded.add(action.player)
      if (action.type === 'show' && action.shownCards?.length === 2) {
        revealed.set(action.player, action.shownCards.join(' '))
      }
    }
    if (folded.has(hand.heroNickname)) return null

    const known = [...revealed]
      .filter(([player]) => player !== hand.heroNickname && !folded.has(player))
      .map(([, cards]) => cards)
    const opponentCount = hand.playersCount - 1 - folded.size
    if (opponentCount < 1 || opponentCount > 9 || known.length > opponentCount) return null

    const unknownOpponents = opponentCount - known.length
    const board = replay.board.slice(0, step.boardVisibleCount).join(' ')
    const expectedBoardSize = REPLAY_BOARD_SIZES.get(step.street)
    if (expectedBoardSize !== undefined && step.boardVisibleCount !== expectedBoardSize) return null

    const hero = replay.hole.join(' ')
    const key = JSON.stringify([hero, board, known, unknownOpponents])
    if (!cache.has(key)) {
      try {
        const { equity, exact } = showdownEquity({
          hero,
          opponents: [...known, ...Array<null>(unknownOpponents).fill(null)],
          board,
          samples: 3000,
        })
        cache.set(key, { equity, exact, unknownOpponents })
      } catch {
        cache.set(key, null)
      }
    }
    return cache.get(key) ?? null
  }
}

export function ReplayControls(handle: Handle<ReplayControlsProps>) {
  return () => {
    const {
      clampedStep,
      steps,
      streetFirstIndex,
      currentStep,
      odds,
      onFirstStep,
      onPreviousStep,
      onNextStep,
      onLastStep,
      onSelectStep,
    } = handle.props

    return (
      <div class="flex flex-col gap-2 rounded-lg border border-white/10 bg-paper-elevation3 p-3">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div class="flex flex-wrap items-center gap-1.5" role="group" aria-label="回放步进控制">
            <button
              type="button"
              class="rw-btn rw-btn-sm rw-btn-outline"
              disabled={clampedStep <= 0}
              mix={on('click', onFirstStep)}
            >
              第一步
            </button>
            <button
              type="button"
              class="rw-btn rw-btn-sm rw-btn-outline"
              data-tst="replay-prev-step"
              disabled={clampedStep <= 0}
              mix={on('click', onPreviousStep)}
            >
              ← 上一步
            </button>
            <button
              type="button"
              class="rw-btn rw-btn-sm rw-btn-primary"
              data-tst="replay-next-step"
              disabled={clampedStep >= steps.length - 1}
              mix={on('click', onNextStep)}
            >
              下一步 →
            </button>
            <button
              type="button"
              class="rw-btn rw-btn-sm rw-btn-outline"
              disabled={clampedStep >= steps.length - 1}
              mix={on('click', onLastStep)}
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
                mix={on('click', () => onSelectStep(idx))}
              >
                {STREET_LABELS[street] ?? street}
              </button>
            ))}
          </div>
        ) : null}

        {currentStep ? (
          <div
            role="status"
            aria-atomic="true"
            class="rounded-sm border border-primary-main/30 bg-paper-elevation2 px-3 py-2 text-[12px]"
          >
            <span class="font-semibold text-primary-main">
              {STREET_LABELS[currentStep.street] ?? currentStep.street}
            </span>
            <span class="mx-1.5 text-text-secondary">·</span>
            {currentStep.player ? (
              <>
                <span class="font-semibold">{currentStep.player}</span>
                <span class="mx-1.5 text-text-secondary">→</span>
              </>
            ) : null}
            <span>{ACTION_LABELS[currentStep.type] ?? currentStep.type}</span>
            {currentStep.to != null ? (
              <span class="ml-1 text-text-secondary tabular-nums">to {currentStep.to}</span>
            ) : currentStep.amount != null ? (
              <span class="ml-1 text-text-secondary tabular-nums">{currentStep.amount}</span>
            ) : null}
            {currentStep.allIn ? <span class="ml-1.5 text-warning-main font-semibold">(All-In)</span> : null}
            <dl class="mt-2 grid grid-cols-2 gap-2 border-t border-white/10 pt-2" data-tst="replay-odds">
              <div>
                <dt class="text-text-secondary">底池赔率 · 跟注所需权益</dt>
                {currentStep.callOdds ? (
                  <dd>
                    <strong class="tabular-nums">{(
                      currentStep.callOdds.callBb / (currentStep.callOdds.potBb + currentStep.callOdds.callBb) * 100
                    ).toFixed(1)}%</strong>
                    <span class="block text-[11px] text-text-secondary">
                      跟注 {Number(currentStep.callOdds.callBb.toFixed(2))} BB · 底池 {Number(currentStep.callOdds.potBb.toFixed(2))} BB
                      <br />按总池计算，未扣抽水或拆分边池
                    </span>
                  </dd>
                ) : (
                  <dd class="text-text-secondary">
                    {currentStep.callOdds === null ? '短码全下，需按可争夺底池计算' : '仅在 Hero 面对下注时显示'}
                  </dd>
                )}
              </div>
              <div>
                <dt class="text-text-secondary">Hero 摊牌权益</dt>
                {odds ? (
                  <dd>
                    <strong class="tabular-nums">{(odds.equity * 100).toFixed(1)}%</strong>
                    <span class="block text-[11px] text-text-secondary">
                      {odds.exact ? '精确枚举' : '抽样估算'}
                      {odds.unknownOpponents ? ` · ${odds.unknownOpponents} 名对手按随机底牌` : ' · 按已亮底牌'}
                    </span>
                  </dd>
                ) : (
                  <dd class="text-text-secondary">当前步骤无可用的德州权益</dd>
                )}
              </div>
            </dl>
          </div>
        ) : null}
      </div>
    )
  }
}

type ReplayGradingProps = {
  grading: HandGradingProvenance | null
  hand: HandHistoryRecord
  canBrowserCfr: boolean
  solvingCfr: boolean
  onCancelBrowserCfr: (() => void) | undefined
  cfrProgressPct: number
  onRunBrowserCfr: ((hand: HandHistoryRecord) => void) | undefined
}

export function ReplayGrading(handle: Handle<ReplayGradingProps>) {
  return () => {
    const {
      grading,
      hand,
      canBrowserCfr,
      solvingCfr,
      onCancelBrowserCfr,
      cfrProgressPct,
      onRunBrowserCfr,
    } = handle.props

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
            <div class="text-[10px] text-text-secondary">All-in EV {hand.allInEvBb === null ? '—' : `${hand.allInEvBb.toFixed(2)} bb`}</div>
          </div>
          <div class="rw-kpi-box">
            <div class="rw-kpi-label">频率差异</div>
            <div class="mt-1 text-[15px] font-semibold">{hand.freqDiffPct.toFixed(1)}%</div>
            <div class="text-[10px] text-text-secondary">底池 {hand.potBb.toFixed(1)} bb</div>
          </div>
        </div>
      </div>
    )
  }
}

type ReplayActionLogProps = {
  steps: ReplayStepItem[]
  clampedStep: number
  onSelectStep: (idx: number) => void
}

export function ReplayActionLog(handle: Handle<ReplayActionLogProps>) {
  return () => {
    const { steps, clampedStep, onSelectStep } = handle.props

    return (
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
              mix={on('click', () => onSelectStep(idx))}
            >
              <span class="truncate">
                <span class="mr-1.5 text-[10px] opacity-70 tabular-nums">#{idx + 1}</span>
                {s.player ? <span class="font-medium">{s.player} · </span> : null}
                {ACTION_LABELS[s.type] ?? s.type}
                {s.to != null ? ` → ${s.to}` : s.amount != null ? ` ${s.amount}` : ''}
              </span>
              <span class="ml-2 shrink-0 text-[10px] opacity-75">{s.street}</span>
            </button>
          ))}
        </div>
      </div>
    )
  }
}

type ReplayNotesProps = {
  tagColorDraft: string
  tagDraft: string
  noteDraft: string
  savingNote: boolean
  onSaveNoteTag: (handId: string, patch: { note?: string; tag?: string; tagColor?: string; }) => Promise<boolean | void>
  hand: HandHistoryRecord
  onTagColorDraftClick: (tc: { id: string; label: string; hex: string; }) => void
  onTagDraftInput: (e: Dispatched<Event, HTMLInputElement>) => void
  onNoteDraftInput: (e: Dispatched<Event, HTMLTextAreaElement>) => void
}

export function ReplayNotes(handle: Handle<ReplayNotesProps>) {
  return () => {
    const {
      tagColorDraft,
      tagDraft,
      noteDraft,
      savingNote,
      onSaveNoteTag,
      hand,
      onTagColorDraftClick,
      onTagDraftInput,
      onNoteDraftInput,
    } = handle.props
    const studyHref = buildStudyDeepLink(hand)
    const practiceHref = buildPracticeDeepLink(hand)

    return (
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
              mix={on('click', () => onTagColorDraftClick(tc))}
            />
          ))}
        </div>
        <input
          type="text"
          placeholder="自定义标签文字（如：River Bluff Catch）…"
          aria-label="标签文字"
          value={tagDraft}
          class="h-8 rounded-sm border border-white/15 bg-paper-elevation2 px-2.5 text-[12px] text-text-primary focus-visible:outline-2 focus-visible:outline-primary-main focus:border-primary-main"
          mix={on('input', onTagDraftInput)}
        />
        <textarea
          rows={2}
          placeholder="添加本手牌复盘笔记…"
          aria-label="复盘笔记内容"
          value={noteDraft}
          class="rounded-sm border border-white/15 bg-paper-elevation2 p-2 text-[12px] text-text-primary focus-visible:outline-2 focus-visible:outline-primary-main focus:border-primary-main"
          mix={on('input', onNoteDraftInput)}
        />
        <div class="flex flex-wrap items-center justify-between gap-2">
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
          <div class="flex flex-wrap items-center gap-2">
            {studyHref ? <a href={studyHref} class="rw-btn rw-btn-sm rw-btn-secondary">
              在 Study 中学习
            </a> : null}
            {practiceHref ? <a href={practiceHref} class="rw-btn rw-btn-sm rw-btn-outline">
              在 Practice 中练习
            </a> : null}
          </div>
        </div>
      </div>
    )
  }
}
