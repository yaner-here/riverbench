import { holdemActorRole, simulateHandProgression } from '../../../../../data/public/hand-progression.ts'
import { cards } from '../../../../../data/public/poker.js'
import { madeStrength } from '../../../../../data/public/made-strength.ts'
import type { PracticeHandWrite } from '../../../../../data/public/practice-records.ts'
import type { TrainerSettings } from '../settings/model.ts'
import type { TrainerTableState } from '../table-state.ts'
import { resolveTrainerSpotSolution } from '../engine.ts'
import { dealRandomCardExcluding, sampleSpotActionForHand } from './deal.ts'

export async function advanceTablePlay(table: TrainerTableState, heroCode: string, settings: TrainerSettings,
  current: () => boolean): Promise<PracticeHandWrite['result']> {
  const holes = table.holdings!
  const dead = new Set([...Object.values(holes).flat(), ...table.boardCards])
  const drawTo = (size: number) => {
    while (table.boardCards.length < size) {
      const card = dealRandomCardExcluding(dead)
      dead.add(card)
      table.boardCards.push(card)
    }
  }
  const append = (code: string) => {
    const field = `${table.street}Actions` as const
    table[field] = [table[field], code].filter(Boolean).join('-')
    const line = table.street === 'preflop' ? [table.preflopActions] : [table.flopActions, table.turnActions, table.riverActions]
    table.historySpot = line.flatMap(s => s.split('-').filter(Boolean)).length
  }
  const replay = () => simulateHandProgression({ ...table, board: table.boardCards.join('') })
  append(heroCode)
  while (current()) {
    const state = replay()
    const round = state[state.street]
    if (round.invalidAction) throw new Error(`非法行动 ${round.invalidAction}`)
    const live = state.currentActivePositions
    table.street = state.street
    table.potBb = state.currentPotBb
    table.stacks = state.remainingBySeat
    table.folded = [...state.allFoldedPositions]
    table.heroStackBb = table.stacks[table.heroPos]!
    table.streetCommitted = state.currentStreetCommittedBySeat
    if (live.length === 1) {
      table.phase = 'hand_complete'
      table.settlementNote = `${live[0]} +${table.potBb} BB`
      return { kind: 'fold', winner: live[0] === table.heroPos ? 'hero' : 'villain', potBb: table.potBb }
    }
    if (round.closed) {
      if (table.street === 'river' || live.filter(pos => table.stacks![pos]! > 0).length < 2) {
        drawTo(5)
        const board = cards(table.boardCards.join('')) as number[]
        const scores = live.map(pos => madeStrength(cards(holes[pos]!.join('')) as number[], board))
        const best = Math.max(...scores)
        const winners = live.filter((_, i) => scores[i] === best)
        table.phase = 'hand_complete'
        table.villainRevealed = true
        table.settlementNote = `${winners.join(' / ')} · ${table.potBb} BB`
        return { kind: 'showdown', winner: winners.includes(table.heroPos) ? winners.length > 1 ? 'split' : 'hero' : 'villain', potBb: table.potBb }
      }
      if (settings.gameMode === 'street') {
        table.phase = 'hand_complete'
        return { kind: 'exercise', potBb: table.potBb }
      }
      drawTo(table.boardCards.length ? table.boardCards.length + 1 : 3)
      table.historySpot = table.street === 'preflop' ? 0 : table.historySpot
      continue
    }
    const actor = state.actorPos
    if (!actor || !holes[actor]) throw new Error('行动座位缺少底牌。')
    const villain = state.villainPos
    const hero = actor === table.heroPos
    const relative = holdemActorRole(actor, villain)
    const seatRanges = Object.fromEntries(Object.entries(table.rangeOverrides ?? {}).filter(([pos]) => live.includes(pos)))
    const resolved = await resolveTrainerSpotSolution({ ...table, board: table.boardCards.join(''),
      actorPos: actor, villainPos: villain, heroRelPos: relative, potType: state.potType,
      isFacingBet: state.facingBetBb > 0, facingBetBb: state.facingBetBb, committedBb: state.currentStreetCommittedBySeat[actor],
      stackBb: state.currentEffectiveStackBb, seatRanges, difficulty: settings.difficulty, cachePolicy: settings.cachePolicy,
      tableModel: true, requireConditionalStats: hero })
    if (!current()) return
    if (hero) {
      table.villainPos = villain
      table.villainStackBb = table.stacks[villain]!
      table.villainHole = holes[villain]!
      table.heroRelPos = relative
      table.facingBetBb = state.facingBetBb
      table.spot = resolved.spot
      table.sourceMode = resolved.sourceMode
      table.phase = 'awaiting_action'
      return
    }
    const action = sampleSpotActionForHand(resolved.spot, holes[actor]!)
    if (!action) throw new Error('对手节点缺少可用行动。')
    append(action.code)
    const after = replay()
    table.trail.push({ street: state.street, actor, code: action.code, label: action.label,
      potBb: state.currentPotBb, potAfterBb: after.currentPotBb, addedBb: Number((after.currentPotBb - state.currentPotBb).toFixed(2)),
      isHero: false, ...(action.kind === 'raise' ? { raiseToBb: after.currentStreetCommittedBySeat[actor] } : {}) })
  }
}
