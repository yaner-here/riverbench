import { cards, parseRange, cardText } from '../poker.js'
import { prepareWasmSolveContext } from './prepare.ts'
import { buildCompactModelFromContext } from './model.ts'
import { assembleFromCompactOutput } from './result.ts'
import type { BrowserSolveRequest } from './types.ts'
import type { CompactSolveOutput } from '../wasm-solver.ts'

/** Read an information set from the native solve that priced the preceding action. */
export function readCompactContinuation(root: BrowserSolveRequest, tree: CompactSolveOutput,
  history: string, request: BrowserSolveRequest) {
  const node = request.bettingNode
  if (!node || root.board !== request.board) return
  const seat = request.actor === 'IP' ? 1 : 0
  const rows = tree.strategy.filter(row => row.player === seat && row.information_set.endsWith('|' + history))
  const totalReach = rows.reduce((sum, row) => sum + row.reach, 0)
  if (!(totalReach > 0)) return

  const ctx = prepareWasmSolveContext(root)
  const meta = buildCompactModelFromContext(ctx)
  if (ctx.actor !== request.actor) {
    ;[ctx.H, ctx.V] = [ctx.V, ctx.H]
    ;[ctx.aa, ctx.bb] = [ctx.bb, ctx.aa]
    ;[meta.nativeIdToHeroIdx, meta.nativeIdToVilIdx] = [meta.nativeIdToVilIdx, meta.nativeIdToHeroIdx]
  }
  // The class matrix and action mix at a child are weighted by reach at that child.
  const mass = ctx.H.reduce((sum, hand) => sum + hand.w * hand.scale, 0)
  ctx.H = ctx.H.map(hand => ({ ...hand, scale: 0 }))
  for (const row of rows) {
    const index = meta.nativeIdToHeroIdx.get(row.information_set.split('|')[0]!)
    if (index !== undefined) ctx.H[index]!.scale = (row.reach / totalReach) * mass / ctx.H[index]!.w
  }
  const opponentRange = request.actor === 'IP' ? request.oopRange : request.ipRange
  const weights = new Map(parseRange(opponentRange, cards(request.board)).map(({ a, b, w }) => [cardText(a) + cardText(b), w]))
  ctx.V = ctx.V.map(hand => ({ ...hand, w: weights.get(hand.combo) ?? 0 }))
  ctx.ww = Float64Array.from(ctx.aa, (h, pair) => {
    const hero = ctx.H[h]!, opponent = ctx.V[ctx.bb[pair]!]!
    return hero.w * hero.scale * opponent.w * opponent.scale
  })
  const child = prepareWasmSolveContext(request)
  ctx.req = request
  ctx.actor = child.actor
  ctx.pot = child.pot
  ctx.stack = child.stack
  ctx.facing = child.facing
  ctx.heroInputByClass = child.heroInputByClass
  ctx.heroInputCount = child.heroInputCount
  ctx.villainInputCount = child.villainInputCount
  ctx.heroFullCount = child.heroFullCount
  ctx.villainFullCount = child.villainFullCount
  ctx.uniqueActions = child.uniqueActions
  ctx.lockedMask = new Uint8Array(ctx.H.length)
  meta.heroSeat = seat
  meta.heroPriorChips = node.seats[seat]!.committed
  meta.rootHistory = history
  const result = assembleFromCompactOutput(ctx, tree, meta)
  // NashConv and iterations refer to the parent solve, not a fresh child solve.
  result.spotKey = history
  return result
}
