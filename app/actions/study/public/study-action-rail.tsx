import { getUiLocale } from '../../../ui/public/locale-scope.tsx'
import { studyCopy } from './study-copy.ts'
import { on, ref } from 'remix/component'
import type { Handle } from 'remix/component'
import { CardMini } from '../../../ui/public/icons.tsx'
import type { SpotSolutionModel } from '../../../data/public/spot-solution.ts'
import { analyzePreflopActions, type CurrentStreetStatus, type PostflopStreetSimulation, type PreflopActionAnalysis } from '../../../data/public/hand-progression.ts'
import type { RailStep, RailStepOption } from './study-types.ts'
import { defaultStudyHoldemRange, type StudyRangesByStreet } from './study-range-overview.tsx'
import { createStudyRangeWeightResolver, StudyRangeThumbnail, studyRangeBoardSizes } from './study-range-thumbnail.tsx'

function getActionColorByKind(kind: 'fold' | 'check' | 'call' | 'bet' | 'raise' | 'allin'): string {
  if (kind === 'fold') return 'var(--clr-F)'
  if (kind === 'call') return 'var(--clr-C)'
  if (kind === 'check') return 'var(--clr-X)'
  if (kind === 'allin') return 'var(--clr-R4)'
  return 'var(--clr-R1)'
}

type StudyActionRailProps = {
  handleRailKeydown: (e: KeyboardEvent) => void
  spot: SpotSolutionModel
  preflopSteps: RailStep[]
  colorByCode: Record<string, string>
  boardCardsList: { rank: string; suit: 's' | 'h' | 'd' | 'c'; code: string; }[]
  preflopAnalysis: PreflopActionAnalysis
  savedRanges: StudyRangesByStreet
  solvingCfr: boolean
  flopSteps: RailStep[]
  flopPotBb: number
  flopAnalysis: PostflopStreetSimulation
  turnSteps: RailStep[]
  turnPotBb: number
  turnAnalysis: PostflopStreetSimulation
  riverSteps: RailStep[]
  riverPotBb: number
  riverAnalysis: PostflopStreetSimulation
  currentStreetStatus: CurrentStreetStatus
  openBoardPicker: (slotOverride?: number) => void
  dealRandomFlop: (explicitFlop?: string) => void
  dealNextStreetCard: (explicitCard?: string) => void
  rewindLastStreetAction: () => void
  setRailRef: (el: HTMLDivElement) => void
  onSelectPreflopAction: (opt: RailStepOption, step: RailStep) => void
  onSelectFlopAction: (opt: RailStepOption, step: RailStep) => void
  onSelectTurnAction: (opt: RailStepOption, step: RailStep) => void
  onSelectRiverAction: (opt: RailStepOption, step: RailStep) => void
}

