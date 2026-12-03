import type { HandProgressionState, CurrentStreetStatus, StreetActionAnalysis } from './hand-progression/types.ts'
import { inferPlayersCountFromGametype, orderPostflopPositions } from './hand-progression/positions.ts'
import { analyzePreflopActions } from './hand-progression/preflop.ts'
import { parseBoardCards } from './hand-progression/board.ts'
import { simulatePostflopStreet } from './hand-progression/postflop.ts'

export type {
  StreetCloseReason,
  StreetActionAnalysis,
  CurrentStreetStatus,
  PreflopStepInfo,
  PreflopActionAnalysis,
  PostflopStepInfo,
  PostflopStreetSimulation,
  HandProgressionState,
} from './hand-progression/types.ts'
export {
  RANKS_DESC,
  SUITS,
  parseBoardCards,
  formatBoardCompact,
  getUnusedDeckCards,
  pickRandomNextBoardCard,
  pickRandomFlopBoard,
} from './hand-progression/board.ts'
export {
  POSTFLOP_SEAT_ORDER,
  orderPostflopPositions,
  holdemActorRole,
  formatPostflopSeatLabel,
  getTableSeatsForPlayers,
  inferPlayersCountFromGametype,
} from './hand-progression/positions.ts'
export {
  DEFAULT_HOLDEM_BET_PCTS,
  postflopCommitmentTarget,
  simulatePostflopStreet,
  analyzeStreetActions,
  ensureClosedNonFoldStreet,
} from './hand-progression/postflop.ts'
export { analyzePreflopActions } from './hand-progression/preflop.ts'
export {
  derivePreflopRangeForSeat,
  UNMODELED_HOLDEM_COMBO_WEIGHT,
  estimateStudyPreflopRangeForSeat,
  derivePostflopRangesFromPreflop,
} from './hand-progression/ranges.ts'

