import type { SpotSolutionPayload } from '../types.ts'
import { on } from 'remix/component'
import type { Handle, Dispatched } from 'remix/component'
import { HandMatrix } from '../../../../ui/public/poker/hand-matrix.tsx'
import { CardMini, GradeBadgeIcon, parseCardCode } from '../../../../ui/public/icons.tsx'
import { localizePokerHandCategory } from '../../../../ui/public/poker/poker-hand-category-labels.ts'
import { GRADE_META } from '../hands/grades.ts'
import type { TrainerSettings } from './settings/model.ts'
import type { TrainerTableState } from './table-state.ts'
import type { PracticeStatsOverview, SessionTelemetryHand } from '../types.ts'
import type { GtoSpotAction } from '../../../../data/public/gto-library-types.ts'
import { getTrainerActionMix, type TrainerHandStrategy } from './engine.ts'
import { practiceCopy } from '../copy.ts'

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
    const copy = practiceCopy(handle)
    const { text } = copy
    const { spot, heroClass, actionColors } = handle.props
    if (/^PLO/i.test(spot.gametype)) return (
      <table class="text-[11px] tabular-nums" data-tst="trainer-omaha-strategy">
        <thead><tr><th>{text('手牌分组', 'Hand bucket')}</th>
          {spot.actions.map(a => <th key={a.code}>{copy.action(a.label)}</th>)}</tr></thead>
        <tbody>{Object.entries(spot.ploBuckets ?? {}).map(([bucket, row]) =>
          <tr key={bucket}><th>{bucket}</th>{spot.actions.map(a =>
            <td key={a.code}>{((row.probs[a.code] ?? 0) * 100).toFixed(1)}%</td>)}</tr>)}</tbody>
      </table>
    )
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
          <span>{text('节点 13×13 GTO 策略矩阵', '13 × 13 GTO strategy matrix')}</span>
          <span class="tabular-nums">{text(`${mixes.size}/169 类有策略`, `${mixes.size}/169 classes with strategy`)}</span>
        </div>
        <div class="flex flex-wrap gap-x-2.5 gap-y-1 text-[11px] text-text-secondary" aria-label={text('矩阵行动图例', 'Matrix action legend')}>
          {spot.actions.map((action, index) => (
            <span key={action.code} class="inline-flex items-center gap-1 whitespace-nowrap">
              <span aria-hidden="true" class="rw-trainer-matrix-swatch" style={{ background: actionColors[index] }} />
              {copy.action(action.label)}
            </span>
          ))}
        </div>
        <HandMatrix layout="compact" aria-label={text('检查器策略矩阵', 'Inspector strategy matrix')} renderCell={(hand) => {
          const mix = mixes.get(hand)
          const count = spot.handCoverage?.[hand]
          const state = mix ? 'solved' : count ? 'unsampled' : spot.handCoverage ? 'out-of-range' : 'unavailable'
          const frequencies = mix?.map((value, index) => `${copy.action(spot.actions[index]!.label)} ${(value * 100).toFixed(1)}%`).join(' · ')
          const note = count ? text(`已求解 ${count.solved}/${count.input} 个组合`, `Solved ${count.solved}/${count.input} combos`) :
            mix ? undefined : spot.handCoverage ? text('当前输入范围无可配对组合', 'No compatible combos in the input range') : text('策略库未提供此手型', 'No strategy in the library for this class')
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
          {text('按手型汇总。', 'Grouped by hand class. ')}{spot.handCoverage ? text('灰格无可配对组合。', 'Gray cells have no compatible combos. ') : text('灰格暂无策略。', 'Gray cells have no strategy. ')}
          {hasUnsampled ? text('斜纹格有输入组合，但求解抽样未覆盖。', 'Striped cells have input combos outside the solver sample. ') : null}
          {coverage ? <span> {spot.solverProvenance?.source === 'database' ? text('双人缓存策略', 'Cached heads-up strategy') : text('浏览器两人近似', 'Heads-up browser approximation')} · {spot.actorPos} {coverage.heroSolved}/{coverage.heroInput} · {spot.villainPos} {coverage.villainSolved}/{coverage.villainInput} {text('个组合。', 'combos.')}</span> : null}
          {spot.solverProvenance?.match === 'subtree' ? text('沿用上一决策的求解树。', 'Continuing the previous solve tree.') : null}
          {spot.solverProvenance?.match === 'resolve' ? text('使用行动后的范围重新求解。', 'Solved again with action-conditioned ranges.') : null}
        </p>
      </div>
    )
  }
}

