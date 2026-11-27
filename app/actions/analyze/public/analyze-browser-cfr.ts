import { isCfrAbortError, runBrowserCfrSolve, type BrowserSolveRequest } from '../../../data/public/solver-client.ts'
import {
  parseHandReplay,
  type HandGradingInfo,
  type HandHistoryRow,
} from './analyze-types.ts'

export { isCfrAbortError }

const VOLUNTARY_TYPES = new Set(['fold', 'check', 'call', 'bet', 'raise'])

export interface HandBrowserCfrSpot {
  street: 'flop' | 'turn' | 'river'
  heroAction: string
  heroBetBb: number | null
  request: BrowserSolveRequest
}

export interface BrowserCfrGradeResult {
  gtoScore: number
  evLossBb: number
  evLossPct: number
  freqDiffPct: number
  gtoResult: HandHistoryRow['gtoResult']
  status: 'solved'
  grading: HandGradingInfo
}

/**
 * Extracts Hero's latest postflop decision point from a recorded hand and builds
 * a self-contained Browser Web Worker CFR request (zero server CPU usage).
 */
export function buildHandBrowserCfrSpot(
  hand: HandHistoryRow,
  iterations = 240,
): HandBrowserCfrSpot | null {
  const replay = parseHandReplay(hand)
  if (replay.hole.length !== 2 || replay.board.length < 3) return null

  const bbMatch = hand.stakes.match(/\/([\d.]+)/)
  const bb = bbMatch && Number(bbMatch[1]) > 0 ? Number(bbMatch[1]) : 1

  const candidateStreets: Array<'river' | 'turn' | 'flop'> = []
  if (replay.board.length >= 5) candidateStreets.push('river')
  if (replay.board.length >= 4) candidateStreets.push('turn')
  if (replay.board.length >= 3) candidateStreets.push('flop')

  let targetStreet: 'flop' | 'turn' | 'river' | null = null
  let heroStepIdx = -1
  for (const st of candidateStreets) {
    const idx = replay.steps.findIndex(
      (s) => s.street === st && s.player === hand.heroNickname && VOLUNTARY_TYPES.has(s.type),
    )
    if (idx >= 0) {
      targetStreet = st
      heroStepIdx = idx
      break
    }
  }
  if (!targetStreet || heroStepIdx < 0) return null

  const heroStep = replay.steps[heroStepIdx]!
  const boardCount = targetStreet === 'river' ? 5 : targetStreet === 'turn' ? 4 : 3
  const boardStr = replay.board.slice(0, boardCount).join('')

  // Pot size right before Hero's decision on targetStreet
  const prevStep = heroStepIdx > 0 ? replay.steps[heroStepIdx - 1] : null
  const potAtDecision = Math.max(2, Number((prevStep?.potEstimateBb ?? hand.potBb * 0.5).toFixed(1)))

  // Check if an opponent bet/raised on targetStreet before Hero acted
  let facingBetBb = 0
  for (let i = heroStepIdx - 1; i >= 0; i--) {
    const s = replay.steps[i]!
    if (s.street !== targetStreet) break
    if (s.player !== hand.heroNickname && (s.type === 'bet' || s.type === 'raise')) {
      const rawAmt = s.to ?? s.amount ?? 0
      facingBetBb = Math.max(0, Number((Number(rawAmt) / bb).toFixed(1)))
      break
    }
  }

  const heroBetRaw = heroStep.type === 'raise' ? (heroStep.to ?? heroStep.amount) : heroStep.amount
  const heroBetBb =
    (heroStep.type === 'bet' || heroStep.type === 'raise') && heroBetRaw != null
      ? Number((Number(heroBetRaw) / bb).toFixed(1))
      : null

  const remainingStack = Math.max(
    facingBetBb + 1,
    heroBetBb ? heroBetBb : 1,
    Number(Math.max(4, hand.effStackBb - potAtDecision * 0.45).toFixed(1)),
  )

  const actor: 'OOP' | 'IP' = hand.relPos === 'OOP' ? 'OOP' : 'IP'
  const heroCombo = replay.hole.join('')
  const villainShown = replay.steps.find(
    (s) => s.type === 'show' && s.shownCards?.length === 2 && s.player !== hand.heroNickname,
  )?.shownCards
  const villainCombo = villainShown ? villainShown.join('') : ''

  const is3BetPlus =
    hand.potType === '3-Bet' ||
    hand.potType === '4-Bet' ||
    hand.potType === '5-Bet' ||
    hand.potType === 'Squeeze'
  const baseOop = is3BetPlus
    ? 'AA KK QQ JJ TT AKs AQs AJs KQs AKo AQo'
    : 'AA KK QQ JJ TT 99 77 44 AKs AQs AJs KQs QJs JTs T9s AQo KQo'
  const baseIp = is3BetPlus
    ? 'AA KK QQ JJ TT 99 AKs AQs AJs A5s KQs AKo AQo'
    : 'AA KK QQ JJ TT 99 88 66 AKs AQs AJs A5s KQs KJs QJs JTs 98s AKo AQo KQo'

  const oopRange =
    actor === 'OOP'
      ? `${baseOop} ${heroCombo}`
      : villainCombo
        ? `${baseOop} ${villainCombo}`
        : baseOop
  const ipRange =
    actor === 'IP'
      ? `${baseIp} ${heroCombo}`
      : villainCombo
        ? `${baseIp} ${villainCombo}`
        : baseIp

  const betSizes =
    heroBetBb && potAtDecision > 0
      ? [...new Set([33, 75, Math.max(15, Math.min(200, Math.round((heroBetBb / potAtDecision) * 100)))])].sort(
          (a, b) => a - b,
        )
      : [33, 75, 125]

  return {
    street: targetStreet,
    heroAction: heroStep.type,
    heroBetBb,
    request: {
      board: boardStr,
      pot: potAtDecision,
      stack: remainingStack,
      oopRange,
      ipRange,
      betSizes,
      sizeUnit: 'pot_pct',
      iterations,
      actor,
      facingBetBb,
      runoutsSample: targetStreet === 'river' ? 1 : 24,
    },
  }
}

