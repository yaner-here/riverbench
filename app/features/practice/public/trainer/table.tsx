import { isCompleteFrequencyMix } from '../../../../data/public/practice-records.ts'
import { on } from 'remix/component'
import type { Handle } from 'remix/component'
import { GradeBadgeIcon, parseCardCode } from '../../../../ui/public/icons.tsx'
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
  onOpenSettings: () => void
  trainerLive: boolean
  simulationStyle: OpponentStyle | null
  onOpenTableSettings: () => void
  onOpenStopDialog: () => void
  currentStudyHref?: string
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
      onOpenSettings,
      trainerLive,
      simulationStyle,
      onOpenTableSettings,
      onOpenStopDialog,
      currentStudyHref,
      onSettingsClick,
    } = handle.props
    const simulated = activeTbl.simulation
    const seatCount = simulated?.seats.length ?? (activeTbl.holdings ? Object.keys(activeTbl.holdings).length : settings.seatCount)

    return (
      <div class="flex items-center justify-between flex-wrap gap-2">
        <div class="flex items-center gap-2 flex-wrap">
          {simulationStyle ? (
            <>
              <span class="rw-badge-new">{text('无限注德州', 'No-Limit Hold’em')}</span>
              <strong class="text-[13px] font-semibold">{text('模拟对手 ·', 'Simulated opponent ·')} {copy.opponent(simulationStyle)}</strong>
              {simulated ? <span class="text-[12px] text-text-secondary">{text('你在', 'You are in')} {simulated.seats[0].pos} · {simulated.seats[0].start / BIG_BLIND} BB</span> : null}
            </>
          ) : activeTbl.spot ? (
            <>
              <span class="rw-badge-new">{copy.format(activeTbl.format)} · {activeTbl.depth}bb</span>
              <strong class="text-[13px] font-semibold">
                {activeTbl.heroPos} ({activeTbl.heroRelPos}) {text('对阵', 'vs')} {activeTbl.villainPos} · {activeTbl.potType}
              </strong>
              <span class="rounded px-2 py-0.5 text-[10px] border border-white/10 bg-paper-elevation3 text-text-secondary">
                {activeTbl.sourceMode === 'precomputed' ? text('预计算 GTO 库', 'Offline GTO library') : text('浏览器 WebWorker CFR', 'Browser Web Worker CFR')}
              </span>
            </>
          ) : <strong>{text('训练牌桌', 'Practice table')}</strong>}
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

          {currentStudyHref && !simulationStyle ? <a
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

type TrainerTablesProps = {
  gridColsClass: 'grid-cols-1' | 'grid-cols-1 xl:grid-cols-2'
  tables: TrainerTableState[]
  activeTableIdx: number
  trainerLive: boolean
  settings: TrainerSettings
  startTrainingSession: (mode: 'gto' | 'simulation') => Promise<void>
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
          const hasDeal = Boolean(hand || tbl.spot)
          const callBb = Math.min(tbl.facingBetBb ?? 0, tbl.heroStackBb)
          const heroCap = (tbl.streetCommitted[tbl.heroPos] ?? 0) + callBb
          const excess = Object.values(tbl.streetCommitted).reduce((sum, paid) => sum + Math.max(0, paid - heroCap), 0)
          const odds = callBb > 0 ? (100 * callBb / (potBb - excess + callBb)).toFixed(1) : ''
          const actionLabel = (action: GtoSpotAction) => action.kind === 'call' && callBb > 0
            ? `${copy.action('Call')} ${callBb} BB` : copy.action(action.label)
          const total = Object.values(tbl.freqInputs).reduce((sum, p) => sum + p, 0)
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

              {hasDeal ? <PokerTable
                testId={`trainer-poker-table-${tIdx}`}
                label={text(`训练牌桌 ${tIdx + 1}`, `Training table ${tIdx + 1}`)}
                height={tables.length > 1 ? 300 : 380}
                showChipStacks={trainerLive}
                potBb={potBb}
                potSuffix={copy.street(hand?.street ?? tbl.street)}
                activeSeatPos={hand
                  ? actor != null && isFocused ? hand.seats[actor].pos : undefined
                  : trainerLive && isFocused && tbl.phase === 'awaiting_action' ? tbl.heroPos : undefined}
                boardCards={(hand?.board ?? tbl.boardCards).map((code) => ({ code, ...parseCardCode(code) }))}
                emptyBoard={hand ? copy.street('preflop') : text('翻前行动节点', 'Preflop decision')}
                seats={hand ? simulationSeats(hand, copy.locale) : trainerLive && tbl.holdings ? Object.entries(tbl.holdings).map(([pos, hole]) => ({
                  pos, remainingBb: tbl.stacks?.[pos] ?? Number(tbl.depth), committedBb: tbl.streetCommitted[pos],
                  isHero: pos === tbl.heroPos, isVillain: pos !== tbl.heroPos, isFolded: tbl.folded?.includes(pos),
                  holeCards: pos === tbl.heroPos || (tbl.villainRevealed && !tbl.folded?.includes(pos))
                    ? hole.map(code => ({ code, ...parseCardCode(code) })) : hole.map(() => null),
                  holeCardsTestId: pos === tbl.heroPos ? `hero-cards-${tIdx}` : undefined,
                })) : [
                  {
                    pos: tbl.heroPos,
                    remainingBb: tbl.heroStackBb,
                    committedBb: trainerLive ? tbl.streetCommitted[tbl.heroPos] : undefined,
                    isHero: true,
                    holeCards: trainerLive ? tbl.heroHole.map((code) => ({ code, ...parseCardCode(code) })) : undefined,
                    holeCardsTestId: `hero-cards-${tIdx}`,
                  },
                  {
                    pos: tbl.villainPos,
                    remainingBb: tbl.villainStackBb,
                    committedBb: trainerLive ? tbl.streetCommitted[tbl.villainPos] : undefined,
                    isVillain: true,
                    holeCards: !trainerLive ? undefined : tbl.villainRevealed
                      ? tbl.villainHole.map((code) => ({ code, ...parseCardCode(code) }))
                      : [null, null],
                  },
                ]}
              /> : null}

              {/* Table Action Strip / Idle Setup Strip */}
              {hand ? (
                <TrainerSimulationActions hand={hand} tableIndex={tIdx} onAction={submitSimulationAction} onNext={dealNewHandForTable} />
              ) : !trainerLive ? (
                <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div class="rw-surface-2 p-4 flex flex-col gap-2">
                    <h2 class="font-semibold">{text('GTO 决策训练', 'GTO decision training')}</h2>
                    <span class="text-[12px] text-text-secondary">{copy.pot(settings.preflopAction)} · {copy.street(settings.startSpot === 'preflop' ? 'preflop' : settings.street)}</span>
                    <button type="button" data-tst="btn-start-training" class="rw-btn rw-btn-md rw-btn-primary self-start"
                      mix={on('click', () => { void startTrainingSession('gto') })}>
                      {text('开始作答', 'Practice decisions')}
                    </button>
                  </div>
                  {!/^PLO/i.test(settings.gametype) ? <div class="rw-surface-2 p-4 flex flex-col gap-2">
                    <h2 class="font-semibold">{text('人机整手对战', 'Play against bots')}</h2>
                    <span class="text-[12px] text-text-secondary">{text('从翻前开始，按每手盈亏结算。', 'Play from preflop and track your result in BB.')}</span>
                    <button type="button" data-tst="btn-start-simulation" class="rw-btn rw-btn-md rw-btn-outline self-start"
                      mix={on('click', () => { void startTrainingSession('simulation') })}>
                      {text('开始对战', 'Play a hand')}
                    </button>
                  </div> : null}
                </div>
              ) : tbl.phase === 'loading' ? (
                <div class="py-4 text-center text-[13px] text-text-secondary">
                  {text('正在加载 GTO 节点或运行浏览器 CFR…', 'Loading the GTO node or running CFR in your browser…')}
                </div>
              ) : tbl.phase === 'awaiting_action' ? (
                <>
                  {callBb > 0 ? <div class="text-center text-[13px] tabular-nums" data-tst="trainer-call-price">
                    {tbl.heroPos} · {text('底池', 'Pot')} {potBb} BB · {text('跟注', 'Call')} {callBb} BB
                    {settings.showHints ? ` · ${text('跟注所需权益', 'Equity needed to call')} ${odds}%` : ''}
                  </div> : null}
                  {settings.inputMode === 'frequency' ? (
                    <div class="flex flex-col gap-2 pt-2">
                      <div class="grid grid-cols-2 sm:grid-cols-4 gap-2">
                        {actions.map((act) => (
                          <label key={act.code} class="rw-surface-2 p-2 flex flex-col gap-1 text-[11px]">
                            <div class="flex justify-between">
                              <span class="font-semibold">{actionLabel(act)}</span>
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
                      <span aria-live="polite" class="text-[12px] text-text-secondary">
                        {total === 100 ? text('合计 100%', 'Total 100%') : total < 100
                          ? text(`还差 ${100 - total}%`, `${100 - total}% remaining`)
                          : text(`超出 ${total - 100}%`, `${total - 100}% over`)}
                      </span>
                      <button
                        type="button"
                        disabled={!isCompleteFrequencyMix(tbl.freqInputs, actions.map(a => a.code))}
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
                          <span>{actionLabel(act)}</span>
                          {isFocused && aIdx < 4 ? (
                            <kbd class="rounded bg-black/30 px-1.5 py-0.5 text-[10px] font-mono">{aIdx + 1}</kbd>
                          ) : null}
                        </button>
                      ))}
                    </div>
                  )}
                </>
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
