import { on } from 'remix/component'
import type { Handle, Dispatched } from 'remix/component'
import { CardMini, GradeBadgeIcon, parseCardCode } from '../../../ui/public/icons.tsx'
import {
  GRADE_META,
  PREFLOP_ACTION_OPTIONS,
  type SessionTelemetryHand,
  type SpotActionItem,
  type TrainerSettings,
  type TrainerTableState,
} from './practice-types.ts'
import { pickSpotBlueprint } from './trainer-engine.ts'

type TrainerStageHeaderProps = {
  activeTbl: TrainerTableState
  settings: TrainerSettings
  sessionHands: SessionTelemetryHand[]
  timeRemainingSec: number | null
  onOpenSettings: () => void
  trainerLive: boolean
  onOpenStopDialog: () => void
  currentStudyHref: string
  onSettingsClick: () => void
}

export function TrainerStageHeader(handle: Handle<TrainerStageHeaderProps>) {
  return () => {
    const {
      activeTbl,
      settings,
      sessionHands,
      timeRemainingSec,
      onOpenSettings,
      trainerLive,
      onOpenStopDialog,
      currentStudyHref,
      onSettingsClick,
    } = handle.props

    return (
      <div class="flex items-center justify-between flex-wrap gap-2">
        <div class="flex items-center gap-2 flex-wrap">
          <span class="rw-badge-new">
            {activeTbl.format} · {activeTbl.depth}bb
          </span>
          <strong class="text-[13px] font-semibold">
            {activeTbl.heroPos} ({activeTbl.heroRelPos}) vs {activeTbl.villainPos} · {activeTbl.potType}
          </strong>
          <span class="rounded px-2 py-0.5 text-[10px] border border-white/10 bg-paper-elevation3 text-text-secondary">
            {activeTbl.sourceMode === 'precomputed' ? '预计算 GTO 库' : '浏览器 WebWorker CFR'}
          </span>
          {settings.sessionHandsLimit > 0 ? (
            <span class="text-[11px] text-primary-main tabular-nums">
              进度 {sessionHands.length} / {settings.sessionHandsLimit} 手
            </span>
          ) : null}
        </div>

        <div class="flex items-center gap-2 flex-wrap">
          {/* Yellow RNG Dice Toggle & Roll */}
          {settings.showRngIcon ? (
            <button
              type="button"
              data-tst="trainer-rng-dice"
              aria-pressed={settings.rngMode !== 'off'}
              title="点击切换 RNG 模式并掷出 0-100 随机数"
              class="inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-[12px] font-bold tabular-nums transition-colors"
              style={
                settings.rngMode !== 'off'
                  ? { background: 'rgba(255, 184, 0, 0.18)', borderColor: '#ffb800', color: '#ffb800' }
                  : { background: 'var(--palette-paper-elevation4)', borderColor: 'rgba(255,255,255,0.14)', color: 'var(--palette-text-secondary)' }
              }
              mix={on('click', onSettingsClick)}
            >
              <span aria-hidden="true">🎲</span>
              <span>{settings.rngMode === 'off' ? 'RNG Off' : `RNG ${activeTbl?.rngRoll ?? 50}`}</span>
            </button>
          ) : null}

          {timeRemainingSec !== null ? (
            <span
              class="rounded px-2 py-1 text-[12px] font-bold tabular-nums"
              style={{
                background: timeRemainingSec <= 5 ? 'rgba(238,91,91,0.2)' : 'rgba(130,222,209,0.12)',
                color: timeRemainingSec <= 5 ? '#ee5b5b' : '#82ded1',
              }}
            >
              ⏱ {timeRemainingSec}s
            </span>
          ) : null}

          <button
            type="button"
            data-tst="btn_trainer_settings"
            class="rw-btn rw-btn-sm rw-btn-outline"
            mix={on('click', onOpenSettings)}
          >
            所有设置
          </button>

          {trainerLive ? (
            <button
              type="button"
              data-tst="btn-stop-session"
              class="rw-btn rw-btn-sm rw-btn-secondary"
              mix={on('click', onOpenStopDialog)}
            >
              停止 Session
            </button>
          ) : null}

          <a
            href={currentStudyHref}
            data-tst="btn-study-this-spot"
            title="快捷键 Shift+S"
            class="rw-btn rw-btn-sm rw-btn-outline"
          >
            学习这个场景 (Shift+S)
          </a>
        </div>
      </div>
    )
  }
}

