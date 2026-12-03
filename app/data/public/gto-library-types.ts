/**
 * Pure domain types and storage repository interfaces.
 * Zero ORM / database driver dependencies belong in this module.
 */

export type PokerVariant = 'nlholdem' | 'plo4' | 'plo5' | 'plo'

export interface GtoGameMode {
  id: string
  variant: PokerVariant
  format: 'Cash' | 'Mtt' | 'Spins' | 'HuSng'
  gameType: string
  players: number
  stackBb: number
  treeStyle: 'SingleSize' | 'Simple' | 'General' | 'Research' | 'Basic'
  stakes: string
  openSize: string
  cashDrop: string
  name: string
  isDefault: boolean
  nodeCount: number
  spotCount: number
  preflopDepths?: number[]
}

export interface GtoGameModeFilter {
  variant?: PokerVariant
  format?: 'Cash' | 'Mtt' | 'Spins' | 'HuSng'
  gameType?: string
  players?: number
  stackBb?: number
  treeStyle?: string
}

export interface GtoSpotQuery {
  modelId?: string
  gametype: string
  depth: string
  preflopActions: string
  flopActions?: string
  turnActions?: string
  riverActions?: string
  board?: string
  historySpot?: number
}

export interface SpotAction {
  code: string
  label: string
  sizeBb?: number | null
  kind: 'fold' | 'check' | 'call' | 'bet' | 'raise' | 'allin'
  totalFreq: number
  combosCount: number
}

export interface GtoSpotAction extends SpotAction {
  nextAction?: string
  actorAfter?: string
}

export interface GtoHandClassCell {
  hand: string
  combos: number
  reach: number
  ev: number
  eq: number
  eqr: number
  probs: Record<string, number>
  actionEvs: Record<string, number>
}

export interface MatrixCell extends GtoHandClassCell {
  locked?: boolean
  evaluationSamples?: number
}

interface ComboStats {
  combo: string
  hand: string
  weight: number
  ev: number
  eq: number
  eqr: number
  blockerEvDelta: number
  blockerFoldDelta: number
  probs: Record<string, number>
  actionEvs: Record<string, number>
  handCategory: string
  drawCategory: string
}

export interface GtoComboDetail extends ComboStats {
  weightSource?: 'reported' | 'allocated' | 'inferred' | 'unavailable'
}

export interface ComboItem extends ComboStats {
  locked?: boolean
}

export interface GtoBreakdownBucket {
  category: string
  group: 'made' | 'draw'
  combos: number
  pct: number
  ev: number
  eq: number
  probs: Record<string, number>
}

export interface GtoBlockerImpact {
  card: string
  rank: string
  suit: string
  heroFoldDeltaPct: number
  villainContinueDeltaPct: number
  evShiftBb: number
}

export interface GtoSampleEvidence {
  modelSha256: string
  continuation: string
  rangeSource: string
  livePositions: string[]
  seeds: number[]
  trainingIterations: number
  evaluationIterations: number
  conditionalStatsAvailable?: boolean
  sampledBrEvaluation?: 'holdout'
  sampledNashConvBb100?: number
  sampledNashConv?: number
  utilityUnits?: 'chips' | 'prize_units'
}

export interface GtoSpotPayload {
  modelId?: string
  fullTreeEvidence?: import('./full-tree.ts').FullTreeEvidence
  strategyTree?: import('./wasm-solver.ts').CompactSolveOutput
  rangeCoverage?: import('./browser-cfr/types.ts').BrowserRangeCoverage
  handCoverage?: import('./browser-cfr/types.ts').BrowserSolveResult['handCoverage']
  convergence?: import('./browser-cfr/types.ts').BrowserSolveResult['convergence']
  iterations?: number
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
  solverSource?: 'native_cfr' | 'baseline_fallback' | 'sampled_mccfr'
  sampleEvidence?: GtoSampleEvidence
  reachSource?: 'reported' | 'inferred'
  /** Effective combo count from relative range reach. */
  effectiveRangeCombos?: number
  actions: GtoSpotAction[]
  heroRangeCount: number
  villainRangeCount: number
  avgEv: number
  avgEq: number
  avgEqr: number
  matrix: Record<string, GtoHandClassCell>
  ploBuckets?: Record<string, GtoHandClassCell>
  combos: GtoComboDetail[]
  breakdown: GtoBreakdownBucket[]
  blockers: GtoBlockerImpact[]
  historyTrail: Array<{
    step: number
    street: 'preflop' | 'flop' | 'turn' | 'river'
    pos: string
    stackBb: number
    potBb: number
    chosenCode?: string
    options: Array<{ code: string; label: string; kind: string; freq: number }>
  }>
}

export interface GtoFlopReportRow {
  id: number
  gametype: string
  depth: string
  preflopActions: string
  flop: string
  suitClass: 'rainbow' | 'flush_draw' | 'monotone'
  pairClass: 'unpaired' | 'paired' | 'trips'
  connClass: 'disconnected' | 'oesd' | 'connected'
  highCard: string
  midCard: string
  lowCard: string
  subset25: boolean
  subset49: boolean
  subset85: boolean
  oopEq: number
  ipEq: number
  oopEv: number
  ipEv: number
  potBb: number
  actionFreqs: Record<string, number>
}

export interface GtoFlopReportQuery {
  gametype: string
  depth: string
  preflopActions?: string
  suitClass?: 'all' | 'rainbow' | 'flush_draw' | 'monotone'
  pairClass?: 'all' | 'unpaired' | 'paired' | 'trips'
  connClass?: 'all' | 'disconnected' | 'oesd' | 'connected'
  subset?: 'all' | '25' | '49' | '85'
  highCard?: string
  sortBy?: 'flop' | 'oopEq' | 'ipEq' | 'oopEv' | 'ipEv' | 'betFreq' | 'checkFreq'
  sortDir?: 'asc' | 'desc'
  limit?: number
  offset?: number
}

export interface GtoBoardUsageItem {
  flop: string
  suitClass: string
  spotCount: number
  cbetFreq: number
  checkFreq: number
}
