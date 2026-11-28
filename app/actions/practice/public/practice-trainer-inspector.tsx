import type { SpotSolutionPayload } from './practice-types.ts'
import { on } from 'remix/component'
import type { Handle, Dispatched } from 'remix/component'
import { HandMatrix } from '../../../ui/public/hand-matrix.tsx'
import { GradeBadgeIcon } from '../../../ui/public/icons.tsx'
import {
  GRADE_META,
  type PracticeStatsOverview,
  type SessionTelemetryHand,
  type SpotActionItem,
  type TrainerSettings,
  type TrainerTableState,
} from './practice-types.ts'

type TrainerInspectorProps = {
  settings: TrainerSettings
  streakCount: number
  bestStreak: number
  sessionTotal: number
  rightTab: 'range' | 'strategy' | 'stats' | 'history'
  activeTbl: TrainerTableState
  activeHoleStrat: { handCls: string; probs: Record<string, number>; actionEvs: Record<string, number>; } | null
  activeSpot: SpotSolutionPayload | null
  rngTarget: SpotActionItem | null
  actionToneColor: (kind: SpotActionItem['kind'], idx: number) => string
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
            activeTbl?.lastDecision || settings.learningMode ? (
              <div class="flex flex-col gap-2.5">
                {/* Action Breakdown Bars */}
                {activeHoleStrat && activeSpot ? (
                  <div class="rw-surface-2 p-2.5 flex flex-col gap-1.5 text-[11px]">
                    <div class="flex justify-between text-text-secondary">
                      <span>手牌 {activeHoleStrat.handCls} 策略</span>
                      <span>底池 {activeSpot.potBb} BB</span>
                    </div>
                    {activeSpot.actions.map((a, idx) => {
                      const fPct = Number(((activeHoleStrat.probs[a.code] ?? 0) * 100).toFixed(1))
                      const evVal = Number((activeHoleStrat.actionEvs[a.code] ?? 0).toFixed(2))
                      const isTarget = rngTarget?.code === a.code
                      return (
                        <div key={a.code} class="flex flex-col gap-0.5">
                          <div class="flex justify-between items-center">
                            <span class="font-medium">
                              {a.label} {isTarget ? '🎲' : ''}
                            </span>
                            <span class="tabular-nums">
                              <strong>{fPct}%</strong> · EV {evVal}
                            </span>
                          </div>
                          <div class="h-1.5 rounded bg-paper-elevation4 overflow-hidden">
                            <div style={{ width: `${fPct}%`, height: '100%', background: actionToneColor(a.kind, idx) }} />
                          </div>
                        </div>
                      )
                    })}
                  </div>
                ) : null}

                {/* Mini 13x13 Strategy Matrix (when showHeroStrategy is enabled) */}
                {settings.showHeroStrategy && activeSpot ? (
                  <div class="flex flex-col gap-1">
                    <div class="text-[11px] text-text-secondary">节点 13×13 GTO 策略矩阵</div>
                    <HandMatrix
                      layout="compact"
                      aria-label="检查器策略矩阵"
                      renderCell={(hc) => {
                        const cell = activeSpot.matrix[hc]
                        const fBet = activeSpot.actions
                          .filter((a) => a.kind === 'bet' || a.kind === 'raise' || a.kind === 'allin')
                          .reduce((s, a) => s + (cell?.probs?.[a.code] ?? 0), 0)
                        const fCall = activeSpot.actions
                          .filter((a) => a.kind === 'call' || a.kind === 'check')
                          .reduce((s, a) => s + (cell?.probs?.[a.code] ?? 0), 0)
                        const rPct = Math.round(fBet * 100)
                        const cPct = Math.round(fCall * 100)
                        const isHeroCls = activeHoleStrat?.handCls === hc
                        return (
                          <div
                            key={hc}
                            title={`${hc}: Bet/Raise ${rPct}% · Check/Call ${cPct}%`}
                            class="aspect-square text-[6px] flex items-center justify-center rounded-[1px] font-bold"
                            style={{
                              background: `linear-gradient(90deg, var(--clr-R1) 0% ${rPct}%, var(--clr-X) ${rPct}% ${rPct + cPct}%, var(--palette-paper-elevation4) ${rPct + cPct}% 100%)`,
                              outline: isHeroCls ? '1.5px solid #fff' : undefined,
                              zIndex: isHeroCls ? 2 : undefined,
                            }}
                          >
                            {isHeroCls ? hc : ''}
                          </div>
                        )
                      }}
                    />
                  </div>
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
                <span class="text-text-secondary font-medium">本次对局集历史 ({sessionHands.length})</span>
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
          <a
            href="/tools"
            class="text-[11px] text-primary-main hover:underline"
          >
            前往 Equity &amp; ICM 计算器 →
          </a>
        </div>
      </aside>
    )
  }
}
