import { Database } from 'bun:sqlite'
import { parseSpotKey } from './batch-validation.ts'
import {
  bucketedInformationSetKey,
  canonicalInformationSetKey,
  generateRepresentativeHands,
} from './posterior.ts'
import { PROFILE_SPECS, getProfileSpec } from './profile-specs.ts'

const RANKS_ASC = '23456789TJQKA'
const SUITS_ASC = 'cdhs'
const RANKS_DESC = ['A', 'K', 'Q', 'J', 'T', '9', '8', '7', '6', '5', '4', '3', '2'] as const

const r4 = (x: number) => Math.round(x * 10000) / 10000
const r3 = (x: number) => Math.round(x * 1000) / 1000
const r2 = (x: number) => Math.round(x * 100) / 100
const r1 = (x: number) => Math.round(x * 10) / 10

function nativeCodeToCard(c: number): string {
  return `${RANKS_ASC[Math.floor(c / 4)]}${SUITS_ASC[c % 4]}`
}

function cardToNativeCode(card: string): number {
  const r = RANKS_ASC.indexOf(card[0]!)
  const s = SUITS_ASC.indexOf(card[1]!)
  if (r < 0 || s < 0 || card.length !== 2) throw new Error(`Invalid card ${card}`)
  return r * 4 + s
}

function nlheHandClass(c0: number, c1: number): string {
  const r0 = Math.floor(c0 / 4)
  const r1 = Math.floor(c1 / 4)
  const s0 = c0 % 4
  const s1 = c1 % 4
  const hi = Math.max(r0, r1)
  const lo = Math.min(r0, r1)
  if (hi === lo) return `${RANKS_ASC[hi]}${RANKS_ASC[lo]}`
  return `${RANKS_ASC[hi]}${RANKS_ASC[lo]}${s0 === s1 ? 's' : 'o'}`
}

function omahaBucketLabel(codes: readonly number[]): string {
  const rankCounts = new Array<number>(13).fill(0)
  const suitCounts = [0, 0, 0, 0]
  const ranksDesc: number[] = []
  for (const c of codes) {
    const r = Math.floor(c / 4)
    rankCounts[r]!++
    suitCounts[c % 4]!++
    ranksDesc.push(r)
  }
  ranksDesc.sort((a, b) => b - a)
  const dsCount = suitCounts.filter((s) => s >= 2).length
  const suitTag = dsCount >= 2 ? 'DS' : dsCount === 1 ? 'SS' : 'RB'
  if (rankCounts[12]! >= 2) return `AAxx (${suitTag})`
  if (rankCounts[11]! >= 2) return `KKxx (${suitTag})`
  const unique = [...new Set(ranksDesc)]
  if (unique.length >= 4 && unique[0]! - unique[3]! <= 4) {
    return unique[0]! >= 9 ? `Broadway Rundown (${suitTag})` : `Connected Rundown (${suitTag})`
  }
  if (rankCounts[12]! >= 1 && suitCounts.some((s) => s >= 2)) return `Suited Ax (${suitTag})`
  return `Other (${suitTag})`
}

function omahaPrimaryHandClass(codes: readonly number[]): string {
  // Project 4/5-card Omaha hand onto its strongest 2-card starting class (pair > suited > high offsuit) for 13x13 matrix compatibility.
  let bestClass = nlheHandClass(codes[0]!, codes[1]!)
  let bestScore = -1
  for (let i = 0; i + 1 < codes.length; i++) {
    for (let j = i + 1; j < codes.length; j++) {
      const c0 = codes[i]!, c1 = codes[j]!
      const r0 = Math.floor(c0 / 4), r1 = Math.floor(c1 / 4)
      const hi = Math.max(r0, r1), lo = Math.min(r0, r1)
      const suited = (c0 % 4) === (c1 % 4)
      const sc = hi === lo ? 200 + hi * 10 : hi * 14 + lo + (suited ? 30 : 0)
      if (sc > bestScore) {
        bestScore = sc
        bestClass = nlheHandClass(c0, c1)
      }
    }
  }
  return bestClass
}

