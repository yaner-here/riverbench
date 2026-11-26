import { ref } from 'remix/component'
import type { Handle } from 'remix/component'

import { CardMini, WorkbenchIcon } from '../../../ui/public/icons.tsx'
import { getTableSeatLayoutCoords, type TableSeatInfo } from './study-types.ts'

export interface StudyPokerTableProps {
  potBb: number
  boardCards: ReadonlyArray<{ code: string; rank: string; suit: 's' | 'h' | 'd' | 'c' }>
  seats: readonly TableSeatInfo[]
  transitionKey: string
}

/**
 * Maps a seat percentage coordinate (0..100, 0..100) onto normalized perimeter [0, 1000)
 * of a stadium capsule of size (width x height) matching CSS `border-radius: 999px`.
 */
export function getTableRailPerimeterU(
  xPct: number,
  yPct: number,
  width = 360,
  height = 176,
): number {
  const r = Math.max(12, Math.min(width, height) / 2 - 2)
  const x0 = r + 2
  const x1 = Math.max(x0, width - r - 2)
  const straight = Math.max(0, x1 - x0)
  const arc = Math.PI * r
  const total = 2 * straight + 2 * arc

  const x = (xPct / 100) * width
  const y = (yPct / 100) * height
  const cy = height / 2

  let s = 0
  if (x >= x0 && x <= x1) {
    s = y <= cy ? x - x0 : straight + arc + (x1 - x)
  } else if (x > x1) {
    const theta = Math.atan2(y - cy, x - x1)
    const norm = Math.max(0, Math.min(Math.PI, theta + Math.PI / 2))
    s = straight + norm * r
  } else {
    const theta = Math.atan2(y - cy, x - x0)
    let rel = theta - Math.PI / 2
    if (rel < 0) rel += 2 * Math.PI
    const norm = Math.max(0, Math.min(Math.PI, rel))
    s = 2 * straight + arc + norm * r
  }
  return Math.round(((s / total) * 1000 + 1000) % 1000)
}

function getSeatAngleDeg(xPct: number, yPct: number, boxW: number, boxH: number): number {
  const dx = ((xPct - 50) / 100) * boxW
  const dy = ((yPct - 50) / 100) * boxH
  return Math.round(((Math.atan2(dx, -dy) * 180) / Math.PI + 360) % 360)
}

