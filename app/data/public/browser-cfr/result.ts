import type { PreparedWasmContext } from './prepare.ts'
import type { CompactSolveOutput } from '../wasm-solver.ts'
import type { buildCompactModelFromContext } from './model.ts'
import { type BrowserSolveResult, compactBackends, type BrowserSolverBackend } from './types.ts'
import type { SpotAction, MatrixCell } from '../gto-library-types.ts'
import { classifyOmahaRiver } from './ranges.ts'
import { classifyPostflopCombo } from '../postflop-hand-category.ts'
import { postflopBetCode } from '../hand-progression/postflop.ts'
import { grid, cardText } from '../poker.js'
import { nowMs } from './runtime.ts'

export function assembleFromCompactOutput(
  ctx: PreparedWasmContext,
  out: CompactSolveOutput,
  meta: ReturnType<typeof buildCompactModelFromContext>,
): BrowserSolveResult {
  const { rootHistory, scale, heroSeat, heroPriorChips, nativeIdToHeroIdx, nativeIdToVilIdx } = meta
  const vilSeat = heroSeat === 0 ? 1 : 0
  const rootRows = out.strategy.filter((r) => r.player === heroSeat && r.information_set.endsWith(`|${rootHistory}`))

  // Align actions with CompactSolver's actual legal root edges so action codes & probs match 1:1
  const templateRow = rootRows[0]
  if (!templateRow) throw new Error('C++17 WASM 没有返回当前决策点的策略。')
  {
    const mappedActions: SpotAction[] = templateRow.actions.map((actStr) => {
      const target = actStr.startsWith('raise:') ? Number(actStr.slice(6)) : null
      const existing = ctx.uniqueActions.find((action) => target === null ? action.kind === actStr
        : action.sizeBb != null && Math.round(action.sizeBb * scale) === target)
      if (existing) return existing
      if (actStr === 'fold') return { code: 'F', label: 'Fold', sizeBb: null, kind: 'fold', totalFreq: 0, combosCount: 0 }
      if (actStr === 'call') return { code: 'C', label: 'Call', sizeBb: null, kind: 'call', totalFreq: 0, combosCount: 0 }
      if (actStr === 'check') return { code: 'X', label: 'Check', sizeBb: null, kind: 'check', totalFreq: 0, combosCount: 0 }
      const targetChips = Number(actStr.split(':')[1] ?? 0)
      const bb = Number((targetChips / scale).toFixed(2))
      const isAllin = targetChips === Math.round(ctx.stack * scale)
      const isRaise = ctx.facing > 0
      const pct = Math.round((bb / Math.max(0.5, ctx.pot)) * 100)
      return {
        code: isAllin ? 'RAI' : isRaise ? `R${bb}` : postflopBetCode(bb, ctx.pot, `B${pct}`),
        label: isAllin ? `Allin ${bb}` : isRaise ? `Raise ${bb}` : `Bet ${bb}`,
        sizeBb: bb,
        kind: isAllin ? 'allin' : isRaise ? 'raise' : 'bet',
        totalFreq: 0,
        combosCount: 0,
      }
    })
    ctx.uniqueActions = mappedActions
    ctx.K = mappedActions.length
  }

  const HLen = ctx.H.length
  const VLen = ctx.V.length
  const K = ctx.K
  const rootProbs = new Float64Array(HLen * K)
  const rootActionEvSum = new Float64Array(HLen * K)
  const heroEq = new Float64Array(HLen).fill(0.5)
  const heroCfReach = new Float64Array(HLen)
  const vilFoldProbByJ = new Float64Array(VLen)

  // Default uniform for any blocked combo
  for (let h = 0; h < HLen; h++) {
    for (let k = 0; k < K; k++) rootProbs[h * K + k] = 1 / Math.max(1, K)
  }

  const priorShiftBb = heroPriorChips / scale
  let firstAggNativeLabel = ''
  if (templateRow) {
    firstAggNativeLabel = templateRow.actions.find((a) => a.startsWith('raise:')) ?? ''
  }

  for (const row of rootRows) {
    const bar = row.information_set.indexOf('|')
    const idKey = bar >= 0 ? row.information_set.slice(0, bar) : ''
    const hIdx = nativeIdToHeroIdx.get(idKey)
    if (hIdx === undefined) continue
    const cf = row.counterfactual_reach
    heroCfReach[hIdx] = cf
    if (row.equity !== undefined && Number.isFinite(row.equity)) {
      heroEq[hIdx] = row.equity
    }
    for (let k = 0; k < K && k < row.probabilities.length; k++) {
      rootProbs[hIdx * K + k] = row.probabilities[k]!
      const rawEv = row.action_evs[k]
      const shiftedEvBb = rawEv != null ? rawEv / scale + priorShiftBb : 0
      rootActionEvSum[hIdx * K + k] = shiftedEvBb * cf
    }
  }

  if (firstAggNativeLabel) {
    const respSuffix = `|${rootHistory}/${heroSeat}=${firstAggNativeLabel}`
    for (const row of out.strategy) {
      if (row.player !== vilSeat || !row.information_set.endsWith(respSuffix)) continue
      const bar = row.information_set.indexOf('|')
      const vIdx = nativeIdToVilIdx.get(bar >= 0 ? row.information_set.slice(0, bar) : '')
      if (vIdx === undefined) continue
      const foldIdx = row.actions.indexOf('fold')
      if (foldIdx >= 0) vilFoldProbByJ[vIdx] = row.probabilities[foldIdx] ?? 0
    }
  }

  let totalVilW = 0
  let avgVilFold = 0
  for (let j = 0; j < VLen; j++) {
    const vw = ctx.V[j]!.w * ctx.V[j]!.scale
    totalVilW += vw
    avgVilFold += vw * vilFoldProbByJ[j]!
  }
  avgVilFold = totalVilW > 0 ? avgVilFold / totalVilW : 0

  const heroBlockedVilFoldSum = new Float64Array(HLen)
  const heroPairWSum = new Float64Array(HLen)
  for (let m = 0; m < ctx.M; m++) {
    const i = ctx.aa[m]!
    const j = ctx.bb[m]!
    const w = ctx.ww[m]!
    heroPairWSum[i] += w
    heroBlockedVilFoldSum[i] += w * vilFoldProbByJ[j]!
  }
  for (let h = 0; h < HLen; h++) {
    const condFold = heroPairWSum[h]! > 0 ? heroBlockedVilFoldSum[h]! / heroPairWSum[h]! : avgVilFold
    heroBlockedVilFoldSum[h] = condFold * heroCfReach[h]!
  }

  const effectiveNashBb =
    (out.locked_information_sets > 0 ? out.constrained_nash_conv : out.nash_conv) / scale
  const heroProfileEvBb = (out.expected_utilities[heroSeat] ?? 0) / scale + priorShiftBb

  const result = assembleBrowserSolveResult(
    ctx,
    rootProbs,
    rootActionEvSum,
    heroEq,
    heroCfReach,
    heroBlockedVilFoldSum,
    vilFoldProbByJ,
    Float64Array.from([heroProfileEvBb, effectiveNashBb, avgVilFold]),
    ctx.useCompactExact ? compactBackends[out.algorithm] : 'wasm_fast_cfr',
    out,
  )
  if (ctx.req.retainStrategyTree) result.strategyTree = out
  return result
}