function classifyComboPostflop(codes: readonly number[], boardCodes: readonly number[]): { made: string; draw: string; group: 'made' | 'draw' } {
  if (boardCodes.length < 3) {
    if (codes.length > 2) {
      const bucket = omahaBucketLabel(codes)
      const isDraw = bucket.includes('Rundown') || bucket.includes('Suited Ax')
      return { made: bucket, draw: isDraw ? '多向顺/同花潜力' : '起手成对/结构牌', group: isDraw ? 'draw' : 'made' }
    }
    const r0 = Math.floor(codes[0]! / 4)
    const r1 = Math.floor(codes[1]! / 4)
    if (r0 === r1) return { made: '口袋对子', draw: '起手牌', group: 'made' }
    if (codes[0]! % 4 === codes[1]! % 4) {
      return { made: Math.max(r0, r1) === 12 ? '同花 Ax' : '同花连张/高牌', draw: '同花潜力', group: 'draw' }
    }
    return { made: Math.max(r0, r1) >= 9 && Math.min(r0, r1) >= 8 ? '非同花高张' : '弱非同花杂牌', draw: '无听牌', group: 'made' }
  }
  if (codes.length > 2) {
    // Strict Omaha 2-from-hand + 3-from-board classification
    const bRanks = boardCodes.map((c) => Math.floor(c / 4)).sort((a, b) => b - a)
    let bestTier = 0
    for (let i = 0; i + 1 < codes.length; i++) {
      for (let j = i + 1; j < codes.length; j++) {
        for (let a = 0; a + 2 < boardCodes.length; a++) {
          for (let b = a + 1; b + 1 < boardCodes.length; b++) {
            for (let d = b + 1; d < boardCodes.length; d++) {
              const five = [codes[i]!, codes[j]!, boardCodes[a]!, boardCodes[b]!, boardCodes[d]!]
              const rc = new Int32Array(13)
              const sc = [0, 0, 0, 0]
              for (const x of five) { rc[Math.floor(x / 4)]!++; sc[x % 4]!++ }
              const quads = rc.some((v) => v === 4)
              const trips = rc.some((v) => v === 3)
              let pairs = 0
              for (const v of rc) if (v === 2) pairs++
              const flush = sc.some((v) => v === 5)
              let straight = false
              let run = 0
              for (let r = 0; r < 13; r++) { run = rc[r]! > 0 ? run + 1 : 0; if (run >= 5) straight = true }
              if (!straight && rc[12] && rc[0] && rc[1] && rc[2] && rc[3]) straight = true
              let tier = 0
              if (quads || (trips && pairs >= 1)) tier = 7
              else if (flush) tier = 6
              else if (straight) tier = 5
              else if (trips) tier = 4
              else if (pairs >= 2) tier = 3
              else if (pairs === 1) {
                const pr = rc.findIndex((v) => v === 2)
                tier = pr > bRanks[0]! ? 2 : pr === bRanks[0]! ? 2 : 1
              }
              if (tier > bestTier) bestTier = tier
            }
          }
        }
      }
    }
    const madeMap = ['高牌', '中/底对', '顶对/超对', '两对', '三条', '顺子', '同花', '葫芦/四条'] as const
    const made = madeMap[bestTier]!
    const hs = [0, 0, 0, 0], bs = [0, 0, 0, 0]
    for (const c of codes) hs[c % 4]!++
    for (const c of boardCodes) bs[c % 4]!++
    const hasFd = boardCodes.length < 5 && [0, 1, 2, 3].some((s) => hs[s]! >= 2 && bs[s]! === 2)
    const draw = hasFd ? '同花听牌' : '无听牌'
    return { made, draw, group: draw !== '无听牌' && bestTier <= 1 ? 'draw' : 'made' }
  }
  const rc = new Array<number>(13).fill(0)
  const sc = [0, 0, 0, 0]
  const bRanks = boardCodes.map((c) => Math.floor(c / 4)).sort((a, b) => b - a)
  for (const c of [...codes.slice(0, 2), ...boardCodes]) {
    rc[Math.floor(c / 4)]!++
    sc[c % 4]!++
  }
  const maxS = Math.max(...sc)
  const quads = rc.some((x) => x === 4)
  const trips = rc.filter((x) => x === 3).length
  const pairs = rc.filter((x) => x === 2).length
  let made = '高牌'
  if (quads || (trips >= 1 && pairs >= 1) || trips >= 2) made = '葫芦/四条'
  else if (maxS >= 5) made = '同花'
  else if (trips >= 1) made = '三条'
  else if (pairs >= 2) made = '两对'
  else if (pairs === 1) {
    const pairRank = rc.findIndex((x) => x === 2)
    made = pairRank > bRanks[0]! ? '超对' : pairRank === bRanks[0]! ? '顶对' : '中/底对'
  }
  const draw = boardCodes.length < 5 && maxS === 4 ? '同花听牌' : '无听牌'
  return { made, draw, group: draw !== '无听牌' && made === '高牌' ? 'draw' : 'made' }
}

