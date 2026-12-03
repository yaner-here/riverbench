import type { SpotAction } from '../gto-library-types.ts'

export type StreetCloseReason = 'check_check' | 'call' | 'fold' | null

export interface StreetActionAnalysis {
  tokens: string[]
  normalized: string
  closed: boolean
  reason: StreetCloseReason
  hasAggression: boolean
}

export interface CurrentStreetStatus {
  street: 'preflop' | 'flop' | 'turn' | 'river'
  boardCount: number
  actionsStr: string
  analysis: StreetActionAnalysis
  closed: boolean
  reason: StreetCloseReason
  needsNextStreetCard: boolean
  nextStreet: 'flop' | 'turn' | 'river' | null
  isHandComplete: boolean
}

export interface PreflopStepInfo {
  index: number
  pos: string
  code: string
  kind: SpotAction['kind']
  potBb: number
  stackBeforeBb: number
  committedAfter: number
  highestBetAfter: number
  prefix: string
}

export interface PreflopActionAnalysis {
  seats: string[]
  tokens: string[]
  normalized: string
  steps: PreflopStepInfo[]
  folded: Set<string>
  committed: Record<string, number>
  remainingBySeat: Record<string, number>
  lastActionBySeat: Record<string, string>
  potBb: number
  facingBetBb: number
  highestBet: number
  raisesCount: number
  lastAggressorPos: string | null
  actorPos: string | null
  villainPos: string
  activePositions: string[]
  closed: boolean
  closeReason: 'fold' | 'call' | null
  winnerPos: string | null
  readyForFlop: boolean
  invalidAction?: string
  disallowedOpeningLimp?: string
}

export interface PostflopStepInfo {
  index: number
  pos: string
  roleLabel: string
  code: string
  kind: SpotAction['kind']
  potBeforeBb: number
  potAfterBb: number
  stackBeforeBb: number
  stackAfterBb: number
  toCallBeforeBb: number
  committedAfterBb: number
  highestBetAfterBb: number
  prefix: string
}

export interface PostflopStreetSimulation {
  seats: string[]
  tokens: string[]
  normalized: string
  steps: PostflopStepInfo[]
  folded: Set<string>
  committed: Record<string, number>
  remainingBySeat: Record<string, number>
  lastActionBySeat: Record<string, string>
  startPotBb: number
  potBb: number
  highestBet: number
  potLimit: boolean
  lastFullRaise: number
  lastActed: Record<string, number | undefined>
  hasAggression: boolean
  lastAggressorPos: string | null
  actorPos: string | null
  activePositions: string[]
  closed: boolean
  reason: StreetCloseReason
  facingBetBb: number
  canRaise: boolean
  invalidAction?: string
}

export interface HandProgressionState {
  gametype: string
  board: string
  preflop: PreflopActionAnalysis
  isMultiwayPreflop: boolean
  flopStartSeats: string[]
  flopStartPotBb: number
  flopStartStacks: Record<string, number>
  flop: PostflopStreetSimulation
  turn: PostflopStreetSimulation
  river: PostflopStreetSimulation
  street: 'preflop' | 'flop' | 'turn' | 'river'
  currentPotBb: number
  currentActivePositions: string[]
  allFoldedPositions: Set<string>
  remainingBySeat: Record<string, number>
  currentStreetCommittedBySeat: Record<string, number>
  actorPos: string | null
  villainPos: string
  facingBetBb: number
  actorStreetStartStackBb: number
  actorStackBeforeBb: number
  currentEffectiveStackBb: number
  potType: string
}
