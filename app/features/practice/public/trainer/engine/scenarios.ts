import { holdemActorRole, inferPlayersCountFromGametype, simulateHandProgression } from '../../../../../data/public/hand-progression.ts'
import type { TrainerSettings } from '../settings/model.ts'
import type { TrainerActionTrailStep } from '../table-state.ts'
import type { PotTypeKey, SeatPos, GtoGameModeItem } from '../../types.ts'

export interface SpotBlueprint {
  gametype: string
  depth: string
  format: string
  potType: PotTypeKey
  preflopActions: string
  flopActions: string
  turnActions: string
  riverActions: string
  historySpot: number
  actorPos: SeatPos
  villainPos: SeatPos
  heroRelPos: 'IP' | 'OOP'
  potBb: number
  isFacingBet: boolean
  facingBetBb: number
  initialTrail: TrainerActionTrailStep[]
}

interface ScenarioTemplate {
  potType: PotTypeKey
  preflopActions: string
  flopActions?: string
  historySpot: number
  actorPos: SeatPos
  villainPos: SeatPos
  potBb: number
  relPos: 'IP' | 'OOP'
  isFacingBet?: boolean
  facingBetBb?: number
  trail: TrainerActionTrailStep[]
}

const PREFLOP_SCENARIOS: ReadonlyArray<ScenarioTemplate> = [
  {
    potType: 'SRP',
    preflopActions: '',
    historySpot: 0,
    actorPos: 'UTG',
    villainPos: 'BB',
    potBb: 1.5,
    relPos: 'IP',
    trail: [],
  },
  {
    potType: 'SRP',
    preflopActions: 'F-F',
    historySpot: 2,
    actorPos: 'CO',
    villainPos: 'BB',
    potBb: 1.5,
    relPos: 'IP',
    trail: [
      { street: 'preflop', actor: 'UTG', label: 'Fold', code: 'F', potBb: 1.5, isHero: false },
      { street: 'preflop', actor: 'HJ', label: 'Fold', code: 'F', potBb: 1.5, isHero: false },
    ],
  },
  {
    potType: 'SRP',
    preflopActions: 'F-F-F',
    historySpot: 3,
    actorPos: 'BTN',
    villainPos: 'BB',
    potBb: 1.5,
    relPos: 'IP',
    trail: [
      { street: 'preflop', actor: 'UTG', label: 'Fold', code: 'F', potBb: 1.5, isHero: false },
      { street: 'preflop', actor: 'HJ', label: 'Fold', code: 'F', potBb: 1.5, isHero: false },
      { street: 'preflop', actor: 'CO', label: 'Fold', code: 'F', potBb: 1.5, isHero: false },
    ],
  },
  {
    potType: 'SRP',
    preflopActions: 'F-F-F-R2.5-F',
    historySpot: 5,
    actorPos: 'BB',
    villainPos: 'BTN',
    potBb: 4.0,
    relPos: 'OOP',
    trail: [
      { street: 'preflop', actor: 'BTN', label: 'Raise 2.5', code: 'R2.5', potBb: 4.0, isHero: false },
      { street: 'preflop', actor: 'SB', label: 'Fold', code: 'F', potBb: 4.0, isHero: false },
    ],
  },
  {
    potType: '3bet',
    preflopActions: 'F-F-F-R2.5',
    historySpot: 4,
    actorPos: 'SB',
    villainPos: 'BTN',
    potBb: 4.0,
    relPos: 'OOP',
    trail: [{ street: 'preflop', actor: 'BTN', label: 'Raise 2.5', code: 'R2.5', potBb: 4.0, isHero: false }],
  },
  {
    potType: '4bet',
    preflopActions: 'F-F-F-R2.5-F-R10.5',
    historySpot: 6,
    actorPos: 'BTN',
    villainPos: 'BB',
    potBb: 13.5,
    relPos: 'IP',
    trail: [
      { street: 'preflop', actor: 'BTN', label: 'Raise 2.5', code: 'R2.5', potBb: 4.0, isHero: false },
      { street: 'preflop', actor: 'BB', label: '3-Bet 10.5', code: 'R10.5', potBb: 13.5, isHero: false },
    ],
  },
  {
    potType: '5bet',
    preflopActions: 'F-F-R2.5-R7.5-F-F-R19',
    historySpot: 7,
    actorPos: 'BTN',
    villainPos: 'CO',
    potBb: 30.5,
    relPos: 'IP',
    trail: [
      { street: 'preflop', actor: 'CO', label: 'Raise 2.5', code: 'R2.5', potBb: 4.0, isHero: false },
      { street: 'preflop', actor: 'BTN', label: 'Raise 7.5', code: 'R7.5', potBb: 11.5, isHero: false },
      { street: 'preflop', actor: 'CO', label: '4-Bet 19', code: 'R19', potBb: 30.5, isHero: false },
    ],
  },
  {
    potType: '3bet',
    preflopActions: 'F-F-R2.5-C-F',
    historySpot: 5,
    actorPos: 'BB',
    villainPos: 'CO',
    potBb: 6.5,
    relPos: 'OOP',
    trail: [
      { street: 'preflop', actor: 'CO', label: 'Raise 2.5', code: 'R2.5', potBb: 4.0, isHero: false },
      { street: 'preflop', actor: 'BTN', label: 'Call 2.5', code: 'C', potBb: 6.5, isHero: false },
    ],
  },
  {
    potType: 'limp',
    preflopActions: 'F-F-F-F-C',
    historySpot: 5,
    actorPos: 'BB',
    villainPos: 'SB',
    potBb: 2.0,
    relPos: 'IP',
    trail: [{ street: 'preflop', actor: 'SB', label: 'Limp 1', code: 'C', potBb: 2.0, isHero: false }],
  },
  {
    potType: 'iso',
    preflopActions: 'F-F-F-F-C',
    historySpot: 5,
    actorPos: 'BB',
    villainPos: 'SB',
    potBb: 2.0,
    relPos: 'IP',
    trail: [{ street: 'preflop', actor: 'SB', label: 'Limp 1', code: 'C', potBb: 2.0, isHero: false }],
  },
]

