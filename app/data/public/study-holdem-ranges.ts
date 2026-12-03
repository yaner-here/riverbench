import { cash6Max100BbChart } from './cash-6max-100bb-reference.ts'
import { BB_VS_BTN_REFERENCE } from './bb-vs-btn-reference.ts'
import { analyzePreflopActions, derivePreflopRangeForSeat, type PreflopActionAnalysis } from './hand-progression.ts'
import { NL25_LIMP_PROFILE } from './nl25-game-modes.ts'
export type StudyRangeContext = { gametype: string; depth: string | number }

export function usesNl25StudyPresets({ gametype, depth }: StudyRangeContext): boolean {
  return gametype === NL25_LIMP_PROFILE && Number(depth) === 30
}

export function studyHoldemPresetRange(preflop: PreflopActionAnalysis, seat: string, context: StudyRangeContext): string | undefined {
  const { gametype, depth } = context
  const nl25Preset = usesNl25StudyPresets(context)
  if (preflop.seats.length !== 6 || (!nl25Preset && Number(depth) !== 100) || !/^Cash6m/i.test(gametype) || /ante|straddle/i.test(gametype) ||
    preflop.raisesCount > 1) return
  const opener = preflop.steps.find(({ kind }) => kind === 'raise' || kind === 'allin')
  if (opener?.kind === 'allin' || preflop.steps.some(({ kind, index }) => kind === 'call' && (!opener || index < opener.index))) return
  if (seat === 'BB') {
    const called = preflop.steps.some(({ pos, kind }) => pos === 'BB' && kind === 'call')
    if (nl25Preset) {
      if (opener?.pos !== 'BTN' || opener.committedAfter !== 2.5 ||
        preflop.steps.some(({ pos, kind }) => pos !== 'BB' && kind === 'call')) return
      if (called) return BB_VS_BTN_REFERENCE.callRange
      if (preflop.actorPos === 'BB') return BB_VS_BTN_REFERENCE.range
      return
    }
    return called && opener ? cash6Max100BbChart(opener.pos)?.bbDefense.callRange : undefined
  }
  // Folded seats can show their positional reference without constraining the deal.
  if (opener?.pos === seat || (nl25Preset && preflop.folded.has(seat))) return cash6Max100BbChart(seat)?.open.range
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
