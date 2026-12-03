import { cards, cardText } from '../../../../data/public/poker.js'
import { isCfrAbortError, runBrowserCfrSolve, type BrowserSolveRequest } from '../../../../data/public/solver-client.ts'
import { parseHandReplay } from './hand-replay.ts'
import type { HandGradingProvenance, HandHistoryRecord } from '../../../../data/public/hand-history-types.ts'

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
  gtoResult: HandHistoryRecord['gtoResult']
  status: 'solved'
  grading: HandGradingProvenance
}

function derivePostflopPositionRange(
  pos: string,
  potType: HandHistoryRecord['potType'],
  playersCount: number,
  isAggressor: boolean,
): string {
  const is4BetPlus = potType === '4-Bet' || potType === '5-Bet'
  const is3BetOrSqueeze = potType === '3-Bet' || potType === 'Squeeze'
  const p = pos.toUpperCase()

  if (is4BetPlus) {
    if (p === 'BTN' || p === 'CO' || p === 'SB' || p === 'BB') {
      return 'AA KK QQ JJ TT AKs AQs A5s A4s KQs AKo AQo'
    }
    return 'AA KK QQ JJ AKs AQs A5s KQs AKo'
  }

  if (is3BetOrSqueeze) {
    if (isAggressor) {
      if (p === 'BB' || p === 'SB') {
        return 'AA KK QQ JJ TT 99 AKs AQs AJs ATs A5s A4s KQs KJs QJs JTs T9s AKo AQo'
      }
      return 'AA KK QQ JJ TT 99 AKs AQs AJs A5s KQs KJs QJs AKo AQo'
    }
    if (p === 'UTG' || p === 'UTG+1' || p === 'MP' || p === 'LJ') {
      return 'AA KK QQ JJ TT 99 AKs AQs AJs KQs QJs AKo AQo'
    }
    return 'AA KK QQ JJ TT 99 88 77 AKs AQs AJs ATs A5s KQs KJs QJs JTs T9s 98s AKo AQo'
  }

  if (playersCount === 2) {
    if (p === 'BTN' || p === 'SB') {
      return 'AA KK QQ JJ TT 99 88 77 66 55 44 33 22 AKs AQs AJs ATs A9s A8s A7s A6s A5s A4s A3s A2s KQs KJs KTs K9s K8s QJs QTs Q9s JTs J9s T9s T8s 98s 87s 76s 65s 54s AKo AQo AJo ATo A9o A8o KQo KJo KTo QJo QTo JTo'
    }
    return 'JJ TT 99 88 77 66 55 44 33 22 AQs AJs ATs A9s A8s A7s A6s A5s A4s A3s A2s KQs KJs KTs K9s K8s QJs QTs Q9s JTs J9s T9s T8s 98s 87s 76s 65s 54s AQo AJo ATo A9o KQo KJo KTo QJo QTo JTo'
  }

  if (p === 'UTG' || p === 'UTG+1' || p === 'MP' || p === 'LJ') {
    return 'AA KK QQ JJ TT 99 88 77 66 AKs AQs AJs ATs A5s A4s KQs KJs KTs QJs QTs JTs T9s 98s AKo AQo AJo KQo'
  }
  if (p === 'HJ') {
    return 'AA KK QQ JJ TT 99 88 77 66 55 AKs AQs AJs ATs A9s A5s A4s KQs KJs KTs QJs QTs JTs T9s 98s 87s AKo AQo AJo KQo'
  }
  if (p === 'CO') {
    return 'AA KK QQ JJ TT 99 88 77 66 55 44 33 AKs AQs AJs ATs A9s A8s A5s A4s A3s KQs KJs KTs K9s QJs QTs Q9s JTs J9s T9s 98s 87s 76s AKo AQo AJo ATo KQo KJo QJo'
  }
  if (p === 'BTN') {
    return 'AA KK QQ JJ TT 99 88 77 66 55 44 33 22 AKs AQs AJs ATs A9s A8s A7s A6s A5s A4s A3s A2s KQs KJs KTs K9s K8s QJs QTs Q9s JTs J9s T9s T8s 98s 87s 76s 65s 54s AKo AQo AJo ATo A9o KQo KJo KTo QJo QTo JTo'
  }
  if (p === 'SB') {
    return 'AA KK QQ JJ TT 99 88 77 66 55 44 AKs AQs AJs ATs A9s A8s A5s A4s KQs KJs KTs QJs QTs JTs T9s 98s 87s 76s AKo AQo AJo KQo KJo QJo'
  }
  // BB defense vs single raise / limp
  return 'JJ TT 99 88 77 66 55 44 33 22 AQs AJs ATs A9s A8s A7s A6s A5s A4s A3s A2s KQs KJs KTs K9s K8s QJs QTs Q9s JTs J9s T9s T8s 98s 87s 76s 65s 54s AQo AJo ATo A9o KQo KJo KTo QJo QTo JTo'
}

