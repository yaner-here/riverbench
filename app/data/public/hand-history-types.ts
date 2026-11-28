export interface AnalysisBatchRecord {
  id: string
  userId: string
  source: string
  filename: string
  handCount: number
  gradedCount: number
  avgGtoScore: number
  netWonBb: number
  allInEvBb: number | null
  status: 'processing' | 'completed' | 'failed'
  createdAt: number
}

export type HandGradingSource = 'browser-cfr' | 'native-cfr' | 'sampled-mccfr' | 'heuristic-library' | 'unsolved'

export interface HandGradingProvenance {
  source: HandGradingSource
  street: 'preflop' | 'flop' | 'turn' | 'river' | null
  label: string
  provenance: string
  spotKey?: string
  exploitabilityBb100?: number
  iterations?: number
  elapsedMs?: number
  heroAction?: string
  heroFreqPct?: number
  bestAction?: string
  bestFreqPct?: number
}

export interface StoredReplayStep {
  street: string
  player: string
  type: string
  amount?: number | null
  to?: number | null
  allIn?: boolean
  shownCards?: string[]
}

export interface HandHistoryRecord {
  id: string
  userId: string
  batchId: string
  externalHandId?: string
  site: string
  format: string
  playersCount: number
  stakes: string
  rake: string
  heroNickname: string
  heroPos: string
  villainPos: string
  relPos: 'IP' | 'OOP' | ''
  holeCards: string
  handClass: string
  board: string
  streetReached: 'preflop' | 'flop' | 'turn' | 'river'
  potType: 'RFI' | 'SRP' | 'Limp' | 'Iso' | 'Squeeze' | '3-Bet' | '4-Bet' | '5-Bet' | 'Walk'
  heroPreflopAction: string
  aggression: 'Raiser' | 'Caller' | 'Blind' | 'None'
  effStackBb: number
  potBb: number
  winLossBb: number
  allInEvBb: number | null
  wonWithSdBb: number
  wonWithoutSdBb: number
  evLossBb: number
  evLossPct: number
  gtoResult: 'best' | 'correct' | 'inaccuracy' | 'mistake' | 'blunder' | 'unsolved'
  gtoScore: number
  freqDiffPct: number
  status: 'solved' | 'unsupported_depth' | 'unsolved' | 'no_gto'
  actionsJson: string
  replayJson: string
  rawText: string
  tag: string
  tagColor: string
  note: string
  playedAt: number
  createdAt: number
}

export interface HandHistoryFilter {
  batchId?: string
  formatGroup?: 'all' | 'CASH' | 'TOURNAMENT' | 'RIVERBENCH'
  streets?: string[]
  relPos?: 'all' | 'IP' | 'OOP'
  vpipOnly?: boolean
  potTypes?: string[]
  heroPreflopActions?: string[]
  heroPositions?: string[]
  villainPositions?: string[]
  aggression?: string[]
  effStackMin?: number
  effStackMax?: number
  effStackBuckets?: number[]
  gtoResults?: string[]
  statuses?: string[]
  onlySolved?: boolean
  evLossMin?: number
  evLossMax?: number
  evLossPctMin?: number
  evLossPctMax?: number
  gtoScoreMin?: number
  gtoScoreMax?: number
  freqDiffMin?: number
  freqDiffMax?: number
  winLossMin?: number
  winLossMax?: number
  potMin?: number
  potMax?: number
  handClasses?: string[]
  sites?: string[]
  formats?: string[]
  playersCounts?: number[]
  tagColors?: string[]
  nickname?: string
  search?: string
  sortBy?: 'playedAt' | 'potBb' | 'winLossBb' | 'evLossBb' | 'evLossPct' | 'gtoScore' | 'freqDiffPct' | 'effStackBb'
  sortDir?: 'asc' | 'desc'
  limit?: number
  offset?: number
}

export interface HandStatsBreakdownRow {
  key: string
  label: string
  totalMoves: number
  bestPct: number | null
  correctPct: number | null
  inaccuracyPct: number | null
  mistakePct: number | null
  blunderPct: number | null
  avgEvLossBb: number | null
  gtoScorePct: number | null
}

export interface HandStatsSummary {
  handsCount: number
  movesCount: number
  gtoScorePct: number | null
  avgEvLossPer100HandsBb: number | null
  avgEvLossPotPct: number | null
  evLossPer100MistakesBb: number | null
  freqDiffPct: number | null
  byStreet: HandStatsBreakdownRow[]
  byPreflopAction: HandStatsBreakdownRow[]
  byPosition: HandStatsBreakdownRow[]
  byAggression: HandStatsBreakdownRow[]
}

export interface HandResultsSummary {
  handsCount: number
  netWonBb: number
  allInEvBb: number | null
  wonWithSdBb: number
  wonWithoutSdBb: number
  avgEvLossBb?: number
  series: Array<{ index: number; handId: string; cumWonBb: number; cumEvBb: number | null; cumSdBb: number; cumNoSdBb: number }>
  matrix: Record<string, { hand: string; count: number; winLossBb: number; evBb: number | null }>
  byPosition?: Array<{ pos: string; hands: number; net: number; ev: number | null; gto: number | null }>
  recentHands: HandHistoryRecord[]
}

export interface GtoReportOptions {
  variant?: string
  format?: string
  players?: number
  street?: string
  diff?: string
  filter?: HandHistoryFilter
}

export interface GtoReportMetricRow {
  statKey: string
  label: string
  street: 'preflop' | 'flop' | 'turn' | 'river'
  heroPct: number
  gtoPct: number | null
  diffPct: number | null
  benchmarkLabel?: string
  sampleCount: number
  byPosition: Array<{ pos: string; heroPct: number; gtoPct: number | null; diffPct: number | null; sampleCount: number; benchmarkSource?: 'library' | 'reference' | null }>
  definition: string
  proTip: string
  articleTitle: string
  articleUrl: string
}

export interface SavedFilterRecord {
  id: string
  userId: string
  scope: 'analyze' | 'practice'
  name: string
  filterJson: string
  createdAt: number
}
