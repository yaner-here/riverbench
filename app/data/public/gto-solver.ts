import { createStudySpotPreview } from './spot-preview.ts'
import { matchesSampledPreflopSpot } from './preflop-spot.ts'
import { solveStudyFullTree, type TablePlanBuilder } from './planned-solution.ts'
import type { FullTreeAlgorithm, FullTreeBudget, FullTreePlan } from './full-tree.ts'
import type { WasmSolveTrace } from './wasm-solver.ts'
import { routes, spotSolutionSearchParams } from '../../routes.ts'
import { projectObservedAction } from './action-posterior.ts'
import { readCompactContinuation } from './browser-cfr/continuation.ts'
import type { BrowserSolveRequest, BrowserSolveResult } from './browser-cfr/types.ts'
import { cashStudyRake } from './cash-study-rake.ts'
import type { GtoSpotPayload, GtoSpotQuery, SpotAction } from './gto-library-types.ts'
import { hasConditionalGtoStats } from './gto-sample-evidence.ts'
import { DEFAULT_HOLDEM_BET_PCTS, headsUpBettingNode, postflopHistoryCode, simulateHandProgression } from './hand-progression.ts'
import { normalizeBrowserSolve, normalizeSpotSolution } from './normalize-solution.ts'
import { cards, cardText, grid, handClass, parseRange } from './poker.js'
import { runBrowserCfrSolve } from './solver-client.ts'
import type { SpotSolutionModel } from './spot-solution.ts'
import { conditionStudyHoldemRange } from './study-range-conditioning.ts'
import { defaultStudyHoldemRange, studyHoldemPresetRange, usesNl25StudyPresets } from './study-holdem-ranges.ts'
import { jsCardToNative, nativeCardToJs } from './wasm-solver.ts'

export type CachePolicy = 'prefer' | 'only' | 'bypass'
export class GtoCacheMiss extends Error {}

type Location = GtoSpotQuery & { board: string }
type Ranges = Record<string, string>

export interface SolverCursor {
  solutionId: string
  source: 'wasm' | 'database'
  location: Location
  root: BrowserSolveRequest
  tree?: BrowserSolveResult['strategyTree']
  history: string
  ranges: Ranges
  actorPos: string
  board: string
}

export interface GtoSolverRequest {
  location: Location
  model: BrowserSolveRequest
  policy: CachePolicy
  /** Allow a legacy strategy for the published game's default profile. */
  acceptPublishedProfile: boolean
  requireActionEvs?: boolean
  requiredCombo?: string
  continuation?: SolverCursor
  potType?: string
  fullTree?: { preview: SpotSolutionModel; algorithm: FullTreeAlgorithm; sampling?: boolean; budget: FullTreeBudget;
    parentId?: string; ranges: Ranges; manualRanges?: Ranges; locks?: BrowserSolveRequest['locks'] }
}
export interface SolveControls {
  localPlan?: TablePlanBuilder
  signal?: AbortSignal
  onProgress?: (percent: number) => void
  onWasmTrace?: (trace: WasmSolveTrace, model: BrowserSolveRequest) => void
  onPlanTrace?: (plan: FullTreePlan, trace: WasmSolveTrace) => void
}
export interface GtoSolverService {
  solve(request: GtoSolverRequest, controls?: SolveControls): Promise<SpotSolutionModel>
}

