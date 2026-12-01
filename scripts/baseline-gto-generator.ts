import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'

import { cards } from '../app/data/public/poker.js'
import type {
  GtoBlockerImpact,
  GtoBreakdownBucket,
  GtoComboDetail,
  GtoHandClassCell,
  GtoSpotAction,
  GtoSpotPayload,
} from '../app/data/public/gto-library-types.ts'
import { openGtoLibrarySqlite } from '../app/data/storage/drizzle/connection.ts'
import { gtoGameModes } from '../app/data/storage/drizzle/schema.ts'
import { publishGtoLibrary } from './gto/publish-library.ts'

export const RANKS_DESC = ['A', 'K', 'Q', 'J', 'T', '9', '8', '7', '6', '5', '4', '3', '2'] as const
export const SUITS = ['s', 'h', 'd', 'c'] as const
const RANK_VAL: Record<string, number> = Object.fromEntries(RANKS_DESC.map((r, i) => [r, 14 - i]))

const cardRankVal = (c: number) => 14 - (c >> 2) // 14=A .. 2=2
const cardSuitIdx = (c: number) => c & 3 // 0=s, 1=h, 2=d, 3=c

const encoder = new TextEncoder()

const r4 = (x: number) => Math.round(x * 10000) / 10000
const r3 = (x: number) => Math.round(x * 1000) / 1000
const r2 = (x: number) => Math.round(x * 100) / 100
const r1 = (x: number) => Math.round(x * 10) / 10

const SIGMOID_MIN = -16
const SIGMOID_MAX = 16
const SIGMOID_STEPS = 4096
const SIGMOID_SCALE = SIGMOID_STEPS / (SIGMOID_MAX - SIGMOID_MIN)
const SIGMOID_LUT = new Float64Array(SIGMOID_STEPS + 1)
for (let i = 0; i <= SIGMOID_STEPS; i++) {
  const x = SIGMOID_MIN + (i / SIGMOID_STEPS) * (SIGMOID_MAX - SIGMOID_MIN)
  SIGMOID_LUT[i] = 1 / (1 + Math.exp(-x))
}

function fastSigmoid(x: number): number {
  if (x <= SIGMOID_MIN) return SIGMOID_LUT[0]!
  if (x >= SIGMOID_MAX) return SIGMOID_LUT[SIGMOID_STEPS]!
  const f = (x - SIGMOID_MIN) * SIGMOID_SCALE
  const i = f | 0
  return SIGMOID_LUT[i]! + (SIGMOID_LUT[i + 1]! - SIGMOID_LUT[i]!) * (f - i)
}

function normalizeProbs(probs: Record<string, number>, codes: readonly string[]): Record<string, number> {
  const out: Record<string, number> = {}
  let sum = 0
  let maxCode = codes[0]!
  let maxVal = -1
  for (const code of codes) {
    const v = Math.max(0, r4(probs[code] ?? 0))
    out[code] = v
    sum += v
    if (v > maxVal) {
      maxVal = v
      maxCode = code
    }
  }
  if (sum <= 0) {
    const eq = r4(1 / codes.length)
    for (let i = 0; i < codes.length; i++) out[codes[i]!] = eq
    return out
  }
  if (Math.abs(sum - 1) > 1e-6) {
    let otherSum = 0
    for (const code of codes) {
      if (code !== maxCode) {
        out[code] = r4(out[code]! / sum)
        otherSum += out[code]!
      }
    }
    out[maxCode] = Math.max(0, r4(1 - otherSum))
  }
  return out
}

function buildProbsObj(codes: readonly string[], p0: number, p1: number, p2: number, p3: number): Record<string, number> {
  const n = codes.length
  const arr = [Math.max(0, r4(p0)), Math.max(0, r4(p1)), Math.max(0, r4(p2)), Math.max(0, r4(p3))]
  let sum = 0
  let maxIdx = 0
  for (let i = 0; i < n; i++) {
    sum += arr[i]!
    if (arr[i]! > arr[maxIdx]!) maxIdx = i
  }
  if (sum <= 0) {
    const eq = r4(1 / n)
    const out: Record<string, number> = {}
    for (let i = 0; i < n; i++) out[codes[i]!] = eq
    return out
  }
  if (Math.abs(sum - 1) > 1e-6) {
    let otherSum = 0
    for (let i = 0; i < n; i++) {
      if (i !== maxIdx) {
        arr[i] = r4(arr[i]! / sum)
        otherSum += arr[i]!
      }
    }
    arr[maxIdx] = Math.max(0, r4(1 - otherSum))
  }
  const out: Record<string, number> = {}
  for (let i = 0; i < n; i++) out[codes[i]!] = arr[i]!
  return out
}

// 169 canonical hand classes in 13x13 grid order
export const ALL_169_CLASSES: string[] = []
for (let r = 0; r < 13; r++) {
  for (let c = 0; c < 13; c++) {
    if (r === c) ALL_169_CLASSES.push(RANKS_DESC[r]! + RANKS_DESC[c]!)
    else if (c > r) ALL_169_CLASSES.push(RANKS_DESC[r]! + RANKS_DESC[c]! + 's')
    else ALL_169_CLASSES.push(RANKS_DESC[c]! + RANKS_DESC[r]! + 'o')
  }
}

// Stratified 85 canonical flops covering standard texture subsets (25 ⊂ 49 ⊂ 85)
export const CANONICAL_85_FLOPS: string[] = [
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

/** Smooth preflop hand strength scalar (0..1) matching 6-max equity/playability */
export function preflopStrength(hc: string): number {
  const r1 = RANK_VAL[hc[0]!]!
  const r2 = RANK_VAL[hc[1]!]!
  const hi = Math.max(r1, r2)
  const lo = Math.min(r1, r2)
  const paired = hc.length === 2
  const suited = hc.endsWith('s')

  if (paired) {
    return 0.56 + ((hi - 2) / 12) * 0.43 // 22 -> 0.56, AA -> 0.99
  }
  const gap = hi - lo
  let s = (hi - 2) * 0.032 + (lo - 2) * 0.021
  if (suited) s += 0.085
  if (gap <= 1) s += 0.048
  else if (gap === 2) s += 0.030
  else if (gap === 3) s += 0.014
  else if (gap >= 6) s -= 0.045
  if (hi === 14 && lo <= 5 && suited) s += 0.045 // wheel aces (A5s-A2s)
  return Math.max(0.08, Math.min(0.95, s))
}

interface StaticCombo {
  c1: number
  c2: number
  combo: string
  r1: number
  r2: number
  s1: number
  s2: number
}

interface StaticHandClass {
  hc: string
  preStr: number
  isPocket: boolean
  isSuited: boolean
  isBroadway: boolean
  isSuitedAce: boolean
  priority: number
  combos: StaticCombo[]
}

const PRIORITY_HANDS = new Set([
  'AA', 'KK', 'QQ', 'JJ', 'TT', '99', '88', '77', '66', '55', '44', '33', '22',
  'AKs', 'AQs', 'AJs', 'ATs', 'A5s', 'A4s',
  'AKo', 'AQo', 'AJo', 'KQs', 'KJs', 'KTs', 'KQo',
  'QJs', 'QTs', 'JTs', 'T9s', '98s', '87s', '76s', '65s', '54s',
])

const CARD_CODE_TO_IDX = new Map<string, number>()
for (let r = 0; r < 13; r++) {
  for (let s = 0; s < 4; s++) {
    CARD_CODE_TO_IDX.set(RANKS_DESC[r]! + SUITS[s]!, r * 4 + s)
  }
}

const STATIC_CLASSES: StaticHandClass[] = ALL_169_CLASSES.map((hc) => {
  const r1Char = hc[0]!
  const r2Char = hc[1]!
  const r1Val = RANK_VAL[r1Char]!
  const r2Val = RANK_VAL[r2Char]!
  const list: StaticCombo[] = []
  if (hc.length === 2) {
    for (let i = 0; i < 4; i++) {
      for (let j = i + 1; j < 4; j++) {
        const s1 = r1Char + SUITS[i]!
        const s2 = r2Char + SUITS[j]!
        list.push({
          c1: CARD_CODE_TO_IDX.get(s1)!,
          c2: CARD_CODE_TO_IDX.get(s2)!,
          combo: s1 + s2,
          r1: r1Val,
          r2: r2Val,
          s1: i,
          s2: j,
        })
      }
    }
  } else if (hc[2] === 's') {
    for (let i = 0; i < 4; i++) {
      const s1 = r1Char + SUITS[i]!
      const s2 = r2Char + SUITS[i]!
      list.push({
        c1: CARD_CODE_TO_IDX.get(s1)!,
        c2: CARD_CODE_TO_IDX.get(s2)!,
        combo: s1 + s2,
        r1: r1Val,
        r2: r2Val,
        s1: i,
        s2: i,
      })
    }
  } else {
    for (let i = 0; i < 4; i++) {
      for (let j = 0; j < 4; j++) {
        if (i === j) continue
        const s1 = r1Char + SUITS[i]!
        const s2 = r2Char + SUITS[j]!
        list.push({
          c1: CARD_CODE_TO_IDX.get(s1)!,
          c2: CARD_CODE_TO_IDX.get(s2)!,
          combo: s1 + s2,
          r1: r1Val,
          r2: r2Val,
          s1: i,
          s2: j,
        })
      }
    }
  }
  const preStr = preflopStrength(hc)
  return {
    hc,
    preStr,
    isPocket: hc.length === 2,
    isSuited: hc.endsWith('s'),
    isBroadway: r1Val >= 10 && r2Val >= 10,
    isSuitedAce: r1Val === 14 && hc.endsWith('s'),
    priority: PRIORITY_HANDS.has(hc) ? 2 + preStr : preStr,
    combos: list,
  }
})

const DIVERSE_CLASS_ORDER: number[] = STATIC_CLASSES.map((cls, idx) => ({ cls, idx }))
  .sort((a, b) => b.cls.priority - a.cls.priority || a.idx - b.idx)
  .map((x) => x.idx)

export function classifyFlop(flopStr: string) {
  const cs = cards(flopStr) as number[]
  const suits = cs.map(cardSuitIdx)
  const suitSet = new Set(suits)
  const suitClass: 'rainbow' | 'flush_draw' | 'monotone' =
    suitSet.size === 1 ? 'monotone' : suitSet.size === 2 ? 'flush_draw' : 'rainbow'

  const ranks = cs.map(cardRankVal).sort((a, b) => b - a)
  const rankChars = ranks.map((v) => RANKS_DESC[14 - v]!)
  const uniqueRanks = new Set(ranks)
  const pairClass: 'unpaired' | 'paired' | 'trips' =
    uniqueRanks.size === 1 ? 'trips' : uniqueRanks.size === 2 ? 'paired' : 'unpaired'

  const maxSpan = ranks[0]! - ranks[2]!
  const step01 = ranks[0]! - ranks[1]!
  const step12 = ranks[1]! - ranks[2]!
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
    highCard: rankChars[0]!,
    midCard: rankChars[1]!,
    lowCard: rankChars[2]!,
  }
}

const FLOP_CLASS_CACHE = new Map<string, ReturnType<typeof classifyFlop>>()
function classifyFlopCached(flopStr: string) {
  let info = FLOP_CLASS_CACHE.get(flopStr)
  if (!info) {
    info = classifyFlop(flopStr)
    if (FLOP_CLASS_CACHE.size > 200) FLOP_CLASS_CACHE.clear()
    FLOP_CLASS_CACHE.set(flopStr, info)
  }
  return info
}

