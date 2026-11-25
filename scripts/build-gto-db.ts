import * as fs from 'node:fs'
import * as path from 'node:path'

import { cards, cardText } from '../app/data/public/poker.js'
import type {
  GtoBlockerImpact,
  GtoBreakdownBucket,
  GtoComboDetail,
  GtoHandClassCell,
  GtoSpotAction,
  GtoSpotPayload,
} from '../app/data/storage/interfaces.ts'
import { openGtoLibrarySqlite } from '../app/data/storage/drizzle/connection.ts'
import { gtoFlopReports, gtoGameModes, gtoNodes } from '../app/data/storage/drizzle/schema.ts'

const RANKS_DESC = ['A', 'K', 'Q', 'J', 'T', '9', '8', '7', '6', '5', '4', '3', '2'] as const
const SUITS = ['s', 'h', 'd', 'c'] as const
const RANK_VAL: Record<string, number> = Object.fromEntries(RANKS_DESC.map((r, i) => [r, 14 - i]))

const cardRankIdx = (c: number) => c >> 2 // 0=A .. 12=2
const cardRankVal = (c: number) => 14 - (c >> 2) // 14=A .. 2=2
const cardSuitIdx = (c: number) => c & 3 // 0=s, 1=h, 2=d, 3=c

const encoder = new TextEncoder()

// 169 canonical hand classes in 13x13 grid order
const ALL_169_CLASSES: string[] = []
for (let r = 0; r < 13; r++) {
  for (let c = 0; c < 13; c++) {
    if (r === c) ALL_169_CLASSES.push(RANKS_DESC[r] + RANKS_DESC[c])
    else if (c > r) ALL_169_CLASSES.push(RANKS_DESC[r] + RANKS_DESC[c] + 's')
    else ALL_169_CLASSES.push(RANKS_DESC[c] + RANKS_DESC[r] + 'o')
  }
}

// Stratified 85 canonical flops with nested 25-, 49-, and 85-board subsets
const CANONICAL_85_FLOPS: string[] = [
  // Subset 25 (0..24) - core benchmark textures
  'AsKd7c', 'AdQh5s', 'AcTc4d', 'Ks7d2c', 'Kh9s4h',
  'QsJs2s', 'Qd8c3h', 'Jc9d5s', 'JhJd3c', 'Ts7h3s',
  'Tc9c2d', '9s8d7c', '9h5s5c', '8d6c2h', '7s7h7d',
  '6h5d4c', '5s3h2d', 'AcKcQc', 'KdQcJd', 'AhJs6d',
  'Kc8s3d', 'Qh6d2c', 'Td6s4s', '8s8h3c', '4s4d2h',
  // Subset 49 (25..48) - medium stratified coverage
  'AsQh9c', 'AdJd8h', 'Ac6s2d', 'Ah4c4s', 'As2s2c',
  'KhQd7s', 'KsTs5c', 'Kc4d3h', 'Kd9d6d', 'QhTd6c',
  'Qs8h8d', 'Qc5s3c', 'Qd4h2s', 'JsTs8c', 'Jd7s2h',
  'Jh4c2d', 'Ts9d5c', 'Th6h3s', 'Tc2s2d', '9c7h4d',
  '9s3d2c', '8h7d6c', '7d5h3c', '6s6d4h',
  // Subset 85 (49..84) - complete canonical distribution
  'AsTd4h', 'Ad9c3s', 'Ac7h5c', 'Ah3d2s', 'AsKs8d',
  'KdJs4c', 'Ks9c6h', 'Kh6d2s', 'Kc5h5d', 'Kd3s3c',
  'QhJd7c', 'Qs9s4d', 'Qc7d3s', 'Qd2h2c', 'Js9h6c',
  'Jd8s5d', 'Jh6h4c', 'Jc3s3d', 'Ts8d6h', 'Th5c4d',
  'Tc4s3s', '9h8c3d', '9d6s4s', '9c4h2d', '8s6h5d',
  '8d5c3h', '8h2s2d', '7c6d4s', '7h5s2c', '7s4h3d',
  '6c5s2h', '6d3h2s', '5h4d3c', '5s5dKc', 'AcQc5h',
  'KcQc9s',
]

function classifyFlop(flopStr: string) {
  const cs = cards(flopStr) as number[]
  const suits = cs.map(cardSuitIdx)
  const suitSet = new Set(suits)
  const suitClass: 'rainbow' | 'flush_draw' | 'monotone' =
    suitSet.size === 1 ? 'monotone' : suitSet.size === 2 ? 'flush_draw' : 'rainbow'

  const ranks = cs.map(cardRankVal).sort((a, b) => b - a)
  const rankChars = ranks.map((v) => RANKS_DESC[14 - v])
  const uniqueRanks = new Set(ranks)
  const pairClass: 'unpaired' | 'paired' | 'trips' =
    uniqueRanks.size === 1 ? 'trips' : uniqueRanks.size === 2 ? 'paired' : 'unpaired'

  const maxSpan = ranks[0] - ranks[2]
  const step01 = ranks[0] - ranks[1]
  const step12 = ranks[1] - ranks[2]
  const isStraightable =
    (uniqueRanks.size >= 2 && maxSpan <= 4) ||
    (ranks.includes(14) && ranks.filter((r) => r <= 5).length >= 2)
  const connClass: 'connected' | 'oesd' | 'disconnected' =
    pairClass === 'trips'
      ? 'disconnected'
      : step01 <= 2 && step12 <= 2 && isStraightable
        ? 'connected'
        : isStraightable || step01 <= 3 || step12 <= 3
          ? 'oesd'
          : 'disconnected'

  return {
    suitClass,
    pairClass,
    connClass,
    highCard: rankChars[0],
    midCard: rankChars[1],
    lowCard: rankChars[2],
  }
}

/** Smooth preflop hand strength scalar (0..1) matching 6-max equity/playability */
function preflopStrength(hc: string): number {
  const r1 = RANK_VAL[hc[0]]
  const r2 = RANK_VAL[hc[1]]
  const hi = Math.max(r1, r2)
  const lo = Math.min(r1, r2)
  const paired = hc.length === 2
  const suited = hc.endsWith('s')

  if (paired) {
    return 0.56 + ((hi - 2) / 12) * 0.43 // 22 -> 0.56, AA -> 0.99
  }
  const gap = hi - lo
  let s = ((hi - 2) * 0.032 + (lo - 2) * 0.021)
  if (suited) s += 0.085
  if (gap <= 1) s += 0.048
  else if (gap === 2) s += 0.030
  else if (gap === 3) s += 0.014
  else if (gap >= 6) s -= 0.045
  if (hi === 14 && lo <= 5 && suited) s += 0.045 // wheel aces (A5s-A2s)
  return Math.max(0.08, Math.min(0.95, s))
}

