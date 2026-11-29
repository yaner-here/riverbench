export const PROFILE_ACTIONS = ['fold', 'check', 'call', 'bet', 'raise'] as const
export const PROFILE_STREETS = ['preflop', 'flop', 'turn', 'river'] as const
export const PROFILE_SIZES = ['< ⅓ 池', '⅓–¾ 池', '¾ 池–1 池', '≥ 1 池', '全下'] as const

export type ProfileAction = typeof PROFILE_ACTIONS[number]
export type ProfileStreet = typeof PROFILE_STREETS[number]

export type ProfileLineMove = ProfileAction
  | 'open-raise' | 'iso-raise' | '3-bet' | '4-bet' | '5-bet-plus' | 'squeeze'
  | 'limp' | 'overlimp' | 'call-open' | 'call-reraise'
  | 'straddle' | 'straddled-pot' | 'donk' | 'c-bet' | 'check-raise' | 'bet-after-check'

export type ProfileLineAction = ProfileLineMove | `${ProfileLineMove}:bluff`

export const PROFILE_LINE_FILTERS = ['3-bet', '4-bet-plus', 'limp', 'straddle', 'donk', 'c-bet', 'check-raise', 'bluff'] as const
export type ProfileLineFilter = typeof PROFILE_LINE_FILTERS[number]

export interface ProfileActionLineGroup {
  hands: number
  ended: number
  otherHands: number
  endedExampleIds: string[]
  otherExampleIds: string[]
  branches: ProfileActionLine[]
}

export interface ProfileActionLine {
  street: ProfileStreet
  actions: ProfileLineAction[]
  hands: number
  exampleIds: string[]
  next: ProfileActionLineGroup
}

export interface ProfileIdentity {
  site: string
  nickname: string
  count: number
}

export interface ProfileMetrics {
  accuracy: number
  logLoss: number
}

export interface ProfileModel {
  version: 1
  architecture: 'dense-relu-softmax'
  features: string[]
  actions: readonly ProfileAction[]
  hiddenUnits: number
  parameterCount: number
  weights: { hiddenKernel: number[]; hiddenBias: number[]; outputKernel: number[]; outputBias: number[] }
}

export interface ProfileDistribution {
  street: ProfileStreet
  facing: boolean
  counts: number[]
  sizes: number[]
}

export interface ProfileFrequency {
  hits: number
  opportunities: number
  interval: [number, number]
  exampleIds: string[]
}

export interface ProfileTell {
  street: ProfileStreet
  format: string
  tableSize: number
  position: string
  line: string
  pressure: string
  texture: string
  action: 'fold' | 'aggression' | 'large'
  strong: ProfileFrequency
  other: ProfileFrequency
}

export const REVIEW_STRENGTHS = ['strong', 'showdown', 'weak'] as const
export type ReviewStrength = typeof REVIEW_STRENGTHS[number]
export type ReviewStreet = Exclude<ProfileStreet, 'preflop'>

export interface ReviewMove {
  street: ProfileStreet
  player: string
  action: ProfileAction
  paidBb: number | null
  raiseToBb: number | null
  potBb: number
  allIn?: boolean
}

export interface ReviewHand {
  label: string
  tournamentId: string | null
  hero: string
  hole: string[]
  board: string[]
  moves: ReviewMove[]
  verifiedMoves: number
  shown: Array<{ player: string; cards: string[] }>
  finalPotBb: number | null
  netBb: number | null
}

export interface ReviewDecision {
  handId: string
  moveIndex: number
  strength: ReviewStrength
  made: string
  draws: string[]
  previousStrength: ReviewStrength | null
  previousMade: string | null
  remainingStacks: Array<{ player: string; bb: number }>
  effectiveBb: number | null
  callBb: number
}

export const REVIEW_PATTERNS = ['ip-3bet-called-check', 'ip-calls-3bet-check', 'ip-turn-bet-call-check', 'ip-river-after-check-back'] as const
export type ReviewPattern = typeof REVIEW_PATTERNS[number]

export interface ReviewNode {
  pattern: ReviewPattern | null
  street: ReviewStreet
  format: string
  tableSize: number
  position: string
  relativePosition: 'IP' | 'OOP' | ''
  potType: string
  straddled: boolean
  depth: string
  texture: string | null
  pressure: string
  opponents: number
  prefix: Array<{ street: ProfileStreet; moves: Array<{ actor: number; action: ProfileAction }> }>
  branches: Array<{ action: ProfileAction; byStrength: number[]; sizes: number[]; improved: number; examples: ReviewDecision[] }>
  drawCounts: number[][]
  matchups: Array<{ player: string; hands: number; counts: number[]; netBb: number | null; settled: number }>
  opponentCount: number
  results: { wins: number; losses: number; even: number; unknown: number; netBb: number; minBb: number | null; maxBb: number | null }
  focus: { action: ProfileAction; strength: ReviewStrength; hits: number; total: number; otherHits: number; otherTotal: number; interval: [number, number]; otherInterval: [number, number] } | null
  comparison: Array<{ role: 'representative' | 'exception'; decision: ReviewDecision }>
  continuation: {
    total: number; bet: number; check: number; unknown: number
    responses: Record<'bet' | 'check', { counts: number[]; allowed: number[] }>
  } | null
}

export interface ProfileReview {
  nodes: ReviewNode[]
  hands: Record<string, ReviewHand>
  omittedNodes: number
  handsWithoutVerifiedNodes: number
}

export interface ProfilePrediction {
  handId: string
  street: ProfileStreet
  action: ProfileAction
  probabilities: number[]
}

export interface DecisionProfile {
  scanned: number
  matched: number
  hands: number
  decisions: number
  actionLines: ProfileActionLineGroup
  actionLineFilters: Partial<Record<ProfileLineFilter, ProfileActionLineGroup>>
  distributions: ProfileDistribution[]
  tells: ProfileTell[]
  review: ProfileReview
  fit: {
    model: ProfileModel
    trainingHands: number
    validationHands: number
    validationDecisions: number
    baseline: ProfileMetrics
    publicModel: ProfileMetrics
    fullModel: ProfileMetrics
    examples: ProfilePrediction[]
  } | null
}