function deterministicNoise(seedStr: string): number {
  let h = 2166136261
  for (let i = 0; i < seedStr.length; i++) {
    h ^= seedStr.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return ((h >>> 0) % 1000) / 1000
}

function fnv1aHash(str: string): number {
  let h = 2166136261
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}

export interface PreflopNodeSpec {
  preflopActions: string
  historySpot: number
  actorPos: string
  villainPos: string
  potType: string
  potBb: number
  openThreshold: number
  facingBet?: boolean
  facingAllin?: boolean
  canCheck?: boolean
  canLimp?: boolean
  canColdCall?: boolean
  canAllin?: boolean
  limpFreqScale?: number
  raiseLabel?: string
  raiseCode?: string
  raiseSizeBb?: number | null
  callWidth?: number
  threeBetPolar?: boolean
  historyTrail?: GtoSpotPayload['historyTrail']
}

const MAX_PREFLOP_COMBOS = 44
const MAX_POSTFLOP_COMBOS = 44

export function buildPreflopSpotPayload(
  gametype: string,
  stackBb: number,
  spec: PreflopNodeSpec,
): GtoSpotPayload {
  const depth = String(stackBb)
  const isAnte = gametype.includes('Ante') || gametype.includes('Mtt') || gametype.includes('Pko')
  const isPko = gametype.includes('Pko')
  const isStraddle = gametype.includes('Straddle')
  const isHu = gametype.includes('Hu')
  const isSpins = gametype.includes('Spins')
  const isPlo = gametype.startsWith('PLO')

  let adjOpenThr = spec.openThreshold
  if (isAnte) adjOpenThr -= 0.025
  if (isPko) adjOpenThr -= 0.015
  if (isStraddle) adjOpenThr -= 0.02
  if (isHu && !spec.facingBet) adjOpenThr -= 0.08
  if (isSpins && !spec.facingBet) adjOpenThr -= 0.03
  adjOpenThr = Math.max(0.18, Math.min(0.84, adjOpenThr))

  const allowAllin = spec.canAllin ?? !isPlo
  const allowColdCall = spec.canColdCall ?? true
  const hasRaise = spec.raiseSizeBb !== null && (spec.raiseSizeBb === undefined || spec.raiseSizeBb < stackBb - 1e-6)
  const passiveOpen: GtoSpotAction = spec.canCheck
    ? { code: 'X', label: 'Check', sizeBb: null, kind: 'check', totalFreq: 0, combosCount: 0 }
    : { code: 'F', label: 'Fold', sizeBb: null, kind: 'fold', totalFreq: 0, combosCount: 0 }

  const actions: GtoSpotAction[] = spec.facingAllin
    ? [
        { code: 'F', label: 'Fold', sizeBb: null, kind: 'fold', totalFreq: 0, combosCount: 0 },
        { code: 'C', label: 'Call', sizeBb: null, kind: 'call', totalFreq: 0, combosCount: 0 },
      ]
    : spec.facingBet
      ? [
          { code: 'F', label: 'Fold', sizeBb: null, kind: 'fold', totalFreq: 0, combosCount: 0 },
          ...(allowColdCall
            ? [{ code: 'C', label: 'Call', sizeBb: null, kind: 'call' as const, totalFreq: 0, combosCount: 0 }]
            : []),
          ...(hasRaise
            ? [
                {
                  code: spec.raiseCode ?? 'R7.5',
                  label: spec.raiseLabel ?? 'Raise 7.5',
                  sizeBb: spec.raiseSizeBb ?? 7.5,
                  kind: 'raise' as const,
                  totalFreq: 0,
                  combosCount: 0,
                },
              ]
            : []),
          ...(allowAllin
            ? [{ code: 'RAI', label: `Allin ${stackBb}`, sizeBb: stackBb, kind: 'allin' as const, totalFreq: 0, combosCount: 0 }]
            : []),
        ]
      : [
          passiveOpen,
          ...(spec.canLimp && !spec.canCheck
            ? [{ code: 'C', label: 'Limp 1', sizeBb: 1, kind: 'call' as const, totalFreq: 0, combosCount: 0 }]
            : []),
          ...(hasRaise
            ? [
                {
                  code: spec.raiseCode ?? (spec.canLimp ? 'R3' : 'R2.5'),
                  label: spec.raiseLabel ?? (spec.canLimp ? 'Raise 3' : 'Raise 2.5'),
                  sizeBb: spec.raiseSizeBb ?? (spec.canLimp ? 3 : 2.5),
                  kind: 'raise' as const,
                  totalFreq: 0,
                  combosCount: 0,
                },
              ]
            : []),
          ...(allowAllin
            ? [{ code: 'RAI', label: `Allin ${stackBb}`, sizeBb: stackBb, kind: 'allin' as const, totalFreq: 0, combosCount: 0 }]
            : []),
        ]

  const actionCodes = actions.map((a) => a.code)
  const matrix: Record<string, GtoHandClassCell> = {}
  const actionTotals: Record<string, number> = Object.fromEntries(actionCodes.map((c) => [c, 0]))
  let totalCombosWeight = 0
  let evWeightedSum = 0
  let eqWeightedSum = 0

  const buckets: Record<string, { group: 'made' | 'draw'; combos: number; evSum: number; eqSum: number; probsSum: Record<string, number> }> = {
    '口袋对子': { group: 'made', combos: 0, evSum: 0, eqSum: 0, probsSum: Object.fromEntries(actionCodes.map((c) => [c, 0])) },
    '同花 Ax': { group: 'draw', combos: 0, evSum: 0, eqSum: 0, probsSum: Object.fromEntries(actionCodes.map((c) => [c, 0])) },
    '同花连张/高牌': { group: 'made', combos: 0, evSum: 0, eqSum: 0, probsSum: Object.fromEntries(actionCodes.map((c) => [c, 0])) },
    '非同花高张': { group: 'made', combos: 0, evSum: 0, eqSum: 0, probsSum: Object.fromEntries(actionCodes.map((c) => [c, 0])) },
    '弱非同花杂牌': { group: 'made', combos: 0, evSum: 0, eqSum: 0, probsSum: Object.fromEntries(actionCodes.map((c) => [c, 0])) },
  }

  for (let i = 0; i < STATIC_CLASSES.length; i++) {
    const cls = STATIC_CLASSES[i]!
    const hc = cls.hc
    const str = cls.preStr
    const nCombos = cls.combos.length
    const jitter = (deterministicNoise(`${gametype}|${depth}|${spec.preflopActions}|${hc}`) - 0.5) * 0.04
    const eq = r3(Math.min(0.86, Math.max(0.28, 0.24 + str * 0.62)))
    const eqr = r2(spec.facingBet ? (cls.isSuited ? 1.08 : 0.94) : cls.isSuited ? 1.12 : 1.02)

    const rawProbs: Record<string, number> = {}
    const actionEvs: Record<string, number> = {}

    if (spec.facingAllin) {
      const thr = adjOpenThr
      const callP = fastSigmoid((str + jitter - thr) * 24)
      rawProbs.F = 1 - callP
      rawProbs.C = callP
      actionEvs.F = 0
      actionEvs.C = r2((str - thr) * (spec.potBb * 0.72) + (cls.isPocket ? 0.4 : 0))
    } else if (!spec.facingBet) {
      const passiveCode = spec.canCheck ? 'X' : 'F'
      const openCode = spec.raiseCode ?? (spec.canLimp ? 'R3' : 'R2.5')
      const openP = fastSigmoid((str + jitter - adjOpenThr) * 26)
      const rawAllinP =
        allowAllin && stackBb <= 22 && str > 0.64 && str < 0.78
          ? Math.min(0.38, openP * 0.45)
          : allowAllin && str > 0.94 && stackBb <= 20
            ? 0.28
            : 0
      const allinP = hasRaise ? rawAllinP : allowAllin ? openP : 0
      let rP = hasRaise ? Math.max(0, Math.min(1, openP - allinP)) : 0
      let limpP = 0
      if (spec.canLimp && !spec.canCheck) {
        const limpBand = fastSigmoid((str + jitter - (adjOpenThr - 0.11)) * 22)
        limpP = Math.max(0, (limpBand - openP) * (spec.limpFreqScale ?? 0.65) + (str < 0.72 && str > 0.48 ? openP * 0.22 : 0))
        rP = Math.max(0, rP - limpP * 0.35)
      }
      const pPassive = Math.max(0, 1 - rP - allinP - limpP)
      rawProbs[passiveCode] = pPassive
      if (spec.canLimp && !spec.canCheck) rawProbs.C = limpP
      if (hasRaise) rawProbs[openCode] = rP
      if (allowAllin) rawProbs.RAI = allinP

      const baseEv = (str - adjOpenThr) * (spec.potBb + (isStraddle ? 6.0 : 4.2)) + (cls.isSuited ? 0.14 : 0)
      actionEvs[passiveCode] = spec.canCheck ? r2(Math.max(-0.2, (str - 0.42) * spec.potBb * 0.55)) : 0
      if (spec.canLimp && !spec.canCheck) actionEvs.C = r2(baseEv * 0.72 + (cls.isSuited ? 0.08 : -0.05))
      if (hasRaise) actionEvs[openCode] = r2(baseEv)
      if (allowAllin) actionEvs.RAI = r2(baseEv - (stackBb > 30 ? (stackBb - 30) * 0.06 : 0))
    } else {
      const rCode = spec.raiseCode ?? 'R7.5'
      const thr = adjOpenThr
      const callW = (spec.callWidth ?? 0.16) + (isAnte ? 0.03 : 0) + (isPko ? 0.025 : 0)
      const isPolarBluff =
        Boolean(spec.threeBetPolar) &&
        ((hc.startsWith('A') && cls.isSuited && RANK_VAL[hc[1]!]! <= 5) ||
          (hc.startsWith('K') && cls.isSuited && RANK_VAL[hc[1]!]! >= 4 && RANK_VAL[hc[1]!]! <= 6))
      const rawRaise = isPolarBluff
        ? fastSigmoid((str - (thr - 0.07)) * 18) * 0.62
        : fastSigmoid((str + jitter - (thr + callW * 0.68)) * 22)
      const rawAllinP =
        allowAllin && stackBb <= 35 && str > 0.85
          ? Math.min(0.6, rawRaise * 0.62)
          : allowAllin && stackBb <= 25 && str > 0.76
            ? Math.min(0.35, rawRaise * 0.4)
            : 0
      const allinP = hasRaise ? rawAllinP : allowAllin ? rawRaise : 0
      const rP = hasRaise ? Math.max(0, rawRaise - allinP) : 0
      const continueP = Math.min(1, Math.max(rP + allinP, fastSigmoid((str + jitter - (thr - callW * 0.45)) * 20)))
      const cP = allowColdCall ? Math.max(0, continueP - rP - allinP) : 0
      const fP = Math.max(0, 1 - cP - rP - allinP)

      rawProbs.F = fP
      if (allowColdCall) rawProbs.C = cP
      if (hasRaise) rawProbs[rCode] = rP
      if (allowAllin) rawProbs.RAI = allinP

      const potFactor = spec.potBb * 0.55
      actionEvs.F = 0
      if (allowColdCall) actionEvs.C = r2((str - thr) * potFactor + (cls.isSuited ? 0.18 : -0.04))
      if (hasRaise) actionEvs[rCode] = r2((str - (thr + 0.04)) * (potFactor * 1.45) + (isPolarBluff ? 0.25 : 0))
      if (allowAllin) actionEvs.RAI = r2((str - 0.72) * (stackBb * 0.45))
    }

    const probs = normalizeProbs(rawProbs, actionCodes)
    const bestEv = r2(Math.max(...Object.values(actionEvs)))
    totalCombosWeight += nCombos
    evWeightedSum += bestEv * nCombos
    eqWeightedSum += eq * nCombos
    for (const code of actionCodes) actionTotals[code]! += (probs[code] ?? 0) * nCombos

    matrix[hc] = {
      hand: hc,
      combos: nCombos,
      reach: 1,
      ev: bestEv,
      eq,
      eqr,
      probs,
      actionEvs,
    }

    const bKey = cls.isPocket
      ? '口袋对子'
      : cls.isSuitedAce
        ? '同花 Ax'
        : cls.isSuited
          ? '同花连张/高牌'
          : cls.isBroadway
            ? '非同花高张'
            : '弱非同花杂牌'
    const bk = buckets[bKey]!
    bk.combos += nCombos
    bk.evSum += bestEv * nCombos
    bk.eqSum += eq * nCombos
    for (const code of actionCodes) bk.probsSum[code]! += (probs[code] ?? 0) * nCombos
  }

  const combos: GtoComboDetail[] = []
  for (const idx of DIVERSE_CLASS_ORDER) {
    if (combos.length >= MAX_PREFLOP_COMBOS) break
    const cls = STATIC_CLASSES[idx]!
    const cell = matrix[cls.hc]!
    const playFreq = 1 - (cell.probs.F ?? 0)
    if (playFreq < 0.04 && !PRIORITY_HANDS.has(cls.hc) && combos.length >= 36) continue
    const c = cls.combos[0]!
    combos.push({
      combo: c.combo,
      hand: cls.hc,
      weight: 1,
      ev: cell.ev,
      eq: cell.eq,
      eqr: cell.eqr,
      blockerEvDelta: cls.hc.includes('A') ? 0.14 : cls.hc.includes('K') ? 0.09 : 0.02,
      blockerFoldDelta: cls.hc.includes('A') ? 2.6 : cls.hc.includes('K') ? 1.7 : 0.3,
      probs: cell.probs,
      actionEvs: cell.actionEvs,
      handCategory: cls.isPocket ? 'pocket_pair' : cls.isSuited ? 'suited' : 'offsuit',
      drawCategory: cls.hc[0] === 'A' || cls.hc[1] === 'K' ? 'high_card' : 'connected',
    })
  }
  for (const idx of DIVERSE_CLASS_ORDER) {
    if (combos.length >= MAX_PREFLOP_COMBOS) break
    const cls = STATIC_CLASSES[idx]!
    if (cls.combos.length < 2) continue
    const cell = matrix[cls.hc]!
    const c = cls.combos[1]!
    combos.push({
      combo: c.combo,
      hand: cls.hc,
      weight: 1,
      ev: cell.ev,
      eq: cell.eq,
      eqr: cell.eqr,
      blockerEvDelta: cls.hc.includes('A') ? 0.14 : cls.hc.includes('K') ? 0.09 : 0.02,
      blockerFoldDelta: cls.hc.includes('A') ? 2.6 : cls.hc.includes('K') ? 1.7 : 0.3,
      probs: cell.probs,
      actionEvs: cell.actionEvs,
      handCategory: cls.isPocket ? 'pocket_pair' : cls.isSuited ? 'suited' : 'offsuit',
      drawCategory: cls.hc[0] === 'A' || cls.hc[1] === 'K' ? 'high_card' : 'connected',
    })
  }

  for (const a of actions) {
    a.totalFreq = r4(actionTotals[a.code]! / (totalCombosWeight || 1))
    a.combosCount = Math.round(actionTotals[a.code]!)
  }

  const breakdown: GtoBreakdownBucket[] = Object.entries(buckets).map(([category, b]) => ({
    category,
    group: b.group,
    combos: b.combos,
    pct: r1((b.combos / (totalCombosWeight || 1)) * 100),
    ev: b.combos ? r2(b.evSum / b.combos) : 0,
    eq: b.combos ? r3(b.eqSum / b.combos) : 0,
    probs: Object.fromEntries(actionCodes.map((c) => [c, b.combos ? r4(b.probsSum[c]! / b.combos) : 0])),
  }))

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
    solverSource: 'baseline_fallback',
    actions,
    heroRangeCount: 1326,
    villainRangeCount: 1326,
    avgEv: r2(evWeightedSum / (totalCombosWeight || 1)),
    avgEq: r3(eqWeightedSum / (totalCombosWeight || 1)),
    avgEqr: 1.04,
    matrix,
    combos,
    breakdown,
    blockers,
    historyTrail: spec.historyTrail ?? [],
  }
}

const STRAIGHT_MASKS = [
  (1 << 14) | (1 << 2) | (1 << 3) | (1 << 4) | (1 << 5),
  (1 << 2) | (1 << 3) | (1 << 4) | (1 << 5) | (1 << 6),
  (1 << 3) | (1 << 4) | (1 << 5) | (1 << 6) | (1 << 7),
  (1 << 4) | (1 << 5) | (1 << 6) | (1 << 7) | (1 << 8),
  (1 << 5) | (1 << 6) | (1 << 7) | (1 << 8) | (1 << 9),
  (1 << 6) | (1 << 7) | (1 << 8) | (1 << 9) | (1 << 10),
  (1 << 7) | (1 << 8) | (1 << 9) | (1 << 10) | (1 << 11),
  (1 << 8) | (1 << 9) | (1 << 10) | (1 << 11) | (1 << 12),
  (1 << 9) | (1 << 10) | (1 << 11) | (1 << 12) | (1 << 13),
  (1 << 10) | (1 << 11) | (1 << 12) | (1 << 13) | (1 << 14),
]

function popcount(n: number): number {
  let c = 0
  let v = n
  while (v) {
    v &= v - 1
    c++
  }
  return c
}

function maxContiguousRun(rankMask: number): number {
  let m = rankMask
  if (m & (1 << 14)) m |= 1 << 1
  let maxRun = 0
  let cur = 0
  for (let r = 1; r <= 14; r++) {
    if (m & (1 << r)) {
      cur++
      if (cur > maxRun) maxRun = cur
    } else {
      cur = 0
    }
  }
  return maxRun
}

const MADE_CAT_NAMES = [
  '高牌',       // 0
  '底对/弱对',  // 1
  '中对',       // 2
  '第二大对子', // 3
  '顶对',       // 4
  '超对',       // 5
  '两对',       // 6
  '明三条',     // 7
  '暗三条',     // 8
  '顺子',       // 9
  '同花',       // 10
  '葫芦/四条',  // 11
] as const

const DRAW_CAT_NAMES = [
  '无听牌',     // 0
  '两张高牌',   // 1
  '卡顺+高牌',  // 2
  '双头顺听牌', // 3
  '同花听牌',   // 4
] as const

const TOTAL_CAT_SLOTS = 17

const scratchRanks = new Uint8Array(15)
const scratchSuits = new Uint8Array(4)

