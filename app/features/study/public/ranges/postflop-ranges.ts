import type { BrowserSolveRequest, BrowserSolveResult } from '../../../../data/public/browser-cfr.ts'
import type { GtoSpotPayload, GtoSpotQuery } from '../../../../data/public/gto-library-types.ts'
import {
  analyzePreflopActions, estimateStudyPreflopRangeForSeat, orderPostflopPositions, parseBoardCards,
  UNMODELED_HOLDEM_COMBO_WEIGHT, type HandProgressionState,
} from '../../../../data/public/hand-progression.ts'
import { cards, cardText, grid, handClass, parseRange } from '../../../../data/public/poker.js'
import { matchesSampledPreflopSpot } from '../../../../data/public/preflop-spot.ts'

type Ranges = Pick<BrowserSolveRequest, 'oopRange' | 'ipRange'>
type PreflopLookup = (query: GtoSpotQuery) => Promise<GtoSpotPayload | null>
const CONDITIONING_ITERATIONS = { flop: 8, turn: 20, river: 80 }

export async function estimateStudyPreflopRanges(
  preflop: HandProgressionState['preflop'],
  actorPos: string,
  villainPos: string,
  query: Pick<GtoSpotQuery, 'gametype' | 'depth'>,
  lookup: PreflopLookup,
) {
  const [oop, ip] = orderPostflopPositions([actorPos, villainPos])
  const estimate = async (seat: string) => {
    const template = estimateStudyPreflopRangeForSeat(preflop, seat)
    const steps = preflop.steps.filter((step) => step.pos === seat)
    const policies = await Promise.all(steps.map(async (step) => {
      const ancestor = { ...query, preflopActions: step.prefix, historySpot: step.index }
      const spot = await lookup(ancestor)
      if (!spot || spot.street !== 'preflop' || spot.gametype !== query.gametype || spot.depth !== query.depth ||
        spot.preflopActions !== step.prefix || spot.historySpot !== step.index || spot.actorPos !== step.pos ||
        spot.board || spot.flopActions || spot.turnActions || spot.riverActions ||
        !spot.actions.some((action) => action.code === step.code)) return
      const replay = analyzePreflopActions(step.prefix, preflop.seats.length, Number(query.depth), query.gametype)
      const sampled = matchesSampledPreflopSpot(spot, ancestor, replay)
      const native = spot.solverSource === 'native_cfr' && spot.exactPrecomputed
      if (!sampled && !native) return
      const weights = new Map<string, number>()
      for (const hand of grid) {
        const cell = spot.matrix[hand]
        if (!cell || !(cell.combos > 0) || !Number.isFinite(cell.combos)) continue
        const probabilities = spot.actions.map((action) => cell.probs[action.code] ?? 0)
        if (probabilities.some((p) => !Number.isFinite(p) || p < 0 || p > 1) ||
          Math.abs(probabilities.reduce((sum, p) => sum + p, 0) - 1) > 0.005) continue
        const probability = cell.probs[step.code] ?? 0
        // Packed strategies round probabilities, so a displayed zero is inconclusive.
        if (probability > 0) weights.set(hand, probability)
      }
      return [...weights.values()].some((weight) => weight > 0) ? weights : undefined
    }))
    const found = policies.filter((policy) => policy !== undefined)
    if (!found.length) return { range: template, matched: 0, total: steps.length }

    const templateWeights = new Map(parseRange(template).map(({ a, b, w }) => [handClass(a, b), w]))
    const useTemplate = found.length < steps.length
    const weights = grid.map((hand) => {
      const hasPositiveEvidence = found.some((policy) => policy.has(hand))
      const weight = useTemplate && !hasPositiveEvidence ? templateWeights.get(hand) ?? UNMODELED_HOLDEM_COMBO_WEIGHT : 1
      return [hand, found.reduce((mass, policy) => mass * (policy.get(hand) ?? UNMODELED_HOLDEM_COMBO_WEIGHT), weight)] as const
    })
    const maxWeight = Math.max(...weights.map(([, weight]) => weight))
    // Inconsistent source ranges must not turn an observed live player into an empty range.
    const range = maxWeight > 0
      ? weights.filter(([, weight]) => weight > 0).map(([hand, weight]) => `${hand}:${weight / maxWeight}`).join(',')
      : template
    return { range, matched: maxWeight > 0 ? found.length : 0, total: steps.length }
  }
  const [left, right] = await Promise.all([estimate(oop ?? actorPos), estimate(ip ?? villainPos)])
  return {
    ranges: { oopRange: left.range, ipRange: right.range },
    evidence: { matched: left.matched + right.matched, total: left.total + right.total },
  }
}

