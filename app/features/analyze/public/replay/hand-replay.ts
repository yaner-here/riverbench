import type { HandGradingProvenance, HandHistoryRecord } from '../../../../data/public/hand-history-types.ts'
import { restoreStraddles } from '../../../../data/public/straddles.ts'

export function parseHandGrading(replayJson: string): HandGradingProvenance | null {
  if (!replayJson || replayJson === '{}') return null
  try {
    const parsed = JSON.parse(replayJson) as { grading?: HandGradingProvenance }
    if (parsed.grading && typeof parsed.grading.source === 'string') {
      return parsed.grading
    }
  } catch {}
  return null
}

export function parseCardPairs(raw: string): Array<[string, 's' | 'h' | 'd' | 'c']> {
  const cleaned = String(raw ?? '').replace(/\s+/g, '').trim()
  if (!cleaned) return []
  const matches = [...cleaned.matchAll(/([2-9TJQKA]|10)([shdc])/gi)]
  return matches.map(([, r, s]) => [
    r.toUpperCase() === '10' ? 'T' : r.toUpperCase(),
    s.toLowerCase() as 's' | 'h' | 'd' | 'c',
  ])
}

export interface ParsedStreetActionGroup {
  street: 'preflop' | 'flop' | 'turn' | 'river'
  actions: Array<{ player: string; type: string; amountBb: number | null }>
}

export function parseActionsByStreet(actionsJson: string): Record<'preflop' | 'flop' | 'turn' | 'river', string> {
  const out = { preflop: '—', flop: '—', turn: '—', river: '—' }
  try {
    const parsed = JSON.parse(actionsJson) as ParsedStreetActionGroup[]
    if (!Array.isArray(parsed)) return out
    const abbr = (t: string, amt: number | null) => {
      const code =
        t === 'fold' ? 'F' : t === 'check' ? 'X' : t === 'call' ? 'C' : t === 'bet' ? 'B' : t === 'raise' ? 'R' : t
      return amt != null && (t === 'bet' || t === 'raise') ? `${code}${amt}` : code
    }
    for (const grp of parsed) {
      if (grp && grp.street in out && Array.isArray(grp.actions) && grp.actions.length > 0) {
        out[grp.street] = grp.actions.map((a) => abbr(a.type, a.amountBb)).join(' · ')
      }
    }
  } catch {}
  return out
}

export interface ReplayStepItem {
  street: string
  player: string
  type: string
  amount?: number | null
  to?: number | null
  allIn?: boolean
  shownCards?: string[]
  potEstimateBb: number
  callOdds?: { potBb: number; callBb: number } | null
  boardVisibleCount: number
}

export interface ParsedReplay {
  hole: string[]
  board: string[]
  heroPos: string
  villainPos: string
  potBb: number
  steps: ReplayStepItem[]
}

export const REPLAY_BOARD_SIZES: ReadonlyMap<string, number> = new Map([['flop', 3], ['turn', 4], ['river', 5]])

