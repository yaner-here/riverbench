import { on, ref, type Handle } from 'remix/component'
import { estimateStudyPreflopRangeForSeat, type HandProgressionState } from '../../../data/public/hand-progression.ts'
import { grid } from '../../../data/public/poker.js'
import { getUiLocale } from '../../../ui/public/locale-scope.tsx'
import { studyCopy } from './study-copy.ts'
import { STUDY_STREETS, type StudyStreet } from './study-solver-settings.ts'
import { StudyStreetTabs } from './study-street-tabs.tsx'

export type StudyRangesByStreet = Record<StudyStreet, Record<string, string>>
export type RangeSelection = { street: StudyStreet; seat: string }
type RangeWeights = ReadonlyMap<string, number>
type ResolveWeights = (range: string, board: string) => RangeWeights | undefined
const boardSizes = { preflop: 0, flop: 3, turn: 4, river: 5 }

export function studyRangeOverview(
  state: HandProgressionState,
  cards: readonly { code: string }[],
  drafts: StudyRangesByStreet,
  onEdit: (street: StudyStreet, seat: string, range: string) => void,
) {
  const seats = state.preflop.seats
  const estimates = Object.fromEntries(seats.map((seat) => [seat, estimateStudyPreflopRangeForSeat(state.preflop, seat)]))
  const folded = new Set<string>()
  const rows = STUDY_STREETS.map((street) => {
    for (const seat of state[street].folded) folded.add(seat)
    return {
      street,
      board: cards.slice(0, boardSizes[street]).map(({ code }) => code).join(''),
      dealt: cards.length >= boardSizes[street],
      folded: new Set(folded),
    }
  })
  return { street: state.street, actor: state.actorPos, seats, rows, estimates, drafts, onEdit }
}

export type StudyRangeOverviewData = ReturnType<typeof studyRangeOverview>

function RangeThumbnail(handle: Handle<{ range: string; board: string; getWeights: ResolveWeights }>) {
  let canvas: HTMLCanvasElement | undefined
  let painted: { range: string; board: string } | undefined
  const paint = () => {
    const { range, board, getWeights } = handle.props
    if (!canvas || (painted?.range === range && painted.board === board)) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    const weights = getWeights(range, board)
    ctx.clearRect(0, 0, 52, 52)
    for (const [i, hand] of grid.entries()) {
      const weight = weights?.get(hand) ?? 0
      ctx.fillStyle = weight > 0 ? `rgba(96, 204, 189, ${0.22 + weight * 0.78})` : 'rgba(127, 127, 127, 0.18)'
      ctx.fillRect((i % 13) * 4, Math.floor(i / 13) * 4, 3, 3)
    }
    painted = { range, board }
  }
  const saveCanvas = ref<HTMLCanvasElement>((node) => {
    canvas = node
    painted = undefined
    paint()
  })
  return () => {
    if (painted?.range !== handle.props.range || painted.board !== handle.props.board) handle.queueTask(paint)
    return <canvas width={52} height={52} aria-hidden="true" mix={saveCanvas} />
  }
}

export function StudyRangeOverview(handle: Handle<{
  data: StudyRangeOverviewData
  selected: RangeSelection
  useCustomRanges: boolean
  getWeights: ResolveWeights
  onSelect: (selection: RangeSelection) => void
  onSelectStreet: (street: StudyStreet) => void
}>) {
  return () => {
    const copy = studyCopy(getUiLocale(handle))
    const { data, selected, useCustomRanges, getWeights, onSelect, onSelectStreet } = handle.props
    return (
      <section class="rw-study-range-overview" aria-label={copy.rangePreview.overview} data-tst="study-range-overview">
        <StudyStreetTabs idPrefix="study-range" label={copy.rangePreview.overview} selected={selected.street} onSelect={onSelectStreet} />
        {data.rows.map(({ street, board, dealt, folded }) => (
          <div key={street} role="tabpanel" aria-labelledby={`study-range-tab-${street}`} hidden={selected.street !== street}>
            {selected.street === street ? <div class="rw-study-range-row" data-tst="study-range-street" data-street={street}>
              {!dealt ? <p class="rw-study-range-undealt">{copy.rangePreview.undealt}</p> : null}
              <div class="rw-study-range-seats">
                {data.seats.map((seat) => {
                  const draft = useCustomRanges ? data.drafts[street][seat]?.trim() : undefined
                  const current = street === data.street && seat === data.actor
                  const isFolded = folded.has(seat)
                  const range = draft || data.estimates[seat] || ''
                  return (
                    <button key={seat} type="button" class="rw-study-range-tile"
                      data-tst="study-range-tile" data-street={street} data-seat={seat}
                      data-folded={isFolded || undefined} aria-current={current ? 'true' : undefined}
                      aria-pressed={seat === selected.seat}
                      aria-label={`${copy.streets[street]} · ${seat}${current ? ` · ${copy.rangePreview.acting}` : isFolded ? ` · ${copy.rangePreview.folded}` : ''}`}
                      mix={on('click', () => onSelect({ street, seat }))}>
                      <RangeThumbnail range={range} board={board} getWeights={getWeights} />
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
