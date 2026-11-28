
import type { Handle, Dispatched } from 'remix/component'

import { closeTopLayerDialog, isImeComposing } from '../../../ui/public/dialog-utils.ts'

import {
  apiCreateSession,
  apiGetPracticeTotals,
  apiListDrills,
  apiListGameModes,
  apiPatchSession,
  apiRecordPracticeHand,
} from './practice-api.ts'
import { PracticeDrillsSidebar } from './practice-drills.tsx'
import { TrainerSettingsModal, type TrainerSettingsTab } from './practice-trainer-settings.tsx'
import {
  buildSolutionsUrl,
  DEFAULT_TRAINER_SETTINGS,
  parseTrainerUrlParams,
  type GtoGameModeItem,
  type PracticeDrillItem,
  type PracticeStatsOverview,
  type PracticeSub,
  type SessionTelemetryHand,
  type SpotActionItem,
  type TrainerSettings,
  type TrainerTableState,
} from './practice-types.ts'
import {
  createIdleTable,
  dealHeroHand,
  dealPracticeBoard,
  dealRandomCardExcluding,
  dealVillainHand,
  deriveTrainerDefaultRange,
  evaluateShowdownWinner,
  fetchMatchingFlopReports,
  gradeFrequencyInput,
  gradeTrainerDecision,
  lookupHandStrategy,
  pickSpotBlueprint,
  resolveRngTargetAction,
  resolveTrainerSpotSolution,
  rollRngDice,
  sampleSpotActionForHand,
} from './trainer-engine.ts'
import { TrainerStageHeader, TrainerTables } from './practice-trainer-table-ui.tsx'
import { TrainerInspector } from './practice-trainer-inspector.tsx'
import { TrainerStopDialog } from './practice-trainer-stop-dialog.tsx'

function actionToneColor(kind: SpotActionItem['kind'], idx: number): string {
  if (kind === 'fold') return 'var(--clr-F)'
  if (kind === 'check' || kind === 'call') return 'var(--clr-X)'
  if (idx <= 1) return 'var(--clr-R1)'
  if (idx === 2) return 'var(--clr-R2)'
  return 'var(--clr-R3)'
}

