import { classifyOmahaBucket } from './browser-cfr.ts'
import type { FullTreeAlgorithm, FullTreeBudget, FullTreePlan, FullTreeResult, StudyRangeSource, StudySeatRanges } from './full-tree.ts'
import { DEFAULT_HOLDEM_BET_PCTS, postflopBetCode, postflopCommitmentTarget, SUITS } from './hand-progression.ts'
import { cards, cardText, handClass, parseRange } from './poker.js'
import { classifyPostflopCombo } from './postflop-hand-category.ts'
import { runFullTreeSolve } from './solver-client.ts'
import { jsCardToNative, nativeCardToJs, type CompactSolveRow, type WasmSolveTrace } from './wasm-solver.ts'
import { routes, spotSolutionSearchParams } from '../../routes.ts'
import type { ComboItem, GtoBreakdownBucket, MatrixCell, SpotAction } from './gto-library-types.ts'
import { createEmptyHoldemMatrix, type SpotSolutionModel } from './spot-solution.ts'
type NodelockEntry = { hand: string; probs: Record<string, number> }

function summarizeFullTreeBreakdown(combos: readonly ComboItem[]): GtoBreakdownBucket[] {
  const buckets = new Map<string, {
    category: string
    group: GtoBreakdownBucket['group']
    combos: number
    weight: number
    evSum: number
    eqSum: number
    actionSum: Record<string, number>
  }>()
  let totalWeight = 0
  for (const combo of combos) {
    totalWeight += combo.weight
    for (const [group, category] of [['made', combo.handCategory], ['draw', combo.drawCategory]] as const) {
      if (!category || category === '无听牌') continue
      const key = `${group}:${category}`
      let bucket = buckets.get(key)
      if (!bucket) {
        bucket = { category, group, combos: 0, weight: 0, evSum: 0, eqSum: 0, actionSum: {} }
        buckets.set(key, bucket)
      }
      bucket.combos++
      bucket.weight += combo.weight
      bucket.evSum += combo.ev * combo.weight
      bucket.eqSum += combo.eq * combo.weight
      for (const [code, probability] of Object.entries(combo.probs)) {
        bucket.actionSum[code] = (bucket.actionSum[code] ?? 0) + probability * combo.weight
      }
    }
  }
  return [...buckets.values()].sort((a, b) => b.weight - a.weight).map((bucket) => ({
    category: bucket.category,
    group: bucket.group,
    combos: bucket.combos,
    pct: Number((100 * bucket.weight / totalWeight).toFixed(1)),
    ev: bucket.evSum / bucket.weight,
    eq: bucket.eqSum / bucket.weight,
    probs: Object.fromEntries(Object.entries(bucket.actionSum).map(([code, sum]) => [code, sum / bucket.weight])),
  }))
}

function expandSampledPreflopRows(rows: CompactSolveRow[], holes: ReturnType<typeof parseRange>) {
  const byClass = new Map(rows.map((row) => {
    const [a, b] = row.information_set.split(',').map((id) => nativeCardToJs(Number(id)))
    return [handClass(a!, b!), row]
  }))
  const classWeights = new Map<string, number>()
  for (const { a, b, w } of holes) {
    const hand = handClass(a, b)
    classWeights.set(hand, (classWeights.get(hand) ?? 0) + w)
  }
  return holes.flatMap(({ a, b, w }) => {
    const hand = handClass(a, b)
    const row = byClass.get(hand)
    if (!row) return []
    const [first, second] = [jsCardToNative(a), jsCardToNative(b)].sort((x, y) => x - y)
    // Native preflop policy is reported per class. Apportion its mass across
    // the configured holes, retaining their relative input weights.
    return [{ ...row, information_set: `${first},${second},|`, reach: row.reach * (w / classWeights.get(hand)!) }]
  })
}