export function simulateHandProgression(params: {
  gametype: string
  depth: string | number
  playersCount?: number
  preflopActions?: string
  flopActions?: string
  turnActions?: string
  riverActions?: string
  board?: string
  fallbackPotBb?: number
  fallbackStackBb?: number
}): HandProgressionState {
  const depthVal = Math.max(1, Number(params.depth) || 100)
  const playersCount = params.playersCount ?? inferPlayersCountFromGametype(params.gametype)
  const preflop = analyzePreflopActions(params.preflopActions ?? '', playersCount, depthVal, params.gametype)
  const boardCount = parseBoardCards(params.board ?? '').length

  let flopStartSeats: string[]
  let flopStartPotBb: number
  let flopStartStacks: Record<string, number>

  if (preflop.readyForFlop && preflop.activePositions.length >= 2) {
    flopStartSeats = orderPostflopPositions(preflop.activePositions)
    flopStartPotBb = preflop.potBb
    flopStartStacks = { ...preflop.remainingBySeat }
  } else {
    if (preflop.activePositions.length >= 2) {
      const ordered = orderPostflopPositions(preflop.activePositions)
      flopStartSeats = [ordered[0]!, ordered[ordered.length - 1]!]
    } else {
      flopStartSeats = ['OOP', 'IP']
    }
    flopStartPotBb =
      params.fallbackPotBb ?? (preflop.tokens.length > 0 ? preflop.potBb : 6)
    const customStack = params.fallbackStackBb ?? depthVal
    flopStartStacks = Object.fromEntries(flopStartSeats.map((s) => [s, customStack]))
  }

  const isMultiwayPreflop = preflop.readyForFlop && flopStartSeats.length >= 3
  const basePotType =
    preflop.raisesCount === 0
      ? preflop.steps.some((s) => s.kind === 'call')
        ? 'Limped'
        : 'Unopened'
      : preflop.raisesCount === 1
        ? 'SRP'
        : preflop.raisesCount === 2
          ? '3bet'
          : '4bet+'

  const potLimit = /^PLO/i.test(params.gametype)
  const flop =
    boardCount >= 3
      ? simulatePostflopStreet(params.flopActions ?? '', flopStartSeats, flopStartPotBb, flopStartStacks, potLimit)
      : simulatePostflopStreet('', flopStartSeats, flopStartPotBb, flopStartStacks, potLimit)

  const turn =
    boardCount >= 4 && flop.reason !== 'fold'
      ? simulatePostflopStreet(params.turnActions ?? '', flop.activePositions, flop.potBb, flop.remainingBySeat, potLimit)
      : simulatePostflopStreet('', flop.activePositions, flop.potBb, flop.remainingBySeat, potLimit)

  const river =
    boardCount >= 5 && flop.reason !== 'fold' && turn.reason !== 'fold'
      ? simulatePostflopStreet(params.riverActions ?? '', turn.activePositions, turn.potBb, turn.remainingBySeat, potLimit)
      : simulatePostflopStreet('', turn.activePositions, turn.potBb, turn.remainingBySeat, potLimit)

  for (const [round, action, dealt] of [
    [flop, params.flopActions, boardCount >= 3],
    [turn, params.turnActions, boardCount >= 4 && flop.closed && flop.reason !== 'fold'],
    [river, params.riverActions, boardCount >= 5 && turn.closed && turn.reason !== 'fold' && flop.reason !== 'fold'],
  ] as const) {
    if (!dealt && action?.trim()) round.invalidAction ??= action.split('-')[0]
  }
  const street: HandProgressionState['street'] =
    boardCount < 3
      ? 'preflop'
      : boardCount === 3 || flop.reason === 'fold'
        ? 'flop'
        : boardCount === 4 || turn.reason === 'fold'
          ? 'turn'
          : 'river'

  const allFoldedPositions = new Set<string>(preflop.folded)
  if (boardCount >= 3) {
    for (const p of flop.folded) allFoldedPositions.add(p)
  }
  if (boardCount >= 4 && flop.reason !== 'fold') {
    for (const p of turn.folded) allFoldedPositions.add(p)
  }
  if (boardCount >= 5 && flop.reason !== 'fold' && turn.reason !== 'fold') {
    for (const p of river.folded) allFoldedPositions.add(p)
  }

  if (street === 'preflop') {
    const actor = preflop.actorPos
    const actorIdx = actor ? preflop.seats.indexOf(actor) : -1
    const actorRemaining = actor ? (preflop.remainingBySeat[actor] ?? depthVal) : depthVal
    return {
      gametype: params.gametype, board: params.board ?? '',
      preflop,
      isMultiwayPreflop,
      flopStartSeats,
      flopStartPotBb,
      flopStartStacks,
      flop,
      turn,
      river,
      street: 'preflop',
      currentPotBb: preflop.potBb,
      currentActivePositions: preflop.activePositions,
      allFoldedPositions,
      remainingBySeat: Object.fromEntries(
        preflop.seats.map((s) => [s, Number((preflop.remainingBySeat[s] ?? depthVal).toFixed(2))]),
      ),
      currentStreetCommittedBySeat: preflop.committed,
      actorPos: actor,
      villainPos: preflop.villainPos,
      facingBetBb:
        actor && !preflop.closed
          ? Math.max(0, Number((preflop.highestBet - (preflop.committed[actor] ?? 0)).toFixed(2)))
          : 0,
      actorStreetStartStackBb: actorIdx >= 0 ? depthVal : depthVal,
      actorStackBeforeBb: Number(actorRemaining.toFixed(2)),
      currentEffectiveStackBb: Number(actorRemaining.toFixed(2)),
      potType: basePotType,
    }
  }

  const activeSim = street === 'flop' ? flop : street === 'turn' ? turn : river
  const streetStartStacks =
    street === 'flop' ? flopStartStacks : street === 'turn' ? flop.remainingBySeat : turn.remainingBySeat
  const remainingBySeat: Record<string, number> = {}
  for (const s of preflop.seats) {
    if (activeSim.remainingBySeat[s] !== undefined) {
      remainingBySeat[s] = Number(activeSim.remainingBySeat[s]!.toFixed(2))
    } else if (turn.remainingBySeat[s] !== undefined && boardCount >= 4) {
      remainingBySeat[s] = Number(turn.remainingBySeat[s]!.toFixed(2))
    } else if (flop.remainingBySeat[s] !== undefined) {
      remainingBySeat[s] = Number(flop.remainingBySeat[s]!.toFixed(2))
    } else {
      remainingBySeat[s] = Number((preflop.remainingBySeat[s] ?? depthVal).toFixed(2))
    }
  }
  for (const [k, v] of Object.entries(activeSim.remainingBySeat)) {
    if (remainingBySeat[k] === undefined) remainingBySeat[k] = Number(v.toFixed(2))
  }

  const activeList = activeSim.activePositions
  const actorPos = activeSim.actorPos
  const primaryVillain =
    activeSim.lastAggressorPos && activeSim.lastAggressorPos !== actorPos && activeList.includes(activeSim.lastAggressorPos)
      ? activeSim.lastAggressorPos
      : preflop.lastAggressorPos &&
          preflop.lastAggressorPos !== actorPos &&
          activeList.includes(preflop.lastAggressorPos)
        ? preflop.lastAggressorPos
        : actorPos === activeList[activeList.length - 1]
          ? (activeList[0] ?? 'OOP')
          : (activeList[activeList.length - 1] ?? 'IP')

  const actorStreetStart = actorPos
    ? (streetStartStacks[actorPos] ?? depthVal)
    : (activeList[0] ? (streetStartStacks[activeList[0]] ?? depthVal) : depthVal)
  const otherMaxStreetStart = activeList
    .filter((p) => p !== actorPos)
    .reduce((mx, p) => Math.max(mx, streetStartStacks[p] ?? 0), 0)
  const effectiveStreetStart =
    otherMaxStreetStart > 0 ? Math.min(actorStreetStart, otherMaxStreetStart) : actorStreetStart
  const actorNowRemaining = actorPos
    ? (activeSim.remainingBySeat[actorPos] ?? effectiveStreetStart)
    : Math.max(
        0,
        ...activeList.map((p) => activeSim.remainingBySeat[p] ?? 0),
      )

  const potType =
    activeList.length >= 3 ? `${activeList.length}人底池 · ${basePotType}` : basePotType

  return {
    gametype: params.gametype, board: params.board ?? '',
    preflop,
    isMultiwayPreflop,
    flopStartSeats,
    flopStartPotBb,
    flopStartStacks,
    flop,
    turn,
    river,
    street,
    currentPotBb: activeSim.potBb,
    currentActivePositions: activeList,
    allFoldedPositions,
    remainingBySeat,
    currentStreetCommittedBySeat: activeSim.committed,
    actorPos,
    villainPos: primaryVillain,
    facingBetBb: activeSim.facingBetBb,
    actorStreetStartStackBb: Number(Math.max(0, effectiveStreetStart).toFixed(2)),
    actorStackBeforeBb: Number(Math.max(0, actorNowRemaining).toFixed(2)),
    currentEffectiveStackBb: Number(Math.max(0, actorNowRemaining).toFixed(2)),
    potType,
  }
}