export async function projectStudyPostflopRanges(
  progression: HandProgressionState,
  request: BrowserSolveRequest,
  solve: (request: BrowserSolveRequest) => Promise<Pick<BrowserSolveResult, 'actions' | 'actionLikelihoods'>>,
  signal: AbortSignal,
) {
  const ranges: Ranges = { oopRange: request.oopRange, ipRange: request.ipRange }
  const evidence = { applied: 0, total: 0 }
  const [oop, ip] = progression.flopStartSeats
  if (!progression.preflop.readyForFlop || !oop || !ip || progression.flopStartSeats.length !== 2) return { ranges, evidence }
  const board = parseBoardCards(request.board)
  for (const [index, street] of (['flop', 'turn', 'river'] as const).entries()) {
    if (board.length < index + 3) break
    const streetBoard = board.slice(0, index + 3).map((card) => card.code).join('')
    for (const step of progression[street].steps) {
      signal.throwIfAborted()
      evidence.total++
      const actor = step.pos === oop ? 'OOP' : 'IP'
      const range = actor === 'OOP' ? 'oopRange' : 'ipRange'
      const facing = step.toCallBeforeBb
      const pot = step.potBeforeBb - facing
      const added = step.potAfterBb - step.potBeforeBb
      const aggressive = step.kind === 'bet' || step.kind === 'raise' || step.kind === 'allin'
      const target = Math.round(added * 10) / 10
      const betSizes = (request.betSizes ?? [33, 75, 125]).map((size) =>
        request.sizeUnit === 'bb' ? size : Math.round(pot * size / 10) / 10)
      const observedSizes = (sizes: number[]) => [...new Set([target, ...sizes])]
      const prefix: BrowserSolveRequest = { ...ranges, board: streetBoard, actor, actorPos: step.pos, rake: request.rake,
        villainPos: actor === 'OOP' ? ip : oop,
        pot, stack: step.stackBeforeBb, facingBetBb: facing, sizeUnit: 'bb',
        betSizes: aggressive && !facing ? observedSizes(betSizes) : betSizes,
        raiseSizes: aggressive && facing ? observedSizes([(pot + 2 * facing) * .75]) : undefined,
        precisionMode: 'fast', iterations: request.preserveHeroClasses ? CONDITIONING_ITERATIONS[street] : 80,
        includeActionLikelihoods: true, preserveHeroClasses: false,
        sampleRangeByWeight: request.preserveHeroClasses }
      const result = await solve(prefix).catch(() => {
        signal.throwIfAborted()
        return undefined
      })
      signal.throwIfAborted()
      if (!result) continue
      const action = result.actions.find((candidate) => aggressive
        ? candidate.sizeBb === target && ['bet', 'raise', 'allin'].includes(candidate.kind)
        : candidate.kind === step.kind)
      if (!action || !result.actionLikelihoods) continue
      const next = projectObservedAction(ranges[range], streetBoard, action.code, result.actionLikelihoods, request.preserveHeroClasses)
      if (next === undefined) continue
      ranges[range] = next
      evidence.applied++
    }
  }
  return { ranges, evidence }
}

function projectObservedAction(
  range: string,
  board: string,
  action: string,
  policies: NonNullable<BrowserSolveResult['actionLikelihoods']>,
  preserveSampledZeros = false,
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
  const unknownProbability = preserveSampledZeros ? totalLikelihood / totalWeight : 1

  const updated = combos.map(({ a, b, w }) => {
    const combo = cardText(a) + cardText(b)
    const group = classMass.get(handClass(a, b))
    const observed = policies[combo]?.[action]
    const measured = observed !== undefined && Number.isFinite(observed) && observed >= 0 && observed <= 1
    // A representative's zero does not establish the policy of unsampled suits.
    const probability = measured ? observed : group && group.weightedLikelihood > 0
      ? group.weightedLikelihood / group.weight : unknownProbability
    const weight = w * (preserveSampledZeros && probability === 0 ? UNMODELED_HOLDEM_COMBO_WEIGHT : probability)
    return { combo, weight }
  })
  const maxWeight = Math.max(...updated.map(({ weight }) => weight))
  return updated.filter(({ weight }) => weight > 0).map(({ combo, weight }) => `${combo}:${weight / maxWeight}`).join(',')
}