function scaleSampledEvidence(evidence: FullTreeResult['sampledPreflop'], evScale: number) {
  if (!evidence) return evidence
  const { gain: rawGain, standardError: rawError, validationDealsPerSeed } = evidence.nashConvEstimate ?? {}
  const gain = typeof rawGain === 'number' ? rawGain * evScale : undefined
  const standardError = typeof rawError === 'number' ? rawError * evScale : undefined
  const nashConvEstimate = gain !== undefined && Number.isFinite(gain) && validationDealsPerSeed !== undefined &&
    Number.isSafeInteger(validationDealsPerSeed) && validationDealsPerSeed > 0 ? {
    gain, validationDealsPerSeed,
    standardError: standardError !== undefined && Number.isFinite(standardError) && standardError >= 0 ? standardError : undefined,
  } : undefined
  const bound = evidence.responseUpperBound
  const maxGain = bound ? bound.maxGain * evScale : undefined
  const responseUpperBound = bound && maxGain !== undefined && Number.isFinite(maxGain) && maxGain >= 0 &&
    bound.confidence > 0 && bound.confidence < 1 && Number.isSafeInteger(bound.validationDealsPerSeed) &&
    bound.validationDealsPerSeed >= 2 ? { ...bound, maxGain } : undefined
  const raw = evidence.modelNashConv
  const modelNashConv = raw && Number.isFinite(raw.value) && raw.value >= 0 &&
    Number.isSafeInteger(raw.deals) && raw.deals > 0 ? { ...raw, value: raw.value * evScale,
      upper95: raw.upper95 !== undefined && Number.isFinite(raw.upper95) && raw.upper95 >= raw.value
        ? raw.upper95 * evScale : undefined } : undefined
  return { ...evidence, nashConvEstimate, responseUpperBound, modelNashConv }
}

export type TablePlanBuilder = (location: SpotSolutionModel, algorithm: FullTreeAlgorithm, iterations?: number,
  target?: number | null, ranges?: StudySeatRanges, maxSeatGainTarget?: number, rangeSource?: StudyRangeSource, sampling?: boolean) => FullTreePlan