export function streetStatusFromProgression(boardCount: number, hand: HandProgressionState): CurrentStreetStatus {
  const street = hand.street
  if (street === 'preflop') {
    const pf = hand.preflop
    const analysis: StreetActionAnalysis = {
      tokens: pf.tokens,
      normalized: pf.normalized,
      closed: pf.closed,
      reason: pf.closeReason,
      hasAggression: pf.raisesCount > 0,
    }
    return {
      street, boardCount, analysis,
      actionsStr: pf.normalized, closed: pf.closed, reason: pf.closeReason,
      needsNextStreetCard: pf.readyForFlop,
      nextStreet: pf.readyForFlop ? 'flop' : null,
      isHandComplete: pf.closed && pf.closeReason === 'fold',
    }
  }
  const sim = hand[street]
  const analysis: StreetActionAnalysis = {
    tokens: sim.tokens,
    normalized: sim.normalized,
    closed: sim.closed,
    reason: sim.reason,
    hasAggression: sim.hasAggression,
  }
  const endsStreet = sim.closed && (sim.reason === 'check_check' || sim.reason === 'call')
  const nextStreet = !endsStreet ? null : street === 'flop' ? 'turn' : street === 'turn' ? 'river' : null
  return {
    street, boardCount, analysis, nextStreet,
    actionsStr: sim.normalized, closed: sim.closed, reason: sim.reason,
    needsNextStreetCard: nextStreet !== null,
    isHandComplete: sim.closed && (street === 'river' || sim.reason === 'fold'),
  }
}

export function getCurrentStreetStatus(params: {
  board: string
  preflopActions?: string
  flopActions?: string
  turnActions?: string
  riverActions?: string
  playersCount?: number
  depth?: string | number
  gametype?: string
}): CurrentStreetStatus {
  const hand = simulateHandProgression({ ...params, gametype: params.gametype ?? '', depth: params.depth ?? 100 })
  return streetStatusFromProgression(parseBoardCards(params.board).length, hand)
}

// Native compact games use milli-BB. Reconstruct the two remaining seats and
// keep the contributions of players who folded in the external dead pot.
export function headsUpBettingNode(state: HandProgressionState) {
  if (state.street === 'preflop' || !state.preflop.readyForFlop || state.currentActivePositions.length !== 2 || !state.actorPos) return
  const round = state[state.street]
  const chips = (bb: number) => Math.round(1000 * bb)
  const ante = chips(state.preflop.potBb) - Object.values(state.preflop.committed).reduce((sum, bb) => sum + chips(bb), 0)
  const seats = state.currentActivePositions.map(pos => {
    const dead = pos === 'BB' ? ante : 0
    const street = chips(round.committed[pos]!)
    let committed = dead + chips(state.preflop.committed[pos]!)
    for (const name of ['flop', 'turn', 'river'] as const) {
      committed += chips(state[name].committed[pos] ?? 0)
      if (name === state.street) break
    }
    const last = round.lastActed[pos]
    return { behind: chips(round.remainingBySeat[pos]!), committed, street, dead, lastActed: last === undefined ? -1 : chips(last) }
  })
  return { seats, price: chips(round.highestBet), increment: chips(round.lastFullRaise),
    raises: round.steps.filter(step => ['bet', 'raise', 'allin'].includes(step.kind)).length,
    deadPot: chips(round.potBb) - seats.reduce((sum, seat) => sum + seat.committed, 0) }
}