export interface NativeActionMapping {
  nativeAction: string
  code: string
  label: string
  kind: 'fold' | 'check' | 'call' | 'bet' | 'raise' | 'allin'
  sizeBb: number | null
}

export interface ConvertNativeSolveOptions {
  spotKey: string
  actorSeat: number
  actorPos: string
  villainPos: string
  potType: string
  potBb: number
  stackBb: number
  priorCommittedChips: number
  publicHistory?: string
  initialBoard?: readonly string[]
  nativeOutput: Record<string, unknown>
  actionMappings?: readonly NativeActionMapping[]
  marginalPrizePerBb?: number
  candidateHands?: ReadonlyArray<{ cards: readonly string[]; weight?: number }>
  maxExpandedHands?: number
}

function defaultActionMapping(
  nativeAction: string,
  potBb: number,
  stackBb: number,
  chipsPerBb: number,
  facingBet: boolean,
): NativeActionMapping {
  if (nativeAction === 'fold') return { nativeAction, code: 'F', label: 'Fold', kind: 'fold', sizeBb: null }
  if (nativeAction === 'check') return { nativeAction, code: 'X', label: 'Check', kind: 'check', sizeBb: null }
  if (nativeAction === 'call') return { nativeAction, code: 'C', label: 'Call', kind: 'call', sizeBb: null }
  const targetChips = Number(nativeAction.slice(6))
  const sizeBb = r2(targetChips / chipsPerBb)
  if (Math.abs(sizeBb - stackBb) <= 0.05) {
    return { nativeAction, code: 'RAI', label: `Allin ${sizeBb}`, kind: 'allin', sizeBb }
  }
  if (!facingBet && potBb > 0) {
    const pct = Math.round((sizeBb / potBb) * 100)
    return { nativeAction, code: `B${pct}`, label: `Bet ${sizeBb}`, kind: 'bet', sizeBb }
  }
  return { nativeAction, code: `R${sizeBb}`, label: `Raise ${sizeBb}`, kind: 'raise', sizeBb }
}