export function StudyPokerTable(handle: Handle<StudyPokerTableProps>) {
  let prevTurnKey = ''
  let prevSeatPos = ''
  let turnArrivalTick = 0
  let railInitialized = false
  let targetRailU = 150
  let targetAngleDeg = 0
  let boxW = 468
  let boxH = 292
  let ringW = 326
  let ringH = 194
  let boxEl: HTMLElement | undefined
  let boxObserver: ResizeObserver | undefined

  handle.signal.addEventListener(
    'abort',
    () => {
      boxObserver?.disconnect()
      boxObserver = undefined
    },
    { once: true },
  )

  return () => {
    const { potBb, boardCards, seats, transitionKey } = handle.props
    const seatCoords = getTableSeatLayoutCoords(seats.length)
    const activeIdx = seats.findIndex((s) => s.isHero)
    const activeSeat = activeIdx >= 0 ? seats[activeIdx] : undefined
    const activeCoords = activeIdx >= 0 ? seatCoords[activeIdx] : undefined
    const nominalBoxH = seats.length >= 8 ? 316 : 292

    const currentTurnKey = `${activeSeat?.pos ?? ''}|${transitionKey}`
    const seatChanged = Boolean(prevTurnKey && activeSeat && prevSeatPos !== activeSeat.pos)
    if (activeSeat && currentTurnKey !== prevTurnKey) {
      if (seatChanged) turnArrivalTick++
      prevTurnKey = currentTurnKey
      prevSeatPos = activeSeat.pos
    }

    if (activeCoords) {
      const targetMod = getTableRailPerimeterU(activeCoords.x, activeCoords.y, ringW, ringH)
      const nextAngleMod = getSeatAngleDeg(activeCoords.x, activeCoords.y, boxW, boxH || nominalBoxH)
      if (!railInitialized) {
        targetRailU = targetMod
        targetAngleDeg = nextAngleMod
        railInitialized = true
      } else {
        const curMod = ((targetRailU % 1000) + 1000) % 1000
        let delta = targetMod - curMod
        if (delta < 0) delta += 1000
        if (seatChanged && delta !== 0) targetRailU += delta
        else targetRailU = targetMod

        const curAngleMod = ((targetAngleDeg % 360) + 360) % 360
        let angleDelta = nextAngleMod - curAngleMod
        if (seatChanged) {
          if (angleDelta < 0) angleDelta += 360
        } else {
          if (angleDelta > 180) angleDelta -= 360
          if (angleDelta < -180) angleDelta += 360
        }
        if (angleDelta !== 0) targetAngleDeg += angleDelta
      }
    }

    const activeBoxW = boxW || 468
    const activeBoxH = boxH || nominalBoxH
    const beaconX = ((activeCoords?.x ?? 50) / 100) * activeBoxW
    const beaconY = ((activeCoords?.y ?? 50) / 100) * activeBoxH

    return (
      <div
        class="rw-felt-box"
        data-tst="study-poker-table"
        data-players={seats.length}
        data-active-seat={activeSeat?.pos ?? ''}
        data-turn-tick={turnArrivalTick}
        data-rail-dir="cw"
        style={{ height: `${nominalBoxH}px` }}
        mix={ref((el) => {
          if (!el || el === boxEl) return
          boxEl = el
          const syncSize = () => {
            const bw = Math.round(el.clientWidth)
            const bh = Math.round(el.clientHeight)
            const padX = seats.length >= 8 ? 84 : 76
            const padY = seats.length >= 8 ? 58 : 54
            const rw = Math.max(120, bw - padX * 2 + 10)
            const rh = Math.max(80, bh - padY * 2 + 10)
            if (bw > 80 && (bw !== boxW || bh !== boxH || rw !== ringW || rh !== ringH)) {
              boxW = bw
              boxH = bh
              ringW = rw
              ringH = rh
              void handle.update()
            }
          }
          syncSize()
          if (typeof ResizeObserver !== 'undefined') {
            boxObserver?.disconnect()
            boxObserver = new ResizeObserver(syncSize)
            boxObserver.observe(el)
          }
        })}
      >
        <div
          class="rw-felt-ring"
          style={{ inset: seats.length >= 8 ? '58px 84px' : '54px 76px' }}
        >
          {/* Pure GPU-compositor CSS @keyframes clockwise flowing light ribbon + transform transition */}
          <div
            key="rail-ribbon-shell"
            data-tst="table-turn-rail"
            data-rail-u={((targetRailU % 1000) + 1000) % 1000}
            data-rail-dir="cw"
            class="rw-table-rail-shell"
            aria-hidden="true"
            style={{ opacity: activeCoords ? 1 : 0 }}
          >
            <div
              key="rail-sector-arc"
              class="rw-rail-sector-arc"
              style={{ transform: `rotate(${targetAngleDeg}deg)` }}
            >
              <div
                key="rail-flow-ring"
                class="rw-rail-flow-ring"
                data-rail-dir="cw"
              />
            </div>
          </div>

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

        {/* GPU compositor transform-gliding ambient turn spotlight */}
        <div
          key="turn-beacon"
          data-tst="table-turn-beacon"
          aria-hidden="true"
          class="rw-turn-beacon"
          data-active={activeCoords ? 'true' : 'false'}
          style={{
            transform: `translate3d(${(beaconX - 63).toFixed(1)}px, ${(beaconY - 37).toFixed(1)}px, 0)`,
            opacity: activeCoords ? 1 : 0,
          }}
        />

        {seats.map((seat, idx) => {
          const coords = seatCoords[idx] ?? { x: 50, y: 50 }
          const isTurn = seat.isHero
          const avatarSide: 'top' | 'bottom' | 'left' | 'right' =
            coords.y <= 32 ? 'top' : coords.y >= 68 ? 'bottom' : coords.x >= 50 ? 'right' : 'left'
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
                opacity: seat.isFolded ? 0.45 : 1,
                zIndex: isTurn ? 5 : seat.isVillain ? 3 : 2,
              }}
            >
              <span
                data-tst={`seat-avatar-${seat.pos}`}
                data-side={avatarSide}
                data-folded={seat.isFolded ? 'true' : 'false'}
                class="rw-seat-avatar"
                aria-hidden="true"
              >
                <WorkbenchIcon name="account" />
              </span>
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
