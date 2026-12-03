import type {
  ComboItem, GtoBlockerImpact, GtoBreakdownBucket, GtoSampleEvidence, GtoSpotPayload, MatrixCell, SpotAction,
} from './gto-library-types.ts'
import type { FullTreeEvidence } from './full-tree.ts'
import type { LivePreflopEvidence } from './live-preflop.ts'
import { grid } from './poker.js'
import type { BrowserSolveRequest, BrowserSolveResult } from './solver-client.ts'

export interface SpotSolutionModel {
  solverCursor?: import('./gto-solver.ts').SolverCursor
  solverProvenance?: { source: 'wasm' | 'database'; solutionId: string; match: 'subtree' | 'resolve' | 'root' | 'model' | 'published-profile'; parentId?: string }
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
  gtoLibrarySource?: NonNullable<GtoSpotPayload['solverSource']> | 'unspecified'
  libraryReachSource?: GtoSpotPayload['reachSource']
  sampleEvidence?: GtoSampleEvidence
  livePreflopEvidence?: LivePreflopEvidence
  fullTreeEvidence?: FullTreeEvidence
  preflopActionPreview?: boolean
  solvedInBrowser: boolean
  solverBackend?: BrowserSolveResult['solverBackend'] | 'wasm_sampled_mccfr' | 'wasm_full_tree'
  solverEngine?: BrowserSolveResult['solverEngine']
  browserSolveRequest?: BrowserSolveRequest
  browserConvergence?: BrowserSolveResult['convergence']
  rangeCoverage?: BrowserSolveResult['rangeCoverage']
  handCoverage?: BrowserSolveResult['handCoverage']
  rangeConditioning?: { applied: number; total: number }
  preflopRangeEvidence?: { matched: number; total: number }
  exploitabilityBb100?: number
  elapsedMs?: number
  iterations?: number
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

export function createEmptyHoldemMatrix(): Record<string, MatrixCell> {
  const emptyMatrix: Record<string, MatrixCell> = {}
  for (const hc of grid) {
    emptyMatrix[hc] = {
      hand: hc,
      combos: 0,
      reach: 0,
      ev: 0,
      eq: 0,
      eqr: 0,
      probs: {},
      actionEvs: {},
    }
  }
  return emptyMatrix
}
