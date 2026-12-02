import { on, type Handle } from 'remix/component'
import { derivePreflopRangeForSeat, estimateStudyPreflopRangeForSeat, type HandProgressionState } from '../../../data/public/hand-progression.ts'
import { getUiLocale } from '../../../ui/public/locale-scope.tsx'
import { studyCopy } from './study-copy.ts'
import { STUDY_STREETS, type StudyStreet } from './study-solver-settings.ts'
import { StudyStreetTabs } from './study-street-tabs.tsx'
import { StudyRangeThumbnail, studyRangeBoardSizes, type ResolveStudyRangeWeights } from './study-range-thumbnail.tsx'

export type StudyRangesByStreet = Record<StudyStreet, Record<string, string>>
export type RangeSelection = { street: StudyStreet; seat: string }

const earlyOpeningRange = '77+,ATs+,A5s,A4s,KTs+,QTs+,JTs,T9s,98s,AJo+,KQo'
const openingRanges: Readonly<Record<string, string>> = {
  MP: '66+,A9s+,A5s,A4s,KTs+,QTs+,JTs,T9s,98s,87s,ATo+,KQo',
  LJ: '55+,A8s+,A5s,A4s,K9s+,Q9s+,J9s+,T9s,98s,87s,76s,ATo+,KJo+,QJo',
  HJ: '44+,A7s+,A5s,A4s,K9s+,Q9s+,J9s+,T8s+,98s,87s,76s,65s,A9o+,KJo+,QJo',
  CO: '22+,A2s+,K7s+,Q8s+,J8s+,T8s+,97s,98s,87s,76s,65s,54s,A8o+,KTo+,QTo+,JTo',
  BTN: '22+,A2s+,K2s+,Q5s+,J7s+,T7s+,97s,98s,86s,87s,75s,76s,65s,54s,A2o+,K9o+,Q9o+,J9o+,T9o',
  SB: '22+,A2s+,K4s+,Q7s+,J8s+,T8s+,97s,98s,87s,76s,65s,54s,A5o+,K9o+,QTo+,JTo',
}

export function defaultStudyHoldemRange(preflop: HandProgressionState['preflop'], seat: string): string {
  const estimated = estimateStudyPreflopRangeForSeat(preflop, seat)
  if (estimated !== '*') return estimated
  if (preflop.raisesCount > 0 || preflop.steps.some(({ kind }) => kind === 'call') || seat === 'BB') {
    return `JJ+,AJs+,AQo+,${derivePreflopRangeForSeat(preflop, seat)}`
  }
  return openingRanges[seat] ?? earlyOpeningRange
}

export function studyRangeOverview(
  state: HandProgressionState,
  cards: readonly { code: string }[],
  drafts: StudyRangesByStreet,
  onEdit: (street: StudyStreet, seat: string, range?: string) => void,
) {
  const seats = state.preflop.seats
  const defaults = Object.fromEntries(seats.map((seat) => [seat, defaultStudyHoldemRange(state.preflop, seat)]))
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
  return { street: state.street, actor: state.actorPos, seats, rows, defaults, drafts, onEdit }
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
                  const draft = data.drafts[street][seat]?.trim()
                  const current = street === data.street && seat === data.actor
                  const isFolded = folded.has(seat)
                  const range = draft || data.defaults[seat]!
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
