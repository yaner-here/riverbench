import type { PreparedWasmContext } from './prepare.ts'
import { jsCardToNative } from '../wasm-solver.ts'
import { cardText } from '../poker.js'

export function buildCompactModelFromContext(ctx: PreparedWasmContext): {
  modelText: string
  rootHistory: string
  scale: number
  heroSeat: 0 | 1
  heroPriorChips: number
  nativeIdToHeroIdx: Map<string, number>
  nativeIdToVilIdx: Map<string, number>
} {
  const S = 1000 // Milli-BB integer chips.
  const heroSeat: 0 | 1 = ctx.actor === 'OOP' ? 0 : 1
  const vilSeat: 0 | 1 = heroSeat === 0 ? 1 : 0
  const halfPotChips = Math.max(1, Math.round((ctx.pot * S) / 2))
  const fChips = Math.max(0, Math.min(Math.round(ctx.stack * S), Math.round(ctx.facing * S)))
  const stackChips = Math.round(ctx.stack * S)

  const seatRanges = [ctx.actor === 'OOP' ? ctx.H : ctx.V, ctx.actor === 'OOP' ? ctx.V : ctx.H]
  const seatStacks = [0, 0]
  const seatCommitted = [0, 0]
  const seatStreet = [0, 0]
  const seatLastActed = [-1, -1]

  seatStacks[heroSeat] = stackChips
  seatCommitted[heroSeat] = halfPotChips
  seatStreet[heroSeat] = 0
  seatLastActed[heroSeat] = -1

  seatStacks[vilSeat] = Math.max(0, stackChips - fChips)
  seatCommitted[vilSeat] = halfPotChips + fChips
  seatStreet[vilSeat] = fChips
  if (fChips > 0) {
    seatLastActed[vilSeat] = fChips
  } else if (heroSeat === 1) {
    // OOP checked to IP
    seatLastActed[0] = 0
  }

  const node = ctx.req.bettingNode
  node?.seats.forEach((seat, index) => {
    seatStacks[index] = seat.behind
    seatCommitted[index] = seat.committed
    seatStreet[index] = seat.street
    seatLastActed[index] = seat.lastActed
  })
  const price = node?.price ?? fChips
  const aggressionCount = node?.raises ?? (fChips > 0 ? 1 : 0)
  const nativeIdentity = (holes: readonly number[]) =>
    holes
      .map(jsCardToNative)
      .sort((a, b) => a - b)
      .map((c) => `${c},`)
      .join('')

  const nativeIdToHeroIdx = new Map<string, number>()
  for (let i = 0; i < ctx.H.length; i++) nativeIdToHeroIdx.set(nativeIdentity(ctx.H[i]!.holes), i)
  const nativeIdToVilIdx = new Map<string, number>()
  for (let j = 0; j < ctx.V.length; j++) nativeIdToVilIdx.set(nativeIdentity(ctx.V[j]!.holes), j)

  const streetIdx = ctx.boardCards.length ? ctx.boardCards.length - 2 : 0
  const aggTargetsChips = ctx.uniqueActions
    .filter((a) => a.kind === 'bet' || a.kind === 'raise' || a.kind === 'allin')
    .map((a) => Math.min(stackChips, Math.max(fChips + 1, Math.round((a.sizeBb ?? ctx.stack) * S))))

  const formatOptSizes = (key: string, sizesChips: number[] | null) => {
    if (!sizesChips) return `${key} 0`
    if (sizesChips.length === 0) return `${key} 1 0`
    return `${key} 1 ${sizesChips.length} ${sizesChips.map((c) => `to ${c}`).join(' ')}`
  }

  const streetLines: string[] = []
  for (let st = 0; st < 4; st++) {
    if (st < streetIdx || (st > streetIdx && !ctx.useCompactExact)) {
      streetLines.push(
        `street_tree ${st} max_raises 0 bets 0 oop_bets 0 ip_bets 0 raises 0 oop_raises 0 ip_raises 0`,
      )
    } else if (st === streetIdx) {
      if (ctx.req.retainStrategyTree) {
        // Evaluate the response before presenting the root bet or raise to the player.
        // Root sizes are absolute street targets. Continuation sizes depend on the new pot.
        const rootRaises = fChips ? formatOptSizes(heroSeat === 0 ? 'oop_raises' : 'ip_raises', aggTargetsChips) : undefined
        const raises = ['raises 1 1 pot 0.75', heroSeat === 0 && rootRaises ? rootRaises : 'oop_raises 0',
          heroSeat === 1 && rootRaises ? rootRaises : 'ip_raises 0'].join(' ')
        streetLines.push(`street_tree ${st} max_raises ${aggressionCount + 2} ${formatOptSizes('bets', fChips ? [price] : aggTargetsChips)} oop_bets 0 ip_bets 0 ${raises}`)
      } else if (fChips > 0) {
        streetLines.push(
          `street_tree ${st} max_raises ${aggressionCount + 1} ${formatOptSizes('bets', [price])} oop_bets 0 ip_bets 0 ${formatOptSizes('raises', aggTargetsChips)} oop_raises 0 ip_raises 0`,
        )
      } else {
        streetLines.push(
          `street_tree ${st} max_raises 1 ${formatOptSizes('bets', aggTargetsChips)} oop_bets 0 ip_bets 0 ${formatOptSizes('raises', null)} oop_raises 0 ip_raises 0`,
        )
      }
    } else if (streetIdx === 1) {
      // Keep a three-street browser solve bounded while enumerating all legal runouts.
      streetLines.push(st === 2
        ? `street_tree ${st} max_raises 0 bets 1 0 oop_bets 0 ip_bets 0 raises 1 0 oop_raises 0 ip_raises 0`
        : `street_tree ${st} max_raises 1 bets 1 1 pot 0.66 oop_bets 0 ip_bets 0 raises 1 0 oop_raises 0 ip_raises 0`)
    } else {
      // River continuation street inside a 2-street Turn+River solve: 66% pot bet + all-in raise
      streetLines.push(
        `street_tree ${st} max_raises 2 bets 1 2 pot 0.66 allin oop_bets 0 ip_bets 0 raises 1 1 allin oop_raises 0 ip_raises 0`,
      )
    }
  }

  // Native public histories start with the ordered cards at the root.
  const rootHistory = ctx.boardCards.map((card) => `/${jsCardToNative(card)}`).join('')
  const lockLines: string[] = []
  const expectedActionCount = 1 + aggTargetsChips.length + (fChips > 0 ? 1 : 0)
  if (expectedActionCount === ctx.K) {
    for (let h = 0; h < ctx.H.length; h++) {
      if (!ctx.lockedMask[h]) continue
      const probs: number[] = []
      for (let k = 0; k < ctx.K; k++) probs.push(ctx.lockedProbsFlat[h * ctx.K + k]!)
      lockLines.push(`lock ${heroSeat} ${nativeIdentity(ctx.H[h]!.holes)} ${rootHistory || '-'} ${ctx.K} ${probs.join(' ')}`)
    }
  }

  const boardTokens = ctx.boardCards.map(cardText).join(' ')
  const iters = ctx.iterations
  const rake = ctx.req.rake
  const lines: string[] = [
    'river-gto-v2',
    `mode custom 0 ${S}`,
    `variant ${ctx.variant}`,
    'utility chip_ev',
    `limits ${iters} 1 250000 0 512 200000`,
    `algorithm ${ctx.useCompactExact ? ctx.req.compactAlgorithm ?? 'dcfr' : 'cfr_plus'}`,
    `state ${heroSeat} 0 0 ${S} ${price} ${node?.increment ?? Math.max(S, fChips)} ${node?.deadPot ?? 0} 1 1 ${aggressionCount}`,
    'straddle -1 0',
    rake ? `rake 1 ${rake.fraction} ${Math.round(rake.capBb * S)} ${rake.noFlopNoDrop ? 1 : 0}` : 'rake 0',
    `board ${ctx.boardCards.length}${boardTokens ? ` ${boardTokens}` : ''}`,
    'deck 0',
    'seats 2',
  ]

  for (let s = 0; s < 2; s++) {
    const r = seatRanges[s]!
    lines.push(`seat ${seatStacks[s]} ${seatCommitted[s]} ${seatStreet[s]} ${node?.seats[s]?.dead ?? 0} 0 ${seatLastActed[s]} ${r.length}`)
    for (const item of r) {
      lines.push(`hand ${item.w * item.scale} ${item.holes.map(cardText).join(' ')}`)
    }
  }

  lines.push(...streetLines)
  lines.push(`locks ${lockLines.length}`)
  lines.push(...lockLines)
  if (!ctx.useCompactExact && ctx.street !== 'river') {
    // Sample independently for each compatible private deal. 52 includes
    // every legal river after the public cards and both hands are removed.
    lines.push(`checkdown_samples ${ctx.street === 'preflop' ? 128 : ctx.street === 'turn' ? 52 : 64}`)
  }
  if (ctx.nashConvTarget !== undefined) lines.push(`target_nash_conv ${ctx.nashConvTarget}`)

  return {
    modelText: lines.join('\n'),
    rootHistory,
    scale: S,
    heroSeat,
    heroPriorChips: seatCommitted[heroSeat]!,
    nativeIdToHeroIdx,
    nativeIdToVilIdx,
  }
}
