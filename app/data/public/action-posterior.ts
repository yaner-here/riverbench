import { cards, cardText, handClass, parseRange } from './poker.js'
import { UNMODELED_HOLDEM_COMBO_WEIGHT } from './hand-progression/ranges.ts'
import type { BrowserSolveResult } from './browser-cfr/types.ts'

export function projectObservedAction(
  range: string,
  board: string,
  action: string,
  policies: NonNullable<BrowserSolveResult['actionLikelihoods']>,
  mode: 'exact' | 'representatives' | 'study' = 'exact',
): string | undefined {
  const combos = parseRange(range, cards(board))
  const classMass = new Map<string, { weight: number; weightedLikelihood: number }>()
  let totalWeight = 0
  let totalLikelihood = 0
  for (const { a, b, w } of combos) {
    const likelihood = policies[cardText(a) + cardText(b)]?.[action]
    if (likelihood === undefined || !Number.isFinite(likelihood) || likelihood < 0 || likelihood > 1) continue
    const hand = handClass(a, b)
    const mass = classMass.get(hand) ?? { weight: 0, weightedLikelihood: 0 }
    mass.weight += w
    mass.weightedLikelihood += w * likelihood
    classMass.set(hand, mass)
    totalWeight += w
    totalLikelihood += w * likelihood
  }
  if (totalLikelihood <= 0) return
  const unknownProbability = mode === 'exact' ? 1 : totalLikelihood / totalWeight

  const updated = combos.map(({ a, b, w }) => {
    const combo = cardText(a) + cardText(b)
    const group = classMass.get(handClass(a, b))
    const observed = policies[combo]?.[action]
    const measured = observed !== undefined && Number.isFinite(observed) && observed >= 0 && observed <= 1
    // A representative's zero does not establish the policy of unsampled suits.
    const probability = measured ? observed : group && (mode === 'study' || group.weightedLikelihood > 0)
      ? group.weightedLikelihood / group.weight : unknownProbability
    const weight = w * (mode === 'representatives' && probability === 0 ? UNMODELED_HOLDEM_COMBO_WEIGHT : probability)
    return { combo, weight }
  })
  const maxWeight = Math.max(...updated.map(({ weight }) => weight))
  return updated.filter(({ weight }) => weight > 0).map(({ combo, weight }) => `${combo}:${weight / maxWeight}`).join(',')
}
