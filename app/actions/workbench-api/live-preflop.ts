import { deck, grid, handClass, parseRange } from '../../data/public/poker.js'
import type { LivePreflopPlan, LiveRangeSource } from '../../data/public/live-preflop.ts'
import type { GtoSpotPayload, GtoSpotQuery } from '../../data/storage/interfaces.ts'
import {
  analyzePreflopActions,
  computePreflopFallbackSpot,
  derivePreflopRangeForSeat,
  matchesSampledPreflopSpot,
  type PreflopActionAnalysis,
} from '../study/public/study-types.ts'
import { createInitialForcedSeats, emitProfileGtoModel, getProfileSpec, type SizeSpec } from '../../../scripts/gto/profile-specs.ts'
import type { PreflopSizeOverride } from '../../../scripts/gto/preflop-sizes.ts'

const CHECKDOWN = { maxRaises: 0, bets: [], raises: [] }
const FULL_RANGE = parseRange('*').map(({ a, b }) => ({ cards: [deck[a]!, deck[b]!], hand: handClass(a, b) }))

function actionLikelihood(spot: GtoSpotPayload, code: string, hand: string): number | undefined {
  const cell = spot.matrix[hand]
  if (!cell || !Number.isFinite(cell.combos) || cell.combos <= 0) return
  const probs = spot.actions.map((action) => cell.probs[action.code] ?? 0)
  if (probs.some((p) => !Number.isFinite(p) || p < 0 || p > 1) ||
    Math.abs(probs.reduce((total, p) => total + p, 0) - 1) > 0.005) return
  return cell.probs[code] ?? 0
}

