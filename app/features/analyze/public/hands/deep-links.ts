import type { HandHistoryRecord } from '../../../../data/public/hand-history-types.ts'
import { parseHandReplay, type ParsedStreetActionGroup, parseCardPairs } from '../replay/hand-replay.ts'
import { routes } from '../../../../routes.ts'

function formatBbCode(val: number): string {
  const rounded = Math.round(val * 10) / 10
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1)
}

function encodeRecordedStreetActions(
  hand: HandHistoryRecord,
  street: 'preflop' | 'flop' | 'turn' | 'river',
): string {
  const bbMatch = hand.stakes.match(/\/([\d.]+)/)
  const bb = bbMatch && Number(bbMatch[1]) > 0 ? Number(bbMatch[1]) : 1
  const replay = parseHandReplay(hand)
  const actions = replay.steps.flatMap((s, index) => {
    if (s.street !== street || !['fold', 'check', 'call', 'bet', 'raise'].includes(s.type)) return []
    if (s.type === 'fold') return 'F'
    if (s.type === 'check') return 'X'
    if (s.type === 'call') return 'C'
    if (s.allIn) return 'RAI'
    const raw = s.type === 'raise' ? (s.to ?? s.amount) : s.amount
    if (raw != null && Number.isFinite(Number(raw)) && Number(raw) > 0) {
      const amountBb = Number(raw) / bb
      const potBeforeBb = replay.steps[index - 1]?.potEstimateBb ?? 0
      if (s.type === 'bet' && street !== 'preflop' && potBeforeBb > 0) {
        return `B${Number(((100 * amountBb) / potBeforeBb).toFixed(4))}`
      }
      return `R${formatBbCode(amountBb)}`
    }
    return s.type === 'bet' ? 'B' : 'R'
  })
  if (actions.length) return actions.join('-')
  try {
    const groups = JSON.parse(hand.actionsJson) as ParsedStreetActionGroup[]
    const grp = Array.isArray(groups) ? groups.find((g) => g.street === street) : undefined
    if (grp?.actions?.length) {
      return grp.actions
        .map((a) => {
          if (a.type === 'fold') return 'F'
          if (a.type === 'check') return 'X'
          if (a.type === 'call') return 'C'
          const prefix = a.type === 'bet' ? 'B' : 'R'
          // Legacy action groups have no pre-action pot. R encodes an absolute BB target.
          return a.amountBb != null ? `R${formatBbCode(a.amountBb)}` : prefix
        })
        .join('-')
    }
  } catch {}
  return ''
}

function resolveHandGametype(hand: HandHistoryRecord): string | null {
  const holeCount = parseCardPairs(hand.holeCards).length
  if (holeCount === 4 || holeCount === 5) {
    return hand.format === 'Cash' && hand.playersCount === 6 ? `PLO${holeCount}Cash6m500zSimpleAI` : null
  }
  if (hand.format === 'MTT') return 'Mtt8mClassic_Ante40'
  if (hand.format === 'Spin & Go') return 'Spins3mGeneral_NoLimp'
  if (hand.format === 'Hu SnG' || hand.playersCount === 2) {
    return hand.effStackBb <= 35 ? 'HuSngGeneral_Hu20' : 'CashHuGeneral_HuNL100R100'
  }
  if (hand.playersCount >= 8) return 'Cash9mAnte_9mNL100R100'
  return 'Cash6mGeneral_6mNL50R50'
}

function fallbackPreflopActions(hand: HandHistoryRecord): string {
  return hand.potType === '3-Bet' || hand.potType === 'Squeeze'
    ? 'F-F-R2.5-R7.5-F-F-C'
    : hand.potType === '4-Bet' || hand.potType === '5-Bet'
      ? 'F-F-R2.5-R7.5-R21-C'
      : hand.potType === 'Limp'
        ? 'F-F-F-F-C-X'
        : 'F-F-F-R2.5-F-C'
}

export function buildStudyDeepLink(hand: HandHistoryRecord): string | null {
  const gametype = resolveHandGametype(hand)
  if (!gametype) return null
  const preflopActions = encodeRecordedStreetActions(hand, 'preflop') || fallbackPreflopActions(hand)
  const flopActions = encodeRecordedStreetActions(hand, 'flop')
  const turnActions = encodeRecordedStreetActions(hand, 'turn')
  const riverActions = encodeRecordedStreetActions(hand, 'river')
  const params = new URLSearchParams()
  if (hand.board) params.set('board', hand.board)
  params.set('preflop_actions', preflopActions)
  if (flopActions) params.set('flop_actions', flopActions)
  if (turnActions) params.set('turn_actions', turnActions)
  if (riverActions) params.set('river_actions', riverActions)
  params.set('gametype', gametype)
  params.set('depth', String(Math.round(hand.effStackBb) || 100))
  return `${routes.study.strategy.href()}?${params.toString()}`
}

export function buildPracticeDeepLink(hand: HandHistoryRecord): string | null {
  const gametype = resolveHandGametype(hand)
  if (!gametype || /^PLO[45]/i.test(gametype)) return null
  const preflopActions = encodeRecordedStreetActions(hand, 'preflop') || fallbackPreflopActions(hand)
  const params = new URLSearchParams()
  params.set('gametype', gametype)
  if (hand.board) params.set('board', hand.board)
  else params.set('fh_start_spot', 'preflop')
  params.set('preflop_actions', preflopActions)
  if (hand.heroPos) params.set('heroPos', hand.heroPos)
  if (hand.effStackBb) params.set('depth', String(Math.round(hand.effStackBb) || 100))
  return `/practice/trainer?${params.toString()}`
}
