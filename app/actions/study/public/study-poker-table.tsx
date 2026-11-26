import { ref } from 'remix/component'
import type { Handle } from 'remix/component'

import { CardMini } from '../../../ui/public/icons.tsx'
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

function buildStadiumPath(width: number, height: number): string {
  const r = Math.max(12, Math.min(width, height) / 2 - 2)
  const x0 = Number((r + 2).toFixed(1))
  const x1 = Number(Math.max(x0, width - r - 2).toFixed(1))
  const yTop = 2
  const yBot = Number((height - 2).toFixed(1))
  const rFixed = Number(r.toFixed(1))
  return `M ${x0} ${yTop} L ${x1} ${yTop} A ${rFixed} ${rFixed} 0 0 1 ${x1} ${yBot} L ${x0} ${yBot} A ${rFixed} ${rFixed} 0 0 1 ${x0} ${yTop} Z`
}

let railMaskSeq = 0

export function StudyPokerTable(handle: Handle<StudyPokerTableProps>) {
  let prevTurnKey = ''
  let prevSeatPos = ''
  let turnArrivalTick = 0
  let railInitialized = false
  let targetRailU = 150
  let railDir: 1 | -1 = 1
  let ringW = 360
  let ringH = 176
  let ringEl: HTMLElement | undefined
  let ringObserver: ResizeObserver | undefined

  // Live SVG refs driven directly at 60fps (zero Remix re-renders)
  let maskPathEl: SVGPathElement | undefined
  let auraPathEl: SVGPathElement | undefined
  let bodyPathEl: SVGPathElement | undefined
  let flowPathEl: SVGPathElement | undefined
  let headPathEl: SVGPathElement | undefined

  // Continuous animation state
  let animRaf = 0
  let animCurrentU = 150
  let animFromU = 150
  let animStartMs = 0
  let animDurationMs = 680
  let isTransitioning = false
  let flowOffset = 0
  let lastFrameMs = 0
  const maskId = `rw-rail-mask-${++railMaskSeq}`

  const applyRailFrame = (now: number) => {
    const dt = lastFrameMs ? Math.min(0.05, (now - lastFrameMs) / 1000) : 0.016
    lastFrameMs = now

    // Smoothly interpolate ribbon position from prev seat -> next seat along the curved rim
    let surge = 0
    if (isTransitioning) {
      const elapsed = now - animStartMs
      const t = Math.max(0, Math.min(1, elapsed / animDurationMs))
      // Cubic ease-out
      const eased = 1 - Math.pow(1 - t, 3)
      animCurrentU = animFromU + (targetRailU - animFromU) * eased
      surge = Math.sin(t * Math.PI) // Peaks mid-flight between seats
      if (t >= 1) {
        animCurrentU = targetRailU
        isTransitioning = false
      }
    } else {
      animCurrentU = targetRailU
    }

    // Continuous directional flowing droplets (always moving in `railDir`)
    const flowSpeed = 95 + surge * 170
    flowOffset -= railDir * flowSpeed * dt

    // Continuous breathing pulse (0.58 .. 1.0) boosted by arrival/flight surge
    const breath = 0.58 + 0.42 * (0.5 + 0.5 * Math.sin(now * 0.0032))
    const dynamicOpacity = Math.min(1, breath + surge * 0.38)
    const bodyLen = 115 + surge * 75
    const headLen = 34 + surge * 22
    const maskLen = 210 + surge * 85

    const maskOffset = -(animCurrentU - maskLen * 0.5)
    const auraOffset = -(animCurrentU - maskLen * 0.5)
    const bodyOffset =
      railDir > 0 ? -(animCurrentU - bodyLen * 0.72) : -(animCurrentU - bodyLen * 0.28)
    const headOffset =
      railDir > 0 ? -(animCurrentU - headLen * 0.85) : -(animCurrentU - headLen * 0.15)

    if (maskPathEl) {
      maskPathEl.setAttribute('stroke-dasharray', `${maskLen.toFixed(1)} ${(1000 - maskLen).toFixed(1)}`)
      maskPathEl.setAttribute('stroke-dashoffset', maskOffset.toFixed(2))
    }
    if (auraPathEl) {
      auraPathEl.setAttribute('stroke-dasharray', `${maskLen.toFixed(1)} ${(1000 - maskLen).toFixed(1)}`)
      auraPathEl.setAttribute('stroke-dashoffset', auraOffset.toFixed(2))
      auraPathEl.style.opacity = dynamicOpacity.toFixed(3)
    }
    if (bodyPathEl) {
      bodyPathEl.setAttribute('stroke-dasharray', `${bodyLen.toFixed(1)} ${(1000 - bodyLen).toFixed(1)}`)
      bodyPathEl.setAttribute('stroke-dashoffset', bodyOffset.toFixed(2))
      bodyPathEl.style.opacity = Math.min(1, 0.72 + breath * 0.28).toFixed(3)
    }
    if (flowPathEl) {
      flowPathEl.setAttribute('stroke-dashoffset', flowOffset.toFixed(2))
      flowPathEl.style.opacity = Math.min(1, 0.75 + surge * 0.25).toFixed(3)
    }
    if (headPathEl) {
      headPathEl.setAttribute('stroke-dasharray', `${headLen.toFixed(1)} ${(1000 - headLen).toFixed(1)}`)
      headPathEl.setAttribute('stroke-dashoffset', headOffset.toFixed(2))
      headPathEl.style.opacity = Math.min(1, 0.78 + breath * 0.22).toFixed(3)
    }
  }

  const ensureAnimLoop = () => {
    if (typeof window === 'undefined' || typeof requestAnimationFrame !== 'function') return
    if (animRaf) return
    const step = (now: number) => {
      if (handle.signal.aborted) {
        animRaf = 0
        return
      }
      applyRailFrame(now)
      animRaf = requestAnimationFrame(step)
    }
    animRaf = requestAnimationFrame(step)
  }

  handle.signal.addEventListener(
    'abort',
    () => {
      ringObserver?.disconnect()
      ringObserver = undefined
      if (animRaf && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(animRaf)
        animRaf = 0
      }
    },
    { once: true },
  )

  return () => {
    const { potBb, boardCards, seats, transitionKey } = handle.props
    const seatCoords = getTableSeatLayoutCoords(seats.length)
    const activeIdx = seats.findIndex((s) => s.isHero)
    const activeSeat = activeIdx >= 0 ? seats[activeIdx] : undefined
    const activeCoords = activeIdx >= 0 ? seatCoords[activeIdx] : undefined

    const currentTurnKey = `${activeSeat?.pos ?? ''}|${transitionKey}`
    if (activeSeat && currentTurnKey !== prevTurnKey) {
      if (prevTurnKey && prevSeatPos !== activeSeat.pos) turnArrivalTick++
      prevTurnKey = currentTurnKey
      prevSeatPos = activeSeat.pos
    }

    if (activeCoords) {
      const targetMod = getTableRailPerimeterU(activeCoords.x, activeCoords.y, ringW, ringH)
      if (!railInitialized) {
        targetRailU = targetMod
        animCurrentU = targetMod
        animFromU = targetMod
        railInitialized = true
      } else {
        const curMod = ((targetRailU % 1000) + 1000) % 1000
        let delta = targetMod - curMod
        if (delta > 500) delta -= 1000
        if (delta < -500) delta += 1000
        if (Math.abs(Math.abs(delta) - 500) <= 2) delta = 500
        if (delta !== 0) {
          railDir = delta > 0 ? 1 : -1
          animFromU = animCurrentU
          targetRailU += delta
          animStartMs = typeof performance !== 'undefined' ? performance.now() : Date.now()
          isTransitioning = true
        }
      }
    }

    const railPath = buildStadiumPath(ringW, ringH)
    const staticAuraOffset = -(targetRailU - 105)
    const staticBodyOffset = railDir > 0 ? -(targetRailU - 82) : -(targetRailU - 33)
    const staticHeadOffset = railDir > 0 ? -(targetRailU - 29) : -(targetRailU - 5)

    return (
      <div
        class="rw-felt-box"
        data-tst="study-poker-table"
        data-players={seats.length}
        data-active-seat={activeSeat?.pos ?? ''}
        data-turn-tick={turnArrivalTick}
        data-rail-dir={railDir > 0 ? 'cw' : 'ccw'}
        style={{ height: seats.length >= 8 ? '272px' : '248px' }}
      >
        <div
          class="rw-felt-ring"
          style={{ inset: seats.length >= 8 ? '40px 64px' : '36px 54px' }}
          mix={ref((el) => {
            if (!el || el === ringEl) return
            ringEl = el
            const syncSize = () => {
              const nextW = Math.round(el.clientWidth + 10)
              const nextH = Math.round(el.clientHeight + 10)
              if (nextW > 40 && nextH > 40 && (nextW !== ringW || nextH !== ringH)) {
                ringW = nextW
                ringH = nextH
                void handle.update()
              }
            }
            syncSize()
            ensureAnimLoop()
            if (typeof ResizeObserver !== 'undefined') {
              ringObserver?.disconnect()
              ringObserver = new ResizeObserver(syncSize)
              ringObserver.observe(el)
            }
          })}
        >
          {/* Directional breathing flowing light ribbon along the table rim */}
          <svg
            key="rail-ribbon-svg"
            data-tst="table-turn-rail"
            data-rail-u={((targetRailU % 1000) + 1000) % 1000}
            data-rail-dir={railDir > 0 ? 'cw' : 'ccw'}
            class="rw-table-rail-svg"
            viewBox={`0 0 ${ringW} ${ringH}`}
            preserveAspectRatio="none"
            aria-hidden="true"
            style={{ opacity: activeCoords ? 1 : 0 }}
          >
            <defs>
              <mask id={maskId}>
                <path
                  key="rail-mask-arc"
                  d={railPath}
                  pathLength={1000}
                  fill="none"
                  stroke="#ffffff"
                  stroke-width="18"
                  stroke-linecap="round"
                  mix={ref((el) => {
                    maskPathEl = el as unknown as SVGPathElement
                    maskPathEl.setAttribute('stroke-dasharray', '210 790')
                    maskPathEl.setAttribute('stroke-dashoffset', `${staticAuraOffset}`)
                    ensureAnimLoop()
                  })}
                />
              </mask>
            </defs>
            <path
              key="rail-track"
              d={railPath}
              pathLength={1000}
              class="rw-rail-base"
            />
            <path
              key="rail-aura"
              d={railPath}
              pathLength={1000}
              class="rw-rail-aura"
              mix={ref((el) => {
                auraPathEl = el as unknown as SVGPathElement
                auraPathEl.setAttribute('stroke-dasharray', '210 790')
                auraPathEl.setAttribute('stroke-dashoffset', `${staticAuraOffset}`)
              })}
            />
            <path
              key="rail-body"
              d={railPath}
              pathLength={1000}
              class="rw-rail-body"
              mix={ref((el) => {
                bodyPathEl = el as unknown as SVGPathElement
                bodyPathEl.setAttribute('stroke-dasharray', '115 885')
                bodyPathEl.setAttribute('stroke-dashoffset', `${staticBodyOffset}`)
              })}
            />
            <path
              key="rail-flow"
              d={railPath}
              pathLength={1000}
              class="rw-rail-flow"
              stroke-dasharray="12 18"
              mask={`url(#${maskId})`}
              mix={ref((el) => {
                flowPathEl = el as unknown as SVGPathElement
                flowPathEl.setAttribute('stroke-dashoffset', '0')
              })}
            />
            <path
              key="rail-head"
              d={railPath}
              pathLength={1000}
              class="rw-rail-head"
              mix={ref((el) => {
                headPathEl = el as unknown as SVGPathElement
                headPathEl.setAttribute('stroke-dasharray', '34 966')
                headPathEl.setAttribute('stroke-dashoffset', `${staticHeadOffset}`)
              })}
            />
          </svg>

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
