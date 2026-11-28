export interface PracticeDrillRecord {
  id: string
  userId: string | null
  isPublic: boolean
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

export interface PracticeHandRecord {
  id: string
  userId: string
  sessionId: string
  handId?: string
  format: string
  potType: string
  heroPos: string
  holeCards: string
  board: string
  grade: 'best' | 'correct' | 'inaccuracy' | 'mistake' | 'blunder'
  gtoScore: number
  evLossBb: number
  evLossPotPct: number
  freqDiffPct: number
  actionsJson: string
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
