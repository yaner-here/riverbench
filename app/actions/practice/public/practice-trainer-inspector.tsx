import type { SpotSolutionPayload } from './practice-types.ts'
import { on } from 'remix/component'
import type { Handle, Dispatched } from 'remix/component'
import { HandMatrix } from '../../../ui/public/hand-matrix.tsx'
import { CardMini, GradeBadgeIcon, parseCardCode } from '../../../ui/public/icons.tsx'
import {
  GRADE_META,
  type PracticeStatsOverview,
  type SessionTelemetryHand,
  type TrainerSettings,
  type TrainerTableState,
} from './practice-types.ts'
import type { GtoSpotAction } from '../../../data/public/gto-library-types.ts'
import { getTrainerActionMix, type TrainerHandStrategy } from './trainer-engine.ts'

type TrainerInspectorProps = {
  settings: TrainerSettings
  streakCount: number
  bestStreak: number
  sessionTotal: number
  rightTab: 'range' | 'strategy' | 'stats' | 'history'
  activeTbl: TrainerTableState
  activeHoleStrat: TrainerHandStrategy | null
  activeSpot: SpotSolutionPayload | null
  rngTarget: GtoSpotAction | null
  actionToneColor: (actions: readonly GtoSpotAction[], idx: number) => string
  sessionHands: SessionTelemetryHand[]
  activeSessionId: string | null
  sessionAvgScore: string
  sessionEvLoss: string
  sessionGrades: { best: number; correct: number; inaccuracy: number; mistake: number; blunder: number; }
  overallTotals: PracticeStatsOverview | null
  onSelectTab: (id: 'range' | 'strategy' | 'stats' | 'history') => void
  onOpenSessionHands: (e: Dispatched<PointerEvent, HTMLAnchorElement>) => void
  onOpenSessionDetail: (e: Dispatched<PointerEvent, HTMLAnchorElement>) => void
  onOpenStats: (e: Dispatched<PointerEvent, HTMLAnchorElement>) => void
}

function TrainerStrategyMatrix(handle: Handle<{
  spot: SpotSolutionPayload
  heroClass: string | undefined
  actionColors: string[]
}>) {
  return () => {
    const { spot, heroClass, actionColors } = handle.props
    const mixes = new Map<string, number[]>()
    for (const [hand, cell] of Object.entries(spot.matrix)) {
      const mix = getTrainerActionMix(spot.actions, cell.probs)
      if (mix) mixes.set(hand, mix)
    }
    const coverage = spot.rangeCoverage
    const hasUnsampled = Object.values(spot.handCoverage ?? {}).some(({ solved }) => solved === 0)

    return (
      <div class="rw-trainer-strategy-matrix flex flex-col gap-1.5" data-tst="trainer-strategy-matrix">
        <div class="flex flex-wrap justify-between gap-x-2 text-[11px] text-text-secondary">
          <span>节点 13×13 GTO 策略矩阵</span>
          <span class="tabular-nums">{mixes.size}/169 类有策略</span>
        </div>
        <div class="flex flex-wrap gap-x-2.5 gap-y-1 text-[11px] text-text-secondary" aria-label="矩阵行动图例">
          {spot.actions.map((action, index) => (
            <span key={action.code} class="inline-flex items-center gap-1 whitespace-nowrap">
              <span aria-hidden="true" class="rw-trainer-matrix-swatch" style={{ background: actionColors[index] }} />
              {action.label}
            </span>
          ))}
        </div>
        <HandMatrix layout="compact" aria-label="检查器策略矩阵" renderCell={(hand) => {
          const mix = mixes.get(hand)
          const count = spot.handCoverage?.[hand]
          const state = mix ? 'solved' : count ? 'unsampled' : spot.handCoverage ? 'out-of-range' : 'unavailable'
          const frequencies = mix?.map((value, index) => `${spot.actions[index]!.label} ${(value * 100).toFixed(1)}%`).join(' · ')
          const note = count ? `已求解 ${count.solved}/${count.input} 个组合` :
            mix ? undefined : spot.handCoverage ? '当前输入范围无可配对组合' : '策略库未提供此手型'
          const title = [hand, frequencies, note].filter(Boolean).join(' · ')
          return (
            <div key={hand} class="rw-trainer-matrix-cell" title={title}
              data-tst={`trainer-matrix-cell-${hand}`} data-coverage={state} data-hero-hand={heroClass === hand ? 'true' : undefined}>
              {mix ? (
                <span class="rw-trainer-matrix-segments" aria-hidden="true">
                  {spot.actions.map((action, index) => (
                    <span key={action.code} style={{ width: `${mix[index]! * 100}%`, background: actionColors[index] }} />
                  ))}
                </span>
              ) : null}
              <span>{hand}</span>
            </div>
          )
        }} />
        <p class="text-[11px] leading-relaxed text-text-secondary">
          按手型汇总。{spot.handCoverage ? '灰格无可配对组合。' : '灰格暂无策略。'}
          {hasUnsampled ? '斜纹格有输入组合，但求解抽样未覆盖。' : null}
          {coverage ? ` 浏览器近似 · ${spot.actorPos} ${coverage.heroSolved}/${coverage.heroInput} · ${spot.villainPos} ${coverage.villainSolved}/${coverage.villainInput} 个组合。` : null}
        </p>
      </div>
    )
  }
}