function assembleBrowserSolveResult(
  ctx: PreparedWasmContext,
  rootProbs: Float64Array,
  rootActionEvSum: Float64Array,
  heroEqVsVillain: Float64Array,
  rootCfReach: Float64Array,
  heroBlockedVilFoldSum: Float64Array,
  vilFoldProbByJ: Float64Array,
  scalars: Float64Array,
  solverBackend: BrowserSolverBackend,
  { engine: solverEngine, iterations, stop_reason }: Pick<CompactSolveOutput, 'engine' | 'iterations' | 'stop_reason'>,
): BrowserSolveResult {
  const {
    req,
    variant,
    startedAt,
    boardCards,
    street,
    pot,
    stack,
    actor,
    numOpponents,
    facing,
    uniqueActions,
    H,
    V,
    heroFullCount,
    villainFullCount,
    K,
    lockedMask,
  } = ctx

  const nashConvBb = scalars[1]!
  const avgVilFoldProb = scalars[2]!
  const exploitabilityBb100 = Number((nashConvBb * 100).toFixed(2))

  const matrixAcc = new Map<
    string,
    {
      combos: number
      reach: number
      evSum: number
      eqSum: number
      locked: boolean
      probsSum: Record<string, number>
      actEvSum: Record<string, number>
    }
  >()
  const combosOut: BrowserSolveResult['combos'] = []
  const catBuckets = new Map<
    string,
    { group: 'made' | 'draw'; combos: number; evSum: number; eqSum: number; probsSum: Record<string, number> }
  >()
  const actionTotals: Record<string, number> = Object.fromEntries(uniqueActions.map((a) => [a.code, 0]))
  const cardHeroStats = new Map<number, { wSum: number; passiveSum: number; evSum: number }>()

  let totalW = 0
  let evTotal = 0
  let eqTotal = 0
  let heroPassiveTotal = 0

  const displayPot = req.displayPotBb ?? pot + facing
  const pairedHero = new Set(H.flatMap((_, index) => rootCfReach[index]! > 0 && H[index]!.scale > 0 ? [index] : []))
  const handCoverage: BrowserSolveResult['handCoverage'] = variant === 'nlhe' ? {} : undefined
  if (handCoverage) {
    for (const [hand, input] of Object.entries(ctx.heroInputByClass)) handCoverage[hand] = { input, solved: 0 }
    for (const index of pairedHero) handCoverage[H[index]!.cls]!.solved++
  }
  const actionLikelihoods: BrowserSolveResult['actionLikelihoods'] = req.includeActionLikelihoods ? {} : undefined

  for (let h = 0; h < H.length; h++) {
    if (!pairedHero.has(h)) continue
    const entry = H[h]!
    const hc = entry.cls
    const comboStr = entry.combo
    const hw = entry.w * entry.scale
    const base = h * K
    const cf = rootCfReach[h]!
    const probs: Record<string, number> = {}
    const actionEvs: Record<string, number> = {}
    const rawProbs: Record<string, number> | undefined = actionLikelihoods ? {} : undefined

    let comboEv = 0
    let passiveProb = 0
    for (let k = 0; k < K; k++) {
      const a = uniqueActions[k]!
      const p = rootProbs[base + k]!
      const aEv = cf > 0 ? rootActionEvSum[base + k]! / cf : 0
      if (rawProbs) rawProbs[a.code] = p
      probs[a.code] = Number(p.toFixed(4))
      actionEvs[a.code] = Number(aEv.toFixed(2))
      comboEv += p * aEv
      actionTotals[a.code] += p * hw
      if (a.kind === 'fold' || a.kind === 'check') passiveProb += p
    }
    if (actionLikelihoods && rawProbs) actionLikelihoods[comboStr] = rawProbs

    const isLocked = lockedMask[h] === 1
    const cls = variant !== 'nlhe' && boardCards.length === 5
      ? classifyOmahaRiver(entry.holes, boardCards, variant)
      : classifyPostflopCombo(entry.holes, boardCards)
    const eq = heroEqVsVillain[h]!
    const eqShareBb = displayPot * eq
    const eqr = eqShareBb > 0.05 ? Number(Math.max(0, comboEv / eqShareBb).toFixed(2)) : 0

    const condVilFold = cf > 0 ? heroBlockedVilFoldSum[h]! / cf : avgVilFoldProb
    const blockerFoldDelta = Number(((condVilFold - avgVilFoldProb) * 100).toFixed(1))

    totalW += hw
    evTotal += comboEv * hw
    eqTotal += eq * hw
    heroPassiveTotal += passiveProb * hw

    for (const cardIdx of entry.holes) {
      let cs = cardHeroStats.get(cardIdx)
      if (!cs) {
        cs = { wSum: 0, passiveSum: 0, evSum: 0 }
        cardHeroStats.set(cardIdx, cs)
      }
      cs.wSum += hw
      cs.passiveSum += passiveProb * hw
      cs.evSum += comboEv * hw
    }

    const m = matrixAcc.get(hc) ?? {
      combos: 0,
      reach: 0,
      evSum: 0,
      eqSum: 0,
      locked: false,
      probsSum: Object.fromEntries(uniqueActions.map((a) => [a.code, 0])),
      actEvSum: Object.fromEntries(uniqueActions.map((a) => [a.code, 0])),
    }
    m.combos += hw
    m.reach += hw
    m.evSum += comboEv * hw
    m.eqSum += eq * hw
    if (isLocked) m.locked = true
    for (const a of uniqueActions) {
      m.probsSum[a.code] += probs[a.code]! * hw
      m.actEvSum[a.code] += actionEvs[a.code]! * hw
    }
    matrixAcc.set(hc, m)

    for (const [grp, cat] of [
      ['made', cls.made],
      ['draw', cls.draw],
    ] as const) {
      if (cat === '无听牌' || cat === '翻前') continue
      const bk = `${grp}:${cat}`
      const b = catBuckets.get(bk) ?? {
        group: grp,
        combos: 0,
        evSum: 0,
        eqSum: 0,
        probsSum: Object.fromEntries(uniqueActions.map((a) => [a.code, 0])),
      }
      b.combos += hw
      b.evSum += comboEv * hw
      b.eqSum += eq * hw
      for (const a of uniqueActions) b.probsSum[a.code] += probs[a.code]! * hw
      catBuckets.set(bk, b)
    }

    combosOut.push({
      combo: comboStr,
      hand: hc,
      weight: entry.w,
      ev: Number(comboEv.toFixed(2)),
      eq: Number(eq.toFixed(3)),
      eqr,
      blockerEvDelta: 0,
      blockerFoldDelta,
      probs,
      actionEvs,
      handCategory: cls.made,
      drawCategory: cls.draw,
      locked: isLocked,
    })
  }

  const avgEv = totalW > 0 ? Number((evTotal / totalW).toFixed(2)) : 0
  const avgEq = totalW > 0 ? Number((eqTotal / totalW).toFixed(3)) : 0.5
  const avgEqr =
    displayPot * avgEq > 0.05 ? Number(Math.max(0, avgEv / (displayPot * avgEq)).toFixed(2)) : 0
  const avgHeroPassivePct = totalW > 0 ? (heroPassiveTotal / totalW) * 100 : 0

  for (let i = 0; i < combosOut.length; i++) {
    const item = combosOut[i]!
    const clsAcc = matrixAcc.get(item.hand)
    const clsAvgEv = clsAcc && clsAcc.combos > 0 ? clsAcc.evSum / clsAcc.combos : avgEv
    item.blockerEvDelta = Number((item.ev - clsAvgEv).toFixed(2))
  }

  for (const a of uniqueActions) {
    a.totalFreq = totalW > 0 ? Number((actionTotals[a.code]! / totalW).toFixed(4)) : 0
    a.combosCount = Math.round(actionTotals[a.code]!)
  }

  const matrix: BrowserSolveResult['matrix'] = {}
  const zeroProbs = Object.fromEntries(uniqueActions.map((a) => [a.code, 0]))
  for (const hc of grid) {
    const m = matrixAcc.get(hc)
    if (!m || m.combos <= 0) {
      matrix[hc] = {
        hand: hc,
        combos: 0,
        reach: 0,
        ev: 0,
        eq: 0,
        eqr: 0,
        probs: { ...zeroProbs },
        actionEvs: { ...zeroProbs },
      }
    } else {
      const maxCombos = hc.length === 2 ? 6 : hc.endsWith('s') ? 4 : 12
      const cellEv = Number((m.evSum / m.combos).toFixed(2))
      const cellEq = Number((m.eqSum / m.combos).toFixed(3))
      const cellEqShare = displayPot * cellEq
      matrix[hc] = {
        hand: hc,
        combos: m.combos,
        reach: Math.min(1, m.reach / maxCombos),
        ev: cellEv,
        eq: cellEq,
        eqr: cellEqShare > 0.05 ? Number(Math.max(0, cellEv / cellEqShare).toFixed(2)) : 0,
        locked: m.locked,
        probs: Object.fromEntries(
          uniqueActions.map((a) => [a.code, Number((m.probsSum[a.code]! / m.combos).toFixed(4))]),
        ),
        actionEvs: Object.fromEntries(
          uniqueActions.map((a) => [a.code, Number((m.actEvSum[a.code]! / m.combos).toFixed(2))]),
        ),
      }
    }
  }

  let ploBuckets: Record<string, MatrixCell> | undefined
  if (variant !== 'nlhe') {
    ploBuckets = {}
    for (const [bucket, m] of matrixAcc.entries()) {
      if (m.combos <= 0) continue
      const cellEv = Number((m.evSum / m.combos).toFixed(2))
      const cellEq = Number((m.eqSum / m.combos).toFixed(3))
      const cellEqShare = displayPot * cellEq
      ploBuckets[bucket] = {
        hand: bucket,
        combos: Number(m.combos.toFixed(1)),
        reach: Number(Math.min(1, m.combos / Math.max(1, totalW)).toFixed(3)),
        ev: cellEv,
        eq: cellEq,
        eqr: cellEqShare > 0.05 ? Number(Math.max(0, cellEv / cellEqShare).toFixed(2)) : 0,
        locked: m.locked,
        probs: Object.fromEntries(
          uniqueActions.map((a) => [a.code, Number((m.probsSum[a.code]! / m.combos).toFixed(4))]),
        ),
        actionEvs: Object.fromEntries(
          uniqueActions.map((a) => [a.code, Number((m.actEvSum[a.code]! / m.combos).toFixed(2))]),
        ),
      }
    }
  }

  const breakdown = [...catBuckets.entries()]
    .sort((a, b) => b[1].combos - a[1].combos)
    .map(([k, b]) => ({
      category: k.split(':')[1]!,
      group: b.group,
      combos: Number(b.combos.toFixed(1)),
      pct: totalW ? Number(((b.combos / totalW) * 100).toFixed(1)) : 0,
      ev: b.combos ? Number((b.evSum / b.combos).toFixed(2)) : 0,
      eq: b.combos ? Number((b.eqSum / b.combos).toFixed(3)) : 0,
      probs: Object.fromEntries(
        uniqueActions.map((a) => [a.code, b.combos ? Number((b.probsSum[a.code]! / b.combos).toFixed(4)) : 0]),
      ),
    }))

  const boardSet = new Set(boardCards)
  const candidateCards = new Set<number>()
  for (const h of H) {
    for (const c of h.holes) if (!boardSet.has(c)) candidateCards.add(c)
  }
  for (const v of V) {
    for (const c of v.holes) if (!boardSet.has(c)) candidateCards.add(c)
  }

  const avgVilContPct = (1 - avgVilFoldProb) * 100
  const blockers = [...candidateCards]
    .map((c) => {
      const cText = cardText(c)
      const hStat = cardHeroStats.get(c)
      const heroFoldDeltaPct =
        hStat && hStat.wSum > 0
          ? Number(((hStat.passiveSum / hStat.wSum) * 100 - avgHeroPassivePct).toFixed(1))
          : 0

      let unblockedVilW = 0
      let unblockedVilContSum = 0
      for (let j = 0; j < V.length; j++) {
        const vj = V[j]!
        if (vj.holes.includes(c)) continue
        const vw = vj.w * vj.scale
        unblockedVilW += vw
        unblockedVilContSum += vw * (1 - vilFoldProbByJ[j]!)
      }
      const vilContWhenBlockedPct = unblockedVilW > 0 ? (unblockedVilContSum / unblockedVilW) * 100 : avgVilContPct
      const villainContinueDeltaPct = Number((vilContWhenBlockedPct - avgVilContPct).toFixed(1))

      const evShiftBb =
        hStat && hStat.wSum > 0
          ? Number((hStat.evSum / hStat.wSum - avgEv).toFixed(2))
          : Number(((-villainContinueDeltaPct / 100) * pot * 0.5).toFixed(2))

      return {
        card: cText,
        rank: cText[0]!,
        suit: cText[1]!,
        heroFoldDeltaPct,
        villainContinueDeltaPct,
        evShiftBb,
      }
    })
    .sort(
      (a, b) =>
        Math.abs(b.evShiftBb) +
        Math.abs(b.villainContinueDeltaPct) * 0.02 -
        (Math.abs(a.evShiftBb) + Math.abs(a.villainContinueDeltaPct) * 0.02) ||
        a.card.localeCompare(b.card),
    )
    .slice(0, 5)

  const normWeight = iterations * (iterations + 1) * 0.5
  const endedAt = nowMs()
  const variantTag = variant !== 'nlhe' ? `${variant}|` : ''
  const modeTag = ctx.useCompactExact ? `${solverBackend === 'wasm_compact_dcfr' ? 'exact' : solverBackend}|` : ''

  return {
    spotKey: `custom|${variantTag}${modeTag}${req.board}|${pot}|${stack}|${numOpponents > 1 ? `${numOpponents}w|` : ''}${normWeight}`,
    variant,
    solverBackend,
    solverEngine,
    street,
    board: boardCards.map(cardText).join(''),
    actorPos: req.actorPos || actor,
    villainPos: req.villainPos || (actor === 'OOP' ? 'IP' : 'OOP'),
    potBb: displayPot,
    stackBb: req.displayStackBb ?? stack,
    iterations,
    elapsedMs: Math.max(1, Math.round(endedAt - startedAt)),
    exploitabilityBb100,
    convergence: {
      stopReason: stop_reason,
      iterationBudget: ctx.iterations,
      nashConvTarget: ctx.nashConvTarget,
      nashConvBb,
    },
    rangeCoverage: {
      heroInput: ctx.heroInputCount,
      heroSolved: pairedHero.size,
      villainInput: ctx.villainInputCount,
      villainSolved: new Set(ctx.bb).size,
    },
    ...(handCoverage ? { handCoverage } : {}),
    ...(actionLikelihoods ? { actionLikelihoods } : {}),
    exactPrecomputed: false,
    solvedInBrowser: true,
    actions: uniqueActions,
    heroRangeCount: Math.max(1, Math.round(totalW || heroFullCount)),
    villainRangeCount: Math.max(1, villainFullCount),
    avgEv,
    avgEq,
    avgEqr,
    matrix,
    ...(ploBuckets ? { ploBuckets } : {}),
    combos: combosOut,
    breakdown,
    blockers,
  }
}
