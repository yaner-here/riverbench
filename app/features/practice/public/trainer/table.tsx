import { on } from 'remix/component'
import type { Handle } from 'remix/component'
import { CardMini, GradeBadgeIcon, parseCardCode } from '../../../../ui/public/icons.tsx'
import { PokerTable } from '../../../../ui/public/poker/poker-table.tsx'
import { GRADE_META } from '../hands/grades.ts'
import type { TrainerSettings } from './settings/model.ts'
import type { TrainerTableState } from './table-state.ts'
import type { GtoSpotAction } from '../../../../data/public/gto-library-types.ts'
import { BIG_BLIND, sparringPot, type SparringAction, type SparringHand } from './sparring-hand.ts'
import type { OpponentStyle } from './sparring-opponent.ts'
import { simulationSeats, TrainerSimulationActions } from './simulation-controls.tsx'
import { practiceCopy } from '../copy.ts'

type TrainerStageHeaderProps = {
  activeTbl: TrainerTableState
  settings: TrainerSettings
  sessionTotal: number
  timeRemainingSec: number | null
  onOpenSettings: () => void
  trainerLive: boolean
  simulationStyle: OpponentStyle | null
  onOpenTableSettings: () => void
  onOpenStopDialog: () => void
  currentStudyHref: string
  onSettingsClick: () => void
}

