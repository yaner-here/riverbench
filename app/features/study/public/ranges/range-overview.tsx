import { conditionStudyHoldemRange } from '../../../../data/public/study-range-conditioning.ts'
import { on, type Handle } from 'remix/component'
import { BB_VS_BTN_REFERENCE, BTN_VS_BB_THREE_BET_REFERENCE } from '../../../../data/public/bb-vs-btn-reference.ts'
import { defaultStudyHoldemRange, studyHoldemPresetRange, studyOpeningChartRange, usesStudyOpeningCharts, type StudyRangeContext } from '../../../../data/public/study-holdem-ranges.ts'
import { type HandProgressionState } from '../../../../data/public/hand-progression.ts'
import type { StudySeatRanges } from '../../../../data/public/full-tree.ts'
import { getUiLocale } from '../../../../ui/public/i18n/locale-scope.tsx'
import { studyCopy } from '../copy.ts'
import { STUDY_STREETS, type StudyStreet } from '../solver/settings.ts'
import { StudyStreetTabs } from '../spot/street-tabs.tsx'
import { StudyRangeThumbnail, studyRangeBoardSizes, type ResolveStudyRangeWeights } from './thumbnail.tsx'

export type StudyRangesByStreet = Record<StudyStreet, Record<string, string>>
export type RangeSelection = { street: StudyStreet; seat: string }

const pokerPracticeSources = new Map([
  [BB_VS_BTN_REFERENCE.callRange, 'bbPresetCall'],
  [BB_VS_BTN_REFERENCE.range, 'bbPresetContinue'],
  [BB_VS_BTN_REFERENCE.raiseRange, 'bbPresetThreeBet'],
  [BTN_VS_BB_THREE_BET_REFERENCE.callRange, 'btnPresetCallThreeBet'],
] as const)
function defaultSeatInput(
  state: HandProgressionState, street: StudyStreet, seat: string, context: StudyRangeContext, preflopInput: HandProgressionState['preflop'],
): string {
  if (street === 'preflop' && usesStudyOpeningCharts(preflopInput, context)) {
    const chart = studyOpeningChartRange(seat)
    if (chart) return chart
  }
  const preflop = street === 'preflop' ? preflopInput : state.preflop
  return conditionStudyHoldemRange(defaultStudyHoldemRange(preflop, seat, context), state, street, seat)
}

export function studyHoldemSeatRanges(state: HandProgressionState, ranges: StudyRangesByStreet, context: StudyRangeContext, preflopInput = state.preflop): StudySeatRanges {
  return Object.fromEntries(state.currentActivePositions.map((seat) =>
    [seat, ranges[state.street][seat]?.trim() || defaultSeatInput(state, state.street, seat, context, preflopInput)]))
}

export function studyRangeOverview(
  state: HandProgressionState,
  cards: readonly { code: string }[],
  drafts: StudyRangesByStreet,
  context: StudyRangeContext,
  onEdit: (street: StudyStreet, seat: string, range?: string) => void,
  preflopInput = state.preflop,
) {
  const seats = state.preflop.seats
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
  const memo = new Map<string, string>()
  const getDefaultRange = (street: StudyStreet, seat: string) => {
    const key = street + seat
    if (!memo.has(key)) memo.set(key, defaultSeatInput(state, street, seat, context, preflopInput))
    return memo.get(key)!
  }
  return { street: state.street, actor: state.actorPos, seats, rows, getDefaultRange, drafts, onEdit,
    defaultSource: (street: StudyStreet, seat: string) => {
      if (street === 'preflop' && usesStudyOpeningCharts(preflopInput, context)) return seat === 'BB' ? 'bbPresetContinue' : 'preset'
      if (street === 'preflop' && getDefaultRange(street, seat) === '*') return 'fullPreflop'
      const presetRange = studyHoldemPresetRange(street === 'preflop' ? preflopInput : state.preflop, seat, context)
      if (!presetRange) return 'default'
      return pokerPracticeSources.get(presetRange) ?? (seat === 'BB' ? 'bbReference' : 'preset')
    },
    getRange: (street: StudyStreet, seat: string) => drafts[street][seat]?.trim() || getDefaultRange(street, seat) }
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