function canonicalComboKey(cardsPair: [string, string]): string {
  const rankOrder = 'AKQJT98765432'
  const suitOrder = 'shdc'
  const idx = (c: string) => rankOrder.indexOf(c[0]!) * 4 + suitOrder.indexOf(c[1]!)
  const [a, b] = cardsPair
  return idx(a) <= idx(b) ? `${a}${b}` : `${b}${a}`
}

/**
 * Runs genuine CFR inside the browser Web Worker (`cfr-worker.ts`) and grades
 * Hero's exact combo & decision on the recorded postflop street.
 */
export async function gradeHandWithBrowserCfr(
  hand: HandHistoryRow,
  opts?: {
    iterations?: number
    onProgress?: (pct: number) => void
    signal?: AbortSignal
  },
): Promise<BrowserCfrGradeResult | null> {
  const spot = buildHandBrowserCfrSpot(hand, opts?.iterations ?? 240)
  if (!spot) return null

  const result = await runBrowserCfrSolve(spot.request, opts?.onProgress, { signal: opts?.signal })
  const replay = parseHandReplay(hand)
  const exactKey =
    replay.hole.length === 2 ? canonicalComboKey([replay.hole[0]!, replay.hole[1]!]) : ''

  const comboEntry =
    result.combos.find((c) => c.combo === exactKey) ??
    result.combos.find((c) => c.hand === hand.handClass)
  const cell = comboEntry ?? result.matrix[hand.handClass]
  if (!cell) return null

  const probs = cell.probs ?? {}
  const evs = cell.actionEvs ?? {}
  const entries = Object.entries(probs).filter(([, p]) => Number.isFinite(p))
  if (entries.length === 0) return null

  const bestEntry = entries.reduce((best, cur) => (cur[1] > best[1] ? cur : best), entries[0]!)
  const bestAction = bestEntry[0]
  const maxP = bestEntry[1]
  const positiveEvs = entries
    .filter(([k, p]) => p > 0.01 && Number.isFinite(evs[k]))
    .map(([k]) => evs[k]!)
  const allEvs = Object.values(evs).filter((v) => Number.isFinite(v))
  const bestEv = positiveEvs.length > 0 ? Math.max(...positiveEvs) : allEvs.length > 0 ? Math.max(...allEvs) : 0

  const matchCandidates = entries.filter(([k]) => {
    if (spot.heroAction === 'fold') return k === 'F'
    if (spot.heroAction === 'call') return k === 'C'
    if (spot.heroAction === 'check') return k === 'X'
    if (spot.heroAction === 'bet' || spot.heroAction === 'raise') {
      return k.startsWith('B') || k.startsWith('R') || k === 'AI' || k === 'RAI'
    }
    return false
  })
  const matched =
    matchCandidates.length > 0
      ? matchCandidates.reduce((best, cur) => (cur[1] > best[1] ? cur : best), matchCandidates[0]!)
      : bestEntry

  const chosenKey = matched[0]
  const chosenP = probs[chosenKey] ?? 0
  const chosenEv = Number.isFinite(evs[chosenKey]) ? evs[chosenKey]! : bestEv
  const evLossBb = Math.max(0, Number((bestEv - chosenEv).toFixed(2)))
  const evLossPct = Number(Math.min(100, (evLossBb / Math.max(1, result.potBb)) * 100).toFixed(1))
  const freqDiffPct = Number((Math.max(0, maxP - chosenP) * 100).toFixed(1))

  let gtoResult: HandHistoryRow['gtoResult'] = 'correct'
  if (chosenP >= maxP - 0.04 || evLossBb <= 0.02) gtoResult = 'best'
  else if (chosenP >= 0.05 && evLossBb <= 0.15) gtoResult = 'correct'
  else if (evLossBb <= 0.35) gtoResult = 'inaccuracy'
  else if (evLossBb <= 0.9) gtoResult = 'mistake'
  else gtoResult = 'blunder'

  const gtoScore = Number(Math.max(0, Math.min(100, 100 - freqDiffPct * 0.45 - evLossPct * 1.35)).toFixed(1))

  return {
    gtoScore,
    evLossBb,
    evLossPct,
    freqDiffPct,
    gtoResult,
    status: 'solved',
    grading: {
      source: 'browser-cfr',
      street: spot.street,
      label: '浏览器 CFR 实算',
      spotKey: result.spotKey,
      exploitabilityBb100: result.exploitabilityBb100,
      iterations: result.iterations,
      elapsedMs: result.elapsedMs,
      heroAction: chosenKey,
      heroFreqPct: Number((chosenP * 100).toFixed(1)),
      bestAction,
      bestFreqPct: Number((maxP * 100).toFixed(1)),
      provenance: `浏览器 Web Worker CFR 实时求解（${spot.street.toUpperCase()} · ${result.iterations} 次迭代 · 可剥削度 ${result.exploitabilityBb100} bb/100 · ${result.elapsedMs}ms）。`,
    },
  }
}
