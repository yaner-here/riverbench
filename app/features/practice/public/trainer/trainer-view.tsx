import { advanceTablePlay } from './engine/table-play.ts'
import { dealTableHoldings } from './engine/table-deal.ts'
import { advanceGtoSolution } from '../../../../data/public/gto-solver.ts'

import type { Handle, Dispatched } from 'remix/component'

import { routes } from '../../../../routes.ts'
import { closeTopLayerDialog, isImeComposing } from '../../../../ui/public/dialog-utils.ts'
import { WorkbenchIcon } from '../../../../ui/public/icons.tsx'
import { analyzePreflopActions, holdemActorRole, simulateHandProgression, type HandProgressionState } from '../../../../data/public/hand-progression.ts'
import type { PracticeDecisionInput, PracticeHandWrite } from '../../../../data/public/practice-records.ts'

import {
  apiCreateSession,
  apiGetPracticeTotals,
  apiListDrills,
  apiListGameModes,
  apiPatchSession,
  apiRecordPracticeHand,
} from '../api.ts'
import { PracticeDrillsSidebar } from '../drills/drills-view.tsx'
import { TrainerSettingsModal, type TrainerSettingsTab } from './settings/settings-panel.tsx'
import { buildSolutionsUrl, parseTrainerUrlParams, type TrainerUrlInit } from './links.ts'
import {
  DEFAULT_TRAINER_SETTINGS,
  parseTrainerDrillConfig,
  readTrainerTableSetup,
  trainerSimulationStyle,
  trainerStartingDepthBb,
  type TrainerSettings,
} from './settings/model.ts'
import type { TrainerActionTrailStep, TrainerTableState } from './table-state.ts'
import type {
  GtoGameModeItem,
  PracticeDrillItem,
  PracticeStatsOverview,
  PracticeSub,
  SessionTelemetryHand,
} from '../types.ts'
import {
  applyTrainerWager,
  createIdleTable,
  dealHeroHand,
  dealPracticeBoard,
  dealRandomCardExcluding,
  dealVillainHand,
  evaluateShowdownWinner,
  fetchMatchingFlopReports,
  getTrainerInputRanges,
  gradeFrequencyInput,
  gradeTrainerDecision,
  lookupHandStrategy,
  pickSpotBlueprint,
  replayTrainerPostflopAction,
  replayTrainerPreflopAction,
  resolveRngTargetAction,
  resolveTrainerSpotSolution,
  rollRngDice,
  sampleSpotActionForHand,
  type SpotBlueprint,
} from './engine.ts'
import { TrainerStageHeader, TrainerTables } from './table.tsx'
import { TrainerInspector } from './inspector.tsx'
import { TrainerStopDialog } from './stop-dialog.tsx'
import type { GtoSpotAction } from '../../../../data/public/gto-library-types.ts'
import { BIG_BLIND, dealSparringHand, playSparringAction, sparringOptions, type SparringAction, type SparringHand } from './sparring-hand.ts'
import { chooseSparringAction, type OpponentStyle } from './sparring-opponent.ts'
import { TrainerSimulationHistory } from './simulation-controls.tsx'
import { practiceCopy } from '../copy.ts'

const MIXED_STACK_RATIOS = [1, 0.18, 0.40, 0.60, 0.25, 1]

type SimulationSession = {
  style: OpponentStyle
  stacks: number[]
  limit: number
  dealt: number
  completed: number
  profit: number
}

function actionToneColor(actions: readonly GtoSpotAction[], idx: number): string {
  const { kind } = actions[idx]!
  if (kind === 'fold') return 'var(--clr-F)'
  if (kind === 'check') return 'var(--clr-X)'
  if (kind === 'call') return 'var(--clr-C)'
  if (kind === 'allin') return 'var(--clr-R4)'
  const smallerSizes = actions.slice(0, idx).filter((action) => action.kind === 'bet' || action.kind === 'raise').length
  return `var(--clr-R${Math.min(4, smallerSizes + 1)})`
}

interface TrainerDeal {
  holdings?: Record<string, string[]>
  blueprint: SpotBlueprint
  board: string[]
  hero: string[]
  villain: string[]
}

type PracticeHandResult = NonNullable<PracticeHandWrite['result']>

interface PendingHandWrite {
  input: Omit<PracticeHandWrite, 'sessionId'>
  inFlight?: Promise<void>
}

function applyRecordedAction(
  table: TrainerTableState,
  actor: string,
  action: Pick<GtoSpotAction, 'kind' | 'label' | 'code'>,
  addedBb: number,
  committed?: Record<string, number>,
  code = action.code,
): TrainerActionTrailStep {
  const potBb = table.potBb
  const wagerToBeat = Math.max(0, ...Object.values(table.streetCommitted))
  applyTrainerWager(table, actor, addedBb, committed)
  if (table.stacks) table.stacks = { ...table.stacks, [actor]: actor === table.heroPos ? table.heroStackBb : table.villainStackBb }
  const paid = table.streetCommitted[actor] ?? 0
  const actualAddedBb = Number((table.potBb - potBb).toFixed(2))
  return {
    street: table.street, actor, label: action.label, code, potBb, isHero: actor === table.heroPos,
    addedBb: actualAddedBb, potAfterBb: table.potBb,
    ...(actualAddedBb > 0 && (action.kind === 'raise' || action.kind === 'allin') && paid > wagerToBeat ? { raiseToBb: paid } : {}),
  }
}

function applyHeroAction(tbl: TrainerTableState, action: GtoSpotAction) {
  const prevFacing = tbl.facingBetBb || 0
  const heroPreflop = action.kind === 'fold' ? undefined : replayTrainerPreflopAction(tbl, tbl.heroPos, action.code)
  const heroPostflop = tbl.street === 'preflop' || action.kind === 'fold' ? undefined
    : replayTrainerPostflopAction(tbl, tbl.heroPos, tbl.heroStackBb, action)
  const heroReplay = heroPreflop ?? heroPostflop
  const heroPaid = tbl.streetCommitted[tbl.heroPos] ?? 0
  const isAgg = action.kind === 'bet' || action.kind === 'raise' || action.kind === 'allin'
  const heroPutIn = heroReplay?.addedBb ?? (action.kind === 'call'
    ? Math.min(tbl.heroStackBb, Number(action.sizeBb ?? prevFacing))
    : isAgg
      ? Math.max(0, Math.min(tbl.heroStackBb, (action.sizeBb ?? (action.kind === 'allin' ? heroPaid + tbl.heroStackBb : 0)) - heroPaid))
      : 0)
  const step = applyRecordedAction(tbl, tbl.heroPos, action, heroPutIn, heroReplay?.committed, heroPostflop?.code)
  return { step, prevFacing, heroPreflop, heroPostflop, heroPutIn }
}

function startingTrail(progression: HandProgressionState, blueprint: SpotBlueprint, heroPos: string): TrainerActionTrailStep[] {
  const modelStart = analyzePreflopActions('', progression.preflop.seats.length, Number(blueprint.depth), blueprint.gametype)
  let potBb = modelStart.potBb
  let wagerToBeat = modelStart.highestBet
  const trail: TrainerActionTrailStep[] = []
  const add = (
    street: TrainerTableState['street'], actor: string, code: string, kind: GtoSpotAction['kind'],
    potAfterBb: number, streetPaidBb: number, highestBetAfterBb: number,
  ) => {
    const addedBb = Number((potAfterBb - potBb).toFixed(2))
    const label =
      kind === 'fold' ? 'Fold'
      : kind === 'check' ? 'Check'
      : kind === 'call' ? 'Call'
      : kind === 'allin' ? 'All-in'
      : kind === 'raise' ? `Raise ${streetPaidBb}`
      : `Bet ${addedBb}`
    trail.push({
      street, actor, code, label, potBb, potAfterBb, addedBb, isHero: actor === heroPos,
      ...((kind === 'raise' || kind === 'allin') && streetPaidBb > wagerToBeat ? { raiseToBb: streetPaidBb } : {}),
    })
    potBb = potAfterBb
    wagerToBeat = highestBetAfterBb
  }
  for (const step of progression.preflop.steps) {
    add('preflop', step.pos, step.code, step.kind, step.potBb, step.committedAfter, step.highestBetAfter)
  }
  if (progression.street !== 'preflop') {
    for (const street of ['flop', 'turn', 'river'] as const) {
      wagerToBeat = 0
      for (const step of progression[street].steps) {
        potBb = step.potBeforeBb
        add(street, step.pos, step.code, step.kind, step.potAfterBb, step.committedAfterBb, step.highestBetAfterBb)
      }
      if (street === progression.street) break
    }
  }
  return trail
}

function dealFromLink(link: TrainerUrlInit): Partial<TrainerDeal> {
  const board = link.boardStr.match(/../g) ?? []
  const hole = link.heroCardsStr.match(/../g) ?? []
  return {
    board: board.length || link.patch.customHistorySpot !== undefined ? board : undefined,
    hero: hole.length ? hole : undefined,
  }
}

