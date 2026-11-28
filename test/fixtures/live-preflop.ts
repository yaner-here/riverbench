import { computePreflopFallbackSpot } from '../../app/actions/study/public/study-types.ts'
import type { GtoSpotPayload } from '../../app/data/storage/interfaces.ts'

export const cashPreflop = { gametype: 'Cash4mGeneral_4mNL50R50', depth: '50' }
export const liveFourWay = { ...cashPreflop, preflopActions: 'R2.5-RAI-C-C', historySpot: 4 }
export const liveThreeWay = { ...cashPreflop, preflopActions: 'R2.5-RAI-F-C', historySpot: 4 }

export function livePreflopAncestors(): GtoSpotPayload[] {
  // Narrow, disjoint likelihoods make both replay and independent-seed checks deterministic.
  return [
    ['', 'R2.5', 'AA'],
    ['R2.5', 'RAI', '22'],
    ['R2.5-RAI', 'C', 'KK'],
    ['R2.5-RAI-C', 'C', '77'],
    ['R2.5-RAI-F', 'C', '77'],
  ].map(([preflopActions, observed, holding]) => {
    const historySpot = preflopActions ? preflopActions.split('-').length : 0
    const spot = computePreflopFallbackSpot({ ...cashPreflop, preflopActions, historySpot, solve: false })
    return {
      ...spot, solverSource: 'native_cfr', exactPrecomputed: true, heroRangeCount: 1326,
      matrix: Object.fromEntries(Object.entries(spot.matrix).map(([hand, cell]) => [hand, {
        ...cell, combos: hand.length === 2 ? 6 : hand.endsWith('s') ? 4 : 12, reach: 1,
        probs: { [hand === holding ? observed : 'F']: 1 },
      }])),
      historyTrail: [],
    }
  })
}