/** Build the sampled table model from the complete public history and all live seats. */
export function prepareTableSolve(location: Location, options: {
  policy: CachePolicy
  algorithm?: FullTreeAlgorithm
  sampling?: boolean
  budget?: FullTreeBudget
  parentId?: string
  seatRanges?: Ranges
  locks?: BrowserSolveRequest['locks']
  lockSource?: SpotSolutionModel
  acceptPublishedProfile?: boolean
  requireActionEvs?: boolean
}, state = simulateHandProgression(location)): GtoSolverRequest & { fullTree: NonNullable<GtoSolverRequest['fullTree']> } {
  const preview = options.lockSource ?? createStudySpotPreview({ ...location, flopActions: location.flopActions ?? '',
    turnActions: location.turnActions ?? '', riverActions: location.riverActions ?? '', historySpot: location.historySpot ?? 0 }, state)
  const variant = /^PLO5/i.test(location.gametype) ? 'plo5' : /^PLO4/i.test(location.gametype) ? 'plo4' : 'nlhe'
  const manualRanges = Object.fromEntries(Object.entries(options.seatRanges ?? {}).filter(([, range]) => range.trim()))
  const activeRanges = Object.fromEntries(state.currentActivePositions.map(seat => [seat, manualRanges[seat] ??
    (variant === 'nlhe' ? conditionStudyHoldemRange(defaultStudyHoldemRange(state.preflop, seat, location), state, state.street, seat) : '*')]))
  const ranges = { ...manualRanges, ...activeRanges }
  const preset = usesNl25StudyPresets(location)
  const legacyRangesMatch = !preset || (state.street !== 'preflop' || Boolean(location.preflopActions)) &&
    (options.policy === 'only' || !state.currentActivePositions.some(pos => studyHoldemPresetRange(state.preflop, pos, location)))
  const actorPos = state.actorPos ?? preview.actorPos
  const villainPos = state.villainPos
  const model: BrowserSolveRequest = { variant, board: location.board, pot: preview.potBb, stack: preview.stackBb,
    actorPos, villainPos, facingBetBb: state.facingBetBb, numOpponents: state.currentActivePositions.length - 1,
    oopRange: ranges[actorPos] ?? '*', ipRange: ranges[villainPos] ?? '*' }
  return { location, model, policy: options.policy, requireActionEvs: options.requireActionEvs,
    acceptPublishedProfile: options.sampling !== false && !options.parentId && legacyRangesMatch && (options.acceptPublishedProfile ?? true) && !Object.keys(manualRanges).length &&
      !options.locks?.length && options.budget?.iterations === undefined && options.budget?.nashConvTarget === undefined && options.budget?.maxSeatGainTarget === undefined,
    fullTree: { preview, sampling: options.sampling, algorithm: options.algorithm ?? (state.street === 'preflop' ? 'cfr_plus' : 'vanilla'), budget: options.budget ?? {},
      ranges, manualRanges, parentId: options.parentId, locks: options.locks } }
}

export function preparePostflopModel(location: Location, snapshot: BrowserSolveRequest,
  currentRanges: Ranges = {}, state = simulateHandProgression(location)): BrowserSolveRequest {
  const actor = snapshot.actorPos!
  const villain = snapshot.villainPos!
  const facing = snapshot.facingBetBb ?? 0
  const round = state.street === 'preflop' ? undefined : state[state.street]
  const matches = state.actorPos === actor && state.villainPos === villain && round && !round.invalidAction &&
    Math.abs(facing - round.facingBetBb) < .011 && state.currentActivePositions.length === 2
  const node = matches ? headsUpBettingNode(state) : undefined
  const oop = snapshot.actor === 'IP' ? villain : actor
  const ip = snapshot.actor === 'IP' ? actor : villain
  const range = (seat: string, fallback: string) => currentRanges[seat]?.trim() ||
    (node ? conditionStudyHoldemRange(defaultStudyHoldemRange(state.preflop, seat, location), state, state.street, seat) : fallback)
  return { ...snapshot, board: location.board, actor: snapshot.actor ?? 'OOP',
    precisionMode: snapshot.precisionMode ?? 'fast', numOpponents: snapshot.numOpponents ?? 1,
    betSizes: snapshot.betSizes?.length ? snapshot.betSizes : [...DEFAULT_HOLDEM_BET_PCTS],
    locks: snapshot.locks ?? [], sizeUnit: snapshot.sizeUnit ?? 'pot_pct', variant: snapshot.variant ?? 'nlhe',
    rake: snapshot.rake ?? cashStudyRake(location.gametype), bettingNode: node, canRaise: node ? round?.canRaise : snapshot.canRaise,
    pot: node ? Math.round((state.currentPotBb - facing) * 1000) / 1000 : snapshot.pot,
    stack: node ? state.actorStreetStartStackBb : snapshot.stack,
    displayPotBb: node ? state.currentPotBb : snapshot.displayPotBb,
    displayStackBb: node ? state.actorStackBeforeBb : snapshot.displayStackBb,
    oopRange: range(oop, snapshot.oopRange), ipRange: range(ip, snapshot.ipRange),
    retainStrategyTree: Boolean(node), includeActionLikelihoods: true }
}