function computePriorCommittedBb(
  steps: ReturnType<typeof parseHandReplay>['steps'],
  firstTargetStreetIdx: number,
  bb: number,
): Map<string, number> {
  const totalByPlayer = new Map<string, number>()
  const streetByPlayer = new Map<string, number>()
  let currentStreet = ''

  for (let i = 0; i < firstTargetStreetIdx; i++) {
    const s = steps[i]!
    if (s.street !== currentStreet) {
      for (const [player, amt] of streetByPlayer) {
        totalByPlayer.set(player, (totalByPlayer.get(player) ?? 0) + amt)
      }
      streetByPlayer.clear()
      currentStreet = s.street
    }
    if (s.type === 'ante') {
      const amt = Math.max(0, Number(s.amount ?? 0)) / bb
      totalByPlayer.set(s.player, (totalByPlayer.get(s.player) ?? 0) + amt)
    } else if (s.type === 'dead-blind') {
      const amt = Math.max(0, Number(s.amount ?? 0)) / bb
      const livePart = Math.min(amt, 1)
      const deadPart = Math.max(0, amt - livePart)
      totalByPlayer.set(s.player, (totalByPlayer.get(s.player) ?? 0) + deadPart)
      streetByPlayer.set(s.player, (streetByPlayer.get(s.player) ?? 0) + livePart)
    } else if (s.type === 'small-blind' || s.type === 'big-blind' || s.type === 'post' || s.type === 'straddle') {
      const amt = Math.max(0, Number(s.amount ?? 0)) / bb
      streetByPlayer.set(s.player, (streetByPlayer.get(s.player) ?? 0) + amt)
    } else if (s.type === 'call' || s.type === 'bet' || s.type === 'raise') {
      if (s.to != null && Number.isFinite(Number(s.to))) {
        const toBb = Math.max(0, Number(s.to)) / bb
        streetByPlayer.set(s.player, Math.max(streetByPlayer.get(s.player) ?? 0, toBb))
      } else {
        const amt = Math.max(0, Number(s.amount ?? 0)) / bb
        streetByPlayer.set(s.player, (streetByPlayer.get(s.player) ?? 0) + amt)
      }
    } else if (s.type === 'refund') {
      const refBb = Math.max(0, Number(s.amount ?? 0)) / bb
      streetByPlayer.set(s.player, Math.max(0, (streetByPlayer.get(s.player) ?? 0) - refBb))
    }
  }
  for (const [player, amt] of streetByPlayer) {
    totalByPlayer.set(player, (totalByPlayer.get(player) ?? 0) + amt)
  }
  return totalByPlayer
}

/**
 * Extracts Hero's latest postflop decision point from a recorded hand and builds
 * a self-contained Browser Web Worker CFR request (zero server CPU usage).
 */
