import { on, type Handle } from 'remix/component'
import { cash6Max100BbChart } from '../../../data/public/cash-6max-100bb-reference.ts'
import { derivePreflopRangeForSeat, type HandProgressionState, type PreflopActionAnalysis } from '../../../data/public/hand-progression.ts'
import type { StudySeatRanges } from '../../../data/public/full-tree.ts'
import { getUiLocale } from '../../../ui/public/locale-scope.tsx'
import { studyCopy } from './study-copy.ts'
import { STUDY_STREETS, type StudyStreet } from './study-solver-settings.ts'
import { StudyStreetTabs } from './study-street-tabs.tsx'
import { StudyRangeThumbnail, studyRangeBoardSizes, type ResolveStudyRangeWeights } from './study-range-thumbnail.tsx'

export type StudyRangesByStreet = Record<StudyStreet, Record<string, string>>
export type RangeSelection = { street: StudyStreet; seat: string }
type StudyRangeContext = { gametype: string; depth: string | number }

const earlyOpeningRange = '77+,ATs+,A5s,A4s,KTs+,QTs+,JTs,T9s,98s,AJo+,KQo'
const openingRanges: Readonly<Record<string, string>> = {
  MP: '66+,A9s+,A5s,A4s,KTs+,QTs+,JTs,T9s,98s,87s,ATo+,KQo',
  LJ: '55+,A8s+,A5s,A4s,K9s+,Q9s+,J9s+,T9s,98s,87s,76s,ATo+,KJo+,QJo',
  HJ: '44+,A7s+,A5s,A4s,K9s+,Q9s+,J9s+,T8s+,98s,87s,76s,65s,A9o+,KJo+,QJo',
  CO: '22+,A2s+,K7s+,Q8s+,J8s+,T8s+,97s,98s,87s,76s,65s,54s,A8o+,KTo+,QTo+,JTo',
  BTN: '22+,A2s+,K2s+,Q5s+,J7s+,T7s+,97s,98s,86s,87s,75s,76s,65s,54s,A2o+,K9o+,Q9o+,J9o+,T9o',
  SB: '22+,A2s+,K4s+,Q7s+,J8s+,T8s+,97s,98s,87s,76s,65s,54s,A5o+,K9o+,QTo+,JTo',
}

function referenceStudyRange(preflop: PreflopActionAnalysis, seat: string, { gametype, depth }: StudyRangeContext): string | undefined {
  if (preflop.seats.length !== 6 || Number(depth) !== 100 || !/^Cash6m/i.test(gametype) || /ante|straddle/i.test(gametype) ||
    preflop.raisesCount > 1) return
  const opener = preflop.steps.find(({ kind }) => kind === 'raise' || kind === 'allin')
  if (opener?.kind === 'allin' || preflop.steps.some(({ kind, index }) => kind === 'call' && (!opener || index < opener.index))) return
  if (seat === 'BB') {
    const defense = cash6Max100BbChart(opener?.pos ?? 'BTN')?.bbDefense
    return preflop.steps.some(({ pos, kind }) => pos === 'BB' && kind === 'call') ? defense?.callRange : defense?.range
  }
  if (!opener || opener.pos === seat) return cash6Max100BbChart(seat)?.open.range
}

function defaultStudyHoldemRange(preflop: PreflopActionAnalysis, seat: string, context: StudyRangeContext): string {
  const reference = referenceStudyRange(preflop, seat, context)
  if (reference) return reference
  if (preflop.steps.some((step) => step.pos === seat)) return derivePreflopRangeForSeat(preflop, seat)
  if (preflop.raisesCount > 0 || preflop.steps.some(({ kind }) => kind === 'call') || seat === 'BB') {
    return `JJ+,AJs+,AQo+,${derivePreflopRangeForSeat(preflop, seat)}`
  }
  return openingRanges[seat] ?? earlyOpeningRange
}