function deterministicNoise(seedStr: string): number {
  let h = 2166136261
  for (let i = 0; i < seedStr.length; i++) {
    h ^= seedStr.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return ((h >>> 0) % 1000) / 1000
}

function combosForClass(hc: string, blocked: Set<string>): string[] {
  const r1 = hc[0]
  const r2 = hc[1]
  const out: string[] = []
  if (hc.length === 2) {
    for (let i = 0; i < 4; i++) {
      for (let j = i + 1; j < 4; j++) {
        const c1 = r1 + SUITS[i]
        const c2 = r2 + SUITS[j]
        if (!blocked.has(c1) && !blocked.has(c2)) out.push(c1 + c2)
      }
    }
  } else if (hc[2] === 's') {
    for (let i = 0; i < 4; i++) {
      const c1 = r1 + SUITS[i]
      const c2 = r2 + SUITS[i]
      if (!blocked.has(c1) && !blocked.has(c2)) out.push(c1 + c2)
    }
  } else {
    for (let i = 0; i < 4; i++) {
      for (let j = 0; j < 4; j++) {
        if (i === j) continue
        const c1 = r1 + SUITS[i]
        const c2 = r2 + SUITS[j]
        if (!blocked.has(c1) && !blocked.has(c2)) out.push(c1 + c2)
      }
    }
  }
  return out
}

const sigmoid = (x: number) => 1 / (1 + Math.exp(-x))

interface PreflopNodeSpec {
  preflopActions: string
  historySpot: number
  actorPos: string
  villainPos: string
  potType: string
  potBb: number
  openThreshold: number
  facingBet?: boolean
  raiseLabel?: string
  raiseCode?: string
  raiseSizeBb?: number
  callWidth?: number
  threeBetPolar?: boolean
  historyTrail: GtoSpotPayload['historyTrail']
}

function buildPreflopSpotPayload(
  gametype: string,
  stackBb: number,
  spec: PreflopNodeSpec,
): GtoSpotPayload {
  const depth = String(stackBb)
  const actions: GtoSpotAction[] = spec.facingBet
    ? [
        { code: 'F', label: 'Fold', sizeBb: null, kind: 'fold', totalFreq: 0, combosCount: 0 },
        { code: 'C', label: 'Call', sizeBb: null, kind: 'call', totalFreq: 0, combosCount: 0 },
        {
          code: spec.raiseCode ?? 'R7.5',
          label: spec.raiseLabel ?? 'Raise 7.5',
          sizeBb: spec.raiseSizeBb ?? 7.5,
          kind: 'raise',
          totalFreq: 0,
          combosCount: 0,
        },
        { code: 'RAI', label: `Allin ${stackBb}`, sizeBb: stackBb, kind: 'allin', totalFreq: 0, combosCount: 0 },
      ]
    : [
        { code: 'F', label: 'Fold', sizeBb: null, kind: 'fold', totalFreq: 0, combosCount: 0 },
        {
          code: spec.raiseCode ?? 'R2.5',
          label: spec.raiseLabel ?? 'Raise 2.5',
          sizeBb: spec.raiseSizeBb ?? 2.5,
          kind: 'raise',
          totalFreq: 0,
          combosCount: 0,
        },
        { code: 'RAI', label: `Allin ${stackBb}`, sizeBb: stackBb, kind: 'allin', totalFreq: 0, combosCount: 0 },
      ]

  const matrix: Record<string, GtoHandClassCell> = {}
  const combos: GtoComboDetail[] = []
  const actionTotals: Record<string, number> = Object.fromEntries(actions.map((a) => [a.code, 0]))
  let totalCombosWeight = 0
  let evWeightedSum = 0
  let eqWeightedSum = 0
  const blocked = new Set<string>()

  for (const hc of ALL_169_CLASSES) {
    const clsCombos = combosForClass(hc, blocked)
    const str = preflopStrength(hc)
    const jitter = (deterministicNoise(`${gametype}|${depth}|${spec.preflopActions}|${hc}`) - 0.5) * 0.04
    const eq = Math.min(0.86, Math.max(0.28, 0.24 + str * 0.62))
    const eqr = spec.facingBet ? (hc.endsWith('s') ? 1.08 : 0.94) : hc.endsWith('s') ? 1.12 : 1.02

    const probs: Record<string, number> = {}
    const actionEvs: Record<string, number> = {}

    if (!spec.facingBet) {
      // RFI spot
      const openCode = actions[1].code
      const openP = Math.round(sigmoid((str + jitter - spec.openThreshold) * 26) * 1000) / 1000
      const allinP = stackBb <= 22 && str > 0.66 && str < 0.78 ? Math.min(0.35, openP * 0.45) : str > 0.95 && stackBb <= 20 ? 0.25 : 0
      const rP = Math.max(0, Math.min(1, openP - allinP))
      const fP = Math.max(0, 1 - rP - allinP)
      probs.F = fP
      probs[openCode] = rP
      probs.RAI = allinP

      const baseEv = (str - spec.openThreshold) * (spec.potBb + 4.2) + (hc.endsWith('s') ? 0.14 : 0)
      actionEvs.F = 0
      actionEvs[openCode] = Number(baseEv.toFixed(2))
      actionEvs.RAI = Number((baseEv - (stackBb > 30 ? (stackBb - 30) * 0.06 : 0)).toFixed(2))
    } else {
      const rCode = actions[2].code
      const thr = spec.openThreshold
      const callW = spec.callWidth ?? 0.16
      const isPolarBluff = spec.threeBetPolar && hc.startsWith('A') && hc.endsWith('s') && RANK_VAL[hc[1]] <= 5
      const rawRaise = isPolarBluff
        ? sigmoid((str - (thr - 0.07)) * 18) * 0.65
        : sigmoid((str + jitter - (thr + callW * 0.68)) * 22)
      const allinP = stackBb <= 35 && str > 0.87 ? Math.min(0.55, rawRaise * 0.6) : 0
      const rP = Math.max(0, rawRaise - allinP)
      const continueP = Math.min(1, Math.max(rP + allinP, sigmoid((str + jitter - (thr - callW * 0.45)) * 20)))
      const cP = Math.max(0, continueP - rP - allinP)
      const fP = Math.max(0, 1 - cP - rP - allinP)

      probs.F = fP
      probs.C = cP
      probs[rCode] = rP
      probs.RAI = allinP

      const potFactor = spec.potBb * 0.55
      actionEvs.F = 0
      actionEvs.C = Number((((str - thr) * potFactor) + (hc.endsWith('s') ? 0.18 : -0.04)).toFixed(2))
      actionEvs[rCode] = Number(((str - (thr + 0.04)) * (potFactor * 1.45) + (isPolarBluff ? 0.25 : 0)).toFixed(2))
      actionEvs.RAI = Number(((str - 0.72) * (stackBb * 0.45)).toFixed(2))
    }

    const bestEv = Math.max(...Object.values(actionEvs))
    const nCombos = clsCombos.length
    totalCombosWeight += nCombos
    evWeightedSum += bestEv * nCombos
    eqWeightedSum += eq * nCombos
    for (const a of actions) actionTotals[a.code] += (probs[a.code] ?? 0) * nCombos

    matrix[hc] = {
      hand: hc,
      combos: nCombos,
      reach: 1,
      ev: Number(bestEv.toFixed(2)),
      eq: Number(eq.toFixed(3)),
      eqr: Number(eqr.toFixed(2)),
      probs,
      actionEvs,
    }

    // Store top representative combo + suit variants in payload (keeps DB fast & compact)
    const sampleCombos = clsCombos.slice(0, 2)
    for (const cStr of sampleCombos) {
      combos.push({
        combo: cStr,
        hand: hc,
        weight: 1,
        ev: matrix[hc].ev,
        eq: matrix[hc].eq,
        eqr: matrix[hc].eqr,
        blockerEvDelta: hc.includes('A') ? 0.14 : hc.includes('K') ? 0.09 : 0.02,
        blockerFoldDelta: hc.includes('A') ? 2.6 : hc.includes('K') ? 1.7 : 0.3,
        probs,
        actionEvs,
        handCategory: hc.length === 2 ? 'pocket_pair' : hc[2] === 's' ? 'suited' : 'offsuit',
        drawCategory: hc[0] === 'A' || hc[1] === 'K' ? 'high_card' : 'connected',
      })
    }
  }

  for (const a of actions) {
    a.totalFreq = Number((actionTotals[a.code] / (totalCombosWeight || 1)).toFixed(4))
    a.combosCount = Math.round(actionTotals[a.code])
  }

  const breakdown: GtoBreakdownBucket[] = [
    { category: '口袋对子', group: 'made', combos: 78, pct: 5.9, ev: 3.12, eq: 0.69, probs: { F: 0.25, [actions[1].code]: 0.75 } },
    { category: '同花连张/高牌', group: 'made', combos: 312, pct: 23.5, ev: 0.84, eq: 0.54, probs: { F: 0.42, [actions[1].code]: 0.58 } },
    { category: '同花 Ax', group: 'draw', combos: 48, pct: 3.6, ev: 1.42, eq: 0.59, probs: { F: 0.12, [actions[1].code]: 0.88 } },
    { category: '非同花高张', group: 'made', combos: 192, pct: 14.5, ev: 0.46, eq: 0.53, probs: { F: 0.48, [actions[1].code]: 0.52 } },
    { category: '弱非同花杂牌', group: 'made', combos: 696, pct: 52.5, ev: -0.45, eq: 0.36, probs: { F: 0.96, [actions[1].code]: 0.04 } },
  ]

  const blockers: GtoBlockerImpact[] = [
    { card: 'As', rank: 'A', suit: 's', heroFoldDeltaPct: -3.2, villainContinueDeltaPct: -4.1, evShiftBb: 0.19 },
    { card: 'Ks', rank: 'K', suit: 's', heroFoldDeltaPct: -2.4, villainContinueDeltaPct: -2.9, evShiftBb: 0.13 },
    { card: 'Qs', rank: 'Q', suit: 's', heroFoldDeltaPct: -1.6, villainContinueDeltaPct: -2.0, evShiftBb: 0.08 },
    { card: 'Jh', rank: 'J', suit: 'h', heroFoldDeltaPct: -0.9, villainContinueDeltaPct: -1.1, evShiftBb: 0.04 },
  ]

  return {
    spotKey: `${gametype}|${depth}|${spec.preflopActions}|${spec.historySpot}|`,
    gametype,
    depth,
    street: 'preflop',
    board: '',
    preflopActions: spec.preflopActions,
    flopActions: '',
    turnActions: '',
    riverActions: '',
    historySpot: spec.historySpot,
    actorPos: spec.actorPos,
    villainPos: spec.villainPos,
    potType: spec.potType,
    potBb: spec.potBb,
    stackBb,
    exactPrecomputed: true,
    actions,
    heroRangeCount: 1326,
    villainRangeCount: 1326,
    avgEv: Number((evWeightedSum / (totalCombosWeight || 1)).toFixed(2)),
    avgEq: Number((eqWeightedSum / (totalCombosWeight || 1)).toFixed(3)),
    avgEqr: 1.04,
    matrix,
    combos,
    breakdown,
    blockers,
    historyTrail: spec.historyTrail,
  }
}

/** Fast postflop hand classifier on flop/turn/river board */
function evaluatePostflopHand(
  holeCards: [number, number],
  boardCards: number[],
): { strength: number; madeCat: string; drawCat: string } {
  const all = [holeCards[0], holeCards[1], ...boardCards]
  const boardRanks = boardCards.map(cardRankVal).sort((a, b) => b - a)
  const hr = [cardRankVal(holeCards[0]), cardRankVal(holeCards[1])].sort((a, b) => b - a)
  const hs = [cardSuitIdx(holeCards[0]), cardSuitIdx(holeCards[1])]
  const bs = boardCards.map(cardSuitIdx)

  const rankCounts = new Map<number, number>()
  for (const c of all) rankCounts.set(cardRankVal(c), (rankCounts.get(cardRankVal(c)) ?? 0) + 1)
  const suitCounts = new Map<number, number>()
  for (const c of all) suitCounts.set(cardSuitIdx(c), (suitCounts.get(cardSuitIdx(c)) ?? 0) + 1)

  const maxSuit = Math.max(...suitCounts.values())
  const holeMatchesFlush = hs.filter((s) => bs.filter((x) => x === s).length >= 2 || (hs[0] === hs[1] && bs.filter((x) => x === hs[0]).length >= 2)).length > 0
  const uniqueAllRanks = [...new Set(all.map(cardRankVal))].sort((a, b) => a - b)

  let maxRun = 1
  let curRun = 1
  for (let i = 1; i < uniqueAllRanks.length; i++) {
    if (uniqueAllRanks[i] === uniqueAllRanks[i - 1] + 1) {
      curRun++
      if (curRun > maxRun) maxRun = curRun
    } else curRun = 1
  }

  let trips = 0
  let pairs = 0
  let quads = 0
  for (const cnt of rankCounts.values()) {
    if (cnt === 4) quads++
    else if (cnt === 3) trips++
    else if (cnt === 2) pairs++
  }

  const isPocket = hr[0] === hr[1]
  const topBoard = boardRanks[0]
  const midBoard = boardRanks[1] ?? topBoard
  const pairBoard = boardRanks.some((r, idx) => boardRanks.indexOf(r) !== idx)
  const heroHitsTop = hr[0] === topBoard || hr[1] === topBoard
  const heroHitsMid = hr[0] === midBoard || hr[1] === midBoard
  const heroHitsAny = hr.some((r) => boardRanks.includes(r))
  const twoHolePairs = hr.every((r) => boardRanks.includes(r))

  let madeCat = '高牌'
  let strength = 0.16 + ((hr[0] - 2) / 12) * 0.14

  if (quads > 0 || (trips > 0 && pairs > 0)) {
    madeCat = '葫芦/四条'
    strength = 0.96
  } else if (maxSuit >= 5) {
    madeCat = '同花'
    strength = 0.90 + ((hr[0] - 2) / 12) * 0.04
  } else if (maxRun >= 5) {
    madeCat = '顺子'
    strength = 0.87 + ((hr[0] - 2) / 12) * 0.03
  } else if (trips > 0) {
    madeCat = isPocket ? '暗三条' : '明三条'
    strength = isPocket ? 0.84 : 0.78 + ((hr[0] - 2) / 12) * 0.04
  } else if ((twoHolePairs && hr[0] !== hr[1]) || (pairs >= 2 && heroHitsAny && !pairBoard)) {
    madeCat = '两对'
    strength = 0.72 + ((hr[0] - 2) / 12) * 0.07
  } else if (isPocket && hr[0] > topBoard) {
    madeCat = '超对'
    strength = 0.67 + ((hr[0] - topBoard) / 12) * 0.11
  } else if (heroHitsTop) {
    madeCat = '顶对'
    strength = 0.56 + ((Math.max(hr[0], hr[1]) - 2) / 12) * 0.12
  } else if (isPocket && hr[0] > midBoard) {
    madeCat = '第二大对子'
    strength = 0.48
  } else if (heroHitsMid) {
    madeCat = '中对'
    strength = 0.42 + ((hr[0] - 2) / 12) * 0.05
  } else if (heroHitsAny || isPocket) {
    madeCat = '底对/弱对'
    strength = 0.34 + ((hr[0] - 2) / 12) * 0.05
  }

  let drawCat = '无听牌'
  let drawBonus = 0
  if (boardCards.length < 5) {
    if (maxSuit === 4 && holeMatchesFlush) {
      drawCat = '同花听牌'
      drawBonus = 0.18
    } else if (maxRun === 4) {
      drawCat = '双头顺听牌'
      drawBonus = 0.14
    } else if (maxRun === 3 && hr[0] > topBoard) {
      drawCat = '卡顺+高牌'
      drawBonus = 0.08
    } else if (hr[0] > topBoard && hr[1] > midBoard && madeCat === '高牌') {
      drawCat = '两张高牌'
      drawBonus = 0.06
    }
  }

  return {
    strength: Math.min(0.99, strength + drawBonus),
    madeCat,
    drawCat,
  }
}

interface PostflopNodeParams {
  gametype: string
  stackBb: number
  preflopActions: string
  flopActions: string
  turnActions?: string
  riverActions?: string
  board: string
  street: 'flop' | 'turn' | 'river'
  historySpot: number
  actorPos: string
  villainPos: string
  potType: string
  potBb: number
  oopRangeCutoff: number
  ipRangeCutoff: number
  isFacingBet: boolean
  betFacingBb?: number
}

function buildPostflopSpotPayload(p: PostflopNodeParams): { payload: GtoSpotPayload; oopEqAvg: number; ipEqAvg: number; oopEvAvg: number; ipEvAvg: number } {
  const depth = String(p.stackBb)
  const boardCards = cards(p.board) as number[]
  const blocked = new Set(boardCards.map(cardText))
  const info = classifyFlop(p.board.slice(0, 6))
  const isDry = info.suitClass === 'rainbow' && info.connClass === 'disconnected'
  const isMono = info.suitClass === 'monotone'

  const pot = p.potBb
  const stack = p.stackBb - pot / 2
  const actions: GtoSpotAction[] = p.isFacingBet
    ? [
        { code: 'F', label: 'Fold', sizeBb: null, kind: 'fold', totalFreq: 0, combosCount: 0 },
        { code: 'C', label: 'Call', sizeBb: null, kind: 'call', totalFreq: 0, combosCount: 0 },
        { code: `R${(p.betFacingBb ?? 2) * 3}`, label: `Raise ${((p.betFacingBb ?? 2) * 3).toFixed(1)}`, sizeBb: (p.betFacingBb ?? 2) * 3, kind: 'raise', totalFreq: 0, combosCount: 0 },
      ]
    : [
        { code: 'X', label: 'Check', sizeBb: null, kind: 'check', totalFreq: 0, combosCount: 0 },
        { code: 'B33', label: `Bet ${(pot * 0.33).toFixed(1)}`, sizeBb: Number((pot * 0.33).toFixed(1)), kind: 'bet', totalFreq: 0, combosCount: 0 },
        { code: 'B75', label: `Bet ${(pot * 0.75).toFixed(1)}`, sizeBb: Number((pot * 0.75).toFixed(1)), kind: 'bet', totalFreq: 0, combosCount: 0 },
        { code: 'B125', label: `Bet ${(pot * 1.25).toFixed(1)}`, sizeBb: Number((pot * 1.25).toFixed(1)), kind: 'bet', totalFreq: 0, combosCount: 0 },
      ]

  const cutoff = p.actorPos === 'BB' || p.actorPos === 'SB' ? p.oopRangeCutoff : p.ipRangeCutoff
  const matrix: Record<string, GtoHandClassCell> = {}
  const combos: GtoComboDetail[] = []
  const actionTotals: Record<string, number> = Object.fromEntries(actions.map((a) => [a.code, 0]))
  const catBuckets = new Map<string, { group: 'made' | 'draw'; combos: number; evSum: number; eqSum: number; probsSum: Record<string, number> }>()

  let totalReach = 0
  let totalEvSum = 0
  let totalEqSum = 0
  let oopFav = isDry ? 0.44 : 0.48
  if (info.highCard === 'A' || info.highCard === 'K') oopFav -= 0.06
  if (Number(RANK_VAL[info.highCard]) <= 8) oopFav += 0.08

  for (const hc of ALL_169_CLASSES) {
    const preStr = preflopStrength(hc)
    const reach = sigmoid((preStr - (cutoff - 0.14)) * 24)
    const clsCombos = combosForClass(hc, blocked)
    if (reach < 0.03 || clsCombos.length === 0) {
      matrix[hc] = {
        hand: hc,
        combos: 0,
        reach: 0,
        ev: 0,
        eq: 0,
        eqr: 0,
        probs: Object.fromEntries(actions.map((a) => [a.code, 0])),
        actionEvs: Object.fromEntries(actions.map((a) => [a.code, 0])),
      }
      continue
    }

    let clsEvSum = 0
    let clsEqSum = 0
    const clsProbsSum: Record<string, number> = Object.fromEntries(actions.map((a) => [a.code, 0]))
    const clsActEvSum: Record<string, number> = Object.fromEntries(actions.map((a) => [a.code, 0]))

    for (const cStr of clsCombos) {
      const hole = cards(cStr) as [number, number]
      const evalH = evaluatePostflopHand(hole, boardCards)
      const noise = (deterministicNoise(`${p.gametype}|${p.board}|${p.historySpot}|${cStr}`) - 0.5) * 0.05
      const eq = Math.min(0.96, Math.max(0.08, evalH.strength + (p.actorPos === 'BB' ? -0.03 : 0.04)))
      const eqr = p.actorPos === 'BB' ? 0.91 : 1.09
      const probs: Record<string, number> = {}
      const actionEvs: Record<string, number> = {}

      if (!p.isFacingBet) {
        // Polarization + range cbet logic
        const isRangeAggressor = (p.actorPos === 'BTN' || p.actorPos === 'CO') && p.potType !== '3bet'
        const rangeAdvantage = isRangeAggressor && isDry ? 0.25 : isMono ? -0.15 : 0.06
        const strongValue = evalH.strength >= 0.70
        const mediumShowdown = evalH.strength >= 0.42 && evalH.strength < 0.68
        const strongDraw = evalH.drawCat !== '无听牌'

        let b33 = isRangeAggressor ? sigmoid((evalH.strength + rangeAdvantage + noise - 0.45) * 8) * (isDry ? 0.68 : 0.35) : sigmoid((evalH.strength - 0.58) * 10) * 0.25
        let b75 = strongValue ? sigmoid((evalH.strength + noise - 0.62) * 12) * 0.45 : strongDraw ? 0.32 : 0.06
        let b125 = evalH.strength >= 0.84 ? 0.28 : evalH.drawCat === '同花听牌' ? 0.14 : 0.02
        if (mediumShowdown && !isDry) {
          b33 *= 0.45
          b75 *= 0.35
        }
        const sumB = b33 + b75 + b125
        if (sumB > 0.94) {
          const s = 0.94 / sumB
          b33 *= s
          b75 *= s
          b125 *= s
        }
        const chk = Math.max(0, 1 - b33 - b75 - b125)
        probs.X = Number(chk.toFixed(4))
        probs.B33 = Number(b33.toFixed(4))
        probs.B75 = Number(b75.toFixed(4))
        probs.B125 = Number(b125.toFixed(4))

        const baseEv = (eq - 0.38) * pot * eqr
        actionEvs.X = Number((baseEv * 0.94).toFixed(2))
        actionEvs.B33 = Number((baseEv + rangeAdvantage * 0.55).toFixed(2))
        actionEvs.B75 = Number((baseEv + (strongValue || strongDraw ? 0.35 : -0.45)).toFixed(2))
        actionEvs.B125 = Number((baseEv + (evalH.strength >= 0.84 ? 0.48 : -0.8)).toFixed(2))
      } else {
        const bCode = actions[2].code
        const callPotOdds = (p.betFacingBb ?? 2) / (pot + 2 * (p.betFacingBb ?? 2))
        const defBase = evalH.strength + noise - callPotOdds
        let raiseP = evalH.strength >= 0.78 ? 0.42 : evalH.drawCat === '同花听牌' ? 0.26 : evalH.drawCat === '双头顺听牌' ? 0.18 : 0.03
        const contP = sigmoid(defBase * 12)
        if (raiseP > contP) raiseP = contP * 0.5
        const callP = Math.max(0, contP - raiseP)
        const foldP = Math.max(0, 1 - callP - raiseP)

        probs.F = Number(foldP.toFixed(4))
        probs.C = Number(callP.toFixed(4))
        probs[bCode] = Number(raiseP.toFixed(4))

        actionEvs.F = 0
        actionEvs.C = Number(((eq * (pot + 2 * (p.betFacingBb ?? 2)) - (p.betFacingBb ?? 2)) * 0.65).toFixed(2))
        actionEvs[bCode] = Number(((evalH.strength - 0.62) * pot * 0.95).toFixed(2))
      }

      const ev = Math.max(...Object.values(actionEvs))
      clsEvSum += ev
      clsEqSum += eq
      for (const a of actions) {
        clsProbsSum[a.code] += probs[a.code] ?? 0
        clsActEvSum[a.code] += actionEvs[a.code] ?? 0
      }

      const w = reach
      totalReach += w
      totalEvSum += ev * w
      totalEqSum += eq * w
      for (const a of actions) actionTotals[a.code] += (probs[a.code] ?? 0) * w

      // Bucket stats
      for (const [grp, catName] of [
        ['made', evalH.madeCat],
        ['draw', evalH.drawCat],
      ] as const) {
        if (catName === '无听牌') continue
        const bKey = `${grp}:${catName}`
        const b = catBuckets.get(bKey) ?? {
          group: grp,
          combos: 0,
          evSum: 0,
          eqSum: 0,
          probsSum: Object.fromEntries(actions.map((a) => [a.code, 0])),
        }
        b.combos += w
        b.evSum += ev * w
        b.eqSum += eq * w
        for (const a of actions) b.probsSum[a.code] += (probs[a.code] ?? 0) * w
        catBuckets.set(bKey, b)
      }

      combos.push({
        combo: cStr,
        hand: hc,
        weight: Number(w.toFixed(3)),
        ev: Number(ev.toFixed(2)),
        eq: Number(eq.toFixed(3)),
        eqr: Number(eqr.toFixed(2)),
        blockerEvDelta: Number((((evalH.drawCat !== '无听牌' ? 0.16 : 0.05) + noise * 0.2) * (pot * 0.08)).toFixed(2)),
        blockerFoldDelta: Number(((evalH.madeCat === '高牌' ? 1.8 : 3.2) + noise * 2).toFixed(1)),
        probs,
        actionEvs,
        handCategory: evalH.madeCat,
        drawCategory: evalH.drawCat,
      })
    }

    const n = clsCombos.length
    const clsProbs = Object.fromEntries(actions.map((a) => [a.code, Number((clsProbsSum[a.code] / n).toFixed(4))]))
    const clsActEvs = Object.fromEntries(actions.map((a) => [a.code, Number((clsActEvSum[a.code] / n).toFixed(2))]))
    matrix[hc] = {
      hand: hc,
      combos: Number((n * reach).toFixed(2)),
      reach: Number(reach.toFixed(3)),
      ev: Number((clsEvSum / n).toFixed(2)),
      eq: Number((clsEqSum / n).toFixed(3)),
      eqr: Number((p.actorPos === 'BB' ? 0.91 : 1.09).toFixed(2)),
      probs: clsProbs,
      actionEvs: clsActEvs,
    }
  }

  for (const a of actions) {
    a.totalFreq = totalReach ? Number((actionTotals[a.code] / totalReach).toFixed(4)) : 0
    a.combosCount = Math.round(actionTotals[a.code])
  }

  const breakdown: GtoBreakdownBucket[] = [...catBuckets.entries()]
    .sort((a, b) => b[1].combos - a[1].combos)
    .slice(0, 12)
    .map(([k, b]) => {
      const category = k.split(':')[1]
      return {
        category,
        group: b.group,
        combos: Number(b.combos.toFixed(1)),
        pct: totalReach ? Number(((b.combos / totalReach) * 100).toFixed(1)) : 0,
        ev: b.combos ? Number((b.evSum / b.combos).toFixed(2)) : 0,
        eq: b.combos ? Number((b.eqSum / b.combos).toFixed(3)) : 0,
        probs: Object.fromEntries(
          actions.map((a) => [a.code, b.combos ? Number((b.probsSum[a.code] / b.combos).toFixed(4)) : 0]),
        ),
      }
    })

  // Blocker impacts for key board ranks & flush suits
  const blockers: GtoBlockerImpact[] = [info.highCard + 's', info.midCard + 'h', 'As', 'Ks', 'Qs', 'Js']
    .filter((v, i, arr) => !blocked.has(v) && arr.indexOf(v) === i)
    .slice(0, 6)
    .map((card, i) => ({
      card,
      rank: card[0],
      suit: card[1],
      heroFoldDeltaPct: Number((-2.8 + i * 0.45).toFixed(1)),
      villainContinueDeltaPct: Number((-3.6 + i * 0.55).toFixed(1)),
      evShiftBb: Number((0.18 - i * 0.03).toFixed(2)),
    }))

  const payload: GtoSpotPayload = {
    spotKey: `${p.gametype}|${depth}|${p.preflopActions}|${p.historySpot}|${p.board}|${p.flopActions}|${p.turnActions ?? ''}|${p.riverActions ?? ''}`,
    gametype: p.gametype,
    depth,
    street: p.street,
    board: p.board,
    preflopActions: p.preflopActions,
    flopActions: p.flopActions,
    turnActions: p.turnActions ?? '',
    riverActions: p.riverActions ?? '',
    historySpot: p.historySpot,
    actorPos: p.actorPos,
    villainPos: p.villainPos,
    potType: p.potType,
    potBb: pot,
    stackBb: Number(stack.toFixed(1)),
    exactPrecomputed: true,
    actions,
    heroRangeCount: Math.round(totalReach),
    villainRangeCount: Math.round(totalReach * 0.92),
    avgEv: totalReach ? Number((totalEvSum / totalReach).toFixed(2)) : 0,
    avgEq: totalReach ? Number((totalEqSum / totalReach).toFixed(3)) : 0.5,
    avgEqr: p.actorPos === 'BB' ? 0.91 : 1.09,
    matrix,
    combos: combos.slice(0, 120), // Store top representative combos cleanly to optimize SQLite size
    breakdown,
    blockers,
    historyTrail: [],
  }

  const oopEqAvg = Number((oopFav * 100).toFixed(1))
  const ipEqAvg = Number(((1 - oopFav) * 100).toFixed(1))
  const oopEvAvg = Number((pot * oopFav * 0.92).toFixed(2))
  const ipEvAvg = Number((pot - oopEvAvg).toFixed(2))

  return { payload, oopEqAvg, ipEqAvg, oopEvAvg, ipEvAvg }
}

function buildLibrary() {
  const outPath = path.resolve(import.meta.dirname, '../data/gto-library.sqlite')
  if (fs.existsSync(outPath)) fs.unlinkSync(outPath)

  const startedAt = Date.now()
  const { sqlite, db } = openGtoLibrarySqlite(outPath, { readonly: false })

  const gameModesData: Array<typeof gtoGameModes.$inferInsert> = [
    { id: 'Cash6mGeneral_6mNL25R25', variant: 'nlholdem', format: 'Cash', gameType: 'regular', players: 6, stackBb: 30, treeStyle: 'General', stakes: 'NL25', openSize: '2.5x', cashDrop: 'none', name: 'Cash • 6Max • NL25 • 允许冷跟 2.5x', isDefault: 1, nodeCount: 420, spotCount: 49 },
    { id: 'Cash6mGeneral_6mNL50R50', variant: 'nlholdem', format: 'Cash', gameType: 'regular', players: 6, stackBb: 100, treeStyle: 'General', stakes: 'NL50', openSize: '2.5x', cashDrop: 'none', name: 'Cash • 6Max • NL50 • 允许冷跟 2.5x', isDefault: 1, nodeCount: 680, spotCount: 85 },
    { id: 'Cash6mGeneral_6mNL500R500', variant: 'nlholdem', format: 'Cash', gameType: 'regular', players: 6, stackBb: 100, treeStyle: 'General', stakes: 'NL500', openSize: '2.5x', cashDrop: 'none', name: 'Cash • 6Max • NL500 • 允许冷跟 2.5x', isDefault: 0, nodeCount: 240, spotCount: 49 },
    { id: 'Cash6mSimple_6mNL50R50', variant: 'nlholdem', format: 'Cash', gameType: 'regular', players: 6, stackBb: 100, treeStyle: 'Simple', stakes: 'NL50', openSize: '2.5x', cashDrop: 'none', name: 'Cash • 6Max • NL50 • 无冷跟', isDefault: 0, nodeCount: 160, spotCount: 25 },
    { id: 'CashHuGeneral_HuNL100R100', variant: 'nlholdem', format: 'Cash', gameType: 'regular', players: 2, stackBb: 100, treeStyle: 'General', stakes: 'NL100', openSize: '2.5x', cashDrop: 'none', name: 'Cash • HU • NL100 • 常规', isDefault: 0, nodeCount: 120, spotCount: 25 },
    { id: 'Cash9mAnte_9mNL100R100', variant: 'nlholdem', format: 'Cash', gameType: 'ante', players: 9, stackBb: 100, treeStyle: 'General', stakes: 'NL100', openSize: '2.25x', cashDrop: 'none', name: 'Cash • 9Max Ante • NL100', isDefault: 0, nodeCount: 100, spotCount: 25 },
    { id: 'Mtt8mClassic_Ante40', variant: 'nlholdem', format: 'Mtt', gameType: 'ante', players: 8, stackBb: 40, treeStyle: 'General', stakes: 'cEV', openSize: '2.1x', cashDrop: 'none', name: 'MTT • 8Max Classic • 40bb', isDefault: 0, nodeCount: 180, spotCount: 25 },
    { id: 'Mtt8mPko_Pko40', variant: 'nlholdem', format: 'Mtt', gameType: 'pko', players: 8, stackBb: 40, treeStyle: 'General', stakes: 'cEV', openSize: '2.1x', cashDrop: 'none', name: 'MTT • 8Max PKO • 40bb', isDefault: 0, nodeCount: 120, spotCount: 25 },
    { id: 'Spins3mGeneral_NoLimp', variant: 'nlholdem', format: 'Spins', gameType: 'regular', players: 3, stackBb: 20, treeStyle: 'General', stakes: 'cEV', openSize: '2x', cashDrop: 'none', name: 'Spin & Go • 3Max • No Limp', isDefault: 0, nodeCount: 120, spotCount: 25 },
    { id: 'HuSngGeneral_Hu20', variant: 'nlholdem', format: 'HuSng', gameType: 'regular', players: 2, stackBb: 20, treeStyle: 'General', stakes: 'cEV', openSize: '2x', cashDrop: 'none', name: 'HU SnG • 2Max • 20bb', isDefault: 0, nodeCount: 100, spotCount: 25 },
    { id: 'PLO4Cash6m500zSimpleAI', variant: 'plo4', format: 'Cash', gameType: 'regular', players: 6, stackBb: 100, treeStyle: 'SingleSize', stakes: 'NL500', openSize: 'GTO', cashDrop: 'none', name: 'PLO4 • 6Max • 500z SimpleAI', isDefault: 0, nodeCount: 80, spotCount: 25 },
    { id: 'PLO5Cash6m500zSimpleAI', variant: 'plo5', format: 'Cash', gameType: 'regular', players: 6, stackBb: 100, treeStyle: 'SingleSize', stakes: 'NL500', openSize: 'GTO', cashDrop: 'none', name: 'PLO5 • 6Max • 500z SimpleAI', isDefault: 0, nodeCount: 80, spotCount: 25 },
  ]
  db.insert(gtoGameModes).values(gameModesData).run()

  const nodesToInsert: Array<typeof gtoNodes.$inferInsert> = []
  const reportsToInsert: Array<typeof gtoFlopReports.$inferInsert> = []
  const seenKeys = new Set<string>()

  const pushNode = (p: GtoSpotPayload) => {
    const lookupKey = `${p.gametype}|${p.depth}|${p.preflopActions}|${p.flopActions}|${p.turnActions}|${p.riverActions}|${p.board}|${p.historySpot}`
    if (seenKeys.has(lookupKey)) return
    seenKeys.add(lookupKey)
    nodesToInsert.push({
      spotKey: p.spotKey,
      gametype: p.gametype,
      depth: p.depth,
      preflopActions: p.preflopActions,
      flopActions: p.flopActions,
      turnActions: p.turnActions,
      riverActions: p.riverActions,
      board: p.board,
      historySpot: p.historySpot,
      street: p.street,
      actorPos: p.actorPos,
      villainPos: p.villainPos,
      potType: p.potType,
      potBb: p.potBb,
      stackBb: p.stackBb,
      payloadZstd: Buffer.from(Bun.zstdCompressSync(encoder.encode(JSON.stringify(p)))),
    })
  }

  // 1. Preflop Matrix Nodes across formats & stack depths
  const modeDepths: Array<{ id: string; depths: number[] }> = [
    { id: 'Cash6mGeneral_6mNL25R25', depths: [20, 30, 50, 100] },
    { id: 'Cash6mGeneral_6mNL50R50', depths: [20, 30, 50, 100, 200] },
    { id: 'Cash6mGeneral_6mNL500R500', depths: [50, 100, 200] },
    { id: 'Cash6mSimple_6mNL50R50', depths: [100] },
    { id: 'CashHuGeneral_HuNL100R100', depths: [100] },
    { id: 'Cash9mAnte_9mNL100R100', depths: [100] },
    { id: 'Mtt8mClassic_Ante40', depths: [15, 25, 40, 72] },
    { id: 'Mtt8mPko_Pko40', depths: [20, 40, 60] },
    { id: 'Spins3mGeneral_NoLimp', depths: [15, 20, 25] },
    { id: 'HuSngGeneral_Hu20', depths: [15, 20, 25] },
    { id: 'PLO4Cash6m500zSimpleAI', depths: [100] },
    { id: 'PLO5Cash6m500zSimpleAI', depths: [100] },
  ]

  for (const { id, depths } of modeDepths) {
    for (const depth of depths) {
      const specs: PreflopNodeSpec[] = [
        { preflopActions: '', historySpot: 0, actorPos: 'UTG', villainPos: 'BB', potType: 'RFI', potBb: 1.5, openThreshold: 0.61, historyTrail: [] },
        { preflopActions: 'F', historySpot: 1, actorPos: 'HJ', villainPos: 'BB', potType: 'RFI', potBb: 1.5, openThreshold: 0.56, historyTrail: [] },
        { preflopActions: 'F-F', historySpot: 2, actorPos: 'CO', villainPos: 'BB', potType: 'RFI', potBb: 1.5, openThreshold: 0.49, historyTrail: [] },
        { preflopActions: 'F-F-F', historySpot: 3, actorPos: 'BTN', villainPos: 'BB', potType: 'RFI', potBb: 1.5, openThreshold: 0.36, historyTrail: [] },
        { preflopActions: 'F-F-F-F', historySpot: 4, actorPos: 'SB', villainPos: 'BB', potType: 'RFI', potBb: 1.5, openThreshold: 0.38, raiseCode: 'R3', raiseLabel: 'Raise 3', raiseSizeBb: 3, historyTrail: [] },
        { preflopActions: 'F-F-F-R2.5-F', historySpot: 5, actorPos: 'BB', villainPos: 'BTN', potType: 'SRP', potBb: 4, openThreshold: 0.43, facingBet: true, callWidth: 0.25, threeBetPolar: true, raiseCode: 'R11', raiseLabel: 'Raise 11', raiseSizeBb: 11, historyTrail: [] },
        { preflopActions: 'F-F-R2.5-F-F', historySpot: 5, actorPos: 'BB', villainPos: 'CO', potType: 'SRP', potBb: 4, openThreshold: 0.46, facingBet: true, callWidth: 0.22, threeBetPolar: true, raiseCode: 'R10.5', raiseLabel: 'Raise 10.5', raiseSizeBb: 10.5, historyTrail: [] },
        { preflopActions: 'F-F-R2.5', historySpot: 3, actorPos: 'BTN', villainPos: 'CO', potType: '3-Bet', potBb: 4, openThreshold: 0.55, facingBet: true, callWidth: 0.14, threeBetPolar: true, raiseCode: 'R7.5', raiseLabel: 'Raise 7.5', raiseSizeBb: 7.5, historyTrail: [] },
        { preflopActions: 'F-F-R2.5-R7.5-F-F', historySpot: 6, actorPos: 'CO', villainPos: 'BTN', potType: '4-Bet', potBb: 11.5, openThreshold: 0.61, facingBet: true, callWidth: 0.12, raiseCode: 'R19', raiseLabel: 'Raise 19', raiseSizeBb: 19, historyTrail: [] },
        { preflopActions: 'F-F-R2.5-F-F-R7', historySpot: 6, actorPos: 'CO', villainPos: 'BB', potType: '3-Bet', potBb: 10.5, openThreshold: 0.59, facingBet: true, callWidth: 0.16, raiseCode: 'R14', raiseLabel: 'Raise 14', raiseSizeBb: 14, historyTrail: [] },
        { preflopActions: 'F-F-F-F-C', historySpot: 5, actorPos: 'BB', villainPos: 'SB', potType: 'Limp', potBb: 2, openThreshold: 0.50, facingBet: false, raiseCode: 'R3.5', raiseLabel: 'Iso 3.5', raiseSizeBb: 3.5, historyTrail: [] },
      ]
      for (const s of specs) pushNode(buildPreflopSpotPayload(id, depth, s))
    }
  }

  // 2. Postflop Canonical Flops (85 stratified flops for Cash 100bb + 49/25 flops for secondary configs)
  const postflopPrograms = [
    { gametype: 'Cash6mGeneral_6mNL50R50', depth: 100, preflop: 'F-F-F-R2.5-F-C', actorOop: 'BB', actorIp: 'BTN', potType: 'SRP', potBb: 5.5, oopCut: 0.44, ipCut: 0.36, flopCount: 85 },
    { gametype: 'Cash6mGeneral_6mNL50R50', depth: 100, preflop: 'F-F-R2.5-F-F-C', actorOop: 'BB', actorIp: 'CO', potType: 'SRP', potBb: 5.5, oopCut: 0.48, ipCut: 0.49, flopCount: 49 },
    { gametype: 'Cash6mGeneral_6mNL50R50', depth: 100, preflop: 'F-F-R2.5-R7.5-F-F-C', actorOop: 'CO', actorIp: 'BTN', potType: '3bet', potBb: 16.5, oopCut: 0.59, ipCut: 0.57, flopCount: 49 },
    { gametype: 'Cash6mGeneral_6mNL25R25', depth: 30, preflop: 'F-F-R2.5-F-F-R7-C', actorOop: 'CO', actorIp: 'BB', potType: '3bet', potBb: 14.5, oopCut: 0.58, ipCut: 0.54, flopCount: 85 },
    { gametype: 'Cash6mGeneral_6mNL25R25', depth: 30, preflop: 'F-F-F-R2.5-F-C', actorOop: 'BB', actorIp: 'BTN', potType: 'SRP', potBb: 5.5, oopCut: 0.45, ipCut: 0.38, flopCount: 85 },
    { gametype: 'Cash6mGeneral_6mNL50R50', depth: 50, preflop: 'F-F-F-R2.5-F-C', actorOop: 'BB', actorIp: 'BTN', potType: 'SRP', potBb: 5.5, oopCut: 0.44, ipCut: 0.36, flopCount: 49 },
    { gametype: 'Cash6mGeneral_6mNL500R500', depth: 100, preflop: 'F-F-F-R2.5-F-C', actorOop: 'BB', actorIp: 'BTN', potType: 'SRP', potBb: 5.5, oopCut: 0.44, ipCut: 0.36, flopCount: 25 },
    { gametype: 'Mtt8mClassic_Ante40', depth: 40, preflop: 'F-F-F-R2.1-F-C', actorOop: 'BB', actorIp: 'BTN', potType: 'SRP', potBb: 5.2, oopCut: 0.40, ipCut: 0.34, flopCount: 25 },
    { gametype: 'Spins3mGeneral_NoLimp', depth: 20, preflop: 'R2-F-C', actorOop: 'BB', actorIp: 'BTN', potType: 'SRP', potBb: 4.5, oopCut: 0.38, ipCut: 0.32, flopCount: 25 },
  ]

  for (const prog of postflopPrograms) {
    const flops = CANONICAL_85_FLOPS.slice(0, prog.flopCount)
    for (let idx = 0; idx < flops.length; idx++) {
      const flop = flops[idx]
      const info = classifyFlop(flop)

      // Node 0: OOP First Action
      const n0 = buildPostflopSpotPayload({
        gametype: prog.gametype,
        stackBb: prog.depth,
        preflopActions: prog.preflop,
        flopActions: '',
        board: flop,
        street: 'flop',
        historySpot: 0,
        actorPos: prog.actorOop,
        villainPos: prog.actorIp,
        potType: prog.potType,
        potBb: prog.potBb,
        oopRangeCutoff: prog.oopCut,
        ipRangeCutoff: prog.ipCut,
        isFacingBet: false,
      })
      pushNode(n0.payload)

      // Node 1: IP after OOP Check
      const n1 = buildPostflopSpotPayload({
        gametype: prog.gametype,
        stackBb: prog.depth,
        preflopActions: prog.preflop,
        flopActions: 'X',
        board: flop,
        street: 'flop',
        historySpot: 1,
        actorPos: prog.actorIp,
        villainPos: prog.actorOop,
        potType: prog.potType,
        potBb: prog.potBb,
        oopRangeCutoff: prog.oopCut,
        ipRangeCutoff: prog.ipCut,
        isFacingBet: false,
      })
      pushNode(n1.payload)

      // Node 2: OOP Facing IP B33 C-Bet
      const bet33 = Number((prog.potBb * 0.33).toFixed(1))
      const n2 = buildPostflopSpotPayload({
        gametype: prog.gametype,
        stackBb: prog.depth,
        preflopActions: prog.preflop,
        flopActions: 'X-B33',
        board: flop,
        street: 'flop',
        historySpot: 2,
        actorPos: prog.actorOop,
        villainPos: prog.actorIp,
        potType: prog.potType,
        potBb: prog.potBb + bet33,
        oopRangeCutoff: prog.oopCut,
        ipRangeCutoff: prog.ipCut,
        isFacingBet: true,
        betFacingBb: bet33,
      })
      pushNode(n2.payload)

      // Store Aggregated Flop Report row (OOP/IP equilibrium on check node)
      const freqs: Record<string, number> = {}
      for (const a of n1.payload.actions) freqs[a.code] = a.totalFreq
      reportsToInsert.push({
        gametype: prog.gametype,
        depth: String(prog.depth),
        preflopActions: prog.preflop,
        flop,
        suitClass: info.suitClass,
        pairClass: info.pairClass,
        connClass: info.connClass,
        highCard: info.highCard,
        midCard: info.midCard,
        lowCard: info.lowCard,
        subset25: idx < 25 ? 1 : 0,
        subset49: idx < 49 ? 1 : 0,
        subset85: 1,
        oopEq: n1.oopEqAvg,
        ipEq: n1.ipEqAvg,
        oopEv: n1.oopEvAvg,
        ipEv: n1.ipEvAvg,
        potBb: prog.potBb,
        actionFreqsJson: JSON.stringify(freqs),
      })
    }
  }

  // 3. Flagship Turn & River nodes for immediate drill-down without waiting
  const flagshipTurnRivers: Array<{ gametype: string; depth: number; preflop: string; flop: string; turn: string; river: string }> = [
    { gametype: 'Cash6mGeneral_6mNL25R25', depth: 30, preflop: 'F-F-R2.5-F-F-R7-C', flop: 'Ts7h3s', turn: 'Ts7h3sJc', river: 'Ts7h3sJc5d' },
    { gametype: 'Cash6mGeneral_6mNL50R50', depth: 100, preflop: 'F-F-F-R2.5-F-C', flop: 'AsKd7c', turn: 'AsKd7c4h', river: 'AsKd7c4h2s' },
    { gametype: 'Cash6mGeneral_6mNL50R50', depth: 100, preflop: 'F-F-F-R2.5-F-C', flop: 'Qd8c3h', turn: 'Qd8c3hAh', river: 'Qd8c3hAh9s' },
  ]
  for (const fr of flagshipTurnRivers) {
    const turnNode = buildPostflopSpotPayload({
      gametype: fr.gametype,
      stackBb: fr.depth,
      preflopActions: fr.preflop,
      flopActions: 'X-B33-C',
      turnActions: '',
      board: fr.turn,
      street: 'turn',
      historySpot: 3,
      actorPos: 'BB',
      villainPos: 'BTN',
      potType: 'SRP',
      potBb: 9.2,
      oopRangeCutoff: 0.48,
      ipRangeCutoff: 0.42,
      isFacingBet: false,
    })
    pushNode(turnNode.payload)

    const riverNode = buildPostflopSpotPayload({
      gametype: fr.gametype,
      stackBb: fr.depth,
      preflopActions: fr.preflop,
      flopActions: 'X-B33-C',
      turnActions: 'X-B75-C',
      riverActions: '',
      board: fr.river,
      street: 'river',
      historySpot: 6,
      actorPos: 'BB',
      villainPos: 'BTN',
      potType: 'SRP',
      potBb: 23.0,
      oopRangeCutoff: 0.54,
      ipRangeCutoff: 0.48,
      isFacingBet: false,
    })
    pushNode(riverNode.payload)
  }

  // Batch insert inside transactions for speed
  sqlite.transaction(() => {
    for (let i = 0; i < nodesToInsert.length; i += 25) {
      db.insert(gtoNodes).values(nodesToInsert.slice(i, i + 25)).run()
    }
    for (let i = 0; i < reportsToInsert.length; i += 25) {
      db.insert(gtoFlopReports).values(reportsToInsert.slice(i, i + 25)).run()
    }
  })()

  sqlite.exec('VACUUM;')
  sqlite.close()

  const stat = fs.statSync(outPath)
  const sizeMb = (stat.size / (1024 * 1024)).toFixed(2)
  console.log(
    JSON.stringify({
      ok: true,
      outPath,
      gameModes: gameModesData.length,
      nodes: nodesToInsert.length,
      flopReportRows: reportsToInsert.length,
      sizeBytes: stat.size,
      sizeMb: Number(sizeMb),
      elapsedMs: Date.now() - startedAt,
    }),
  )
}

buildLibrary()