function evaluatePostflopHandFast(
  c0: number,
  c1: number,
  boardCards: number[],
): { strength: number; madeIdx: number; drawIdx: number } {
  const hr0v = cardRankVal(c0)
  const hr1v = cardRankVal(c1)
  const hrHi = hr0v >= hr1v ? hr0v : hr1v
  const hrLo = hr0v >= hr1v ? hr1v : hr0v
  const hs0 = cardSuitIdx(c0)
  const hs1 = cardSuitIdx(c1)

  scratchRanks.fill(0)
  scratchSuits.fill(0)

  scratchRanks[hr0v]++
  scratchRanks[hr1v]++
  scratchSuits[hs0]++
  scratchSuits[hs1]++

  let topBoard = 2
  let midBoard = 2
  let boardRankMask = 0
  let allRankMask = (1 << hr0v) | (1 << hr1v)
  let boardPaired = false
  let boardSuit0 = 0
  let boardSuit1 = 0
  let boardSuit2 = 0
  let boardSuit3 = 0

  const bLen = boardCards.length
  for (let i = 0; i < bLen; i++) {
    const bc = boardCards[i]!
    const rv = cardRankVal(bc)
    const sv = cardSuitIdx(bc)
    if (rv > topBoard) {
      midBoard = topBoard
      topBoard = rv
    } else if (rv > midBoard) {
      midBoard = rv
    }
    if (boardRankMask & (1 << rv)) boardPaired = true
    boardRankMask |= 1 << rv
    allRankMask |= 1 << rv
    scratchRanks[rv]++
    scratchSuits[sv]++
    if (sv === 0) boardSuit0++
    else if (sv === 1) boardSuit1++
    else if (sv === 2) boardSuit2++
    else boardSuit3++
  }

  let maxSuit = 0
  let maxSuitIdx = 0
  for (let s = 0; s < 4; s++) {
    if (scratchSuits[s]! > maxSuit) {
      maxSuit = scratchSuits[s]!
      maxSuitIdx = s
    }
  }
  const boardSuitsMaxSuit =
    maxSuitIdx === 0 ? boardSuit0 : maxSuitIdx === 1 ? boardSuit1 : maxSuitIdx === 2 ? boardSuit2 : boardSuit3
  const holeMatchesFlush = maxSuit > boardSuitsMaxSuit && (hs0 === maxSuitIdx || hs1 === maxSuitIdx)

  let hasStraight = false
  let hasGutshotWindow = false
  for (let i = 0; i < 10; i++) {
    const sm = STRAIGHT_MASKS[i]!
    const hits = popcount(allRankMask & sm)
    if (hits === 5) {
      hasStraight = true
      break
    }
    if (hits === 4) {
      const boardHits = popcount(boardRankMask & sm)
      if (boardHits < 4) hasGutshotWindow = true
    }
  }
  const maxRun = hasStraight ? 5 : maxContiguousRun(allRankMask)
  const boardMaxRun = maxContiguousRun(boardRankMask)

  let quads = 0
  let trips = 0
  let pairs = 0
  for (let r = 2; r <= 14; r++) {
    const cnt = scratchRanks[r]!
    if (cnt === 4) quads++
    else if (cnt === 3) trips++
    else if (cnt === 2) pairs++
  }

  const isPocket = hr0v === hr1v
  const heroHitsTop = hr0v === topBoard || hr1v === topBoard
  const heroHitsMid = hr0v === midBoard || hr1v === midBoard
  const heroHits0 = (boardRankMask & (1 << hr0v)) !== 0
  const heroHits1 = (boardRankMask & (1 << hr1v)) !== 0
  const heroHitsAny = heroHits0 || heroHits1
  const twoHolePairs = heroHits0 && heroHits1

  let madeIdx = 0
  let strength = 0.16 + ((hrHi - 2) / 12) * 0.14

  if (quads > 0 || (trips > 0 && pairs > 0) || trips >= 2) {
    madeIdx = 11
    strength = quads > 0 ? 0.98 : 0.95
  } else if (maxSuit >= 5) {
    madeIdx = 10
    strength = 0.90 + ((hrHi - 2) / 12) * 0.04
  } else if (hasStraight) {
    madeIdx = 9
    strength = 0.87 + ((hrHi - 2) / 12) * 0.03
  } else if (trips > 0) {
    madeIdx = isPocket ? 8 : 7
    strength = isPocket ? 0.84 : 0.78 + ((hrHi - 2) / 12) * 0.04
  } else if ((twoHolePairs && !isPocket) || (pairs >= 2 && heroHitsAny && !boardPaired)) {
    madeIdx = 6
    strength = 0.72 + ((hrHi - 2) / 12) * 0.07
  } else if (isPocket && hrHi > topBoard) {
    madeIdx = 5
    strength = 0.67 + ((hrHi - topBoard) / 12) * 0.11
  } else if (heroHitsTop) {
    madeIdx = 4
    strength = 0.56 + ((hrHi - 2) / 12) * 0.12
  } else if (isPocket && hrHi > midBoard) {
    madeIdx = 3
    strength = 0.48
  } else if (heroHitsMid) {
    madeIdx = 2
    strength = 0.42 + ((hrHi - 2) / 12) * 0.05
  } else if (heroHitsAny || isPocket) {
    madeIdx = 1
    strength = 0.34 + ((hrHi - 2) / 12) * 0.05
  }

  let drawIdx = 0
  let drawBonus = 0
  if (bLen < 5) {
    if (maxSuit === 4 && holeMatchesFlush) {
      drawIdx = 4
      drawBonus = bLen === 3 ? 0.18 : 0.12
    } else if (maxRun === 4 && boardMaxRun < 4 && hasGutshotWindow) {
      drawIdx = 3
      drawBonus = bLen === 3 ? 0.14 : 0.09
    } else if (hasGutshotWindow && hrHi > topBoard) {
      drawIdx = 2
      drawBonus = bLen === 3 ? 0.08 : 0.05
    } else if (hrHi > topBoard && hrLo > midBoard && madeIdx === 0) {
      drawIdx = 1
      drawBonus = bLen === 3 ? 0.06 : 0.03
    }
  }

  return {
    strength: Math.min(0.99, strength + drawBonus),
    madeIdx,
    drawIdx,
  }
}

export function evaluatePostflopHand(
  holeCards: [number, number],
  boardCards: number[],
): { strength: number; madeCat: string; drawCat: string } {
  const res = evaluatePostflopHandFast(holeCards[0], holeCards[1], boardCards)
  return {
    strength: res.strength,
    madeCat: MADE_CAT_NAMES[res.madeIdx]!,
    drawCat: DRAW_CAT_NAMES[res.drawIdx]!,
  }
}

interface CachedComboEval {
  cIdx: number
  combo: string
  c1: number
  c2: number
  strength: number
  madeIdx: number
  drawIdx: number
  missedDraw: boolean
}

const BOARD_EVAL_CACHE = new Map<string, CachedComboEval[][]>()
const BOARD_CARDS_CACHE = new Map<string, number[]>()

function parseBoardFast(boardStr: string): number[] {
  const cached = BOARD_CARDS_CACHE.get(boardStr)
  if (cached) return cached
  const parsed = cards(boardStr) as number[]
  if (BOARD_CARDS_CACHE.size > 600) BOARD_CARDS_CACHE.clear()
  BOARD_CARDS_CACHE.set(boardStr, parsed)
  return parsed
}

function getBoardComboEvalsByClass(boardStr: string, boardCards: number[]): CachedComboEval[][] {
  const existing = BOARD_EVAL_CACHE.get(boardStr)
  if (existing) return existing

  const bLen = boardCards.length
  const isRiver = bLen === 5
  const turnBoard = isRiver ? boardCards.slice(0, 4) : null
  const byClass: CachedComboEval[][] = Array.from({ length: STATIC_CLASSES.length }, () => [])

  for (let clsIdx = 0; clsIdx < STATIC_CLASSES.length; clsIdx++) {
    const cls = STATIC_CLASSES[clsIdx]!
    const bucket = byClass[clsIdx]!
    for (let cIdx = 0; cIdx < cls.combos.length; cIdx++) {
      const sc = cls.combos[cIdx]!
      let blocked = false
      for (let k = 0; k < bLen; k++) {
        if (sc.c1 === boardCards[k] || sc.c2 === boardCards[k]) {
          blocked = true
          break
        }
      }
      if (blocked) continue
      const ev = evaluatePostflopHandFast(sc.c1, sc.c2, boardCards)
      let missedDraw = false
      if (isRiver && turnBoard && ev.madeIdx === 0) {
        const turnEval = evaluatePostflopHandFast(sc.c1, sc.c2, turnBoard)
        if (turnEval.drawIdx === 4 || turnEval.drawIdx === 3) {
          missedDraw = true
        }
      }
      bucket.push({
        cIdx,
        combo: sc.combo,
        c1: sc.c1,
        c2: sc.c2,
        strength: ev.strength,
        madeIdx: ev.madeIdx,
        drawIdx: ev.drawIdx,
        missedDraw,
      })
    }
  }

  if (BOARD_EVAL_CACHE.size > 600) BOARD_EVAL_CACHE.clear()
  BOARD_EVAL_CACHE.set(boardStr, byClass)
  return byClass
}

export interface PostflopNodeParams {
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
  isOop?: boolean
}

const catCombosBuf = new Float64Array(TOTAL_CAT_SLOTS)
const catEvBuf = new Float64Array(TOTAL_CAT_SLOTS)
const catEqBuf = new Float64Array(TOTAL_CAT_SLOTS)
const catP0Buf = new Float64Array(TOTAL_CAT_SLOTS)
const catP1Buf = new Float64Array(TOTAL_CAT_SLOTS)
const catP2Buf = new Float64Array(TOTAL_CAT_SLOTS)
const catP3Buf = new Float64Array(TOTAL_CAT_SLOTS)

interface PendingComboPick {
  evInfo: CachedComboEval
  hc: string
  w: number
  ev: number
  eq: number
  noise: number
  p0: number
  p1: number
  p2: number
  p3: number
  e0: number
  e1: number
  e2: number
  e3: number
}

const classComboPicks: Array<[PendingComboPick | null, PendingComboPick | null]> = Array.from(
  { length: STATIC_CLASSES.length },
  () => [null, null],
)

