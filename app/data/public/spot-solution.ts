import type { GtoSampleEvidence, GtoSpotPayload } from './gto-library-types.ts'
import type { FullTreeEvidence } from './full-tree.ts'
import type { LivePreflopEvidence } from './live-preflop.ts'
import { grid } from './poker.js'
import type { BrowserSolveRequest, BrowserSolveResult } from './solver-client.ts'

export interface SpotAction {
  code: string
  label: string
  sizeBb?: number | null
  kind: 'fold' | 'check' | 'call' | 'bet' | 'raise' | 'allin'
  totalFreq: number
  combosCount: number
}

export interface MatrixCell {
  hand: string
  combos: number
  reach: number
  ev: number
  eq: number
  eqr: number
  locked?: boolean
  probs: Record<string, number>
  actionEvs: Record<string, number>
}

export interface ComboItem {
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
  locked?: boolean
}

export interface BreakdownItem {
  category: string
  group: 'made' | 'draw'
  combos: number
  pct: number
  ev: number
  eq: number
  probs: Record<string, number>
}

export interface BlockerItem {
  card: string
  rank: string
  suit: string
  heroFoldDeltaPct: number
  villainContinueDeltaPct: number
  evShiftBb: number
}

export interface SpotSolutionModel {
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
  browserSolveRequest?: BrowserSolveRequest
  rangeCoverage?: BrowserSolveResult['rangeCoverage']
  rangeConditioning?: { applied: number; total: number }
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
  breakdown: BreakdownItem[]
  blockers: BlockerItem[]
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
