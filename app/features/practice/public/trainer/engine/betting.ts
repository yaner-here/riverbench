import type { TrainerTableState } from '../table-state.ts'
import { inferPlayersCountFromGametype, analyzePreflopActions, postflopCommitmentTarget, postflopHistoryCode } from '../../../../../data/public/hand-progression.ts'
import type { GtoSpotAction } from '../../../../../data/public/gto-library-types.ts'

export function applyTrainerWager(
  table: Pick<TrainerTableState, 'potBb' | 'heroPos' | 'heroStackBb' | 'villainStackBb' | 'streetCommitted'>,
  actor: string,
  addedBb: number,
  committed?: Record<string, number>,
) {
  if (committed) table.streetCommitted = committed
  if (addedBb <= 0) return
  if (!committed) {
    table.streetCommitted[actor] = Number(((table.streetCommitted[actor] ?? 0) + addedBb).toFixed(2))
  }
  const stack = actor === table.heroPos ? 'heroStackBb' : 'villainStackBb'
  table[stack] = Math.max(0, Number((table[stack] - addedBb).toFixed(2)))
  table.potBb = Number((table.potBb + addedBb).toFixed(2))
}

export function replayTrainerPreflopAction(
  table: Pick<TrainerTableState, 'street' | 'gametype' | 'depth' | 'preflopActions'>,
  actor: string,
  actionCode: string,
) {
  if (table.street !== 'preflop') return
  const players = inferPlayersCountFromGametype(table.gametype)
  const depth = Number(table.depth)
  const before = analyzePreflopActions(table.preflopActions, players, depth, table.gametype)
  if (before.actorPos !== actor) return
  const line = [before.normalized, actionCode].filter(Boolean).join('-')
  const after = analyzePreflopActions(line, players, depth, table.gametype)
  if (after.tokens.length !== before.tokens.length + 1) return
  return {
    addedBb: Number((after.committed[actor]! - before.committed[actor]!).toFixed(2)),
    closed: after.closed,
    highestBet: after.highestBet,
    committed: after.committed,
  }
}

export function replayTrainerPostflopAction(
  table: Pick<TrainerTableState, 'potBb' | 'streetCommitted'>,
  actor: string,
  stackBb: number,
  action: Pick<GtoSpotAction, 'code' | 'kind' | 'sizeBb'>,
) {
  const paid = table.streetCommitted[actor] ?? 0
  const highest = Math.max(0, ...Object.values(table.streetCommitted))
  const target = action.kind === 'check' || action.kind === 'fold' ? paid
    : postflopCommitmentTarget(action.code, paid + stackBb, highest, table.potBb, action.sizeBb)
  const addedBb = Math.max(0, Number((target - paid).toFixed(2)))
  const code = postflopHistoryCode({ ...action, sizeBb: target }, table.potBb)
  return { addedBb, highestBet: Math.max(highest, target), committed: { ...table.streetCommitted, [actor]: target }, code }
}
