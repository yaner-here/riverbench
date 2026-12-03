import type { BrowserSolveResult } from '../../../data/public/browser-cfr.ts'
import type {
  GtoSpotPayload,
  GtoSampleEvidence,
  GtoSpotAction,
  GtoHandClassCell,
  GtoBreakdownBucket,
  GtoBlockerImpact,
} from '../../../data/public/gto-library-types.ts'
import type { PracticeDrillRecord, PracticeHandRecord } from '../../../data/public/practice-records.ts'
import type { GradeKind } from '../../../ui/public/icons.tsx'

export type PracticeSub = 'play' | 'trainer' | 'range-builder' | 'sessions' | 'stats' | 'hands'

export type DrillFormat = 'Cash' | 'Mtt' | 'Spins' | 'HuSng' | 'Straddle+Ante' | 'Custom'

export type PotTypeKey = 'SRP' | '3bet' | '4bet' | '5bet' | 'iso' | 'limp'

export type SeatPos = 'UTG' | 'HJ' | 'CO' | 'BTN' | 'SB' | 'BB'

export interface GtoGameModeItem {
  id: string
  variant: string
  format: 'Cash' | 'Mtt' | 'Spins' | 'HuSng'
  gameType: string
  players: number
  stackBb: number
  treeStyle: string
  stakes: string
  openSize: string
  cashDrop: string
  name: string
  isDefault: boolean
  nodeCount: number
  spotCount: number
}

export interface SpotComboDetail {
  combo: string
  hand: string
  weight: number
  ev: number
  eq: number
  eqr: number
  blockerEvDelta?: number
  blockerFoldDelta?: number
  probs: Record<string, number>
  actionEvs: Record<string, number>
  handCategory: string
  drawCategory: string
}

export interface SpotSolutionPayload {
  fullTreeEvidence?: import('../../../data/public/full-tree.ts').FullTreeEvidence
  ploBuckets?: Record<string, GtoHandClassCell>
  solverCursor?: import('../../../data/public/gto-solver.ts').SolverCursor
  solverProvenance?: import('../../../data/public/spot-solution.ts').SpotSolutionModel['solverProvenance']
  browserConvergence?: BrowserSolveResult['convergence']
  spotKey: string
  gametype: string
  depth: string
  street: 'preflop' | 'flop' | 'turn' | 'river'
  board: string
  preflopActions: string
  flopActions: string
  turnActions: string
  riverActions: string
  historySpot: number
  actorPos: string
  villainPos: string
  potType: string
  potBb: number
  stackBb: number
  exactPrecomputed: boolean
  solverSource?: GtoSpotPayload['solverSource']
  sampleEvidence?: GtoSampleEvidence
  solvedInBrowser?: boolean
  rangeCoverage?: BrowserSolveResult['rangeCoverage']
  handCoverage?: BrowserSolveResult['handCoverage']
  seatRanges?: Record<string, string>
  heroInputRange?: string
  actions: GtoSpotAction[]
  heroRangeCount: number
  villainRangeCount: number
  avgEv: number
  avgEq: number
  avgEqr: number
  matrix: Record<string, GtoHandClassCell>
  combos: SpotComboDetail[]
  breakdown: GtoBreakdownBucket[]
  blockers: GtoBlockerImpact[]
}

export type PracticeDrillItem = Omit<PracticeDrillRecord, 'format'> & { format: DrillFormat }

export interface PracticeSessionItem {
  id: string
  userId: string
  drillId: string | null
  name: string
  format: string
  handsCount: number
  movesCount: number
  mistakesCount: number
  gtoScoreAvg: number
  evLossTotal: number
  evLossAvg: number
  freqDiffAvg: number
  starred: boolean
  gradingCounts: Record<GradeKind, number>
  createdAt: number
}

export type PracticeHandItem = PracticeHandRecord

export interface PracticeStatsOverview {
  handsCount: number
  movesCount: number
  mistakesCount: number
  gtoScoreAvg: number
  evLossTotal: number
  evLossAvg: number
  evLossPerMistake: number
  freqDiffAvg: number
  gradingCounts: Record<GradeKind, number>
  byPotType: Array<{
    potType: PotTypeKey
    label: string
    handsCount: number
    gtoScoreAvg: number
    evLossTotal: number
  }>
  scoreProgression: Array<{ handIndex: number; gtoScore: number }>
}

export interface SessionTelemetryHand {
  id: string
  handNo: number
  heroHole: string
  board: string
  heroPos: string
  potType: string
  grade: GradeKind
  gtoScore: number
  evLossBb: number
  evLossPotPct: number
  freqDiffPct: number
  chosenLabel: string
  spotUrl: string
  timestamp: number
}