async function fetchTablePlan(preview: SpotSolutionModel, algorithm: FullTreeAlgorithm, iterations: number | undefined,
  target: number | null | undefined, maxSeatGainTarget: number | undefined, manualRanges: StudySeatRanges | undefined, signal: AbortSignal, rangeSource: StudyRangeSource, sampling: boolean) {
  const params = spotSolutionSearchParams(preview)
  params.set('cache_policy', 'bypass')
  params.set('full_tree_algorithm', algorithm === 'vanilla' ? 'cfr' : algorithm)
  if (!sampling) params.set('full_tree_sampling', 'off')
  if (rangeSource === 'parent-action') params.set('range_source', rangeSource)
  if (iterations !== undefined) params.set('full_tree_iterations', String(iterations))
  if (preview.board && target != null) params.set('full_tree_nash_conv_target', String(target))
  if (!preview.board && maxSeatGainTarget !== undefined) params.set('full_tree_max_seat_gain_target', String(maxSeatGainTarget))
  const response = manualRanges && Object.values(manualRanges).some(range => range.trim())
    ? await fetch(`${routes.workbenchApi.fullTreePlan.href()}?${params}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ seatRanges: manualRanges }), signal,
    })
    : await fetch(`${routes.workbenchApi.spotSolution.href()}?${params}`, { signal })
  const payload = await response.json() as { plan?: FullTreePlan; error?: string }
  if (!response.ok || !payload.plan) throw new Error(payload.error ?? `无法准备全树模型（HTTP ${response.status}）`)
  return payload.plan
}

export async function solveStudyFullTree(
  preview: SpotSolutionModel, algorithm: FullTreeAlgorithm, { iterations, nashConvTarget, maxSeatGainTarget }: FullTreeBudget, signal: AbortSignal,
  onProgress?: (percent: number) => void,
  locks: readonly NodelockEntry[] = [],
  seatRanges?: StudySeatRanges,
  onWasmTrace?: (plan: FullTreePlan, trace: WasmSolveTrace) => void,
  manualRanges = seatRanges,
  localPlan?: TablePlanBuilder,
  rangeSource: StudyRangeSource = 'independent', sampling = true,
): Promise<SpotSolutionModel> {
  const edited = seatRanges && Object.values(seatRanges).some((range) => range.trim())
  const plan = localPlan ? localPlan(preview, algorithm, iterations, nashConvTarget, manualRanges, maxSeatGainTarget, rangeSource, sampling) :
    await fetchTablePlan(preview, algorithm, iterations, nashConvTarget, maxSeatGainTarget, manualRanges, signal, rangeSource, sampling)
  const plo = plan.variant !== 'nlhe'
  const boardCards = cards(preview.board).filter((card) => card !== undefined)
  const actorRange = !plo ? seatRanges?.[plan.actorPos]?.trim() : undefined
  const manualHoles = actorRange && actorRange !== '*' ? parseRange(actorRange, boardCards) : undefined
  if (locks.length) {
    const toCanonical = (id: number) => cardText(plan.canonicalSuitToOriginal
      ? (id & ~3) + plan.canonicalSuitToOriginal.indexOf(id % SUITS.length)
      : id)
    const manualCombos = manualHoles && new Set(manualHoles.map(({ a, b }) => a * 52 + b))
    const records = locks.flatMap(({ hand, probs }) => {
      const holeSets = plan.variant === 'nlhe'
        ? parseRange(hand, boardCards).filter(({ a, b }) => !manualCombos || manualCombos.has(a * 52 + b))
          .map(({ a, b }) => [a, b])
        : [cards(preview.combos.find((combo) => combo.hand === hand)?.combo ?? '') as number[]].filter((hole) => hole.length >= 4)
      const actions = preview.actions.map((action) => {
        const kind = action.kind === 'bet' || action.kind === 'raise' || action.kind === 'allin'
          ? `raise:${Math.round((action.sizeBb ?? 0) * 100)}` : action.kind
        return `${kind} ${probs[action.code] ?? 0}`
      })
      return holeSets.map((hole) => `${hole.map(toCanonical).join(' ')} ${actions.length} ${actions.join(' ')}`)
    })
    plan.trace += ` study_locks ${records.length} ${records.join(' ')}`
  }
  onProgress?.(1)
  const result = await runFullTreeSolve(plan, signal, onProgress, onWasmTrace && ((trace) => onWasmTrace(plan, trace)))
  const sampled = result.sampledPreflop ?? result.sampledStudy
  const holdemHoles = plo ? [] : parseRange('*', boardCards)
  const possibleCombos = new Map<string, number>()
  for (const { a, b } of holdemHoles) {
    const hand = handClass(a, b)
    possibleCombos.set(hand, 1 + (possibleCombos.get(hand) ?? 0))
  }
  let rows = result.rows
  if (sampled && !plo && preview.street === 'preflop') {
    let eligibleHoles = manualHoles ?? holdemHoles
    for (const [seat, rawRange] of Object.entries(seatRanges ?? {})) {
      const range = rawRange.trim()
      if (!range || range === '*' || seat === plan.actorPos) continue
      const opponents = parseRange(range, boardCards)
      // The native result reports classes. A class reach does not make an
      // exact holding possible if it blocks every holding at another seat.
      eligibleHoles = eligibleHoles.filter(({ a, b }) => opponents.some((opponent) =>
        a !== opponent.a && a !== opponent.b && b !== opponent.a && b !== opponent.b))
    }
    rows = expandSampledPreflopRows(rows, eligibleHoles)
  }
  const mass = rows.reduce((sum, row) => sum + row.reach, 0)
  const evScale = result.prizePool > 0 ? 100 / result.prizePool : 1 / result.chipsPerBb
  const actions = result.rows[0]!.actions.map((action): SpotAction => {
    const stats = { totalFreq: 0, combosCount: 0 }
    if (action === 'fold') return { ...stats, code: 'F', label: 'Fold', kind: 'fold' }
    if (action === 'check') return { ...stats, code: 'X', label: 'Check', kind: 'check' }
    if (action === 'call') return { ...stats, code: 'C', label: preview.street === 'preflop' && !/R/i.test(preview.preflopActions) && result.call === result.chipsPerBb ? 'Limp 1' : 'Call', kind: 'call', sizeBb: result.call / result.chipsPerBb }
    const chips = Number(action.slice(6))
    const sizeBb = chips / result.chipsPerBb
    if (chips === result.allInTo) return { ...stats, code: 'RAI', label: `All-in ${sizeBb}`, kind: 'allin', sizeBb }
    if (preview.street !== 'preflop' && result.call === 0) {
      const potBb = result.pot / result.chipsPerBb
      const configuredPct = (plo ? [50, 100] : DEFAULT_HOLDEM_BET_PCTS).find((pct) =>
        postflopCommitmentTarget(`B${pct}`, Infinity, 0, potBb) === sizeBb)
      const pct = configuredPct ?? Number((100 * chips / result.pot).toFixed(4))
      return { ...stats, code: postflopBetCode(sizeBb, potBb, `B${pct}`), label: `Bet ${sizeBb}`, kind: 'bet', sizeBb }
    }
    return { ...stats, code: `R${sizeBb}`, label: `Raise ${sizeBb}`, kind: 'raise', sizeBb }
  })
  const groups = new Map<string, { cell: MatrixCell; mass: number }>()
  const combos: ComboItem[] = []
  let avgEv = 0
  let avgEq = 0
  for (const row of rows) {
    if (!(row.reach > 0)) continue
    const hole = row.information_set.split('|')[0]!.split(',').filter(Boolean).map((card) => nativeCardToJs(Number(card)))
    const hand = plo ? classifyOmahaBucket(hole) : handClass(hole[0]!, hole[1]!)
    const categories = !plo && boardCards.length >= 3 ? classifyPostflopCombo(hole, boardCards) : undefined
    const combo: ComboItem = {
      combo: hole.map(cardText).join(''), hand, weight: row.reach / mass, ev: 0, eq: row.equity ?? 0, eqr: 0,
      blockerEvDelta: 0, blockerFoldDelta: 0, probs: {}, actionEvs: {},
      handCategory: categories?.made ?? '', drawCategory: categories?.draw ?? '',
    }
    let group = groups.get(hand)
    if (!group) {
      group = { mass: 0, cell: { hand, combos: 0, reach: 1, ev: 0, eq: 0, eqr: 0, locked: locks.some((lock) => lock.hand === hand), probs: {}, actionEvs: {} } }
      groups.set(hand, group)
    }
    const { cell } = group
    group.mass += combo.weight
    cell.combos++
    if (plo && result.sampledStudy) {
      // Sampled Study reach is the bucket's observed deal mass over both seeds.
      const samples = Math.round(row.reach * 2 * result.sampledStudy.evaluationDealsPerSeed)
      cell.evaluationSamples = (cell.evaluationSamples ?? 0) + samples
    }
    for (const [i, action] of actions.entries()) {
      const p = row.probabilities[i]!
      const ev = row.action_evs[i]
      combo.probs[action.code] = p
      action.totalFreq += combo.weight * p
      cell.probs[action.code] = (cell.probs[action.code] ?? 0) + combo.weight * p
      if (ev !== null && ev !== undefined) {
        combo.actionEvs[action.code] = ev * evScale
        combo.ev += p * ev * evScale
        cell.actionEvs[action.code] = (cell.actionEvs[action.code] ?? 0) + combo.weight * ev * evScale
      }
    }
    cell.ev += combo.weight * combo.ev
    cell.eq += combo.weight * combo.eq
    avgEv += combo.weight * combo.ev
    avgEq += combo.weight * combo.eq
    combos.push(combo)
  }
  const hands: Record<string, MatrixCell> = {}
  const handCoverage: SpotSolutionModel['handCoverage'] = manualHoles ? {} : edited ? undefined : preview.handCoverage
  const maxReach = Math.max(0, ...[...groups].map(([hand, { mass }]) => mass / (possibleCombos.get(hand) ?? 1)))
  for (const [hand, { cell, mass: handMass }] of groups) {
    cell.reach = maxReach > 0 ? handMass / ((possibleCombos.get(hand) ?? 1) * maxReach) : 0
    cell.ev /= handMass
    cell.eq /= handMass
    for (const action of actions) {
      cell.probs[action.code]! /= handMass
      if (action.code in cell.actionEvs) cell.actionEvs[action.code]! /= handMass
      action.combosCount += cell.combos * cell.probs[action.code]!
    }
    hands[hand] = cell
  }
  if (manualHoles && handCoverage) {
    for (const { a, b } of manualHoles) {
      const hand = handClass(a, b)
      const coverage = handCoverage[hand] ??= { input: 0, solved: hands[hand]?.combos ?? 0 }
      coverage.input++
    }
  }
  return {
    ...preview, solvedInBrowser: true, preflopActionPreview: false, solverBackend: 'wasm_full_tree', solverEngine: result.engine, actions, combos, avgEv, avgEq,
    iterations: result.iterations, elapsedMs: result.elapsedMs, potBb: result.pot / result.chipsPerBb,
    stackBb: result.stack / result.chipsPerBb, potType: plan.potType, actorPos: plan.actorPos, villainPos: plan.villainPos,
    heroRangeCount: combos.length, villainRangeCount: plan.combinationsBySeat[plan.villainPos] ?? 0,
    matrix: plo ? preview.matrix : { ...(edited ? createEmptyHoldemMatrix() : preview.matrix), ...hands },
    ploBuckets: plo ? hands : undefined, handCoverage,
    breakdown: !plo && boardCards.length >= 3 ? summarizeFullTreeBreakdown(combos) : [],
    fullTreeEvidence: {
      iterationBudget: plan.iterationBudget ?? iterations ?? result.iterations,
      nashConvTarget: plan.nashConvTarget, maxSeatGainTarget: plan.maxSeatGainTarget,
      stopReason: result.stopReason,
      algorithm: result.algorithm, nodes: result.nodes,
      sampledPreflop: scaleSampledEvidence(result.sampledPreflop, evScale),
      sampledStudy: scaleSampledEvidence(result.sampledStudy, evScale),
      conditionedActions: plan.conditionedActions,
      nashConv: result.nashConv === null ? null : result.nashConv * evScale,
      evUnit: result.prizePool > 0 ? '奖金池百分点' : 'BB', combinationsBySeat: plan.combinationsBySeat,
      actorClassCoverage: plan.actorRangeClasses === undefined ? undefined : { solved: groups.size, input: plan.actorRangeClasses },
      checkdownSamples: result.checkdownSamples, jointHands: result.jointHands,
    },
  }
}