export function TrainerStageHeader(handle: Handle<TrainerStageHeaderProps>) {
  return () => {
    const copy = practiceCopy(handle)
    const { text } = copy
    const {
      activeTbl,
      settings,
      sessionTotal,
      timeRemainingSec,
      onOpenSettings,
      trainerLive,
      simulationStyle,
      onOpenTableSettings,
      onOpenStopDialog,
      currentStudyHref,
      onSettingsClick,
    } = handle.props
    const simulated = activeTbl.simulation
    const seatCount = simulated?.seats.length ?? (trainerLive ? 2 : settings.seatCount)

    return (
      <div class="flex items-center justify-between flex-wrap gap-2">
        <div class="flex items-center gap-2 flex-wrap">
          {simulationStyle ? (
            <>
              <span class="rw-badge-new">{text('无限注德州', 'No-Limit Hold’em')}</span>
              <strong class="text-[13px] font-semibold">{text('模拟对手 ·', 'Simulated opponent ·')} {copy.opponent(simulationStyle)}</strong>
              {simulated ? <span class="text-[12px] text-text-secondary">{text('你在', 'You are in')} {simulated.seats[0].pos} · {simulated.seats[0].start / BIG_BLIND} BB</span> : null}
            </>
          ) : (
            <>
              <span class="rw-badge-new">{copy.format(activeTbl.format)} · {activeTbl.depth}bb</span>
              <strong class="text-[13px] font-semibold">
                {activeTbl.heroPos} ({activeTbl.heroRelPos}) {text('对阵', 'vs')} {activeTbl.villainPos} · {activeTbl.potType}
              </strong>
              <span class="rounded px-2 py-0.5 text-[10px] border border-white/10 bg-paper-elevation3 text-text-secondary">
                {activeTbl.sourceMode === 'precomputed' ? text('预计算 GTO 库', 'Offline GTO library') : text('浏览器 WebWorker CFR', 'Browser Web Worker CFR')}
              </span>
            </>
          )}
          {settings.sessionHandsLimit > 0 ? (
            <span class="text-[11px] text-primary-main tabular-nums">
              {text('进度', 'Progress')} {sessionTotal} / {settings.sessionHandsLimit} {text('手', 'hands')}
            </span>
          ) : null}
        </div>

        <div class="flex items-center gap-2 flex-wrap">
          <button type="button" data-tst="trainer-table-settings" class="rw-btn rw-btn-sm rw-btn-outline"
            mix={on('click', onOpenTableSettings)}>
            {text(`每桌 ${seatCount} 人`, `${seatCount} per table`)}
          </button>
          {/* Yellow RNG Dice Toggle & Roll */}
          {!simulationStyle && settings.showRngIcon ? (
            <button
              type="button"
              data-tst="trainer-rng-dice"
              aria-pressed={settings.rngMode !== 'off'}
              title={text('点击切换 RNG 模式并掷出 0-100 随机数', 'Toggle RNG mode and roll a number from 0 to 100')}
              class="inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-[12px] font-bold tabular-nums transition-colors"
              style={
                settings.rngMode !== 'off'
                  ? { background: 'rgba(255, 184, 0, 0.18)', borderColor: '#ffb800', color: '#ffb800' }
                  : { background: 'var(--palette-paper-elevation4)', borderColor: 'rgba(255,255,255,0.14)', color: 'var(--palette-text-secondary)' }
              }
              mix={on('click', onSettingsClick)}
            >
              <span aria-hidden="true">🎲</span>
              <span>{settings.rngMode === 'off' ? text('RNG 关', 'RNG Off') : `RNG ${activeTbl?.rngRoll ?? 50}`}</span>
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
            {text('所有设置', 'All settings')}
          </button>

          {trainerLive ? (
            <button
              type="button"
              data-tst="btn-stop-session"
              class="rw-btn rw-btn-sm rw-btn-secondary"
              mix={on('click', onOpenStopDialog)}
            >
              {text('结束本次练习', 'Stop session')}
            </button>
          ) : null}

          {!simulationStyle ? <a
            href={currentStudyHref}
            data-tst="btn-study-this-spot"
            title={text('快捷键 Shift+S', 'Shortcut Shift+S')}
            class="rw-btn rw-btn-sm rw-btn-outline"
          >
            {text('学习这个场景 (Shift+S)', 'Study this spot (Shift+S)')}
          </a> : null}
        </div>
      </div>
    )
  }
}

const PREVIEW_BOARD = ['Ts', '7h', '3s']

type TrainerTablesProps = {
  gridColsClass: 'grid-cols-1' | 'grid-cols-1 xl:grid-cols-2'
  tables: TrainerTableState[]
  activeTableIdx: number
  trainerLive: boolean
  settings: TrainerSettings
  startTrainingSession: () => Promise<void>
  submitFrequencyAction: (tIdx: number) => Promise<void>
  actionToneColor: (actions: readonly GtoSpotAction[], idx: number) => string
  submitTableAction: (tIdx: number, actionCode: string) => Promise<void>
  submitSimulationAction: (index: number, hand: SparringHand, turn: number, action: SparringAction) => void
  dealNewHandForTable: (tIdx: number) => Promise<void>
  repeatCurrentHand: (tIdx: number) => Promise<void>
  onActiveTableIdxClick: (tIdx: number) => void
  onFreqInputsInput: (tIdx: number, code: string, value: number) => void
}

export function TrainerTables(handle: Handle<TrainerTablesProps>) {
  return () => {
    const copy = practiceCopy(handle)
    const { text } = copy
    const {
      gridColsClass,
      tables,
      activeTableIdx,
      trainerLive,
      settings,
      startTrainingSession,
      submitFrequencyAction,
      actionToneColor,
      submitTableAction,
      submitSimulationAction,
      dealNewHandForTable,
      repeatCurrentHand,
      onActiveTableIdxClick,
      onFreqInputsInput,
    } = handle.props

    return (
      <div class={`grid ${gridColsClass} gap-3 flex-1`} data-tst="trainer-tables-grid">
        {tables.map((tbl, tIdx) => {
          const isFocused = tIdx === activeTableIdx
          const hand = tbl.simulation
          const actor = hand?.actor
          const potBb = hand
            ? (hand.result?.pots.reduce((total, pot) => total + pot.amount, 0) ?? sparringPot(hand)) / BIG_BLIND
            : tbl.potBb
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
                    {text('牌桌', 'Table')} #{tIdx + 1} · {hand ? text(`${hand.seats.length} 人桌`, `${hand.seats.length}-handed`) : `${tbl.heroPos} ${text('对阵', 'vs')} ${tbl.villainPos}`}
                  </strong>
                  <span>{copy.street(hand?.street ?? tbl.street)} · POT {potBb} BB</span>
                </div>
              ) : null}

              <PokerTable
                testId={`trainer-poker-table-${tIdx}`}
                label={text(`训练牌桌 ${tIdx + 1}`, `Training table ${tIdx + 1}`)}
                height={tables.length > 1 ? 230 : 380}
                showChipStacks={trainerLive}
                potBb={potBb}
                potSuffix={copy.street(hand?.street ?? tbl.street)}
                activeSeatPos={hand
                  ? actor != null && isFocused ? hand.seats[actor].pos : undefined
                  : trainerLive && isFocused && tbl.phase === 'awaiting_action' ? tbl.heroPos : undefined}
                boardCards={(hand?.board ?? (trainerLive ? tbl.boardCards : PREVIEW_BOARD)).map((code) => ({ code, ...parseCardCode(code) }))}
                boardCardStyle={hand || tables.length > 1 ? 'mini' : 'tall'}
                emptyBoard={hand ? copy.street('preflop') : text('翻前行动节点', 'Preflop decision')}
                seats={hand ? simulationSeats(hand, copy.locale) : [
                  {
                    pos: tbl.heroPos,
                    remainingBb: tbl.heroStackBb,
                    committedBb: trainerLive ? tbl.streetCommitted[tbl.heroPos] : undefined,
                    isHero: true,
                    details: trainerLive ? (
                      <span class="relative z-[1] mt-1 inline-flex gap-1" data-tst={`hero-cards-${tIdx}`}>
                        <CardMini {...parseCardCode(tbl.heroHole[0])} />
                        <CardMini {...parseCardCode(tbl.heroHole[1])} />
                      </span>
                    ) : null,
                  },
                  {
                    pos: tbl.villainPos,
                    remainingBb: tbl.villainStackBb,
                    committedBb: trainerLive ? tbl.streetCommitted[tbl.villainPos] : undefined,
                    isVillain: true,
                    details: trainerLive ? (
                      <span class="relative z-[1] mt-1 inline-flex gap-0.5">
                        {tbl.villainRevealed ? (
                          <>
                            <CardMini {...parseCardCode(tbl.villainHole[0])} />
                            <CardMini {...parseCardCode(tbl.villainHole[1])} />
                          </>
                        ) : (
                          <>
                            <span class="px-1.5 py-0.5 rounded bg-[#222] border border-white/15 text-[10px] text-text-secondary">?</span>
                            <span class="px-1.5 py-0.5 rounded bg-[#222] border border-white/15 text-[10px] text-text-secondary">?</span>
                          </>
                        )}
                      </span>
                    ) : null,
                  },
                ]}
              />

              {/* Table Action Strip / Idle Setup Strip */}
              {hand ? (
                <TrainerSimulationActions hand={hand} tableIndex={tIdx} onAction={submitSimulationAction} onNext={dealNewHandForTable} />
              ) : !trainerLive ? (
                <div class="rw-surface-2 p-3 flex items-center justify-between flex-wrap gap-2 mt-2">
                  <div class="flex items-center gap-2 flex-wrap text-[12px] text-text-secondary">
                    <span class="rounded bg-paper-elevation4 border border-white/10 px-2 py-1 text-text-primary font-medium">
                      {copy.pot(settings.preflopAction)}
                    </span>
                    <span class="rounded bg-paper-elevation4 border border-white/10 px-2 py-1 text-text-primary font-medium">
                      {settings.startSpot === 'preflop'
                        ? text('翻前开始', 'Start preflop')
                        : settings.startSpot === 'flop'
                          ? text('翻牌开始', 'Start on the flop')
                          : text('自定义场景', 'Custom spot')}
                    </span>
                    <span class="text-[11px]">{text('可在「所有设置」或练习预设中切换场景。', 'Choose a different spot in All settings or Drills.')}</span>
                  </div>

                  <button
                    type="button"
                    data-tst="btn-start-training"
                    class="rw-btn rw-btn-lg rw-btn-primary"
                    mix={on('click', () => {
                      void startTrainingSession()
                    })}
                  >
                    {text('开始训练', 'Start training')}
                  </button>
                </div>
              ) : tbl.phase === 'loading' ? (
                <div class="py-4 text-center text-[13px] text-text-secondary">
                  {text('正在加载 GTO 节点或运行浏览器 CFR…', 'Loading the GTO node or running CFR in your browser…')}
                </div>
              ) : tbl.phase === 'awaiting_action' ? (
                settings.inputMode === 'frequency' ? (
                  <div class="flex flex-col gap-2 pt-2">
                    <div class="grid grid-cols-2 sm:grid-cols-4 gap-2">
                      {actions.map((act) => (
                        <label key={act.code} class="rw-surface-2 p-2 flex flex-col gap-1 text-[11px]">
                          <div class="flex justify-between">
                            <span class="font-semibold">{copy.action(act.label)}</span>
                            <span class="text-primary-main tabular-nums">{tbl.freqInputs[act.code] ?? 0}%</span>
                          </div>
                          <input
                            type="range"
                            min="0"
                            max="100"
                            step="5"
                            value={String(tbl.freqInputs[act.code] ?? 0)}
                            mix={on('input', (e) => onFreqInputsInput(tIdx, act.code, Number(e.currentTarget.value)))}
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
                      {text('提交频率', 'Submit frequencies')}
                    </button>
                  </div>
                ) : (
                  <div class="flex flex-wrap justify-center gap-2 pt-2" role="group" aria-label={text(`牌桌 ${tIdx + 1} 行动按钮`, `Table ${tIdx + 1} actions`)}>
                    {actions.map((act, aIdx) => (
                      <button
                        key={act.code}
                        type="button"
                        data-tst={`trainer-action-${act.code}`}
                        class="rw-btn rw-btn-lg min-w-[116px] flex items-center justify-center gap-2 text-white shadow"
                        style={{ background: actionToneColor(actions, aIdx) }}
                        mix={on('click', () => {
                          void submitTableAction(tIdx, act.code)
                        })}
                      >
                        <span>{copy.action(act.label)}</span>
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
                          <strong style={{ color: GRADE_META[decision.grade].textHex }}>{copy.grade(decision.grade)}</strong>
                          <span>GTO {decision.gtoScore}%</span>
                          <span class="text-text-secondary">
                            {text('EV 损失', 'EV loss')} {decision.evLossBb.toFixed(2)} bb ({decision.evLossPotPct.toFixed(1)}%)
                          </span>
                        </div>
                        <span class="text-text-secondary">
                          {decision.rngTargetLabel ? `🎲 ${text('本手目标', 'Target')}: ${copy.action(decision.rngTargetLabel)} · ` : ''}{text('最优解', 'Best action')}: {copy.action(decision.bestLabel)} ({decision.bestFreqPct}%)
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
                      {text('下一手牌 (E)', 'Next hand (E)')}
                    </button>
                    <button
                      type="button"
                      data-tst={`btn-repeat-hand-${tIdx}`}
                      class="rw-btn rw-btn-md rw-btn-outline"
                      mix={on('click', () => {
                        void repeatCurrentHand(tIdx)
                      })}
                    >
                      {text('重玩此手 (R)', 'Repeat hand (R)')}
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
