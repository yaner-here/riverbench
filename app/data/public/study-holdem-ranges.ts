import { cash6Max100BbChart } from './cash-6max-100bb-reference.ts'
import { analyzePreflopActions, derivePreflopRangeForSeat, type PreflopActionAnalysis } from './hand-progression.ts'
export type StudyRangeContext = { gametype: string; depth: string | number }

function referenceStudyRange(preflop: PreflopActionAnalysis, seat: string, { gametype, depth }: StudyRangeContext): string | undefined {
  if (preflop.seats.length !== 6 || Number(depth) !== 100 || !/^Cash6m/i.test(gametype) || /ante|straddle/i.test(gametype) ||
    preflop.raisesCount > 1) return
  const opener = preflop.steps.find(({ kind }) => kind === 'raise' || kind === 'allin')
  if (opener?.kind === 'allin' || preflop.steps.some(({ kind, index }) => kind === 'call' && (!opener || index < opener.index))) return
  if (seat === 'BB') {
    const defense = opener && cash6Max100BbChart(opener.pos)?.bbDefense
    return preflop.steps.some(({ pos, kind }) => pos === 'BB' && kind === 'call') ? defense?.callRange : undefined
  }
  if (opener?.pos === seat) return cash6Max100BbChart(seat)?.open.range
}

export function defaultStudyHoldemRange(preflop: PreflopActionAnalysis, seat: string, context: StudyRangeContext): string {
  if (!preflop.steps.some(step => step.pos === seat)) return '*'
  const reference = referenceStudyRange(preflop, seat, context)
  if (reference) return reference
  // A pending defender has not taken the call yet. Use their range at
  // the last action they actually took, including traps in a limping range.
  const raise = preflop.steps.findLast(step => step.kind === 'raise' || step.kind === 'allin')
  if (raise && !preflop.closed && !preflop.steps.slice(raise.index).some(step => step.pos === seat)) {
    const last = preflop.steps.findLast(step => step.pos === seat)
    if (!last) return '*'
    const prefix = analyzePreflopActions(preflop.tokens.slice(0, last.index + 1).join('-'),
      preflop.seats.length, Number(context.depth), context.gametype)
    return prefix.raisesCount === 0 ? `JJ+:0.1,AKs:0.1,AKo:0.1,${derivePreflopRangeForSeat(prefix, seat)}`
      : derivePreflopRangeForSeat(prefix, seat)
  }
  return derivePreflopRangeForSeat(preflop, seat)
}
