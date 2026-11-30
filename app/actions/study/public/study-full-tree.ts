import { classifyOmahaBucket } from '../../../data/public/browser-cfr.ts'
import type { FullTreeAlgorithm, FullTreeBudget, FullTreePlan } from '../../../data/public/full-tree.ts'
import { DEFAULT_HOLDEM_BET_PCTS, postflopCommitmentTarget, SUITS } from '../../../data/public/hand-progression.ts'
import { cards, cardText, handClass, parseRange } from '../../../data/public/poker.js'
import { classifyPostflopCombo } from '../../../data/public/postflop-hand-category.ts'
import { runFullTreeSolve } from '../../../data/public/solver-client.ts'
import { jsCardToNative, nativeCardToJs } from '../../../data/public/wasm-solver.ts'
import { routes, spotSolutionSearchParams } from '../../../routes.ts'
import type { ComboItem, GtoBreakdownBucket, MatrixCell, SpotAction } from '../../../data/public/gto-library-types.ts'
import type { SpotSolutionModel } from '../../../data/public/spot-solution.ts'
import type { NodelockEntry } from './study-types.ts'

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

export async function solveStudyFullTree(
  preview: SpotSolutionModel, algorithm: FullTreeAlgorithm, { iterations, nashConvTarget }: FullTreeBudget, signal: AbortSignal,
  onProgress?: (percent: number) => void,
  locks: readonly NodelockEntry[] = [],
): Promise<SpotSolutionModel> {
  const params = spotSolutionSearchParams(preview)
  params.set('cache_policy', 'bypass')
  params.set('full_tree_algorithm', algorithm)
  if (iterations !== undefined) params.set('full_tree_iterations', String(iterations))
  if (nashConvTarget !== undefined) params.set('full_tree_nash_conv_target', nashConvTarget === null ? 'off' : String(nashConvTarget))
  const response = await fetch(`${routes.workbenchApi.spotSolution.href()}?${params}`, { signal })
  const payload = await response.json() as { plan?: FullTreePlan; error?: string }
  if (!response.ok || !payload.plan) throw new Error(payload.error ?? `无法准备全树模型（HTTP ${response.status}）`)
  const plan = payload.plan
  if (locks.length) {
    const toCanonical = (id: number) => cardText(plan.canonicalSuitToOriginal
      ? (id & ~3) + plan.canonicalSuitToOriginal.indexOf(id % SUITS.length)
      : id)
    const records = locks.flatMap(({ hand, probs }) => {
      const holeSets = plan.variant === 'nlhe'
        ? parseRange(hand, cards(preview.board)).map(({ a, b }) => [a, b])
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
  const result = await runFullTreeSolve(plan, signal, onProgress)
  const plo = plan.variant !== 'nlhe'
  const sampled = result.sampledPreflop ?? result.sampledStudy
  const holdemHoles = plo ? [] : parseRange('*', cards(preview.board))
  const possibleCombos = new Map<string, number>()
  for (const { a, b } of holdemHoles) {
    const hand = handClass(a, b)
    possibleCombos.set(hand, 1 + (possibleCombos.get(hand) ?? 0))
  }
  const rootRows = sampled && !plo && preview.street === 'preflop' ? new Map(result.rows.map((row) => {
    const [a, b] = row.information_set.split(',').map((id) => nativeCardToJs(Number(id)))
    return [handClass(a!, b!), row]
  })) : undefined
  // Sampled opening policies share all suit-equivalent combinations in a class.
  const rows = rootRows ? holdemHoles.flatMap(({ a, b }) => {
    const [first, second] = [jsCardToNative(a), jsCardToNative(b)].sort((x, y) => x - y)
    const hand = handClass(a, b)
    const row = rootRows.get(hand)
    return row ? [{ ...row, information_set: `${first},${second},|`, reach: row.reach / possibleCombos.get(hand)! }] : []
  }) : result.rows
  const mass = rows.reduce((sum, row) => sum + row.reach, 0)
  const evScale = result.prizePool > 0 ? 100 / result.prizePool : 1 / result.chipsPerBb
  const actions = result.rows[0]!.actions.map((action): SpotAction => {
    const stats = { totalFreq: 0, combosCount: 0 }
    if (action === 'fold') return { ...stats, code: 'F', label: 'Fold', kind: 'fold' }
    if (action === 'check') return { ...stats, code: 'X', label: 'Check', kind: 'check' }
    if (action === 'call') return { ...stats, code: 'C', label: result.sampledPreflop ? 'Limp 1' : 'Call', kind: 'call', sizeBb: result.call / result.chipsPerBb }
    const chips = Number(action.slice(6))
    const sizeBb = chips / result.chipsPerBb
    if (chips === result.allInTo) return { ...stats, code: 'RAI', label: `All-in ${sizeBb}`, kind: 'allin', sizeBb }
    if (preview.street !== 'preflop' && result.call === 0) {
      const potBb = result.pot / result.chipsPerBb
      const configuredPct = (plo ? [50, 100] : DEFAULT_HOLDEM_BET_PCTS).find((pct) =>
        postflopCommitmentTarget(`B${pct}`, Infinity, 0, potBb) === sizeBb)
      const pct = configuredPct ?? Number((100 * chips / result.pot).toFixed(4))
      return { ...stats, code: `B${pct}`, label: `Bet ${sizeBb}`, kind: 'bet', sizeBb }
    }
    return { ...stats, code: `R${sizeBb}`, label: `Raise ${sizeBb}`, kind: 'raise', sizeBb }
  })
  const groups = new Map<string, { cell: MatrixCell; mass: number }>()
  const combos: ComboItem[] = []
  const boardCards = cards(preview.board).filter((card) => card !== undefined)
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
  return {
    ...preview, solvedInBrowser: true, ...(sampled ? { preflopActionPreview: false } : {}), solverBackend: 'wasm_full_tree', solverEngine: result.engine, actions, combos, avgEv, avgEq,
    iterations: result.iterations, elapsedMs: result.elapsedMs, potBb: result.pot / result.chipsPerBb,
    stackBb: result.stack / result.chipsPerBb, potType: plan.potType, actorPos: plan.actorPos, villainPos: plan.villainPos,
    heroRangeCount: combos.length, villainRangeCount: plan.combinationsBySeat[plan.villainPos] ?? 0,
    matrix: plo ? preview.matrix : { ...preview.matrix, ...hands }, ploBuckets: plo ? hands : undefined,
    breakdown: !plo && boardCards.length >= 3 ? summarizeFullTreeBreakdown(combos) : [],
    fullTreeEvidence: {
      iterationBudget: sampled ? result.iterations : iterations,
      nashConvTarget: plan.nashConvTarget,
      stopReason: result.stopReason,
      algorithm: result.algorithm, nodes: result.nodes, sampledPreflop: result.sampledPreflop, sampledStudy: result.sampledStudy,
      conditionedActions: plan.conditionedActions,
      nashConv: result.nashConv === null ? null : result.nashConv * evScale,
      evUnit: result.prizePool > 0 ? '奖金池百分点' : 'BB', combinationsBySeat: plan.combinationsBySeat,
      actorClassCoverage: plan.actorRangeClasses === undefined ? undefined : { solved: groups.size, input: plan.actorRangeClasses },
      checkdownSamples: result.checkdownSamples, jointHands: result.jointHands,
    },
  }
}
