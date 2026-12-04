import type { GtoSpotAction } from '../../../../data/public/gto-library-types.ts'
import type { PracticeAction, PracticeHandWrite } from '../../../../data/public/practice-records.ts'
import type { SparringHand } from './sparring-hand.ts'
import type { SpotSolutionPayload } from '../types.ts'
import type { GradeKind } from '../../../../ui/public/icons.tsx'

export interface TrainerActionTrailStep extends PracticeAction {
  grade?: GradeKind
  evLossBb?: number
}

export interface TrainerDecisionResult {
  chosenCode: string
  chosenLabel: string
  bestCode: string
  bestLabel: string
  rngTargetCode: string | null
  rngTargetLabel: string | null
  rngRoll: number | null
  grade: GradeKind
  gradeLabel: string
  gtoScore: number
  evLossBb: number
  evLossPotPct: number
  freqDiffPct: number
  chosenFreqPct: number
  bestFreqPct: number
  handClass: string
  actionBreakdown: Array<{
    code: string
    label: string
    kind: GtoSpotAction['kind']
    freq: number
    ev: number
    isChosen: boolean
    isBest: boolean
    isRngTarget: boolean
  }>
}

export interface TrainerTableState {
  holdings?: Record<string, string[]>
  stacks?: Record<string, number>
  folded?: string[]
  rangeOverrides?: Record<string, string>
  simulation?: SparringHand
  tableIndex: number
  handNo: number
  handWriteKey: string
  recordRevision: number
  recordStatus: PracticeHandWrite['status']
  phase: 'idle' | 'loading' | 'awaiting_action' | 'after_action' | 'hand_complete'
  gametype: string
  format: string
  depth: string
  potType: string
  street: 'preflop' | 'flop' | 'turn' | 'river'
  boardCards: string[]
  boardPins?: string[]
  heroPos: string
  villainPos: string
  heroRelPos: 'IP' | 'OOP'
  heroHole: string[]
  villainHole: string[]
  villainRevealed: boolean
  potBb: number
  facingBetBb?: number
  heroStackBb: number
  villainStackBb: number
  streetCommitted: Record<string, number>
  preflopActions: string
  flopActions: string
  turnActions: string
  riverActions: string
  historySpot: number
  spot: SpotSolutionPayload | null
  studyHref?: string
  freqInputs: Record<string, number>
  rngRoll: number
  trail: TrainerActionTrailStep[]
  lastDecision: TrainerDecisionResult | null
  settlementNote: string
  sourceMode: 'precomputed' | 'browser-cfr'
  error: string
}