export function parseHandReplay(hand: HandHistoryRecord): ParsedReplay {
  const fallbackHole = parseCardPairs(hand.holeCards).map(([r, s]) => r + s)
  const fallbackBoard = parseCardPairs(hand.board).map(([r, s]) => r + s)
  try {
    const raw = JSON.parse(hand.replayJson) as {
      hole?: string[]
      board?: string[]
      heroPos?: string
      villainPos?: string
      potBb?: number
      steps?: Array<{
        street: string
        player: string
        type: string
        amount?: number | null
        to?: number | null
        allIn?: boolean
        shownCards?: string[]
      }>
    }
    const hole = Array.isArray(raw.hole) && raw.hole.length ? raw.hole : fallbackHole
    const board = Array.isArray(raw.board) && raw.board.length ? raw.board : fallbackBoard
    const rawSteps = restoreStraddles(Array.isArray(raw.steps) ? raw.steps : [], hand.rawText)
    const bbMatch = hand.stakes.match(/\/([\d.]+)/)
    const bb = bbMatch && Number(bbMatch[1]) > 0 ? Number(bbMatch[1]) : 1
    let runningPot = 0
    let currentStreet = ''
    let streetBet = 0
    const streetContrib = new Map<string, number>()
    const steps: ReplayStepItem[] = rawSteps.map((s) => {
      if (s.street !== currentStreet) {
        currentStreet = s.street
        streetBet = 0
        streetContrib.clear()
      }
      const paid = streetContrib.get(s.player) ?? 0
      const callBb = streetBet - paid
      const isHeroDecision = s.player === hand.heroNickname && ['call', 'fold', 'raise'].includes(s.type)
      let callOdds: ReplayStepItem['callOdds']
      if (isHeroDecision && Number.isFinite(runningPot) && callBb > 1e-8) {
        const shortCall = s.type === 'call' && s.allIn && Number(s.amount) / bb < callBb - 1e-8
        callOdds = shortCall ? null : { potBb: runningPot, callBb }
      }
      if (s.type === 'ante') {
        runningPot += Math.max(0, Number(s.amount ?? 0)) / bb
      } else if (s.type === 'dead-blind') {
        const amt = Math.max(0, Number(s.amount ?? 0)) / bb
        runningPot += amt
        streetContrib.set(s.player, (streetContrib.get(s.player) ?? 0) + Math.min(amt, 1))
      } else if (s.type === 'small-blind' || s.type === 'big-blind' || s.type === 'post' || s.type === 'straddle') {
        const amt = Math.max(0, Number(s.amount ?? 0)) / bb
        streetContrib.set(s.player, (streetContrib.get(s.player) ?? 0) + amt)
        runningPot += amt
      } else if (s.type === 'call' || s.type === 'bet' || s.type === 'raise') {
        if (s.to != null && Number.isFinite(Number(s.to))) {
          const toBb = Math.max(0, Number(s.to)) / bb
          const prev = streetContrib.get(s.player) ?? 0
          const delta = Math.max(0, toBb - prev)
          streetContrib.set(s.player, Math.max(prev, toBb))
          runningPot += delta
        } else {
          const amt = Math.max(0, Number(s.amount ?? 0)) / bb
          streetContrib.set(s.player, (streetContrib.get(s.player) ?? 0) + amt)
          runningPot += amt
        }
      } else if (s.type === 'refund') {
        const refBb = Math.max(0, Number(s.amount ?? 0)) / bb
        runningPot = Math.max(0, runningPot - refBb)
        streetContrib.set(s.player, Math.max(0, (streetContrib.get(s.player) ?? 0) - refBb))
      }
      streetBet = s.type === 'refund'
        ? Math.max(0, ...streetContrib.values())
        : Math.max(streetBet, streetContrib.get(s.player) ?? 0)
      const streetBoardSize = REPLAY_BOARD_SIZES.get(s.street)
      const boardVisibleCount = s.street === 'showdown' || s.street === 'summary'
        ? board.length
        : Math.min(streetBoardSize ?? 0, board.length)
      return {
        ...s,
        potEstimateBb: Number(runningPot.toFixed(2)),
        callOdds,
        boardVisibleCount,
      }
    })

    // All-in runouts record the board even when no one acts on a later street.
    for (const [street, boardVisibleCount] of REPLAY_BOARD_SIZES) {
      if (board.length < boardVisibleCount || steps.some((step) => step.street === street)) continue
      const next = steps.findIndex((step) => step.boardVisibleCount >= boardVisibleCount)
      const index = next < 0 ? steps.length : next
      const potEstimateBb = steps[index - 1]?.potEstimateBb ?? 0
      steps.splice(index, 0, { street, type: 'deal', player: '', potEstimateBb, boardVisibleCount })
    }

    return {
      hole,
      board,
      heroPos: raw.heroPos || hand.heroPos,
      villainPos: raw.villainPos || hand.villainPos,
      potBb: Number(raw.potBb ?? hand.potBb),
      steps,
    }
  } catch {
    return {
      hole: fallbackHole,
      board: fallbackBoard,
      heroPos: hand.heroPos,
      villainPos: hand.villainPos,
      potBb: hand.potBb,
      steps: [],
    }
  }
}