export function advanceGtoSolution(
  spot: { potBb: number; solverCursor?: SolverCursor; combos: { combo: string; probs: Record<string, number> }[];
    matrix: SpotSolutionModel['matrix']; actions: SpotAction[] },
  action: SpotAction,
): SolverCursor | undefined {
  const cursor = spot.solverCursor
  if (!cursor) return
  const prior = cursor.ranges[cursor.actorPos]
  const actorSeat = cursor.actorPos === cursor.root.actorPos ? (cursor.root.actor === 'IP' ? 1 : 0) : (cursor.root.actor === 'IP' ? 0 : 1)
  const policies = Object.fromEntries(spot.combos.map(combo => [combo.combo, combo.probs]))
  if (cursor.tree) for (const row of cursor.tree.strategy) {
    if (row.player !== actorSeat || !(row.reach > 0) || !row.information_set.endsWith('|' + cursor.history)) continue
    const nativeHole = row.information_set.split('|')[0]!.split(',').filter(Boolean).map(Number)
    const combo = nativeHole.map(nativeCardToJs).sort((a, b) => a - b).map(cardText).join('')
    policies[combo] = Object.fromEntries(spot.actions.map((a, i) => [a.code, row.probabilities[i]!]))
  }
  // Library rows may only contain class averages. Expand those over the actual prior.
  if (prior) for (const { a, b } of parseRange(prior, cards(cursor.board))) {
    const combo = cardText(a) + cardText(b)
    const cell = spot.matrix[handClass(a, b)]
    if (!policies[combo] && cell?.combos && cell.probs[action.code] !== undefined) policies[combo] = cell.probs
  }
  const posterior = prior && projectObservedAction(prior, cursor.board, action.code, policies, 'representatives')
  let nativeAction = action.kind === 'raise' || action.kind === 'bet' || action.kind === 'allin'
    ? 'raise:' + Math.round((action.sizeBb ?? 0) * 1000) : action.kind
  if (nativeAction.startsWith('raise:') && cursor.tree) {
    const template = cursor.tree.strategy.find(row => row.player === actorSeat && row.information_set.endsWith('|' + cursor.history))
    // The UI uses hundredths of a BB; the native tree uses thousandths.
    nativeAction = template?.actions.find(edge => edge.startsWith('raise:') &&
      Number((Number(edge.slice(6)) / 1000).toFixed(2)) === action.sizeBb) ?? nativeAction
  }
  const street = cursor.board.length === 6 ? 'flopActions' : cursor.board.length === 8 ? 'turnActions' : 'riverActions'
  const code = postflopHistoryCode(action, spot.potBb)
  const location = { ...cursor.location, [street]: [cursor.location[street], code].filter(Boolean).join('-') }
  return { ...cursor, location, history: cursor.history + '/' + actorSeat + '=' + nativeAction,
    ranges: posterior ? { ...cursor.ranges, [cursor.actorPos]: posterior } : cursor.ranges }
}

export function continuesAt(cursor: SolverCursor, node: Location) {
  return node.board.startsWith(cursor.board) && cursor.location.gametype === node.gametype &&
    cursor.location.depth === node.depth && ['preflopActions', 'flopActions', 'turnActions', 'riverActions'].every(
      field => (cursor.location[field as keyof Location] ?? '') === (node[field as keyof Location] ?? ''))
}