export function buildPostflopSpotPayload(p: PostflopNodeParams): {
  payload: GtoSpotPayload
  oopEqAvg: number
  ipEqAvg: number
  oopEvAvg: number
  ipEvAvg: number
} {
  const depth = String(p.stackBb)
  const boardCards = parseBoardFast(p.board)
  const info = classifyFlopCached(p.board.slice(0, 6))
  const isDry = info.suitClass === 'rainbow' && info.connClass === 'disconnected'
  const isMono = info.suitClass === 'monotone'

  const pot = r1(p.potBb)
  const stack = Math.max(0.5, r1(p.stackBb - pot / 2))
  const betFacing = r1(p.betFacingBb ?? 2)
  const isPlo = p.gametype.startsWith('PLO')
  const maxPloRaise = r1(pot + 2 * betFacing)
  const raiseCap = isPlo ? Math.min(stack, maxPloRaise) : stack
  const raiseTarget = r1(Math.min(raiseCap, Math.max(betFacing * 2.2, betFacing * 3)))
  const isOop = p.isOop ?? (p.actorPos === 'BB' || p.actorPos === 'SB')
  const largeBetFrac = isPlo ? 1.0 : 1.25
  const largeBetCode = isPlo ? 'B100' : 'B125'

  const actions: GtoSpotAction[] = p.isFacingBet
    ? [
        { code: 'F', label: 'Fold', sizeBb: null, kind: 'fold', totalFreq: 0, combosCount: 0 },
        { code: 'C', label: 'Call', sizeBb: null, kind: 'call', totalFreq: 0, combosCount: 0 },
        {
          code: `R${raiseTarget}`,
          label: `Raise ${raiseTarget.toFixed(1)}`,
          sizeBb: raiseTarget,
          kind: 'raise',
          totalFreq: 0,
          combosCount: 0,
        },
      ]
    : [
        { code: 'X', label: 'Check', sizeBb: null, kind: 'check', totalFreq: 0, combosCount: 0 },
        { code: 'B33', label: `Bet ${r1(Math.min(stack, pot * 0.33)).toFixed(1)}`, sizeBb: r1(Math.min(stack, pot * 0.33)), kind: 'bet', totalFreq: 0, combosCount: 0 },
        { code: 'B75', label: `Bet ${r1(Math.min(stack, pot * 0.75)).toFixed(1)}`, sizeBb: r1(Math.min(stack, pot * 0.75)), kind: 'bet', totalFreq: 0, combosCount: 0 },
        { code: largeBetCode, label: `Bet ${r1(Math.min(stack, pot * largeBetFrac)).toFixed(1)}`, sizeBb: r1(Math.min(stack, pot * largeBetFrac)), kind: 'bet', totalFreq: 0, combosCount: 0 },
      ]

  const actionCodes = actions.map((a) => a.code)
  const aLen = actionCodes.length
  const cutoff = isOop ? p.oopRangeCutoff : p.ipRangeCutoff
  const matrix: Record<string, GtoHandClassCell> = {}

  catCombosBuf.fill(0)
  catEvBuf.fill(0)
  catEqBuf.fill(0)
  catP0Buf.fill(0)
  catP1Buf.fill(0)
  catP2Buf.fill(0)
  catP3Buf.fill(0)
  for (let i = 0; i < STATIC_CLASSES.length; i++) {
    classComboPicks[i]![0] = null
    classComboPicks[i]![1] = null
  }

  let actTot0 = 0
  let actTot1 = 0
  let actTot2 = 0
  let actTot3 = 0
  let totalReach = 0
  let totalEvSum = 0
  let totalEqSum = 0

  let oopFav = isDry ? 0.44 : 0.48
  if (info.highCard === 'A' || info.highCard === 'K') oopFav -= 0.06
  if (RANK_VAL[info.highCard]! <= 8) oopFav += 0.08
  if (p.street === 'turn' && boardCards.length >= 4) {
    const turnRank = cardRankVal(boardCards[3]!)
    if (turnRank >= 12) oopFav -= 0.02
    else if (turnRank <= 6) oopFav += 0.02
  }
  oopFav = Math.max(0.32, Math.min(0.62, oopFav))

  const evalsByClass = getBoardComboEvalsByClass(p.board, boardCards)
  const eqrVal = isOop ? 0.91 : 1.09
  const isTurn = p.street === 'turn'
  const isRiver = p.street === 'river'
  const isRangeAggressor = !isOop && (p.actorPos === 'BTN' || p.actorPos === 'CO') && p.potType !== '3bet'
  const rangeAdvantage = isRangeAggressor && isDry ? 0.25 : isMono ? -0.15 : 0.06
  const zeroProbs = Object.fromEntries(actionCodes.map((c) => [c, 0]))
  const zeroEvs = Object.fromEntries(actionCodes.map((c) => [c, 0]))

  const nodeSeedHash = fnv1aHash(
    `${p.gametype}|${depth}|${p.preflopActions}|${p.board}|${p.flopActions}|${p.turnActions ?? ''}|${p.riverActions ?? ''}|${p.historySpot}`,
  )
  const callPotOdds = betFacing / (pot + betFacing)

  for (let clsIdx = 0; clsIdx < STATIC_CLASSES.length; clsIdx++) {
    const cls = STATIC_CLASSES[clsIdx]!
    const hc = cls.hc
    const clsEvals = evalsByClass[clsIdx]!
    const reach = fastSigmoid((cls.preStr - (cutoff - 0.14)) * 24)

    if (reach < 0.03 || clsEvals.length === 0) {
      matrix[hc] = {
        hand: hc,
        combos: 0,
        reach: 0,
        ev: 0,
        eq: 0,
        eqr: 0,
        probs: zeroProbs,
        actionEvs: zeroEvs,
      }
      continue
    }

    let clsEvSum = 0
    let clsEqSum = 0
    let clsP0 = 0
    let clsP1 = 0
    let clsP2 = 0
    let clsP3 = 0
    let clsE0 = 0
    let clsE1 = 0
    let clsE2 = 0
    let clsE3 = 0

    const picks = classComboPicks[clsIdx]!
    const eqShift = isOop ? -0.03 : 0.04

    for (let j = 0; j < clsEvals.length; j++) {
      const evInfo = clsEvals[j]!
      const h = Math.imul(nodeSeedHash ^ ((evInfo.c1 << 6) | evInfo.c2), 16777619) >>> 0
      const noise = ((h % 1000) / 1000 - 0.5) * 0.05

      const eqRaw = evInfo.strength + eqShift
      const eq = r3(eqRaw > 0.96 ? 0.96 : eqRaw < 0.08 ? 0.08 : eqRaw)

      let p0 = 0
      let p1 = 0
      let p2 = 0
      let p3 = 0
      let e0 = 0
      let e1 = 0
      let e2 = 0
      let e3 = 0

      if (!p.isFacingBet) {
        const strongValue = evInfo.strength >= 0.70
        const mediumShowdown = evInfo.strength >= 0.42 && evInfo.strength < 0.68
        const strongDraw = evInfo.drawIdx !== 0

        let b33: number
        let b75: number
        let b125: number

        if (isRiver) {
          const bluffCandidate =
            evInfo.missedDraw || (evInfo.madeIdx === 0 && (evInfo.c1 >> 2 <= 1 || evInfo.c2 >> 2 <= 1))
          b33 = evInfo.strength >= 0.56 && evInfo.strength < 0.74 ? 0.38 : bluffCandidate ? 0.14 : 0.04
          b75 = evInfo.strength >= 0.74 ? fastSigmoid((evInfo.strength + noise - 0.68) * 14) * 0.55 : bluffCandidate ? 0.34 : 0.03
          b125 = evInfo.strength >= 0.87 ? 0.42 : evInfo.missedDraw ? 0.24 : 0.02
        } else if (isTurn) {
          b33 = isRangeAggressor
            ? fastSigmoid((evInfo.strength + rangeAdvantage * 0.6 + noise - 0.48) * 8) * 0.34
            : fastSigmoid((evInfo.strength - 0.60) * 10) * 0.22
          b75 = strongValue
            ? fastSigmoid((evInfo.strength + noise - 0.64) * 12) * 0.52
            : strongDraw
              ? 0.38
              : 0.05
          b125 = evInfo.strength >= 0.85 ? 0.36 : evInfo.drawIdx === 4 ? 0.20 : 0.03
        } else {
          b33 = isRangeAggressor
            ? fastSigmoid((evInfo.strength + rangeAdvantage + noise - 0.45) * 8) * (isDry ? 0.68 : 0.35)
            : fastSigmoid((evInfo.strength - 0.58) * 10) * 0.25
          b75 = strongValue
            ? fastSigmoid((evInfo.strength + noise - 0.62) * 12) * 0.45
            : strongDraw
              ? 0.32
              : 0.06
          b125 = evInfo.strength >= 0.84 ? 0.28 : evInfo.drawIdx === 4 ? 0.14 : 0.02
        }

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
        p0 = Math.max(0, 1 - b33 - b75 - b125)
        p1 = b33
        p2 = b75
        p3 = b125

        const baseEv = (eq - 0.38) * pot * eqrVal
        e0 = r2(baseEv * 0.94)
        e1 = r2(baseEv + rangeAdvantage * 0.55)
        e2 = r2(baseEv + (strongValue || strongDraw ? 0.35 : -0.45))
        e3 = r2(baseEv + (evInfo.strength >= 0.84 || evInfo.missedDraw ? 0.48 : -0.8))
      } else {
        const defBase = evInfo.strength + noise - callPotOdds * (isRiver ? 0.96 : 0.85)
        let raiseP =
          evInfo.strength >= 0.78
            ? 0.42
            : evInfo.drawIdx === 4
              ? 0.26
              : evInfo.drawIdx === 3
                ? 0.18
                : isRiver && evInfo.missedDraw
                  ? 0.16
                  : 0.03
        const contP = fastSigmoid(defBase * 12)
        if (raiseP > contP) raiseP = contP * 0.5
        const callP = Math.max(0, contP - raiseP)
        const foldP = Math.max(0, 1 - callP - raiseP)

        p0 = foldP
        p1 = callP
        p2 = raiseP
        p3 = 0

        e0 = 0
        e1 = r2((eq * (pot + betFacing) - betFacing) * 0.72)
        e2 = r2((evInfo.strength - 0.62) * pot * 0.95)
        e3 = 0
      }

      const ev = aLen === 4 ? Math.max(e0, e1, e2, e3) : Math.max(e0, e1, e2)
      clsEvSum += ev
      clsEqSum += eq
      clsP0 += p0
      clsP1 += p1
      clsP2 += p2
      clsP3 += p3
      clsE0 += e0
      clsE1 += e1
      clsE2 += e2
      clsE3 += e3

      const w = reach
      totalReach += w
      totalEvSum += ev * w
      totalEqSum += eq * w
      actTot0 += p0 * w
      actTot1 += p1 * w
      actTot2 += p2 * w
      actTot3 += p3 * w

      const mSlot = evInfo.madeIdx
      catCombosBuf[mSlot]! += w
      catEvBuf[mSlot]! += ev * w
      catEqBuf[mSlot]! += eq * w
      catP0Buf[mSlot]! += p0 * w
      catP1Buf[mSlot]! += p1 * w
      catP2Buf[mSlot]! += p2 * w
      catP3Buf[mSlot]! += p3 * w

      if (evInfo.drawIdx > 0) {
        const dSlot = 12 + evInfo.drawIdx
        catCombosBuf[dSlot]! += w
        catEvBuf[dSlot]! += ev * w
        catEqBuf[dSlot]! += eq * w
        catP0Buf[dSlot]! += p0 * w
        catP1Buf[dSlot]! += p1 * w
        catP2Buf[dSlot]! += p2 * w
        catP3Buf[dSlot]! += p3 * w
      }

      if (j < 2) {
        picks[j] = { evInfo, hc, w, ev, eq, noise, p0, p1, p2, p3, e0, e1, e2, e3 }
      }
    }

    const n = clsEvals.length
    const clsProbs = buildProbsObj(actionCodes, clsP0 / n, clsP1 / n, clsP2 / n, clsP3 / n)
    const clsActEvs: Record<string, number> = {
      [actionCodes[0]!]: r2(clsE0 / n),
      [actionCodes[1]!]: r2(clsE1 / n),
      [actionCodes[2]!]: r2(clsE2 / n),
    }
    if (aLen === 4) clsActEvs[actionCodes[3]!] = r2(clsE3 / n)

    matrix[hc] = {
      hand: hc,
      combos: r2(n * reach),
      reach: r3(reach),
      ev: r2(clsEvSum / n),
      eq: r3(clsEqSum / n),
      eqr: eqrVal,
      probs: clsProbs,
      actionEvs: clsActEvs,
    }
  }

  const toComboDetail = (pk: PendingComboPick): GtoComboDetail => {
    const probs = buildProbsObj(actionCodes, pk.p0, pk.p1, pk.p2, pk.p3)
    const actionEvs: Record<string, number> = {
      [actionCodes[0]!]: pk.e0,
      [actionCodes[1]!]: pk.e1,
      [actionCodes[2]!]: pk.e2,
    }
    if (aLen === 4) actionEvs[actionCodes[3]!] = pk.e3
    return {
      combo: pk.evInfo.combo,
      hand: pk.hc,
      weight: r3(pk.w),
      ev: r2(pk.ev),
      eq: pk.eq,
      eqr: eqrVal,
      blockerEvDelta: r2(((pk.evInfo.drawIdx !== 0 ? 0.16 : 0.05) + pk.noise * 0.2) * (pot * 0.08)),
      blockerFoldDelta: r1((pk.evInfo.madeIdx === 0 ? 1.8 : 3.2) + pk.noise * 2),
      probs,
      actionEvs,
      handCategory: MADE_CAT_NAMES[pk.evInfo.madeIdx]!,
      drawCategory: DRAW_CAT_NAMES[pk.evInfo.drawIdx]!,
    }
  }

  const combos: GtoComboDetail[] = []
  for (const idx of DIVERSE_CLASS_ORDER) {
    if (combos.length >= MAX_POSTFLOP_COMBOS) break
    const pk = classComboPicks[idx]![0]
    if (pk) combos.push(toComboDetail(pk))
  }
  for (const idx of DIVERSE_CLASS_ORDER) {
    if (combos.length >= MAX_POSTFLOP_COMBOS) break
    const pk = classComboPicks[idx]![1]
    if (pk) combos.push(toComboDetail(pk))
  }

  const actTotalsArr = [actTot0, actTot1, actTot2, actTot3]
  for (let i = 0; i < aLen; i++) {
    actions[i]!.totalFreq = totalReach ? r4(actTotalsArr[i]! / totalReach) : 0
    actions[i]!.combosCount = Math.round(actTotalsArr[i]!)
  }

  const breakdownRows: GtoBreakdownBucket[] = []
  for (let slot = 0; slot < TOTAL_CAT_SLOTS; slot++) {
    if (slot === 12) continue
    const cSum = catCombosBuf[slot]!
    if (cSum <= 0) continue
    const isDraw = slot >= 13
    const category = isDraw ? DRAW_CAT_NAMES[slot - 12]! : MADE_CAT_NAMES[slot]!
    const probs: Record<string, number> = {
      [actionCodes[0]!]: r4(catP0Buf[slot]! / cSum),
      [actionCodes[1]!]: r4(catP1Buf[slot]! / cSum),
      [actionCodes[2]!]: r4(catP2Buf[slot]! / cSum),
    }
    if (aLen === 4) probs[actionCodes[3]!] = r4(catP3Buf[slot]! / cSum)
    breakdownRows.push({
      category,
      group: isDraw ? 'draw' : 'made',
      combos: r1(cSum),
      pct: totalReach ? r1((cSum / totalReach) * 100) : 0,
      ev: r2(catEvBuf[slot]! / cSum),
      eq: r3(catEqBuf[slot]! / cSum),
      probs,
    })
  }
  breakdownRows.sort((a, b) => b.combos - a.combos)
  const breakdown = breakdownRows.slice(0, 10)

  const blockerCandidates = [info.highCard + 's', info.midCard + 'h', 'As', 'Ks', 'Qs', 'Js']
  const blockers: GtoBlockerImpact[] = []
  for (let i = 0; i < blockerCandidates.length && blockers.length < 6; i++) {
    const c = blockerCandidates[i]!
    const cIdx = CARD_CODE_TO_IDX.get(c)
    if (cIdx !== undefined && boardCards.includes(cIdx)) continue
    if (blockers.some((b) => b.card === c)) continue
    const bi = blockers.length
    blockers.push({
      card: c,
      rank: c[0]!,
      suit: c[1]!,
      heroFoldDeltaPct: r1(-2.8 + bi * 0.45),
      villainContinueDeltaPct: r1(-3.6 + bi * 0.55),
      evShiftBb: r2(0.18 - bi * 0.03),
    })
  }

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
    stackBb: stack,
    exactPrecomputed: true,
    solverSource: 'baseline_fallback',
    actions,
    heroRangeCount: Math.round(totalReach),
    villainRangeCount: Math.round(totalReach * 0.92),
    avgEv: totalReach ? r2(totalEvSum / totalReach) : 0,
    avgEq: totalReach ? r3(totalEqSum / totalReach) : 0.5,
    avgEqr: eqrVal,
    matrix,
    combos,
    breakdown,
    blockers,
    historyTrail: [],
  }

  const oopEqAvg = r1(oopFav * 100)
  const ipEqAvg = r1((1 - oopFav) * 100)
  const oopEvAvg = r2(pot * oopFav * 0.92)
  const ipEvAvg = r2(pot - oopEvAvg)

  return { payload, oopEqAvg, ipEqAvg, oopEvAvg, ipEvAvg }
}

export const GAME_MODES_CATALOG: (Omit<typeof gtoGameModes.$inferInsert, 'id' | 'modeKey' | 'nodeCount' | 'spotCount'> & { id: string })[] = [
  { id: 'Cash6mGeneral_6mNL25R25', variant: 'nlholdem', format: 'Cash', gameType: 'regular', players: 6, stackBb: 30, treeStyle: 'General', stakes: 'NL25', openSize: '2.5x', cashDrop: 'none', name: 'Cash • 6Max • NL25 • 允许冷跟 2.5x', isDefault: 1 },
  { id: 'Cash6mGeneral_6mNL50R50', variant: 'nlholdem', format: 'Cash', gameType: 'regular', players: 6, stackBb: 100, treeStyle: 'General', stakes: 'NL50', openSize: '2.5x', cashDrop: 'none', name: 'Cash • 6Max • NL50 • 允许冷跟 2.5x', isDefault: 1 },
  { id: 'Cash6mGeneral_6mNL100R100', variant: 'nlholdem', format: 'Cash', gameType: 'regular', players: 6, stackBb: 100, treeStyle: 'General', stakes: 'NL100', openSize: '2.5x', cashDrop: 'none', name: 'Cash • 6Max • NL100 • 允许冷跟 2.5x', isDefault: 0 },
  { id: 'Cash6mGeneral_6mNL500R500', variant: 'nlholdem', format: 'Cash', gameType: 'regular', players: 6, stackBb: 100, treeStyle: 'General', stakes: 'NL500', openSize: '2.5x', cashDrop: 'none', name: 'Cash • 6Max • NL500 • 允许冷跟 2.5x', isDefault: 0 },
  { id: 'Cash6mSimple_6mNL50R50', variant: 'nlholdem', format: 'Cash', gameType: 'regular', players: 6, stackBb: 100, treeStyle: 'Simple', stakes: 'NL50', openSize: '2.5x', cashDrop: 'none', name: 'Cash • 6Max • NL50 • 无冷跟', isDefault: 0 },
  { id: 'Cash6mResearch_6mNL500R500', variant: 'nlholdem', format: 'Cash', gameType: 'regular', players: 6, stackBb: 100, treeStyle: 'Research', stakes: 'NL500', openSize: '2.5x', cashDrop: 'none', name: 'Cash • 6Max • NL500 • 研究树 Research', isDefault: 0 },
  { id: 'Cash4mGeneral_4mNL50R50', variant: 'nlholdem', format: 'Cash', gameType: 'regular', players: 4, stackBb: 100, treeStyle: 'General', stakes: 'NL50', openSize: '2.5x', cashDrop: 'none', name: 'Cash • 4Max • NL50 • 允许冷跟 2.5x', isDefault: 0 },
  { id: 'Cash4mGeneral_4mNL100R100', variant: 'nlholdem', format: 'Cash', gameType: 'regular', players: 4, stackBb: 100, treeStyle: 'General', stakes: 'NL100', openSize: '2.5x', cashDrop: 'none', name: 'Cash • 4Max • NL100 • 允许冷跟 2.5x', isDefault: 0 },
  { id: 'CashHuGeneral_HuNL100R100', variant: 'nlholdem', format: 'Cash', gameType: 'regular', players: 2, stackBb: 100, treeStyle: 'General', stakes: 'NL100', openSize: '2.5x', cashDrop: 'none', name: 'Cash • HU • NL100 • 常规', isDefault: 0 },
  { id: 'Cash9mAnte_9mNL100R100', variant: 'nlholdem', format: 'Cash', gameType: 'ante', players: 9, stackBb: 100, treeStyle: 'General', stakes: 'NL100', openSize: '2.25x', cashDrop: 'none', name: 'Cash • 9Max Ante • NL100', isDefault: 0 },
  { id: 'Cash6mStraddleAnte_6mNL100', variant: 'nlholdem', format: 'Cash', gameType: 'straddle_ante', players: 6, stackBb: 100, treeStyle: 'General', stakes: 'NL100', openSize: '2.5x', cashDrop: 'none', name: 'Cash • 6Max Straddle+Ante • NL100', isDefault: 0 },
  { id: 'Mtt8mClassic_Ante40', variant: 'nlholdem', format: 'Mtt', gameType: 'ante', players: 8, stackBb: 40, treeStyle: 'General', stakes: 'cEV', openSize: '2.1x', cashDrop: 'none', name: 'MTT • 8Max Classic • 40bb', isDefault: 0 },
  { id: 'Mtt8mClassic_Regular25', variant: 'nlholdem', format: 'Mtt', gameType: 'regular', players: 8, stackBb: 25, treeStyle: 'General', stakes: 'cEV', openSize: '2.1x', cashDrop: 'none', name: 'MTT • 8Max Classic • 25bb', isDefault: 0 },
  { id: 'Mtt8mAnte_60bb', variant: 'nlholdem', format: 'Mtt', gameType: 'ante', players: 8, stackBb: 60, treeStyle: 'Research', stakes: 'cEV', openSize: '2.1x', cashDrop: 'none', name: 'MTT • 8Max Ante • 60bb', isDefault: 0 },
  { id: 'Mtt8mPko_Pko40', variant: 'nlholdem', format: 'Mtt', gameType: 'pko', players: 8, stackBb: 40, treeStyle: 'General', stakes: 'cEV', openSize: '2.1x', cashDrop: 'none', name: 'MTT • 8Max PKO • 40bb', isDefault: 0 },
  { id: 'Spins3mGeneral_NoLimp', variant: 'nlholdem', format: 'Spins', gameType: 'regular', players: 3, stackBb: 20, treeStyle: 'General', stakes: 'cEV', openSize: '2x', cashDrop: 'none', name: 'Spin & Go • 3Max • No Limp', isDefault: 0 },
  { id: 'HuSngGeneral_Hu20', variant: 'nlholdem', format: 'HuSng', gameType: 'regular', players: 2, stackBb: 20, treeStyle: 'General', stakes: 'cEV', openSize: '2x', cashDrop: 'none', name: 'HU SnG • 2Max • 20bb', isDefault: 0 },
  { id: 'PLO4Cash6m500zSimpleAI', variant: 'plo4', format: 'Cash', gameType: 'regular', players: 6, stackBb: 100, treeStyle: 'SingleSize', stakes: 'NL500', openSize: 'GTO', cashDrop: 'none', name: 'PLO4 • 6Max • 500z SimpleAI', isDefault: 0 },
  { id: 'PLO5Cash6m500zSimpleAI', variant: 'plo5', format: 'Cash', gameType: 'regular', players: 6, stackBb: 100, treeStyle: 'SingleSize', stakes: 'NL500', openSize: 'GTO', cashDrop: 'none', name: 'PLO5 • 6Max • 500z SimpleAI', isDefault: 0 },
]

