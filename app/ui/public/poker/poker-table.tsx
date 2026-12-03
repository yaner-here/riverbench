import { ref } from 'remix/component'
import type { Handle, RemixNode } from 'remix/component'

import { CardMini, type CardSuit } from '../icons.tsx'
import { getUiLocale } from '../i18n/locale-scope.tsx'

export interface PokerTableCard {
  code: string
  rank: string
  suit: CardSuit
}

export interface PokerTableSeat {
  pos: string
  remainingBb: number
  committedBb?: number
  isHero?: boolean
  isVillain?: boolean
  isFolded?: boolean
  isDealer?: boolean
  coords?: { x: number; y: number }
  holeCards?: readonly (PokerTableCard | null)[]
  holeCardsTestId?: string
  statusText?: string
}

export interface PokerTableProps {
  potBb: number
  boardCards: readonly PokerTableCard[]
  seats: readonly PokerTableSeat[]
  activeSeatPos?: string
  transitionKey?: string
  height?: number
  showChipStacks?: boolean
  emptyBoard?: RemixNode
  potSuffix?: string
  label?: string
  testId?: string
}

const SIDE_SEAT_INSET_PERCENT = 16

export function getTableSeatLayoutCoords(playersCount: number): Array<{ x: number; y: number }> {
  if (playersCount === 2) {
    return [
      { x: 50, y: 84 },
      { x: 50, y: 16 },
    ]
  }
  if (playersCount === 3) {
    return [
      { x: 50, y: 84 },
      { x: 18, y: 24 },
      { x: 82, y: 24 },
    ]
  }
  if (playersCount === 4) {
    return [
      { x: 24, y: 18 },
      { x: 76, y: 18 },
      { x: 76, y: 82 },
      { x: 24, y: 82 },
    ]
  }
  if (playersCount === 5) {
    return [
      { x: 50, y: 14 },
      { x: 86, y: 38 },
      { x: 72, y: 83 },
      { x: 28, y: 83 },
      { x: 14, y: 38 },
    ]
  }
  if (playersCount === 8) {
    return [
      { x: 34, y: 14 },
      { x: 66, y: 14 },
      { x: 89, y: 34 },
      { x: 89, y: 66 },
      { x: 66, y: 86 },
      { x: 34, y: 86 },
      { x: 11, y: 66 },
      { x: 11, y: 34 },
    ]
  }
  if (playersCount === 9) {
    return [
      { x: 26, y: 14 },
      { x: 50, y: 11 },
      { x: 74, y: 14 },
      { x: 89, y: 37 },
      { x: 88, y: 68 },
      { x: 66, y: 87 },
      { x: 34, y: 87 },
      { x: 12, y: 68 },
      { x: 11, y: 37 },
    ]
  }
  // 6-max default clockwise around oval
  return [
    { x: 30, y: 21 },
    { x: 70, y: 21 },
    { x: 100 - SIDE_SEAT_INSET_PERCENT, y: 50 },
    { x: 70, y: 79 },
    { x: 30, y: 79 },
    { x: SIDE_SEAT_INSET_PERCENT, y: 50 },
  ]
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

type Point = { x: number; y: number }
type ChipAnchor = Point & { sideSeat: boolean; offsetX?: number; offsetY?: number }
type Bounds = Pick<DOMRectReadOnly, 'left' | 'right' | 'top' | 'bottom'>
const TURN_SEAT_SCALE = 1.06
const FELT_RING_BORDER = 8

function getFeltRingInsets(playersCount: number): Point {
  return playersCount >= 8 ? { x: 84, y: 58 } : { x: 76, y: 54 }
}

function seatChipAnchor(
  { x, y }: { x: number; y: number },
  tableWidth: number,
  tableHeight: number,
  boardCardCount: number,
  hasSeatDetails: boolean,
): ChipAnchor {
  const dx = x - 50
  const dy = y - 50
  const sideSeat = Math.abs(dx) >= 30 && Math.abs(dy) <= 18
  if (sideSeat) {
    const inward = dx < 0 ? 1 : -1
    const horizontalInset = 68
    const centerHalfWidth = Math.max(72, boardCardCount * 20)
    const horizontalRoom = Math.abs(dx) * tableWidth / 100 - centerHalfWidth
    if (horizontalRoom >= horizontalInset + 14) {
      return { x, y, sideSeat, offsetX: inward * horizontalInset }
    }
    if (Math.abs(dy) < 10) {
      // Stay close to the seat when the board leaves no room in its row.
      return {
        x, y, sideSeat, offsetX: inward * 28,
        offsetY: (dy < 0 ? -1 : 1) * (hasSeatDetails ? 56 : 43),
      }
    }
    return { x: 50 + dx * 0.59, y: dy < 0 ? Math.min(y, 34) : Math.max(y, 66), sideSeat }
  }

  const centeredSeat = Math.abs(dx) < 10
  const compact = tableHeight < 260
  const inset = centeredSeat ? (compact ? 25 : dy < 0 ? 42 : 48) : hasSeatDetails ? 56 : 43
  const sideOffset = compact ? 68 : hasSeatDetails ? 60 : 0
  return {
    // Give centered seats with hole cards enough room beside the board.
    x,
    y,
    sideSeat,
    offsetX: centeredSeat ? (dy < 0 ? 1 : -1) * sideOffset : 0,
    offsetY: (dy < 0 ? 1 : -1) * inset,
  }
}

function centerOf({ left, right, top, bottom }: Bounds): Point {
  return { x: (left + right) / 2, y: (top + bottom) / 2 }
}

function distanceSquared(a: Point, b: Point): number {
  return (a.x - b.x) ** 2 + (a.y - b.y) ** 2
}

function placeSeatChips(table: HTMLElement, anchors: ReadonlyMap<string, ChipAnchor>) {
  const tableBox = table.getBoundingClientRect()
  const left = tableBox.left + table.clientLeft
  const top = tableBox.top + table.clientTop
  const width = table.clientWidth
  const height = table.clientHeight
  if (!width || !height) return

  const tableCenter = centerOf(tableBox)
  const seats = new Map<string, { center: Point; bounds: Bounds }>()
  const blockers: Bounds[] = Array.from(
    table.querySelectorAll('.rw-dealer-puck, .rw-felt-pot-pill, .rw-felt-board, .rw-table-chips--collected'),
    (element) => element.getBoundingClientRect(),
  )
  for (const seat of table.querySelectorAll<HTMLElement>('.rw-felt-seat[data-seat-pos]')) {
    const rect = seat.getBoundingClientRect()
    const center = centerOf(rect)
    seats.set(seat.dataset.seatPos!, { center, bounds: rect })
    // Reserve space for the seat's full size through the turn highlight transition.
    const halfWidth = Math.max(rect.width, seat.offsetWidth * TURN_SEAT_SCALE) / 2
    const halfHeight = Math.max(rect.height, seat.offsetHeight * TURN_SEAT_SCALE) / 2
    blockers.push({
      left: center.x - halfWidth, right: center.x + halfWidth,
      top: center.y - halfHeight, bottom: center.y + halfHeight,
    })
  }
  const seatCenters = Array.from(seats.values(), ({ center }) => center)
  const gap = 4
  const seatGap = 8
  const placements = []

  // Read every box before changing any positioning styles.
  for (const chip of table.querySelectorAll<HTMLElement>('.rw-table-chips--seat[data-chip-seat]')) {
    const pos = chip.dataset.chipSeat!
    const anchor = anchors.get(pos)
    const seat = seats.get(pos)
    if (!anchor || !seat) continue
    const { center: owner, bounds: seatBox } = seat
    const chipBox = chip.getBoundingClientRect()
    const halfWidth = chipBox.width / 2 + gap
    const halfHeight = chipBox.height / 2 + gap
    const preferred = { ...owner }
    if (anchor.sideSeat) {
      const offset = chipBox.width / 2 + seatGap
      preferred.x = owner.x < tableCenter.x ? seatBox.right + offset : seatBox.left - offset
    } else {
      const offset = chipBox.height / 2 + seatGap
      preferred.y = owner.y < tableCenter.y ? seatBox.bottom + offset : seatBox.top - offset
    }
    const minX = left + halfWidth
    const maxX = left + width - halfWidth
    const minY = top + halfHeight
    const maxY = top + height - halfHeight
    const xs = [preferred.x, owner.x, minX, maxX]
    const ys = [preferred.y, owner.y, minY, maxY]
    // The edge of each obstacle is the nearest clear position on that axis.
    for (const blocker of blockers) {
      xs.push(blocker.left - halfWidth, blocker.right + halfWidth)
      ys.push(blocker.top - halfHeight, blocker.bottom + halfHeight)
    }

    let best: Point | undefined
    let bestPenalty = Infinity
    let bestDistance = Infinity
    candidates: for (const x of xs) {
      if (x < minX || x > maxX) continue
      for (const y of ys) {
        if (y < minY || y > maxY) continue
        const candidate = { x, y }
        const distance = distanceSquared(candidate, preferred)
        if (bestPenalty === 0 && distance >= bestDistance) continue
        if (blockers.some((box) =>
          x > box.left - halfWidth && x < box.right + halfWidth &&
          y > box.top - halfHeight && y < box.bottom + halfHeight)) continue

        const inward = (tableCenter.x - owner.x) * (x - owner.x) + (tableCenter.y - owner.y) * (y - owner.y) > 0
        const ownerDistance = distanceSquared(candidate, owner)
        const nearOwner = seatCenters.every((seat) => seat === owner || distanceSquared(candidate, seat) > ownerDistance)
        // Prefer the part of the felt owned by this seat when it has a clear position.
        const penalty = (inward ? 0 : 2) + (nearOwner ? 0 : 1)
        if (penalty > bestPenalty || (penalty === bestPenalty && distance >= bestDistance)) continue
        best = candidate
        bestPenalty = penalty
        bestDistance = distance
        if (penalty === 0 && distance === 0) break candidates
      }
    }

    placements.push({ chip, best })
    if (best) blockers.push({
      left: best.x - chipBox.width / 2, right: best.x + chipBox.width / 2,
      top: best.y - chipBox.height / 2, bottom: best.y + chipBox.height / 2,
    })
  }
  for (const { chip, best } of placements) {
    if (best) {
      chip.style.setProperty('--seat-chips-x', `${best.x - left}px`)
      chip.style.setProperty('--seat-chips-y', `${best.y - top}px`)
    } else {
      chip.style.removeProperty('--seat-chips-x')
      chip.style.removeProperty('--seat-chips-y')
    }
  }
}

export function PokerTable(handle: Handle<PokerTableProps>) {
  let prevTurnKey = ''
  let prevSeatPos = ''
  let turnArrivalTick = 0
  let railInitialized = false
  let targetRailU = 150
  let targetAngleDeg = 0
  let boxW = 0
  let boxH = 0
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
    const zh = getUiLocale(handle) === 'zh'
    const {
      potBb, boardCards, seats, activeSeatPos, transitionKey, height,
      showChipStacks = false, emptyBoard = zh ? '翻前决策' : 'Preflop decision', potSuffix,
      label = zh ? '牌桌' : 'Poker table', testId,
    } = handle.props
    const ringInsets = getFeltRingInsets(seats.length)
    const halfRingBorder = FELT_RING_BORDER / 2
    const maxRailSeatInset = ringInsets.x + halfRingBorder
    // Spread the rail outward on narrow tables to leave room for the side seats' chips.
    const railSeatInset = `min(${maxRailSeatInset}px, ${SIDE_SEAT_INSET_PERCENT}%)`
    const defaultSeatCoords = getTableSeatLayoutCoords(seats.length)
    const seatCoords = seats.map((seat, index) => {
      const coords = seat.coords ?? defaultSeatCoords[index] ?? { x: 50, y: 50 }
      const railSide = !seat.coords && coords.y === 50 && coords.x !== 50
        ? coords.x < 50 ? 'left' : 'right'
        : undefined
      const left = railSide === 'left' ? railSeatInset :
        railSide === 'right' ? `calc(100% - ${railSeatInset})` : `${coords.x}%`
      return { ...coords, railSide, left }
    })
    const hasRailSideSeats = seatCoords.some(({ railSide }) => railSide !== undefined)
    const ringInsetX = hasRailSideSeats ? `calc(${railSeatInset} - ${halfRingBorder}px)` : `${ringInsets.x}px`
    const activeIdx = seats.findIndex((seat) => seat.pos === activeSeatPos)
    const activeSeat = seats[activeIdx]
    const activeCoords = seatCoords[activeIdx]
    const nominalBoxH = height ?? (seats.length >= 8 ? 316 : 292)
    const seatAmounts = seats.map(({ committedBb = 0 }) => Number(Math.max(0, committedBb).toFixed(2)))
    const totalBb = Number(potBb.toFixed(2))
    const liveBb = seatAmounts.reduce((total, amount) => total + amount, 0)
    const collectedBb = Number(Math.max(0, totalBb - liveBb).toFixed(2))
    const chipAnchors = new Map<string, ChipAnchor>()
    if (showChipStacks && liveBb > 0) {
      seats.forEach(({ pos, holeCards, statusText }, index) => {
        if (seatAmounts[index]! > 0) chipAnchors.set(pos, seatChipAnchor(
          seatCoords[index]!, boxW, nominalBoxH, boardCards.length, Boolean(holeCards?.length || statusText),
        ))
      })
      handle.queueTask((signal) => {
        if (boxEl && !signal.aborted) placeSeatChips(boxEl, chipAnchors)
      })
    }

    const currentTurnKey = `${activeSeat?.pos ?? ''}|${transitionKey}`
    const seatChanged = Boolean(prevTurnKey && activeSeat && prevSeatPos !== activeSeat.pos)
    if (activeSeat && currentTurnKey !== prevTurnKey) {
      if (seatChanged) turnArrivalTick++
      prevTurnKey = currentTurnKey
      prevSeatPos = activeSeat.pos
    }

    const activeBoxW = boxW || 468
    const activeBoxH = boxH || nominalBoxH
    const railSeatX = Math.min(maxRailSeatInset, activeBoxW * SIDE_SEAT_INSET_PERCENT / 100)
    if (activeCoords) {
      const insetX = hasRailSideSeats ? railSeatX - halfRingBorder : ringInsets.x
      const ringW = Math.max(120, activeBoxW - insetX * 2 + 10)
      const ringH = Math.max(80, activeBoxH - ringInsets.y * 2 + 10)
      const railX = activeCoords.railSide === 'left' ? 0 :
        activeCoords.railSide === 'right' ? 100 : activeCoords.x
      const targetMod = getTableRailPerimeterU(railX, activeCoords.y, ringW, ringH)
      const nextAngleMod = getSeatAngleDeg(activeCoords.x, activeCoords.y, activeBoxW, activeBoxH)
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

    const beaconX = activeCoords?.railSide === 'left' ? railSeatX :
      activeCoords?.railSide === 'right' ? activeBoxW - railSeatX :
      ((activeCoords?.x ?? 50) / 100) * activeBoxW
    const beaconY = ((activeCoords?.y ?? 50) / 100) * activeBoxH

    return (
      <div
        class="rw-felt-box rw-poker-table"
        role="group"
        aria-label={label}
        data-tst={testId}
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
            if (bw > 80 && (bw !== boxW || bh !== boxH)) {
              boxW = bw
              boxH = bh
              void handle.update()
            }
          }
          syncSize()
          void el.ownerDocument.fonts?.ready.then(() => {
            if (el === boxEl && el.isConnected && !handle.signal.aborted && handle.props.showChipStacks) void handle.update()
          })
          if (typeof ResizeObserver !== 'undefined') {
            boxObserver?.disconnect()
            boxObserver = new ResizeObserver(syncSize)
            boxObserver.observe(el)
          }
        })}
      >
        <div
          class={showChipStacks ? 'rw-felt-ring rw-felt-ring--chips' : 'rw-felt-ring'}
          style={{ inset: `${ringInsets.y}px ${ringInsetX}`, borderWidth: `${FELT_RING_BORDER}px` }}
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

          <div class="rw-felt-pot-pill tabular-nums" data-tst="table-pot" data-amount-bb={totalBb}>
            <span class="rw-pot-chip" aria-hidden="true" />
            <span>POT {totalBb} BB{potSuffix ? ` · ${potSuffix}` : null}</span>
          </div>
          <div class="rw-felt-board" data-tst="table-board"
            style={{ '--felt-board-card-count': String(boardCards.length) }}>
            {boardCards.length > 0 ? (
              boardCards.map(({ code, rank, suit }) => (
                <span key={code} class="rw-felt-board-card" data-board-card={code}>
                  <CardMini rank={rank} suit={suit} tall />
                </span>
              ))
            ) : (
              <span class="font-medium tracking-wide text-text-secondary/85">{emptyBoard}</span>
            )}
          </div>
          {showChipStacks ? (
            <div
              class="rw-table-chips rw-table-chips--collected"
              role="img"
              aria-label={zh ? `已归集底池 ${collectedBb} BB` : `Collected pot ${collectedBb} BB`}
              data-tst="table-collected-pot"
              data-amount-bb={collectedBb}
            >
              {collectedBb > 0 ? (
                <span class="rw-table-chip-pile" aria-hidden="true">
                  <span class="rw-table-chip-disc" />
                  <span class="rw-table-chip-disc" />
                </span>
              ) : null}
              {collectedBb} BB
            </div>
          ) : null}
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
          const coords = seatCoords[idx]!
          const isTurn = seat.pos === activeSeatPos
          const committedBb = seatAmounts[idx]!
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
                left: coords.left,
                top: `${coords.y}%`,
                transform: `translate(-50%, -50%) scale(${isTurn ? TURN_SEAT_SCALE : 1})`,
                opacity: seat.isFolded ? 0.45 : 1,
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
                  title={zh ? '庄家（BTN）' : 'Dealer (BTN)'}
                  class="rw-dealer-puck"
                >
                  D
                </span>
              ) : null}
              <div class="relative z-[1] flex items-center gap-1">
                {isTurn ? <span class="rw-turn-dot" aria-hidden="true" /> : null}
                <strong class="font-bold text-text-primary">{seat.pos}</strong>
              </div>
              <div class="rw-felt-seat-stack relative z-[1] flex items-center gap-1 tabular-nums text-text-secondary">
                <span>{seat.isFolded ? (zh ? '弃牌' : 'Fold') : `${seat.remainingBb}bb`}</span>
                {!showChipStacks && !seat.isFolded && committedBb > 0 ? (
                  <span class="text-primary-main font-semibold">· {committedBb}</span>
                ) : null}
              </div>
              {seat.holeCards?.length ? (
                <span class="rw-felt-seat-cards" data-tst={seat.holeCardsTestId}>
                  {seat.holeCards.map((card, index) => card ? (
                    <CardMini key={card.code} rank={card.rank} suit={card.suit} tall />
                  ) : (
                    <span key={index} class="rw-felt-hidden-card" role="img" aria-label={zh ? '未公开底牌' : 'Hidden hole card'}>?</span>
                  ))}
                </span>
              ) : seat.statusText ? <span class="text-text-secondary">{seat.statusText}</span> : null}
            </div>
          )
        })}
        {seats.map(({ pos }, index) => {
          const amount = seatAmounts[index]!
          const anchor = chipAnchors.get(pos)
          if (!anchor) return null
          const coords = seatCoords[index]!
          const left = coords.railSide ? coords.left : `${anchor.x}%`
          return (
            <div
              key={`chips-${pos}`}
              class="rw-table-chips rw-table-chips--seat"
              style={{
                left: `var(--seat-chips-x, calc(${left} + ${anchor.offsetX ?? 0}px))`,
                top: `var(--seat-chips-y, calc(${anchor.y}% + ${anchor.offsetY ?? 0}px))`,
              }}
              role="img"
              aria-label={zh ? `${pos} 本街投入 ${amount} BB` : `${pos}, ${amount} BB committed this street`}
              data-tst="table-seat-chips"
              data-chip-seat={pos}
              data-amount-bb={amount}
            >
              <span class="rw-table-chip-disc" aria-hidden="true" />
              {amount}
            </div>
          )
        })}
      </div>
    )
  }
}