function treeOptions(model: BrowserSolveRequest) {
  return JSON.stringify([model.rake?.fraction, model.rake?.capBb, model.rake?.noFlopNoDrop,
    model.variant ?? 'nlhe', model.precisionMode ?? 'fast', model.compactAlgorithm, model.betSizes, model.raiseSizes,
    model.sizeUnit ?? 'pot_pct', model.iterations, model.iterationBudget, model.nashConvTarget,
    model.runoutsSample, model.customActions, model.locks, model.sampleRangeByWeight, model.preserveHeroClasses])
}

function canonicalCombo(combo: string) {
  const hole = cards(combo).filter(card => card !== undefined)
  if (![2, 4, 5].includes(hole.length) || new Set(hole).size !== hole.length) throw new Error('底牌组合无效。')
  return hole.sort((a, b) => a - b).map(cardText).join('')
}

function sameCombo(a: string, b: string) { return canonicalCombo(a) === canonicalCombo(b) }

export async function gtoModelId({ location, model, fullTree }: Pick<GtoSolverRequest, 'location' | 'model' | 'fullTree'>) {
  // Sort object keys recursively, preserving ordered cards, action menus and range sampling order.
  const publicLine = [location.gametype, location.depth, location.board, location.preflopActions,
    location.flopActions ?? '', location.turnActions ?? '', location.riverActions ?? '', location.historySpot ?? 0]
  const locked = Boolean(fullTree?.locks?.length)
  const table = fullTree && {
    algorithm: fullTree.algorithm, sampling: fullTree.sampling === false ? false : undefined, budget: fullTree.budget, ranges: fullTree.ranges, manualRanges: fullTree.manualRanges,
    rangeSource: fullTree.parentId ? 'parent-action' : undefined,
    locks: locked ? fullTree.locks : undefined,
    lockedActions: locked ? fullTree.preview.actions.map(a => [a.code, a.kind, a.sizeBb]) : undefined,
    lockedHands: locked && model.variant !== 'nlhe'
      ? fullTree.locks!.map(lock => fullTree.preview.combos.find(c => c.hand === lock.hand)?.combo) : undefined,
  }
  const multiwayHoldem = Boolean(location.board) && (model.variant ?? 'nlhe') === 'nlhe' && (model.numOpponents ?? 1) >= 2
  const version = fullTree ? (multiwayHoldem ? 'table-v5' : 'table-v4') : 'postflop-v3'
  const json = JSON.stringify([version, publicLine, model, table], (_, value) =>
    value && typeof value === 'object' && !Array.isArray(value)
      ? Object.fromEntries(Object.keys(value).sort().map(key => [key, value[key]])) : value)
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(json))
  return Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2, '0')).join('')
}

export const postflopModelId = gtoModelId

export async function lookupPublishedSpot(location: GtoSpotQuery, signal?: AbortSignal, seats?: Pick<BrowserSolveRequest, 'actorPos' | 'villainPos'>): Promise<GtoSpotPayload | null> {
  const query = spotSolutionSearchParams(location)
  if (seats?.actorPos) query.set('actor_pos', seats.actorPos)
  if (seats?.villainPos) query.set('villain_pos', seats.villainPos)
  query.set('cache_policy', 'only')
  const response = await fetch(routes.workbenchApi.spotSolution.href() + '?' + query, { signal })
  if (!response.ok) throw new Error('HTTP ' + response.status)
  const data = await response.json() as { found: boolean; spot: GtoSpotPayload | null }
  return data.found ? data.spot : null
}

export interface GtoSolverProvider {
  solve(request: GtoSolverRequest, modelId: string, controls: SolveControls): Promise<SpotSolutionModel | undefined>
}

function cursorFor(request: BrowserSolveRequest, solutionId: string, location: Location): SolverCursor {
  const actor = request.actorPos!, villain = request.villainPos!
  return { solutionId, location, source: 'wasm', root: request, board: request.board, actorPos: actor,
    history: cards(request.board).map(card => '/' + jsCardToNative(card!)).join(''),
    ranges: { [actor]: request.actor === 'IP' ? request.ipRange : request.oopRange,
      [villain]: request.actor === 'IP' ? request.oopRange : request.ipRange } }
}

