export interface PracticeDrillRecord {
  id: string
  userId: string | null
  isPublic: boolean
  presetKey?: string
  name: string
  format: 'Cash' | 'Mtt' | 'Spins' | 'HuSnG' | 'Straddle+Ante' | 'Custom'
  tags: string[]
  starred: boolean
  sortOrder: number
  configJson: string
  handsPlayed: number
  avgGtoScore: number
  createdAt: number
  updatedAt: number
}

export interface PracticeSessionRecord {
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
  gradingCounts: { best: number; correct: number; inaccuracy: number; mistake: number; blunder: number }
  createdAt: number
}

export type PracticeGrade = 'best' | 'correct' | 'inaccuracy' | 'mistake' | 'blunder'
export type PracticeHandStatus = 'in_progress' | 'completed' | 'partial'

export interface PracticeAction {
  street: 'preflop' | 'flop' | 'turn' | 'river'
  actor: string
  label: string
  code: string
  isHero: boolean
  potBb: number
  addedBb?: number
  potAfterBb?: number
  raiseToBb?: number
}

export interface PracticeDecisionInput {
  writeKey: string
  actionIndex: number
  board: string
  grade: PracticeGrade
  gtoScore: number
  evLossBb: number
  evLossPotPct: number
  freqDiffPct: number
  spotUrl: string
  answer?: {
    frequencies?: Record<string, number>
    rngRoll?: number | null
    source?: string
    actionFrequencies?: Record<string, number>
    actionEvs?: Record<string, number>
    rngTargetCode?: string | null
    strategyGranularity?: string
  }
}

export interface PracticeDecisionRecord extends Omit<PracticeDecisionInput, 'writeKey'> {
  id: number
}

export interface PracticeHandResult {
  kind: 'fold' | 'showdown' | 'exercise'
  winner?: 'hero' | 'villain' | 'split'
  potBb: number
}

export interface PracticeHandWrite {
  writeKey: string
  sessionId: string
  format: string
  potType: string
  heroPos: string
  holeCards: string
  revision: number
  board: string
  actions: PracticeAction[]
  status: PracticeHandStatus
  result?: PracticeHandResult
  decision?: PracticeDecisionInput
}

export interface PracticeHandWriteResult {
  id: number
  writeKey: string
  decisionId?: number
  decisionWriteKey?: string
}

export interface PracticeHandRecord extends Omit<PracticeHandWrite, 'writeKey' | 'decision'> {
  id: number
  userId: string
  decisions: PracticeDecisionRecord[]
  grade: PracticeGrade | null
  gtoScore: number
  evLossBb: number
  evLossPotPct: number
  freqDiffPct: number
  spotUrl: string
  starred: boolean
  createdAt: number
}

export interface PracticeHandFilter {
  sessionId?: string
  format?: string
  potType?: string
  heroPos?: string
  grade?: string
  starredOnly?: boolean
  handClass?: string
  limit?: number
  offset?: number
}

export interface PracticeStatsOverview {
  handsCount: number
  movesCount: number
  mistakesCount: number
  gtoScoreAvg: number
  evLossTotal: number
  evLossAvg: number
  evLossPerMistake: number
  freqDiffAvg: number
  gradingCounts: { best: number; correct: number; inaccuracy: number; mistake: number; blunder: number }
  byPotType: Array<{
    potType: 'SRP' | '3bet' | '4bet' | '5bet' | 'iso' | 'limp'
    label: string
    handsCount: number
    gtoScoreAvg: number
    evLossTotal: number
  }>
  scoreProgression: Array<{ handIndex: number; gtoScore: number }>
}

export interface RangeBuilderAttemptRecord {
  id: string
  userId: string
  gametype: string
  depth: string
  spotKey: string
  difficulty: 'easy' | 'medium' | 'hard'
  accuracyPct: number
  userGridJson: string
  createdAt: number
}

export function isCompleteFrequencyMix(weights: Record<string, number>, legalCodes = Object.keys(weights)): boolean {
  const entries = Object.entries(weights)
  return entries.every(([code, p]) => legalCodes.includes(code) && Number.isFinite(p) && p >= 0 && p <= 100) &&
    Math.abs(entries.reduce((total, [, p]) => total + p, 0) - 100) < 1e-8
}
