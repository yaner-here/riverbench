import type { CompactSolveOutput, WasmStopReason } from '../wasm-solver.ts'
import type { headsUpBettingNode } from '../hand-progression.ts'
import type { SpotAction, MatrixCell, ComboItem, GtoBreakdownBucket, GtoBlockerImpact } from '../gto-library-types.ts'

export type CompactBrowserAlgorithm = CompactSolveOutput['algorithm']

export const compactBackends = {
  cfr_plus: 'wasm_compact_cfr_plus',
  dcfr: 'wasm_compact_dcfr',
} as const satisfies Record<CompactBrowserAlgorithm, string>

export type BrowserSolverBackend = 'wasm_fast_cfr' | (typeof compactBackends)[CompactBrowserAlgorithm]

export interface BrowserSolveRequest {
  board: string
  pot: number
  stack: number
  rake?: { fraction: number; capBb: number; noFlopNoDrop: boolean }
  oopRange: string
  ipRange: string
  variant?: 'nlhe' | 'plo4' | 'plo5'
  precisionMode?: 'fast' | 'exact'
  compactAlgorithm?: CompactBrowserAlgorithm
  betSizes?: number[] // in % of pot (e.g. [33, 75, 125]) or BB when sizeUnit='bb'
  raiseSizes?: number[] // in % of pot or BB
  sizeUnit?: 'pot_pct' | 'bb'
  iterations?: number
  iterationBudget?: number
  nashConvTarget?: number // BB in the modeled chip-EV game.
  actor?: 'OOP' | 'IP'
  actorPos?: string
  villainPos?: string
  numOpponents?: number
  displayPotBb?: number
  displayStackBb?: number
  bettingNode?: ReturnType<typeof headsUpBettingNode>
  facingBetBb?: number
  canRaise?: boolean
  customActions?: SpotAction[]
  locks?: Array<{ hand: string; probs: Record<string, number> }>
  retainStrategyTree?: boolean
  runoutsSample?: number
  includeActionLikelihoods?: boolean
  preserveHeroClasses?: boolean
  sampleRangeByWeight?: boolean
  preferredHeroHands?: readonly string[] // Existing combinations or classes to retain when the acting range is sampled.
}

export interface BrowserRangeCoverage {
  heroInput: number
  heroSolved: number
  villainInput: number
  villainSolved: number
}

export interface BrowserSolveResult {
  spotKey: string
  variant?: 'nlhe' | 'plo4' | 'plo5'
  solverEngine?: 'cpp23'
  solverBackend?: BrowserSolverBackend
  street: 'preflop' | 'flop' | 'turn' | 'river'
  board: string
  actorPos: string
  villainPos: string
  potBb: number
  stackBb: number
  iterations: number
  elapsedMs: number
  exploitabilityBb100: number
  convergence?: { stopReason: WasmStopReason; iterationBudget?: number; nashConvTarget?: number; nashConvBb: number }
  rangeCoverage?: BrowserRangeCoverage
  handCoverage?: Record<string, { input: number; solved: number }>
  strategyTree?: CompactSolveOutput
  actionLikelihoods?: Record<string, Record<string, number>>
  exactPrecomputed: false
  solvedInBrowser: true
  actions: SpotAction[]
  heroRangeCount: number
  villainRangeCount: number
  avgEv: number
  avgEq: number
  avgEqr: number
  matrix: Record<string, MatrixCell>
  ploBuckets?: Record<string, MatrixCell>
  combos: ComboItem[]
  breakdown: GtoBreakdownBucket[]
  blockers: GtoBlockerImpact[]
}