export class ApiCachedSolver implements GtoSolverProvider {
  constructor(private readonly lookup = lookupPublishedSpot) {}
  async solve(req: GtoSolverRequest, id: string, { signal }: SolveControls) {
    const cached = await this.lookup({ ...req.location, modelId: id }, signal, req.model)
    if (!cached || (cached.modelId ? cached.modelId !== id : !req.acceptPublishedProfile || req.continuation) ||
      cached.actorPos !== req.model.actorPos || cached.villainPos !== req.model.villainPos ||
      (req.requireActionEvs && !hasConditionalGtoStats(cached)) ||
      (req.model.canRaise === false && req.model.facingBetBb && cached.actions.some(a => a.kind === 'raise' || a.kind === 'allin'))) return
    if (!Array.isArray(cached.combos) || !cached.matrix || !Array.isArray(cached.actions)) return
    if (req.fullTree && !cached.modelId) {
      const state = simulateHandProgression(req.location)
      if (state.street === 'preflop' && !matchesSampledPreflopSpot(cached, req.location, state.preflop)) return
      if (state.street !== 'preflop' && state.currentActivePositions.length > 2) return
    }
    if (!cached.modelId && req.location.board && req.model.variant === 'nlhe') {
      const state = simulateHandProgression(req.location)
      if (state.isMultiwayPreflop) {
        const legal = new Set(parseRange('*', cards(req.location.board)).map(({ a, b }) => handClass(a, b)))
        if (state.currentActivePositions.length !== 2 || grid.some(hand => {
          const cell = cached.matrix[hand]
          return legal.has(hand) ? !cell?.combos || !cached.actions.some(a => cell.probs[a.code] > 0) : cell?.combos > 0
        })) return
      }
    }
    const evaluated = req.requiredCombo
      ? cached.combos.filter(row => sameCombo(row.combo, req.requiredCombo!))
      : [...cached.combos, ...Object.values(cached.ploBuckets ?? cached.matrix).filter(cell => cell.combos > 0)]
    if ((req.requiredCombo || req.requireActionEvs) && (!evaluated.length ||
      !cached.actions.length || evaluated.some(row => cached.actions.some(action => !Number.isFinite(row.probs[action.code]) ||
        (req.requireActionEvs && !Number.isFinite(row.actionEvs?.[action.code])))))) return
    const result = normalizeSpotSolution(cached)
    result.solvedInBrowser = false
    const solutionId = cached.modelId ?? 'library:' + cached.spotKey
    if (!req.fullTree) {
      result.solverCursor = cursorFor(req.model, cached.modelId ?? 'library:' + cached.spotKey, req.location)
      result.solverCursor.source = 'database'
      result.solverCursor.tree = cached.strategyTree
    }
    if (cached.modelId) {
      result.fullTreeEvidence = cached.fullTreeEvidence
      result.iterations = cached.iterations
      result.browserConvergence = cached.convergence
      result.rangeCoverage = cached.rangeCoverage
      result.handCoverage = cached.handCoverage
    }
    result.solverProvenance = { source: 'database', solutionId, match: cached.modelId ? 'model' : 'published-profile',
      ...(req.fullTree?.parentId && { parentId: req.fullTree.parentId }) }
    return result
  }
}

