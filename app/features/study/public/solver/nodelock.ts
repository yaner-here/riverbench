import type { BrowserSolveRequest } from '../../../../data/public/solver-client.ts'
import type { SpotSolutionModel } from '../../../../data/public/spot-solution.ts'

export interface NodelockEntry {
  hand: string
  probs: Record<string, number>
}

export interface CustomSolveDraft {
  betSizes: number[]
  iterations: number
  locks: NodelockEntry[]
}

export function getBrowserNodelockRequest(spot: SpotSolutionModel, locks: NodelockEntry[]): BrowserSolveRequest | undefined {
  return spot.browserSolveRequest && { ...spot.browserSolveRequest, locks }
}
