import type { Handle } from 'remix/component'

import { CardMini } from '../../../ui/public/icons.tsx'
import { getTableSeatLayoutCoords, type TableSeatInfo } from './study-types.ts'

export interface StudyPokerTableProps {
  potBb: number
  boardCards: ReadonlyArray<{ code: string; rank: string; suit: 's' | 'h' | 'd' | 'c' }>
  seats: readonly TableSeatInfo[]
  transitionKey: string
}

export function StudyPokerTable(handle: Handle<StudyPokerTableProps>) {
  let prevTurnKey = ''
  let turnArrivalTick = 0

  return () => {
    const { potBb, boardCards, seats, transitionKey } = handle.props
    const seatCoords = getTableSeatLayoutCoords(seats.length)
    const activeIdx = seats.findIndex((s) => s.isHero)
    const activeSeat = activeIdx >= 0 ? seats[activeIdx] : undefined
    const activeCoords = activeIdx >= 0 ? seatCoords[activeIdx] : undefined

    const currentTurnKey = `${activeSeat?.pos ?? ''}|${transitionKey}`
    if (activeSeat && currentTurnKey !== prevTurnKey) {
      if (prevTurnKey) turnArrivalTick++
      prevTurnKey = currentTurnKey
    }

    return (
      <div
        class="rw-felt-box"
        data-tst="study-poker-table"
        data-players={seats.length}
        data-active-seat={activeSeat?.pos ?? ''}
        data-turn-tick={turnArrivalTick}
        style={{ height: seats.length >= 8 ? '272px' : '248px' }}
      >
        <div
          class="rw-felt-ring"
          style={{ inset: seats.length >= 8 ? '40px 64px' : '36px 54px' }}
        >
          <div class="rw-felt-pot-pill tabular-nums">
            <span class="rw-pot-chip" aria-hidden="true" />
            <span>POT {potBb} BB</span>
          </div>
          <div class="flex items-center gap-1.5 min-h-[26px]">
            {boardCards.length > 0 ? (
              boardCards.map((c) => <CardMini key={c.code} rank={c.rank} suit={c.suit} />)
            ) : (
              <span class="text-[11px] font-medium tracking-wide text-text-secondary/85">翻前决策</span>
            )}
          </div>
        </div>

        {/* Smoothly gliding ambient turn spotlight orbiting to the newly active player */}
        <div
          key="turn-beacon"
          data-tst="table-turn-beacon"
          aria-hidden="true"
          class="rw-turn-beacon"
          data-active={activeCoords ? 'true' : 'false'}
          style={{
            left: `${activeCoords?.x ?? 50}%`,
            top: `${activeCoords?.y ?? 50}%`,
            opacity: activeCoords ? 1 : 0,
          }}
        />

        {seats.map((seat, idx) => {
          const coords = seatCoords[idx] ?? { x: 50, y: 50 }
          const isTurn = seat.isHero
          return (
            <div
              key={seat.pos}
              data-tst={`table-seat-${seat.pos}`}
              data-seat-pos={seat.pos}
              data-hero={seat.isHero ? 'true' : 'false'}
              data-villain={seat.isVillain ? 'true' : 'false'}
              data-folded={seat.isFolded ? 'true' : 'false'}
              data-turn-active={isTurn ? 'true' : 'false'}
              class="rw-felt-seat flex flex-col items-center leading-tight"
              style={{
                left: `${coords.x}%`,
                top: `${coords.y}%`,
                transform: isTurn ? 'translate(-50%, -50%) scale(1.06)' : 'translate(-50%, -50%) scale(1)',
                opacity: seat.isFolded ? 0.38 : 1,
                zIndex: isTurn ? 5 : seat.isVillain ? 3 : 2,
              }}
            >
              {isTurn ? (
                <span
                  key={`ripple-${turnArrivalTick}`}
                  aria-hidden="true"
                  class="rw-turn-ripple"
                />
              ) : null}
              {seat.isDealer ? (
                <span
                  data-tst="dealer-button"
                  title="Dealer (BTN)"
                  class="rw-dealer-puck"
                >
                  D
                </span>
              ) : null}
              <div class="relative z-[1] flex items-center gap-1">
                {isTurn ? <span class="rw-turn-dot" aria-hidden="true" /> : null}
                <strong class="text-[11px] font-bold text-text-primary">{seat.pos}</strong>
                {isTurn ? (
                  <span class="rounded bg-primary-main/20 px-1 py-px text-[9px] font-bold text-primary-main">
                    Hero
                  </span>
                ) : seat.isVillain ? (
                  <span class="text-[9px] font-semibold text-[var(--clr-yellow)]">Villain</span>
                ) : null}
              </div>
              <div class="relative z-[1] flex items-center gap-1 text-[10px] tabular-nums text-text-secondary">
                <span>{seat.isFolded ? 'Fold' : `${seat.remainingBb}bb`}</span>
                {!seat.isFolded && seat.committedBb > 0 ? (
                  <span class="text-primary-main font-semibold">· {seat.committedBb}</span>
                ) : null}
              </div>
            </div>
          )
        })}
      </div>
    )
  }
}