export class BrowserWasmSolver implements GtoSolverProvider {
  constructor(private readonly execute = runBrowserCfrSolve) {}
  async solve(req: GtoSolverRequest, id: string, controls: SolveControls) {
    const parent = req.continuation
    const { model, location } = req
    if (req.fullTree) {
      const { preview, algorithm, budget, locks, ranges, manualRanges } = req.fullTree
      const solved = await solveStudyFullTree(preview, algorithm, budget, controls.signal ?? new AbortController().signal,
        controls.onProgress, locks, ranges, controls.onPlanTrace, manualRanges, controls.localPlan, req.fullTree.parentId ? 'parent-action' : 'independent', req.fullTree.sampling)
      if (req.requiredCombo && !solved.combos.some(row => sameCombo(row.combo, req.requiredCombo!))) {
        throw new Error('当前范围中没有该底牌组合的策略。')
      }
      solved.solverProvenance = req.fullTree.parentId
        ? { source: 'wasm', solutionId: id, match: 'resolve', parentId: req.fullTree.parentId }
        : { source: 'wasm', solutionId: id, match: 'root' }
      return solved
    }
    const solved = await this.execute(model, controls.onProgress, { signal: controls.signal,
      onWasmTrace: controls.onWasmTrace && (trace => controls.onWasmTrace!(trace, model)) })
    if (req.requiredCombo && !solved.combos.some(row => sameCombo(row.combo, req.requiredCombo!))) {
      throw new Error('当前范围中没有该底牌组合的策略。')
    }
    const cursor = cursorFor(model, id, location)
    cursor.tree = solved.strategyTree
    return compactSpot(req, solved, cursor, parent ? 'resolve' : 'root')
  }
}

function compactSpot(req: GtoSolverRequest, solved: BrowserSolveResult, cursor: SolverCursor,
  match: 'subtree' | 'resolve' | 'root') {
  const { location, model } = req
  const result = normalizeBrowserSolve(solved, { ...location, flopActions: location.flopActions ?? '',
    turnActions: location.turnActions ?? '', riverActions: location.riverActions ?? '',
    historySpot: location.historySpot ?? 0, potType: req.potType })
  result.solverCursor = cursor
  result.solvedInBrowser = cursor.source === 'wasm'
  result.browserSolveRequest = model
  result.solverProvenance = { source: cursor.source, solutionId: cursor.solutionId, match, parentId: req.continuation?.solutionId }
  return result
}

export function createGtoSolverService(database: GtoSolverProvider = new ApiCachedSolver(),
  wasm: GtoSolverProvider = new BrowserWasmSolver()): GtoSolverService {
  return { async solve(req, controls = {}) {
    controls.signal?.throwIfAborted()
    if (req.continuation && !continuesAt(req.continuation, req.location)) throw new Error('后续节点的公共行动线与父节点不符。')
    if (!req.fullTree && (req.continuation || req.requiredCombo)) {
      const { model, continuation } = req
      const oop = model.actor === 'IP' ? model.villainPos! : model.actorPos!
      const ip = model.actor === 'IP' ? model.actorPos! : model.villainPos!
      req = { ...req, model: { ...model, oopRange: continuation?.ranges[oop] ?? model.oopRange,
        ipRange: continuation?.ranges[ip] ?? model.ipRange,
        preferredHeroHands: req.requiredCombo ? [canonicalCombo(req.requiredCombo)] : model.preferredHeroHands } }
    }
    const id = await gtoModelId(req)
    const parent = req.continuation
    if (parent?.tree && treeOptions(parent.root) === treeOptions(req.model) && !req.fullTree && !(req.policy === 'only' && parent.source !== 'database') &&
      !(req.policy === 'bypass' && parent.source === 'database')) {
      const child = readCompactContinuation(parent.root, parent.tree, parent.history, req.model)
      if (child && (!req.requiredCombo || child.combos.some(row => sameCombo(row.combo, req.requiredCombo!)))) {
        return compactSpot(req, child, { ...parent, location: req.location, actorPos: req.model.actorPos! }, 'subtree')
      }
    }
    if (req.policy !== 'bypass') {
      try {
        const spot = await database.solve(req, id, controls)
        controls.signal?.throwIfAborted()
        if (spot) return spot
      } catch (error) {
        controls.signal?.throwIfAborted()
        if (req.policy === 'only') throw error
      }
    }
    if (req.policy === 'only') throw new GtoCacheMiss('没有与当前局面及求解要求匹配的缓存策略。')
    controls.signal?.throwIfAborted()
    const result = await wasm.solve(req, id, controls)
    if (!result) throw new Error('当前节点没有可用的 WASM 策略。')
    return result
  } }
}

export const gtoSolver = createGtoSolverService()
