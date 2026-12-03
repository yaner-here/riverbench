import type { TrainerSettings } from './settings/model.ts'
import type { TrainerTableState } from './table-state.ts'
import type { SpotSolutionPayload, SeatPos } from '../types.ts'
import type { GtoFlopReportRow } from '../../../../data/public/gto-library-types.ts'
import { type SpotBlueprint, inferRelPos } from './engine/scenarios.ts'
import { apiListAggregatedReports, apiGetSpotSolution } from '../api.ts'
import { grid, cards, cardText } from '../../../../data/public/poker.js'
import { lookupHandStrategy, getTrainerActionMix } from './engine/grading.ts'
import { hasConditionalGtoStats } from '../../../../data/public/gto-sample-evidence.ts'
import { computePreflopFallbackSpot } from '../../../../data/public/preflop-spot.ts'
import { getTrainerInputRanges } from './engine/deal.ts'
import { analyzePreflopActions, inferPlayersCountFromGametype } from '../../../../data/public/hand-progression.ts'
import { gtoSolver, preparePostflopModel, type CachePolicy, type SolverCursor } from '../../../../data/public/gto-solver.ts'
import { runBrowserCfrSolve } from '../../../../data/public/solver-client.ts'
import { solveCustomSpotInBrowser } from '../../../../data/public/browser-cfr.ts'

export { type SpotBlueprint, inferRelPos, rollRngDice, pickSpotBlueprint } from './engine/scenarios.ts'
export { applyTrainerWager, replayTrainerPreflopAction, replayTrainerPostflopAction } from './engine/betting.ts'
export {
  classifyFlopBoard,
  boardMatchesFilters,
  dealPracticeBoard,
  dealHeroHand,
  deriveTrainerDefaultRange,
  getTrainerInputRanges,
  dealVillainHand,
  sampleSpotActionForHand,
  dealRandomCardExcluding,
  evaluateShowdownWinner,
} from './engine/deal.ts'
export {
  getTrainerActionMix,
  type TrainerHandStrategy,
  lookupHandStrategy,
  resolveRngTargetAction,
  gradeTrainerDecision,
  gradeFrequencyInput,
} from './engine/grading.ts'

const spotCache = new Map<string, SpotSolutionPayload>()

const reportCache = new Map<string, GtoFlopReportRow[]>()

function cacheTrainerResult<T>(cache: Map<string, T>, key: string, value: T) {
  cache.set(key, value)
  if (cache.size > 64) cache.delete(cache.keys().next().value!)
}

export async function fetchMatchingFlopReports(
  blueprint: SpotBlueprint,
  settings: TrainerSettings,
): Promise<GtoFlopReportRow[]> {
  const key = `${blueprint.gametype}|${blueprint.depth}|${settings.suitClass}|${settings.pairClass}|${settings.connClass}|${settings.subset}|${settings.highCard}|${settings.midCard}|${settings.lowCard}`
  const cached = reportCache.get(key)
  if (cached) return cached
  try {
    const res = await apiListAggregatedReports({
      gametype: blueprint.gametype,
      depth: blueprint.depth,
      suitClass: settings.suitClass,
      pairClass: settings.pairClass,
      connClass: settings.connClass,
      subset: settings.subset === '184' ? 'all' : settings.subset,
      highCard: settings.highCard,
      limit: 85,
    })
    cacheTrainerResult(reportCache, key, res.rows)
    return res.rows
  } catch {
    return []
  }
}