const CLOCKWISE_SEATS_BY_PLAYERS: Record<number, readonly string[]> = {
  2: ['BTN', 'BB'],
  3: ['BTN', 'SB', 'BB'],
  4: ['CO', 'BTN', 'SB', 'BB'],
  6: ['UTG', 'HJ', 'CO', 'BTN', 'SB', 'BB'],
  8: ['UTG', 'UTG+1', 'LJ', 'HJ', 'CO', 'BTN', 'SB', 'BB'],
  9: ['UTG', 'UTG+1', 'MP', 'LJ', 'HJ', 'CO', 'BTN', 'SB', 'BB'],
}

const AUDITED_PREFLOP_RAISE_SIZES_BB = [
  2, 2.1, 2.25, 2.5, 3, 3.5, 4, 6.5, 7, 7.5, 9, 9.5, 10, 10.5, 11, 14, 19, 21, 22, 24, 36,
] as const

const AUDITED_PREFLOP_RAISE_SET = new Set<number>(AUDITED_PREFLOP_RAISE_SIZES_BB)

const BASE_6M_PREFLOP_LINES = [
  '',
  'F',
  'F-F',
  'F-F-F',
  'F-F-F-F',
  'R2.5',
  'R2.5-F',
  'R2.5-F-F',
  'R2.5-F-F-F-F',
  'R2.5-F-F-F-F-R9',
  'F-R2.5',
  'F-R2.5-F',
  'F-R2.5-F-F-F',
  'F-F-R2.5',
  'F-F-R2.5-F',
  'F-F-R2.5-F-F',
  'F-F-R2.5-F-F-R7',
  'F-F-R2.5-R7.5-F',
  'F-F-R2.5-R7.5-F-F',
  'F-F-R2.5-R7.5-F-F-R19',
  'F-F-R2.5-R7.5-F-F-R19-RAI',
  'F-F-R2.5-C-F',
  'F-F-F-R2.5',
  'F-F-F-R2.5-F',
  'F-F-F-R2.5-R10-F',
  'F-F-F-R2.5-F-R11',
  'F-F-F-R2.5-F-R11-R24',
  'F-F-F-R2.5-F-R11-R24-RAI',
  'F-F-F-F-R3',
  'F-F-F-F-C',
  'F-F-F-F-C-R3.5',
] as const

function candidatePreflopLinesForMode(mode: (typeof GAME_MODES_CATALOG)[number]): string[] {
  const id = mode.id
  if (mode.players === 2) return ['', 'C', 'R2']
  if (mode.players === 3) return ['', 'R2', 'R2-F']
  if (mode.players === 4) {
    return [
      '',
      'F',
      'F-F',
      'R2.5',
      'R2.5-F',
      'R2.5-F-F',
      'F-R2.5',
      'F-R2.5-F',
      'F-F-R3',
      'R2.5-R7.5-F-F',
      'F-R2.5-F-R11',
      'F-F-C',
    ]
  }
  if (mode.gameType === 'straddle_ante') {
    return ['', 'F', 'F-F', 'F-F-R4', 'F-F-R4-F', 'F-F-R4-F-C']
  }
  if (mode.players === 8) {
    const omittedShifted = new Set(['F-F-F-R2.5-F-R11-R24', 'F-F-F-F-C-R3.5'])
    const shifted = BASE_6M_PREFLOP_LINES.filter((l) => !omittedShifted.has(l)).map((l) =>
      l === '' ? '' : `F-F-${l}`,
    )
    return [
      ...shifted,
      'F-F-F-R2.5-F-R11-R24',
      'F-F-F-F-C-R3.5',
      'F-F-F-F-F-R2.1-F',
      'F-F-F-F-R2.1-F-F',
    ]
  }
  if (mode.players === 9 || id.includes('9m')) {
    const omittedShifted = new Set(['F-F-F-R2.5-R10-F', 'F-F-F-R2.5-F-R11'])
    const shifted = BASE_6M_PREFLOP_LINES.filter((l) => !omittedShifted.has(l)).map((l) =>
      l === '' ? '' : `F-F-F-${l}`,
    )
    return [
      ...shifted,
      'F-F-F-R2.5-R10-F',
      'F-F-F-R2.5-F-R11',
      'F-F-F-F-F-F-R2.25-F',
      'F-F-F-F-F-R2.25-F-F',
    ]
  }
  return [...BASE_6M_PREFLOP_LINES]
}

const POS_BASE_OPEN_THRESHOLD: Record<string, number> = {
  UTG: 0.64,
  'UTG+1': 0.61,
  MP: 0.59,
  LJ: 0.57,
  HJ: 0.55,
  CO: 0.49,
  BTN: 0.36,
  SB: 0.38,
  BB: 0.46,
}

export function simulateLegalPreflopSpec(
  mode: (typeof GAME_MODES_CATALOG)[number],
  depthBb: number,
  line: string,
): PreflopNodeSpec | null {
  const seats = CLOCKWISE_SEATS_BY_PLAYERS[mode.players]
  if (!seats) return null
  const n = seats.length
  const isStraddle = mode.gameType === 'straddle_ante'
  const anteTotalBb = isStraddle ? 0.5 : mode.gameType === 'ante' || mode.gameType === 'pko' ? 1.0 : 0.0
  const allowLimp = !mode.id.includes('NoLimp')
  const allowColdCall = mode.treeStyle !== 'Simple'
  const potLimit = mode.variant === 'plo4' || mode.variant === 'plo5'

  const sbIdx = n === 2 ? 0 : n - 2
  const bbIdx = n === 2 ? 1 : n - 1
  const liveCap = seats.map((_, i) => (i === bbIdx ? depthBb - anteTotalBb : depthBb))
  const street = new Array<number>(n).fill(0)
  const folded = new Array<boolean>(n).fill(false)
  const acted = new Array<number | null>(n).fill(null)

  street[sbIdx] = Math.min(liveCap[sbIdx]!, 0.5)
  street[bbIdx] = Math.min(liveCap[bbIdx]!, 1.0)
  let currentBet = 1.0
  let fullRaise = 1.0
  let first = 0
  if (isStraddle) {
    street[0] = Math.min(liveCap[0]!, 2.0)
    currentBet = 2.0
    fullRaise = 1.0
    first = 1
  }

  const nextPosition = (start: number): { player: number; solvent: number; price: number } | null => {
    const live = seats.map((_, i) => i).filter((i) => !folded[i])
    if (live.length <= 1) return null
    const solvent = live.filter((i) => liveCap[i]! - street[i]! > 1e-6).length
    const fundedPrice = Math.max(...live.map((i) => street[i]!))
    const price = solvent < 2 ? fundedPrice : currentBet
    for (let off = 0; off < n; off++) {
      const p = (start + off) % n
      if (folded[p] || liveCap[p]! - street[p]! <= 1e-6) continue
      if (street[p]! < price - 1e-6 || (solvent >= 2 && acted[p] === null)) {
        return { player: p, solvent, price }
      }
    }
    return null
  }

  const tokens = line ? line.split('-') : []
  let lastAggressorIdx: number = isStraddle ? 0 : bbIdx
  let raisesCount = 0
  let limpsCount = 0

  for (const tok of tokens) {
    const pos = nextPosition(first)
    if (!pos) return null
    const { player: actor, solvent, price } = pos
    const cap = liveCap[actor]!
    const owed = Math.max(0, price - street[actor]!)
    const call = Math.min(owed, cap - street[actor]!)
    const openingPreflop = currentBet <= 1.0 + 1e-6
    const cold = !openingPreflop && acted[actor] === null && street[actor]! < 1.0 - 1e-6

    if (tok === 'F') {
      if (owed <= 1e-6) return null
      folded[actor] = true
    } else if (tok === 'X') {
      if (owed > 1e-6) return null
      acted[actor] = currentBet
    } else if (tok === 'C') {
      if (owed <= 1e-6) return null
      if (!(solvent === 1 || ((!cold || allowColdCall) && (!openingPreflop || allowLimp)))) return null
      street[actor] = street[actor]! + call
      acted[actor] = currentBet
      if (openingPreflop) limpsCount++
    } else if (tok === 'RAI' || tok.startsWith('R')) {
      if (solvent < 2 || Math.abs(call - (cap - street[actor]!)) <= 1e-6) return null
      if (acted[actor] !== null && currentBet - acted[actor]! < fullRaise - 1e-6) return null
      const potAfterCall = anteTotalBb + call + street.reduce((a, b) => a + b, 0)
      const allIn = cap
      const maxTarget = potLimit ? Math.min(allIn, currentBet + potAfterCall) : allIn
      const minTarget = currentBet + fullRaise
      let target: number
      if (tok === 'RAI') {
        if (Math.abs(maxTarget - allIn) > 1e-6) return null
        target = allIn
      } else {
        target = Number(tok.slice(1))
        if (!Number.isFinite(target) || !AUDITED_PREFLOP_RAISE_SET.has(target)) return null
        if (Math.abs(target - allIn) <= 1e-6) return null
        if (target <= currentBet + 1e-6 || target > maxTarget + 1e-6 || target < minTarget - 1e-6) return null
      }
      const inc = target - currentBet
      if (inc >= fullRaise - 1e-6) fullRaise = inc
      currentBet = target
      street[actor] = target
      acted[actor] = currentBet
      lastAggressorIdx = actor
      raisesCount++
    } else {
      return null
    }
    first = (actor + 1) % n
  }

  const root = nextPosition(first)
  if (!root) return null
  const actor = root.player
  const actorPos = seats[actor]!
  const cap = liveCap[actor]!
  const owed = Math.max(0, root.price - street[actor]!)
  const call = Math.min(owed, cap - street[actor]!)
  const potBb = Number((anteTotalBb + street.reduce((a, b) => a + b, 0)).toFixed(2))
  const canCheck = owed <= 1e-6
  const openingPreflop = currentBet <= 1.0 + 1e-6
  const cold = !openingPreflop && acted[actor] === null && street[actor]! < 1.0 - 1e-6
  const canLimp = !canCheck && openingPreflop && allowLimp
  const canColdCall = !canCheck && !openingPreflop && (root.solvent === 1 || !cold || allowColdCall)
  const facingBet = !canCheck && !openingPreflop
  const facingAllin =
    !canCheck &&
    (root.solvent < 2 ||
      Math.abs(call - (cap - street[actor]!)) <= 1e-6 ||
      (acted[actor] !== null && currentBet - acted[actor]! < fullRaise - 1e-6))

  const potAfterCall = anteTotalBb + call + street.reduce((a, b) => a + b, 0)
  const maxTarget = potLimit ? Math.min(cap, currentBet + potAfterCall) : cap
  const minTarget = currentBet + fullRaise
  const canRaiseAtAll = !facingAllin && root.solvent >= 2 && call < cap - street[actor]! - 1e-6
  const canAllin = canRaiseAtAll && Math.abs(maxTarget - cap) <= 1e-6

  const defaultOpenSz =
    mode.openSize === '2.1x' ? 2.1 : mode.openSize === '2.25x' ? 2.25 : mode.openSize === '2x' ? 2.0 : 2.5
  let desiredRaise = defaultOpenSz
  let raisePrefix = 'Raise'
  if (canCheck) {
    desiredRaise = potLimit ? 3.0 : n === 2 ? 3.0 : 3.5
    raisePrefix = 'Iso'
  } else if (openingPreflop) {
    desiredRaise = actorPos === 'SB' && n > 2 ? 3.0 : limpsCount > 0 ? (potLimit ? 3.0 : 3.5) : defaultOpenSz
    if (limpsCount > 0) raisePrefix = 'Iso'
  } else if (isStraddle && raisesCount === 0) {
    desiredRaise = 4.0
  } else if (raisesCount === 1) {
    const callers = street.filter((s, idx) => !folded[idx] && idx !== lastAggressorIdx && s >= currentBet - 1e-6).length
    if (callers > 0) {
      desiredRaise = 11.0
      raisePrefix = 'Squeeze'
    } else if (actorPos === 'SB') {
      desiredRaise = currentBet <= 2.1 ? 7.0 : 10.0
    } else if (actorPos === 'BB') {
      desiredRaise = currentBet <= 2.1 ? 7.0 : currentBet >= 3.0 ? 9.0 : 10.5
    } else {
      desiredRaise = currentBet <= 2.1 ? 6.5 : 7.5
    }
  } else if (raisesCount === 2) {
    desiredRaise = currentBet <= 7.5 ? 19.0 : 22.0
  } else {
    desiredRaise = 36.0
  }

  let pickedRaise: number | null = null
  if (canRaiseAtAll) {
    const legalChoices = AUDITED_PREFLOP_RAISE_SIZES_BB.filter(
      (sz) => sz > currentBet + 1e-6 && sz >= minTarget - 1e-6 && sz <= maxTarget + 1e-6 && sz < cap - 1e-6,
    )
    if (legalChoices.length > 0) {
      pickedRaise = legalChoices.reduce((best, cur) =>
        Math.abs(cur - desiredRaise) < Math.abs(best - desiredRaise) ? cur : best,
      )
    }
  }

  const liveIndices = seats.map((_, i) => i).filter((i) => !folded[i])
  const villainPos =
    lastAggressorIdx !== actor && !folded[lastAggressorIdx]
      ? seats[lastAggressorIdx]!
      : actor !== bbIdx && !folded[bbIdx]
        ? seats[bbIdx]!
        : seats[liveIndices.find((i) => i !== actor) ?? sbIdx]!

  const potType =
    raisesCount === 0
      ? limpsCount > 0
        ? 'Limp'
        : 'RFI'
      : raisesCount === 1
        ? street.filter((s, idx) => !folded[idx] && idx !== lastAggressorIdx && s >= currentBet - 1e-6).length > 0
          ? 'Squeeze'
          : actorPos === 'BB'
            ? 'SRP'
            : '3-Bet'
        : raisesCount === 2
          ? '4-Bet'
          : '5-Bet'

  const baseThr = POS_BASE_OPEN_THRESHOLD[actorPos] ?? 0.5
  const openThreshold = facingAllin
    ? 0.8
    : raisesCount >= 3
      ? 0.71
      : raisesCount === 2
        ? 0.61
        : raisesCount === 1
          ? Math.min(0.65, baseThr + 0.06)
          : baseThr

  return {
    preflopActions: line,
    historySpot: tokens.length,
    actorPos,
    villainPos,
    potType,
    potBb,
    openThreshold,
    facingBet,
    facingAllin,
    canCheck,
    canLimp,
    canColdCall,
    canAllin,
    limpFreqScale: actorPos === 'SB' ? 0.55 : 0.65,
    raiseCode: pickedRaise !== null ? `R${pickedRaise}` : undefined,
    raiseLabel: pickedRaise !== null ? `${raisePrefix} ${pickedRaise}` : undefined,
    raiseSizeBb: pickedRaise,
    callWidth: actorPos === 'BB' ? 0.24 : actorPos === 'SB' ? 0.09 : 0.14,
    threeBetPolar: raisesCount === 1,
  }
}

