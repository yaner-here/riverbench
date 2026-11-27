import { readFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { atomicJSON } from './batch.ts'
import { hashValue, inspectModel, integer, list, object, parseJob, parseSpotKey, real, resource,
  sha256, text, validateOutput, type SolverBackend } from './batch-validation.ts'
import { legalLegacyLabel, legalPostflopLegacyLabel } from './legacy-actions.ts'

const ranks = '23456789TJQKA'
const suits = 'cdhs'

const S4_PERMS: ReadonlyArray<readonly [number, number, number, number]> = [
  [0, 1, 2, 3], [0, 1, 3, 2], [0, 2, 1, 3], [0, 2, 3, 1], [0, 3, 1, 2], [0, 3, 2, 1],
  [1, 0, 2, 3], [1, 0, 3, 2], [1, 2, 0, 3], [1, 2, 3, 0], [1, 3, 0, 2], [1, 3, 2, 0],
  [2, 0, 1, 3], [2, 0, 3, 1], [2, 1, 0, 3], [2, 1, 3, 0], [2, 3, 0, 1], [2, 3, 1, 0],
  [3, 0, 1, 2], [3, 0, 2, 1], [3, 1, 0, 2], [3, 1, 2, 0], [3, 2, 0, 1], [3, 2, 1, 0],
]

type Hand = { cards: string[]; weight: number }
type Seat = { stack: number; streetCommitted: number; folded: boolean; hands: Hand[] }
type TraceStep = { seat: number; action: string; legacyAction: string }
type ProjectInput = {
  startingRanges: Seat[]
  trace: TraceStep[]
  board: string[]
  strategy: unknown[]
  chipsPerBb: number
  runoutDeck?: string[]
  variant?: 'nlhe' | 'plo4' | 'plo5'
  buckets?: number
  unseenStrategy?: 'error' | 'uniform'
  expectedTargetActor?: number
}

export type MultiStreetStep =
  | {
      kind: 'action'
      seat: number
      action: string
      legacyAction?: string
      potBeforeChips?: number
      currentPriceChips?: number
    }
  | {
      kind: 'deal'
      cards: string[]
    }

export type MultiStreetProjectInput = {
  startingRanges: Seat[]
  initialBoard?: string[]
  steps: MultiStreetStep[]
  chipsPerBb: number
  strategy: unknown[]
  runoutDeck?: string[]
  minRelativeWeight?: number
  variant?: 'nlhe' | 'plo4' | 'plo5'
  buckets?: number
  unseenStrategy?: 'error' | 'uniform'
  expectedTargetActor?: number
}

type WorkingHand = { cards: string[]; codes: number[]; key: string; mask: bigint; logWeight: number }

function code(card: string) {
  if (!/^[2-9TJQKA][cdhs]$/.test(card)) throw new Error(`Invalid card ${card}`)
  return ranks.indexOf(card[0]!) * 4 + suits.indexOf(card[1]!)
}

function remapSuit(c: number, perm: readonly [number, number, number, number]): number {
  return (c & ~3) | perm[c & 3]!
}

function tupleLess(a: number[], b: number[]): boolean {
  const len = Math.min(a.length, b.length)
  for (let i = 0; i < len; i++) {
    if (a[i]! !== b[i]!) return a[i]! < b[i]!
  }
  return a.length < b.length
}

function bestSuitPerm(privateCodes: readonly number[], initBoardCodes: readonly number[], fullBoardCodes: readonly number[]) {
  let bestPerm = S4_PERMS[0]!
  let bestTuple: number[] | null = null
  for (const p of S4_PERMS) {
    const out: number[] = []
    if (initBoardCodes.length === 0) {
      const h = privateCodes.map((c) => remapSuit(c, p)).sort((a, b) => a - b)
      out.push(...h)
      if (fullBoardCodes.length >= 3) {
        const flop = [remapSuit(fullBoardCodes[0]!, p), remapSuit(fullBoardCodes[1]!, p), remapSuit(fullBoardCodes[2]!, p)].sort((a, b) => a - b)
        out.push(...flop)
      }
      for (let i = 3; i < fullBoardCodes.length; i++) out.push(remapSuit(fullBoardCodes[i]!, p))
    } else {
      const flop = [remapSuit(initBoardCodes[0]!, p), remapSuit(initBoardCodes[1]!, p), remapSuit(initBoardCodes[2]!, p)].sort((a, b) => a - b)
      out.push(...flop)
      for (let i = 3; i < initBoardCodes.length; i++) out.push(remapSuit(initBoardCodes[i]!, p))
      const h = privateCodes.map((c) => remapSuit(c, p)).sort((a, b) => a - b)
      out.push(...h)
      for (let i = initBoardCodes.length; i < fullBoardCodes.length; i++) out.push(remapSuit(fullBoardCodes[i]!, p))
    }
    if (!bestTuple || tupleLess(out, bestTuple)) {
      bestTuple = out
      bestPerm = p
    }
  }
  return bestPerm
}

function remapPublicHistory(rawHistory: string, initBoardSize: number, perm: readonly [number, number, number, number]): string {
  if (!rawHistory) return ''
  const segments = rawHistory.split('/')
  let out = ''
  let idx = 1
  if (initBoardSize >= 3 && segments.length > initBoardSize) {
    const flop = [
      remapSuit(Number(segments[1]), perm),
      remapSuit(Number(segments[2]), perm),
      remapSuit(Number(segments[3]), perm),
    ].sort((a, b) => a - b)
    for (const c of flop) out += `/${c}`
    for (let i = 4; i <= initBoardSize; i++) out += `/${remapSuit(Number(segments[i]), perm)}`
    idx = initBoardSize + 1
  }
  for (; idx < segments.length; idx++) {
    const seg = segments[idx]!
    if (seg.startsWith('board,')) {
      const mapped = seg.slice(6).split(',').map((t) => remapSuit(Number(t), perm))
      if (mapped.length === 3) mapped.sort((a, b) => a - b)
      out += `/board,${mapped.join(',')}`
    } else {
      out += `/${seg}`
    }
  }
  return out
}

export function canonicalInformationSetKey(
  handCodes: readonly number[],
  initBoardCodes: readonly number[],
  fullBoardCodes: readonly number[],
  rawHistory: string,
): string {
  const perm = bestSuitPerm(handCodes, initBoardCodes, fullBoardCodes)
  const mappedHand = handCodes.map((c) => remapSuit(c, perm)).sort((a, b) => a - b)
  return `C:${mappedHand.join(',')},|${remapPublicHistory(rawHistory, initBoardCodes.length, perm)}`
}

const cardRank = (c: number) => Math.floor(c / 4) + 2
const cardSuit = (c: number) => c & 3
const FIVE_DENOM = 15 * 15 * 15 * 15 * 15
const FIVE_BOUNDS = [0.0, 0.28, 0.58, 0.74, 0.84, 0.9, 0.95, 0.985, 0.997, 1.0] as const

function quickFiveScore(cards5: readonly [number, number, number, number, number]): number {
  const counts = new Int32Array(15)
  let flush = true
  const s0 = cardSuit(cards5[0])
  for (const c of cards5) {
    counts[cardRank(c)]!++
    if (cardSuit(c) !== s0) flush = false
  }
  let straight = 0
  let run = 0
  for (let r = 2; r <= 14; r++) {
    run = counts[r]! > 0 ? run + 1 : 0
    if (run >= 5) straight = r
  }
  if (!straight && counts[14] && counts[2] && counts[3] && counts[4] && counts[5]) straight = 5

  let four = 0
  let three = 0
  const pairs: number[] = []
  const singles: number[] = []
  for (let r = 14; r >= 2; r--) {
    const cnt = counts[r]!
    if (cnt === 4) four = r
    else if (cnt === 3) three = r
    else if (cnt === 2) pairs.push(r)
    else if (cnt === 1) singles.push(r)
  }
  const pack = (cat: number, a = 0, b = 0, c = 0, d = 0, e = 0) =>
    ((((cat * 15 + a) * 15 + b) * 15 + c) * 15 + d) * 15 + e
  if (flush && straight) return pack(8, straight)
  if (four) return pack(7, four, singles[0] ?? 0)
  if (three && pairs.length > 0) return pack(6, three, pairs[0] ?? 0)
  if (flush) return pack(5, singles[0] ?? 0, singles[1] ?? 0, singles[2] ?? 0, singles[3] ?? 0, singles[4] ?? 0)
  if (straight) return pack(4, straight)
  if (three) return pack(3, three, singles[0] ?? 0, singles[1] ?? 0)
  if (pairs.length === 2) return pack(2, pairs[0] ?? 0, pairs[1] ?? 0, singles[0] ?? 0)
  if (pairs.length === 1) return pack(1, pairs[0] ?? 0, singles[0] ?? 0, singles[1] ?? 0, singles[2] ?? 0)
  return pack(0, singles[0] ?? 0, singles[1] ?? 0, singles[2] ?? 0, singles[3] ?? 0, singles[4] ?? 0)
}

function normalizeFiveScore(raw: number): number {
  const cat = Math.floor(raw / FIVE_DENOM)
  const sub = (raw % FIVE_DENOM) / FIVE_DENOM
  const lo = FIVE_BOUNDS[Math.min(cat, 8)]!
  const hi = FIVE_BOUNDS[Math.min(cat + 1, 9)]!
  return Math.max(0.0, Math.min(0.999999, lo + (hi - lo) * sub))
}

function preflopStrengthNlhe(hand: readonly number[]): number {
  const r0 = cardRank(hand[0]!)
  const r1 = cardRank(hand[1]!)
  const hi = Math.max(r0, r1)
  const lo = Math.min(r0, r1)
  const suited = cardSuit(hand[0]!) === cardSuit(hand[1]!)
  if (hi === lo) return Math.max(0.0, Math.min(0.999, 0.54 + ((hi - 2) / 12.0) * 0.45))
  const gap = hi - lo
  let s = (hi - 2) * 0.034 + (lo - 2) * 0.022
  if (suited) s += 0.085
  if (gap === 1) s += 0.048
  else if (gap === 2) s += 0.03
  else if (gap === 3) s += 0.014
  else if (gap >= 6) s -= 0.04
  if (hi === 14 && lo <= 5 && suited) s += 0.045
  return Math.max(0.01, Math.min(0.95, s))
}

function preflopStrengthOmaha(hand: readonly number[]): number {
  const rankCounts = new Int32Array(15)
  const suitCounts = [0, 0, 0, 0]
  const suitBestRank = [0, 0, 0, 0]
  const hrs: number[] = []
  for (const c of hand) {
    const r = cardRank(c)
    const s = cardSuit(c)
    rankCounts[r]!++
    suitCounts[s]!++
    suitBestRank[s] = Math.max(suitBestRank[s]!, r)
    hrs.push(r)
  }
  hrs.sort((a, b) => b - a)
  let score = 0.0
  const topK = Math.min(4, hrs.length)
  for (let i = 0; i < topK; i++) {
    score += ((hrs[i]! - 2) / 12.0) * (i < 2 ? 0.14 : 0.08)
  }
  let bestPair = 0
  let secondPair = 0
  let hasTripsOrQuads = false
  for (let r = 14; r >= 2; r--) {
    if (rankCounts[r]! >= 3) hasTripsOrQuads = true
    if (rankCounts[r]! === 2) {
      if (!bestPair) bestPair = r
      else if (!secondPair) secondPair = r
    }
  }
  if (bestPair) score += 0.08 + ((bestPair - 2) / 12.0) * 0.18
  if (secondPair) score += 0.05 + ((secondPair - 2) / 12.0) * 0.06
  if (hasTripsOrQuads) score -= 0.14

  let twoPlusSuits = 0
  let nutSuitBonus = 0.0
  for (let s = 0; s < 4; s++) {
    if (suitCounts[s]! >= 2) {
      twoPlusSuits++
      nutSuitBonus += 0.03 + ((suitBestRank[s]! - 2) / 12.0) * 0.055
      if (suitCounts[s]! >= 3) score -= 0.045 * (suitCounts[s]! - 2)
    }
  }
  score += nutSuitBonus
  if (twoPlusSuits >= 2) score += 0.07

  const uniqueRanks = [...new Set(hrs)]
  if (uniqueRanks.length >= 4) {
    let bestSpan = 99
    for (let i = 0; i + 3 < uniqueRanks.length; i++) {
      bestSpan = Math.min(bestSpan, uniqueRanks[i]! - uniqueRanks[i + 3]!)
    }
    if (bestSpan === 3) score += 0.14
    else if (bestSpan === 4) score += 0.095
    else if (bestSpan === 5) score += 0.05
  }
  return Math.max(0.01, Math.min(0.995, score))
}

function postflopStrength(variant: 'nlhe' | 'plo4' | 'plo5', hand: readonly number[], board: readonly number[]): number {
  let bestMade = 0
  if (variant === 'nlhe') {
    const all = [...board, ...hand]
    const n = all.length
    for (let a = 0; a + 4 < n; a++)
      for (let b = a + 1; b + 3 < n; b++)
        for (let c = b + 1; c + 2 < n; c++)
          for (let d = c + 1; d + 1 < n; d++)
            for (let e = d + 1; e < n; e++)
              bestMade = Math.max(bestMade, quickFiveScore([all[a]!, all[b]!, all[c]!, all[d]!, all[e]!]))
  } else {
    for (let a = 0; a + 1 < hand.length; a++)
      for (let b = a + 1; b < hand.length; b++)
        for (let c = 0; c + 2 < board.length; c++)
          for (let d = c + 1; d + 1 < board.length; d++)
            for (let e = d + 1; e < board.length; e++)
              bestMade = Math.max(bestMade, quickFiveScore([hand[a]!, hand[b]!, board[c]!, board[d]!, board[e]!]))
  }
  if (board.length === 5) return normalizeFiveScore(bestMade)
  const made = normalizeFiveScore(bestMade)

  let draw = 0.0
  const boardSuits = [0, 0, 0, 0]
  const handSuits = [0, 0, 0, 0]
  const handSuitTop = [0, 0, 0, 0]
  for (const c of board) boardSuits[cardSuit(c)]!++
  for (const c of hand) {
    const s = cardSuit(c)
    handSuits[s]!++
    handSuitTop[s] = Math.max(handSuitTop[s]!, cardRank(c))
  }
  for (let s = 0; s < 4; s++) {
    const fd = variant === 'nlhe'
      ? handSuits[s]! >= 1 && handSuits[s]! + boardSuits[s]! === 4
      : handSuits[s]! >= 2 && boardSuits[s]! === 2
    if (fd) draw = Math.max(draw, 0.55 + 0.35 * ((handSuitTop[s]! - 2) / 12.0))
  }

  let straightRankOuts = 0
  if (bestMade < 4 * FIVE_DENOM) {
    let boardRankMask = 0
    for (const c of board) boardRankMask |= 1 << cardRank(c)
    if (boardRankMask & (1 << 14)) boardRankMask |= 1 << 1
    const pairMasks: number[] = []
    if (variant === 'nlhe') {
      let hm = 0
      for (const c of hand) hm |= 1 << cardRank(c)
      if (hm & (1 << 14)) hm |= 1 << 1
      pairMasks.push(hm | boardRankMask)
    } else {
      for (let a = 0; a + 1 < hand.length; a++) {
        for (let b = a + 1; b < hand.length; b++) {
          let hm = (1 << cardRank(hand[a]!)) | (1 << cardRank(hand[b]!))
          if (hm & (1 << 14)) hm |= 1 << 1
          for (let c = 0; c + 1 < board.length; c++) {
            for (let d = c + 1; d < board.length; d++) {
              let bm = (1 << cardRank(board[c]!)) | (1 << cardRank(board[d]!))
              if (bm & (1 << 14)) bm |= 1 << 1
              pairMasks.push(hm | bm)
            }
          }
        }
      }
    }
    for (let r = 2; r <= 14; r++) {
      const bit = (1 << r) | (r === 14 ? 1 << 1 : 0)
      let makesStraight = false
      for (const m of pairMasks) {
        if (m & (1 << r)) continue
        const combined = m | bit
        for (let low = 1; low <= 10; low++) {
          if (((combined >>> low) & 0x1f) === 0x1f) {
            makesStraight = true
            break
          }
        }
        if (makesStraight) break
      }
      if (makesStraight) straightRankOuts++
    }
  }
  if (straightRankOuts >= 4) draw = Math.max(draw, 0.78)
  else if (straightRankOuts >= 2) draw = Math.max(draw, 0.52)
  else if (straightRankOuts === 1) draw = Math.max(draw, 0.25)

  const weightDraw = board.length === 3 ? 0.24 : 0.16
  return Math.max(0.0, Math.min(0.999999, (1.0 - weightDraw) * made + weightDraw * draw))
}

function flopTextureCode(a: number, b: number, c: number): number {
  const r = [cardRank(a), cardRank(b), cardRank(c)].sort((x, y) => y - x)
  const s0 = cardSuit(a), s1 = cardSuit(b), s2 = cardSuit(c)
  const suitCnt = s0 === s1 && s1 === s2 ? 0 : s0 === s1 || s1 === s2 || s0 === s2 ? 1 : 2
  const pairs = r[0] === r[2] ? 2 : r[0] === r[1] || r[1] === r[2] ? 1 : 0
  const span = r[0]! - r[2]!
  const wheel = r[0] === 14 && r[1]! <= 5
  const conn = pairs === 2 ? 0 : span <= 4 || wheel ? 2 : span <= 6 ? 1 : 0
  const hiTier = r[0] === 14 ? 3 : r[0]! >= 12 ? 2 : r[0]! >= 9 ? 1 : 0
  return ((suitCnt * 3 + pairs) * 3 + conn) * 4 + hiTier
}

function cardTransitionCode(prevBoard: readonly number[], nextCard: number): number {
  const nr = cardRank(nextCard)
  const ns = cardSuit(nextCard)
  let sameSuit = 0
  let paired = false
  let maxPrev = 0
  let nearby = 0
  for (const c of prevBoard) {
    const pr = cardRank(c)
    if (pr === nr) paired = true
    if (cardSuit(c) === ns) sameSuit++
    maxPrev = Math.max(maxPrev, pr)
    if (Math.abs(pr - nr) <= 2) nearby++
  }
  const flushFlag = sameSuit >= 2 ? 2 : sameSuit === 1 ? 1 : 0
  const pairFlag = paired ? 1 : 0
  const rankFlag = nr > maxPrev ? 2 : nearby >= 2 ? 1 : 0
  return (flushFlag * 2 + pairFlag) * 3 + rankFlag
}

export function texturedPublicHistory(rawHistory: string, initBoardCodes: readonly number[]): string {
  if (!rawHistory) return ''
  const segments = rawHistory.split('/')
  let out = ''
  let runningBoard = [...initBoardCodes]
  let idx = 1
  if (initBoardCodes.length >= 3 && segments.length > initBoardCodes.length) {
    for (let i = 1; i <= initBoardCodes.length; i++) out += `/${segments[i]}`
    idx = initBoardCodes.length + 1
  }
  for (; idx < segments.length; idx++) {
    const seg = segments[idx]!
    if (seg.startsWith('board,')) {
      const cardTokens = seg.slice(6).split(',').map(Number)
      if (cardTokens.length === 3) {
        out += `/board:F${flopTextureCode(cardTokens[0]!, cardTokens[1]!, cardTokens[2]!)}`
        runningBoard = [cardTokens[0]!, cardTokens[1]!, cardTokens[2]!]
      } else if (cardTokens.length === 1) {
        const tag = runningBoard.length === 3 ? 'T' : 'R'
        out += `/board:${tag}${cardTransitionCode(runningBoard, cardTokens[0]!)}`
        runningBoard.push(cardTokens[0]!)
      } else {
        out += `/${seg}`
      }
    } else {
      out += `/${seg}`
    }
  }
  return out
}

export function bucketedInformationSetKey(
  variant: 'nlhe' | 'plo4' | 'plo5',
  handCodes: readonly number[],
  initBoardCodes: readonly number[],
  fullBoardCodes: readonly number[],
  rawHistory: string,
  buckets = 64,
): string {
  const initStreet = initBoardCodes.length === 0 ? 0 : initBoardCodes.length - 2
  const curStreet = fullBoardCodes.length === 0 ? 0 : fullBoardCodes.length - 2
  const parts: number[] = []
  for (let s = initStreet; s <= curStreet; s++) {
    const v = s === 0
      ? (variant === 'nlhe' ? preflopStrengthNlhe(handCodes) : preflopStrengthOmaha(handCodes))
      : postflopStrength(variant, handCodes, fullBoardCodes.slice(0, s + 2))
    const b = Math.min(buckets - 1, Math.floor(Math.max(0.0, Math.min(0.999999, v)) * buckets))
    parts.push(b)
  }
  return `B:${parts.join(',')}|${texturedPublicHistory(rawHistory, initBoardCodes)}`
}

export function generateRepresentativeHands(
  variant: 'nlhe' | 'plo4' | 'plo5',
  blockedCodes: Iterable<number> = [],
  maxHands = 1200,
  seedOffset = 0,
): Hand[] {
  const blocked = new Set(blockedCodes)
  const cardStr = (c: number) => `${ranks[Math.floor(c / 4)]}${suits[c % 4]}`
  if (variant === 'nlhe') {
    const out: Hand[] = []
    for (let c0 = 0; c0 < 52; c0++) {
      if (blocked.has(c0)) continue
      for (let c1 = c0 + 1; c1 < 52; c1++) {
        if (blocked.has(c1)) continue
        out.push({ cards: [cardStr(c0), cardStr(c1)], weight: 1 })
      }
    }
    return out
  }
  const hole = variant === 'plo5' ? 5 : 4
  const available: number[] = []
  for (let c = 0; c < 52; c++) if (!blocked.has(c)) available.push(c)
  const seen = new Set<string>()
  const out: Hand[] = []
  let rng = (0x9e3779b9 ^ (seedOffset * 2654435761)) >>> 0
  const nextRand = () => {
    rng ^= rng << 13
    rng ^= rng >>> 17
    rng ^= rng << 5
    return rng >>> 0
  }
  // Ensure every 2-card starting pair/suited/offsuit class is represented plus uniform random coverage
  for (let i = 0; i < available.length && out.length < maxHands; i += 2) {
    for (let j = i + 1; j < available.length && out.length < maxHands; j += 3) {
      const picked = [available[i]!, available[j]!]
      let attempts = 0
      while (picked.length < hole && attempts++ < 32) {
        const cand = available[nextRand() % available.length]!
        if (!picked.includes(cand)) picked.push(cand)
      }
      if (picked.length === hole) {
        picked.sort((a, b) => a - b)
        const k = picked.join(',')
        if (!seen.has(k)) {
          seen.add(k)
          out.push({ cards: picked.map(cardStr), weight: 1 })
        }
      }
    }
  }
  let guard = 0
  while (out.length < maxHands && guard++ < maxHands * 20) {
    const picked: number[] = []
    while (picked.length < hole) {
      const cand = available[nextRand() % available.length]!
      if (!picked.includes(cand)) picked.push(cand)
    }
    picked.sort((a, b) => a - b)
    const k = picked.join(',')
    if (!seen.has(k)) {
      seen.add(k)
      out.push({ cards: picked.map(cardStr), weight: 1 })
    }
  }
  return out
}

function compatible(ranges: WorkingHand[][]) {
  const ordered = [...ranges].sort((a, b) => a.length - b.length)
  let attempts = 0
  const visit = (seat: number, used: bigint): boolean => {
    if (seat === ordered.length) return true
    for (const hand of ordered[seat]!) {
      if (++attempts > 1_000_000) throw new Error('Posterior compatibility search exceeded its work budget')
      if ((used & hand.mask) === 0n && visit(seat + 1, used | hand.mask)) return true
    }
    return false
  }
  return visit(0, 0n)
}

export function projectPreflopRanges(input: ProjectInput) {
  if (input.startingRanges.length < 2 || input.startingRanges.length > 10 || input.trace.length === 0) {
    throw new Error('Projection requires 2–10 seats and a nonempty preflop action trace')
  }
  const chipsPerBb = integer(input.chipsPerBb, 'chips per big blind', 1)
  const boardCodes = input.board.map(code).sort((a, b) => a - b)
  if (boardCodes.length !== 3 || new Set(boardCodes).size !== 3) throw new Error('Projection needs one exact flop')
  const blockers = new Set(boardCodes)
  const runout = input.runoutDeck?.map(code) ?? []
  const deck = new Set(runout)
  if (deck.size > 0 && (runout.length !== deck.size || boardCodes.some((value) => !deck.has(value)))) {
    throw new Error('Restricted preflop deck does not contain the exact flop or has duplicates')
  }
  const variant = input.variant ?? 'nlhe'
  const buckets = input.buckets ?? 64
  const rows = new Map<string, ReturnType<typeof object>>()
  const byHistory = new Map<string, Set<number>>()
  let hasBucketedRows = false
  for (const raw of input.strategy) {
    const row = object(raw, 'native strategy row')
    const player = integer(row.player, 'strategy player')
    const info = text(row.information_set, 'information set')
    const parts = info.split('|')
    if (player >= input.startingRanges.length || parts.length !== 2 || rows.has(`${player}|${info}`)) {
      throw new Error('Native strategy has an invalid or duplicate information set')
    }
    if (info.startsWith('B:')) hasBucketedRows = true
    rows.set(`${player}|${info}`, row)
    const history = parts[1]!
    if (!byHistory.has(history)) byHistory.set(history, new Set())
    byHistory.get(history)!.add(player)
  }
  const folded = input.startingRanges.map((seat) => seat.folded)
  const working = input.startingRanges.map((seat) => {
    const seen = new Set<string>()
    const hands: WorkingHand[] = []
    let deckBlockers: number | undefined
    for (const hand of seat.hands) {
      const sorted = [...hand.cards].sort((a, b) => code(a) - code(b))
      const codes = sorted.map(code)
      if (![2, 4, 5].includes(codes.length) || new Set(codes).size !== codes.length ||
        !Number.isFinite(hand.weight) || hand.weight <= 0) throw new Error('Invalid prior private range')
      const key = `${codes.join(',')},`
      if (seen.has(key)) throw new Error('Duplicate prior private hand')
      seen.add(key)
      if (codes.some((value) => blockers.has(value))) continue
      if (deck.size > 0) {
        const count = codes.filter((value) => deck.has(value)).length
        if (deckBlockers !== undefined && count !== deckBlockers) {
          throw new Error('Observed flop likelihood is not factorizable with the restricted private-card blockers')
        }
        deckBlockers = count
      }
      const mask = codes.reduce((used, value) => used | (1n << BigInt(value)), 0n)
      hands.push({ cards: sorted, codes, key, mask, logWeight: Math.log(hand.weight) })
    }
    return hands
  })
  const blockedHands = working.map((range, seat) => input.startingRanges[seat]!.hands.length - range.length)
  const beforeActions = working.map((range) => range.length)
  let history = ''
  for (const step of input.trace) {
    const seat = input.startingRanges[integer(step.seat, 'trace seat')]
    if (!seat || folded[step.seat]) throw new Error('Trace actor has already folded or does not exist')
    const cap = integer(seat.stack + seat.streetCommitted, 'seat effective preflop cap')
    if (!legalLegacyLabel(step.action, step.legacyAction, cap, chipsPerBb)) throw new Error('Native action does not match the legacy action label')
    if (!byHistory.get(history)?.has(step.seat)) throw new Error('Trace actor disagrees with native preflop strategy')
    working[step.seat] = working[step.seat]!.filter((hand) => {
      const exactId = `${step.seat}|${hand.key}|${history}`
      const canonId = `${step.seat}|${canonicalInformationSetKey(hand.codes, [], [], history)}`
      const bucketId = hasBucketedRows
        ? `${step.seat}|${bucketedInformationSetKey(variant, hand.codes, [], [], history, buckets)}`
        : ''
      const row = rows.get(exactId) ?? rows.get(canonId) ?? (bucketId ? rows.get(bucketId) : undefined)
      if (!row) throw new Error(`Missing native strategy row for seat ${step.seat}, hand ${hand.cards.join('')}, history ${history}`)
      const actions = list(row.actions, 'native actions').map((item) => text(item, 'native action'))
      const probabilities = list(row.probabilities, 'native probabilities').map((item) => real(item, 'native probability'))
      if (actions.length !== probabilities.length || new Set(actions).size !== actions.length ||
        probabilities.some((p) => p < 0 || p > 1) || Math.abs(probabilities.reduce((a, b) => a + b, 0) - 1) > 1e-9) {
        throw new Error('Invalid native strategy probabilities')
      }
      const index = actions.indexOf(step.action)
      if (index < 0) throw new Error(`Trace action ${step.action} is absent from native strategy`)
      const probability = probabilities[index]!
      if (probability === 0) return false
      hand.logWeight += Math.log(probability)
      return true
    })
    if (working[step.seat]!.length === 0) throw new Error('The observed action has zero posterior range weight')
    if (step.action === 'fold') folded[step.seat] = true
    history += `/${step.seat}=${step.action}`
  }
  const publicHistory = `${history}/board,${boardCodes.join(',')}`
  let actors = byHistory.get(publicHistory)
  if (!actors) {
    // Check canonical or bucketed flop history when strategy uses --canonical or --buckets
    const canonActors = new Set<number>()
    for (let s = 0; s < working.length; s++) {
      if (folded[s]) continue
      for (const h of working[s]!) {
        const ck = canonicalInformationSetKey(h.codes, [], boardCodes, publicHistory)
        const bk = hasBucketedRows ? bucketedInformationSetKey(variant, h.codes, [], boardCodes, publicHistory, buckets) : ''
        if (rows.has(`${s}|${ck}`) || (bk && rows.has(`${s}|${bk}`))) canonActors.add(s)
      }
    }
    if (canonActors.size > 0) actors = canonActors
  }
  if (!actors || actors.size !== 1) throw new Error('Native preflop tree has no unique actor at the exact flop root')
  const [actorSeat] = actors
  if (actorSeat === undefined || folded[actorSeat]) throw new Error('Invalid projected flop actor')
  if (!compatible(working)) throw new Error('Projected ranges have no compatible joint private deal')
  const ranges = working.map((range, seat) => {
    const normalizationLog = range.reduce((largest, hand) => Math.max(largest, hand.logWeight), -Infinity)
    return { seat, folded: folded[seat], startingHands: input.startingRanges[seat]!.hands.length,
      blockedHands: blockedHands[seat], eliminatedByActions: beforeActions[seat]! - range.length, normalizationLog,
      hands: range.map((hand) => {
        const weight = Math.exp(hand.logWeight - normalizationLog)
        if (weight === 0) throw new Error('Positive projected hand weight underflow')
        return { cards: hand.cards, weight }
      }) }
  })
  return { actorSeat, publicHistory, ranges }
}

export function projectMultiStreetRanges(input: MultiStreetProjectInput) {
  if (input.startingRanges.length < 2 || input.startingRanges.length > 10 || input.steps.length === 0) {
    throw new Error('Multi-street projection requires 2–10 seats and at least one step')
  }
  const chipsPerBb = integer(input.chipsPerBb, 'chips per big blind', 1)
  const initBoard = input.initialBoard ?? []
  if (![0, 3, 4, 5].includes(initBoard.length)) throw new Error('Invalid initial board card count')
  const initBoardCodes = initBoard.map(code)
  if (new Set(initBoardCodes).size !== initBoardCodes.length) throw new Error('Duplicate card in initial board')

  const runningBoardCodes = [...initBoardCodes]
  const blockers = new Set<number>(initBoardCodes)
  for (const st of input.steps) {
    if (st.kind === 'deal') {
      if (![1, 3].includes(st.cards.length)) throw new Error('Deal step must reveal 3 flop cards or 1 turn/river card')
      for (const c of st.cards) {
        const cd = code(c)
        if (blockers.has(cd)) throw new Error('Dealt card duplicates an earlier board card')
        blockers.add(cd)
      }
    }
  }

  const variant = input.variant ?? 'nlhe'
  const buckets = input.buckets ?? 64
  const unseenUniform = input.unseenStrategy === 'uniform'
  const rows = new Map<string, ReturnType<typeof object>>()
  const byHistory = new Map<string, Set<number>>()
  const actionsBySeatHistory = new Map<string, string[]>()
  let hasCanonicalRows = false
  let hasBucketedRows = false
  for (const raw of input.strategy) {
    const row = object(raw, 'native strategy row')
    const player = integer(row.player, 'strategy player')
    const info = text(row.information_set, 'information set')
    const bar = info.indexOf('|')
    if (player >= input.startingRanges.length || bar <= 0 || rows.has(`${player}|${info}`)) {
      throw new Error('Native strategy has an invalid or duplicate information set')
    }
    if (info.startsWith('C:')) hasCanonicalRows = true
    if (info.startsWith('B:')) hasBucketedRows = true
    rows.set(`${player}|${info}`, row)
    const history = info.slice(bar + 1)
    if (!byHistory.has(history)) byHistory.set(history, new Set())
    byHistory.get(history)!.add(player)
    const shKey = `${player}|${history}`
    if (!actionsBySeatHistory.has(shKey) && Array.isArray(row.actions)) {
      actionsBySeatHistory.set(shKey, (row.actions as unknown[]).map((x) => String(x)))
    }
  }

  const folded = input.startingRanges.map((seat) => seat.folded)
  const simStacks = input.startingRanges.map((seat) => seat.stack)
  const simStreet = input.startingRanges.map((seat) => seat.streetCommitted)
  const working = input.startingRanges.map((seat, seatIdx) => {
    if (seat.folded && seat.hands.length === 0) return [] as WorkingHand[]
    const seen = new Set<string>()
    const hands: WorkingHand[] = []
    for (const hand of seat.hands) {
      const sorted = [...hand.cards].sort((a, b) => code(a) - code(b))
      const codes = sorted.map(code)
      if (![2, 4, 5].includes(codes.length) || new Set(codes).size !== codes.length ||
        !Number.isFinite(hand.weight) || hand.weight <= 0) throw new Error('Invalid prior private range')
      const key = `${codes.join(',')},`
      if (seen.has(key)) throw new Error(`Duplicate prior private hand at seat ${seatIdx}`)
      seen.add(key)
      if (codes.some((value) => blockers.has(value))) continue
      const mask = codes.reduce((used, value) => used | (1n << BigInt(value)), 0n)
      hands.push({ cards: sorted, codes, key, mask, logWeight: Math.log(hand.weight) })
    }
    return hands
  })

  const blockedHands = working.map((range, seat) => input.startingRanges[seat]!.hands.length - range.length)
  const beforeActions = working.map((range) => range.length)

  let history = initBoardCodes.map((c) => `/${c}`).join('')
  let curStreet = initBoardCodes.length === 0 ? 0 : initBoardCodes.length - 2
  let curPrice = Math.max(0, ...simStreet)

  for (const step of input.steps) {
    if (step.kind === 'deal') {
      const dealCodes = step.cards.map(code)
      if (dealCodes.length === 3) {
        if (curStreet !== 0) throw new Error('Flop deal requires preflop street')
        dealCodes.sort((a, b) => a - b)
        curStreet = 1
      } else {
        if (curStreet !== 1 && curStreet !== 2) throw new Error('Single-card deal requires flop or turn street')
        curStreet += 1
      }
      runningBoardCodes.push(...dealCodes)
      history += `/board,${dealCodes.join(',')}`
      curPrice = 0
      for (let i = 0; i < simStreet.length; i++) simStreet[i] = 0
      continue
    }

    const seatIdx = integer(step.seat, 'step seat')
    if (seatIdx >= working.length || folded[seatIdx]) throw new Error('Step actor has folded or is out of bounds')
    const cap = simStacks[seatIdx]! + simStreet[seatIdx]!
    if (step.legacyAction !== undefined) {
      const ok = curStreet === 0
        ? legalLegacyLabel(step.action, step.legacyAction, cap, chipsPerBb)
        : legalPostflopLegacyLabel(
            step.action,
            step.legacyAction,
            step.potBeforeChips ?? 0,
            step.currentPriceChips ?? curPrice,
            cap,
            chipsPerBb,
          )
      if (!ok) throw new Error(`Native action ${step.action} disagrees with legacy action ${step.legacyAction}`)
    }

    if (!hasCanonicalRows && !hasBucketedRows && !byHistory.get(history)?.has(seatIdx)) {
      throw new Error('Step actor disagrees with native strategy history')
    }

    working[seatIdx] = working[seatIdx]!.filter((hand) => {
      const exactKey = `${seatIdx}|${hand.key}|${history}`
      const canonKey = `${seatIdx}|${canonicalInformationSetKey(hand.codes, initBoardCodes, runningBoardCodes, history)}`
      const bucketKey = hasBucketedRows
        ? `${seatIdx}|${bucketedInformationSetKey(variant, hand.codes, initBoardCodes, runningBoardCodes, history, buckets)}`
        : ''
      const row = rows.get(exactKey) ?? rows.get(canonKey) ?? (bucketKey ? rows.get(bucketKey) : undefined)
      if (!row) {
        if (unseenUniform) {
          const histForLookup = hasBucketedRows ? texturedPublicHistory(history, initBoardCodes) : history
          const knownActions = actionsBySeatHistory.get(`${seatIdx}|${histForLookup}`)
          if (knownActions && knownActions.includes(step.action)) {
            hand.logWeight += Math.log(1 / knownActions.length)
            return true
          }
          // Even if the entire public node was unvisited in sampled MCCFR, uniform prior preserves relative weight
          return true
        }
        throw new Error(`Missing native strategy row for seat ${seatIdx}, hand ${hand.cards.join('')}, history ${history}`)
      }
      const actions = list(row.actions, 'native actions').map((item) => text(item, 'native action'))
      const probabilities = list(row.probabilities, 'native probabilities').map((item) => real(item, 'native probability'))
      const index = actions.indexOf(step.action)
      if (index < 0) throw new Error(`Step action ${step.action} is absent from native strategy`)
      const probability = probabilities[index]!
      if (probability <= 0) return false
      hand.logWeight += Math.log(probability)
      return true
    })

    if (working[seatIdx]!.length === 0) throw new Error('Observed action has zero posterior range weight')
    if (step.action === 'fold') {
      folded[seatIdx] = true
    } else if (step.action === 'check' || step.action === 'call') {
      const call = Math.min(Math.max(0, curPrice - simStreet[seatIdx]!), simStacks[seatIdx]!)
      simStacks[seatIdx]! -= call
      simStreet[seatIdx]! += call
    } else if (step.action.startsWith('raise:')) {
      const target = Number(step.action.slice(6))
      const debit = target - simStreet[seatIdx]!
      simStacks[seatIdx]! -= debit
      simStreet[seatIdx]! = target
      curPrice = target
    }
    history += `/${seatIdx}=${step.action}`
  }

  let actors = byHistory.get(history)
  if (!actors || hasCanonicalRows || hasBucketedRows) {
    const foundActors = new Set<number>()
    for (let s = 0; s < working.length; s++) {
      if (folded[s]) continue
      for (const h of working[s]!) {
        const exactKey = `${s}|${h.key}|${history}`
        const canonKey = `${s}|${canonicalInformationSetKey(h.codes, initBoardCodes, runningBoardCodes, history)}`
        const bucketKey = hasBucketedRows
          ? `${s}|${bucketedInformationSetKey(variant, h.codes, initBoardCodes, runningBoardCodes, history, buckets)}`
          : ''
        if (rows.has(exactKey) || rows.has(canonKey) || (bucketKey && rows.has(bucketKey))) {
          foundActors.add(s)
          break
        }
      }
    }
    if (foundActors.size > 0) actors = foundActors
  }
  if ((!actors || actors.size === 0) && input.expectedTargetActor !== undefined) {
    actors = new Set([integer(input.expectedTargetActor, 'expectedTargetActor')])
  }
  if (!actors || actors.size !== 1) {
    throw new Error(`Native strategy has no unique actor at target history ${history}`)
  }
  const [actorSeat] = actors
  if (actorSeat === undefined || folded[actorSeat]) throw new Error('Invalid projected target actor')

  const minRel = input.minRelativeWeight ?? 0
  if (minRel > 0) {
    const logCut = Math.log(minRel)
    for (let s = 0; s < working.length; s++) {
      if (folded[s] || working[s]!.length <= 1) continue
      const maxLog = working[s]!.reduce((m, h) => Math.max(m, h.logWeight), -Infinity)
      const pruned = working[s]!.filter((h) => h.logWeight - maxLog >= logCut)
      if (pruned.length > 0) working[s] = pruned
    }
  }

  const nonEmptyCheck = working.filter((_, s) => !folded[s] || input.startingRanges[s]!.hands.length > 0)
  if (!compatible(nonEmptyCheck)) throw new Error('Projected multi-street ranges have no compatible joint deal')

  const ranges = working.map((range, seat) => {
    if (range.length === 0) {
      return {
        seat,
        folded: folded[seat]!,
        startingHands: input.startingRanges[seat]!.hands.length,
        blockedHands: blockedHands[seat]!,
        eliminatedByActions: 0,
        normalizationLog: -Infinity,
        hands: [] as Hand[],
      }
    }
    const normalizationLog = range.reduce((largest, hand) => Math.max(largest, hand.logWeight), -Infinity)
    return {
      seat,
      folded: folded[seat]!,
      startingHands: input.startingRanges[seat]!.hands.length,
      blockedHands: blockedHands[seat]!,
      eliminatedByActions: beforeActions[seat]! - range.length,
      normalizationLog,
      hands: range.map((hand) => {
        const weight = Math.exp(hand.logWeight - normalizationLog)
        if (weight === 0) throw new Error('Positive projected hand weight underflow')
        return { cards: hand.cards, weight }
      }),
    }
  })

  return {
    actorSeat,
    street: (['preflop', 'flop', 'turn', 'river'] as const)[curStreet]!,
    board: runningBoardCodes.map((c) => `${ranks[Math.floor(c / 4)]}${suits[c % 4]}`),
    publicHistory: history,
    ranges,
  }
}

function priorRanges(
  model: string,
  seatCount: number,
  hole: number,
  variant: 'nlhe' | 'plo4' | 'plo5' = 'nlhe',
  allowUniform = false,
  maxUniformHands = 1200,
): Seat[] {
  // inspectModel verifies the native header and the seat count first.
  const fields = model.trim().split(/\s+/)
  const boardIdx = fields.indexOf('board')
  const boardCnt = boardIdx >= 0 ? Number(fields[boardIdx + 1]) : 0
  const initBoardCodes = boardCnt > 0 ? fields.slice(boardIdx + 2, boardIdx + 2 + boardCnt).map(code) : []
  let index = fields.indexOf('seats') + 2
  const states: Seat[] = []
  for (let i = 0; i < seatCount; i++) {
    if (fields[index++] !== 'seat') throw new Error('Prior native model does not contain the declared seats')
    const stack = integer(Number(fields[index++]), 'initial stack')
    index++  // Chips committed in whole hand.
    const streetCommitted = integer(Number(fields[index++]), 'initial street commitment')
    index++  // Dead commitment.
    const folded = fields[index++] === '1'
    index++  // Prior action price.
    const count = integer(Number(fields[index++]), 'prior range size', folded || allowUniform ? 0 : 1)
    let hands: Hand[] = []
    for (let cardCount = 0; cardCount < count; cardCount++) {
      if (fields[index++] !== 'hand') throw new Error('Missing prior native model hand')
      const weight = real(Number(fields[index++]), 'prior native weight')
      const cards = fields.slice(index, index + hole)
      if (cards.length !== hole) throw new Error('Wrong prior native hand length')
      index += hole
      hands.push({ cards, weight })
    }
    if (count === 0 && !folded && allowUniform) {
      hands = generateRepresentativeHands(variant, initBoardCodes, maxUniformHands, i * 97 + 1)
    }
    states.push({ stack, streetCommitted, folded, hands })
  }
  return states
}

async function checked(path: string, expected: string) {
  const bytes = await readFile(path)
  if (sha256(bytes) !== expected) throw new Error('Posterior input evidence checksum mismatch')
  return bytes.toString('utf8')
}

async function main() {
  const { values } = parseArgs({ options: { request: { type: 'string' }, evidence: { type: 'string' },
    output: { type: 'string' }, help: { type: 'boolean' } } })
  if (values.help) {
    console.log('Usage: bun native/gto/tools/posterior.ts --request FILE --evidence BATCH_OUTPUT_DIR --output FILE')
    return
  }
  if (!values.request || !values.evidence || !values.output) throw new Error('Specify --request, --evidence and --output')
  const requestPath = resolve(values.request)
  const request = object(JSON.parse(await readFile(requestPath, 'utf8')), 'posterior request')
  if (request.schema !== 'river-gto-posterior/v1' && request.schema !== 'river-gto-posterior/v2') {
    throw new Error('Unsupported posterior request schema')
  }
  const isV2 = request.schema === 'river-gto-posterior/v2'
  const prior = resource(request.priorReceipt, 'prior receipt')
  const receiptPath = resolve(dirname(requestPath), prior.path)
  if (resolve(values.output) === receiptPath || resolve(values.output) === requestPath) throw new Error('Output must differ from request and receipt')
  const receipt = object(JSON.parse(await checked(receiptPath, prior.sha256)), 'prior accepted receipt')
  if (receipt.schema !== 'river-gto-result/v1' || receipt.status !== 'accepted') throw new Error('Prior receipt must be accepted')
  const assertions = object(receipt.assertions, 'prior assertions')
  const identity = object(assertions.identity, 'prior receipt identity')
  if (receipt.resultId !== sha256(JSON.stringify(identity))) throw new Error('Prior receipt identity checksum mismatch')
  const modelSha256 = hashValue(identity.modelSha256, 'prior model SHA-256')
  const sourceSha256 = hashValue(identity.sourceSha256, 'prior source SHA-256')
  const stdoutSha256 = hashValue(receipt.stdoutSha256, 'prior native output SHA-256')
  const evidenceRoot = resolve(values.evidence)
  const blob = (digest: string) => join(evidenceRoot, 'evidence', 'sha256', digest.slice(0, 2), digest)
  if (resolve(values.output) === blob(modelSha256) || resolve(values.output) === blob(stdoutSha256) ||
    resolve(values.output) === blob(sourceSha256)) throw new Error('Output must differ from archived evidence')
  const [model, strategyText] = await Promise.all([checked(blob(modelSha256), modelSha256),
    checked(blob(stdoutSha256), stdoutSha256), checked(blob(sourceSha256), sourceSha256)])
  const priorJob = parseJob({ ...identity, model: { path: '.', sha256: modelSha256 },
    source: { path: '.', sha256: sourceSha256, reference: identity.sourceReference } })
  const targetSpotKey = text(request.targetSpotKey, 'target exact spot key')
  const target = parseSpotKey(targetSpotKey)
  const base = parseSpotKey(priorJob.spotKey)
  const strategy = object(JSON.parse(strategyText), 'prior native strategy')
  const variant = text(strategy.variant, 'prior variant')
  if (!['nlhe', 'plo4', 'plo5'].includes(variant)) throw new Error('Unsupported prior variant')
  const hole = variant === 'plo5' ? 5 : variant === 'plo4' ? 4 : 2
  const seats = list(strategy.expected_utilities, 'prior expected utilities').length
  const profile = { variant, seats, depths: new Set([base.depth]) }
  const headers = inspectModel(model, priorJob, profile)
  const expectedBackend: SolverBackend = priorJob.backend ?? 'solve'
  const metrics = validateOutput(strategy, priorJob, profile, headers, undefined, expectedBackend)
  if (metrics.nashConv > priorJob.threshold.nashConv || JSON.stringify(metrics) !== JSON.stringify(receipt.metrics)) {
    throw new Error('Prior native strategy does not meet its accepted threshold')
  }
  const fields = model.trim().split(/\s+/)
  const deckIndex = fields.indexOf('deck') + 1
  const runoutDeck = fields.slice(deckIndex + 1, deckIndex + 1 + Number(fields[deckIndex]))

  const typedVariant = variant as 'nlhe' | 'plo4' | 'plo5'
  const strategyBuckets = typeof strategy.buckets === 'number' && strategy.buckets >= 2 ? Number(strategy.buckets) : 64
  const allowUniform = strategy.private_prior === 'uniform_without_replacement'
  const maxUniformHands = request.maxUniformHands === undefined ? 1200 : integer(request.maxUniformHands, 'maxUniformHands', 16)

  if (isV2) {
    if (base.profile !== target.profile || base.depth !== target.depth) {
      throw new Error('v2 projection requires matching profile and depth')
    }
    const steps = list(request.steps, 'v2 projection steps').map((raw): MultiStreetStep => {
      const s = object(raw, 'v2 projection step')
      if (s.kind === 'deal') {
        return { kind: 'deal', cards: list(s.cards, 'deal cards').map((c) => text(c, 'card')) }
      }
      if (s.kind !== 'action') throw new Error('Invalid v2 projection step kind')
      return {
        kind: 'action',
        seat: integer(s.seat, 'step seat'),
        action: text(s.action, 'step action'),
        ...(s.legacyAction !== undefined && { legacyAction: text(s.legacyAction, 'step legacy action') }),
        ...(s.potBeforeChips !== undefined && { potBeforeChips: integer(s.potBeforeChips, 'potBeforeChips') }),
        ...(s.currentPriceChips !== undefined && { currentPriceChips: integer(s.currentPriceChips, 'currentPriceChips') }),
      }
    })
    const minRelativeWeight = request.minRelativeWeight === undefined ? undefined : real(request.minRelativeWeight, 'minRelativeWeight')
    const projected = projectMultiStreetRanges({
      startingRanges: priorRanges(model, seats, hole, typedVariant, allowUniform, maxUniformHands),
      initialBoard: base.cards,
      steps,
      chipsPerBb: headers.chipsPerBb,
      strategy: list(strategy.strategy, 'prior strategy rows'),
      runoutDeck,
      minRelativeWeight,
      variant: typedVariant,
      buckets: strategyBuckets,
    })
    await atomicJSON(resolve(values.output), {
      schema: 'river-gto-projected-ranges/v2',
      targetSpotKey,
      priorSpotKey: priorJob.spotKey,
      priorReceiptSha256: prior.sha256,
      modelSha256,
      sourceSha256,
      stdoutSha256,
      ...projected,
    })
    console.log(`Projected ${projected.ranges.length} multi-street ranges for ${targetSpotKey}`)
    return
  }

  if (base.cards.length !== 0 || target.cards.length !== 3 || target.historySpot !== 0 ||
    target.flopActions || target.turnActions || target.riverActions || base.profile !== target.profile || base.depth !== target.depth) {
    throw new Error('Projection needs an accepted preflop spot and flop root at the same profile and depth')
  }
  const trace = list(request.actions, 'observed actions').map((input): TraceStep => {
    const step = object(input, 'preflop trace step')
    return { seat: integer(step.seat, 'trace seat'), action: text(step.action, 'native action'),
      legacyAction: text(step.legacyAction, 'legacy action') }
  })
  if ([base.preflopActions, ...trace.map((step) => step.legacyAction)].filter(Boolean).join('-') !== target.preflopActions) {
    throw new Error('Prior public actions and supplied trace do not match the exact flop key')
  }
  const result = projectPreflopRanges({
    startingRanges: priorRanges(model, seats, hole, typedVariant, allowUniform, maxUniformHands),
    trace,
    board: target.cards,
    chipsPerBb: headers.chipsPerBb,
    strategy: list(strategy.strategy, 'prior strategy rows'),
    runoutDeck,
    variant: typedVariant,
    buckets: strategyBuckets,
  })
  await atomicJSON(resolve(values.output), { schema: 'river-gto-projected-ranges/v1', targetSpotKey,
    priorSpotKey: priorJob.spotKey, priorReceiptSha256: prior.sha256, modelSha256, sourceSha256, stdoutSha256, ...result })
  console.log(`Projected ${result.ranges.length} exact private ranges for ${targetSpotKey}`)
}

if (import.meta.main) {
  try {
    await main()
  } catch (error) {
    console.error(`river-gto posterior: ${error instanceof Error ? error.message : String(error)}`)
    process.exitCode = 2
  }
}