export async function resolveTrainerSpotSolution(params: {
  gametype: string
  depth: string
  preflopActions: string
  flopActions?: string
  turnActions?: string
  riverActions?: string
  board?: string
  historySpot?: number
  potBb: number
  stackBb: number
  actorPos: string
  villainPos: string
  heroRelPos: 'IP' | 'OOP'
  potType: string
  isFacingBet?: boolean
  facingBetBb?: number
  committedBb?: number
  heroRange?: string
  villainRange?: string
  preferredHeroHands?: readonly string[]
  difficulty?: 'standard' | 'simple'
  postflopCachePolicy?: CachePolicy
  continuation?: SolverCursor
  requireConditionalStats?: boolean
}): Promise<{ spot: SpotSolutionPayload; sourceMode: 'precomputed' | 'browser-cfr' }> {
  if (/^PLO[45]/i.test(params.gametype)) throw new Error('训练器目前支持两张底牌的德州扑克。')
  const boardNorm = (params.board ?? '').replace(/\s+/g, '')
  const heroOverride = params.heroRange?.trim() ?? ''
  const villainOverride = params.villainRange?.trim() ?? ''
  const hasExplicitRanges = Boolean(heroOverride || villainOverride)
  const baseKey = [
    params.gametype,
    params.depth,
    params.preflopActions,
    params.flopActions ?? '',
    params.turnActions ?? '',
    params.riverActions ?? '',
    boardNorm,
    params.historySpot ?? 0,
    params.potBb,
    params.stackBb,
    params.actorPos,
    params.villainPos,
    params.potType,
    params.heroRelPos,
    params.isFacingBet ? 1 : 0,
    params.facingBetBb ?? 0,
    params.committedBb ?? 0,
    heroOverride,
    villainOverride,
    params.difficulty ?? 'standard',
    params.postflopCachePolicy ?? 'prefer',
  ].join('|')
  const preferredHeroHands = boardNorm ? [] : [...new Set((params.preferredHeroHands ?? []).flatMap((raw) => {
    const name = raw.trim()
    const hand = name.slice(0, 2).toUpperCase() + name.slice(2).toLowerCase()
    if (grid.includes(hand)) return [hand]
    try {
      const [a, b] = cards(name)
      if (a != null && b != null) return [cardText(Math.min(a, b)) + cardText(Math.max(a, b))]
    } catch {
      // Invalid entries cannot prioritize a combination in the acting range.
    }
    return []
  }))]
  const cacheKey = preferredHeroHands.length ? `${baseKey}|${preferredHeroHands.join(',')}` : baseKey
  const baseline = preferredHeroHands.length ? spotCache.get(baseKey) : undefined
  const cached = spotCache.get(cacheKey) ?? (baseline && preferredHeroHands.every((hand) => hand.length > 3
    ? lookupHandStrategy(baseline, [hand.slice(0, 2), hand.slice(2)]).source !== 'unavailable'
    : Boolean(getTrainerActionMix(baseline.actions, baseline.matrix[hand]?.probs))) ? baseline : undefined)
  const requireConditionalStats = params.requireConditionalStats ?? true
  if (!params.continuation && cached && (!requireConditionalStats || hasConditionalGtoStats(cached))) {
    return { spot: cached, sourceMode: cached.solvedInBrowser ? 'browser-cfr' : 'precomputed' }
  }

  if (boardNorm.length >= 6) {
    const location = { gametype: params.gametype, depth: params.depth, board: boardNorm,
      preflopActions: params.preflopActions, flopActions: params.flopActions ?? '', turnActions: params.turnActions ?? '',
      riverActions: params.riverActions ?? '', historySpot: params.historySpot ?? 0 }
    const { heroRange, villainRange } = getTrainerInputRanges(params)
    const oop = params.heroRelPos === 'OOP'
    const facing = params.isFacingBet ? params.facingBetBb ?? 0 : 0
    const model = preparePostflopModel(location, { board: boardNorm, actor: params.heroRelPos,
      actorPos: params.actorPos, villainPos: params.villainPos, pot: Math.max(.5, params.potBb - facing),
      displayPotBb: params.potBb, stack: params.stackBb, facingBetBb: facing,
      oopRange: oop ? heroRange : villainRange, ipRange: oop ? villainRange : heroRange,
      betSizes: params.difficulty === 'simple' ? [50] : [33, 75, 125], iterations: 180,
    }, params.continuation?.ranges ?? { [params.actorPos]: heroOverride, [params.villainPos]: villainOverride })
    const result = await gtoSolver.solve({ location, model, policy: params.postflopCachePolicy ?? 'prefer',
      acceptPublishedProfile: !hasExplicitRanges && params.difficulty !== 'simple',
      requireActionEvs: requireConditionalStats, continuation: params.continuation, potType: params.potType })
    const moved = !model.bettingNode && result.solvedInBrowser ? params.committedBb ?? 0 : 0
    const spot: SpotSolutionPayload = { ...result, heroInputRange: oop ? model.oopRange : model.ipRange,
      actions: moved ? result.actions.map(action => {
        if (action.kind !== 'raise' && action.kind !== 'allin') return action
        const sizeBb = Number(((action.sizeBb ?? 0) + moved).toFixed(2))
        return { ...action, sizeBb, label: (action.kind === 'raise' ? 'Raise ' : 'Allin ') + sizeBb }
      }) : result.actions }
    if (!params.continuation) cacheTrainerResult(spotCache, cacheKey, spot)
    return { spot, sourceMode: spot.solvedInBrowser ? 'browser-cfr' : 'precomputed' }
  }

  // A library policy is keyed by the public node and cannot account for edited ranges.
  const res = hasExplicitRanges ? null : await apiGetSpotSolution({
    gametype: params.gametype,
    depth: params.depth,
    preflopActions: params.preflopActions,
    flopActions: params.flopActions,
    turnActions: params.turnActions,
    riverActions: params.riverActions,
    board: boardNorm,
    historySpot: params.historySpot ?? 0,
  }).catch(() => null)
  if (res?.found && res.spot) {
    if (requireConditionalStats && !hasConditionalGtoStats(res.spot)) {
      throw new Error('该节点可在学习页查看策略频率，EV 评分暂不可用。')
    }
    cacheTrainerResult(spotCache, cacheKey, res.spot)
    return { spot: res.spot, sourceMode: 'precomputed' }
  }

  // 2. Fallback to Browser CFR Web Worker (ZERO server-side dynamic solver calls)
  const preflop = computePreflopFallbackSpot({
    gametype: params.gametype,
    depth: params.depth,
    preflopActions: params.preflopActions,
    historySpot: params.historySpot ?? 0,
    solve: false,
  })
  if (preflop.actions.length === 0) throw new Error('此翻前节点已结束，请选择仍有行动的节点。')

  const actorPos = preflop.actorPos
  const villainPos = preflop.villainPos
  const actorSide = actorPos !== params.actorPos
    ? inferRelPos(actorPos as SeatPos, villainPos as SeatPos)
    : params.heroRelPos
  const { heroRange, villainRange } = getTrainerInputRanges({
    ...params, board: boardNorm, actorPos, villainPos, heroRange: heroOverride, villainRange: villainOverride,
  })
  const [oopRange, ipRange] = actorSide === 'OOP' ? [heroRange, villainRange] : [villainRange, heroRange]
  const replay = analyzePreflopActions(params.preflopActions, inferPlayersCountFromGametype(params.gametype), Number(params.depth), params.gametype)
  const facingAmt = Math.max(0, replay.highestBet - (replay.committed[actorPos] ?? 0))
  const displayPot = preflop.potBb
  const cfrPot = Math.max(0.5, Number((displayPot - facingAmt).toFixed(2)))
  const solveReq = {
    board: boardNorm,
    pot: cfrPot,
    displayPotBb: displayPot,
    stack: Number(params.depth) || params.stackBb,
    displayStackBb: preflop.stackBb,
    oopRange,
    ipRange,
    betSizes: params.difficulty === 'simple' ? [50] : [33, 75, 125],
    iterations: 180,
    actor: actorSide,
    actorPos,
    villainPos,
    facingBetBb: facingAmt,
    customActions: preflop.actions,
    sampleRangeByWeight: hasExplicitRanges,
    preferredHeroHands,
    sizeUnit: 'bb' as const,
  }
  const solved =
    typeof window !== 'undefined' ? await runBrowserCfrSolve(solveReq) : solveCustomSpotInBrowser(solveReq)

  const payload: SpotSolutionPayload = {
    spotKey: solved.spotKey,
    gametype: params.gametype,
    depth: params.depth,
    street: solved.street,
    board: boardNorm,
    preflopActions: params.preflopActions,
    flopActions: params.flopActions ?? '',
    turnActions: params.turnActions ?? '',
    riverActions: params.riverActions ?? '',
    historySpot: params.historySpot ?? 0,
    actorPos,
    villainPos,
    potType: params.potType,
    potBb: solved.potBb,
    stackBb: solved.stackBb,
    exactPrecomputed: false,
    solvedInBrowser: true,
    rangeCoverage: solved.rangeCoverage,
    handCoverage: solved.handCoverage,
    heroInputRange: heroRange,
    actions: solved.actions,
    heroRangeCount: solved.heroRangeCount || Object.values(solved.matrix).reduce((s, c) => s + c.combos, 0),
    villainRangeCount: solved.villainRangeCount,
    avgEv: solved.avgEv,
    avgEq: solved.avgEq,
    avgEqr: solved.avgEqr,
    matrix: solved.matrix,
    combos: solved.combos,
    breakdown: solved.breakdown,
    blockers: solved.blockers,
  }
  cacheTrainerResult(spotCache, cacheKey, payload)
  return { spot: payload, sourceMode: 'browser-cfr' }
}