export function TrainerInspector(handle: Handle<TrainerInspectorProps>) {
  return () => {
    const {
      settings,
      streakCount,
      bestStreak,
      sessionTotal,
      rightTab,
      activeTbl,
      activeHoleStrat,
      activeSpot,
      rngTarget,
      actionToneColor,
      sessionHands,
      activeSessionId,
      sessionAvgScore,
      sessionEvLoss,
      sessionGrades,
      overallTotals,
      onSelectTab,
      onOpenSessionHands,
      onOpenSessionDetail,
      onOpenStats,
    } = handle.props
    const actionColors = activeSpot?.actions.map((_, index) => actionToneColor(activeSpot.actions, index)) ?? []

    return (
      <aside class="rw-trainer-inspector" aria-label="实时策略检查器">
        {/* Streak & Session Header */}
        <div class="flex items-center justify-between gap-2">
          {settings.showStreakIcon ? (
            <div class="inline-flex items-center gap-1.5 rounded-md bg-paper-elevation3 border border-white/10 px-2.5 py-1 text-[12px] font-semibold">
              <span aria-hidden="true">🔥</span>
              <span>连胜 {streakCount}</span>
              <span class="text-[10px] text-text-secondary">(最佳 {bestStreak})</span>
            </div>
          ) : (
            <span class="text-[12px] font-semibold text-text-secondary">Inspector</span>
          )}
          <span class="text-[11px] text-text-secondary tabular-nums">{sessionTotal} 手</span>
        </div>

        {/* 4 Inspector Tabs */}
        <div class="rw-toggle-group w-full">
          {(
            [
              ['strategy', '策略'],
              ['range', '范围'],
              ['history', '历史'],
              ['stats', '统计'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              class="rw-toggle-btn flex-1 px-1.5 text-[12px]"
              aria-pressed={rightTab === id}
              mix={on('click', () => onSelectTab(id))}
            >
              {label}
            </button>
          ))}
        </div>

        {/* Inspector Content */}
        <div class="flex-1 min-h-0 overflow-y-auto flex flex-col gap-2.5">
          {rightTab === 'strategy' ? (
            activeTbl?.lastDecision || settings.learningMode || activeHoleStrat?.source === 'unavailable' ? (
              <div class="flex flex-col gap-2.5">
                {/* Action Breakdown Bars */}
                {activeHoleStrat && activeSpot ? (
                  <div class="rw-surface-2 p-2.5 flex flex-col gap-1.5 text-[11px]"
                    data-tst="trainer-hand-strategy" data-source={activeHoleStrat.source}>
                    <div class="flex flex-wrap justify-between gap-1 text-text-secondary">
                      <span class="inline-flex items-center gap-1">
                        {activeTbl.heroHole.map((card) => <CardMini key={card} {...parseCardCode(card)} />)}
                        {activeHoleStrat.handCls} · {activeHoleStrat.source === 'combo' ? '底牌组合策略' :
                          activeHoleStrat.source === 'hand-class' ? '手型均值' : '暂无策略'}
                      </span>
                      <span>底池 {activeSpot.potBb} BB</span>
                    </div>
                    {activeHoleStrat.source === 'unavailable' ? (
                      <p class="text-text-secondary">当前底牌没有可用的策略数据。</p>
                    ) : activeSpot.actions.map((a, idx) => {
                      const fPct = Number(((activeHoleStrat.probs[a.code] ?? 0) * 100).toFixed(1))
                      const evVal = activeHoleStrat.actionEvs[a.code]
                      const isTarget = rngTarget?.code === a.code
                      return (
                        <div key={a.code} class="flex flex-col gap-0.5">
                          <div class="flex justify-between items-center">
                            <span class="font-medium">
                              {a.label} {isTarget ? '🎲' : ''}
                            </span>
                            <span class="tabular-nums">
                              <strong>{fPct}%</strong> · EV {Number.isFinite(evVal) ? evVal!.toFixed(2) : '—'}
                            </span>
                          </div>
                          <div class="h-1.5 rounded bg-paper-elevation4 overflow-hidden">
                            <div style={{ width: `${fPct}%`, height: '100%', background: actionColors[idx] }} />
                          </div>
                        </div>
                      )
                    })}
                  </div>
                ) : null}

                {settings.showHeroStrategy && activeSpot ? (
                  <TrainerStrategyMatrix spot={activeSpot} heroClass={activeHoleStrat?.handCls} actionColors={actionColors} />
                ) : null}

                {/* Overall Frequencies / Breakdown */}
                {settings.showOverallFreq && activeSpot ? (
                  <div class="rw-surface-2 p-2.5 flex flex-col gap-1 text-[11px]">
                    <div class="text-text-secondary font-medium">总体范围频率</div>
                    {activeSpot.actions.map((a) => (
                      <div key={a.code} class="flex justify-between tabular-nums">
                        <span>{a.label}</span>
                        <strong>{(a.totalFreq * 100).toFixed(1)}%</strong>
                      </div>
                    ))}
                  </div>
                ) : null}

                {(settings.showHandTypeStrategy || settings.showDrawTypeStrategy) && activeSpot?.breakdown?.length ? (
                  <div class="rw-surface-2 p-2.5 flex flex-col gap-1 text-[11px]">
                    <div class="text-text-secondary font-medium">成牌 / 听牌分类分布</div>
                    {activeSpot.breakdown.slice(0, 5).map((b) => (
                      <div key={b.category} class="flex justify-between tabular-nums">
                        <span>{b.category}</span>
                        <span class="text-text-secondary">{b.pct}% · EQ {(b.eq * 100).toFixed(0)}%</span>
                      </div>
                    ))}
                  </div>
                ) : null}
              </div>
            ) : (
              <div class="rw-surface-2 p-3 text-[12px] text-text-secondary leading-relaxed">
                {settings.showHints
                  ? `提示：作答后此处将自动展开 ${activeTbl?.heroPos ?? 'Hero'} 当前节点的 13×13 GTO 策略矩阵与频率 EV 明细。开启「学习模式」可在决策前预览。`
                  : '作答后显示 GTO 策略矩阵与 EV 评估。'}
              </div>
            )
          ) : null}

          {rightTab === 'range' ? (
            <div class="flex flex-col gap-2.5 text-[12px]">
              {settings.showHeroRange || settings.showVillainRange ? (
                <div class="rw-surface-2 p-3 flex flex-col gap-2">
                  <div class="flex justify-between">
                    <span class="text-text-secondary">Hero 范围组合</span>
                    <strong>{activeSpot ? `${Math.round(activeSpot.heroRangeCount)} combos` : '—'}</strong>
                  </div>
                  <div class="flex justify-between">
                    <span class="text-text-secondary">对手范围组合</span>
                    <strong>{activeSpot ? `${Math.round(activeSpot.villainRangeCount)} combos` : '—'}</strong>
                  </div>
                </div>
              ) : null}

              {settings.showEquityChart ? (
                <div class="rw-surface-2 p-3 flex flex-col gap-2">
                  <div class="text-[11px] text-text-secondary">范围平均权益 (Equity) 与 EQR</div>
                  {activeSpot ? (
                    <>
                      <div class="h-2.5 rounded-full overflow-hidden flex bg-paper-elevation4">
                        <span style={{ width: `${Math.round(activeSpot.avgEq * 100)}%`, background: 'var(--clr-hero)' }} />
                        <span style={{ width: `${Math.round((1 - activeSpot.avgEq) * 100)}%`, background: 'var(--clr-opponent)' }} />
                      </div>
                      <div class="flex justify-between text-[11px] tabular-nums">
                        <span class="text-primary-main">Hero {(activeSpot.avgEq * 100).toFixed(1)}%</span>
                        <span class="text-[#ff8f00]">对手 {((1 - activeSpot.avgEq) * 100).toFixed(1)}%</span>
                      </div>
                    </>
                  ) : (
                    <div class="text-[11px] text-text-secondary">开始训练后显示当前节点双方真实权益</div>
                  )}
                </div>
              ) : null}

              {settings.showHandInfo && activeSpot?.blockers?.length ? (
                <div class="rw-surface-2 p-3 flex flex-col gap-1.5 text-[11px]">
                  <div class="text-text-secondary font-medium">关键阻断牌影响</div>
                  {activeSpot.blockers.slice(0, 4).map((b) => (
                    <div key={b.card} class="flex justify-between tabular-nums">
                      <strong>{b.card}</strong>
                      <span class="text-text-secondary">对手弃牌 {b.villainContinueDeltaPct}%</span>
                      <span class="text-primary-main">EV {b.evShiftBb >= 0 ? `+${b.evShiftBb}` : b.evShiftBb}</span>
                    </div>
                  ))}
                </div>
              ) : null}
            </div>
          ) : null}

          {rightTab === 'history' ? (
            <div class="flex flex-col gap-2 text-[11px]">
              <div class="rw-surface-2 p-2.5 flex flex-col gap-1">
                <div class="text-text-secondary font-medium">当前牌局行动线</div>
                {(activeTbl?.trail ?? []).length === 0 ? (
                  <span class="text-text-secondary">等待首个行动…</span>
                ) : (
                  activeTbl.trail.map((step, i) => (
                    <div key={i} class="flex items-center justify-between py-0.5 border-b border-white/5 last:border-none">
                      <span>
                        <strong class={step.isHero ? 'text-primary-main' : 'text-text-primary'}>{step.actor}</strong> ({step.street})
                      </span>
                      <span>{step.label}</span>
                    </div>
                  ))
                )}
              </div>

              <div class="flex items-center justify-between gap-2 mt-1">
                <span class="text-text-secondary font-medium">本次决策记录（{sessionHands.length}）</span>
                {activeSessionId ? (
                  <a
                    href={`/practice/hands?sessionId=${encodeURIComponent(activeSessionId)}`}
                    class="text-[11px] text-primary-main hover:underline"
                    mix={on('click', onOpenSessionHands)}
                  >
                    在全部对局查看 ↗
                  </a>
                ) : null}
              </div>
              {sessionHands.slice(0, 15).map((h) => (
                <div key={h.id} class="rw-surface-2 p-2 flex items-center justify-between gap-2">
                  <span class="inline-flex items-center gap-1.5">
                    <GradeBadgeIcon grade={h.grade} />
                    <strong>{h.heroHole}</strong>
                  </span>
                  <span class="text-text-secondary truncate">{h.actionSummary}</span>
                  <span class="tabular-nums text-primary-main">{h.gtoScore}%</span>
                </div>
              ))}
            </div>
          ) : null}

          {rightTab === 'stats' ? (
            <div class="flex flex-col gap-2.5 text-[12px] tabular-nums">
              <div class="rw-surface-2 p-3 flex flex-col gap-2">
                <div class="flex items-center justify-between text-[11px] text-text-secondary">
                  <span class="font-medium">本次训练对局集</span>
                  {activeSessionId ? (
                    <a
                      href={`/practice/sessions/${encodeURIComponent(activeSessionId)}`}
                      class="text-primary-main hover:underline"
                      mix={on('click', onOpenSessionDetail)}
                    >
                      对局集详情 →
                    </a>
                  ) : null}
                </div>
                <div class="flex justify-between">
                  <span class="text-text-secondary">GTO 分数</span>
                  <strong class="text-primary-main">{sessionAvgScore}%</strong>
                </div>
                <div class="flex justify-between">
                  <span class="text-text-secondary">本次 EV 损失</span>
                  <strong class="text-error-main">{sessionEvLoss} bb</strong>
                </div>
                <div class="flex justify-between">
                  <span class="text-text-secondary">本次手牌</span>
                  <strong>{sessionTotal}</strong>
                </div>
              </div>
              <div class="rw-surface-2 p-3 flex flex-col gap-1 text-[11px]">
                {(['best', 'correct', 'inaccuracy', 'mistake', 'blunder'] as const).map((g) => (
                  <div key={g} class="flex justify-between">
                    <span class="inline-flex items-center gap-1.5">
                      <GradeBadgeIcon grade={g} />
                      <span>{GRADE_META[g].label}</span>
                    </span>
                    <strong style={{ color: GRADE_META[g].textHex }}>{sessionGrades[g]}</strong>
                  </div>
                ))}
              </div>
              <div class="rw-surface-2 p-3 flex flex-col gap-1.5 text-[11px]">
                <div class="flex items-center justify-between text-text-secondary">
                  <span class="font-medium">总体训练统计 (SQLite)</span>
                  <a
                    href="/practice/stats"
                    class="text-primary-main hover:underline"
                    mix={on('click', onOpenStats)}
                  >
                    统计面板 →
                  </a>
                </div>
                <div class="flex justify-between">
                  <span class="text-text-secondary">累计已练手牌</span>
                  <strong data-tst="trainer-overall-hands">{overallTotals?.handsCount ?? 0}</strong>
                </div>
                <div class="flex justify-between">
                  <span class="text-text-secondary">历史 GTO 均分</span>
                  <strong class="text-primary-main">{overallTotals ? `${overallTotals.gtoScoreAvg}%` : '0%'}</strong>
                </div>
                <div class="flex justify-between">
                  <span class="text-text-secondary">历史总 EV 损失</span>
                  <strong class="text-error-main">{overallTotals?.evLossTotal ?? 0} bb</strong>
                </div>
              </div>
            </div>
          ) : null}
        </div>

        {/* Pot Odds Box */}
        <div class="rw-surface-2 p-3 flex flex-col gap-1 text-[12px] border border-white/10 mt-auto">
          <div class="flex items-center justify-between">
            <span class="text-text-secondary">底池赔率 (Pot Odds)</span>
            <strong class="tabular-nums text-text-primary">
              {(() => {
                const facing = Number(activeTbl?.facingBetBb ?? 0)
                const pot = Number(activeTbl?.potBb ?? 0)
                if (facing > 0 && pot > 0) {
                  return `${((facing / (pot + facing)) * 100).toFixed(1)}%`
                }
                return '— (先手)'
              })()}
            </strong>
          </div>
        </div>
      </aside>
    )
  }
}
