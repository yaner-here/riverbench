import { cash6Max100BbChart } from './cash-6max-100bb-reference.ts'
import { BB_VS_BTN_REFERENCE, BB_VS_BTN_THREE_BET_SIZE, BTN_VS_BB_THREE_BET_REFERENCE } from './bb-vs-btn-reference.ts'
import { analyzePreflopActions, derivePreflopRangeForSeat, type PreflopActionAnalysis } from './hand-progression.ts'
import { NL25_LIMP_PROFILE } from './nl25-game-modes.ts'
export type StudyRangeContext = { gametype: string; depth: string | number }

export function usesNl25StudyPresets({ gametype, depth }: StudyRangeContext): boolean {
  return gametype === NL25_LIMP_PROFILE && Number(depth) === 30
}

function supportsStudyRangeCharts(preflop: PreflopActionAnalysis, context: StudyRangeContext): boolean {
  return preflop.seats.length === 6 && (usesNl25StudyPresets(context) || Number(context.depth) === 100) &&
    /^Cash6m/i.test(context.gametype) && !/ante|straddle/i.test(context.gametype)
}

export function usesStudyOpeningCharts(preflop: PreflopActionAnalysis, context: StudyRangeContext): boolean {
  return supportsStudyRangeCharts(preflop, context) && preflop.steps.every(step => step.kind === 'fold')
}

export function studyOpeningChartRange(seat: string): string | undefined {
  // BB has no first-in chart. Its library preset imports the call column by default.
  return seat === 'BB' ? BB_VS_BTN_REFERENCE.callRange : cash6Max100BbChart(seat)?.open.range
}

export function studyHoldemPresetRange(preflop: PreflopActionAnalysis, seat: string, context: StudyRangeContext): string | undefined {
  const nl25Preset = usesNl25StudyPresets(context)
  if (!supportsStudyRangeCharts(preflop, context) || preflop.raisesCount > 2) return
  if (seat === 'SB' && preflop.raisesCount === 0 && preflop.steps[4]?.kind === 'call' &&
    preflop.steps[4].pos === 'SB' && preflop.steps.slice(0, 4).every(step => step.kind === 'fold')) {
    return cash6Max100BbChart('SB')!.open.callRange
  }
  const [opener, threeBet] = preflop.steps.filter(({ kind }) => kind === 'raise' || kind === 'allin')
  if (opener?.kind === 'allin' || preflop.steps.some(({ kind, index }) => kind === 'call' && (!opener || index < opener.index))) return
  const btnOpen = opener?.pos === 'BTN' && opener.committedAfter === 2.5
  if (threeBet) {
    // 8 BB is the NL25 solver size and 10 BB is the regular Study preview size.
    const matchingSize = threeBet.committedAfter === BB_VS_BTN_THREE_BET_SIZE || threeBet.committedAfter === 10 ||
      (nl25Preset && threeBet.committedAfter === 8)
    if (!btnOpen || threeBet.pos !== 'BB' || threeBet.kind !== 'raise' || !matchingSize ||
      preflop.steps.some(({ kind, pos, index }) => kind === 'call' && (pos !== 'BTN' || index < threeBet.index))) return
    if (seat === 'BB') return BB_VS_BTN_REFERENCE.raiseRange
    if (seat === 'BTN' && preflop.readyForFlop) return BTN_VS_BB_THREE_BET_REFERENCE.callRange
  } else if (seat === 'BB') {
    const called = preflop.steps.some(({ pos, kind }) => pos === 'BB' && kind === 'call')
    if (btnOpen && !preflop.steps.some(({ pos, kind }) => pos !== 'BB' && kind === 'call')) {
      if (called) return BB_VS_BTN_REFERENCE.callRange
      if (preflop.actorPos === 'BB') return BB_VS_BTN_REFERENCE.range
      return
    }
    return !nl25Preset && called && opener ? cash6Max100BbChart(opener.pos)?.bbDefense.callRange : undefined
  }
  // Folded seats can show their positional reference without constraining the deal.
  if (opener?.pos === seat) return cash6Max100BbChart(seat)?.open.raiseRange
  if (nl25Preset && preflop.folded.has(seat)) return cash6Max100BbChart(seat)?.open.range
}

export function defaultStudyHoldemRange(preflop: PreflopActionAnalysis, seat: string, context: StudyRangeContext): string {
  const reference = studyHoldemPresetRange(preflop, seat, context)
  if (reference) return reference
  if (!preflop.steps.some(step => step.pos === seat)) return '*'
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
