import type { PreflopActionAnalysis } from './types.ts'
import { orderPostflopPositions } from './positions.ts'

export function derivePreflopRangeForSeat(pf: PreflopActionAnalysis, pos: string): string {
  if (pf.raisesCount === 0) {
    // Limped / multi-way limped pot
    if (pos === 'BB') {
      return '99,88,77,66,55,44,33,22,ATs,A9s,A8s,A7s,A6s,A5s,A4s,A3s,A2s,KQs,KJs,KTs,K9s,K8s,QJs,QTs,Q9s,JTs,J9s,T9s,T8s,98s,97s,87s,86s,76s,75s,65s,64s,54s,AJo,ATo,A9o,KQo,KJo,KTo,QJo,QTo,JTo,T9o,98o'
    }
    return 'TT,99,88,77,66,55,44,33,22,AJs,ATs,A9s,A8s,A7s,A6s,A5s,A4s,A3s,A2s,KQs,KJs,KTs,K9s,QJs,QTs,Q9s,JTs,J9s,T9s,98s,87s,76s,65s,54s,AQo,AJo,ATo,KQo,KJo,QJo,JTo'
  }
  if (pf.raisesCount === 1) {
    if (pos === pf.lastAggressorPos) {
      if (pos === 'UTG' || pos === 'UTG+1' || pos === 'MP') {
        return 'AA,KK,QQ,JJ,TT,99,88,77,66,AKs,AQs,AJs,ATs,A5s,A4s,KQs,KJs,KTs,QJs,QTs,JTs,T9s,98s,AKo,AQo,AJo,KQo'
      }
      return 'AA,KK,QQ,JJ,TT,99,88,77,66,55,44,33,22,AKs,AQs,AJs,ATs,A9s,A8s,A7s,A6s,A5s,A4s,A3s,A2s,KQs,KJs,KTs,K9s,QJs,QTs,Q9s,JTs,J9s,T9s,98s,87s,76s,65s,54s,AKo,AQo,AJo,ATo,KQo,KJo,QJo'
    }
    const raiseIndex = pf.steps.findIndex((step) => step.kind === 'raise' || step.kind === 'allin')
    const calls = pf.steps.filter((step) => step.pos === pos && step.kind === 'call')
    const calledRaise = raiseIndex >= 0 && calls.some((step) => step.index > raiseIndex)
    const limpCalled = calledRaise && calls.some((step) => step.index < raiseIndex)
    // Heuristic weights for premium hands retained in limp-calls and blind flats.
    const premiumWeight = limpCalled ? 0.1 : calledRaise && (pos === 'SB' || pos === 'BB') ? 0.05 : 0
    const premiums = premiumWeight > 0
      ? ['AA', 'KK', 'QQ', 'AKs', 'AKo'].map((hand) => `${hand}:${premiumWeight},`).join('')
      : ''
    const callerRange = pos === 'BB'
      ? 'JJ,TT,99,88,77,66,55,44,33,22,AQs,AJs,ATs,A9s,A8s,A7s,A6s,A5s,A4s,A3s,A2s,KQs,KJs,KTs,K9s,K8s,QJs,QTs,Q9s,JTs,J9s,T9s,T8s,98s,87s,76s,65s,54s,AQo,AJo,ATo,KQo,KJo,QJo,JTo'
      : 'JJ,TT,99,88,77,66,55,44,33,22,AQs,AJs,ATs,A9s,A5s,A4s,KQs,KJs,KTs,QJs,QTs,JTs,T9s,98s,87s,76s,65s,AQo,AJo,KQo'
    return premiums + callerRange
  }
  if (pf.raisesCount === 2) {
    return 'AA,KK,QQ,JJ,TT,99,88,77,AKs,AQs,AJs,ATs,A5s,A4s,KQs,KJs,QJs,JTs,T9s,98s,AKo,AQo'
  }
  return 'AA,KK,QQ,JJ,TT,AKs,AQs,A5s,AKo'
}

export const UNMODELED_HOLDEM_COMBO_WEIGHT = 0.001

export function estimateStudyPreflopRangeForSeat(pf: PreflopActionAnalysis, pos: string): string {
  if (!pf.steps.some((step) => step.pos === pos)) return '*'
  return `*:${UNMODELED_HOLDEM_COMBO_WEIGHT},${derivePreflopRangeForSeat(pf, pos)}`
}

export function derivePostflopRangesFromPreflop(
  pf: PreflopActionAnalysis,
  actorPos: string,
  villainPos: string,
): { oopRange: string; ipRange: string } {
  const ordered = orderPostflopPositions([actorPos, villainPos])
  const oopSeat = ordered[0] ?? actorPos
  const ipSeat = ordered[ordered.length - 1] ?? villainPos
  return {
    oopRange: derivePreflopRangeForSeat(pf, oopSeat),
    ipRange: derivePreflopRangeForSeat(pf, ipSeat),
  }
}