export function convertNativeSolveToSpotPayload(opts: ConvertNativeSolveOptions) {
  const parsedKey = parseSpotKey(opts.spotKey)
  const chipsPerBb = Number(opts.nativeOutput.chips_per_bb ?? 100)
  const utilityUnits = String(opts.nativeOutput.utility_units ?? 'chips')
  const variant = String(opts.nativeOutput.variant ?? 'nlhe') as 'nlhe' | 'plo4' | 'plo5'
  const boardCodes = parsedKey.cards.map(cardToNativeCode)
  const boardSet = new Set(boardCodes)
  const initBoardCodes = (opts.initialBoard ?? parsedKey.cards).map(cardToNativeCode)
  const targetHistory = opts.publicHistory ?? boardCodes.map((c) => `/${c}`).join('')

  const rawRows = (opts.nativeOutput.strategy as Array<Record<string, unknown>>) ?? []
  type ConcreteRow = {
    codes: number[]
    combo: string
    groupKey: string
    omahaBucket?: string
    actions: string[]
    probs: number[]
    reach: number
    cfReach: number
    actionEvs: Array<number | null>
    equity: number
  }

  const byInfo = new Map<string, Record<string, unknown>>()
  let isCanonical = false
  let isBucketed = false
  const buckets = Number(opts.nativeOutput.buckets ?? 64)
  for (const r of rawRows) {
    if (Number(r.player) !== opts.actorSeat) continue
    const info = String(r.information_set)
    if (info.startsWith('C:')) isCanonical = true
    else if (info.startsWith('B:')) isBucketed = true
    byInfo.set(info, r)
  }

  const concreteRows: ConcreteRow[] = []
  if (isCanonical || isBucketed) {
    const candidates = opts.candidateHands
      ? opts.candidateHands.map((h) => ({ cards: [...h.cards], weight: h.weight ?? 1 }))
      : generateRepresentativeHands(variant, boardCodes, opts.maxExpandedHands ?? 1200, opts.actorSeat * 31 + 7)
    const defaultReach = 1 / Math.max(1, candidates.length)
    for (const cand of candidates) {
      const codes = cand.cards.map(cardToNativeCode).sort((a, b) => a - b)
      if (codes.some((c) => boardSet.has(c))) continue
      const lookupKey = isCanonical
        ? canonicalInformationSetKey(codes, initBoardCodes, boardCodes, targetHistory)
        : bucketedInformationSetKey(variant, codes, initBoardCodes, boardCodes, targetHistory, buckets)
      let match = byInfo.get(lookupKey)
      if (!match && isBucketed) {
        const bar = lookupKey.indexOf('|')
        const head = bar > 2 ? lookupKey.slice(2, bar) : ''
        const histPart = bar > 2 ? lookupKey.slice(bar + 1) : ''
        if (/^\d+$/.test(head)) {
          const bIdx = Number(head)
          for (let delta = 1; delta < buckets; delta++) {
            if (bIdx - delta >= 0) {
              match = byInfo.get(`B:${bIdx - delta}|${histPart}`)
              if (match) break
            }
            if (bIdx + delta < buckets) {
              match = byInfo.get(`B:${bIdx + delta}|${histPart}`)
              if (match) break
            }
          }
        }
      }
      if (!match) continue
      const actions = match.actions as string[]
      const probs = match.probabilities as number[]
      const priorW = cand.weight ?? 1
      const reach = Number(match.reach ?? defaultReach) * priorW
      const cfReach = Number(match.counterfactual_reach ?? reach) * priorW
      const actionEvs = (match.action_evs as Array<number | null> | undefined) ?? actions.map(() => 0)
      const equity = match.equity != null ? Number(match.equity) : 0.5
      const sortedDesc = [...codes].sort((a, b) => b - a)
      const combo = sortedDesc.map(nativeCodeToCard).join('')
      const groupKey = variant === 'nlhe' ? nlheHandClass(codes[0]!, codes[1]!) : omahaPrimaryHandClass(codes)
      concreteRows.push({
        codes,
        combo,
        groupKey,
        ...(variant !== 'nlhe' && { omahaBucket: omahaBucketLabel(codes) }),
        actions,
        probs,
        reach,
        cfReach,
        actionEvs,
        equity,
      })
    }
  } else {
    for (const [info, r] of byInfo.entries()) {
      const bar = info.indexOf('|')
      if (bar <= 0) continue
      const handPart = info.slice(0, bar)
      const histPart = info.slice(bar + 1)
      if (histPart !== targetHistory) continue
      if (handPart.startsWith('B:') || handPart.startsWith('C:')) continue
      const codes = handPart.replace(/,$/, '').split(',').map(Number)
      if (codes.some((c) => !Number.isFinite(c) || boardSet.has(c))) continue
      const actions = r.actions as string[]
      const probs = r.probabilities as number[]
      const reach = Number(r.reach ?? 1)
      const cfReach = Number(r.counterfactual_reach ?? reach)
      const actionEvs = (r.action_evs as Array<number | null> | undefined) ?? actions.map(() => 0)
      const equity = r.equity != null ? Number(r.equity) : 0.5
      const sortedDesc = [...codes].sort((a, b) => b - a)
      const combo = sortedDesc.map(nativeCodeToCard).join('')
      const groupKey = variant === 'nlhe' ? nlheHandClass(codes[0]!, codes[1]!) : omahaPrimaryHandClass(codes)
      concreteRows.push({
        codes,
        combo,
        groupKey,
        ...(variant !== 'nlhe' && { omahaBucket: omahaBucketLabel(codes) }),
        actions,
        probs,
        reach,
        cfReach,
        actionEvs,
        equity,
      })
    }
  }

  if (concreteRows.length === 0) {
    throw new Error(`No matching actor strategy rows found for ${opts.spotKey} at history "${targetHistory}"`)
  }

  const nativeActions = concreteRows[0]!.actions
  const facingBet = nativeActions.includes('fold')
  const mappings: NativeActionMapping[] = opts.actionMappings
    ? [...opts.actionMappings]
    : nativeActions.map((na) => defaultActionMapping(na, opts.potBb, opts.stackBb, chipsPerBb, facingBet))
  const actionCodes = mappings.map((m) => m.code)

  const unitDivisor = utilityUnits === 'chips' ? chipsPerBb : (opts.marginalPrizePerBb ?? 1)
  const foldIndex = nativeActions.indexOf('fold')

  const toBbEv = (rawEv: number | null, rowRawEvs: Array<number | null>): number => {
    if (rawEv === null || !Number.isFinite(rawEv)) return 0
    if (foldIndex >= 0 && rowRawEvs[foldIndex] != null) {
      return r2((rawEv - rowRawEvs[foldIndex]!) / unitDivisor)
    }
    if (utilityUnits === 'chips') {
      return r2((rawEv + opts.priorCommittedChips) / chipsPerBb)
    }
    return r2(rawEv / unitDivisor)
  }

  const actionTotals = new Array<number>(mappings.length).fill(0)
  let totalWeight = 0
  let weightedEv = 0
  let weightedEq = 0

  const groupAgg = new Map<
    string,
    { wSum: number; count: number; evSum: number; eqSum: number; probsSum: number[]; actEvSum: number[] }
  >()
  const ploBucketAgg = new Map<
    string,
    { wSum: number; count: number; evSum: number; eqSum: number; probsSum: number[]; actEvSum: number[] }
  >()
  const catAgg = new Map<
    string,
    { group: 'made' | 'draw'; wSum: number; evSum: number; eqSum: number; probsSum: number[] }
  >()
  const cardStats = new Map<number, { wSum: number; foldSum: number; evSum: number }>()

  const combos = concreteRows.map((cr) => {
    const w = Math.max(cr.cfReach, cr.reach, 1e-6)
    const evsBb = cr.actionEvs.map((v) => toBbEv(v, cr.actionEvs))
    let nodeEv = 0
    for (let a = 0; a < cr.probs.length; a++) nodeEv += cr.probs[a]! * evsBb[a]!
    nodeEv = r2(nodeEv)
    const eq = r3(cr.equity)
    const eqr = opts.potBb > 0 && eq > 0.01 ? r2(Math.max(0, nodeEv / (opts.potBb * eq))) : 1.0

    totalWeight += w
    weightedEv += nodeEv * w
    weightedEq += eq * w
    for (let a = 0; a < cr.probs.length; a++) actionTotals[a]! += cr.probs[a]! * w

    let g = groupAgg.get(cr.groupKey)
    if (!g) {
      g = {
        wSum: 0,
        count: 0,
        evSum: 0,
        eqSum: 0,
        probsSum: new Array<number>(mappings.length).fill(0),
        actEvSum: new Array<number>(mappings.length).fill(0),
      }
      groupAgg.set(cr.groupKey, g)
    }
    g.wSum += w
    g.count += 1
    g.evSum += nodeEv * w
    g.eqSum += eq * w
    for (let a = 0; a < cr.probs.length; a++) {
      g.probsSum[a]! += cr.probs[a]! * w
      g.actEvSum[a]! += evsBb[a]! * w
    }
    if (cr.omahaBucket) {
      let pb = ploBucketAgg.get(cr.omahaBucket)
      if (!pb) {
        pb = {
          wSum: 0,
          count: 0,
          evSum: 0,
          eqSum: 0,
          probsSum: new Array<number>(mappings.length).fill(0),
          actEvSum: new Array<number>(mappings.length).fill(0),
        }
        ploBucketAgg.set(cr.omahaBucket, pb)
      }
      pb.wSum += w
      pb.count += 1
      pb.evSum += nodeEv * w
      pb.eqSum += eq * w
      for (let a = 0; a < cr.probs.length; a++) {
        pb.probsSum[a]! += cr.probs[a]! * w
        pb.actEvSum[a]! += evsBb[a]! * w
      }
    }

    const cat = classifyComboPostflop(cr.codes, boardCodes)
    let bk = catAgg.get(cat.made)
    if (!bk) {
      bk = { group: cat.group, wSum: 0, evSum: 0, eqSum: 0, probsSum: new Array<number>(mappings.length).fill(0) }
      catAgg.set(cat.made, bk)
    }
    bk.wSum += w
    bk.evSum += nodeEv * w
    bk.eqSum += eq * w
    for (let a = 0; a < cr.probs.length; a++) bk.probsSum[a]! += cr.probs[a]! * w

    const passiveIdx = foldIndex >= 0 ? foldIndex : nativeActions.indexOf('check')
    const passiveP = passiveIdx >= 0 ? cr.probs[passiveIdx]! : 0
    for (const c of cr.codes) {
      let cs = cardStats.get(c)
      if (!cs) {
        cs = { wSum: 0, foldSum: 0, evSum: 0 }
        cardStats.set(c, cs)
      }
      cs.wSum += w
      cs.foldSum += passiveP * w
      cs.evSum += nodeEv * w
    }

    const probsObj = Object.fromEntries(actionCodes.map((codeStr, i) => [codeStr, r4(cr.probs[i]!)]))
    const actionEvsObj = Object.fromEntries(actionCodes.map((codeStr, i) => [codeStr, evsBb[i]!]))
    return {
      combo: cr.combo,
      hand: cr.groupKey,
      weight: r3(cr.reach),
      ev: nodeEv,
      eq,
      eqr,
      blockerEvDelta: 0,
      blockerFoldDelta: 0,
      probs: probsObj,
      actionEvs: actionEvsObj,
      handCategory: cat.made,
      drawCategory: cat.draw,
    }
  })

  const avgEv = totalWeight > 0 ? r2(weightedEv / totalWeight) : 0
  const avgEq = totalWeight > 0 ? r3(weightedEq / totalWeight) : 0.5
  const avgPassivePct =
    totalWeight > 0
      ? ((foldIndex >= 0 ? actionTotals[foldIndex]! : (actionTotals[nativeActions.indexOf('check')] ?? 0)) / totalWeight) * 100
      : 0

  // Compute genuine strategy-derived blocker deltas per card
  const blockers = [...cardStats.entries()]
    .filter(([, st]) => st.wSum > 0)
    .map(([c, st]) => {
      const cardStr = nativeCodeToCard(c)
      const cardPassivePct = (st.foldSum / st.wSum) * 100
      const cardEv = st.evSum / st.wSum
      const heroFoldDeltaPct = r1(cardPassivePct - avgPassivePct)
      const evShiftBb = r2(cardEv - avgEv)
      return {
        card: cardStr,
        rank: cardStr[0]!,
        suit: cardStr[1]!,
        heroFoldDeltaPct,
        villainContinueDeltaPct: r1(-heroFoldDeltaPct * 0.85),
        evShiftBb,
      }
    })
    .sort((a, b) => Math.abs(b.evShiftBb) - Math.abs(a.evShiftBb))
    .slice(0, 6)

  const matrix: Record<string, unknown> = {}
  let maxGroupAvgWeight = 0
  for (const g of groupAgg.values()) {
    if (g.count > 0 && g.wSum > 0) {
      const avgW = g.wSum / g.count
      if (avgW > maxGroupAvgWeight) maxGroupAvgWeight = avgW
    }
  }
  const reachNormDivisor = maxGroupAvgWeight > 0 ? maxGroupAvgWeight : 1
  let activeRangeCombos = 0

  for (let r = 0; r < 13; r++) {
    for (let c = 0; c < 13; c++) {
      const hc =
        r === c
          ? `${RANKS_DESC[r]}${RANKS_DESC[c]}`
          : c > r
            ? `${RANKS_DESC[r]}${RANKS_DESC[c]}s`
            : `${RANKS_DESC[c]}${RANKS_DESC[r]}o`
      const g = groupAgg.get(hc)
      if (!g || g.wSum <= 0) {
        matrix[hc] = {
          hand: hc,
          combos: 0,
          reach: 0,
          ev: 0,
          eq: 0,
          eqr: 0,
          probs: Object.fromEntries(actionCodes.map((ac) => [ac, 0])),
          actionEvs: Object.fromEntries(actionCodes.map((ac) => [ac, 0])),
        }
        continue
      }
      const cellEv = r2(g.evSum / g.wSum)
      const cellEq = r3(g.eqSum / g.wSum)
      const relReach = r3(Math.min(1, Math.max(0.001, g.wSum / g.count / reachNormDivisor)))
      activeRangeCombos += g.count * relReach
      matrix[hc] = {
        hand: hc,
        combos: g.count,
        reach: relReach,
        ev: cellEv,
        eq: cellEq,
        eqr: opts.potBb > 0 && cellEq > 0.01 ? r2(Math.max(0, cellEv / (opts.potBb * cellEq))) : 1.0,
        probs: Object.fromEntries(actionCodes.map((ac, i) => [ac, r4(g.probsSum[i]! / g.wSum)])),
        actionEvs: Object.fromEntries(actionCodes.map((ac, i) => [ac, r2(g.actEvSum[i]! / g.wSum)])),
      }
    }
  }
  let maxPloAvgWeight = 0
  for (const g of ploBucketAgg.values()) {
    if (g.count > 0 && g.wSum > 0) {
      const avgW = g.wSum / g.count
      if (avgW > maxPloAvgWeight) maxPloAvgWeight = avgW
    }
  }
  const ploReachDivisor = maxPloAvgWeight > 0 ? maxPloAvgWeight : 1
  const ploBuckets: Record<string, unknown> | undefined =
    variant === 'nlhe'
      ? undefined
      : Object.fromEntries(
          [...ploBucketAgg.entries()].map(([bucket, g]) => {
            const cellEv = r2(g.evSum / g.wSum)
            const cellEq = r3(g.eqSum / g.wSum)
            const relReach = r3(Math.min(1, Math.max(0.001, g.wSum / g.count / ploReachDivisor)))
            return [
              bucket,
              {
                hand: bucket,
                combos: g.count,
                reach: relReach,
                ev: cellEv,
                eq: cellEq,
                eqr: opts.potBb > 0 && cellEq > 0.01 ? r2(Math.max(0, cellEv / (opts.potBb * cellEq))) : 1.0,
                probs: Object.fromEntries(actionCodes.map((ac, i) => [ac, r4(g.probsSum[i]! / g.wSum)])),
                actionEvs: Object.fromEntries(actionCodes.map((ac, i) => [ac, r2(g.actEvSum[i]! / g.wSum)])),
              },
            ]
          }),
        )

  const comboScale = activeRangeCombos > 0 ? activeRangeCombos : concreteRows.length
  const actions = mappings.map((m, i) => {
    const totalFreq = totalWeight > 0 ? r4(actionTotals[i]! / totalWeight) : 0
    return {
      code: m.code,
      label: m.label,
      sizeBb: m.sizeBb,
      kind: m.kind,
      totalFreq,
      combosCount: Math.round(totalFreq * comboScale),
    }
  })

  const breakdown = [...catAgg.entries()]
    .map(([category, b]) => {
      const pct = totalWeight > 0 ? r1((b.wSum / totalWeight) * 100) : 0
      return {
        category,
        group: b.group,
        combos: r1((pct / 100) * comboScale),
        pct,
        ev: r2(b.evSum / b.wSum),
        eq: r3(b.eqSum / b.wSum),
        probs: Object.fromEntries(actionCodes.map((ac, i) => [ac, r4(b.probsSum[i]! / b.wSum)])),
      }
    })
    .sort((a, b) => b.combos - a.combos)

  const street = (['preflop', 'flop', 'turn', 'river'] as const)[
    parsedKey.cards.length === 0 ? 0 : parsedKey.cards.length - 2
  ]!

  return {
    spotKey: opts.spotKey,
    gametype: parsedKey.profile,
    depth: String(parsedKey.depth),
    street,
    board: parsedKey.board,
    preflopActions: parsedKey.preflopActions,
    flopActions: parsedKey.flopActions,
    turnActions: parsedKey.turnActions,
    riverActions: parsedKey.riverActions,
    historySpot: parsedKey.historySpot,
    actorPos: opts.actorPos,
    villainPos: opts.villainPos,
    potType: opts.potType,
    potBb: opts.potBb,
    stackBb: opts.stackBb,
    exactPrecomputed: true,
    actions,
    heroRangeCount: concreteRows.length,
    villainRangeCount: concreteRows.length,
    avgEv,
    avgEq,
    avgEqr: opts.potBb > 0 && avgEq > 0.01 ? r2(Math.max(0, avgEv / (opts.potBb * avgEq))) : 1.0,
    matrix,
    ...(ploBuckets !== undefined && { ploBuckets }),
    combos: combos.slice(0, 64),
    breakdown,
    blockers,
    historyTrail: [],
  }
}