export function buildHandBrowserCfrSpot(
  hand: HandHistoryRecord,
  iterations = 240,
): HandBrowserCfrSpot | null {
  const replay = parseHandReplay(hand)
  const holeLen = replay.hole.length
  if ((holeLen !== 2 && holeLen !== 4 && holeLen !== 5) || replay.board.length < 3) return null
  const variant: 'nlhe' | 'plo4' | 'plo5' = holeLen === 4 ? 'plo4' : holeLen === 5 ? 'plo5' : 'nlhe'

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

  const firstTargetStreetIdx = replay.steps.findIndex((s) => s.street === targetStreet)
  const streetPlayers = new Set(
    replay.steps.filter((step) => step.street === targetStreet && VOLUNTARY_TYPES.has(step.type)).map((step) => step.player),
  )
  const numOpponents = Math.max(1, streetPlayers.size - 1)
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

  // Pot at the start of targetStreet (before any facing bet on targetStreet)
  const preStreetStep = firstTargetStreetIdx > 0 ? replay.steps[firstTargetStreetIdx - 1] : null
  const potStartOfStreetBb =
    preStreetStep && preStreetStep.potEstimateBb > 0
      ? Math.max(1.5, Number(preStreetStep.potEstimateBb.toFixed(1)))
      : Math.max(1.5, Number((potAtDecision - facingBetBb).toFixed(1)))

  const heroBetRaw = heroStep.type === 'raise' ? (heroStep.to ?? heroStep.amount) : heroStep.amount
  const heroBetBb =
    (heroStep.type === 'bet' || heroStep.type === 'raise') && heroBetRaw != null
      ? Number((Number(heroBetRaw) / bb).toFixed(1))
      : null

  const priorCommitted = computePriorCommittedBb(
    replay.steps,
    firstTargetStreetIdx >= 0 ? firstTargetStreetIdx : heroStepIdx,
    bb,
  )
  const heroPriorBb = priorCommitted.get(hand.heroNickname) ?? 0
  const maxPriorBb = Math.max(heroPriorBb, ...priorCommitted.values())
  const committedBeforeStreet = maxPriorBb > 0 ? maxPriorBb : potStartOfStreetBb * 0.5

  const remainingStack = Math.max(
    facingBetBb + 1,
    heroBetBb ? heroBetBb : 1,
    Number(Math.max(1, hand.effStackBb - committedBeforeStreet).toFixed(1)),
  )

  const actor: 'OOP' | 'IP' = hand.relPos === 'OOP' ? 'OOP' : 'IP'
  const heroCombo = canonicalHoleKey(replay.hole)
  const heroIsAggressor = hand.aggression === 'Raiser'
  const oopPos = actor === 'OOP' ? hand.heroPos || 'BB' : hand.villainPos || 'BB'
  const ipPos = actor === 'IP' ? hand.heroPos || 'BTN' : hand.villainPos || 'BTN'
  const baseOop =
    variant === 'nlhe'
      ? derivePostflopPositionRange(
          oopPos,
          hand.potType,
          hand.playersCount,
          actor === 'OOP' ? heroIsAggressor : !heroIsAggressor,
        )
      : 'AAxx KKxx Broadway Rundown SuitedAx'
  const baseIp =
    variant === 'nlhe'
      ? derivePostflopPositionRange(
          ipPos,
          hand.potType,
          hand.playersCount,
          actor === 'IP' ? heroIsAggressor : !heroIsAggressor,
        )
      : 'AAxx KKxx Broadway Rundown SuitedAx'

  // Never inject Villain's revealed showdown cards into Villain's GTO range
  const oopRange = actor === 'OOP' ? `${baseOop} ${heroCombo}` : baseOop
  const ipRange = actor === 'IP' ? `${baseIp} ${heroCombo}` : baseIp

  const betSizes =
    facingBetBb === 0 && heroBetBb && potStartOfStreetBb > 0
      ? [...new Set([variant === 'nlhe' ? 33 : 50, variant === 'nlhe' ? 75 : 100, Math.max(15, Math.min(variant === 'nlhe' ? 200 : 100, Math.round((heroBetBb / potStartOfStreetBb) * 100)))])].sort(
          (a, b) => a - b,
        )
      : variant === 'nlhe'
        ? [33, 75, 125]
        : [50, 100]

  const raiseSizes =
    facingBetBb > 0 && heroBetBb && potStartOfStreetBb + facingBetBb * 2 > 0
      ? [
          ...new Set([
            60,
            Math.max(25, Math.min(250, Math.round((heroBetBb / (potStartOfStreetBb + facingBetBb * 2)) * 100))),
          ]),
        ].sort((a, b) => a - b)
      : undefined

  return {
    street: targetStreet,
    heroAction: heroStep.type,
    heroBetBb,
    request: {
      board: boardStr,
      pot: potStartOfStreetBb,
      displayPotBb: potAtDecision,
      stack: remainingStack,
      variant,
      ...(variant !== 'nlhe' ? { numOpponents } : {}),
      ...(variant !== 'nlhe' && targetStreet === 'river' && numOpponents === 1
        ? { precisionMode: 'exact' as const }
        : {}),
      oopRange,
      ipRange,
      betSizes,
      raiseSizes,
      sizeUnit: 'pot_pct',
      iterations,
      actor,
      facingBetBb,
      runoutsSample: targetStreet === 'river' ? 1 : 24,
    },
  }
}