export function createIdleTable(index: number, settings: TrainerSettings): TrainerTableState {
  return {
    tableIndex: index,
    handNo: 0,
    handWriteKey: '',
    recordRevision: 0,
    recordStatus: 'in_progress',
    phase: 'idle',
    gametype: settings.gametype,
    format: 'Cash',
    depth: settings.depth,
    potType: settings.preflopAction === 'random' ? 'SRP' : settings.preflopAction,
    street: settings.startSpot === 'preflop' ? 'preflop' : settings.street,
    boardCards: [],
    heroPos: settings.heroPos === 'random' ? 'BB' : settings.heroPos,
    villainPos: settings.villainPos === 'random' ? 'BTN' : settings.villainPos,
    heroRelPos: settings.relPos === 'random' ? 'OOP' : settings.relPos,
    heroHole: ['As', 'Ks'],
    villainHole: ['Qh', 'Jd'],
    villainRevealed: false,
    potBb: 5.5,
    heroStackBb: Number(settings.depth) || 100,
    villainStackBb: Number(settings.depth) || 100,
    streetCommitted: {},
    preflopActions: '',
    flopActions: '',
    turnActions: '',
    riverActions: '',
    historySpot: 0,
    spot: null,
    freqInputs: {},
    rngRoll: 50,
    trail: [],
    lastDecision: null,
    settlementNote: '',
    sourceMode: 'precomputed',
    error: '',
  }
}