export function PracticeTrainerView(handle: Handle<{
  initialQuery?: string
  onNavigate?: (sub: PracticeSub, query?: string, sessionId?: string) => void
}>) {
  let settings: TrainerSettings = { ...DEFAULT_TRAINER_SETTINGS, specificBoard: ['', '', '', '', ''], manualHands: [] }
  let settingsTab: TrainerSettingsTab = 'game'
  let settingsDialog: HTMLDialogElement | undefined
  let stopDialog: HTMLDialogElement | undefined

  let gameModes: GtoGameModeItem[] = []
  let activeDrill: PracticeDrillItem | null = null

  let trainerLive = false
  let tables: TrainerTableState[] = [createIdleTable(0, settings)]
  let activeTableIdx = 0
  let rightTab: 'strategy' | 'range' | 'history' | 'stats' = 'strategy'

  let sessionHands: SessionTelemetryHand[] = []
  let activeSessionId: string | null = null
  let activeSessionPromise: Promise<string | null> | null = null
  let sessionEpoch = 0
  let pendingPersistPromises: Promise<unknown>[] = []
  let overallTotals: PracticeStatsOverview | null = null
  let streakCount = 0
  let bestStreak = 0
  let totalHandsDealt = 0
  let freqInputs: Record<string, number> = {}
  let timeRemainingSec: number | null = null
  const actionTimers = new Map<number, ReturnType<typeof setTimeout>>()
  const autoNextTimers = new Map<number, ReturnType<typeof setTimeout>>()
  const tableDealSeq = new Map<number, number>()
  const tableBlueprints = new Map<number, ReturnType<typeof pickSpotBlueprint>>()
  let timeBankInterval: ReturnType<typeof setInterval> | undefined
  let statusBanner = ''
  let savingSession = false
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

  const ensureActiveSession = async (formatHint: string): Promise<string | null> => {
    if (activeSessionId) return activeSessionId
    if (activeSessionPromise) return activeSessionPromise
    const epochAtStart = sessionEpoch
    activeSessionPromise = (async () => {
      try {
        const created = await apiCreateSession({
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
        if (handle.signal.aborted || epochAtStart !== sessionEpoch) return null
        activeSessionId = created.id
        return created.id
      } catch {
        return null
      } finally {
        activeSessionPromise = null
      }
    })()
    return activeSessionPromise
  }

  const clearTableTimers = (tIdx: number) => {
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
    clearInterval(timeBankInterval)
    timeBankInterval = undefined
    timeRemainingSec = null
  }

  const startTimeBankForActive = () => {
    clearInterval(timeBankInterval)
    timeBankInterval = undefined
    if (!trainerLive || settings.timeBank === 'off') {
      timeRemainingSec = null
      return
    }
    const sec = Number(settings.timeBank.replace('s', '')) || 15
    timeRemainingSec = sec
    timeBankInterval = setInterval(() => {
      if (handle.signal.aborted || !trainerLive) {
        clearInterval(timeBankInterval)
        return
      }
      if (timeRemainingSec === null) return
      if (timeRemainingSec > 1) {
        timeRemainingSec -= 1
        void handle.update()
      } else {
        timeRemainingSec = 0
        clearInterval(timeBankInterval)
        const activeTbl = tables[activeTableIdx]
        if (activeTbl && activeTbl.phase === 'awaiting_action' && activeTbl.spot?.actions[0]) {
          void submitTableAction(activeTableIdx, activeTbl.spot.actions[0].code)
        }
      }
    }, 1000)
  }

  const syncTablesCount = () => {
    const target = settings.tablesCount
    while (tables.length < target) {
      tables.push(createIdleTable(tables.length, settings))
    }
    if (tables.length > target) {
      tables = tables.slice(0, target)
    }
    if (activeTableIdx >= target) activeTableIdx = 0
  }

  const dealNewHandForTable = async (
    tIdx: number,
    fixedBoard?: string[],
    fixedHero?: [string, string],
    blueprintOverride?: ReturnType<typeof pickSpotBlueprint>,
  ) => {
    const tbl = tables[tIdx]
    if (!tbl) return
    clearTableTimers(tIdx)
    const dealSeq = (tableDealSeq.get(tIdx) ?? 0) + 1
    tableDealSeq.set(tIdx, dealSeq)
    tbl.phase = 'loading'
    tbl.error = ''
    tbl.lastDecision = null
    tbl.settlementNote = ''
    tbl.villainRevealed = false
    void handle.update()

    try {
      const bp = blueprintOverride ? { ...blueprintOverride, initialTrail: blueprintOverride.initialTrail.map((x) => ({ ...x })) } : pickSpotBlueprint(settings, gameModes)
      tableBlueprints.set(tIdx, { ...bp, initialTrail: bp.initialTrail.map((x) => ({ ...x })) })
      const reports = bp.flopActions !== undefined && settings.startSpot !== 'preflop' ? await fetchMatchingFlopReports(bp, settings) : []
      if (handle.signal.aborted || tableDealSeq.get(tIdx) !== dealSeq) return
      const boardCards = fixedBoard ?? dealPracticeBoard(settings, reports)
      const boardStr = boardCards.join('')
      const street: TrainerTableState['street'] =
        boardCards.length >= 5 ? 'river' : boardCards.length === 4 ? 'turn' : boardCards.length === 3 ? 'flop' : 'preflop'
      const stackBb =
        settings.startSpot === 'custom'
          ? (settings.customStackBb || Number(bp.depth) || 100)
          : (Number(bp.depth) || settings.customStackBb || 100)

      const heroRangeHint =
        settings.handsMode === 'manual' && settings.manualHands.length > 0
          ? settings.manualHands.join(',')
          : settings.customHeroRange
      const resolved = await resolveTrainerSpotSolution({
        gametype: bp.gametype,
        depth: bp.depth,
        preflopActions: bp.preflopActions,
        flopActions: street === 'preflop' ? '' : bp.flopActions,
        turnActions: bp.turnActions,
        riverActions: bp.riverActions,
        board: boardStr,
        historySpot: bp.historySpot,
        potBb: bp.potBb,
        stackBb,
        actorPos: bp.actorPos,
        villainPos: bp.villainPos,
        heroRelPos: bp.heroRelPos,
        potType: bp.potType,
        isFacingBet: bp.isFacingBet,
        facingBetBb: bp.facingBetBb,
        heroRange: heroRangeHint,
        villainRange: settings.customVillainRange,
        difficulty: settings.difficulty,
      })
      if (handle.signal.aborted || tableDealSeq.get(tIdx) !== dealSeq) return

      const heroHole = fixedHero ?? dealHeroHand(settings, resolved.spot, boardCards)
      const vilRangeForDeal =
        settings.customVillainRange ||
        deriveTrainerDefaultRange(bp.villainPos, bp.potType, street === 'preflop')
      const villainHole = dealVillainHand(boardCards, heroHole, vilRangeForDeal)
      const dice = rollRngDice()

      const callAction = resolved.spot.actions.find((a) => a.kind === 'call')
      const resolvedFacingBetBb = callAction
        ? Number(callAction.sizeBb ?? bp.facingBetBb ?? 0)
        : 0

      totalHandsDealt++
      Object.assign(tbl, {
        handNo: totalHandsDealt,
        phase: 'awaiting_action',
        gametype: bp.gametype,
        format: bp.format,
        depth: bp.depth,
        potType: bp.potType,
        street,
        boardCards,
        heroPos: resolved.spot.actorPos || bp.actorPos,
        villainPos: resolved.spot.villainPos || bp.villainPos,
        heroRelPos: bp.heroRelPos,
        heroHole,
        villainHole,
        villainRevealed: false,
        potBb: resolved.spot.potBb || bp.potBb,
        facingBetBb: resolvedFacingBetBb,
        heroStackBb: resolved.spot.stackBb || stackBb,
        villainStackBb: resolved.spot.stackBb || stackBb,
        preflopActions: bp.preflopActions,
        flopActions: street === 'preflop' ? '' : bp.flopActions,
        turnActions: bp.turnActions,
        riverActions: bp.riverActions,
        historySpot: bp.historySpot,
        spot: resolved.spot,
        rngRoll: dice,
        trail: bp.initialTrail,
        lastDecision: null,
        settlementNote: '',
        sourceMode: resolved.sourceMode,
        error: '',
      })

      if (tIdx === activeTableIdx && resolved.spot.actions.length > 0) {
        freqInputs = Object.fromEntries(resolved.spot.actions.map((a, i) => [a.code, i === 0 ? 100 : 0]))
        startTimeBankForActive()
      }
    } catch (err) {
      if (tableDealSeq.get(tIdx) !== dealSeq) return
      tbl.phase = 'idle'
      tbl.error = err instanceof Error ? err.message : '发牌或求解失败'
    }
    void handle.update()
  }

  const startTrainingSession = async () => {
    stopTimers()
    if (!trainerLive) {
      sessionEpoch++
      activeSessionId = null
      activeSessionPromise = null
      sessionHands = []
      streakCount = 0
    }
    trainerLive = true
    syncTablesCount()
    statusBanner = ''
    await Promise.all(tables.map((_, i) => dealNewHandForTable(i)))
  }

  const repeatCurrentHand = async (tIdx: number) => {
    const tbl = tables[tIdx]
    if (!tbl) return
    const savedBp = tableBlueprints.get(tIdx)
    const initialBoard =
      savedBp && savedBp.initialTrail.every((t) => t.street !== 'turn' && t.street !== 'river')
        ? tbl.boardCards.slice(0, savedBp.preflopActions && !savedBp.flopActions && tbl.boardCards.length === 0 ? 0 : 3)
        : tbl.boardCards
    await dealNewHandForTable(tIdx, [...initialBoard], [...tbl.heroHole] as [string, string], savedBp)
  }

  const recordDecisionPersistence = (tbl: TrainerTableState, res: NonNullable<TrainerTableState['lastDecision']>) => {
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
      id: `${tbl.handNo}-${Date.now()}`,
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
      actionSummary: `${res.chosenLabel} (${res.gradeLabel})`,
      spotUrl,
      timestamp: Date.now(),
    }
    sessionHands = [item, ...sessionHands]

    if (res.grade === 'best' || res.grade === 'correct') {
      streakCount++
      if (streakCount > bestStreak) bestStreak = streakCount
    } else {
      streakCount = 0
    }

    const format = tbl.format || 'Cash'
    const potType = tbl.potType
    const heroPos = tbl.heroPos
    const holeCards = tbl.heroHole.join('')
    const board = tbl.boardCards.join('')
    const actionsSnapshot = tbl.trail.map((step) => ({ ...step }))

    // Ensure session exists and immediately persist decision to SQLite linked to activeSessionId
    const persistTask = (async () => {
      try {
        const sid = await ensureActiveSession(format)
        if (!sid) return
        await apiRecordPracticeHand({
          sessionId: sid,
          format,
          potType,
          heroPos,
          holeCards,
          board,
          grade: res.grade,
          gtoScore: res.gtoScore,
          evLossBb: res.evLossBb,
          evLossPotPct: res.evLossPotPct,
          freqDiffPct: res.freqDiffPct,
          actions: actionsSnapshot,
          spotUrl,
          starred: false,
        })
        await refreshOverallTotals()
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('rwb:practice-updated', { detail: { sessionId: sid } }))
        }
        if (!handle.signal.aborted) void handle.update()
      } catch (err) {
        if (!handle.signal.aborted) {
          statusBanner = err instanceof Error ? `手牌保存失败：${err.message}` : '手牌保存失败'
          void handle.update()
        }
      }
    })().finally(() => {
      pendingPersistPromises = pendingPersistPromises.filter((p) => p !== persistTask)
    })
    pendingPersistPromises.push(persistTask)
  }

  const advanceStreetOrComplete = async (tbl: TrainerTableState, chosenAction: SpotActionItem, dealSeq: number) => {
    if (handle.signal.aborted || !trainerLive || tableDealSeq.get(tbl.tableIndex) !== dealSeq) return

    // End immediately if folded or single-spot mode
    if (chosenAction.kind === 'fold') {
      tbl.phase = 'hand_complete'
      tbl.settlementNote = `Hero 弃牌 (${chosenAction.label}) — 本手结束`
      return
    }
    if (settings.gameMode === 'spot') {
      tbl.phase = 'hand_complete'
      tbl.settlementNote = `单点训练完成：${tbl.lastDecision?.gradeLabel ?? '已评分'}`
      return
    }

    const isCall = chosenAction.kind === 'call'
    const isAgg = chosenAction.kind === 'bet' || chosenAction.kind === 'raise' || chosenAction.kind === 'allin'
    const prevFacing = tbl.facingBetBb || 0
    const heroPutIn = isCall
      ? Number(chosenAction.sizeBb ?? prevFacing)
      : isAgg
        ? Math.min(tbl.heroStackBb, Number(chosenAction.sizeBb ?? 0))
        : 0
    if (heroPutIn > 0) {
      tbl.potBb = Number((tbl.potBb + heroPutIn).toFixed(1))
      tbl.heroStackBb = Math.max(0, Number((tbl.heroStackBb - heroPutIn).toFixed(1)))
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

    applyStreetAddition(chosenAction.code)

    // Street closes immediately if Hero called a bet, OR if Hero checked back IP (closing X-X)
    let streetClosed = isCall || (chosenAction.kind === 'check' && tbl.heroRelPos === 'IP')

    // Otherwise Villain genuinely acts on the current street using GTO solver frequencies!
    if (!streetClosed && tbl.villainStackBb > 0.05) {
      const vilFacingBb = isAgg ? Math.max(0, Number((heroPutIn - prevFacing).toFixed(1))) : 0
      const vilRelPos: 'IP' | 'OOP' = tbl.heroRelPos === 'OOP' ? 'IP' : 'OOP'
      const vilResolved = await resolveTrainerSpotSolution({
        gametype: tbl.gametype,
        depth: tbl.depth,
        preflopActions: tbl.preflopActions,
        flopActions: tbl.flopActions,
        turnActions: tbl.turnActions,
        riverActions: tbl.riverActions,
        board: tbl.boardCards.join(''),
        historySpot: tbl.historySpot,
        potBb: tbl.potBb,
        stackBb: Math.max(1, Math.min(tbl.heroStackBb + heroPutIn, tbl.villainStackBb + prevFacing)),
        actorPos: tbl.villainPos,
        villainPos: tbl.heroPos,
        heroRelPos: vilRelPos,
        potType: tbl.potType,
        isFacingBet: vilFacingBb > 0,
        facingBetBb: vilFacingBb,
        heroRange: settings.customVillainRange,
        villainRange: settings.customHeroRange,
        difficulty: settings.difficulty,
      })
      if (handle.signal.aborted || !trainerLive || tableDealSeq.get(tbl.tableIndex) !== dealSeq) return

      const vAct = sampleSpotActionForHand(vilResolved.spot, tbl.villainHole)
      if (vAct) {
        if (vAct.kind === 'fold') {
          tbl.trail.push({
            street: tbl.street,
            actor: tbl.villainPos,
            label: 'Fold',
            code: 'F',
            potBb: tbl.potBb,
            isHero: false,
          })
          applyStreetAddition('F')
          tbl.phase = 'hand_complete'
          tbl.settlementNote = `对手 (${tbl.villainPos}) 弃牌 — Hero 赢得底池 ${tbl.potBb} BB`
          return
        }

        if (vAct.kind === 'check' || vAct.kind === 'call') {
          const vCallAmt = vAct.kind === 'call' ? Math.min(tbl.villainStackBb, vilFacingBb) : 0
          if (vCallAmt > 0) {
            tbl.potBb = Number((tbl.potBb + vCallAmt).toFixed(1))
            tbl.villainStackBb = Math.max(0, Number((tbl.villainStackBb - vCallAmt).toFixed(1)))
          }
          tbl.trail.push({
            street: tbl.street,
            actor: tbl.villainPos,
            label: vAct.kind === 'call' ? 'Call' : 'Check',
            code: vAct.kind === 'call' ? 'C' : 'X',
            potBb: tbl.potBb,
            isHero: false,
          })
          applyStreetAddition(vAct.kind === 'call' ? 'C' : 'X')
          streetClosed = true
        } else {
          // Villain bets (stabbing after Hero OOP check) or raises Hero's bet -> Hero gets to respond on the SAME street!
          const vRawTarget = Math.min(tbl.villainStackBb + prevFacing, Math.max(vilFacingBb * 2, Number(vAct.sizeBb ?? tbl.potBb * 0.5)))
          const vPutIn = Math.min(tbl.villainStackBb, Math.max(0.5, Number((vRawTarget - prevFacing).toFixed(1))))
          const heroToCall = Math.max(0, Number((vPutIn - vilFacingBb).toFixed(1)))
          tbl.potBb = Number((tbl.potBb + vPutIn).toFixed(1))
          tbl.villainStackBb = Math.max(0, Number((tbl.villainStackBb - vPutIn).toFixed(1)))
          tbl.trail.push({
            street: tbl.street,
            actor: tbl.villainPos,
            label: vAct.label,
            code: vAct.code,
            potBb: tbl.potBb,
            isHero: false,
          })
          applyStreetAddition(vAct.code)

          if (heroToCall > 0 && tbl.heroStackBb > 0.05) {
            tbl.facingBetBb = heroToCall
            tbl.rngRoll = rollRngDice()
            const heroResp = await resolveTrainerSpotSolution({
              gametype: tbl.gametype,
              depth: tbl.depth,
              preflopActions: tbl.preflopActions,
              flopActions: tbl.flopActions,
              turnActions: tbl.turnActions,
              riverActions: tbl.riverActions,
              board: tbl.boardCards.join(''),
              historySpot: tbl.historySpot,
              potBb: tbl.potBb,
              stackBb: Math.max(1, tbl.heroStackBb + heroToCall),
              actorPos: tbl.heroPos,
              villainPos: tbl.villainPos,
              heroRelPos: tbl.heroRelPos,
              potType: tbl.potType,
              isFacingBet: true,
              facingBetBb: heroToCall,
              heroRange: settings.customHeroRange,
              villainRange: settings.customVillainRange,
              difficulty: settings.difficulty,
            })
            if (handle.signal.aborted || !trainerLive || tableDealSeq.get(tbl.tableIndex) !== dealSeq) return
            tbl.spot = heroResp.spot
            tbl.sourceMode = heroResp.sourceMode
            tbl.phase = 'awaiting_action'
            if (tbl.tableIndex === activeTableIdx && heroResp.spot.actions.length > 0) {
              freqInputs = Object.fromEntries(heroResp.spot.actions.map((a, i) => [a.code, i === 0 ? 100 : 0]))
              startTimeBankForActive()
            }
            return
          }
          streetClosed = true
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
      const prefix = tbl.boardCards.length >= 5 ? '摊牌' : '本街结束（全跑出权益优胜）'
      tbl.settlementNote =
        winner === 'hero'
          ? `${prefix}：Hero (${tbl.heroHole.join('')}) 赢得底池 ${tbl.potBb} BB`
          : winner === 'villain'
            ? `${prefix}：对手 (${tbl.villainHole.join('')}) 赢得底池 ${tbl.potBb} BB`
            : `${prefix}：平分底池 ${tbl.potBb} BB`
      return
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
    tbl.facingBetBb = 0
    tbl.rngRoll = rollRngDice()

    const effNextStack = Math.max(1, Math.min(tbl.heroStackBb, tbl.villainStackBb) || 40)

    // If Hero is IP postflop, Villain (OOP) acts first on the new street!
    let nextFacingBetBb = 0
    if (tbl.heroRelPos === 'IP') {
      const vilOopRoot = await resolveTrainerSpotSolution({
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
        heroRange: settings.customVillainRange,
        villainRange: settings.customHeroRange,
        difficulty: settings.difficulty,
      })
      if (handle.signal.aborted || !trainerLive || tableDealSeq.get(tbl.tableIndex) !== dealSeq) return

      const vLead = sampleSpotActionForHand(vilOopRoot.spot, tbl.villainHole)
      if (vLead && (vLead.kind === 'bet' || vLead.kind === 'allin')) {
        const leadAmt = Math.min(tbl.villainStackBb, Math.max(0.5, Number(vLead.sizeBb ?? tbl.potBb * 0.33)))
        tbl.potBb = Number((tbl.potBb + leadAmt).toFixed(1))
        tbl.villainStackBb = Math.max(0, Number((tbl.villainStackBb - leadAmt).toFixed(1)))
        nextFacingBetBb = leadAmt
        tbl.trail.push({
          street: tbl.street,
          actor: tbl.villainPos,
          label: vLead.label,
          code: vLead.code,
          potBb: tbl.potBb,
          isHero: false,
        })
        applyStreetAddition(vLead.code)
      } else {
        tbl.trail.push({
          street: tbl.street,
          actor: tbl.villainPos,
          label: 'Check',
          code: 'X',
          potBb: tbl.potBb,
          isHero: false,
        })
        applyStreetAddition('X')
      }
    }

    tbl.facingBetBb = nextFacingBetBb
    const resolved = await resolveTrainerSpotSolution({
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
      heroRange: settings.customHeroRange,
      villainRange: settings.customVillainRange,
      difficulty: settings.difficulty,
    })
    if (handle.signal.aborted || !trainerLive || tableDealSeq.get(tbl.tableIndex) !== dealSeq) return
    tbl.spot = resolved.spot
    tbl.sourceMode = resolved.sourceMode
    tbl.phase = 'awaiting_action'
    if (tbl.tableIndex === activeTableIdx && resolved.spot.actions.length > 0) {
      freqInputs = Object.fromEntries(resolved.spot.actions.map((a, i) => [a.code, i === 0 ? 100 : 0]))
      startTimeBankForActive()
    }
  }

  const submitTableAction = async (tIdx: number, actionCode: string) => {
    const tbl = tables[tIdx]
    if (!tbl || !tbl.spot || tbl.phase !== 'awaiting_action') return
    clearInterval(timeBankInterval)
    timeBankInterval = undefined
    timeRemainingSec = null
    clearTableTimers(tIdx)
    const dealSeq = tableDealSeq.get(tIdx) ?? 0

    const chosenAct = tbl.spot.actions.find((a) => a.code === actionCode) ?? tbl.spot.actions[0]
    if (!chosenAct) return

    const res = gradeTrainerDecision({
      spot: tbl.spot,
      heroHole: tbl.heroHole,
      chosenCode: chosenAct.code,
      rngMode: settings.rngMode,
      rngRoll: tbl.rngRoll,
    })

    tbl.lastDecision = res
    tbl.trail.push({
      street: tbl.street,
      actor: tbl.heroPos,
      label: chosenAct.label,
      code: chosenAct.code,
      potBb: tbl.potBb,
      isHero: true,
      grade: res.grade,
      evLossBb: res.evLossBb,
    })
    tbl.phase = 'after_action'
    recordDecisionPersistence(tbl, res)
    void handle.update()

    // Respect session hand target limit
    if (settings.sessionHandsLimit > 0 && sessionHands.length >= settings.sessionHandsLimit) {
      tbl.phase = 'hand_complete'
      tbl.settlementNote = `已达成目标 ${settings.sessionHandsLimit} 手训练！请停止并保存 Session。`
      stopDialog?.showModal()
      void handle.update()
      return
    }

    const delayMs = settings.gameSpeed === 'instant' ? 60 : settings.gameSpeed === 'fast' ? 280 : 650
    const aTimer = setTimeout(async () => {
      actionTimers.delete(tIdx)
      if (handle.signal.aborted || !trainerLive || tableDealSeq.get(tIdx) !== dealSeq) return
      try {
        await advanceStreetOrComplete(tbl, chosenAct, dealSeq)
      } catch (err) {
        if (tableDealSeq.get(tIdx) !== dealSeq) return
        tbl.phase = 'hand_complete'
        tbl.error = err instanceof Error ? err.message : '推进回合失败'
      }
      if (tableDealSeq.get(tIdx) !== dealSeq) return
      void handle.update()

      if (tbl.phase === 'hand_complete' && settings.autoNextHand !== 'off') {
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
    const tbl = tables[tIdx]
    if (!tbl || !tbl.spot || tbl.phase !== 'awaiting_action') return
    clearInterval(timeBankInterval)
    timeBankInterval = undefined
    timeRemainingSec = null
    clearTableTimers(tIdx)
    const dealSeq = tableDealSeq.get(tIdx) ?? 0
    const res = gradeFrequencyInput({
      spot: tbl.spot,
      heroHole: tbl.heroHole,
      userFreqs: freqInputs,
    })
    tbl.lastDecision = res
    tbl.trail.push({
      street: tbl.street,
      actor: tbl.heroPos,
      label: res.chosenLabel,
      code: res.chosenCode,
      potBb: tbl.potBb,
      isHero: true,
      grade: res.grade,
      evLossBb: res.evLossBb,
    })
    tbl.phase = 'hand_complete'
    tbl.settlementNote = `频率输入评分：${res.gtoScore}%（频率差异 ${res.freqDiffPct}%）`
    recordDecisionPersistence(tbl, res)
    void handle.update()
    if (settings.sessionHandsLimit > 0 && sessionHands.length >= settings.sessionHandsLimit) {
      tbl.settlementNote = `已达成目标 ${settings.sessionHandsLimit} 手训练！请停止并保存 Session。`
      stopDialog?.showModal()
      void handle.update()
      return
    }
    if (settings.autoNextHand !== 'off') {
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
    stopTimers()
    savingSession = true
    void handle.update()
    try {
      if (activeSessionPromise) {
        await activeSessionPromise
      }
      if (pendingPersistPromises.length > 0) {
        await Promise.allSettled([...pendingPersistPromises])
      }
      const n = sessionHands.length
      if (n > 0) {
        const sessionName = activeDrill ? activeDrill.name : `${settings.preflopAction} · ${settings.depth}bb Session`
        const avgScore = (sessionHands.reduce((s, x) => s + x.gtoScore, 0) / n).toFixed(1)
        if (activeSessionId) {
          await apiPatchSession(activeSessionId, { name: sessionName })
        } else {
          const counts = { best: 0, correct: 0, inaccuracy: 0, mistake: 0, blunder: 0 }
          let scoreSum = 0
          let evLossSum = 0
          let freqSum = 0
          for (const h of sessionHands) {
            counts[h.grade]++
            scoreSum += h.gtoScore
            evLossSum += h.evLossBb
            freqSum += h.freqDiffPct
          }
          await apiCreateSession({
            drillId: activeDrill?.id ?? null,
            name: sessionName,
            format: tables[0]?.format || 'Cash',
            handsCount: n,
            movesCount: n,
            mistakesCount: counts.mistake + counts.blunder,
            gtoScoreAvg: Number((scoreSum / n).toFixed(1)),
            evLossTotal: Number(evLossSum.toFixed(2)),
            evLossAvg: Number((evLossSum / n).toFixed(2)),
            freqDiffAvg: Number((freqSum / n).toFixed(1)),
            starred: false,
            gradingCounts: counts,
          })
        }
        await refreshOverallTotals()
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('rwb:practice-updated', { detail: { sessionId: activeSessionId } }))
        }
        statusBanner = `已保存本次训练 Session（${n} 手，平均 GTO 分数 ${avgScore}%）`
      }
      trainerLive = false
      sessionEpoch++
      activeSessionId = null
      activeSessionPromise = null
      sessionHands = []
      streakCount = 0
      tables = tables.map((_, i) => createIdleTable(i, settings))
      closeTopLayerDialog(stopDialog)
    } catch (err) {
      statusBanner = err instanceof Error ? err.message : '保存 Session 失败'
    } finally {
      savingSession = false
      void handle.update()
    }
  }

  const applyDrill = async (drill: PracticeDrillItem, autoStart = true) => {
    if (activeDrill?.id !== drill.id && (activeSessionId || activeSessionPromise || sessionHands.length > 0)) {
      sessionEpoch++
      activeSessionId = null
      activeSessionPromise = null
      sessionHands = []
      streakCount = 0
    }
    activeDrill = drill
    try {
      const cfg = JSON.parse(drill.configJson || '{}') as Record<string, unknown>
      settings = {
        ...settings,
        ...(cfg.gametype ? { gametype: String(cfg.gametype) } : {}),
        ...(cfg.depth ? { depth: String(cfg.depth) } : {}),
        ...(cfg.startSpot ? { startSpot: cfg.startSpot as TrainerSettings['startSpot'] } : {}),
        ...(cfg.potType ? { preflopAction: cfg.potType as TrainerSettings['preflopAction'] } : {}),
        ...(cfg.heroPos ? { heroPos: cfg.heroPos as TrainerSettings['heroPos'] } : {}),
        ...(cfg.villainPos ? { villainPos: cfg.villainPos as TrainerSettings['villainPos'] } : {}),
        ...(cfg.preflopActions ? { customPreflopActions: String(cfg.preflopActions) } : {}),
      }
      statusBanner = `已加载预设：${drill.name}`
    } catch {
      statusBanner = `已加载预设：${drill.name}`
    }
    if (autoStart) await startTrainingSession()
    else void handle.update()
  }

  const findDrillById = async (drillId: string): Promise<PracticeDrillItem | undefined> => {
    try {
      const res = await apiListDrills({ type: 'all' })
      if (handle.signal.aborted) return undefined
      return res.results.find((d) => d.id === drillId)
    } catch {
      return undefined
    }
  }

  // Browser hydration + keyboard shortcuts (1/2/3/4, e, r, Shift+S)
  handle.queueTask(async () => {
    if (handle.signal.aborted) return
    handle.signal.addEventListener('abort', stopTimers, { once: true })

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

      if (e.shiftKey && (e.key === 'S' || e.key === 's')) {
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
      } else if (['1', '2', '3', '4'].includes(e.key) && tbl.phase === 'awaiting_action' && tbl.spot) {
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
      const fixedBoard = urlInit.boardStr
        ? Array.from({ length: Math.floor(urlInit.boardStr.length / 2) }, (_, i) => urlInit.boardStr.slice(i * 2, i * 2 + 2))
        : undefined
      const fixedHero =
        urlInit.heroCardsStr.length >= 4
          ? ([urlInit.heroCardsStr.slice(0, 2), urlInit.heroCardsStr.slice(2, 4)] as [string, string])
          : undefined
      trainerLive = true
      syncTablesCount()
      await dealNewHandForTable(0, fixedBoard, fixedHero)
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
          const fixedBoard = nextInit.boardStr
            ? Array.from({ length: Math.floor(nextInit.boardStr.length / 2) }, (_, i) => nextInit.boardStr.slice(i * 2, i * 2 + 2))
            : undefined
          const fixedHero =
            nextInit.heroCardsStr.length >= 4
              ? ([nextInit.heroCardsStr.slice(0, 2), nextInit.heroCardsStr.slice(2, 4)] as [string, string])
              : undefined
          trainerLive = true
          syncTablesCount()
          await dealNewHandForTable(0, fixedBoard, fixedHero)
        } else {
          void handle.update()
        }
      })
    }

    const activeTbl = tables[activeTableIdx] ?? tables[0]
    const activeSpot = activeTbl?.spot
    const activeHoleStrat = activeSpot && activeTbl ? lookupHandStrategy(activeSpot, activeTbl.heroHole) : null
    const rngTarget =
      activeSpot && activeTbl && settings.rngMode !== 'off' && activeHoleStrat
        ? resolveRngTargetAction(activeSpot.actions, activeHoleStrat.probs, activeTbl.rngRoll, settings.rngMode)
        : null

    const sessionTotal = sessionHands.length
    const sessionAvgScore = sessionTotal ? (sessionHands.reduce((s, x) => s + x.gtoScore, 0) / sessionTotal).toFixed(1) : '—'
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
      : '/solutions?strategy_view=strategy'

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
    const onFreqInputsInput = (act: SpotActionItem, e: Dispatched<Event, HTMLInputElement>) => {
      freqInputs = { ...freqInputs, [act.code]: Number(e.currentTarget.value) }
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
      <section id="practice" data-view="practice" class="rw-trainer-shell" aria-label="GTO 训练器">
        {/* LEFT SIDEBAR: Full Practice Presets (Drills) Management */}
        <PracticeDrillsSidebar
          activeDrillId={activeDrill?.id ?? null}
          gameModes={gameModes}
          onNavigate={handle.props.onNavigate}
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

        {/* CENTER RIVERBENCH */}
        <div class="rw-trainer-stage flex flex-col gap-3 min-w-0">
          {/* Top Context & Action Bar */}
          <TrainerStageHeader
            activeTbl={activeTbl}
            settings={settings}
            sessionHands={sessionHands}
            timeRemainingSec={timeRemainingSec}
            onOpenSettings={() => settingsDialog?.showModal()}
            trainerLive={trainerLive}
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
            freqInputs={freqInputs}
            submitFrequencyAction={submitFrequencyAction}
            actionToneColor={actionToneColor}
            submitTableAction={submitTableAction}
            dealNewHandForTable={dealNewHandForTable}
            repeatCurrentHand={repeatCurrentHand}
            onActiveTableIdxClick={onActiveTableIdxClick}
            onFreqInputsInput={onFreqInputsInput}
          />
        </div>

        {/* RIGHT LIVE INSPECTOR */}
        <TrainerInspector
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
        />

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
            syncTablesCount()
            void handle.update()
          }}
          onReset={() => {
            settings = { ...DEFAULT_TRAINER_SETTINGS, specificBoard: ['', '', '', '', ''], manualHands: [] }
            syncTablesCount()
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
          sessionTotal={sessionTotal}
          sessionAvgScore={sessionAvgScore}
          sessionEvLoss={sessionEvLoss}
          savingSession={savingSession}
          stopAndSaveSession={stopAndSaveSession}
          setStopDialogRef={(el) => {
            stopDialog = el
          }}
        />
      </section>
    )
  }
}