type TrainerTablesProps = {
  gridColsClass: 'grid-cols-1' | 'grid-cols-1 xl:grid-cols-2'
  tables: TrainerTableState[]
  activeTableIdx: number
  trainerLive: boolean
  settings: TrainerSettings
  startTrainingSession: () => Promise<void>
  freqInputs: Record<string, number>
  submitFrequencyAction: (tIdx: number) => Promise<void>
  actionToneColor: (kind: SpotActionItem['kind'], idx: number) => string
  submitTableAction: (tIdx: number, actionCode: string) => Promise<void>
  dealNewHandForTable: (tIdx: number, fixedBoard?: string[], fixedHero?: [string, string], blueprintOverride?: ReturnType<typeof pickSpotBlueprint>) => Promise<void>
  repeatCurrentHand: (tIdx: number) => Promise<void>
  onActiveTableIdxClick: (tIdx: number) => void
  onFreqInputsInput: (act: SpotActionItem, e: Dispatched<Event, HTMLInputElement>) => void
}

export function TrainerTables(handle: Handle<TrainerTablesProps>) {
  return () => {
    const {
      gridColsClass,
      tables,
      activeTableIdx,
      trainerLive,
      settings,
      startTrainingSession,
      freqInputs,
      submitFrequencyAction,
      actionToneColor,
      submitTableAction,
      dealNewHandForTable,
      repeatCurrentHand,
      onActiveTableIdxClick,
      onFreqInputsInput,
    } = handle.props

    return (
      <div class={`grid ${gridColsClass} gap-3 flex-1`} data-tst="trainer-tables-grid">
        {tables.map((tbl, tIdx) => {
          const isFocused = tIdx === activeTableIdx
          const decision = tbl.lastDecision
          const actions = tbl.spot?.actions ?? []
          return (
            <div
              key={tIdx}
              data-tst={`trainer-table-${tIdx}`}
              class="rounded-xl border bg-paper-elevation1 p-3 flex flex-col gap-3 transition-colors"
              style={{
                borderColor: isFocused && tables.length > 1 ? 'var(--palette-primary-main)' : 'rgba(255,255,255,0.08)',
              }}
              mix={on('click', () => onActiveTableIdxClick(tIdx))}
            >
              {/* Table Mini Header when Multi-table */}
              {tables.length > 1 ? (
                <div class="flex items-center justify-between text-[11px] text-text-secondary">
                  <strong class={isFocused ? 'text-primary-main' : 'text-text-primary'}>
                    牌桌 #{tIdx + 1} · {tbl.heroPos} vs {tbl.villainPos}
                  </strong>
                  <span>{tbl.street} · POT {tbl.potBb} BB</span>
                </div>
              ) : null}

              {/* Poker Felt Oval */}
              <div
                class="relative rounded-xl border border-white/10 flex items-center justify-center px-4 py-7"
                style={{
                  minHeight: tables.length > 1 ? '230px' : '310px',
                  background: 'radial-gradient(ellipse at 50% 48%, #15342b 0%, #0d1614 68%, #09090c 100%)',
                }}
              >
                <div
                  class="relative flex flex-col items-center justify-center gap-3 rounded-full border-[10px] border-[#26262a] px-6 py-5"
                  style={{
                    width: 'min(520px, 92%)',
                    minHeight: tables.length > 1 ? '175px' : '225px',
                    background: 'radial-gradient(circle, #17372d, #0e1b17)',
                    boxShadow: 'inset 0 0 36px rgba(0,0,0,0.75)',
                  }}
                >
                  {/* Villain Seat Top */}
                  <div
                    class="absolute -top-6 left-1/2 -translate-x-1/2 flex items-center gap-2 rounded-lg border px-2.5 py-1 text-[11px] shadow-md"
                    style={{
                      background: 'var(--palette-paper-elevation3)',
                      borderColor: 'var(--clr-opponent)',
                    }}
                  >
                    <span class="font-bold text-[#ff8f00]">{tbl.villainPos}</span>
                    <span class="text-text-secondary tabular-nums">{tbl.villainStackBb}bb</span>
                    {trainerLive ? (
                      tbl.villainRevealed ? (
                        <span class="inline-flex gap-0.5">
                          <CardMini {...parseCardCode(tbl.villainHole[0])} />
                          <CardMini {...parseCardCode(tbl.villainHole[1])} />
                        </span>
                      ) : (
                        <span class="inline-flex gap-0.5">
                          <span class="px-1.5 py-0.5 rounded bg-[#222] border border-white/15 text-[10px] text-text-secondary">?</span>
                          <span class="px-1.5 py-0.5 rounded bg-[#222] border border-white/15 text-[10px] text-text-secondary">?</span>
                        </span>
                      )
                    ) : null}
                  </div>

                  {/* Center Pot & Board Cards */}
                  <div class="text-[12px] font-semibold text-text-secondary tabular-nums">
                    POT {tbl.potBb} BB · {tbl.street.toUpperCase()}
                  </div>

                  <div class="flex items-center justify-center gap-1.5 min-h-[50px]">
                    {trainerLive ? (
                      tbl.boardCards.length > 0 ? (
                        tbl.boardCards.map((c, idx) => <CardMini key={idx} {...parseCardCode(c)} tall />)
                      ) : (
                        <span class="text-[12px] text-text-secondary border border-dashed border-white/15 rounded px-3 py-1.5">
                          翻前行动节点
                        </span>
                      )
                    ) : (
                      <>
                        <CardMini rank="T" suit="s" tall />
                        <CardMini rank="7" suit="h" tall />
                        <CardMini rank="3" suit="s" tall />
                      </>
                    )}
                  </div>

                  {/* Hero Seat Bottom */}
                  <div
                    class="absolute -bottom-6 left-1/2 -translate-x-1/2 flex items-center gap-2 rounded-lg border px-3 py-1 text-[11px] shadow-md"
                    style={{
                      background: 'var(--clr-primary-3)',
                      borderColor: tbl.phase === 'awaiting_action' ? 'var(--palette-primary-main)' : 'var(--clr-hero)',
                    }}
                  >
                    <span class="font-bold text-primary-main">{tbl.heroPos} (Hero)</span>
                    <span class="text-text-secondary tabular-nums">{tbl.heroStackBb}bb</span>
                    {trainerLive ? (
                      <span class="inline-flex gap-1" data-tst={`hero-cards-${tIdx}`}>
                        <CardMini {...parseCardCode(tbl.heroHole[0])} />
                        <CardMini {...parseCardCode(tbl.heroHole[1])} />
                      </span>
                    ) : null}
                  </div>
                </div>
              </div>

              {/* Table Action Strip / Idle Setup Strip */}
              {!trainerLive ? (
                <div class="rw-surface-2 p-3 flex items-center justify-between flex-wrap gap-2 mt-2">
                  <div class="flex items-center gap-2 flex-wrap text-[12px] text-text-secondary">
                    <span class="rounded bg-paper-elevation4 border border-white/10 px-2 py-1 text-text-primary font-medium">
                      {PREFLOP_ACTION_OPTIONS.find((o) => o.value === settings.preflopAction)?.label ?? settings.preflopAction}
                    </span>
                    <span class="rounded bg-paper-elevation4 border border-white/10 px-2 py-1 text-text-primary font-medium">
                      {settings.startSpot === 'preflop' ? '翻前开始' : '翻牌开始'}
                    </span>
                    <span class="text-[11px]">（在右上角「所有设置」或左侧预设切换场景）</span>
                  </div>

                  <button
                    type="button"
                    data-tst="btn-start-training"
                    class="rw-btn rw-btn-lg rw-btn-primary"
                    mix={on('click', () => {
                      void startTrainingSession()
                    })}
                  >
                    开始训练
                  </button>
                </div>
              ) : tbl.phase === 'loading' ? (
                <div class="py-4 text-center text-[13px] text-text-secondary">
                  正在加载 GTO 策略节点 / Browser CFR 求解中…
                </div>
              ) : tbl.phase === 'awaiting_action' ? (
                settings.inputMode === 'frequency' ? (
                  <div class="flex flex-col gap-2 pt-2">
                    <div class="grid grid-cols-2 sm:grid-cols-4 gap-2">
                      {actions.map((act) => (
                        <label key={act.code} class="rw-surface-2 p-2 flex flex-col gap-1 text-[11px]">
                          <div class="flex justify-between">
                            <span class="font-semibold">{act.label}</span>
                            <span class="text-primary-main tabular-nums">{freqInputs[act.code] ?? 0}%</span>
                          </div>
                          <input
                            type="range"
                            min="0"
                            max="100"
                            step="5"
                            value={String(freqInputs[act.code] ?? 0)}
                            mix={on('input', (e) => onFreqInputsInput(act, e))}
                          />
                        </label>
                      ))}
                    </div>
                    <button
                      type="button"
                      class="rw-btn rw-btn-md rw-btn-primary self-end"
                      mix={on('click', () => {
                        void submitFrequencyAction(tIdx)
                      })}
                    >
                      提交频率
                    </button>
                  </div>
                ) : (
                  <div class="flex flex-wrap justify-center gap-2 pt-2" role="group" aria-label={`牌桌 ${tIdx + 1} 行动按钮`}>
                    {actions.map((act, aIdx) => (
                      <button
                        key={act.code}
                        type="button"
                        data-tst={`trainer-action-${act.code}`}
                        class="rw-btn rw-btn-lg min-w-[116px] flex items-center justify-center gap-2 text-white shadow"
                        style={{ background: actionToneColor(act.kind, aIdx) }}
                        mix={on('click', () => {
                          void submitTableAction(tIdx, act.code)
                        })}
                      >
                        <span>{act.label}</span>
                        {isFocused && aIdx < 4 ? (
                          <kbd class="rounded bg-black/30 px-1.5 py-0.5 text-[10px] font-mono">{aIdx + 1}</kbd>
                        ) : null}
                      </button>
                    ))}
                  </div>
                )
              ) : (
                <div class="flex flex-col gap-2 pt-2">
                  {decision && settings.showQuickResults && (settings.showResultAfter !== 'off') ? (
                    settings.showResultAfter === 'actions' || decision.grade === 'mistake' || decision.grade === 'blunder' ? (
                      <div
                        role="status"
                        class="rounded-lg border px-3 py-2.5 flex items-center justify-between flex-wrap gap-2 text-[12px]"
                        style={{
                          background: 'var(--palette-paper-elevation2)',
                          borderColor: GRADE_META[decision.grade].textHex,
                        }}
                      >
                        <div class="flex items-center gap-2">
                          <GradeBadgeIcon grade={decision.grade} />
                          <strong style={{ color: GRADE_META[decision.grade].textHex }}>{decision.gradeLabel}</strong>
                          <span>GTO {decision.gtoScore}%</span>
                          <span class="text-text-secondary">
                            EV 损失 {decision.evLossBb.toFixed(2)} bb ({decision.evLossPotPct.toFixed(1)}%)
                          </span>
                        </div>
                        <span class="text-text-secondary">
                          {decision.rngTargetLabel ? `🎲 本手目标：${decision.rngTargetLabel} · ` : ''}最优解：{decision.bestLabel} ({decision.bestFreqPct}%)
                        </span>
                      </div>
                    ) : null
                  ) : null}

                  {tbl.settlementNote ? (
                    <div class="text-center text-[12px] text-text-secondary">{tbl.settlementNote}</div>
                  ) : null}

                  <div class="flex items-center justify-center gap-2 flex-wrap">
                    <button
                      type="button"
                      data-tst={`btn-next-hand-${tIdx}`}
                      class="rw-btn rw-btn-md rw-btn-primary"
                      mix={on('click', () => {
                        void dealNewHandForTable(tIdx)
                      })}
                    >
                      下一手牌 (E)
                    </button>
                    <button
                      type="button"
                      data-tst={`btn-repeat-hand-${tIdx}`}
                      class="rw-btn rw-btn-md rw-btn-outline"
                      mix={on('click', () => {
                        void repeatCurrentHand(tIdx)
                      })}
                    >
                      重玩此手 (R)
                    </button>
                  </div>
                </div>
              )}

              {tbl.error ? <div class="text-[12px] text-error-main text-center">{tbl.error}</div> : null}
            </div>
          )
        })}
      </div>
    )
  }
}