export function buildPreflopSpecsForMode(
  mode: (typeof GAME_MODES_CATALOG)[number],
  depthBb: number,
  compactPreview: boolean,
): PreflopNodeSpec[] {
  const candidates = new Set<string>(candidatePreflopLinesForMode(mode))
  for (const prog of POSTFLOP_PROGRAMS) {
    if (prog.gametype !== mode.id || prog.depth !== depthBb) continue
    const toks = prog.preflop.split('-').filter(Boolean)
    for (let len = 0; len < toks.length; len++) {
      candidates.add(toks.slice(0, len).join('-'))
    }
  }

  const specs: PreflopNodeSpec[] = []
  for (const line of candidates) {
    const spec = simulateLegalPreflopSpec(mode, depthBb, line)
    if (spec) specs.push(spec)
  }
  specs.sort((a, b) => a.historySpot - b.historySpot || a.preflopActions.localeCompare(b.preflopActions))
  return compactPreview ? specs.slice(0, Math.min(12, specs.length)) : specs
}

const FLAGSHIP_TURN_OVERRIDES: Record<string, string[]> = {
  Ts7h3s: ['Jc', 'As', 'Ks', 'Qh', '9d', '7c', '4s', '2c'], // Explicitly excludes '2d'
  AsKd7c: ['4h', 'Qs', 'Js', '9c', '7d', 'Kh', '2s', 'Ac'],
  Qd8c3h: ['Ah', 'Ks', 'Jc', '9s', '8d', '7c', '4h', '2c'],
  Tc9c2d: ['Ac', 'Kd', 'Qc', 'Js', '7c', '4h', '2s', '9d'],
}

export function selectCanonicalTurnCards(flop: string, count = 8): string[] {
  const existing = new Set([flop.slice(0, 2), flop.slice(2, 4), flop.slice(4, 6)])
  const suits = [flop[1]!, flop[3]!, flop[5]!]
  const suitFreq = new Map<string, number>()
  for (const s of suits) suitFreq.set(s, (suitFreq.get(s) ?? 0) + 1)
  const flushSuit = [...suitFreq.entries()].sort((a, b) => b[1] - a[1])[0]![0]
  const offSuits = SUITS.filter((s) => s !== flushSuit)

  const out: string[] = []
  const pushIfValid = (card: string) => {
    if (out.length >= count) return
    if (flop === 'Ts7h3s' && card === '2d') return
    if (!existing.has(card) && !out.includes(card)) out.push(card)
  }

  const overrides = FLAGSHIP_TURN_OVERRIDES[flop]
  if (overrides) {
    for (const c of overrides) pushIfValid(c)
  }

  const targetRanks = ['A', 'K', 'Q', 'J', '9', '7', '4', '2'] as const
  for (let i = 0; i < targetRanks.length && out.length < count; i++) {
    const r = targetRanks[i]!
    const preferredSuit = i % 3 === 1 ? flushSuit : offSuits[i % offSuits.length]!
    pushIfValid(r + preferredSuit)
    for (const s of SUITS) {
      if (out.length >= count) break
      if (out.some((x) => x[0] === r)) break
      pushIfValid(r + s)
    }
  }
  return out.slice(0, count)
}

const FLAGSHIP_RIVER_OVERRIDES: Record<string, string[]> = {
  Ts7h3sJc: ['5d', 'As', 'Kh', '2s'],
  AsKd7c4h: ['2s', 'Qs', 'Kh', 'Td'],
  Qd8c3hAh: ['9s', '2s', 'Kh', '5c'],
}

export function selectCanonicalRiverCards(turnBoard: string, count = 4): string[] {
  const existing = new Set([
    turnBoard.slice(0, 2),
    turnBoard.slice(2, 4),
    turnBoard.slice(4, 6),
    turnBoard.slice(6, 8),
  ])
  const out: string[] = []
  const pushIfValid = (card: string) => {
    if (out.length >= count) return
    if (turnBoard.startsWith('Ts7h3s') && card === '2d') return
    if (!existing.has(card) && !out.includes(card)) out.push(card)
  }

  const overrides = FLAGSHIP_RIVER_OVERRIDES[turnBoard]
  if (overrides) {
    for (const c of overrides) pushIfValid(c)
  }

  const candidates = ['2s', 'As', 'Kh', 'Td', '5c', 'Qd', '8c', '4s']
  for (const c of candidates) pushIfValid(c)
  return out.slice(0, count)
}

function computeStreetPot(startPot: number, stackBb: number, streetLine: string): number {
  const remEff = Math.max(0.5, stackBb - startPot / 2)
  if (streetLine === 'X-X') return r1(startPot)
  if (streetLine === 'X-B33-C' || streetLine === 'B33-C') {
    const b = Math.min(remEff, r1(startPot * 0.33))
    return r1(startPot + 2 * b)
  }
  if (streetLine === 'X-B75-C') {
    const b = Math.min(remEff, r1(startPot * 0.75))
    return r1(startPot + 2 * b)
  }
  return r1(startPot)
}

interface PostflopProgram {
  gametype: string
  depth: number
  preflop: string
  actorOop: string
  actorIp: string
  potType: string
  potBb: number
  oopCut: number
  ipCut: number
  flopCount: number
  turnEnabled?: boolean
  riverEnabled?: boolean
}

export const POSTFLOP_PROGRAMS: PostflopProgram[] = [
  { gametype: 'Cash6mGeneral_6mNL25R25', depth: 30, preflop: 'F-F-R2.5-F-F-R7-C', actorOop: 'BB', actorIp: 'CO', potType: '3bet', potBb: 14.5, oopCut: 0.54, ipCut: 0.58, flopCount: 85, turnEnabled: true, riverEnabled: true },
  { gametype: 'Cash6mGeneral_6mNL25R25', depth: 30, preflop: 'F-F-F-R2.5-F-C', actorOop: 'BB', actorIp: 'BTN', potType: 'SRP', potBb: 5.5, oopCut: 0.45, ipCut: 0.38, flopCount: 85, turnEnabled: true },
  { gametype: 'Cash6mGeneral_6mNL25R25', depth: 50, preflop: 'F-F-F-R2.5-F-C', actorOop: 'BB', actorIp: 'BTN', potType: 'SRP', potBb: 5.5, oopCut: 0.44, ipCut: 0.37, flopCount: 85 },

  { gametype: 'Cash6mGeneral_6mNL50R50', depth: 100, preflop: 'F-F-F-R2.5-F-C', actorOop: 'BB', actorIp: 'BTN', potType: 'SRP', potBb: 5.5, oopCut: 0.44, ipCut: 0.36, flopCount: 85, turnEnabled: true, riverEnabled: true },
  { gametype: 'Cash6mGeneral_6mNL50R50', depth: 100, preflop: 'F-F-R2.5-F-F-C', actorOop: 'BB', actorIp: 'CO', potType: 'SRP', potBb: 5.5, oopCut: 0.48, ipCut: 0.49, flopCount: 85 },
  { gametype: 'Cash6mGeneral_6mNL50R50', depth: 100, preflop: 'F-F-R2.5-R7.5-F-F-C', actorOop: 'CO', actorIp: 'BTN', potType: '3bet', potBb: 16.5, oopCut: 0.59, ipCut: 0.57, flopCount: 85, turnEnabled: true, riverEnabled: true },
  { gametype: 'Cash6mGeneral_6mNL50R50', depth: 100, preflop: 'F-F-F-R2.5-F-R11-C', actorOop: 'BB', actorIp: 'BTN', potType: '3bet', potBb: 22.5, oopCut: 0.57, ipCut: 0.53, flopCount: 85 },
  { gametype: 'Cash6mGeneral_6mNL50R50', depth: 100, preflop: 'F-F-R2.5-R7.5-F-F-R19-C', actorOop: 'CO', actorIp: 'BTN', potType: '4bet', potBb: 39.5, oopCut: 0.67, ipCut: 0.65, flopCount: 85 },
  { gametype: 'Cash6mGeneral_6mNL50R50', depth: 100, preflop: 'F-F-R2.5-R7.5-F-F-R19-R36-C', actorOop: 'CO', actorIp: 'BTN', potType: '5bet', potBb: 73.5, oopCut: 0.74, ipCut: 0.73, flopCount: 85 },
  { gametype: 'Cash6mGeneral_6mNL50R50', depth: 100, preflop: 'F-F-F-F-C-X', actorOop: 'SB', actorIp: 'BB', potType: 'limp', potBb: 2.0, oopCut: 0.42, ipCut: 0.36, flopCount: 85 },
  { gametype: 'Cash6mGeneral_6mNL50R50', depth: 100, preflop: 'F-F-F-F-C-R3.5-C', actorOop: 'SB', actorIp: 'BB', potType: 'iso', potBb: 7.0, oopCut: 0.52, ipCut: 0.50, flopCount: 85 },
  { gametype: 'Cash6mGeneral_6mNL50R50', depth: 100, preflop: 'F-F-R2.5-C-F-R11-C-F', actorOop: 'BB', actorIp: 'CO', potType: '3bet', potBb: 25.0, oopCut: 0.58, ipCut: 0.56, flopCount: 85 },
  { gametype: 'Cash6mGeneral_6mNL50R50', depth: 50, preflop: 'F-F-F-R2.5-F-C', actorOop: 'BB', actorIp: 'BTN', potType: 'SRP', potBb: 5.5, oopCut: 0.44, ipCut: 0.36, flopCount: 85 },
  { gametype: 'Cash6mGeneral_6mNL50R50', depth: 200, preflop: 'F-F-F-R2.5-F-C', actorOop: 'BB', actorIp: 'BTN', potType: 'SRP', potBb: 5.5, oopCut: 0.43, ipCut: 0.35, flopCount: 85 },

  { gametype: 'Cash6mGeneral_6mNL100R100', depth: 100, preflop: 'F-F-F-R2.5-F-C', actorOop: 'BB', actorIp: 'BTN', potType: 'SRP', potBb: 5.5, oopCut: 0.44, ipCut: 0.36, flopCount: 85, turnEnabled: true },
  { gametype: 'Cash6mGeneral_6mNL100R100', depth: 100, preflop: 'F-F-R2.5-R7.5-F-F-C', actorOop: 'CO', actorIp: 'BTN', potType: '3bet', potBb: 16.5, oopCut: 0.59, ipCut: 0.57, flopCount: 85 },
  { gametype: 'Cash6mGeneral_6mNL500R500', depth: 100, preflop: 'F-F-F-R2.5-F-C', actorOop: 'BB', actorIp: 'BTN', potType: 'SRP', potBb: 5.5, oopCut: 0.44, ipCut: 0.36, flopCount: 85 },
  { gametype: 'Cash6mGeneral_6mNL500R500', depth: 100, preflop: 'F-F-R2.5-R7.5-F-F-C', actorOop: 'CO', actorIp: 'BTN', potType: '3bet', potBb: 16.5, oopCut: 0.59, ipCut: 0.57, flopCount: 85 },
  { gametype: 'Cash6mSimple_6mNL50R50', depth: 100, preflop: 'F-F-F-R2.5-F-C', actorOop: 'BB', actorIp: 'BTN', potType: 'SRP', potBb: 5.5, oopCut: 0.44, ipCut: 0.36, flopCount: 85 },
  { gametype: 'Cash6mResearch_6mNL500R500', depth: 100, preflop: 'F-F-F-R2.5-F-C', actorOop: 'BB', actorIp: 'BTN', potType: 'SRP', potBb: 5.5, oopCut: 0.44, ipCut: 0.36, flopCount: 85 },
  { gametype: 'Cash4mGeneral_4mNL50R50', depth: 100, preflop: 'F-R2.5-F-C', actorOop: 'BB', actorIp: 'BTN', potType: 'SRP', potBb: 5.5, oopCut: 0.44, ipCut: 0.36, flopCount: 85, turnEnabled: true, riverEnabled: true },
  { gametype: 'Cash4mGeneral_4mNL50R50', depth: 100, preflop: 'R2.5-F-F-C', actorOop: 'BB', actorIp: 'CO', potType: 'SRP', potBb: 5.5, oopCut: 0.48, ipCut: 0.49, flopCount: 85, turnEnabled: true },
  { gametype: 'Cash4mGeneral_4mNL50R50', depth: 100, preflop: 'R2.5-R7.5-F-F-C', actorOop: 'CO', actorIp: 'BTN', potType: '3bet', potBb: 16.5, oopCut: 0.59, ipCut: 0.57, flopCount: 85 },
  { gametype: 'Cash4mGeneral_4mNL50R50', depth: 50, preflop: 'F-R2.5-F-C', actorOop: 'BB', actorIp: 'BTN', potType: 'SRP', potBb: 5.5, oopCut: 0.44, ipCut: 0.36, flopCount: 85 },
  { gametype: 'Cash4mGeneral_4mNL100R100', depth: 100, preflop: 'F-R2.5-F-C', actorOop: 'BB', actorIp: 'BTN', potType: 'SRP', potBb: 5.5, oopCut: 0.44, ipCut: 0.36, flopCount: 85, turnEnabled: true },
  { gametype: 'CashHuGeneral_HuNL100R100', depth: 100, preflop: 'R2.5-C', actorOop: 'BB', actorIp: 'SB', potType: 'SRP', potBb: 5.0, oopCut: 0.34, ipCut: 0.25, flopCount: 85 },
  { gametype: 'Cash9mAnte_9mNL100R100', depth: 100, preflop: 'F-F-F-F-F-F-R2.25-F-C', actorOop: 'BB', actorIp: 'BTN', potType: 'SRP', potBb: 6.0, oopCut: 0.42, ipCut: 0.36, flopCount: 85 },
  { gametype: 'Cash6mStraddleAnte_6mNL100', depth: 100, preflop: 'F-F-R4-F-C-F', actorOop: 'BB', actorIp: 'BTN', potType: 'SRP', potBb: 11.0, oopCut: 0.40, ipCut: 0.35, flopCount: 85 },
  { gametype: 'Cash6mStraddleAnte_6mNL100', depth: 200, preflop: 'F-F-R4-F-C-F', actorOop: 'BB', actorIp: 'BTN', potType: 'SRP', potBb: 11.0, oopCut: 0.40, ipCut: 0.35, flopCount: 85 },

  { gametype: 'Mtt8mClassic_Ante40', depth: 40, preflop: 'F-F-F-F-F-R2.1-F-C', actorOop: 'BB', actorIp: 'BTN', potType: 'SRP', potBb: 5.7, oopCut: 0.40, ipCut: 0.34, flopCount: 85, turnEnabled: true, riverEnabled: true },
  { gametype: 'Mtt8mClassic_Ante40', depth: 40, preflop: 'F-F-F-F-F-R2.5-F-C', actorOop: 'BB', actorIp: 'BTN', potType: 'SRP', potBb: 6.5, oopCut: 0.41, ipCut: 0.35, flopCount: 85 },
  { gametype: 'Mtt8mClassic_Ante40', depth: 25, preflop: 'F-F-F-F-F-R2.1-F-C', actorOop: 'BB', actorIp: 'BTN', potType: 'SRP', potBb: 5.7, oopCut: 0.41, ipCut: 0.35, flopCount: 85 },
  { gametype: 'Mtt8mClassic_Regular25', depth: 25, preflop: 'F-F-F-F-F-R2.1-F-C', actorOop: 'BB', actorIp: 'BTN', potType: 'SRP', potBb: 4.7, oopCut: 0.43, ipCut: 0.36, flopCount: 85 },
  { gametype: 'Mtt8mAnte_60bb', depth: 60, preflop: 'F-F-F-F-F-R2.1-F-C', actorOop: 'BB', actorIp: 'BTN', potType: 'SRP', potBb: 5.7, oopCut: 0.40, ipCut: 0.34, flopCount: 85 },
  { gametype: 'Mtt8mPko_Pko40', depth: 40, preflop: 'F-F-F-F-F-R2.1-F-C', actorOop: 'BB', actorIp: 'BTN', potType: 'SRP', potBb: 5.7, oopCut: 0.37, ipCut: 0.32, flopCount: 85 },
  { gametype: 'Mtt8mPko_Pko40', depth: 40, preflop: 'F-F-F-F-F-R2.5-F-C', actorOop: 'BB', actorIp: 'BTN', potType: 'SRP', potBb: 6.5, oopCut: 0.38, ipCut: 0.33, flopCount: 85 },
  { gametype: 'Spins3mGeneral_NoLimp', depth: 20, preflop: 'R2-F-C', actorOop: 'BB', actorIp: 'BTN', potType: 'SRP', potBb: 4.5, oopCut: 0.38, ipCut: 0.32, flopCount: 85 },
  { gametype: 'HuSngGeneral_Hu20', depth: 20, preflop: 'R2-C', actorOop: 'BB', actorIp: 'SB', potType: 'SRP', potBb: 4.0, oopCut: 0.34, ipCut: 0.28, flopCount: 85 },
  { gametype: 'PLO4Cash6m500zSimpleAI', depth: 100, preflop: 'F-F-F-R2.5-F-C', actorOop: 'BB', actorIp: 'BTN', potType: 'SRP', potBb: 5.5, oopCut: 0.44, ipCut: 0.36, flopCount: 85 },
  { gametype: 'PLO5Cash6m500zSimpleAI', depth: 100, preflop: 'F-F-F-R2.5-F-C', actorOop: 'BB', actorIp: 'BTN', potType: 'SRP', potBb: 5.5, oopCut: 0.44, ipCut: 0.36, flopCount: 85 },
]