export function StudyActionRail(handle: Handle<StudyActionRailProps>) {
  const getWeights = createStudyRangeWeightResolver()

  return () => {
    const copy = studyCopy(getUiLocale(handle))
    const {
      handleRailKeydown,
      spot,
      preflopSteps,
      colorByCode,
      boardCardsList,
      preflopAnalysis,
      savedRanges,
      solvingCfr,
      flopSteps,
      flopPotBb,
      flopAnalysis,
      turnSteps,
      turnPotBb,
      turnAnalysis,
      riverSteps,
      riverPotBb,
      riverAnalysis,
      currentStreetStatus,
      openBoardPicker,
      dealRandomFlop,
      dealNextStreetCard,
      rewindLastStreetAction,
      setRailRef,
      onSelectPreflopAction,
      onSelectFlopAction,
      onSelectTurnAction,
      onSelectRiverAction,
    } = handle.props

    const railBorderColor = (street: SpotSolutionModel['street']) =>
      spot.street === street ? 'rgba(130,222,209,0.58)' : 'rgba(130,222,209,0.35)'

    const renderStep = (
      step: RailStep,
      street: SpotSolutionModel['street'],
      select: (opt: RailStepOption, step: RailStep) => void,
    ) => {
      const preflop = street === 'preflop'
      const actions = step.options.map((opt) => (
        <button
          key={opt.code}
          type="button"
          data-rail-btn="true"
          data-action-code={opt.code}
          class="rw-rail-action-pill"
          data-picked={opt.picked ? 'true' : 'false'}
          style={{ background: (!preflop || step.active ? colorByCode[opt.code] : undefined) ?? getActionColorByKind(opt.kind) }}
          mix={on('click', () => select(opt, step))}
        >
          <span>{opt.label}</span>
          {opt.freq !== undefined ? <span>{(opt.freq * 100).toFixed(0)}%</span> : null}
        </button>
      ))
      const node = (
        <div key={step.id} class="rw-rail-node" data-active={step.active ? 'true' : 'false'}>
          <div class="flex items-center justify-between gap-2 text-[11px]">
            <strong class="text-text-primary">{step.pos}</strong>
            {street === 'flop'
              ? <span class="tabular-nums text-[var(--clr-player_oop)]">{step.stackBb}bb</span>
              : <span class="text-text-secondary tabular-nums">{step.stackBb}{preflop ? '' : 'bb'}</span>}
          </div>
          {preflop ? <div class="flex flex-col gap-1">{actions}</div> : actions}
        </div>
      )
      if (step.active && !solvingCfr) return node

      const savedRange = savedRanges[street][step.seat]?.trim()
      const range = savedRange || defaultStudyHoldemRange(preflop
        ? analyzePreflopActions(step.preflopActions, preflopAnalysis.seats.length, Number(spot.depth), spot.gametype)
        : preflopAnalysis, step.seat)
      const board = boardCardsList.slice(0, studyRangeBoardSizes[street]).map(({ code }) => code).join('')
      const label = `${copy.streets[street]} · ${copy.seatRange(step.seat)}${step.active ? ` · ${copy.rangePreview.acting}` : ''}`
      return (
        <div key={step.id} class="rw-rail-step">
          {node}
          <div class="rw-rail-range-thumbnail" role="img" aria-label={label} title={label}
            data-tst="study-rail-range-thumbnail" data-seat={step.seat} data-street={street}>
            <StudyRangeThumbnail range={range} board={board} getWeights={getWeights} />
          </div>
        </div>
      )
    }

    const foldNotice = (street: SpotSolutionModel['street']) => (
      <span
        data-tst={`${street}-closed-pill`}
        class="rounded px-2 py-1 text-[11px] font-semibold shrink-0"
        style={{
          background: 'rgba(167,167,177,0.16)',
          color: 'var(--palette-text-secondary)',
          border: '1px solid rgba(255,255,255,0.1)',
        }}
      >
        {copy.streetFolded}
      </span>
    )

    const turnCard = boardCardsList[3]
    const riverCard = boardCardsList[4]
    const postflopStreets = [
      {
        street: 'flop', label: copy.streets.flop, steps: flopSteps, pot: flopPotBb, select: onSelectFlopAction,
        cards: boardCardsList.slice(0, 3).map((c) => <CardMini key={c.code} rank={c.rank} suit={c.suit} />),
        folded: flopAnalysis.reason === 'fold',
      },
      {
        street: 'turn', label: copy.streets.turn, steps: turnSteps, pot: turnPotBb, select: onSelectTurnAction,
        cards: turnCard ? <CardMini rank={turnCard.rank} suit={turnCard.suit} /> : null,
        folded: turnAnalysis.reason === 'fold',
      },
      {
        street: 'river', label: copy.streets.river, steps: riverSteps, pot: riverPotBb, select: onSelectRiverAction,
        cards: riverCard ? <CardMini rank={riverCard.rank} suit={riverCard.suit} /> : null,
        folded: riverAnalysis.closed && riverAnalysis.reason === 'fold',
      },
    ] as const

    return (
      <div
        class="rw-action-rail"
        role="toolbar"
        aria-label={copy.actionHistory}
        aria-orientation="horizontal"
        mix={[
          ref(setRailRef),
          on('keydown', (e) => handleRailKeydown(e)),
        ]}
      >
        <div
          class="rw-rail-street"
          style={{ borderColor: railBorderColor('preflop') }}
        >
          <div class="text-[11px] font-semibold text-text-secondary px-1">{copy.streets.preflop}</div>
          {preflopSteps.map((step) => renderStep(step, 'preflop', onSelectPreflopAction))}
          {boardCardsList.length === 0 && preflopAnalysis.closed && preflopAnalysis.closeReason === 'fold'
            ? foldNotice('preflop')
            : null}
        </div>

        {postflopStreets.map(({ street, label, steps, pot, cards, folded, select }) => steps.length > 0 ? (
          <div key={street} class="rw-rail-street" style={{ borderColor: railBorderColor(street) }}>
            <div class="flex flex-col gap-1 pr-1">
              <span class="text-[11px] font-semibold text-primary-main">{label} · {pot}bb</span>
              {street === 'flop' ? <div class="flex gap-1">{cards}</div> : cards}
            </div>
            {steps.map((step) => renderStep(step, street, select))}
            {folded ? foldNotice(street) : null}
          </div>
        ) : null)}

        {/* Deal Next Street Card / Street Completion Runout Bar */}
        {currentStreetStatus.needsNextStreetCard && currentStreetStatus.nextStreet === 'flop' ? (
          <div
            data-tst="deal-flop-runout-bar"
            class="rw-rail-street rw-rail-runout shrink-0"
            style={{ borderColor: 'rgba(130,222,209,0.45)', background: 'rgba(130,222,209,0.08)' }}
          >
            <span class="text-[11px] font-bold text-primary-main whitespace-nowrap text-center">{copy.deal(copy.streets.flop)}</span>
            <button
              type="button"
              data-rail-btn="true"
              data-tst="btn-pick-flop-cards"
              class="rw-btn rw-btn-sm rw-btn-primary w-full justify-center"
              mix={on('click', () => openBoardPicker(0))}
            >
              {copy.chooseStreetCards(copy.streets.flop)}
            </button>
            <button
              type="button"
              data-rail-btn="true"
              data-tst="btn-deal-random-flop"
              class="rw-btn rw-btn-sm rw-btn-outline w-full justify-center"
              mix={on('click', () => dealRandomFlop())}
            >
              {copy.dealRandom(copy.streets.flop)}
            </button>
          </div>
        ) : currentStreetStatus.needsNextStreetCard && currentStreetStatus.nextStreet === 'turn' ? (
          <div
            data-tst="deal-turn-runout-bar"
            class="rw-rail-street rw-rail-runout shrink-0"
            style={{ borderColor: 'rgba(130,222,209,0.45)', background: 'rgba(130,222,209,0.08)' }}
          >
            <span class="text-[11px] font-bold text-primary-main whitespace-nowrap text-center">{copy.deal(copy.streets.turn)}</span>
            <button
              type="button"
              data-rail-btn="true"
              data-tst="btn-pick-turn-card"
              class="rw-btn rw-btn-sm rw-btn-primary w-full justify-center"
              mix={on('click', () => openBoardPicker(3))}
            >
              {copy.chooseStreetCards(copy.streets.turn)}
            </button>
            <button
              type="button"
              data-rail-btn="true"
              data-tst="btn-deal-random-turn"
              class="rw-btn rw-btn-sm rw-btn-outline w-full justify-center"
              mix={on('click', () => dealNextStreetCard())}
            >
              {copy.dealRandom(copy.streets.turn)}
            </button>
          </div>
        ) : currentStreetStatus.needsNextStreetCard && currentStreetStatus.nextStreet === 'river' ? (
          <div
            data-tst="deal-river-runout-bar"
            class="rw-rail-street rw-rail-runout shrink-0"
            style={{ borderColor: 'rgba(130,222,209,0.45)', background: 'rgba(130,222,209,0.08)' }}
          >
            <span class="text-[11px] font-bold text-primary-main whitespace-nowrap text-center">{copy.deal(copy.streets.river)}</span>
            <button
              type="button"
              data-rail-btn="true"
              data-tst="btn-pick-river-card"
              class="rw-btn rw-btn-sm rw-btn-primary w-full justify-center"
              mix={on('click', () => openBoardPicker(4))}
            >
              {copy.chooseStreetCards(copy.streets.river)}
            </button>
            <button
              type="button"
              data-rail-btn="true"
              data-tst="btn-deal-random-river"
              class="rw-btn rw-btn-sm rw-btn-outline w-full justify-center"
              mix={on('click', () => dealNextStreetCard())}
            >
              {copy.dealRandom(copy.streets.river)}
            </button>
          </div>
        ) : currentStreetStatus.isHandComplete ? (
          <div
            data-tst="hand-complete-rail-bar"
            class="rw-rail-street shrink-0"
            style={{ borderColor: 'rgba(255,255,255,0.16)' }}
          >
            <span class="text-[11px] font-semibold text-text-secondary whitespace-nowrap">
              {currentStreetStatus.reason === 'fold' ? copy.handFolded : copy.handShowdown}
            </span>
            <button
              type="button"
              data-rail-btn="true"
              class="rw-btn rw-btn-sm rw-btn-outline"
              mix={on('click', () => rewindLastStreetAction())}
            >
              {copy.rewind}
            </button>
          </div>
        ) : null}
      </div>
    )
  }
}