export function PracticeTrainerView(handle: Handle<{
  initialQuery?: string
  onNavigate?: (sub: PracticeSub, query?: string, sessionId?: string) => void
}>) {
  const text = (zh: string, en: string) => practiceCopy(handle).text(zh, en)
  let settings: TrainerSettings = { ...DEFAULT_TRAINER_SETTINGS, specificBoard: ['', '', '', '', ''], manualHands: [] }
  let settingsTab: TrainerSettingsTab = 'game'
  let settingsDialog: HTMLDialogElement | undefined
  let stopDialog: HTMLDialogElement | undefined

  let gameModes: GtoGameModeItem[] = []
  let activeDrill: PracticeDrillItem | null = null

  let trainerLive = false
  let simulationSession: SimulationSession | null = null
  let tables: TrainerTableState[] = [createIdleTable(0, settings)]
  let activeTableIdx = 0
  let rightTab: 'strategy' | 'range' | 'history' | 'stats' = 'strategy'

  let sessionHands: SessionTelemetryHand[] = []
  const playedHandKeys = new Set<string>()
  let activeSessionId: string | null = null
  let activeSessionWriteKey: string | null = null
  let activeSessionPromise: Promise<string> | null = null
  let sessionEpoch = 0
  const pendingHandWrites = new Map<string, PendingHandWrite>()
  let overallTotals: PracticeStatsOverview | null = null
  let streakCount = 0
  let bestStreak = 0
  let totalHandsDealt = 0
  const actionTimers = new Map<number, ReturnType<typeof setTimeout>>()
  const autoNextTimers = new Map<number, ReturnType<typeof setTimeout>>()
  const timeBankDeadlines = new Map<number, number>()
  const tableDealSeq = new Map<number, number>()
  const tableStarts = new Map<number, TrainerDeal>()
  let timeBankInterval: ReturnType<typeof setInterval> | undefined
  let statusBanner = ''
  let savingSession = false
  let saveError = ''
  let lastQueryApplied = ''
  let initializedBrowser = false

  const refreshOverallTotals = async () => {
    try {
      const res = await apiGetPracticeTotals('any')
      if (handle.signal.aborted) return
      overallTotals = res
    } catch {
      // ignore transient error
    }
  }

  const ensureActiveSession = async (formatHint: string): Promise<string> => {
    if (activeSessionId) return activeSessionId
    if (activeSessionPromise) return activeSessionPromise
    const epochAtStart = sessionEpoch
    const writeKey = activeSessionWriteKey ??= crypto.randomUUID()
    activeSessionPromise = (async () => {
      try {
        const created = await apiCreateSession({
          writeKey,
          drillId: activeDrill?.id ?? null,
          name: activeDrill ? activeDrill.name : `${settings.preflopAction} · ${settings.depth}bb Session`,
          format: formatHint || tables[0]?.format || 'Cash',
          handsCount: 0,
          movesCount: 0,
          mistakesCount: 0,
          gtoScoreAvg: 0,
          evLossTotal: 0,
          evLossAvg: 0,
          freqDiffAvg: 0,
          starred: false,
          gradingCounts: { best: 0, correct: 0, inaccuracy: 0, mistake: 0, blunder: 0 },
        })
        if (!created.id || epochAtStart !== sessionEpoch) throw new Error(text('无法创建练习对局集。', 'Could not create the practice session.'))
        activeSessionId = created.id
        return created.id
      } finally {
        if (sessionEpoch === epochAtStart) activeSessionPromise = null
      }
    })()
    return activeSessionPromise
  }

  const persistHandWrite = (key: string, write: PendingHandWrite): Promise<void> => {
    write.inFlight ??= (async () => {
      const sid = await ensureActiveSession(write.input.format)
      const saved = await apiRecordPracticeHand({ ...write.input, sessionId: sid })
      const decisionWriteKey = write.input.decision?.writeKey
      const { decisionId } = saved
      const hasDecisionId = typeof decisionId === 'number' && Number.isSafeInteger(decisionId) && decisionId > 0
      if (!Number.isSafeInteger(saved.id) || saved.id <= 0 || saved.writeKey !== write.input.writeKey ||
          saved.decisionWriteKey !== decisionWriteKey || Boolean(decisionWriteKey) !== hasDecisionId) {
        throw new Error(text('手牌写入未获确认。', 'Saving the hand could not be confirmed.'))
      }
      pendingHandWrites.delete(key)
      if (write.input.decision) await refreshOverallTotals()
      if (!handle.signal.aborted) {
        window.dispatchEvent(new CustomEvent('rwb:practice-updated', { detail: { sessionId: sid } }))
        void handle.update()
      }
    })().finally(() => {
      write.inFlight = undefined
    })
    return write.inFlight
  }

  const savePendingHandWrites = async () => {
    const attempts = await Promise.allSettled(Array.from(pendingHandWrites, ([key, write]) => persistHandWrite(key, write)))
    const failure = attempts.find((result) => result.status === 'rejected')
    if (failure) throw failure.reason
  }

  const queueHandWrite = (
    tbl: TrainerTableState,
    status: PracticeHandWrite['status'],
    result?: PracticeHandResult,
    decision?: PracticeDecisionInput,
  ) => {
    tbl.recordStatus = status
    const revision = ++tbl.recordRevision
    const key = `${tbl.handWriteKey}/${revision}`
    const write: PendingHandWrite = {
      input: {
        writeKey: tbl.handWriteKey, format: tbl.format || 'Cash', potType: tbl.potType, heroPos: tbl.heroPos,
        holeCards: tbl.heroHole.join(''), board: tbl.boardCards.join(''), revision, status, result, decision,
        actions: tbl.trail.map(({ grade: _grade, evLossBb: _evLossBb, ...step }) => step),
      },
    }
    pendingHandWrites.set(key, write)
    void persistHandWrite(key, write).catch((err) => {
      if (!handle.signal.aborted) {
        statusBanner = err instanceof Error
          ? text(`手牌保存失败：${err.message}`, `Could not save hand: ${err.message}`)
          : text('手牌保存失败', 'Could not save the hand')
        void handle.update()
      }
    })
  }

  const clearTableTimers = (tIdx: number) => {
    timeBankDeadlines.delete(tIdx)
    const aTimer = actionTimers.get(tIdx)
    if (aTimer !== undefined) {
      clearTimeout(aTimer)
      actionTimers.delete(tIdx)
    }
    const nTimer = autoNextTimers.get(tIdx)
    if (nTimer !== undefined) {
      clearTimeout(nTimer)
      autoNextTimers.delete(tIdx)
    }
  }

  const stopTimers = () => {
    for (const t of actionTimers.values()) clearTimeout(t)
    for (const t of autoNextTimers.values()) clearTimeout(t)
    actionTimers.clear()
    autoNextTimers.clear()
    timeBankDeadlines.clear()
    clearInterval(timeBankInterval)
    timeBankInterval = undefined
  }

  const nextTableDeal = (index: number) => {
    clearTableTimers(index)
    const dealSeq = (tableDealSeq.get(index) ?? 0) + 1
    tableDealSeq.set(index, dealSeq)
    return dealSeq
  }

  const archiveInterruptedHand = (table?: TrainerTableState) => {
    if (!table || table.recordStatus !== 'in_progress' || !playedHandKeys.has(table.handWriteKey)) return
    table.phase = 'hand_complete'
    table.settlementNote = text('已保留训练中止前的行动', 'Actions before the interruption were kept')
    queueHandWrite(table, 'partial')
  }

  const archiveInterruptedHands = () => {
    for (const table of tables) {
      nextTableDeal(table.tableIndex)
      archiveInterruptedHand(table)
    }
  }

  const timeRemainingForActive = () => {
    const deadline = timeBankDeadlines.get(activeTableIdx)
    return deadline === undefined || settings.timeBank === 'off'
      ? null
      : Math.max(0, Math.ceil((deadline - performance.now()) / 1000))
  }

  const startTimeBankForTable = (tIdx: number) => {
    if (!trainerLive || settings.timeBank === 'off') return
    const now = performance.now()
    timeBankDeadlines.set(tIdx, now + Number.parseInt(settings.timeBank, 10) * 1000)
    if (timeBankInterval !== undefined) return
    let lastTick = now
    let displayedTime = timeRemainingForActive()
    timeBankInterval = setInterval(() => {
      const now = performance.now()
      const elapsed = now - lastTick
      lastTick = now
      if (settings.timeBank === 'off') timeBankDeadlines.clear()
      const paused = settingsDialog?.open || stopDialog?.open || savingSession
      for (const [index, deadline] of timeBankDeadlines) {
        if (paused) {
          timeBankDeadlines.set(index, deadline + elapsed)
          continue
        }
        if (deadline > now) continue
        timeBankDeadlines.delete(index)
        const table = tables[index]
        const hand = table?.simulation
        if (hand?.actor === 0) {
          const options = sparringOptions(hand)
          if (options) submitSimulationAction(index, hand, hand.history.length, { kind: options.call ? 'fold' : 'check' })
          continue
        }
        const firstAction = table?.spot?.actions[0]
        if (table?.phase !== 'awaiting_action' || !firstAction) continue
        if (settings.inputMode === 'frequency') void submitFrequencyAction(index)
        else void submitTableAction(index, firstAction.code)
      }
      if (timeBankDeadlines.size === 0) {
        clearInterval(timeBankInterval)
        timeBankInterval = undefined
      }
      const remaining = timeRemainingForActive()
      if (remaining !== displayedTime) {
        displayedTime = remaining
        void handle.update()
      }
    }, 100)
  }

  const beginTableDecision = (table: TrainerTableState) => {
    const actions = table.spot?.actions ?? []
    const hand = table.spot && lookupHandStrategy(table.spot, table.heroHole)
    if (hand && (hand.source === 'unavailable' || !actions.every(a => Number.isFinite(hand.actionEvs[a.code])))) {
      table.phase = 'hand_complete'
      table.error = text('当前底牌缺少可用的策略数据，无法评分。', 'There is no strategy data for these hole cards, so this decision cannot be scored.')
      return
    }
    table.freqInputs = Object.fromEntries(actions.map((action, i) => [action.code, i === 0 ? 100 : 0]))
    if (actions.length > 0) startTimeBankForTable(table.tableIndex)
  }

  const invalidateTable = (index: number) => {
    archiveInterruptedHand(tables[index])
    nextTableDeal(index)
    tableStarts.delete(index)
  }

  const syncTablesCount = () => {
    const target = settings.tablesCount
    while (tables.length < target) {
      tables.push(createIdleTable(tables.length, settings))
    }
    if (tables.length > target) {
      for (let index = target; index < tables.length; index++) invalidateTable(index)
      tables = tables.slice(0, target)
    }
    if (activeTableIdx >= target) activeTableIdx = 0
  }

  const handLimitReached = () => settings.sessionHandsLimit > 0 && playedHandKeys.size >= settings.sessionHandsLimit

  const showHandLimitIfDone = () => {
    if (!handLimitReached() || tables.some((table) => playedHandKeys.has(table.handWriteKey) && table.phase !== 'hand_complete')) return
    statusBanner = text(`已达成 ${settings.sessionHandsLimit} 手训练目标。请结束并保存对局集。`, `You reached the ${settings.sessionHandsLimit}-hand goal. Stop and save your session.`)
    if (!stopDialog?.open) stopDialog?.showModal()
  }

  const updateSimulationTable = (table: TrainerTableState, hand: SparringHand, session: SimulationSession) => {
    const index = table.tableIndex
    table.street = hand.street
    table.phase = hand.result ? 'hand_complete' : hand.actor === 0 ? 'awaiting_action' : 'after_action'
    if (hand.result) {
      session.completed++
      session.profit += hand.seats[0].stack - hand.seats[0].start
      if (session.limit > 0 && session.completed >= session.limit) {
        statusBanner = text(`已达成 ${session.limit} 手训练目标。`, `You reached the ${session.limit}-hand goal.`)
        if (!stopDialog?.open) stopDialog?.showModal()
      } else if ((!session.limit || session.dealt < session.limit) && settings.autoNextHand !== 'off') {
        const timer = setTimeout(() => {
          autoNextTimers.delete(index)
          if (simulationSession === session && tables[index]?.simulation === hand) dealSimulationTable(index)
        }, settings.autoNextHand === 'instant' ? 250 : 3000)
        autoNextTimers.set(index, timer)
      }
    } else if (hand.actor === 0) {
      startTimeBankForTable(index)
    } else {
      const delay = settings.gameSpeed === 'instant' ? 60 : settings.gameSpeed === 'fast' ? 150 : 300
      const scheduleOpponent = () => {
        actionTimers.set(index, setTimeout(() => {
          actionTimers.delete(index)
          if (handle.signal.aborted || simulationSession !== session || tables[index]?.simulation !== hand) return
          if (settingsDialog?.open || stopDialog?.open || savingSession) {
            scheduleOpponent()
            return
          }
          const actor = hand.actor
          const action = chooseSparringAction(hand, session.style)
          if (actor !== null && action && playSparringAction(hand, actor, action)) updateSimulationTable(table, hand, session)
        }, delay))
      }
      scheduleOpponent()
    }
    void handle.update()
  }

  const dealSimulationTable = (index: number) => {
    const session = simulationSession
    const table = tables[index]
    const previous = table?.simulation
    if (handle.signal.aborted || !session || !table || savingSession || stopDialog?.open ||
      (previous && !previous.result) || (session.limit > 0 && session.dealt >= session.limit)) return
    invalidateTable(index)
    const button = previous ? (previous.button + 1) % session.stacks.length : 0
    const hand = dealSparringHand(session.stacks, button)
    const next = createIdleTable(index, settings)
    next.simulation = hand
    tables[index] = next
    session.dealt++
    updateSimulationTable(next, hand, session)
  }

  const submitSimulationAction = (index: number, hand: SparringHand, turn: number, action: SparringAction) => {
    const table = tables[index]
    const session = simulationSession
    if (!session || !table || table.simulation !== hand || hand.history.length !== turn ||
      savingSession || settingsDialog?.open || stopDialog?.open) return
    if (!playSparringAction(hand, 0, action)) return
    clearTableTimers(index)
    updateSimulationTable(table, hand, session)
  }

  const customRangeOverrides = () => ({ heroRange: settings.customHeroRange, villainRange: settings.customVillainRange })

  const dealNewHandForTable = async (
    tIdx: number,
    fixed: Partial<TrainerDeal> = {},
  ) => {
    if (simulationSession) {
      dealSimulationTable(tIdx)
      return
    }
    const tbl = tables[tIdx]
    if (!tbl || savingSession || handLimitReached()) return
    archiveInterruptedHand(tbl)
    const dealSeq = nextTableDeal(tIdx)
    tbl.phase = 'loading'
    tbl.error = ''
    tbl.lastDecision = null
    tbl.spot = null
    tbl.settlementNote = ''
    tbl.villainRevealed = false
    void handle.update()

    try {
      const bp = fixed.blueprint ?? pickSpotBlueprint(settings, gameModes)
      const reports = !fixed.board && settings.startSpot !== 'preflop' ? await fetchMatchingFlopReports(bp, settings) : []
      if (handle.signal.aborted || tableDealSeq.get(tIdx) !== dealSeq) return
      const boardCards = fixed.board?.slice() ?? dealPracticeBoard(settings, reports)
      const boardStr = boardCards.join('')
      const street: TrainerTableState['street'] =
        boardCards.length >= 5 ? 'river' : boardCards.length === 4 ? 'turn' : boardCards.length === 3 ? 'flop' : 'preflop'
      const stackBb = Number(bp.depth) || settings.customStackBb || 100
      const manualHeadsUp = settings.startSpot === 'custom' && settings.customHistorySpot === null && !/^PLO/i.test(bp.gametype) && settings.seatCount === 2
      const replay = manualHeadsUp ? undefined : simulateHandProgression({
        ...bp, board: boardStr, fallbackPotBb: bp.potBb, fallbackStackBb: stackBb,
      })
      const progression = replay && replay.street === street &&
        !replay.preflop.disallowedOpeningLimp &&
        ![replay.preflop, replay.flop, replay.turn, replay.river].some(({ invalidAction }) => invalidAction) &&
        (street === 'preflop' || replay.preflop.readyForFlop) ? replay : undefined
      const stacks = progression?.[street].remainingBySeat
      const potBb = progression?.currentPotBb ?? bp.potBb
      const facingBetBb = progression?.actorPos === bp.actorPos ? progression.facingBetBb : bp.facingBetBb
      const effectiveStackBb = stacks && street !== 'preflop'
        ? Math.max(1, Math.min(stacks[bp.actorPos] ?? stackBb, (stacks[bp.villainPos] ?? stackBb) + facingBetBb))
        : stackBb

      const overrides = customRangeOverrides()
      const resolved = await resolveTrainerSpotSolution({
        tableModel: settings.seatCount > 2,
        gametype: bp.gametype,
        depth: bp.depth,
        preflopActions: bp.preflopActions,
        flopActions: street === 'preflop' ? '' : bp.flopActions,
        turnActions: bp.turnActions,
        riverActions: bp.riverActions,
        board: boardStr,
        historySpot: bp.historySpot,
        potBb,
        stackBb: effectiveStackBb,
        actorPos: bp.actorPos,
        villainPos: bp.villainPos,
        heroRelPos: bp.heroRelPos,
        potType: bp.potType,
        isFacingBet: facingBetBb > 0 || (!progression && bp.isFacingBet),
        facingBetBb,
        committedBb: progression?.currentStreetCommittedBySeat[bp.actorPos],
        ...overrides,
        difficulty: settings.difficulty, cachePolicy: settings.cachePolicy,
      })
      if (handle.signal.aborted || tableDealSeq.get(tIdx) !== dealSeq) return

      const heroHole = fixed.hero ?? dealHeroHand(settings, resolved.spot, boardCards)
      const heroPos = resolved.spot.actorPos || bp.actorPos
      const villainPos = resolved.spot.villainPos || bp.villainPos
      const seatRanges = resolved.spot.seatRanges
      const count = /^PLO5/i.test(bp.gametype) ? 5 : /^PLO4/i.test(bp.gametype) ? 4 : 2
      const holdings = seatRanges ? dealTableHoldings(boardCards, seatRanges, count,
        { ...fixed.holdings, [heroPos]: heroHole, ...(fixed.villain ? { [villainPos]: fixed.villain } : {}) }) : undefined
      const villainHole = holdings?.[villainPos] ?? fixed.villain ?? dealVillainHand(boardCards, heroHole,
        resolved.spot.solverCursor?.ranges[villainPos] ?? getTrainerInputRanges({ ...bp, ...overrides, board: boardStr,
          actorPos: heroPos, villainPos }).villainRange)
      const callAction = resolved.spot.actions.find((a) => a.kind === 'call')
      const resolvedFacingBetBb = callAction
        ? progression?.actorPos === heroPos ? progression.facingBetBb : Number(callAction.sizeBb ?? facingBetBb)
        : 0
      const streetCommitted: Record<string, number> = { ...progression?.currentStreetCommittedBySeat }
      if (!progression && resolvedFacingBetBb > 0) streetCommitted[villainPos] = resolvedFacingBetBb

      totalHandsDealt++
      tableStarts.set(tIdx, { blueprint: bp, board: boardCards.slice(), hero: heroHole, villain: villainHole, holdings })
      Object.assign(tbl, {
        handNo: totalHandsDealt,
        handWriteKey: crypto.randomUUID(),
        recordRevision: 0,
        recordStatus: 'in_progress',
        phase: 'awaiting_action',
        gametype: bp.gametype,
        format: bp.format,
        depth: bp.depth,
        potType: bp.potType,
        street,
        boardCards,
        heroPos,
        villainPos,
        heroRelPos: holdings ? holdemActorRole(heroPos, villainPos) : bp.heroRelPos,
        heroHole,
        holdings, folded: [], stacks,
        rangeOverrides: { [heroPos]: overrides.heroRange, [villainPos]: overrides.villainRange },
        villainHole,
        villainRevealed: false,
        potBb: progression?.currentPotBb ?? (resolved.spot.potBb || bp.potBb),
        facingBetBb: resolvedFacingBetBb,
        heroStackBb: stacks?.[heroPos] ?? (resolved.spot.stackBb || stackBb),
        villainStackBb: stacks?.[villainPos] ?? (resolved.spot.stackBb || stackBb),
        streetCommitted,
        preflopActions: bp.preflopActions,
        flopActions: street === 'preflop' ? '' : bp.flopActions,
        turnActions: bp.turnActions,
        riverActions: bp.riverActions,
        historySpot: bp.historySpot,
        spot: resolved.spot,
        rngRoll: rollRngDice(),
        trail: progression ? startingTrail(progression, bp, heroPos) : bp.initialTrail.map((step) => ({ ...step })),
        lastDecision: null,
        settlementNote: '',
        sourceMode: resolved.sourceMode,
        error: '',
      })

      beginTableDecision(tbl)
    } catch (err) {
      if (tableDealSeq.get(tIdx) !== dealSeq) return
      tbl.phase = 'idle'
      tbl.error = err instanceof Error ? err.message : text('发牌或求解失败', 'Could not deal or solve the hand')
    }
    void handle.update()
  }

  const startTrainingSession = async (fixed?: Partial<TrainerDeal>) => {
    const style = fixed ? null : trainerSimulationStyle(settings)
    if (savingSession) return
    if (!style && trainerLive && handLimitReached()) {
      showHandLimitIfDone()
      return
    }
    stopTimers()
    if (!trainerLive) {
      sessionEpoch++
      activeSessionId = null
      activeSessionWriteKey = null
      activeSessionPromise = null
      sessionHands = []
      playedHandKeys.clear()
      streakCount = 0
    }
    trainerLive = true
    syncTablesCount()
    if (style || simulationSession) {
      tables = tables.map((_, index) => {
        invalidateTable(index)
        return createIdleTable(index, settings)
      })
    }
    simulationSession = null
    if (style) {
      const startingBb = trainerStartingDepthBb(settings.depth)
      const stacks = Array.from({ length: settings.seatCount }, (_, index) => Math.max(BIG_BLIND,
        Math.round(startingBb * BIG_BLIND * (settings.stackDistribution === 'mixed' ? MIXED_STACK_RATIOS[index] : 1))))
      simulationSession = { style, stacks, limit: settings.sessionHandsLimit, dealt: 0, completed: 0, profit: 0 }
    }
    statusBanner = ''
    await Promise.all(tables.map((_, i) => dealNewHandForTable(i, fixed)))
  }

  const repeatCurrentHand = async (tIdx: number) => {
    const start = tableStarts.get(tIdx)
    if (start && tables[tIdx]?.phase !== 'loading') await dealNewHandForTable(tIdx, start)
  }

  const recordDecisionPersistence = (
    tbl: TrainerTableState, res: NonNullable<TrainerTableState['lastDecision']>,
    result?: PracticeHandResult, frequencies?: Record<string, number>,
  ) => {
    const spotUrl = buildSolutionsUrl({
      gametype: tbl.gametype,
      depth: tbl.depth,
      board: tbl.boardCards.join(''),
      preflopActions: tbl.preflopActions,
      flopActions: tbl.flopActions,
      turnActions: tbl.turnActions,
      riverActions: tbl.riverActions,
      historySpot: tbl.historySpot,
    })

    const item: SessionTelemetryHand = {
      id: crypto.randomUUID(),
      handNo: tbl.handNo,
      heroHole: tbl.heroHole.join(''),
      board: tbl.boardCards.join(''),
      heroPos: tbl.heroPos,
      potType: tbl.potType,
      grade: res.grade,
      gtoScore: res.gtoScore,
      evLossBb: res.evLossBb,
      evLossPotPct: res.evLossPotPct,
      freqDiffPct: res.freqDiffPct,
      chosenLabel: res.chosenLabel,
      spotUrl,
      timestamp: Date.now(),
    }
    sessionHands = [item, ...sessionHands]
    playedHandKeys.add(tbl.handWriteKey)

    if (res.grade === 'best' || res.grade === 'correct') {
      streakCount++
      if (streakCount > bestStreak) bestStreak = streakCount
    } else {
      streakCount = 0
    }

    queueHandWrite(tbl, result ? 'completed' : 'in_progress', result, {
      writeKey: item.id,
      actionIndex: tbl.trail.length - 1,
      board: item.board,
      grade: res.grade,
      gtoScore: res.gtoScore,
      evLossBb: res.evLossBb,
      evLossPotPct: res.evLossPotPct,
      freqDiffPct: res.freqDiffPct,
      spotUrl,
      answer: {
        ...(frequencies ? { frequencies: { ...frequencies } } : {}),
        rngRoll: res.rngRoll,
        rngTargetCode: res.rngTargetCode,
        source: tbl.sourceMode,
        strategyGranularity: tbl.spot ? lookupHandStrategy(tbl.spot, tbl.heroHole).source : undefined,
        actionFrequencies: Object.fromEntries(res.actionBreakdown.map(({ code, freq }) => [code, freq])),
        actionEvs: Object.fromEntries(res.actionBreakdown.map(({ code, ev }) => [code, ev])),
      },
    })
  }

  const advanceStreetOrComplete = async (
    tbl: TrainerTableState, chosenAction: GtoSpotAction, dealSeq: number,
    { prevFacing, heroPreflop, heroPostflop, heroPutIn }: ReturnType<typeof applyHeroAction>,
  ): Promise<PracticeHandResult | undefined> => {
    if (handle.signal.aborted || !trainerLive || tableDealSeq.get(tbl.tableIndex) !== dealSeq) return

    // Folding leaves any chips already wagered this street on the table.
    if (chosenAction.kind === 'fold') {
      tbl.phase = 'hand_complete'
      tbl.settlementNote = text('你已弃牌，本手结束。', 'You folded. The hand is over.')
      return { kind: 'fold', winner: 'villain', potBb: tbl.potBb }
    }
    const isCall = chosenAction.kind === 'call'
    const overrides = customRangeOverrides()
    if (settings.gameMode === 'spot') {
      tbl.phase = 'hand_complete'
      tbl.settlementNote = text('单点训练完成', 'Decision complete') + (tbl.lastDecision ? ` · ${practiceCopy(handle).grade(tbl.lastDecision.grade)}` : '')
      return { kind: 'exercise', potBb: tbl.potBb }
    }

    if (tbl.holdings) {
      const outcome = await advanceTablePlay(tbl, heroPostflop?.code ?? chosenAction.code, settings,
        () => !handle.signal.aborted && trainerLive && tableDealSeq.get(tbl.tableIndex) === dealSeq)
      if (tbl.phase === 'awaiting_action') beginTableDecision(tbl)
      return outcome
    }

    const appendActs = (prev: string, extra: string[]) =>
      [...prev.split('-').filter(Boolean), ...extra].join('-')

    const applyStreetAddition = (code: string) => {
      if (tbl.street === 'preflop') {
        tbl.preflopActions = appendActs(tbl.preflopActions, [code])
        tbl.historySpot = tbl.preflopActions.split('-').filter(Boolean).length
      } else if (tbl.street === 'flop') {
        tbl.flopActions = appendActs(tbl.flopActions, [code])
        tbl.historySpot = tbl.flopActions.split('-').filter(Boolean).length
      } else if (tbl.street === 'turn') {
        tbl.turnActions = appendActs(tbl.turnActions, [code])
        tbl.historySpot =
          tbl.flopActions.split('-').filter(Boolean).length +
          tbl.turnActions.split('-').filter(Boolean).length
      } else {
        tbl.riverActions = appendActs(tbl.riverActions, [code])
        tbl.historySpot =
          tbl.flopActions.split('-').filter(Boolean).length +
          tbl.turnActions.split('-').filter(Boolean).length +
          tbl.riverActions.split('-').filter(Boolean).length
      }
    }

    let continuation = tbl.spot && tbl.street !== 'preflop' ? advanceGtoSolution(tbl.spot, chosenAction) : undefined
    applyStreetAddition(heroPostflop?.code ?? chosenAction.code)

    // Street closes immediately if Hero called a bet, OR if Hero checked back IP (closing X-X)
    const streetClosed = heroPreflop?.closed ?? (isCall || (chosenAction.kind === 'check' && tbl.heroRelPos === 'IP'))

    // Otherwise Villain genuinely acts on the current street using GTO solver frequencies!
    if (!streetClosed && tbl.villainStackBb > 0.05) {
      if (heroPutIn > 0) void handle.update()
      const villainPaid = tbl.streetCommitted[tbl.villainPos] ?? 0
      const vilFacingBb = Math.max(0, Number((Math.max(0, ...Object.values(tbl.streetCommitted)) - villainPaid).toFixed(2)))
      const vilRelPos: 'IP' | 'OOP' = tbl.heroRelPos === 'OOP' ? 'IP' : 'OOP'
      const vilResolved = await resolveTrainerSpotSolution({
        continuation,
        gametype: tbl.gametype,
        depth: tbl.depth,
        preflopActions: tbl.preflopActions,
        flopActions: tbl.flopActions,
        turnActions: tbl.turnActions,
        riverActions: tbl.riverActions,
        board: tbl.boardCards.join(''),
        historySpot: tbl.historySpot,
        potBb: tbl.potBb,
        stackBb: heroPostflop
          ? Math.max(1, Math.min(tbl.villainStackBb, tbl.heroStackBb + vilFacingBb))
          : Math.max(1, Math.min(tbl.heroStackBb + heroPutIn, tbl.villainStackBb + prevFacing)),
        actorPos: tbl.villainPos,
        villainPos: tbl.heroPos,
        heroRelPos: vilRelPos,
        potType: tbl.potType,
        isFacingBet: vilFacingBb > 0,
        facingBetBb: vilFacingBb,
        committedBb: villainPaid,
        heroRange: overrides.villainRange,
        villainRange: overrides.heroRange,
        difficulty: settings.difficulty, cachePolicy: settings.cachePolicy,
      })
      if (handle.signal.aborted || !trainerLive || tableDealSeq.get(tbl.tableIndex) !== dealSeq) return

      const vAct = sampleSpotActionForHand(vilResolved.spot, tbl.villainHole)
      if (vAct) {
        continuation = advanceGtoSolution(vilResolved.spot, vAct)
        const villainPreflop = replayTrainerPreflopAction(tbl, tbl.villainPos, vAct.code)
        const villainPostflop = tbl.street === 'preflop' ? undefined
          : replayTrainerPostflopAction(tbl, tbl.villainPos, tbl.villainStackBb, vAct)
        const villainReplay = villainPreflop ?? villainPostflop
        if (vAct.kind === 'fold') {
          tbl.trail.push(applyRecordedAction(tbl, tbl.villainPos, vAct, 0))
          applyStreetAddition('F')
          tbl.phase = 'hand_complete'
          tbl.settlementNote = text(`对手（${tbl.villainPos}）弃牌，你赢得 ${tbl.potBb} BB。`, `${tbl.villainPos} folded. You won ${tbl.potBb} BB.`)
          return { kind: 'fold', winner: 'hero', potBb: tbl.potBb }
        }

        if (vAct.kind === 'check' || vAct.kind === 'call') {
          const vCallAmt = villainReplay?.addedBb ?? (vAct.kind === 'call' ? Math.min(tbl.villainStackBb, vilFacingBb) : 0)
          tbl.trail.push(applyRecordedAction(tbl, tbl.villainPos, vAct, vCallAmt, villainReplay?.committed))
          applyStreetAddition(vAct.kind === 'call' ? 'C' : 'X')
        } else {
          // Villain bets (stabbing after Hero OOP check) or raises Hero's bet -> Hero gets to respond on the SAME street!
          const vRawTarget = vAct.sizeBb ?? (vAct.kind === 'allin' ? villainPaid + tbl.villainStackBb : tbl.potBb * 0.5)
          const vPutIn = villainReplay?.addedBb ??
            Math.min(tbl.villainStackBb, Math.max(0, Number((vRawTarget - villainPaid).toFixed(2))))
          tbl.trail.push(applyRecordedAction(tbl, tbl.villainPos, vAct, vPutIn, villainReplay?.committed, villainPostflop?.code))
          const heroToCall = Math.max(0, Number(((tbl.streetCommitted[tbl.villainPos] ?? 0) - (tbl.streetCommitted[tbl.heroPos] ?? 0)).toFixed(2)))
          applyStreetAddition(villainPostflop?.code ?? vAct.code)

          if (heroToCall > 0 && tbl.heroStackBb > 0.05) {
            tbl.facingBetBb = heroToCall
            tbl.rngRoll = rollRngDice()
            void handle.update()
            const heroResp = await resolveTrainerSpotSolution({
              continuation,
              gametype: tbl.gametype,
              depth: tbl.depth,
              preflopActions: tbl.preflopActions,
              flopActions: tbl.flopActions,
              turnActions: tbl.turnActions,
              riverActions: tbl.riverActions,
              board: tbl.boardCards.join(''),
              historySpot: tbl.historySpot,
              potBb: tbl.potBb,
              stackBb: villainPostflop
                ? Math.max(1, Math.min(tbl.heroStackBb, tbl.villainStackBb + heroToCall))
                : Math.max(1, tbl.heroStackBb + heroToCall),
              actorPos: tbl.heroPos,
              villainPos: tbl.villainPos,
              heroRelPos: tbl.heroRelPos,
              potType: tbl.potType,
              isFacingBet: true,
              facingBetBb: heroToCall,
              committedBb: tbl.streetCommitted[tbl.heroPos],
              ...overrides,
              difficulty: settings.difficulty, cachePolicy: settings.cachePolicy,
            })
            if (handle.signal.aborted || !trainerLive || tableDealSeq.get(tbl.tableIndex) !== dealSeq) return
            tbl.spot = heroResp.spot
            tbl.sourceMode = heroResp.sourceMode
            tbl.phase = 'awaiting_action'
            beginTableDecision(tbl)
            return
          }
        }
      }
    }

    // Check if we should deal next street or finish hand
    const nextStreet: Record<TrainerTableState['street'], TrainerTableState['street'] | null> = {
      preflop: 'flop',
      flop: 'turn',
      turn: 'river',
      river: null,
    }
    const targetStreet = nextStreet[tbl.street]
    const allInRunout = tbl.heroStackBb <= 0.05 || tbl.villainStackBb <= 0.05
    if (!targetStreet || allInRunout || (settings.gameMode === 'street' && tbl.street !== 'preflop')) {
      if (allInRunout || settings.gameMode === 'full_hand') tbl.streetCommitted = {}
      if (allInRunout && tbl.boardCards.length < 5) {
        const usedAllIn = new Set([...tbl.boardCards, ...tbl.heroHole, ...tbl.villainHole])
        while (tbl.boardCards.length < 5) {
          const c = dealRandomCardExcluding(usedAllIn)
          usedAllIn.add(c)
          tbl.boardCards = [...tbl.boardCards, c]
        }
      }
      tbl.villainRevealed = true
      const winner = evaluateShowdownWinner(tbl.boardCards, tbl.heroHole, tbl.villainHole)
      tbl.phase = 'hand_complete'
      const prefix = tbl.boardCards.length >= 5 ? text('摊牌', 'Showdown') : text('本街结束（按后续发牌权益评估）', 'End of street (runout equity)')
      tbl.settlementNote =
        winner === 'hero'
          ? text(`${prefix}：你（${tbl.heroHole.join('')}）赢得 ${tbl.potBb} BB`, `${prefix}: You (${tbl.heroHole.join('')}) won ${tbl.potBb} BB`)
          : winner === 'villain'
            ? text(`${prefix}：对手（${tbl.villainHole.join('')}）赢得 ${tbl.potBb} BB`, `${prefix}: Opponent (${tbl.villainHole.join('')}) won ${tbl.potBb} BB`)
            : text(`${prefix}：平分底池 ${tbl.potBb} BB`, `${prefix}: Split pot of ${tbl.potBb} BB`)
      return tbl.boardCards.length === 5
        ? { kind: 'showdown', winner: winner === 'tie' ? 'split' : winner, potBb: tbl.potBb }
        : { kind: 'exercise', potBb: tbl.potBb }
    }

    // Prepare transition to next street
    if (tbl.street === 'preflop') {
      tbl.flopActions = ''
      tbl.turnActions = ''
      tbl.riverActions = ''
      tbl.historySpot = 0
    } else if (tbl.street === 'flop') {
      tbl.turnActions = ''
      tbl.riverActions = ''
      tbl.historySpot = tbl.flopActions.split('-').filter(Boolean).length
    } else if (tbl.street === 'turn') {
      tbl.riverActions = ''
      tbl.historySpot =
        tbl.flopActions.split('-').filter(Boolean).length +
        tbl.turnActions.split('-').filter(Boolean).length
    }

    // Deal new board cards for next street
    const used = new Set([...tbl.boardCards, ...tbl.heroHole, ...tbl.villainHole])
    const cardsToAdd = targetStreet === 'flop' ? 3 : 1
    for (let i = 0; i < cardsToAdd; i++) {
      const c = dealRandomCardExcluding(used)
      used.add(c)
      tbl.boardCards = [...tbl.boardCards, c]
    }
    tbl.street = targetStreet
    tbl.streetCommitted = {}
    tbl.facingBetBb = 0
    tbl.rngRoll = rollRngDice()

    const effNextStack = Math.max(1, Math.min(tbl.heroStackBb, tbl.villainStackBb) || 40)

    // If Hero is IP postflop, Villain (OOP) acts first on the new street!
    let nextFacingBetBb = 0
    if (tbl.heroRelPos === 'IP') {
      const vilOopRoot = await resolveTrainerSpotSolution({
        continuation,
        gametype: tbl.gametype,
        depth: tbl.depth,
        preflopActions: tbl.preflopActions,
        flopActions: tbl.flopActions,
        turnActions: tbl.turnActions,
        riverActions: tbl.riverActions,
        board: tbl.boardCards.join(''),
        historySpot: tbl.historySpot,
        potBb: tbl.potBb,
        stackBb: effNextStack,
        actorPos: tbl.villainPos,
        villainPos: tbl.heroPos,
        heroRelPos: 'OOP',
        potType: tbl.potType,
        isFacingBet: false,
        facingBetBb: 0,
        heroRange: overrides.villainRange,
        villainRange: overrides.heroRange,
        difficulty: settings.difficulty, cachePolicy: settings.cachePolicy,
      })
      if (handle.signal.aborted || !trainerLive || tableDealSeq.get(tbl.tableIndex) !== dealSeq) return

      const vLead = sampleSpotActionForHand(vilOopRoot.spot, tbl.villainHole)
      if (vLead) continuation = advanceGtoSolution(vilOopRoot.spot, vLead)
      if (vLead && (vLead.kind === 'bet' || vLead.kind === 'allin')) {
        const lead = replayTrainerPostflopAction(tbl, tbl.villainPos, tbl.villainStackBb, vLead)
        const leadAmt = lead.addedBb
        tbl.trail.push(applyRecordedAction(tbl, tbl.villainPos, vLead, leadAmt, lead.committed))
        nextFacingBetBb = leadAmt
        applyStreetAddition(vLead.code)
      } else {
        tbl.trail.push(applyRecordedAction(tbl, tbl.villainPos, { kind: 'check', label: 'Check', code: 'X' }, 0))
        applyStreetAddition('X')
      }
    }

    tbl.facingBetBb = nextFacingBetBb
    const resolved = await resolveTrainerSpotSolution({
      continuation,
      gametype: tbl.gametype,
      depth: tbl.depth,
      preflopActions: tbl.preflopActions,
      flopActions: tbl.flopActions,
      turnActions: tbl.turnActions,
      riverActions: tbl.riverActions,
      board: tbl.boardCards.join(''),
      historySpot: tbl.historySpot,
      potBb: tbl.potBb,
      stackBb: effNextStack,
      actorPos: tbl.heroPos,
      villainPos: tbl.villainPos,
      heroRelPos: tbl.heroRelPos,
      potType: tbl.potType,
      isFacingBet: nextFacingBetBb > 0,
      facingBetBb: nextFacingBetBb,
      ...overrides,
      difficulty: settings.difficulty, cachePolicy: settings.cachePolicy,
    })
    if (handle.signal.aborted || !trainerLive || tableDealSeq.get(tbl.tableIndex) !== dealSeq) return
    tbl.spot = resolved.spot
    tbl.sourceMode = resolved.sourceMode
    tbl.phase = 'awaiting_action'
    beginTableDecision(tbl)
  }

  const beginActionSubmission = (tIdx: number, mode: TrainerSettings['inputMode']) => {
    if (settings.inputMode !== mode) return
    const tbl = tables[tIdx]
    if (savingSession || stopDialog?.open || !tbl || !tbl.spot || tbl.phase !== 'awaiting_action') return
    if (handLimitReached() && !playedHandKeys.has(tbl.handWriteKey)) return
    clearTableTimers(tIdx)
    const dealSeq = tableDealSeq.get(tIdx) ?? 0
    return { tbl, spot: tbl.spot, dealSeq }
  }

  const submitTableAction = async (tIdx: number, actionCode: string) => {
    const submission = beginActionSubmission(tIdx, 'actions')
    if (!submission) return
    const { tbl, spot, dealSeq } = submission

    const chosenAct = spot.actions.find((a) => a.code === actionCode) ?? spot.actions[0]
    if (!chosenAct) return

    const res = gradeTrainerDecision({
      spot,
      heroHole: tbl.heroHole,
      chosenCode: chosenAct.code,
      rngMode: settings.rngMode,
      rngRoll: tbl.rngRoll,
    })

    tbl.lastDecision = res
    const applied = applyHeroAction(tbl, chosenAct)
    tbl.trail.push({ ...applied.step, grade: res.grade, evLossBb: res.evLossBb })
    const result: PracticeHandResult | undefined = settings.gameMode === 'spot'
      ? { kind: 'exercise', potBb: tbl.potBb }
      : chosenAct.kind === 'fold' ? { kind: 'fold', winner: 'villain', potBb: tbl.potBb } : undefined
    tbl.phase = 'after_action'
    recordDecisionPersistence(tbl, res, result)
    void handle.update()

    const delayMs = settings.gameSpeed === 'instant' ? 60 : settings.gameSpeed === 'fast' ? 280 : 650
    const aTimer = setTimeout(async () => {
      actionTimers.delete(tIdx)
      if (handle.signal.aborted || !trainerLive || tableDealSeq.get(tIdx) !== dealSeq) return
      let outcome: PracticeHandResult | undefined
      try {
        outcome = await advanceStreetOrComplete(tbl, chosenAct, dealSeq, applied)
      } catch (err) {
        if (tableDealSeq.get(tIdx) !== dealSeq) return
        tbl.phase = 'hand_complete'
        tbl.error = err instanceof Error ? err.message : text('推进牌局失败', 'Could not advance the hand')
      }
      if (handle.signal.aborted || !trainerLive || tableDealSeq.get(tIdx) !== dealSeq) return
      if (tbl.recordStatus === 'in_progress') {
        queueHandWrite(tbl, outcome ? 'completed' : tbl.phase === 'hand_complete' ? 'partial' : 'in_progress', outcome)
      }
      showHandLimitIfDone()
      void handle.update()

      if (tbl.phase === 'hand_complete' && !handLimitReached() && settings.autoNextHand !== 'off') {
        const autoMs = settings.autoNextHand === 'instant' ? 250 : 3000
        const prevAuto = autoNextTimers.get(tIdx)
        if (prevAuto !== undefined) clearTimeout(prevAuto)
        const nTimer = setTimeout(() => {
          autoNextTimers.delete(tIdx)
          if (!handle.signal.aborted && trainerLive && tableDealSeq.get(tIdx) === dealSeq) {
            void dealNewHandForTable(tIdx)
          }
        }, autoMs)
        autoNextTimers.set(tIdx, nTimer)
      }
    }, delayMs)
    actionTimers.set(tIdx, aTimer)
  }

  const submitFrequencyAction = async (tIdx: number) => {
    const submission = beginActionSubmission(tIdx, 'frequency')
    if (!submission) return
    const { tbl, spot, dealSeq } = submission
    const res = gradeFrequencyInput({
      spot,
      heroHole: tbl.heroHole,
      userFreqs: tbl.freqInputs,
    })
    tbl.lastDecision = res
    tbl.trail.push({
      street: tbl.street,
      actor: tbl.heroPos,
      label: res.chosenLabel,
      code: res.chosenCode,
      potBb: tbl.potBb,
      addedBb: 0,
      potAfterBb: tbl.potBb,
      isHero: true,
      grade: res.grade,
      evLossBb: res.evLossBb,
    })
    tbl.phase = 'hand_complete'
    tbl.settlementNote = text(`频率输入评分：${res.gtoScore}%（频率差异 ${res.freqDiffPct}%）`, `Frequency score: ${res.gtoScore}% (difference ${res.freqDiffPct}%)`)
    recordDecisionPersistence(tbl, res, { kind: 'exercise', potBb: tbl.potBb }, tbl.freqInputs)
    showHandLimitIfDone()
    void handle.update()
    if (!handLimitReached() && settings.autoNextHand !== 'off') {
      const autoMs = settings.autoNextHand === 'instant' ? 250 : 3000
      const nTimer = setTimeout(() => {
        autoNextTimers.delete(tIdx)
        if (!handle.signal.aborted && trainerLive && tableDealSeq.get(tIdx) === dealSeq) {
          void dealNewHandForTable(tIdx)
        }
      }, autoMs)
      autoNextTimers.set(tIdx, nTimer)
    }
  }

  const stopAndSaveSession = async () => {
    if (savingSession) return
    savingSession = true
    saveError = ''
    void handle.update()
    try {
      if (!simulationSession) archiveInterruptedHands()
      await savePendingHandWrites()
      const n = sessionHands.length
      if (n > 0) {
        if (!activeSessionId) throw new Error(text('对局集写入未获确认。', 'Saving the session could not be confirmed.'))
        const sessionName = activeDrill ? activeDrill.name : `${settings.preflopAction} · ${settings.depth}bb Session`
        const avgScore = (sessionHands.reduce((s, x) => s + x.gtoScore, 0) / n).toFixed(1)
        const updated = await apiPatchSession(activeSessionId, { name: sessionName })
        if (!updated.ok) throw new Error(text('对局集写入未获确认。', 'Saving the session could not be confirmed.'))
        await refreshOverallTotals()
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('rwb:practice-updated', { detail: { sessionId: activeSessionId } }))
        }
        statusBanner = text(`已保存训练对局集（${playedHandKeys.size} 手，平均 GTO 分数 ${avgScore}%）`, `Session saved (${playedHandKeys.size} hands, ${avgScore}% average GTO score)`)
      }
      if (simulationSession) {
        statusBanner = text(`已结束模拟训练（${simulationSession.completed} 手，净收益 ${simulationSession.profit / BIG_BLIND} BB）`, `Simulation ended (${simulationSession.completed} hands, net ${simulationSession.profit / BIG_BLIND} BB)`)
      }
      stopTimers()
      trainerLive = false
      simulationSession = null
      sessionEpoch++
      activeSessionId = null
      activeSessionWriteKey = null
      activeSessionPromise = null
      sessionHands = []
      playedHandKeys.clear()
      streakCount = 0
      tables = tables.map((_, i) => {
        invalidateTable(i)
        return createIdleTable(i, settings)
      })
      closeTopLayerDialog(stopDialog)
    } catch (err) {
      saveError = err instanceof Error ? text(`无法保存本次训练：${err.message}`, `Could not save this session: ${err.message}`) : text('无法保存本次训练。', 'Could not save this session.')
    } finally {
      savingSession = false
      void handle.update()
    }
  }

  const applyDrill = async (drill: PracticeDrillItem, autoStart = true) => {
    if (savingSession) return
    if (activeDrill?.id !== drill.id && (activeSessionId || activeSessionPromise || sessionHands.length > 0)) {
      savingSession = true
      try {
        if (!simulationSession) archiveInterruptedHands()
        await savePendingHandWrites()
      } catch {
        statusBanner = text('仍有手牌未保存。请重试保存后切换预设。', 'Some hands are unsaved. Retry saving before switching drills.')
        void handle.update()
        return
      } finally {
        savingSession = false
      }
      sessionEpoch++
      activeSessionId = null
      activeSessionWriteKey = null
      activeSessionPromise = null
      sessionHands = []
      playedHandKeys.clear()
      streakCount = 0
    }
    activeDrill = drill
    const cfg = parseTrainerDrillConfig(drill.configJson)
    settings = {
      ...settings,
      ...readTrainerTableSetup(cfg),
      ...(cfg.gametype ? { gametype: String(cfg.gametype) } : {}),
      ...(cfg.depth ? { depth: String(cfg.depth) } : {}),
      ...(cfg.startSpot ? { startSpot: cfg.startSpot as TrainerSettings['startSpot'] } : {}),
      ...(cfg.potType ? { preflopAction: cfg.potType as TrainerSettings['preflopAction'] } : {}),
      ...(cfg.heroPos ? { heroPos: cfg.heroPos as TrainerSettings['heroPos'] } : {}),
      ...(cfg.villainPos ? { villainPos: cfg.villainPos as TrainerSettings['villainPos'] } : {}),
      ...(cfg.preflopActions ? { customPreflopActions: String(cfg.preflopActions) } : {}),
    }
    if (autoStart) await startTrainingSession()
    if (activeDrill?.id === drill.id) {
      statusBanner = text(`已加载预设：${practiceCopy(handle).drillName(drill)}`, `Loaded drill: ${drill.name}`)
      void handle.update()
    }
  }

  const findDrillById = async (drillId: string): Promise<PracticeDrillItem | undefined> => {
    try {
      const res = await apiListDrills({ type: 'all', id: drillId })
      if (handle.signal.aborted) return undefined
      return res.results[0]
    } catch {
      return undefined
    }
  }

  // Browser hydration + keyboard shortcuts (1/2/3/4, e, r, Shift+S)
  handle.queueTask(async () => {
    if (handle.signal.aborted) return
    handle.signal.addEventListener('abort', () => {
      stopTimers()
      if (!simulationSession) archiveInterruptedHands()
    }, { once: true })

    const onKeyDown = (e: KeyboardEvent) => {
      if (isImeComposing(e)) return
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        e.target instanceof HTMLSelectElement ||
        (e.target instanceof Element && e.target.closest('dialog[open]'))
      ) {
        return
      }
      if (!trainerLive) return
      const tbl = tables[activeTableIdx]
      if (!tbl) return

      if (!tbl.simulation && e.shiftKey && (e.key === 'S' || e.key === 's')) {
        e.preventDefault()
        window.location.href = buildSolutionsUrl({
          gametype: tbl.gametype,
          depth: tbl.depth,
          board: tbl.boardCards.join(''),
          preflopActions: tbl.preflopActions,
          flopActions: tbl.flopActions,
          turnActions: tbl.turnActions,
          riverActions: tbl.riverActions,
          historySpot: tbl.historySpot,
        })
        return
      }

      if (e.metaKey || e.ctrlKey || e.altKey) return

      if (e.key === 'e' || e.key === 'E') {
        e.preventDefault()
        void dealNewHandForTable(activeTableIdx)
      } else if (e.key === 'r' || e.key === 'R') {
        e.preventDefault()
        void repeatCurrentHand(activeTableIdx)
      } else if (settings.inputMode === 'actions' && ['1', '2', '3', '4'].includes(e.key) && tbl.phase === 'awaiting_action' && tbl.spot) {
        const idx = Number(e.key) - 1
        const act = tbl.spot.actions[idx]
        if (act) {
          e.preventDefault()
          void submitTableAction(activeTableIdx, act.code)
        }
      }
    }
    window.addEventListener('keydown', onKeyDown, { signal: handle.signal })

    const search = handle.props.initialQuery || window.location.search
    lastQueryApplied = search.replace(/^\?/, '')
    initializedBrowser = true
    const urlInit = parseTrainerUrlParams(search)
    settings = { ...settings, ...urlInit.patch }

    try {
      const [modesRes] = await Promise.all([
        apiListGameModes().catch(() => ({ results: [] })),
        refreshOverallTotals(),
      ])
      if (handle.signal.aborted) return
      gameModes = modesRes.results
    } catch {}

    if (urlInit.drillId) {
      const found = await findDrillById(urlInit.drillId)
      if (found) await applyDrill(found, true)
      else await startTrainingSession()
    } else if (urlInit.autoStart) {
      await startTrainingSession(dealFromLink(urlInit))
    }

    if (urlInit.openSettingsModal) {
      await handle.update()
      settingsDialog?.showModal()
    } else {
      void handle.update()
    }
  })

  return () => {
    const liveSearch = typeof window !== 'undefined' ? window.location.search.replace(/^\?/, '') : ''
    const propQ = (handle.props.initialQuery ?? '').replace(/^\?/, '') || liveSearch
    if (initializedBrowser && propQ !== lastQueryApplied) {
      lastQueryApplied = propQ
      handle.queueTask(async () => {
        const nextInit = parseTrainerUrlParams(propQ)
        settings = { ...DEFAULT_TRAINER_SETTINGS, specificBoard: ['', '', '', '', ''], manualHands: [], ...nextInit.patch }
        if (nextInit.drillId) {
          const found = await findDrillById(nextInit.drillId)
          if (found) await applyDrill(found, true)
          else await startTrainingSession()
        } else if (nextInit.autoStart) {
          await startTrainingSession(dealFromLink(nextInit))
        } else {
          void handle.update()
        }
      })
    }

    const activeTbl = tables[activeTableIdx] ?? tables[0]
    const activeSpot = activeTbl?.spot
    const activeHoleStrat = activeSpot && activeTbl ? lookupHandStrategy(activeSpot, activeTbl.heroHole) : null
    const rngTarget =
      activeSpot && activeTbl && settings.rngMode !== 'off' && activeHoleStrat && activeHoleStrat.source !== 'unavailable'
        ? resolveRngTargetAction(activeSpot.actions, activeHoleStrat.probs, activeTbl.rngRoll, settings.rngMode)
        : null

    const sessionTotal = playedHandKeys.size
    const sessionAvgScore = sessionHands.length ? (sessionHands.reduce((s, x) => s + x.gtoScore, 0) / sessionHands.length).toFixed(1) : '—'
    const sessionEvLoss = sessionHands.reduce((s, x) => s + x.evLossBb, 0).toFixed(2)
    const sessionGrades = { best: 0, correct: 0, inaccuracy: 0, mistake: 0, blunder: 0 }
    for (const h of sessionHands) sessionGrades[h.grade]++

    const currentStudyHref = activeTbl
      ? buildSolutionsUrl({
          gametype: activeTbl.gametype,
          depth: activeTbl.depth,
          board: activeTbl.boardCards.join(''),
          preflopActions: activeTbl.preflopActions,
          flopActions: activeTbl.flopActions,
          turnActions: activeTbl.turnActions,
          riverActions: activeTbl.riverActions,
          historySpot: activeTbl.historySpot,
        })
      : routes.study.strategy.href()

    const gridColsClass =
      tables.length === 1 ? 'grid-cols-1' : 'grid-cols-1 xl:grid-cols-2'

    const onSettingsClick = () => {
      if (settings.rngMode === 'off') {
        settings = { ...settings, rngMode: 'large' }
        if (activeTbl) activeTbl.rngRoll = rollRngDice()
      } else {
        settings = { ...settings, rngMode: 'off' }
      }
      void handle.update()
    }
    const onActiveTableIdxClick = (tIdx: number) => {
      if (activeTableIdx !== tIdx) {
        activeTableIdx = tIdx
        void handle.update()
      }
    }
    const onFreqInputsInput = (tIdx: number, code: string, value: number) => {
      const table = tables[tIdx]
      if (table?.phase !== 'awaiting_action') return
      table.freqInputs[code] = value
      void handle.update()
    }
    const onSelectTab = (id: 'range' | 'strategy' | 'stats' | 'history') => {
      rightTab = id
      void handle.update()
    }
    const onOpenSessionHands = (e: Dispatched<PointerEvent, HTMLAnchorElement>) => {
      if (handle.props.onNavigate && activeSessionId) {
        e.preventDefault()
        handle.props.onNavigate('hands', `sessionId=${encodeURIComponent(activeSessionId)}`)
      }
    }
    const onOpenSessionDetail = (e: Dispatched<PointerEvent, HTMLAnchorElement>) => {
      if (handle.props.onNavigate && activeSessionId) {
        e.preventDefault()
        handle.props.onNavigate('sessions', '', activeSessionId)
      }
    }
    const onOpenStats = (e: Dispatched<PointerEvent, HTMLAnchorElement>) => {
      if (handle.props.onNavigate) {
        e.preventDefault()
        handle.props.onNavigate('stats')
      }
    }

    return (
      <section id="practice" data-view="practice" class="rw-trainer-shell" aria-label={text('GTO 训练器', 'GTO Trainer')}>
        <details class="rw-trainer-dock" data-tst="trainer-drills-dock">
          <summary class="rw-trainer-dock-toggle" data-tst="trainer-drills-toggle" aria-label={text('练习预设', 'Drills')}>
            <WorkbenchIcon name="drills" />
            <span>{text('预设', 'Drills')}</span>
            <WorkbenchIcon name="chevronRight" class="rw-trainer-dock-chevron" />
          </summary>
          <PracticeDrillsSidebar
            activeDrillId={activeDrill?.id ?? null}
            gameModes={gameModes}
            trainerSettings={settings}
            onStartDrill={(d) => {
              void applyDrill(d, true)
            }}
            onDrillUpdated={(updated) => {
              if (activeDrill?.id === updated.id) {
                activeDrill = updated
                void handle.update()
              }
            }}
            onDrillDeleted={(id) => {
              if (activeDrill?.id === id) {
                activeDrill = null
                void handle.update()
              }
            }}
          />
        </details>

        {/* CENTER RIVERBENCH */}
        <div class="rw-trainer-stage flex flex-col gap-3 min-w-0">
          {/* Top Context & Action Bar */}
          <TrainerStageHeader
            activeTbl={activeTbl}
            settings={settings}
            sessionTotal={simulationSession?.completed ?? sessionTotal}
            timeRemainingSec={timeRemainingForActive()}
            onOpenSettings={() => settingsDialog?.showModal()}
            trainerLive={trainerLive}
            simulationStyle={simulationSession?.style ?? (!trainerLive ? trainerSimulationStyle(settings) : null)}
            onOpenTableSettings={() => {
              settingsTab = 'modes'
              void handle.update()
              settingsDialog?.showModal()
            }}
            onOpenStopDialog={() => stopDialog?.showModal()}
            currentStudyHref={currentStudyHref}
            onSettingsClick={onSettingsClick}
          />

          {statusBanner ? (
            <div role="status" class="rounded-lg border border-primary-main/30 bg-paper-elevation2 px-3 py-2 text-[12px] text-primary-main">
              {statusBanner}
            </div>
          ) : null}

          {/* Multi-Table Grid (1 to 4 simultaneous tables) */}
          <TrainerTables
            gridColsClass={gridColsClass}
            tables={tables}
            activeTableIdx={activeTableIdx}
            trainerLive={trainerLive}
            settings={settings}
            startTrainingSession={startTrainingSession}
            submitFrequencyAction={submitFrequencyAction}
            actionToneColor={actionToneColor}
            submitTableAction={submitTableAction}
            submitSimulationAction={submitSimulationAction}
            dealNewHandForTable={dealNewHandForTable}
            repeatCurrentHand={repeatCurrentHand}
            onActiveTableIdxClick={onActiveTableIdxClick}
            onFreqInputsInput={onFreqInputsInput}
          />
        </div>

        {/* RIGHT LIVE INSPECTOR */}
        {simulationSession ? (
          <TrainerSimulationHistory hand={activeTbl.simulation} completed={simulationSession.completed} profit={simulationSession.profit} />
        ) : <TrainerInspector
          settings={settings}
          streakCount={streakCount}
          bestStreak={bestStreak}
          sessionTotal={sessionTotal}
          rightTab={rightTab}
          activeTbl={activeTbl}
          activeHoleStrat={activeHoleStrat}
          activeSpot={activeSpot}
          rngTarget={rngTarget}
          actionToneColor={actionToneColor}
          sessionHands={sessionHands}
          activeSessionId={activeSessionId}
          sessionAvgScore={sessionAvgScore}
          sessionEvLoss={sessionEvLoss}
          sessionGrades={sessionGrades}
          overallTotals={overallTotals}
          onSelectTab={onSelectTab}
          onOpenSessionHands={onOpenSessionHands}
          onOpenSessionDetail={onOpenSessionDetail}
          onOpenStats={onOpenStats}
        />}

        {/* All Settings 5-Tab Modal */}
        <TrainerSettingsModal
          settings={settings}
          gameModes={gameModes}
          activeTab={settingsTab}
          dialogRef={(el) => {
            settingsDialog = el
          }}
          onTabChange={(t) => {
            settingsTab = t
            void handle.update()
          }}
          onUpdate={(patch) => {
            settings = { ...settings, ...patch }
            if (!trainerLive) syncTablesCount()
            void handle.update()
          }}
          onReset={() => {
            settings = { ...DEFAULT_TRAINER_SETTINGS, specificBoard: ['', '', '', '', ''], manualHands: [] }
            if (!trainerLive) syncTablesCount()
            void handle.update()
          }}
          onApplyAndStart={() => {
            closeTopLayerDialog(settingsDialog)
            void startTrainingSession()
          }}
          onClose={() => closeTopLayerDialog(settingsDialog)}
        />

        {/* Stop Session Modal */}
        <TrainerStopDialog
          sessionTotal={simulationSession?.completed ?? sessionTotal}
          simulationProfitBb={simulationSession ? simulationSession.profit / BIG_BLIND : undefined}
          sessionAvgScore={sessionAvgScore}
          sessionEvLoss={sessionEvLoss}
          savingSession={savingSession}
          saveError={saveError}
          stopAndSaveSession={stopAndSaveSession}
          setStopDialogRef={(el) => {
            stopDialog = el
          }}
        />
      </section>
    )
  }
}