export function prepareLivePreflop(
  query: GtoSpotQuery,
  preflop: PreflopActionAnalysis,
  lookup: (query: GtoSpotQuery) => GtoSpotPayload | null,
): LivePreflopPlan | undefined {
  const { gametype, depth } = query
  if (!gametype.startsWith('Cash') || query.board || query.flopActions || query.turnActions || query.riverActions ||
    preflop.closed || !preflop.actorPos ||
    preflop.activePositions.length < 3 || preflop.activePositions.length > 4 ||
    preflop.normalized !== query.preflopActions || preflop.steps.length > 32 ||
    !preflop.tokens.every((token) => /^(?:F|C|X|RAI|AI|R\d+(?:\.\d{1,2})?)$/.test(token))) return

  let profile: ReturnType<typeof getProfileSpec>
  try {
    profile = getProfileSpec(gametype)
  } catch {
    return
  }
  const depthBb = Number(depth)
  if (profile.format !== 'cash' || profile.variant !== 'nlhe' || profile.defaultUtility !== 'chip_ev' ||
    !profile.depthsBb.includes(depthBb) || profile.seats.join(',') !== preflop.seats.join(',')) return

  const chipsPerBb = 100
  const forced = createInitialForcedSeats(profile, depthBb, chipsPerBb)
  const sizes: PreflopSizeOverride<SizeSpec>[] = []
  const replay: Array<{ seat: number; action: string }> = []
  const weights = preflop.seats.map(() => new Map(grid.map((hand) => [hand, 1])))
  const projected = new Set<number>()
  const missing = new Set<number>()
  let history = ''

  for (const step of preflop.steps) {
    const seat = preflop.seats.indexOf(step.pos)
    const aggressive = step.kind === 'raise' || step.kind === 'allin'
    const target = step.committedAfter
    const action = aggressive ? `raise:${Math.round(target * chipsPerBb)}` : step.kind
    if (aggressive) {
      if (step.kind === 'raise' && Math.abs(Number(step.code.slice(1)) - target) > 1e-6) return
      sizes.push({ publicHistory: history, sizes: [{ kind: 'bb', bb: target }] })
    }
    replay.push({ seat, action })
    history += `/${seat}=${action}`

    const ancestorQuery = { ...query, preflopActions: step.prefix, historySpot: step.index }
    const ancestor = lookup(ancestorQuery)
    const seatWeights = weights[seat]!
    if (!ancestor || ancestor.street !== 'preflop' || ancestor.gametype !== gametype || ancestor.depth !== depth ||
      ancestor.preflopActions !== step.prefix || ancestor.historySpot !== step.index ||
      ancestor.actorPos !== step.pos || !ancestor.actions.some((a) => a.code === step.code) ||
      (ancestor.solverSource === 'sampled_mccfr'
        ? !matchesSampledPreflopSpot(ancestor, ancestorQuery, analyzePreflopActions(step.prefix, preflop.seats.length, depthBb, gametype))
        : ancestor.solverSource !== 'native_cfr' || !ancestor.exactPrecomputed)) {
      missing.add(seat)
      continue
    }
    const positive = [...seatWeights].filter(([, weight]) => weight > 0)
    const updated = positive.map(([hand, weight]) => {
      const likelihood = actionLikelihood(ancestor, step.code, hand)
      return [hand, likelihood === undefined ? undefined : weight * likelihood] as const
    })
    if (updated.some(([, weight]) => weight === undefined) || !updated.some(([, weight]) => weight! > 0)) {
      missing.add(seat)
      continue
    }
    for (const [hand, weight] of updated) seatWeights.set(hand, weight!)
    projected.add(seat)
  }

  const rangeSources: Record<string, LiveRangeSource> = {}
  const seats = forced.seats.map((state, seat) => {
    const pos = preflop.seats[seat]!
    const seatWeights = weights[seat]!
    if (missing.has(seat) && !preflop.folded.has(pos)) {
      const template = new Map(parseRange(derivePreflopRangeForSeat(preflop, pos))
        .map(({ a, b, w }) => [handClass(a, b), w]))
      // Retain a small positive tail when earlier actions lack measured likelihoods.
      for (const [hand, weight] of seatWeights) seatWeights.set(hand, weight * (template.get(hand) ?? 0.05))
      rangeSources[pos] = projected.has(seat) ? 'mixed' : 'template'
    } else {
      rangeSources[pos] = projected.has(seat) ? (missing.has(seat) ? 'partial' : 'offline') : 'uniform'
    }
    const maxWeight = Math.max(...seatWeights.values())
    const hands = FULL_RANGE.flatMap(({ cards, hand }) => {
      const weight = seatWeights.get(hand)! / maxWeight
      return weight > 0 ? [{ cards, weight }] : []
    })
    return { ...state, hands }
  })

  const preview = computePreflopFallbackSpot({ gametype, depth, preflopActions: query.preflopActions,
    historySpot: query.historySpot ?? 0, playersCount: preflop.seats.length, solve: false })
  const rootSizes: SizeSpec[] = preview.actions.flatMap((action): SizeSpec[] => {
    if (action.kind === 'allin') return [{ kind: 'allin' }]
    return action.kind === 'raise' && action.sizeBb ? [{ kind: 'bb', bb: action.sizeBb }] : []
  })
  sizes.push({ publicHistory: history, sizes: rootSizes })

  const model = emitProfileGtoModel({
    profileId: gametype, depthBb, chipsPerBb, threads: 1,
    seats, preflopSizes: sizes,
    // Keep actual preflop sizing/legality, then limit the continuation tree.
    streetOverrides: { 0: { ...profile.streets[0], maxRaises: Math.max(profile.streets[0].maxRaises ?? 3, preflop.raisesCount + 1) },
      1: { maxRaises: 0, bets: [{ kind: 'pot', fraction: 0.5 }], raises: [] },
      2: CHECKDOWN, 3: CHECKDOWN },
  })
  // The trace carries explicit seat indices, avoiding the browser's approximated public-state balances.
  const trace = [
    profile.buttonIndex, profile.smallBlindIndex, profile.bigBlindIndex,
    Math.round(profile.smallBlindBb * chipsPerBb), Math.round(profile.bigBlindBb * chipsPerBb),
    profile.seats.indexOf(preflop.actorPos), replay.length, ...replay.flatMap(({ seat, action }) => [seat, action]),
  ].join(' ')
  const actorWeights = weights[profile.seats.indexOf(preflop.actorPos)]!
  return {
    model, trace, rangeSources, seatPositions: [...profile.seats], livePositions: preflop.activePositions,
    eligibleHands: [...actorWeights].filter(([, weight]) => weight > 0).map(([hand]) => hand),
  }
}