function canonicalHoleKey(holeCards: readonly string[]): string {
  return cards(holeCards.join('')).filter((card): card is number => card !== undefined).sort((a, b) => a - b).map(cardText).join('')
}

/**
 * Runs genuine CFR inside the browser Web Worker (`cfr-worker.ts`) and grades
 * Hero's exact combo & decision on the recorded postflop street.
 */
export async function gradeHandWithBrowserCfr(
  hand: HandHistoryRecord,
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
  const exactKey = replay.hole.length >= 2 ? canonicalHoleKey(replay.hole) : ''

  const exactCombo = result.combos.find((c) => c.combo === exactKey)
  const cell = spot.request.variant === 'nlhe'
    ? exactCombo ?? result.combos.find((c) => c.hand === hand.handClass) ?? result.matrix[hand.handClass]
    : exactCombo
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
  // Never award a synthetic 100% score when Hero's action is absent from the solved tree
  if (matchCandidates.length === 0) return null

  const actionSizeByCode = new Map<string, number>()
  for (const act of result.actions) {
    if (act.sizeBb != null && Number.isFinite(act.sizeBb)) {
      actionSizeByCode.set(act.code, act.sizeBb)
    }
  }

  let matched = matchCandidates[0]!
  if ((spot.heroAction === 'bet' || spot.heroAction === 'raise') && spot.heroBetBb != null) {
    const targetBb = spot.heroBetBb
    matched = matchCandidates.reduce((best, cur) => {
      const bestSz = actionSizeByCode.get(best[0])
      const curSz = actionSizeByCode.get(cur[0])
      if (bestSz != null && curSz != null) {
        const bestDist = Math.abs(bestSz - targetBb)
        const curDist = Math.abs(curSz - targetBb)
        if (Math.abs(curDist - bestDist) > 0.05) {
          return curDist < bestDist ? cur : best
        }
      } else if (curSz != null && bestSz == null) {
        return cur
      }
      return cur[1] > best[1] ? cur : best
    }, matchCandidates[0]!)
  } else {
    matched = matchCandidates.reduce((best, cur) => (cur[1] > best[1] ? cur : best), matchCandidates[0]!)
  }

  const chosenKey = matched[0]
  const chosenP = probs[chosenKey] ?? 0
  const chosenEv = Number.isFinite(evs[chosenKey]) ? evs[chosenKey]! : bestEv
  const evLossBb = Math.max(0, Number((bestEv - chosenEv).toFixed(2)))
  const evLossPct = Number(Math.min(100, (evLossBb / Math.max(1, result.potBb)) * 100).toFixed(1))
  const freqDiffPct = Number((Math.max(0, maxP - chosenP) * 100).toFixed(1))

  let gtoResult: HandHistoryRecord['gtoResult'] = 'correct'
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
      provenance: `浏览器 Web Worker ${result.solverBackend === 'wasm_compact_dcfr' ? 'DCFR' : 'CFR'} 实时求解（${spot.street.toUpperCase()} · ${result.iterations} 次迭代 · 可剥削度 ${result.exploitabilityBb100} bb/100 · ${result.elapsedMs}ms）。`,
    },
  }
}