type RawNodeRow = [string, string, string, string, string, string, string, string, number, string, string, string, string, number, number, Uint8Array]
type RawReportRow = [string, string, string, string, string, string, string, string, string, string, number, number, number, number, number, number, number, number, string]

interface WorkTask {
  kind: 'flop' | 'turnRiver'
  progIdx: number
  flopStart: number
  flopEnd: number
  compactPreview: boolean
}

function encodeNodeRow(p: GtoSpotPayload, zstdLevel: number): RawNodeRow {
  return [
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
    Bun.zstdCompressSync(encoder.encode(JSON.stringify(p)), { level: zstdLevel }),
  ]
}

function runProgramTask(
  task: WorkTask,
  emitNode: (row: RawNodeRow) => void,
  emitReport: (row: RawReportRow) => void,
) {
  const prog = POSTFLOP_PROGRAMS[task.progIdx]!
  const compactPreview = task.compactPreview
  const zstdLevel = 3

  if (task.kind === 'flop') {
    const isPlo = prog.gametype.startsWith('PLO')
    const remFlopEff = Math.max(1, prog.depth - prog.potBb / 2)
    const bet33 = r1(Math.min(remFlopEff, prog.potBb * 0.33))
    const bet75 = r1(Math.min(remFlopEff, prog.potBb * 0.75))
    const betLarge = r1(Math.min(remFlopEff, prog.potBb * (isPlo ? 1.0 : 1.25)))
    const largeFlopLine = isPlo ? 'X-B100' : 'X-B125'
    const xr33 = r1(Math.min(remFlopEff, isPlo ? prog.potBb + 3 * bet33 : remFlopEff, Math.max(bet33 * 2.2, bet33 * 3)))
    const xrCallDiff = r1(Math.max(0.5, xr33 - bet33))

    for (let idx = task.flopStart; idx < task.flopEnd; idx++) {
      const flop = CANONICAL_85_FLOPS[idx]!
      const info = classifyFlopCached(flop)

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
        isOop: true,
      })
      emitNode(encodeNodeRow(n0.payload, zstdLevel))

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
        isOop: false,
      })
      emitNode(encodeNodeRow(n1.payload, zstdLevel))

      emitNode(
        encodeNodeRow(
          buildPostflopSpotPayload({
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
            potBb: r1(prog.potBb + bet33),
            oopRangeCutoff: prog.oopCut,
            ipRangeCutoff: prog.ipCut,
            isFacingBet: true,
            betFacingBb: bet33,
            isOop: true,
          }).payload,
          zstdLevel,
        ),
      )

      if (!compactPreview) {
        emitNode(
          encodeNodeRow(
            buildPostflopSpotPayload({
              gametype: prog.gametype,
              stackBb: prog.depth,
              preflopActions: prog.preflop,
              flopActions: 'X-B75',
              board: flop,
              street: 'flop',
              historySpot: 2,
              actorPos: prog.actorOop,
              villainPos: prog.actorIp,
              potType: prog.potType,
              potBb: r1(prog.potBb + bet75),
              oopRangeCutoff: prog.oopCut,
              ipRangeCutoff: prog.ipCut,
              isFacingBet: true,
              betFacingBb: bet75,
              isOop: true,
            }).payload,
            zstdLevel,
          ),
        )

        emitNode(
          encodeNodeRow(
            buildPostflopSpotPayload({
              gametype: prog.gametype,
              stackBb: prog.depth,
              preflopActions: prog.preflop,
              flopActions: largeFlopLine,
              board: flop,
              street: 'flop',
              historySpot: 2,
              actorPos: prog.actorOop,
              villainPos: prog.actorIp,
              potType: prog.potType,
              potBb: r1(prog.potBb + betLarge),
              oopRangeCutoff: prog.oopCut,
              ipRangeCutoff: prog.ipCut,
              isFacingBet: true,
              betFacingBb: betLarge,
              isOop: true,
            }).payload,
            zstdLevel,
          ),
        )

        emitNode(
          encodeNodeRow(
            buildPostflopSpotPayload({
              gametype: prog.gametype,
              stackBb: prog.depth,
              preflopActions: prog.preflop,
              flopActions: `X-B33-R${xr33}`,
              board: flop,
              street: 'flop',
              historySpot: 3,
              actorPos: prog.actorIp,
              villainPos: prog.actorOop,
              potType: prog.potType,
              potBb: r1(prog.potBb + bet33 + xr33),
              oopRangeCutoff: Math.min(0.84, prog.oopCut + 0.08),
              ipRangeCutoff: Math.min(0.84, prog.ipCut + 0.04),
              isFacingBet: true,
              betFacingBb: xrCallDiff,
              isOop: false,
            }).payload,
            zstdLevel,
          ),
        )

        emitNode(
          encodeNodeRow(
            buildPostflopSpotPayload({
              gametype: prog.gametype,
              stackBb: prog.depth,
              preflopActions: prog.preflop,
              flopActions: 'B33',
              board: flop,
              street: 'flop',
              historySpot: 1,
              actorPos: prog.actorIp,
              villainPos: prog.actorOop,
              potType: prog.potType,
              potBb: r1(prog.potBb + bet33),
              oopRangeCutoff: prog.oopCut,
              ipRangeCutoff: prog.ipCut,
              isFacingBet: true,
              betFacingBb: bet33,
              isOop: false,
            }).payload,
            zstdLevel,
          ),
        )
      }

      const freqs: Record<string, number> = {}
      for (const a of n1.payload.actions) freqs[a.code] = a.totalFreq
      emitReport([
        prog.gametype,
        String(prog.depth),
        prog.preflop,
        flop,
        info.suitClass,
        info.pairClass,
        info.connClass,
        info.highCard,
        info.midCard,
        info.lowCard,
        idx < 25 ? 1 : 0,
        idx < 49 ? 1 : 0,
        1,
        n1.oopEqAvg,
        n1.ipEqAvg,
        n1.oopEvAvg,
        n1.ipEvAvg,
        prog.potBb,
        JSON.stringify(freqs),
      ])
    }
    return
  }

  // Turn & River task
  const turnCardsPerFlop = compactPreview ? 2 : 8
  const flopLines = compactPreview
    ? (['X-B33-C'] as const)
    : (['X-X', 'X-B33-C', 'X-B75-C', 'B33-C'] as const)

  for (let fIdx = task.flopStart; fIdx < task.flopEnd; fIdx++) {
    const flop = CANONICAL_85_FLOPS[fIdx]!
    const turnCards = selectCanonicalTurnCards(flop, turnCardsPerFlop)

    for (let tIdx = 0; tIdx < turnCards.length; tIdx++) {
      const turnBoard = flop + turnCards[tIdx]!
      for (const fLine of flopLines) {
        const turnPot = computeStreetPot(prog.potBb, prog.depth, fLine)
        const remTurnEff = Math.max(0.5, prog.depth - turnPot / 2)
        if (remTurnEff <= 0.6) continue

        const turnRootHs = fLine.split('-').length
        const cutBump = fLine === 'X-X' ? 0.02 : fLine === 'X-B75-C' ? 0.08 : 0.05
        const tOopCut = Math.min(0.84, prog.oopCut + cutBump)
        const tIpCut = Math.min(0.84, prog.ipCut + cutBump)

        emitNode(
          encodeNodeRow(
            buildPostflopSpotPayload({
              gametype: prog.gametype,
              stackBb: prog.depth,
              preflopActions: prog.preflop,
              flopActions: fLine,
              turnActions: '',
              board: turnBoard,
              street: 'turn',
              historySpot: turnRootHs,
              actorPos: prog.actorOop,
              villainPos: prog.actorIp,
              potType: prog.potType,
              potBb: turnPot,
              oopRangeCutoff: tOopCut,
              ipRangeCutoff: tIpCut,
              isFacingBet: false,
              isOop: true,
            }).payload,
            zstdLevel,
          ),
        )

        if (!compactPreview) {
          emitNode(
            encodeNodeRow(
              buildPostflopSpotPayload({
                gametype: prog.gametype,
                stackBb: prog.depth,
                preflopActions: prog.preflop,
                flopActions: fLine,
                turnActions: 'X',
                board: turnBoard,
                street: 'turn',
                historySpot: 1,
                actorPos: prog.actorIp,
                villainPos: prog.actorOop,
                potType: prog.potType,
                potBb: turnPot,
                oopRangeCutoff: tOopCut,
                ipRangeCutoff: tIpCut,
                isFacingBet: false,
                isOop: false,
              }).payload,
              zstdLevel,
            ),
          )

          const tB33 = r1(Math.min(remTurnEff, turnPot * 0.33))
          emitNode(
            encodeNodeRow(
              buildPostflopSpotPayload({
                gametype: prog.gametype,
                stackBb: prog.depth,
                preflopActions: prog.preflop,
                flopActions: fLine,
                turnActions: 'X-B33',
                board: turnBoard,
                street: 'turn',
                historySpot: 2,
                actorPos: prog.actorOop,
                villainPos: prog.actorIp,
                potType: prog.potType,
                potBb: r1(turnPot + tB33),
                oopRangeCutoff: tOopCut,
                ipRangeCutoff: tIpCut,
                isFacingBet: true,
                betFacingBb: tB33,
                isOop: true,
              }).payload,
              zstdLevel,
            ),
          )

          const tB75 = r1(Math.min(remTurnEff, turnPot * 0.75))
          emitNode(
            encodeNodeRow(
              buildPostflopSpotPayload({
                gametype: prog.gametype,
                stackBb: prog.depth,
                preflopActions: prog.preflop,
                flopActions: fLine,
                turnActions: 'X-B75',
                board: turnBoard,
                street: 'turn',
                historySpot: 2,
                actorPos: prog.actorOop,
                villainPos: prog.actorIp,
                potType: prog.potType,
                potBb: r1(turnPot + tB75),
                oopRangeCutoff: tOopCut,
                ipRangeCutoff: tIpCut,
                isFacingBet: true,
                betFacingBb: tB75,
                isOop: true,
              }).payload,
              zstdLevel,
            ),
          )
        }

        const riverAllowed =
          prog.riverEnabled &&
          (compactPreview
            ? fIdx < 3 && tIdx === 0 && fLine === 'X-B33-C'
            : fIdx < 10 && tIdx < 4 && (fLine === 'X-B33-C' || fLine === 'X-X'))

        if (riverAllowed) {
          const riverCards = selectCanonicalRiverCards(turnBoard, compactPreview ? 1 : 3)
          const riverTurnLines = compactPreview ? (['X-B75-C'] as const) : (['X-X', 'X-B33-C', 'X-B75-C'] as const)

          for (const rc of riverCards) {
            const riverBoard = turnBoard + rc
            for (const tLine of riverTurnLines) {
              const riverPot = computeStreetPot(turnPot, prog.depth, tLine)
              const remRiverEff = Math.max(0.5, prog.depth - riverPot / 2)
              if (remRiverEff <= 0.5) continue

              const riverRootHs = fLine.split('-').length + tLine.split('-').length
              const rCutBump = tLine === 'X-X' ? 0.02 : tLine === 'X-B75-C' ? 0.08 : 0.05
              const rOopCut = Math.min(0.86, tOopCut + rCutBump)
              const rIpCut = Math.min(0.86, tIpCut + rCutBump)

              emitNode(
                encodeNodeRow(
                  buildPostflopSpotPayload({
                    gametype: prog.gametype,
                    stackBb: prog.depth,
                    preflopActions: prog.preflop,
                    flopActions: fLine,
                    turnActions: tLine,
                    riverActions: '',
                    board: riverBoard,
                    street: 'river',
                    historySpot: riverRootHs,
                    actorPos: prog.actorOop,
                    villainPos: prog.actorIp,
                    potType: prog.potType,
                    potBb: riverPot,
                    oopRangeCutoff: rOopCut,
                    ipRangeCutoff: rIpCut,
                    isFacingBet: false,
                    isOop: true,
                  }).payload,
                  zstdLevel,
                ),
              )

              if (!compactPreview) {
                emitNode(
                  encodeNodeRow(
                    buildPostflopSpotPayload({
                      gametype: prog.gametype,
                      stackBb: prog.depth,
                      preflopActions: prog.preflop,
                      flopActions: fLine,
                      turnActions: tLine,
                      riverActions: 'X',
                      board: riverBoard,
                      street: 'river',
                      historySpot: 1,
                      actorPos: prog.actorIp,
                      villainPos: prog.actorOop,
                      potType: prog.potType,
                      potBb: riverPot,
                      oopRangeCutoff: rOopCut,
                      ipRangeCutoff: rIpCut,
                      isFacingBet: false,
                      isOop: false,
                    }).payload,
                    zstdLevel,
                  ),
                )

                const rB75 = r1(Math.min(remRiverEff, riverPot * 0.75))
                emitNode(
                  encodeNodeRow(
                    buildPostflopSpotPayload({
                      gametype: prog.gametype,
                      stackBb: prog.depth,
                      preflopActions: prog.preflop,
                      flopActions: fLine,
                      turnActions: tLine,
                      riverActions: 'X-B75',
                      board: riverBoard,
                      street: 'river',
                      historySpot: 2,
                      actorPos: prog.actorOop,
                      villainPos: prog.actorIp,
                      potType: prog.potType,
                      potBb: r1(riverPot + rB75),
                      oopRangeCutoff: rOopCut,
                      ipRangeCutoff: rIpCut,
                      isFacingBet: true,
                      betFacingBb: rB75,
                      isOop: true,
                    }).payload,
                    zstdLevel,
                  ),
                )
              }
            }
          }
        }
      }
    }
  }
}