const POSTFLOP_SCENARIOS: ReadonlyArray<ScenarioTemplate> = [
  {
    potType: 'SRP',
    preflopActions: 'F-F-F-R2.5-F-C',
    flopActions: '',
    historySpot: 0,
    actorPos: 'BB',
    villainPos: 'BTN',
    relPos: 'OOP',
    potBb: 5.5,
    isFacingBet: false,
    facingBetBb: 0,
    trail: [
      { street: 'preflop', actor: 'BTN', label: 'Raise 2.5', code: 'R2.5', potBb: 4.0, isHero: false },
      { street: 'preflop', actor: 'BB', label: 'Call 2.5', code: 'C', potBb: 5.5, isHero: false },
    ],
  },
  {
    potType: 'SRP',
    preflopActions: 'F-F-F-R2.5-F-C',
    flopActions: 'X',
    historySpot: 1,
    actorPos: 'BTN',
    villainPos: 'BB',
    relPos: 'IP',
    potBb: 5.5,
    isFacingBet: false,
    facingBetBb: 0,
    trail: [
      { street: 'preflop', actor: 'BTN', label: 'Raise 2.5', code: 'R2.5', potBb: 4.0, isHero: false },
      { street: 'preflop', actor: 'BB', label: 'Call 2.5', code: 'C', potBb: 5.5, isHero: false },
      { street: 'flop', actor: 'BB', label: 'Check', code: 'X', potBb: 5.5, isHero: false },
    ],
  },
  {
    potType: 'SRP',
    preflopActions: 'F-F-F-R2.5-F-C',
    flopActions: 'X-B33',
    historySpot: 2,
    actorPos: 'BB',
    villainPos: 'BTN',
    relPos: 'OOP',
    potBb: 7.3,
    isFacingBet: true,
    facingBetBb: 1.8,
    trail: [
      { street: 'preflop', actor: 'BTN', label: 'Raise 2.5', code: 'R2.5', potBb: 4.0, isHero: false },
      { street: 'preflop', actor: 'BB', label: 'Call 2.5', code: 'C', potBb: 5.5, isHero: false },
      { street: 'flop', actor: 'BB', label: 'Check', code: 'X', potBb: 5.5, isHero: false },
      { street: 'flop', actor: 'BTN', label: 'Bet 1.8', code: 'B33', potBb: 7.3, isHero: false },
    ],
  },
  {
    potType: 'SRP',
    preflopActions: 'F-F-R2.5-F-F-C',
    flopActions: 'X',
    historySpot: 1,
    actorPos: 'CO',
    villainPos: 'BB',
    relPos: 'IP',
    potBb: 5.5,
    isFacingBet: false,
    facingBetBb: 0,
    trail: [
      { street: 'preflop', actor: 'CO', label: 'Raise 2.5', code: 'R2.5', potBb: 4.0, isHero: false },
      { street: 'preflop', actor: 'BB', label: 'Call 2.5', code: 'C', potBb: 5.5, isHero: false },
      { street: 'flop', actor: 'BB', label: 'Check', code: 'X', potBb: 5.5, isHero: false },
    ],
  },
  {
    potType: '3bet',
    preflopActions: 'F-F-R2.5-R7.5-F-F-C',
    flopActions: 'X',
    historySpot: 1,
    actorPos: 'BTN',
    villainPos: 'CO',
    relPos: 'IP',
    potBb: 16.5,
    isFacingBet: false,
    facingBetBb: 0,
    trail: [
      { street: 'preflop', actor: 'CO', label: 'Raise 2.5', code: 'R2.5', potBb: 4.0, isHero: false },
      { street: 'preflop', actor: 'BTN', label: '3-Bet 7.5', code: 'R7.5', potBb: 11.5, isHero: false },
      { street: 'preflop', actor: 'CO', label: 'Call 7.5', code: 'C', potBb: 16.5, isHero: false },
      { street: 'flop', actor: 'CO', label: 'Check', code: 'X', potBb: 16.5, isHero: false },
    ],
  },
  {
    potType: '3bet',
    preflopActions: 'F-F-R2.5-F-F-R7-C',
    flopActions: '',
    historySpot: 0,
    actorPos: 'BB',
    villainPos: 'CO',
    relPos: 'OOP',
    potBb: 14.5,
    isFacingBet: false,
    facingBetBb: 0,
    trail: [
      { street: 'preflop', actor: 'CO', label: 'Raise 2.5', code: 'R2.5', potBb: 4.0, isHero: false },
      { street: 'preflop', actor: 'BB', label: '3-Bet 7', code: 'R7', potBb: 10.5, isHero: false },
      { street: 'preflop', actor: 'CO', label: 'Call 7', code: 'C', potBb: 14.5, isHero: false },
    ],
  },
  {
    potType: '4bet',
    preflopActions: 'F-F-R2.5-R7.5-F-F-R19-C',
    flopActions: '',
    historySpot: 0,
    actorPos: 'CO',
    villainPos: 'BTN',
    relPos: 'OOP',
    potBb: 39.5,
    isFacingBet: false,
    facingBetBb: 0,
    trail: [
      { street: 'preflop', actor: 'CO', label: 'Raise 2.5', code: 'R2.5', potBb: 4.0, isHero: false },
      { street: 'preflop', actor: 'BTN', label: '3-Bet 7.5', code: 'R7.5', potBb: 11.5, isHero: false },
      { street: 'preflop', actor: 'CO', label: '4-Bet 19', code: 'R19', potBb: 28.0, isHero: false },
      { street: 'preflop', actor: 'BTN', label: 'Call 19', code: 'C', potBb: 39.5, isHero: false },
    ],
  },
  {
    potType: '5bet',
    preflopActions: 'F-F-R2.5-R7.5-F-F-R19-R36-C',
    flopActions: '',
    historySpot: 0,
    actorPos: 'CO',
    villainPos: 'BTN',
    relPos: 'OOP',
    potBb: 73.5,
    isFacingBet: false,
    facingBetBb: 0,
    trail: [
      { street: 'preflop', actor: 'CO', label: '4-Bet 19', code: 'R19', potBb: 28.0, isHero: false },
      { street: 'preflop', actor: 'BTN', label: '5-Bet 36', code: 'R36', potBb: 56.5, isHero: false },
      { street: 'preflop', actor: 'CO', label: 'Call 36', code: 'C', potBb: 73.5, isHero: false },
    ],
  },
  {
    potType: 'limp',
    preflopActions: 'F-F-F-F-C-X',
    flopActions: '',
    historySpot: 0,
    actorPos: 'SB',
    villainPos: 'BB',
    relPos: 'OOP',
    potBb: 2.0,
    isFacingBet: false,
    facingBetBb: 0,
    trail: [
      { street: 'preflop', actor: 'SB', label: 'Limp 1', code: 'C', potBb: 1.5, isHero: false },
      { street: 'preflop', actor: 'BB', label: 'Check', code: 'X', potBb: 2.0, isHero: false },
    ],
  },
  {
    potType: 'iso',
    preflopActions: 'F-F-F-F-C-R3.5-C',
    flopActions: 'X',
    historySpot: 1,
    actorPos: 'BB',
    villainPos: 'SB',
    relPos: 'IP',
    potBb: 7.0,
    isFacingBet: false,
    facingBetBb: 0,
    trail: [
      { street: 'preflop', actor: 'SB', label: 'Limp 1', code: 'C', potBb: 1.5, isHero: false },
      { street: 'preflop', actor: 'BB', label: 'Iso 3.5', code: 'R3.5', potBb: 4.5, isHero: false },
      { street: 'preflop', actor: 'SB', label: 'Call 3.5', code: 'C', potBb: 7.0, isHero: false },
      { street: 'flop', actor: 'SB', label: 'Check', code: 'X', potBb: 7.0, isHero: false },
    ],
  },
  {
    potType: '3bet',
    preflopActions: 'F-F-R2.5-C-F-R11-C-F',
    flopActions: '',
    historySpot: 0,
    actorPos: 'BB',
    villainPos: 'CO',
    relPos: 'OOP',
    potBb: 25.0,
    isFacingBet: false,
    facingBetBb: 0,
    trail: [
      { street: 'preflop', actor: 'CO', label: 'Raise 2.5', code: 'R2.5', potBb: 4.0, isHero: false },
      { street: 'preflop', actor: 'BTN', label: 'Call 2.5', code: 'C', potBb: 6.5, isHero: false },
      { street: 'preflop', actor: 'BB', label: 'Squeeze 11', code: 'R11', potBb: 16.5, isHero: false },
      { street: 'preflop', actor: 'CO', label: 'Call 11', code: 'C', potBb: 25.0, isHero: false },
    ],
  },
]