export function studyHoldemRange(
  preflop: PreflopActionAnalysis, ranges: StudyRangesByStreet, street: StudyStreet, seat: string, context: StudyRangeContext,
): string {
  return ranges[street][seat]?.trim() || defaultStudyHoldemRange(preflop, seat, context)
}

export function studyHoldemSeatRanges(state: HandProgressionState, ranges: StudyRangesByStreet, context: StudyRangeContext): StudySeatRanges {
  return Object.fromEntries(state.currentActivePositions.map((seat) =>
    [seat, studyHoldemRange(state.preflop, ranges, state.street, seat, context)]))
}

export function studyRangeOverview(
  state: HandProgressionState,
  cards: readonly { code: string }[],
  drafts: StudyRangesByStreet,
  context: StudyRangeContext,
  onEdit: (street: StudyStreet, seat: string, range?: string) => void,
) {
  const seats = state.preflop.seats
  const defaults = Object.fromEntries(seats.map((seat) => [seat, defaultStudyHoldemRange(state.preflop, seat, context)]))
  const folded = new Set<string>()
  const rows = STUDY_STREETS.map((street) => {
    for (const seat of state[street].folded) folded.add(seat)
    return {
      street,
      board: cards.slice(0, studyRangeBoardSizes[street]).map(({ code }) => code).join(''),
      dealt: cards.length >= studyRangeBoardSizes[street],
      folded: new Set(folded),
    }
  })
  return { street: state.street, actor: state.actorPos, seats, rows, defaults, drafts, onEdit,
    getRange: (street: StudyStreet, seat: string) => drafts[street][seat]?.trim() || defaults[seat]! }
}

export type StudyRangeOverviewData = ReturnType<typeof studyRangeOverview>

export function StudyRangeOverview(handle: Handle<{
  data: StudyRangeOverviewData
  selected: RangeSelection
  getWeights: ResolveStudyRangeWeights
  onSelect: (selection: RangeSelection) => void
  onSelectStreet: (street: StudyStreet) => void
}>) {
  return () => {
    const copy = studyCopy(getUiLocale(handle))
    const { data, selected, getWeights, onSelect, onSelectStreet } = handle.props
    return (
      <section class="rw-study-range-overview" aria-label={copy.rangePreview.overview} data-tst="study-range-overview">
        <StudyStreetTabs idPrefix="study-range" label={copy.rangePreview.overview} selected={selected.street} onSelect={onSelectStreet} />
        {data.rows.map(({ street, board, dealt, folded }) => (
          <div key={street} role="tabpanel" aria-labelledby={`study-range-tab-${street}`} hidden={selected.street !== street}>
            {selected.street === street ? <div class="rw-study-range-row" data-tst="study-range-street" data-street={street}>
              {!dealt ? <p class="rw-study-range-undealt">{copy.rangePreview.undealt}</p> : null}
              <div class="rw-study-range-seats">
                {data.seats.map((seat) => {
                  const current = street === data.street && seat === data.actor
                  const isFolded = folded.has(seat)
                  const range = data.getRange(street, seat)
                  return (
                    <button key={seat} type="button" class="rw-study-range-tile"
                      data-tst="study-range-tile" data-street={street} data-seat={seat}
                      data-folded={isFolded || undefined} aria-current={current ? 'true' : undefined}
                      aria-pressed={seat === selected.seat}
                      aria-label={`${copy.streets[street]} · ${seat}${current ? ` · ${copy.rangePreview.acting}` : isFolded ? ` · ${copy.rangePreview.folded}` : ''}`}
                      mix={on('click', () => onSelect({ street, seat }))}>
                      <StudyRangeThumbnail range={range} board={board} getWeights={getWeights} />
                      <span>{seat}</span>
                      {isFolded ? <small>{copy.rangePreview.folded}</small> : null}
                    </button>
                  )
                })}
              </div>
            </div> : null}
          </div>
        ))}
      </section>
    )
  }
}