export function packSpotPayloadsToSqlite(
  dbPath: string,
  payloads: ReadonlyArray<ReturnType<typeof convertNativeSolveToSpotPayload>>,
) {
  const sqlite = new Database(dbPath)
  const encoder = new TextEncoder()
  try {
    sqlite.exec(`
      CREATE TABLE IF NOT EXISTS gto_game_modes (
        id TEXT PRIMARY KEY,
        variant TEXT NOT NULL,
        format TEXT NOT NULL,
        game_type TEXT NOT NULL,
        players INTEGER NOT NULL,
        stack_bb REAL NOT NULL,
        tree_style TEXT NOT NULL,
        stakes TEXT NOT NULL,
        open_size TEXT NOT NULL,
        cash_drop TEXT NOT NULL,
        name TEXT NOT NULL,
        is_default INTEGER NOT NULL DEFAULT 0,
        node_count INTEGER NOT NULL DEFAULT 0,
        spot_count INTEGER NOT NULL DEFAULT 0
      );
      CREATE TABLE IF NOT EXISTS gto_nodes (
        spot_key TEXT PRIMARY KEY,
        gametype TEXT NOT NULL,
        depth TEXT NOT NULL,
        preflop_actions TEXT NOT NULL,
        flop_actions TEXT NOT NULL,
        turn_actions TEXT NOT NULL,
        river_actions TEXT NOT NULL,
        board TEXT NOT NULL,
        history_spot INTEGER NOT NULL,
        street TEXT NOT NULL,
        actor_pos TEXT NOT NULL,
        villain_pos TEXT NOT NULL,
        pot_type TEXT NOT NULL,
        pot_bb REAL NOT NULL,
        stack_bb REAL NOT NULL,
        payload_zstd BLOB NOT NULL
      );
    `)

    const insertNode = sqlite.prepare(`
      INSERT OR REPLACE INTO gto_nodes (
        spot_key, gametype, depth, preflop_actions, flop_actions, turn_actions, river_actions,
        board, history_spot, street, actor_pos, villain_pos, pot_type, pot_bb, stack_bb, payload_zstd
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `)

    const modeCounts = new Map<string, number>()
    const tx = sqlite.transaction(() => {
      for (const p of payloads) {
        const zstd = Bun.zstdCompressSync(encoder.encode(JSON.stringify(p)), { level: 3 })
        insertNode.run(
          p.spotKey,
          p.gametype,
          p.depth,
          p.preflopActions,
          p.flopActions,
          p.turnActions,
          p.riverActions,
          p.board,
          p.historySpot,
          p.street,
          p.actorPos,
          p.villainPos,
          p.potType,
          p.potBb,
          p.stackBb,
          zstd,
        )
        modeCounts.set(p.gametype, (modeCounts.get(p.gametype) ?? 0) + 1)
      }
      const upsertMode = sqlite.prepare(`
        INSERT OR REPLACE INTO gto_game_modes (
          id, variant, format, game_type, players, stack_bb, tree_style, stakes, open_size, cash_drop, name, is_default, node_count, spot_count
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `)
      for (const [modeId, cnt] of modeCounts.entries()) {
        if (!PROFILE_SPECS.has(modeId)) continue
        const spec = getProfileSpec(modeId)
        const variantLabel = spec.variant === 'nlhe' ? 'nlholdem' : spec.variant
        const formatLabel =
          spec.format === 'cash'
            ? 'Cash'
            : spec.format === 'tournament'
              ? 'Mtt'
              : spec.format === 'spin'
                ? 'Spins'
                : 'HuSng'
        upsertMode.run(
          spec.id,
          variantLabel,
          formatLabel,
          spec.tableRule,
          spec.seats.length,
          spec.defaultDepthBb,
          spec.treeStyle,
          spec.stakesLabel,
          `${spec.openSizeBb}x`,
          'none',
          spec.id,
          0,
          cnt,
          cnt,
        )
      }
    })
    tx()
  } finally {
    sqlite.close()
  }
}