const POSITION_ORDER: Record<SeatPos, number> = {
  SB: 0,
  BB: 1,
  UTG: 2,
  HJ: 3,
  CO: 4,
  BTN: 5,
}

export function inferRelPos(actor: SeatPos, villain: SeatPos): 'IP' | 'OOP' {
  return POSITION_ORDER[actor] > POSITION_ORDER[villain] ? 'IP' : 'OOP'
}

export function rollRngDice(rand = Math.random): number {
  return Math.min(100, Math.max(0, Math.floor(rand() * 101)))
}

function normalizePotKey(action: TrainerSettings['preflopAction']): PotTypeKey {
  if (action === 'random') return 'SRP'
  if (action === 'squeeze') return '3bet'
  return action
}

export function pickSpotBlueprint(
  settings: TrainerSettings,
  gameModes: GtoGameModeItem[],
  rand = Math.random,
): SpotBlueprint {
  const mode = gameModes.find((m) => m.id === settings.gametype)
  const format = mode?.format ?? 'Cash'
  const depth = settings.depth || String(mode?.stackBb ?? 100)

  const linkedNode = settings.customHistorySpot !== null
  if (settings.startSpot === 'custom' || (settings.startSpot === 'preflop' && linkedNode)) {
    const customDepth = settings.startSpot === 'custom' ? String(settings.customStackBb || Number(depth) || 100) : depth
    const hero: SeatPos =
      settings.heroPos !== 'random' ? settings.heroPos : settings.customActorSide === 'IP' ? 'BTN' : 'BB'
    const villain: SeatPos =
      settings.villainPos !== 'random' && settings.villainPos !== hero
        ? settings.villainPos
        : hero === 'BB'
          ? 'BTN'
          : 'BB'
    return {
      gametype: settings.gametype,
      depth: customDepth,
      format,
      potType: normalizePotKey(settings.preflopAction),
      preflopActions: linkedNode ? settings.customPreflopActions : settings.customPreflopActions || 'F-F-F-R2.5-F-C',
      flopActions: settings.customFlopActions,
      turnActions: settings.customTurnActions,
      riverActions: settings.customRiverActions,
      historySpot: settings.customHistorySpot ?? 0,
      actorPos: hero,
      villainPos: villain,
      heroRelPos: linkedNode && settings.heroPos !== 'random' ? inferRelPos(hero, villain) : settings.customActorSide,
      potBb: settings.customPotBb || 14.5,
      isFacingBet: false,
      facingBetBb: 0,
      initialTrail: [],
    }
  }

  const isPreflop = settings.startSpot === 'preflop'
  const seats = inferPlayersCountFromGametype(settings.gametype)
  if (settings.seatCount > 2 || seats !== 6 || /^PLO/i.test(settings.gametype)) {
    const count = Math.min(settings.seatCount, seats)
    const preflop = [...Array<string>(seats - count).fill('F')]
    const potType = normalizePotKey(settings.preflopAction)
    const straddle = /straddle/i.test(settings.gametype)
    const opening = straddle ? 'R4' : 'R2.5'
    const raises = [opening, straddle ? 'R10' : 'R6', 'R14', 'R30']
    const raiseCount = potType === '5bet' ? 4 : potType === '4bet' ? 3 : potType === '3bet' ? 2 : 1
    if (potType === 'limp') {
      preflop.push(...Array<string>(isPreflop ? 1 : count - 1).fill('C'))
      if (!isPreflop) preflop.push('X')
    } else {
      if (potType === 'iso') preflop.push('C')
      if (settings.preflopAction === 'squeeze' && count > 2) preflop.push(raises.shift()!, 'C')
      const needed = raiseCount - (isPreflop ? 1 : 0) - (settings.preflopAction === 'squeeze' && count > 2 ? 1 : 0)
      preflop.push(...raises.slice(0, needed))
      if (!isPreflop) preflop.push(...Array<string>(count - 1).fill('C'))
    }
    const checks = Array<string>(count).fill('X').join('-')
    const line = { gametype: settings.gametype, depth, preflopActions: preflop.join('-'),
      flopActions: !isPreflop && settings.street !== 'flop' ? checks : '',
      turnActions: !isPreflop && settings.street === 'river' ? checks : '', riverActions: '' }
    const board = isPreflop ? '' : 'AsKdQcJhTs'.slice(0, settings.street === 'river' ? 10 : settings.street === 'turn' ? 8 : 6)
    const state = simulateHandProgression({ ...line, board })
    const actorPos = state.actorPos as SeatPos
    const villainPos = state.villainPos as SeatPos
    return { ...line, format, potType, historySpot: isPreflop ? preflop.length :
      state.flop.steps.length + state.turn.steps.length, actorPos, villainPos,
      heroRelPos: holdemActorRole(actorPos, villainPos), potBb: state.currentPotBb,
      isFacingBet: state.facingBetBb > 0, facingBetBb: state.facingBetBb, initialTrail: [] }
  }
  const pool: ReadonlyArray<ScenarioTemplate> = isPreflop ? PREFLOP_SCENARIOS : POSTFLOP_SCENARIOS

  let candidates: ReadonlyArray<ScenarioTemplate> = pool.filter((s) => {
    if (settings.preflopAction !== 'random') {
      if (settings.preflopAction === 'squeeze') {
        if (!s.preflopActions.includes('R11') && !s.preflopActions.includes('C-F')) return false
      } else if (settings.preflopAction === 'iso') {
        if (!s.preflopActions.includes('C-R3.5') && !s.preflopActions.endsWith('-C')) return false
      } else if (s.potType !== settings.preflopAction) {
        return false
      }
    }
    if (settings.heroPos !== 'random' && s.actorPos !== settings.heroPos) return false
    if (settings.villainPos !== 'random' && s.villainPos !== settings.villainPos) return false
    if (settings.relPos !== 'random' && s.relPos !== settings.relPos) return false
    return true
  })

  if (candidates.length === 0) {
    candidates = pool.filter((s) =>
      settings.preflopAction === 'random' ? true : s.potType === normalizePotKey(settings.preflopAction),
    )
  }
  if (candidates.length === 0) candidates = pool

  const picked = candidates[Math.min(candidates.length - 1, Math.floor(rand() * candidates.length))]!
  let actorPos = picked.actorPos
  let villainPos = picked.villainPos
  let heroRelPos = picked.relPos

  if (settings.heroPos !== 'random') actorPos = settings.heroPos
  if (settings.villainPos !== 'random' && settings.villainPos !== actorPos) villainPos = settings.villainPos
  if (settings.swapPositions) {
    ;[actorPos, villainPos] = [villainPos, actorPos]
    heroRelPos = inferRelPos(actorPos, villainPos)
  } else if (settings.relPos !== 'random') {
    heroRelPos = settings.relPos
  } else {
    heroRelPos = inferRelPos(actorPos, villainPos)
  }

  return {
    gametype: settings.gametype,
    depth,
    format,
    potType: normalizePotKey(settings.preflopAction === 'random' ? picked.potType : settings.preflopAction),
    preflopActions: picked.preflopActions,
    flopActions: isPreflop ? '' : (picked.flopActions ?? ''),
    turnActions: '',
    riverActions: '',
    historySpot: picked.historySpot,
    actorPos,
    villainPos,
    heroRelPos,
    potBb: picked.potBb,
    isFacingBet: isPreflop ? false : Boolean(picked.isFacingBet),
    facingBetBb: isPreflop ? 0 : (picked.facingBetBb ?? 0),
    initialTrail: picked.trail.map((t) => ({ ...t })),
  }
}
