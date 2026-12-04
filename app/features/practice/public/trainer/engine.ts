import type { TrainerSettings } from './settings/model.ts'
import type { TrainerTableState } from './table-state.ts'
import type { SpotSolutionPayload } from '../types.ts'
import type { GtoFlopReportRow } from '../../../../data/public/gto-library-types.ts'
import type { SpotBlueprint } from './engine/scenarios.ts'
import { apiListAggregatedReports } from '../api.ts'
import { hasConditionalGtoStats } from '../../../../data/public/gto-sample-evidence.ts'
import { getTrainerInputRanges } from './engine/deal.ts'
import { simulateHandProgression } from '../../../../data/public/hand-progression.ts'
import { gtoSolver, preparePostflopModel, prepareTableSolve, type CachePolicy, type SolverCursor } from '../../../../data/public/gto-solver.ts'

export { type SpotBlueprint, rollRngDice, pickSpotBlueprint } from './engine/scenarios.ts'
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
  drawTrainerBoardTo,
  evaluateShowdownWinner,
  trainerRunoutEquity,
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
      subset: settings.subset,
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
  difficulty?: 'standard' | 'simple'
  cachePolicy?: CachePolicy
  tableModel?: boolean
  budget?: import('../../../../data/public/full-tree.ts').FullTreeBudget
  seatRanges?: Record<string, string>
  postflopCachePolicy?: CachePolicy
  continuation?: SolverCursor
  requireConditionalStats?: boolean
  signal?: AbortSignal
}): Promise<{ spot: SpotSolutionPayload; sourceMode: 'precomputed' | 'browser-cfr' }> {
  params.signal?.throwIfAborted()
  const boardNorm = (params.board ?? '').replace(/\s+/g, '')
  const heroOverride = params.heroRange?.trim() ?? ''
  const villainOverride = params.villainRange?.trim() ?? ''
  const hasExplicitRanges = Boolean(heroOverride || villainOverride)
  const cacheKey = [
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
    params.cachePolicy ?? params.postflopCachePolicy ?? 'prefer',
    Boolean(params.tableModel),
    params.requireConditionalStats ?? true,
    JSON.stringify(params.budget ?? {}),
    JSON.stringify(Object.entries(params.seatRanges ?? {}).sort()),
  ].join('|')
  const cached = spotCache.get(cacheKey)
  const requireConditionalStats = params.requireConditionalStats ?? true
  if (params.cachePolicy !== 'bypass' && !params.continuation && cached && (!requireConditionalStats || hasConditionalGtoStats(cached))) {
    return { spot: cached, sourceMode: cached.solvedInBrowser ? 'browser-cfr' : 'precomputed' }
  }

  const location = { gametype: params.gametype, depth: params.depth, board: boardNorm,
    preflopActions: params.preflopActions, flopActions: params.flopActions ?? '', turnActions: params.turnActions ?? '',
    riverActions: params.riverActions ?? '', historySpot: params.historySpot ?? 0 }
  const state = simulateHandProgression(location)
  const policy = params.cachePolicy ?? params.postflopCachePolicy ?? 'prefer'
  if (params.tableModel || !boardNorm || /^PLO/i.test(params.gametype) || (state.preflop.readyForFlop && state.currentActivePositions.length > 2) || /pko/i.test(params.gametype)) {
    if (!state.actorPos) throw new Error('当前行动路径没有待决策的座位。')
    const seatRanges = { ...params.seatRanges }
    if (heroOverride) seatRanges[state.actorPos] = heroOverride
    if (villainOverride) seatRanges[state.villainPos] = villainOverride
    const request = prepareTableSolve(location, { policy, budget: params.budget, seatRanges, requireActionEvs: requireConditionalStats }, state)
    const result = await gtoSolver.solve(request, { signal: params.signal })
    if (requireConditionalStats && (result.fullTreeEvidence?.evUnit === '奖金池百分点' ||
      ![...result.combos, ...Object.values(result.ploBuckets ?? result.matrix)].some(row =>
        result.actions.length && result.actions.every(action => Number.isFinite(row.actionEvs?.[action.code]))))) {
      throw new Error('该节点缺少可用于 BB 评分的逐行动 EV。')
    }
    const spot = { ...result, seatRanges: request.fullTree!.ranges, heroInputRange: request.fullTree!.ranges[state.actorPos] }
    cacheTrainerResult(spotCache, cacheKey, spot)
    return { spot, sourceMode: result.solvedInBrowser ? 'browser-cfr' : 'precomputed' }
  }
  const { heroRange, villainRange } = getTrainerInputRanges(params)
  const oop = params.heroRelPos === 'OOP'
  const facing = params.isFacingBet ? params.facingBetBb ?? 0 : 0
  const model = preparePostflopModel(location, { board: boardNorm, actor: params.heroRelPos,
    actorPos: params.actorPos, villainPos: params.villainPos, pot: Math.max(.5, params.potBb - facing),
    displayPotBb: params.potBb, stack: params.stackBb, facingBetBb: facing,
    oopRange: oop ? heroRange : villainRange, ipRange: oop ? villainRange : heroRange,
    betSizes: params.difficulty === 'simple' ? [50] : [33, 75, 125], iterations: 180,
  }, params.continuation?.ranges ?? { ...params.seatRanges, [params.actorPos]: heroOverride || params.seatRanges?.[params.actorPos] || '', [params.villainPos]: villainOverride || params.seatRanges?.[params.villainPos] || '' })
  const result = await gtoSolver.solve({ location, model, policy,
    acceptPublishedProfile: Boolean(params.preflopActions) && !hasExplicitRanges && !Object.keys(params.seatRanges ?? {}).length && params.difficulty !== 'simple',
    requireActionEvs: requireConditionalStats, continuation: params.continuation, potType: params.potType }, { signal: params.signal })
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