if (!Bun.isMainThread) {
  const workerSelf = globalThis as unknown as {
    onmessage: ((e: MessageEvent) => void) | null
    postMessage: (msg: unknown) => void
  }
  workerSelf.onmessage = (e: MessageEvent) => {
    const msg = e.data as { type: string; task?: WorkTask }
    if (msg.type !== 'runTask' || !msg.task) return
    let nodes: RawNodeRow[] = []
    let reports: RawReportRow[] = []
    runProgramTask(
      msg.task,
      (row) => {
        nodes.push(row)
        if (nodes.length >= 250) {
          workerSelf.postMessage({ type: 'batch', nodes, reports })
          nodes = []
          reports = []
        }
      },
      (rep) => {
        reports.push(rep)
      },
    )
    if (nodes.length > 0 || reports.length > 0) {
      workerSelf.postMessage({ type: 'batch', nodes, reports })
    }
    workerSelf.postMessage({ type: 'taskDone' })
  }
}

async function runTasksWithWorkers(
  tasks: WorkTask[],
  workerCount: number,
  onNode: (row: RawNodeRow) => void,
  onReport: (row: RawReportRow) => void,
): Promise<void> {
  if (tasks.length === 0) return
  const count = Math.min(workerCount, tasks.length)
  let cursor = 0
  let completed = 0

  await new Promise<void>((resolve, reject) => {
    const workers: Worker[] = []
    let settled = false
    const cleanup = () => {
      for (const w of workers) {
        try {
          w.terminate()
        } catch {}
      }
    }

    for (let i = 0; i < count; i++) {
      const w = new Worker(new URL('./baseline-gto-generator.ts', import.meta.url).href)
      workers.push(w)

      const dispatchNext = () => {
        if (settled) return
        if (cursor < tasks.length) {
          const task = tasks[cursor++]!
          w.postMessage({ type: 'runTask', task })
        }
      }

      w.onmessage = (e: MessageEvent) => {
        const msg = e.data as { type: string; nodes?: RawNodeRow[]; reports?: RawReportRow[] }
        if (msg.type === 'batch') {
          if (msg.nodes) {
            for (let k = 0; k < msg.nodes.length; k++) onNode(msg.nodes[k]!)
          }
          if (msg.reports) {
            for (let k = 0; k < msg.reports.length; k++) onReport(msg.reports[k]!)
          }
        } else if (msg.type === 'taskDone') {
          completed++
          if (completed >= tasks.length) {
            settled = true
            cleanup()
            resolve()
          } else {
            dispatchNext()
          }
        }
      }

      w.onerror = (err) => {
        if (!settled) {
          settled = true
          cleanup()
          reject(err instanceof Error ? err : new Error(String(err.message || err)))
        }
      }

      dispatchNext()
    }
  })
}

type BaselineOptions = { outPath?: string; compactPreview?: boolean; skipVacuum?: boolean }

export async function buildBaselineLibrary(options: BaselineOptions = {}) {
  const outPath = options.outPath ?? path.resolve(import.meta.dirname, '../data/gto-library.sqlite')
  const summary = await publishGtoLibrary(outPath, (stagedPath) => writeBaselineLibrary(stagedPath, options))
  return { ...summary, outPath }
}

export async function writeBaselineLibrary(outPath: string, options: BaselineOptions) {
  if (fs.existsSync(outPath)) throw new Error(`Baseline destination already exists: ${outPath}`)
  const handles = openGtoLibrarySqlite(outPath, { readonly: false })
  try {
    return await populateBaselineLibrary(outPath, options, handles)
  } finally {
    handles.sqlite.close()
    Bun.gc(true)
  }
}

async function populateBaselineLibrary(
  outPath: string, options: BaselineOptions, { sqlite, db }: ReturnType<typeof openGtoLibrarySqlite>,
) {
  const compactPreview = Boolean(options.compactPreview)
  const startedAt = Date.now()
  sqlite.exec('PRAGMA journal_mode = OFF; PRAGMA synchronous = OFF; PRAGMA temp_store = MEMORY; PRAGMA cache_size = -131072;')

  const insertNodeStmt = sqlite.prepare(
    `INSERT OR IGNORE INTO gto_nodes (
      spot_key, gametype, depth, preflop_actions, flop_actions, turn_actions, river_actions,
      board, history_spot, street, actor_pos, villain_pos, pot_type, pot_bb, stack_bb, payload_zstd
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  )
  const insertReportStmt = sqlite.prepare(
    `INSERT INTO gto_flop_reports (
      gametype, depth, preflop_actions, flop, suit_class, pair_class, conn_class,
      high_card, mid_card, low_card, subset_25, subset_49, subset_85,
      oop_eq, ip_eq, oop_ev, ip_ev, pot_bb, action_freqs_json
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  )

  const seenKeys = new Set<string>()
  const modeNodeCounts = new Map<string, number>()
  const modeSpotKeys = new Map<string, Set<string>>()
  for (const m of GAME_MODES_CATALOG) {
    modeNodeCounts.set(m.id, 0)
    modeSpotKeys.set(m.id, new Set())
  }

  let totalNodes = 0
  let totalReportRows = 0

  let nodeBatch: RawNodeRow[] = []
  let reportBatch: RawReportRow[] = []

  const flushNodes = sqlite.transaction((items: RawNodeRow[]) => {
    for (let i = 0; i < items.length; i++) insertNodeStmt.run(...items[i]!)
  })

  const flushReports = sqlite.transaction((items: RawReportRow[]) => {
    for (let i = 0; i < items.length; i++) insertReportStmt.run(...items[i]!)
  })

  const acceptRawNode = (row: RawNodeRow) => {
    const [, gametype, depth, preflopActions, flopActions, turnActions, riverActions, board, historySpot] = row
    const lookupKey = `${gametype}|${depth}|${preflopActions}|${flopActions}|${turnActions}|${riverActions}|${board}|${historySpot}`
    if (seenKeys.has(lookupKey)) return
    seenKeys.add(lookupKey)

    modeNodeCounts.set(gametype, (modeNodeCounts.get(gametype) ?? 0) + 1)
    const rootSpotId = board ? `${depth}|${preflopActions}|${board.slice(0, 6)}` : `${depth}|${preflopActions}`
    modeSpotKeys.get(gametype)?.add(rootSpotId)

    totalNodes++
    nodeBatch.push(row)
    if (nodeBatch.length >= 1000) {
      flushNodes(nodeBatch)
      nodeBatch = []
    }
  }

  const acceptRawReport = (row: RawReportRow) => {
    totalReportRows++
    reportBatch.push(row)
    if (reportBatch.length >= 1000) {
      flushReports(reportBatch)
      reportBatch = []
    }
  }

  // 1. Preflop Matrix Nodes across all 19 Game Modes & 65 Depths
  const modeDepths: Array<{ id: string; depths: number[] }> = compactPreview
    ? [
        { id: 'Cash6mGeneral_6mNL25R25', depths: [30] },
        { id: 'Cash6mGeneral_6mNL50R50', depths: [100] },
        { id: 'Cash6mGeneral_6mNL100R100', depths: [100] },
        { id: 'Cash6mGeneral_6mNL500R500', depths: [100] },
        { id: 'Cash6mSimple_6mNL50R50', depths: [100] },
        { id: 'Cash6mResearch_6mNL500R500', depths: [100] },
        { id: 'Cash4mGeneral_4mNL50R50', depths: [100] },
        { id: 'Cash4mGeneral_4mNL100R100', depths: [100] },
        { id: 'CashHuGeneral_HuNL100R100', depths: [100] },
        { id: 'Cash9mAnte_9mNL100R100', depths: [100] },
        { id: 'Cash6mStraddleAnte_6mNL100', depths: [100] },
        { id: 'Mtt8mClassic_Ante40', depths: [40] },
        { id: 'Mtt8mClassic_Regular25', depths: [25] },
        { id: 'Mtt8mAnte_60bb', depths: [60] },
        { id: 'Mtt8mPko_Pko40', depths: [40] },
        { id: 'Spins3mGeneral_NoLimp', depths: [20] },
        { id: 'HuSngGeneral_Hu20', depths: [20] },
        { id: 'PLO4Cash6m500zSimpleAI', depths: [100] },
        { id: 'PLO5Cash6m500zSimpleAI', depths: [100] },
      ]
    : [
        { id: 'Cash6mGeneral_6mNL25R25', depths: [20, 30, 50, 100] },
        { id: 'Cash6mGeneral_6mNL50R50', depths: [20, 30, 50, 100, 150, 200] },
        { id: 'Cash6mGeneral_6mNL100R100', depths: [30, 50, 100, 150, 200] },
        { id: 'Cash6mGeneral_6mNL500R500', depths: [50, 100, 150, 200] },
        { id: 'Cash6mSimple_6mNL50R50', depths: [50, 100, 200] },
        { id: 'Cash6mResearch_6mNL500R500', depths: [100, 150, 200] },
        { id: 'Cash4mGeneral_4mNL50R50', depths: [50, 100, 200] },
        { id: 'Cash4mGeneral_4mNL100R100', depths: [50, 100] },
        { id: 'CashHuGeneral_HuNL100R100', depths: [50, 100, 200] },
        { id: 'Cash9mAnte_9mNL100R100', depths: [50, 100, 150] },
        { id: 'Cash6mStraddleAnte_6mNL100', depths: [100, 200] },
        { id: 'Mtt8mClassic_Ante40', depths: [15, 25, 40, 60, 72] },
        { id: 'Mtt8mClassic_Regular25', depths: [15, 25, 40] },
        { id: 'Mtt8mAnte_60bb', depths: [25, 40, 60, 72] },
        { id: 'Mtt8mPko_Pko40', depths: [15, 25, 40, 60, 72] },
        { id: 'Spins3mGeneral_NoLimp', depths: [15, 20, 25] },
        { id: 'HuSngGeneral_Hu20', depths: [15, 20, 25] },
        { id: 'PLO4Cash6m500zSimpleAI', depths: [50, 100] },
        { id: 'PLO5Cash6m500zSimpleAI', depths: [50, 100] },
      ]

  const modeById = new Map(GAME_MODES_CATALOG.map((m) => [m.id, m]))
  const preflopZstdLevel = 3
  for (const { id, depths } of modeDepths) {
    const mode = modeById.get(id)!
    for (const depth of depths) {
      const specs = buildPreflopSpecsForMode(mode, depth, compactPreview)
      for (const s of specs) acceptRawNode(encodeNodeRow(buildPreflopSpotPayload(id, depth, s), preflopZstdLevel))
    }
  }

  // 2. Build Postflop Flop + Turn + River Tasks
  const flopLimit = compactPreview ? 25 : 85
  const progCount = compactPreview ? 12 : POSTFLOP_PROGRAMS.length
  const tasks: WorkTask[] = []

  for (let pIdx = 0; pIdx < progCount; pIdx++) {
    const prog = POSTFLOP_PROGRAMS[pIdx]!
    const totalFlops = Math.min(prog.flopCount, flopLimit)
    const flopStep = compactPreview ? totalFlops : 25
    for (let s = 0; s < totalFlops; s += flopStep) {
      tasks.push({
        kind: 'flop',
        progIdx: pIdx,
        flopStart: s,
        flopEnd: Math.min(totalFlops, s + flopStep),
        compactPreview,
      })
    }

    if (prog.turnEnabled) {
      const turnFlopCount = compactPreview ? 3 : 25
      const turnStep = compactPreview ? turnFlopCount : prog.riverEnabled ? 5 : 10
      for (let s = 0; s < turnFlopCount; s += turnStep) {
        tasks.push({
          kind: 'turnRiver',
          progIdx: pIdx,
          flopStart: s,
          flopEnd: Math.min(turnFlopCount, s + turnStep),
          compactPreview,
        })
      }
    }
  }

  const workerCount = compactPreview ? 1 : Math.min(10, Math.max(2, os.cpus().length - 1))
  if (workerCount > 1 && Bun.isMainThread) {
    await runTasksWithWorkers(tasks, workerCount, acceptRawNode, acceptRawReport)
  } else {
    for (const task of tasks) {
      runProgramTask(task, acceptRawNode, acceptRawReport)
    }
  }

  if (nodeBatch.length > 0) flushNodes(nodeBatch)
  if (reportBatch.length > 0) flushReports(reportBatch)

  const gameModesRows: Array<typeof gtoGameModes.$inferInsert> = GAME_MODES_CATALOG.map(({ id, ...m }) => ({
    ...m,
    modeKey: id,
    nodeCount: modeNodeCounts.get(id) ?? 0,
    spotCount: modeSpotKeys.get(id)?.size ?? 0,
  }))
  db.insert(gtoGameModes).values(gameModesRows).run()

  if (!options.skipVacuum) sqlite.exec('VACUUM;')
  sqlite.exec('PRAGMA journal_mode = DELETE; PRAGMA synchronous = FULL;')
  insertNodeStmt.finalize()
  insertReportStmt.finalize()

  const stat = fs.statSync(outPath)
  const sizeMb = Number((stat.size / (1024 * 1024)).toFixed(2))
  return {
    ok: true,
    outPath,
    compactPreview,
    gameModes: gameModesRows.length,
    nodes: totalNodes,
    flopReportRows: totalReportRows,
    sizeBytes: stat.size,
    sizeMb,
    elapsedMs: Date.now() - startedAt,
  }
}

if (import.meta.main && Bun.isMainThread) {
  const args = process.argv.slice(2)
  const compactPreview = args.includes('--compact-preview')
  const outIdx = args.indexOf('--out')
  const outPath = outIdx >= 0 && args[outIdx + 1] ? path.resolve(args[outIdx + 1]!) : undefined
  const summary = await buildBaselineLibrary({ outPath, compactPreview })
  console.log(JSON.stringify(summary))
}
