import type { SpotAction } from '../../../../data/public/gto-library-types.ts'
import {
  inferPlayersCountFromGametype,
  parseBoardCards,
  postflopHistoryCode,
  simulateHandProgression,
  orderPostflopPositions,
  type PostflopStreetSimulation,
  simulatePostflopStreet,
  formatPostflopSeatLabel,
} from '../../../../data/public/hand-progression.ts'
import type { SpotSolutionModel } from '../../../../data/public/spot-solution.ts'

export interface RailStepOption {
  code: string
  label: string
  kind: SpotAction['kind']
  freq?: number
  picked: boolean
  nextActions: string
  nextHistorySpot: number
}

export interface RailStep {
  id: string
  street: 'preflop' | 'flop' | 'turn' | 'river'
  pos: string
  seat: string
  stackBb: number
  potBb: number
  active: boolean
  preflopActions: string
  flopActions: string
  turnActions: string
  riverActions: string
  historySpot: number
  options: RailStepOption[]
}

function formatPlayedAction(code: string, commitmentBb: number, kind: SpotAction['kind']): string {
  if (code === 'F') return 'Fold'
  if (code === 'C') return 'Call'
  if (code === 'X') return 'Check'
  if (code.startsWith('RAI') || code === 'AI') return 'Allin'
  if (kind === 'bet') return `Bet ${commitmentBb} bb`
  if (kind === 'raise') return `Raise ${commitmentBb}`
  return code
}

