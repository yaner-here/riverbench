import {
  inferPlayersCountFromGametype,
  parseBoardCards,
  simulateHandProgression,
  orderPostflopPositions,
} from '../../../../data/public/hand-progression.ts'
import type { SpotSolutionModel } from '../../../../data/public/spot-solution.ts'

export interface TableSeatInfo {
  pos: string
  isHero: boolean
  isVillain: boolean
  isFolded: boolean
  isDealer: boolean
  committedBb: number
  remainingBb: number
  lastAction?: string
}

export function buildTableSeatsState(params: {
  spot: SpotSolutionModel
  playersCount?: number
  closed?: boolean
}): TableSeatInfo[] {
  const { spot, closed = false } = params
  const playersCount = params.playersCount ?? inferPlayersCountFromGametype(spot.gametype)
  const depthVal = Number(spot.depth) || 100
  const isPostflop = spot.street !== 'preflop' && parseBoardCards(spot.board).length >= 3
  const prog = simulateHandProgression({
    gametype: spot.gametype,
    depth: depthVal,
    playersCount,
    preflopActions: spot.preflopActions,
    flopActions: spot.flopActions,
    turnActions: spot.turnActions,
    riverActions: spot.riverActions,
    board: isPostflop ? spot.board : '',
    fallbackPotBb: spot.potBb,
    fallbackStackBb: spot.stackBb,
  })
  const pf = prog.preflop
  const activePF = prog.currentActivePositions

  let resolvedActorPos = spot.actorPos
  let resolvedVillainPos = spot.villainPos
  if (isPostflop) {
    if (prog.actorPos && prog.preflop.readyForFlop && prog.flopStartSeats.length >= 3) {
      resolvedActorPos = prog.actorPos
      resolvedVillainPos = prog.villainPos
    } else if ((spot.actorPos === 'OOP' || spot.actorPos === 'IP') && activePF.length >= 2) {
      const orderedActive = orderPostflopPositions(activePF)
      const oopPos = orderedActive[0]!
      const ipPos = orderedActive[orderedActive.length - 1]!
      resolvedActorPos = spot.actorPos === 'OOP' ? oopPos : ipPos
      resolvedVillainPos = spot.actorPos === 'OOP' ? ipPos : oopPos
    }
  }

  const activeStreetSim =
    spot.street === 'flop' ? prog.flop : spot.street === 'turn' ? prog.turn : spot.street === 'river' ? prog.river : null

  return pf.seats.map((pos) => {
    const isFolded = prog.allFoldedPositions.has(pos)
    const committedPreflop = pf.committed[pos] ?? 0
    const isHero = !isFolded && !closed && resolvedActorPos === pos
    const isVillain =
      !isHero &&
      !isFolded &&
      (resolvedVillainPos === pos ||
        (!pf.closed && pf.lastAggressorPos === pos) ||
        (activePF.length === 2 && activePF.includes(pos) && resolvedActorPos !== pos))
    const remainingBb =
      isPostflop && pf.readyForFlop
        ? (prog.remainingBySeat[pos] ?? spot.stackBb)
        : isPostflop
          ? spot.stackBb
          : Math.max(0, Number((depthVal - committedPreflop).toFixed(1)))
    const streetCommitted = prog.street === spot.street ? (prog.currentStreetCommittedBySeat[pos] ?? 0) : 0

    return {
      pos,
      isHero,
      isVillain,
      isFolded,
      isDealer: pos === 'BTN',
      committedBb: streetCommitted,
      remainingBb,
      lastAction:
        (isPostflop ? activeStreetSim?.lastActionBySeat[pos] : undefined) ?? pf.lastActionBySeat[pos],
    }
  })
}
