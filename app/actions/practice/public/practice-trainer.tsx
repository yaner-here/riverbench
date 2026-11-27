import { attrs, on, ref } from 'remix/component'
import type { Handle } from 'remix/component'

import { grid } from '../../../data/public/poker.js'
import { closeTopLayerDialog, handleDialogBackdropClick, isImeComposing } from '../../../ui/public/dialog-utils.ts'
import { CardMini, GradeBadgeIcon, parseCardCode } from '../../../ui/public/icons.tsx'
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
  GRADE_META,
  parseTrainerUrlParams,
  PREFLOP_ACTION_OPTIONS,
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
          onOpenSettings={() => settingsDialog?.showModal()}
        />

        {/* CENTER RIVERBENCH */}
        <div class="rw-trainer-stage flex flex-col gap-3 min-w-0">
          {/* Top Context & Action Bar */}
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
                  mix={on('click', () => {
                    if (settings.rngMode === 'off') {
                      settings = { ...settings, rngMode: 'large' }
                      if (activeTbl) activeTbl.rngRoll = rollRngDice()
                    } else if (trainerLive && activeTbl) {
                      activeTbl.rngRoll = rollRngDice()
                    } else {
                      settings = { ...settings, rngMode: 'off' }
                    }
                    void handle.update()
                  })}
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
                class="rw-btn rw-btn-sm rw-btn-outline"
                mix={on('click', () => settingsDialog?.showModal())}
              >
                所有设置
              </button>

              {trainerLive ? (
                <button
                  type="button"
                  data-tst="btn-stop-session"
                  class="rw-btn rw-btn-sm rw-btn-secondary"
                  mix={on('click', () => stopDialog?.showModal())}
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

          {statusBanner ? (
            <div role="status" class="rounded-lg border border-primary-main/30 bg-paper-elevation2 px-3 py-2 text-[12px] text-primary-main">
              {statusBanner}
            </div>
          ) : null}

          {/* Multi-Table Grid (1 to 4 simultaneous tables) */}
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
                  mix={on('click', () => {
                    if (activeTableIdx !== tIdx) {
                      activeTableIdx = tIdx
                      void handle.update()
                    }
                  })}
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
                      <div class="flex items-center gap-2 flex-wrap">
                        <select
                          aria-label="快速选择翻前行动"
                          value={settings.preflopAction}
                          class="rounded border border-white/15 bg-paper-elevation4 px-2.5 py-1.5 text-[12px]"
                          mix={on('change', (e) => {
                            settings = { ...settings, preflopAction: e.currentTarget.value as TrainerSettings['preflopAction'] }
                            void handle.update()
                          })}
                        >
                          {PREFLOP_ACTION_OPTIONS.map((o) => (
                            <option key={o.value} value={o.value}>{o.label}</option>
                          ))}
                        </select>

                        <div class="rw-toggle-group">
                          {(
                            [
                              ['preflop', '翻前'],
                              ['flop', '翻牌'],
                            ] as const
                          ).map(([val, label]) => (
                            <button
                              key={val}
                              type="button"
                              class="rw-toggle-btn"
                              aria-pressed={settings.startSpot === val}
                              mix={on('click', () => {
                                settings = { ...settings, startSpot: val }
                                void handle.update()
                              })}
                            >
                              {label}
                            </button>
                          ))}
                        </div>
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
                                mix={on('input', (e) => {
                                  freqInputs = { ...freqInputs, [act.code]: Number(e.currentTarget.value) }
                                  void handle.update()
                                })}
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
        </div>

        {/* RIGHT LIVE INSPECTOR */}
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
                mix={on('click', () => {
                  rightTab = id
                  void handle.update()
                })}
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
                      <div class="grid grid-cols-13 gap-[1px]" aria-label="检查器策略矩阵">
                        {grid.map((hc) => {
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
                        })}
                      </div>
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
                      mix={on('click', (e) => {
                        if (handle.props.onNavigate && activeSessionId) {
                          e.preventDefault()
                          handle.props.onNavigate('hands', `sessionId=${encodeURIComponent(activeSessionId)}`)
                        }
                      })}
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
                        mix={on('click', (e) => {
                          if (handle.props.onNavigate && activeSessionId) {
                            e.preventDefault()
                            handle.props.onNavigate('sessions', '', activeSessionId)
                          }
                        })}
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
                      mix={on('click', (e) => {
                        if (handle.props.onNavigate) {
                          e.preventDefault()
                          handle.props.onNavigate('stats')
                        }
                      })}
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
        <dialog
          class="rw-dialog"
          aria-label="结束本次训练"
          mix={[
            attrs({ closedby: 'any' } as Record<string, string>),
            ref((el) => {
              stopDialog = el
            }),
            on('click', (e) => {
              handleDialogBackdropClick(e, () => closeTopLayerDialog(stopDialog))
            }),
          ]}
        >
          <div class="w-[min(440px,92vw)] p-5 flex flex-col gap-4">
            <h2 class="text-[18px] font-bold">停止 Session 并保存结果？</h2>
            <div class="rw-surface-2 p-3 grid grid-cols-3 gap-2 text-[12px] tabular-nums">
              <div>
                <div class="text-text-secondary text-[11px]">手牌数</div>
                <strong>{sessionTotal}</strong>
              </div>
              <div>
                <div class="text-text-secondary text-[11px]">GTO 得分</div>
                <strong class="text-primary-main">{sessionAvgScore}%</strong>
              </div>
              <div>
                <div class="text-text-secondary text-[11px]">EV 损失</div>
                <strong class="text-error-main">{sessionEvLoss} bb</strong>
              </div>
            </div>
            <div class="flex justify-end gap-2">
              <button type="button" class="rw-btn rw-btn-md rw-btn-outline" mix={on('click', () => closeTopLayerDialog(stopDialog))}>
                继续训练
              </button>
              <button
                type="button"
                disabled={savingSession}
                data-tst="btn-confirm-stop-session"
                class="rw-btn rw-btn-md rw-btn-primary"
                mix={on('click', () => {
                  void stopAndSaveSession()
                })}
              >
                {savingSession ? '正在保存…' : '停止并保存'}
              </button>
            </div>
          </div>
        </dialog>
      </section>
    )
  }
}