export function buildActionRailNodes(
  spot: SpotSolutionModel,
  playersCount = inferPlayersCountFromGametype(spot.gametype),
): {
  preflopSteps: RailStep[]
  flopSteps: RailStep[]
  turnSteps: RailStep[]
  riverSteps: RailStep[]
  flopPotBb: number
  turnPotBb: number
  riverPotBb: number
} {
  const depthVal = Number(spot.depth) || 100
  const boardCards = parseBoardCards(spot.board)
  const prog = simulateHandProgression({
    gametype: spot.gametype,
    depth: depthVal,
    playersCount,
    preflopActions: spot.preflopActions,
    flopActions: spot.flopActions,
    turnActions: spot.turnActions,
    riverActions: spot.riverActions,
    board: spot.board,
    fallbackPotBb: spot.potBb,
    fallbackStackBb: spot.stackBb,
  })
  const pf = prog.preflop
  const tokens = pf.tokens
  const preflopSteps: RailStep[] = []
  const hasActionFrequencies = spot.heroRangeCount > 0 && !spot.preflopActionPreview

  if (tokens.length === 0 && spot.street === 'preflop') {
    const rootPos = spot.actorPos || pf.actorPos || pf.seats[0] || 'UTG'
    const rootStack = Number((pf.remainingBySeat[rootPos] ?? depthVal).toFixed(1))
    preflopSteps.push({
      id: 'pf-0',
      street: 'preflop',
      pos: rootPos,
      seat: rootPos,
      stackBb: rootStack,
      potBb: spot.potBb || pf.potBb || 1.5,
      active: true,
      preflopActions: '',
      flopActions: '',
      turnActions: '',
      riverActions: '',
      historySpot: 0,
      options: spot.actions.map((a) => ({
        code: a.code,
        label: a.label,
        kind: a.kind,
        freq: hasActionFrequencies ? a.totalFreq : undefined,
        picked: false,
        nextActions: a.code,
        nextHistorySpot: 1,
      })),
    })
  } else {
    for (const s of pf.steps) {
      const isCurrentPreflop = spot.street === 'preflop' && s.index === tokens.length - 1 && spot.historySpot === s.index
      preflopSteps.push({
        id: `pf-${s.index}`,
        street: 'preflop',
        pos: s.pos,
        seat: s.pos,
        stackBb: s.stackBeforeBb,
        potBb: s.potBb,
        active: isCurrentPreflop,
        preflopActions: s.prefix,
        flopActions: '',
        turnActions: '',
        riverActions: '',
        historySpot: s.index,
        options: [
          {
            code: s.code,
            label: formatPlayedAction(s.code, s.committedAfter, s.kind),
            kind: s.kind,
            picked: true,
            nextActions: tokens.slice(0, s.index + 1).join('-'),
            nextHistorySpot: s.index + 1,
          },
        ],
      })
    }
    if (spot.street === 'preflop' && tokens.length > 0 && !pf.closed) {
      const openPos = spot.actorPos || pf.actorPos || pf.seats[0]!
      const openStack = Number((pf.remainingBySeat[openPos] ?? depthVal).toFixed(1))
      preflopSteps.push({
        id: `pf-${tokens.length}`,
        street: 'preflop',
        pos: openPos,
        seat: openPos,
        stackBb: openStack,
        potBb: spot.potBb || pf.potBb,
        active: true,
        preflopActions: pf.normalized,
        flopActions: '',
        turnActions: '',
        riverActions: '',
        historySpot: tokens.length,
        options: spot.actions.map((a) => ({
          code: a.code,
          label: a.label,
          kind: a.kind,
          freq: hasActionFrequencies ? a.totalFreq : undefined,
          picked: false,
          nextActions: `${pf.normalized}-${a.code}`,
          nextHistorySpot: tokens.length + 1,
        })),
      })
    }
  }

  const flopSteps: RailStep[] = []
  const turnSteps: RailStep[] = []
  const riverSteps: RailStep[] = []

  // When a 2-player spot specifies explicit non-generic seats on an incomplete preflop (e.g. Custom/mock), honor them
  const resolveTwoWayOverrideSeats = (baseSeats: string[]): string[] => {
    if (pf.readyForFlop && baseSeats.length >= 2) return baseSeats
    const a = spot.actorPos
    const v = spot.villainPos
    if (
      a &&
      v &&
      a !== 'OOP' &&
      a !== 'IP' &&
      v !== 'OOP' &&
      v !== 'IP' &&
      a !== v
    ) {
      return orderPostflopPositions([a, v])
    }
    return baseSeats
  }

  const buildStreetRail = (
    streetName: 'flop' | 'turn' | 'river',
    sim: PostflopStreetSimulation,
    targetList: RailStep[],
    streetBaseOffset: number,
  ) => {
    const isCurrentStreet = spot.street === streetName
    const streetSeats = resolveTwoWayOverrideSeats(sim.seats)
    const reSim =
      streetSeats !== sim.seats
        ? simulatePostflopStreet(
            streetName === 'flop' ? spot.flopActions : streetName === 'turn' ? spot.turnActions : spot.riverActions,
            streetSeats,
            sim.startPotBb,
            pf.readyForFlop ? undefined : Object.fromEntries(streetSeats.map((s) => [s, spot.stackBb])),
          )
        : sim
    const acts = reSim.tokens

    const resolveActiveStepLabel = (): { label: string; seat: string } => {
      const activeList = reSim.activePositions
      if (pf.readyForFlop && reSim.actorPos) {
        return { label: formatPostflopSeatLabel(reSim.actorPos), seat: reSim.actorPos }
      }
      if (spot.actorPos === 'OOP') {
        const s = activeList[0] ?? 'OOP'
        return { label: formatPostflopSeatLabel(s), seat: s }
      }
      if (spot.actorPos === 'IP') {
        const s = activeList[activeList.length - 1] ?? 'IP'
        return { label: formatPostflopSeatLabel(s), seat: s }
      }
      const fallbackSeat = reSim.actorPos || spot.actorPos || activeList[0] || 'OOP'
      return { label: formatPostflopSeatLabel(fallbackSeat), seat: fallbackSeat }
    }

    const potBb = pf.readyForFlop ? reSim.potBb : spot.potBb
    if (acts.length === 0) {
      if (!isCurrentStreet) return
      const { label, seat } = resolveActiveStepLabel()
      const stepStack = pf.readyForFlop
        ? Number((reSim.remainingBySeat[seat] ?? spot.stackBb).toFixed(1))
        : spot.stackBb
      targetList.push({
        id: `${streetName}-0`,
        street: streetName,
        pos: label,
        seat,
        stackBb: stepStack,
        potBb,
        active: true,
        preflopActions: spot.preflopActions,
        flopActions: streetName === 'flop' ? '' : prog.flop.normalized,
        turnActions: streetName === 'turn' ? '' : prog.turn.normalized,
        riverActions: streetName === 'river' ? '' : prog.river.normalized,
        historySpot: streetBaseOffset,
        options: spot.actions.map((a) => ({
          code: a.code,
          label: a.label,
          kind: a.kind,
          freq: hasActionFrequencies ? a.totalFreq : undefined,
          picked: false,
          nextActions: postflopHistoryCode(a, potBb),
          nextHistorySpot: streetBaseOffset + 1,
        })),
      })
      return
    }

    for (let i = 0; i < reSim.steps.length; i++) {
      const st = reSim.steps[i]!
      targetList.push({
        id: `${streetName}-${i}`,
        street: streetName,
        pos: st.roleLabel,
        seat: st.pos,
        stackBb: pf.readyForFlop ? st.stackBeforeBb : spot.stackBb,
        potBb: pf.readyForFlop ? st.potBeforeBb : spot.potBb,
        active: false,
        preflopActions: spot.preflopActions,
        flopActions: streetName === 'flop' ? st.prefix : prog.flop.normalized,
        turnActions: streetName === 'turn' ? st.prefix : prog.turn.normalized,
        riverActions: streetName === 'river' ? st.prefix : prog.river.normalized,
        historySpot: streetBaseOffset + i,
        options: [
          {
            code: st.code,
            label: formatPlayedAction(st.code, st.committedAfterBb, st.kind),
            kind: st.kind,
            picked: true,
            nextActions: st.prefix,
            nextHistorySpot: streetBaseOffset + i,
          },
        ],
      })
    }

    if (isCurrentStreet && !reSim.closed) {
      const { label, seat } = resolveActiveStepLabel()
      const stepStack = pf.readyForFlop
        ? Number((reSim.remainingBySeat[seat] ?? spot.stackBb).toFixed(1))
        : spot.stackBb
      targetList.push({
        id: `${streetName}-${acts.length}`,
        street: streetName,
        pos: label,
        seat,
        stackBb: stepStack,
        potBb,
        active: true,
        preflopActions: spot.preflopActions,
        flopActions: streetName === 'flop' ? reSim.normalized : prog.flop.normalized,
        turnActions: streetName === 'turn' ? reSim.normalized : prog.turn.normalized,
        riverActions: streetName === 'river' ? reSim.normalized : prog.river.normalized,
        historySpot: streetBaseOffset + acts.length,
        options: spot.actions.map((a) => ({
          code: a.code,
          label: a.label,
          kind: a.kind,
          freq: hasActionFrequencies ? a.totalFreq : undefined,
          picked: false,
          nextActions: `${reSim.normalized}-${postflopHistoryCode(a, potBb)}`,
          nextHistorySpot: streetBaseOffset + acts.length + 1,
        })),
      })
    }
  }

  if (boardCards.length >= 3) {
    buildStreetRail('flop', prog.flop, flopSteps, 0)
  }
  if (boardCards.length >= 4 && prog.flop.reason !== 'fold') {
    buildStreetRail('turn', prog.turn, turnSteps, prog.flop.tokens.length)
  }
  if (boardCards.length >= 5 && prog.flop.reason !== 'fold' && prog.turn.reason !== 'fold') {
    buildStreetRail('river', prog.river, riverSteps, prog.flop.tokens.length + prog.turn.tokens.length)
  }

  return {
    preflopSteps,
    flopSteps,
    turnSteps,
    riverSteps,
    flopPotBb: pf.readyForFlop ? prog.flop.startPotBb : spot.potBb,
    turnPotBb: pf.readyForFlop ? prog.turn.startPotBb : spot.potBb,
    riverPotBb: pf.readyForFlop ? prog.river.startPotBb : spot.potBb,
  }
}