export function TrainerInspector(handle: Handle<TrainerInspectorProps>) {
  return () => {
    const copy = practiceCopy(handle)
    const { text } = copy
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
      <aside class="rw-trainer-inspector" aria-label={text('实时策略检查器', 'Strategy inspector')}>
        {/* Streak & Session Header */}
        <div class="flex items-center justify-between gap-2">
          {settings.showStreakIcon ? (
            <div class="inline-flex items-center gap-1.5 rounded-md bg-paper-elevation3 border border-white/10 px-2.5 py-1 text-[12px] font-semibold">
              <span aria-hidden="true">🔥</span>
              <span>{text('连胜', 'Streak')} {streakCount}</span>
              <span class="text-[10px] text-text-secondary">({text('最佳', 'Best')} {bestStreak})</span>
            </div>
          ) : (
            <span class="text-[12px] font-semibold text-text-secondary">{text('检查器', 'Inspector')}</span>
          )}
          <span class="text-[11px] text-text-secondary tabular-nums">{sessionTotal} {text('手', sessionTotal === 1 ? 'hand' : 'hands')}</span>
        </div>

        {/* 4 Inspector Tabs */}
        <div class="rw-toggle-group w-full">
          {(
            [
              ['strategy', text('策略', 'Strategy')],
              ['range', text('范围', 'Range')],
              ['history', text('历史', 'History')],
              ['stats', text('统计', 'Stats')],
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
                        {activeHoleStrat.handCls} · {activeHoleStrat.source === 'combo' ? text('底牌组合策略', 'Exact combo strategy') :
                          activeHoleStrat.source === 'hand-class' ? text('手型均值', 'Hand-class average') : text('暂无策略', 'Strategy unavailable')}
                      </span>
                      <span>{text('底池', 'Pot')} {activeSpot.potBb} BB</span>
                    </div>
                    {activeHoleStrat.source === 'unavailable' ? (
                      <p class="text-text-secondary">{text('当前底牌没有可用的策略数据。', 'Strategy is unavailable for these hole cards.')}</p>
                    ) : activeSpot.actions.map((a, idx) => {
                      const fPct = Number(((activeHoleStrat.probs[a.code] ?? 0) * 100).toFixed(1))
                      const evVal = activeHoleStrat.actionEvs[a.code]
                      const isTarget = rngTarget?.code === a.code
                      return (
                        <div key={a.code} class="flex flex-col gap-0.5">
                          <div class="flex justify-between items-center">
                            <span class="font-medium">
                              {copy.action(a.label)} {isTarget ? '🎲' : ''}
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
                    <div class="text-text-secondary font-medium">{text('总体范围频率', 'Overall range frequencies')}</div>
                    {activeSpot.actions.map((a) => (
                      <div key={a.code} class="flex justify-between tabular-nums">
                        <span>{copy.action(a.label)}</span>
                        <strong>{(a.totalFreq * 100).toFixed(1)}%</strong>
                      </div>
                    ))}
                  </div>
                ) : null}

                {(settings.showHandTypeStrategy || settings.showDrawTypeStrategy) && activeSpot?.breakdown?.length ? (
                  <div class="rw-surface-2 p-2.5 flex flex-col gap-1 text-[11px]">
                    <div class="text-text-secondary font-medium">{text('成牌 / 听牌分类分布', 'Made hand and draw breakdown')}</div>
                    {activeSpot.breakdown.slice(0, 5).map((b) => (
                      <div key={b.category} class="flex justify-between tabular-nums">
                        <span>{localizePokerHandCategory(b.category, copy.locale)}</span>
                        <span class="text-text-secondary">{b.pct}% · EQ {(b.eq * 100).toFixed(0)}%</span>
                      </div>
                    ))}
                  </div>
                ) : null}
              </div>
            ) : (
              <div class="rw-surface-2 p-3 text-[12px] text-text-secondary leading-relaxed">
                {settings.showHints
                  ? text('作答后查看当前节点的 GTO 策略、频率和 EV。开启学习模式可提前预览。', 'Decide to see the GTO strategy, frequencies, and EVs. Learning mode shows them before you act.')
                  : text('作答后显示 GTO 策略矩阵与 EV 评估。', 'The GTO matrix and EVs appear after you act.')}
              </div>
            )
          ) : null}

          {rightTab === 'range' ? (
            <div class="flex flex-col gap-2.5 text-[12px]">
              {settings.showHeroRange || settings.showVillainRange ? (
                <div class="rw-surface-2 p-3 flex flex-col gap-2">
                  {activeSpot?.rangeCoverage ? (
                    <>
                      <div class="text-text-secondary">{text('已求解 / 可配对的输入组合', 'Solved / compatible input combos')}</div>
                      <div class="flex justify-between" data-tst="trainer-hero-range-coverage">
                        <span>{text('玩家', 'Hero')}</span>
                        <strong>{activeSpot.rangeCoverage.heroSolved} / {activeSpot.rangeCoverage.heroInput}</strong>
                      </div>
                      <div class="flex justify-between" data-tst="trainer-opponent-range-coverage">
                        <span>{text('对手', 'Opponent')}</span>
                        <strong>{activeSpot.rangeCoverage.villainSolved} / {activeSpot.rangeCoverage.villainInput}</strong>
                      </div>
                    </>
                  ) : (
                    <>
                      <div class="flex justify-between">
                        <span class="text-text-secondary">{text('玩家范围组合', 'Hero range combos')}</span>
                        <strong>{activeSpot ? `${Math.round(activeSpot.heroRangeCount)} ${text('个组合', 'combos')}` : '—'}</strong>
                      </div>
                      <div class="flex justify-between">
                        <span class="text-text-secondary">{text('对手范围组合', 'Opponent range combos')}</span>
                        <strong>{activeSpot ? `${Math.round(activeSpot.villainRangeCount)} ${text('个组合', 'combos')}` : '—'}</strong>
                      </div>
                    </>
                  )}
                </div>
              ) : null}

              {settings.showEquityChart ? (
                <div class="rw-surface-2 p-3 flex flex-col gap-2">
                  <div class="text-[11px] text-text-secondary">{text('范围权益与 EQR', 'Range equity and EQR')}</div>
                  {activeSpot ? (
                    <>
                      <div class="h-2.5 rounded-full overflow-hidden flex bg-paper-elevation4">
                        <span style={{ width: `${Math.round(activeSpot.avgEq * 100)}%`, background: 'var(--clr-hero)' }} />
                        <span style={{ width: `${Math.round((1 - activeSpot.avgEq) * 100)}%`, background: 'var(--clr-opponent)' }} />
                      </div>
                      <div class="flex justify-between text-[11px] tabular-nums">
                        <span class="text-primary-main">{text('玩家', 'Hero')} {(activeSpot.avgEq * 100).toFixed(1)}%</span>
                        <span class="text-[#ff8f00]">{text('对手', 'Opponent')} {((1 - activeSpot.avgEq) * 100).toFixed(1)}%</span>
                      </div>
                    </>
                  ) : (
                    <div class="text-[11px] text-text-secondary">{text('开始训练后显示当前节点双方的范围权益。', "Start training to see each range's equity.")}</div>
                  )}
                </div>
              ) : null}

              {settings.showHandInfo && activeSpot?.blockers?.length ? (
                <div class="rw-surface-2 p-3 flex flex-col gap-1.5 text-[11px]">
                  <div class="text-text-secondary font-medium">{text('关键阻断牌影响', 'Key blockers')}</div>
                  {activeSpot.blockers.slice(0, 4).map((b) => (
                    <div key={b.card} class="flex justify-between tabular-nums">
                      <strong>{b.card}</strong>
                      <span class="text-text-secondary">{text('对手弃牌', 'Opponent fold')} {b.villainContinueDeltaPct}%</span>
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
                <div class="text-text-secondary font-medium">{text('当前牌局行动线', 'Current action line')}</div>
                {(activeTbl?.trail ?? []).length === 0 ? (
                  <span class="text-text-secondary">{text('等待首个行动…', 'Waiting for the first action…')}</span>
                ) : (
                  activeTbl.trail.map((step, i) => (
                    <div key={i} class="flex items-center justify-between py-0.5 border-b border-white/5 last:border-none">
                      <span>
                        <strong class={step.isHero ? 'text-primary-main' : 'text-text-primary'}>{step.actor}</strong> ({copy.street(step.street)})
                      </span>
                      <span>{copy.action(step.label)}</span>
                    </div>
                  ))
                )}
              </div>

              <div class="flex items-center justify-between gap-2 mt-1">
                <span class="text-text-secondary font-medium">{text(`本次决策记录（${sessionHands.length}）`, `Session decisions (${sessionHands.length})`)}</span>
                {activeSessionId ? (
                  <a
                    href={`/practice/hands?sessionId=${encodeURIComponent(activeSessionId)}`}
                    class="text-[11px] text-primary-main hover:underline"
                    mix={on('click', onOpenSessionHands)}
                  >
                    {text('在全部对局查看 ↗', 'Open in All hands ↗')}
                  </a>
                ) : null}
              </div>
              {sessionHands.slice(0, 15).map((h) => (
                <div key={h.id} class="rw-surface-2 p-2 flex items-center justify-between gap-2">
                  <span class="inline-flex items-center gap-1.5">
                    <GradeBadgeIcon grade={h.grade} />
                    <strong>{h.heroHole}</strong>
                  </span>
                  <span class="text-text-secondary truncate">{copy.action(h.chosenLabel)} ({copy.grade(h.grade)})</span>
                  <span class="tabular-nums text-primary-main">{h.gtoScore}%</span>
                </div>
              ))}
            </div>
          ) : null}

          {rightTab === 'stats' ? (
            <div class="flex flex-col gap-2.5 text-[12px] tabular-nums">
              <div class="rw-surface-2 p-3 flex flex-col gap-2">
                <div class="flex items-center justify-between text-[11px] text-text-secondary">
                  <span class="font-medium">{text('本次训练对局集', 'Current session')}</span>
                  {activeSessionId ? (
                    <a
                      href={`/practice/sessions/${encodeURIComponent(activeSessionId)}`}
                      class="text-primary-main hover:underline"
                      mix={on('click', onOpenSessionDetail)}
                    >
                      {text('对局集详情 →', 'Session details →')}
                    </a>
                  ) : null}
                </div>
                <div class="flex justify-between">
                  <span class="text-text-secondary">{text('GTO 分数', 'GTO score')}</span>
                  <strong class="text-primary-main">{sessionAvgScore}%</strong>
                </div>
                <div class="flex justify-between">
                  <span class="text-text-secondary">{text('本次 EV 损失', 'Session EV loss')}</span>
                  <strong class="text-error-main">{sessionEvLoss} bb</strong>
                </div>
                <div class="flex justify-between">
                  <span class="text-text-secondary">{text('本次手牌', 'Hands this session')}</span>
                  <strong>{sessionTotal}</strong>
                </div>
              </div>
              <div class="rw-surface-2 p-3 flex flex-col gap-1 text-[11px]">
                {(['best', 'correct', 'inaccuracy', 'mistake', 'blunder'] as const).map((g) => (
                  <div key={g} class="flex justify-between">
                    <span class="inline-flex items-center gap-1.5">
                      <GradeBadgeIcon grade={g} />
                      <span>{copy.grade(g)}</span>
                    </span>
                    <strong style={{ color: GRADE_META[g].textHex }}>{sessionGrades[g]}</strong>
                  </div>
                ))}
              </div>
              <div class="rw-surface-2 p-3 flex flex-col gap-1.5 text-[11px]">
                <div class="flex items-center justify-between text-text-secondary">
                  <span class="font-medium">{text('练习统计', 'Overall practice stats')}</span>
                  <a
                    href="/practice/stats"
                    class="text-primary-main hover:underline"
                    mix={on('click', onOpenStats)}
                  >
                    {text('统计面板 →', 'Stats →')}
                  </a>
                </div>
                <div class="flex justify-between">
                  <span class="text-text-secondary">{text('累计已练手牌', 'Total hands practiced')}</span>
                  <strong data-tst="trainer-overall-hands">{overallTotals?.handsCount ?? 0}</strong>
                </div>
                <div class="flex justify-between">
                  <span class="text-text-secondary">{text('历史 GTO 均分', 'Overall GTO average')}</span>
                  <strong class="text-primary-main">{overallTotals ? `${overallTotals.gtoScoreAvg}%` : '0%'}</strong>
                </div>
                <div class="flex justify-between">
                  <span class="text-text-secondary">{text('历史总 EV 损失', 'All-time EV loss')}</span>
                  <strong class="text-error-main">{overallTotals?.evLossTotal ?? 0} bb</strong>
                </div>
              </div>
            </div>
          ) : null}
        </div>

        {/* Pot Odds Box */}
        <div class="rw-surface-2 p-3 flex flex-col gap-1 text-[12px] border border-white/10 mt-auto">
          <div class="flex items-center justify-between">
            <span class="text-text-secondary">{text('底池赔率', 'Pot odds')}</span>
            <strong class="tabular-nums text-text-primary">
              {(() => {
                const facing = Number(activeTbl?.facingBetBb ?? 0)
                const pot = Number(activeTbl?.potBb ?? 0)
                if (facing > 0 && pot > 0) {
                  return `${((facing / (pot + facing)) * 100).toFixed(1)}%`
                }
                return text('—（先手）', '— (first to act)')
              })()}
            </strong>
          </div>
        </div>
      </aside>
    )
  }
}
