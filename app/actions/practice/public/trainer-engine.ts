import { cards, cardText, deck, grid, handClass, parseRange, ranks, score } from '../../../data/public/poker.js'
import { solveCustomSpotInBrowser } from '../../../data/public/browser-cfr.ts'
import { hasConditionalGtoStats } from '../../../data/public/gto-sample-evidence.ts'
import { runBrowserCfrSolve } from '../../../data/public/solver-client.ts'
import type { GradeKind } from '../../../ui/public/icons.tsx'
import { analyzePreflopActions, derivePreflopRangeForSeat, inferPlayersCountFromGametype, postflopCommitmentTarget, simulateHandProgression } from '../../../data/public/hand-progression.ts'
import { computePreflopFallbackSpot } from '../../../data/public/preflop-spot.ts'
import { apiGetSpotSolution, apiListAggregatedReports } from './practice-api.ts'
import {
  GRADE_META,
  type GtoGameModeItem,
  type PotTypeKey,
  type SeatPos,
  type SpotSolutionPayload,
  type TrainerActionTrailStep,
  type TrainerDecisionResult,
  type TrainerSettings,
  type TrainerTableState,
} from './practice-types.ts'
import type { GtoFlopReportRow, GtoSpotAction } from '../../../data/public/gto-library-types.ts'

export interface SpotBlueprint {
  gametype: string
  depth: string
  format: string
  potType: PotTypeKey
  preflopActions: string
  flopActions: string
  turnActions: string
  riverActions: string
  historySpot: number
  actorPos: SeatPos
  villainPos: SeatPos
  heroRelPos: 'IP' | 'OOP'
  potBb: number
  isFacingBet: boolean
  facingBetBb: number
  initialTrail: TrainerActionTrailStep[]
}

const spotCache = new Map<string, SpotSolutionPayload>()
const reportCache = new Map<string, GtoFlopReportRow[]>()

function cacheTrainerResult<T>(cache: Map<string, T>, key: string, value: T) {
  cache.set(key, value)
  if (cache.size > 64) cache.delete(cache.keys().next().value!)
}

interface ScenarioTemplate {
  potType: PotTypeKey
  preflopActions: string
  flopActions?: string
  historySpot: number
  actorPos: SeatPos
  villainPos: SeatPos
  potBb: number
  relPos: 'IP' | 'OOP'
  isFacingBet?: boolean
  facingBetBb?: number
  trail: TrainerActionTrailStep[]
}

const PREFLOP_SCENARIOS: ReadonlyArray<ScenarioTemplate> = [
  {
    potType: 'SRP',
    preflopActions: '',
    historySpot: 0,
    actorPos: 'UTG',
    villainPos: 'BB',
    potBb: 1.5,
    relPos: 'IP',
    trail: [],
  },
  {
    potType: 'SRP',
    preflopActions: 'F-F',
    historySpot: 2,
    actorPos: 'CO',
    villainPos: 'BB',
    potBb: 1.5,
    relPos: 'IP',
    trail: [
      { street: 'preflop', actor: 'UTG', label: 'Fold', code: 'F', potBb: 1.5, isHero: false },
      { street: 'preflop', actor: 'HJ', label: 'Fold', code: 'F', potBb: 1.5, isHero: false },
    ],
  },
  {
    potType: 'SRP',
    preflopActions: 'F-F-F',
    historySpot: 3,
    actorPos: 'BTN',
    villainPos: 'BB',
    potBb: 1.5,
    relPos: 'IP',
    trail: [
      { street: 'preflop', actor: 'UTG', label: 'Fold', code: 'F', potBb: 1.5, isHero: false },
      { street: 'preflop', actor: 'HJ', label: 'Fold', code: 'F', potBb: 1.5, isHero: false },
      { street: 'preflop', actor: 'CO', label: 'Fold', code: 'F', potBb: 1.5, isHero: false },
    ],
  },
  {
    potType: 'SRP',
    preflopActions: 'F-F-F-R2.5-F',
    historySpot: 5,
    actorPos: 'BB',
    villainPos: 'BTN',
    potBb: 4.0,
    relPos: 'OOP',
    trail: [
      { street: 'preflop', actor: 'BTN', label: 'Raise 2.5', code: 'R2.5', potBb: 4.0, isHero: false },
      { street: 'preflop', actor: 'SB', label: 'Fold', code: 'F', potBb: 4.0, isHero: false },
    ],
  },
  {
    potType: '3bet',
    preflopActions: 'F-F-F-R2.5',
    historySpot: 4,
    actorPos: 'SB',
    villainPos: 'BTN',
    potBb: 4.0,
    relPos: 'OOP',
    trail: [{ street: 'preflop', actor: 'BTN', label: 'Raise 2.5', code: 'R2.5', potBb: 4.0, isHero: false }],
  },
  {
    potType: '4bet',
    preflopActions: 'F-F-F-R2.5-F-R10.5',
    historySpot: 6,
    actorPos: 'BTN',
    villainPos: 'BB',
    potBb: 13.5,
    relPos: 'IP',
    trail: [
      { street: 'preflop', actor: 'BTN', label: 'Raise 2.5', code: 'R2.5', potBb: 4.0, isHero: false },
      { street: 'preflop', actor: 'BB', label: '3-Bet 10.5', code: 'R10.5', potBb: 13.5, isHero: false },
    ],
  },
  {
    potType: '5bet',
    preflopActions: 'F-F-R2.5-R7.5-F-F-R19',
    historySpot: 7,
    actorPos: 'BTN',
    villainPos: 'CO',
    potBb: 30.5,
    relPos: 'IP',
    trail: [
      { street: 'preflop', actor: 'CO', label: 'Raise 2.5', code: 'R2.5', potBb: 4.0, isHero: false },
      { street: 'preflop', actor: 'BTN', label: 'Raise 7.5', code: 'R7.5', potBb: 11.5, isHero: false },
      { street: 'preflop', actor: 'CO', label: '4-Bet 19', code: 'R19', potBb: 30.5, isHero: false },
    ],
  },
  {
    potType: '3bet',
    preflopActions: 'F-F-R2.5-C-F',
    historySpot: 5,
    actorPos: 'BB',
    villainPos: 'CO',
    potBb: 6.5,
    relPos: 'OOP',
    trail: [
      { street: 'preflop', actor: 'CO', label: 'Raise 2.5', code: 'R2.5', potBb: 4.0, isHero: false },
      { street: 'preflop', actor: 'BTN', label: 'Call 2.5', code: 'C', potBb: 6.5, isHero: false },
    ],
  },
  {
    potType: 'limp',
    preflopActions: 'F-F-F-F-C',
    historySpot: 5,
    actorPos: 'BB',
    villainPos: 'SB',
    potBb: 2.0,
    relPos: 'IP',
    trail: [{ street: 'preflop', actor: 'SB', label: 'Limp 1', code: 'C', potBb: 2.0, isHero: false }],
  },
  {
    potType: 'iso',
    preflopActions: 'F-F-F-F-C',
    historySpot: 5,
    actorPos: 'BB',
    villainPos: 'SB',
    potBb: 2.0,
    relPos: 'IP',
    trail: [{ street: 'preflop', actor: 'SB', label: 'Limp 1', code: 'C', potBb: 2.0, isHero: false }],
  },
]

const POSTFLOP_SCENARIOS: ReadonlyArray<ScenarioTemplate> = [
  {
    potType: 'SRP',
    preflopActions: 'F-F-F-R2.5-F-C',
    flopActions: '',
    historySpot: 0,
    actorPos: 'BB',
    villainPos: 'BTN',
    relPos: 'OOP',
    potBb: 5.5,
    isFacingBet: false,
    facingBetBb: 0,
    trail: [
      { street: 'preflop', actor: 'BTN', label: 'Raise 2.5', code: 'R2.5', potBb: 4.0, isHero: false },
      { street: 'preflop', actor: 'BB', label: 'Call 2.5', code: 'C', potBb: 5.5, isHero: false },
    ],
  },
  {
    potType: 'SRP',
    preflopActions: 'F-F-F-R2.5-F-C',
    flopActions: 'X',
    historySpot: 1,
    actorPos: 'BTN',
    villainPos: 'BB',
    relPos: 'IP',
    potBb: 5.5,
    isFacingBet: false,
    facingBetBb: 0,
    trail: [
      { street: 'preflop', actor: 'BTN', label: 'Raise 2.5', code: 'R2.5', potBb: 4.0, isHero: false },
      { street: 'preflop', actor: 'BB', label: 'Call 2.5', code: 'C', potBb: 5.5, isHero: false },
      { street: 'flop', actor: 'BB', label: 'Check', code: 'X', potBb: 5.5, isHero: false },
    ],
  },
  {
    potType: 'SRP',
    preflopActions: 'F-F-F-R2.5-F-C',
    flopActions: 'X-B33',
    historySpot: 2,
    actorPos: 'BB',
    villainPos: 'BTN',
    relPos: 'OOP',
    potBb: 7.3,
    isFacingBet: true,
    facingBetBb: 1.8,
    trail: [
      { street: 'preflop', actor: 'BTN', label: 'Raise 2.5', code: 'R2.5', potBb: 4.0, isHero: false },
      { street: 'preflop', actor: 'BB', label: 'Call 2.5', code: 'C', potBb: 5.5, isHero: false },
      { street: 'flop', actor: 'BB', label: 'Check', code: 'X', potBb: 5.5, isHero: false },
      { street: 'flop', actor: 'BTN', label: 'Bet 1.8', code: 'B33', potBb: 7.3, isHero: false },
    ],
  },
  {
    potType: 'SRP',
    preflopActions: 'F-F-R2.5-F-F-C',
    flopActions: 'X',
    historySpot: 1,
    actorPos: 'CO',
    villainPos: 'BB',
    relPos: 'IP',
    potBb: 5.5,
    isFacingBet: false,
    facingBetBb: 0,
    trail: [
      { street: 'preflop', actor: 'CO', label: 'Raise 2.5', code: 'R2.5', potBb: 4.0, isHero: false },
      { street: 'preflop', actor: 'BB', label: 'Call 2.5', code: 'C', potBb: 5.5, isHero: false },
      { street: 'flop', actor: 'BB', label: 'Check', code: 'X', potBb: 5.5, isHero: false },
    ],
  },
  {
    potType: '3bet',
    preflopActions: 'F-F-R2.5-R7.5-F-F-C',
    flopActions: 'X',
    historySpot: 1,
    actorPos: 'BTN',
    villainPos: 'CO',
    relPos: 'IP',
    potBb: 16.5,
    isFacingBet: false,
    facingBetBb: 0,
    trail: [
      { street: 'preflop', actor: 'CO', label: 'Raise 2.5', code: 'R2.5', potBb: 4.0, isHero: false },
      { street: 'preflop', actor: 'BTN', label: '3-Bet 7.5', code: 'R7.5', potBb: 11.5, isHero: false },
      { street: 'preflop', actor: 'CO', label: 'Call 7.5', code: 'C', potBb: 16.5, isHero: false },
      { street: 'flop', actor: 'CO', label: 'Check', code: 'X', potBb: 16.5, isHero: false },
    ],
  },
  {
    potType: '3bet',
    preflopActions: 'F-F-R2.5-F-F-R7-C',
    flopActions: '',
    historySpot: 0,
    actorPos: 'BB',
    villainPos: 'CO',
    relPos: 'OOP',
    potBb: 14.5,
    isFacingBet: false,
    facingBetBb: 0,
    trail: [
      { street: 'preflop', actor: 'CO', label: 'Raise 2.5', code: 'R2.5', potBb: 4.0, isHero: false },
      { street: 'preflop', actor: 'BB', label: '3-Bet 7', code: 'R7', potBb: 10.5, isHero: false },
      { street: 'preflop', actor: 'CO', label: 'Call 7', code: 'C', potBb: 14.5, isHero: false },
    ],
  },
  {
    potType: '4bet',
    preflopActions: 'F-F-R2.5-R7.5-F-F-R19-C',
    flopActions: '',
    historySpot: 0,
    actorPos: 'CO',
    villainPos: 'BTN',
    relPos: 'OOP',
    potBb: 39.5,
    isFacingBet: false,
    facingBetBb: 0,
    trail: [
      { street: 'preflop', actor: 'CO', label: 'Raise 2.5', code: 'R2.5', potBb: 4.0, isHero: false },
      { street: 'preflop', actor: 'BTN', label: '3-Bet 7.5', code: 'R7.5', potBb: 11.5, isHero: false },
      { street: 'preflop', actor: 'CO', label: '4-Bet 19', code: 'R19', potBb: 28.0, isHero: false },
      { street: 'preflop', actor: 'BTN', label: 'Call 19', code: 'C', potBb: 39.5, isHero: false },
    ],
  },
  {
    potType: '5bet',
    preflopActions: 'F-F-R2.5-R7.5-F-F-R19-R36-C',
    flopActions: '',
    historySpot: 0,
    actorPos: 'CO',
    villainPos: 'BTN',
    relPos: 'OOP',
    potBb: 73.5,
    isFacingBet: false,
    facingBetBb: 0,
    trail: [
      { street: 'preflop', actor: 'CO', label: '4-Bet 19', code: 'R19', potBb: 28.0, isHero: false },
      { street: 'preflop', actor: 'BTN', label: '5-Bet 36', code: 'R36', potBb: 56.5, isHero: false },
      { street: 'preflop', actor: 'CO', label: 'Call 36', code: 'C', potBb: 73.5, isHero: false },
    ],
  },
  {
    potType: 'limp',
    preflopActions: 'F-F-F-F-C-X',
    flopActions: '',
    historySpot: 0,
    actorPos: 'SB',
    villainPos: 'BB',
    relPos: 'OOP',
    potBb: 2.0,
    isFacingBet: false,
    facingBetBb: 0,
    trail: [
      { street: 'preflop', actor: 'SB', label: 'Limp 1', code: 'C', potBb: 1.5, isHero: false },
      { street: 'preflop', actor: 'BB', label: 'Check', code: 'X', potBb: 2.0, isHero: false },
    ],
  },
  {
    potType: 'iso',
    preflopActions: 'F-F-F-F-C-R3.5-C',
    flopActions: 'X',
    historySpot: 1,
    actorPos: 'BB',
    villainPos: 'SB',
    relPos: 'IP',
    potBb: 7.0,
    isFacingBet: false,
    facingBetBb: 0,
    trail: [
      { street: 'preflop', actor: 'SB', label: 'Limp 1', code: 'C', potBb: 1.5, isHero: false },
      { street: 'preflop', actor: 'BB', label: 'Iso 3.5', code: 'R3.5', potBb: 4.5, isHero: false },
      { street: 'preflop', actor: 'SB', label: 'Call 3.5', code: 'C', potBb: 7.0, isHero: false },
      { street: 'flop', actor: 'SB', label: 'Check', code: 'X', potBb: 7.0, isHero: false },
    ],
  },
  {
    potType: '3bet',
    preflopActions: 'F-F-R2.5-C-F-R11-C-F',
    flopActions: '',
    historySpot: 0,
    actorPos: 'BB',
    villainPos: 'CO',
    relPos: 'OOP',
    potBb: 25.0,
    isFacingBet: false,
    facingBetBb: 0,
    trail: [
      { street: 'preflop', actor: 'CO', label: 'Raise 2.5', code: 'R2.5', potBb: 4.0, isHero: false },
      { street: 'preflop', actor: 'BTN', label: 'Call 2.5', code: 'C', potBb: 6.5, isHero: false },
      { street: 'preflop', actor: 'BB', label: 'Squeeze 11', code: 'R11', potBb: 16.5, isHero: false },
      { street: 'preflop', actor: 'CO', label: 'Call 11', code: 'C', potBb: 25.0, isHero: false },
    ],
  },
]

const POSITION_ORDER: Record<SeatPos, number> = {
  SB: 0,
  BB: 1,
  UTG: 2,
  HJ: 3,
  CO: 4,
  BTN: 5,
}

function rememberTrainerWager(
  lastWagers: TrainerTableState['lastWagers'], pos: string, street: TrainerTableState['street'],
  kind: GtoSpotAction['kind'] | 'blind', addedBb: number, committedBb: number,
) {
  if (addedBb <= 0 || kind === 'check' || kind === 'fold') return
  lastWagers[pos] = {
    street, kind, addedBb,
    raiseToBb: kind === 'raise' || kind === 'allin' ? committedBb : undefined,
  }
}

export function replayTrainerStart(blueprint: SpotBlueprint, board: string, stackBb: number) {
  const progression = simulateHandProgression({
    ...blueprint, board, fallbackPotBb: blueprint.potBb, fallbackStackBb: stackBb,
  })
  if (progression.preflop.disallowedOpeningLimp ||
    [progression.preflop, progression.flop, progression.turn, progression.river].some(({ invalidAction }) => invalidAction) ||
    (progression.street !== 'preflop' && !progression.preflop.readyForFlop)) return

  const lastWagers: TrainerTableState['lastWagers'] = {}
  const forced = analyzePreflopActions('', progression.preflop.seats.length, stackBb, blueprint.gametype)
  const preflopPaid = { ...forced.committed }
  for (const [pos, blind] of Object.entries(preflopPaid)) {
    rememberTrainerWager(lastWagers, pos, 'preflop', 'blind', blind, blind)
  }
  for (const { pos, kind, committedAfter } of progression.preflop.steps) {
    const addedBb = Number((committedAfter - (preflopPaid[pos] ?? 0)).toFixed(2))
    preflopPaid[pos] = committedAfter
    rememberTrainerWager(lastWagers, pos, 'preflop', kind, addedBb, committedAfter)
  }
  for (const street of ['flop', 'turn', 'river'] as const) {
    const paid: Record<string, number> = {}
    for (const { pos, kind, committedAfterBb } of progression[street].steps) {
      const addedBb = Number((committedAfterBb - (paid[pos] ?? 0)).toFixed(2))
      paid[pos] = committedAfterBb
      rememberTrainerWager(lastWagers, pos, street, kind, addedBb, committedAfterBb)
    }
  }
  return { progression, lastWagers, stacks: progression[progression.street].remainingBySeat }
}

export function applyTrainerWager(
  table: Pick<TrainerTableState, 'street' | 'potBb' | 'heroPos' | 'heroStackBb' | 'villainStackBb' | 'streetCommitted' | 'lastWagers'>,
  actor: string, kind: GtoSpotAction['kind'], addedBb: number, committed?: Record<string, number>,
) {
  if (committed) table.streetCommitted = committed
  if (addedBb <= 0 || kind === 'check' || kind === 'fold') return
  if (!committed) table.streetCommitted[actor] = Number(((table.streetCommitted[actor] ?? 0) + addedBb).toFixed(2))
  table.potBb = Number((table.potBb + addedBb).toFixed(2))
  const stack = actor === table.heroPos ? 'heroStackBb' : 'villainStackBb'
  table[stack] = Math.max(0, Number((table[stack] - addedBb).toFixed(2)))
  rememberTrainerWager(table.lastWagers, actor, table.street, kind, addedBb, table.streetCommitted[actor]!)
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
  const code = action.kind === 'raise' ? `R${target}` : action.code
  return { addedBb, highestBet: Math.max(highest, target), committed: { ...table.streetCommitted, [actor]: target }, code }
}

export function inferRelPos(actor: SeatPos, villain: SeatPos): 'IP' | 'OOP' {
  return POSITION_ORDER[actor] > POSITION_ORDER[villain] ? 'IP' : 'OOP'
}

export function rollRngDice(rand = Math.random): number {
  return Math.min(100, Math.max(0, Math.floor(rand() * 101)))
}

function normalizePotKey(action: TrainerSettings['preflopAction']): PotTypeKey {
  if (action === 'random') return 'SRP'
  if (action === 'squeeze') return '3bet'
  return action
}

export function pickSpotBlueprint(
  settings: TrainerSettings,
  gameModes: GtoGameModeItem[],
  rand = Math.random,
): SpotBlueprint {
  const mode = gameModes.find((m) => m.id === settings.gametype)
  const format = mode?.format ?? 'Cash'
  const depth = settings.depth || String(mode?.stackBb ?? 100)

  const linkedNode = settings.customHistorySpot !== null
  if (settings.startSpot === 'custom' || (settings.startSpot === 'preflop' && linkedNode)) {
    const customDepth = settings.startSpot === 'custom' ? String(settings.customStackBb || Number(depth) || 100) : depth
    const hero: SeatPos =
      settings.heroPos !== 'random' ? settings.heroPos : settings.customActorSide === 'IP' ? 'BTN' : 'BB'
    const villain: SeatPos =
      settings.villainPos !== 'random' && settings.villainPos !== hero
        ? settings.villainPos
        : hero === 'BB'
          ? 'BTN'
          : 'BB'
    return {
      gametype: settings.gametype,
      depth: customDepth,
      format,
      potType: normalizePotKey(settings.preflopAction),
      preflopActions: linkedNode ? settings.customPreflopActions : settings.customPreflopActions || 'F-F-F-R2.5-F-C',
      flopActions: settings.customFlopActions,
      turnActions: settings.customTurnActions,
      riverActions: settings.customRiverActions,
      historySpot: settings.customHistorySpot ?? 0,
      actorPos: hero,
      villainPos: villain,
      heroRelPos: linkedNode && settings.heroPos !== 'random' ? inferRelPos(hero, villain) : settings.customActorSide,
      potBb: settings.customPotBb || 14.5,
      isFacingBet: false,
      facingBetBb: 0,
      initialTrail: [],
    }
  }

  const isPreflop = settings.startSpot === 'preflop'
  const pool: ReadonlyArray<ScenarioTemplate> = isPreflop ? PREFLOP_SCENARIOS : POSTFLOP_SCENARIOS

  let candidates: ReadonlyArray<ScenarioTemplate> = pool.filter((s) => {
    if (settings.preflopAction !== 'random') {
      if (settings.preflopAction === 'squeeze') {
        if (!s.preflopActions.includes('R11') && !s.preflopActions.includes('C-F')) return false
      } else if (settings.preflopAction === 'iso') {
        if (!s.preflopActions.includes('C-R3.5') && !s.preflopActions.endsWith('-C')) return false
      } else if (s.potType !== settings.preflopAction) {
        return false
      }
    }
    if (settings.heroPos !== 'random' && s.actorPos !== settings.heroPos) return false
    if (settings.villainPos !== 'random' && s.villainPos !== settings.villainPos) return false
    if (settings.relPos !== 'random' && s.relPos !== settings.relPos) return false
    return true
  })

  if (candidates.length === 0) {
    candidates = pool.filter((s) =>
      settings.preflopAction === 'random' ? true : s.potType === normalizePotKey(settings.preflopAction),
    )
  }
  if (candidates.length === 0) candidates = pool

  const picked = candidates[Math.min(candidates.length - 1, Math.floor(rand() * candidates.length))]!
  let actorPos = picked.actorPos
  let villainPos = picked.villainPos
  let heroRelPos = picked.relPos

  if (settings.heroPos !== 'random') actorPos = settings.heroPos
  if (settings.villainPos !== 'random' && settings.villainPos !== actorPos) villainPos = settings.villainPos
  if (settings.swapPositions) {
    ;[actorPos, villainPos] = [villainPos, actorPos]
    heroRelPos = inferRelPos(actorPos, villainPos)
  } else if (settings.relPos !== 'random') {
    heroRelPos = settings.relPos
  } else {
    heroRelPos = inferRelPos(actorPos, villainPos)
  }

  return {
    gametype: settings.gametype,
    depth,
    format,
    potType: normalizePotKey(settings.preflopAction === 'random' ? picked.potType : settings.preflopAction),
    preflopActions: picked.preflopActions,
    flopActions: isPreflop ? '' : (picked.flopActions ?? ''),
    turnActions: '',
    riverActions: '',
    historySpot: picked.historySpot,
    actorPos,
    villainPos,
    heroRelPos,
    potBb: picked.potBb,
    isFacingBet: isPreflop ? false : Boolean(picked.isFacingBet),
    facingBetBb: isPreflop ? 0 : (picked.facingBetBb ?? 0),
    initialTrail: picked.trail.map((t) => ({ ...t })),
  }
}

export function classifyFlopBoard(board3: string[]): {
  suitClass: 'rainbow' | 'flush_draw' | 'monotone'
  pairClass: 'unpaired' | 'paired' | 'trips'
  connClass: 'disconnected' | 'oesd' | 'connected'
  highCard: string
  midCard: string
  lowCard: string
} {
  const rankVals = board3
    .map((c) => 14 - ranks.indexOf(c[0] ?? '2'))
    .sort((a, b) => b - a)
  const rankChars = rankVals.map((v) => ranks[14 - v] ?? '2')
  const suits = new Set(board3.map((c) => c[1]))
  const suitClass = suits.size === 1 ? 'monotone' : suits.size === 2 ? 'flush_draw' : 'rainbow'
  const uniq = new Set(rankVals)
  const pairClass = uniq.size === 1 ? 'trips' : uniq.size === 2 ? 'paired' : 'unpaired'
  const span = rankVals[0] - rankVals[2]
  const straightable = (uniq.size >= 2 && span <= 4) || (rankVals.includes(14) && rankVals.filter((r) => r <= 5).length >= 2)
  const connClass =
    pairClass === 'trips'
      ? 'disconnected'
      : rankVals[0] - rankVals[1] <= 2 && rankVals[1] - rankVals[2] <= 2 && straightable
        ? 'connected'
        : straightable || rankVals[0] - rankVals[1] <= 3 || rankVals[1] - rankVals[2] <= 3
          ? 'oesd'
          : 'disconnected'

  return {
    suitClass,
    pairClass,
    connClass,
    highCard: rankChars[0] ?? 'A',
    midCard: rankChars[1] ?? 'K',
    lowCard: rankChars[2] ?? '2',
  }
}

export function boardMatchesFilters(board3: string[], settings: TrainerSettings): boolean {
  if (board3.length < 3) return false
  const info = classifyFlopBoard(board3)
  if (settings.suitClass !== 'all' && info.suitClass !== settings.suitClass) return false
  if (settings.pairClass !== 'all' && info.pairClass !== settings.pairClass) return false
  if (settings.connClass !== 'all' && info.connClass !== settings.connClass) return false
  if (settings.highCard !== 'all' && info.highCard !== settings.highCard) return false
  if (settings.midCard !== 'all' && info.midCard !== settings.midCard) return false
  if (settings.lowCard !== 'all' && info.lowCard !== settings.lowCard) return false
  return true
}

export function dealPracticeBoard(
  settings: TrainerSettings,
  reportRows: GtoFlopReportRow[],
  rand = Math.random,
): string[] {
  if (settings.startSpot === 'preflop') return []
  const targetLen = settings.street === 'river' ? 5 : settings.street === 'turn' ? 4 : 3

  // Respect any user-specified specific board slots first
  const board = Array<string>(targetLen).fill('')
  const used = new Set<string>()
  for (let i = 0; i < targetLen; i++) {
    const slot = settings.specificBoard[i]?.trim()
    if (slot && deck.includes(slot) && !used.has(slot)) {
      board[i] = slot
      used.add(slot)
    }
  }

  // If flop isn't fully pinned and report rows match filters, sample a canonical report flop
  let openFlopSlots = [0, 1, 2].filter((index) => !board[index])
  if (openFlopSlots.length === 3 && reportRows.length > 0) {
    const matching = reportRows.filter((row) => {
      const b3 = [row.flop.slice(0, 2), row.flop.slice(2, 4), row.flop.slice(4, 6)]
      return b3.every((card) => !used.has(card)) && boardMatchesFilters(b3, settings)
    })
    if (matching.length > 0) {
      const picked = matching[Math.min(matching.length - 1, Math.floor(rand() * matching.length))]
      if (picked) {
        for (const index of openFlopSlots) {
          board[index] = picked.flop.slice(index * 2, index * 2 + 2)
          used.add(board[index]!)
        }
        openFlopSlots = []
      }
    }
  }

  // Otherwise try sampling random 3-card flop matching texture filters (bounded attempts)
  if (openFlopSlots.length > 0) {
    const hasRankPin = settings.highCard !== 'all' || settings.midCard !== 'all' || settings.lowCard !== 'all'
    const rankTargets = [settings.highCard, settings.midCard, settings.lowCard]
    const maxAttempts = hasRankPin ? 600 : 250
    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      const temp = board.slice(0, 3)
      const open = [...openFlopSlots]
      const tempSet = new Set(used)
      if (hasRankPin && openFlopSlots.length === 3) {
        for (const reqR of rankTargets) {
          if (reqR !== 'all') {
            const matchingDeck = deck.filter((c) => c[0] === reqR && !tempSet.has(c))
            if (matchingDeck.length > 0) {
              const c = matchingDeck[Math.floor(rand() * matchingDeck.length)]!
              temp[open.shift()!] = c
              tempSet.add(c)
            }
          }
        }
      }
      const avail = deck.filter((c) => !tempSet.has(c))
      for (const slot of open) {
        const idx = Math.floor(rand() * avail.length)
        const c = avail.splice(idx, 1)[0]!
        temp[slot] = c
      }
      if (boardMatchesFilters(temp, settings) || attempt === maxAttempts - 1) {
        board.splice(0, 3, ...temp)
        for (const c of temp) used.add(c)
        break
      }
    }
  }

  // Fill turn / river if street requires 4 or 5 cards
  const avail = deck.filter((c) => !used.has(c))
  for (let i = 3; i < targetLen; i++) {
    if (board[i]) continue
    const idx = Math.floor(rand() * avail.length)
    board[i] = avail.splice(idx, 1)[0]!
  }

  return board
}

function matchesHandType(hc: string, type: TrainerSettings['handType']): boolean {
  if (type === 'all') return true
  if (type === 'pairs') return hc.length === 2
  if (type === 'suited_aces') return hc[0] === 'A' && hc.endsWith('s')
  if (type === 'suited_broadway') return hc.endsWith('s') && 'AKQJT'.includes(hc[0] ?? '') && 'AKQJT'.includes(hc[1] ?? '')
  if (type === 'offsuit_broadway') return hc.endsWith('o') && 'AKQJT'.includes(hc[0] ?? '') && 'AKQJT'.includes(hc[1] ?? '')
  if (type === 'suited_connectors') {
    if (!hc.endsWith('s')) return false
    const i0 = ranks.indexOf(hc[0] ?? '')
    const i1 = ranks.indexOf(hc[1] ?? '')
    return Math.abs(i0 - i1) === 1
  }
  return true
}

export function dealHeroHand(
  settings: TrainerSettings,
  spot: SpotSolutionPayload,
  boardCards: string[],
  rand = Math.random,
): [string, string] {
  const blocked = new Set(boardCards)
  const manualSet = settings.handsMode === 'manual' && settings.manualHands.length > 0 ? new Set(settings.manualHands) : null

  const minFreq = Math.min(settings.freqMin, settings.freqMax) / 100
  const maxFreq = Math.max(settings.freqMin, settings.freqMax) / 100

  type Candidate = { c1: string; c2: string; weight: number; evDelta: number }
  const candidates: Candidate[] = []
  const allCombos: Array<{ combo: string; hand: string; probs: Record<string, number>; actionEvs: Record<string, number>; reach: number }> = []
  const seenHands = new Set<string>()

  for (const c of spot.combos) {
    if (blocked.has(c.combo.slice(0, 2)) || blocked.has(c.combo.slice(2, 4)) ||
      !getTrainerActionMix(spot.actions, c.probs)) continue
    allCombos.push({ combo: c.combo, hand: c.hand, probs: c.probs, actionEvs: c.actionEvs, reach: c.weight })
    seenHands.add(c.hand)
  }

  // Some stored spots provide only class-level strategies.
  for (const { a, b } of parseRange(spot.heroInputRange ?? '*', cards(boardCards.join('')))) {
    const hc = handClass(a, b)
    if (seenHands.has(hc) || (manualSet && !manualSet.has(hc))) continue
    const cell = spot.matrix[hc]
    if (!cell || !getTrainerActionMix(spot.actions, cell.probs)) continue
    allCombos.push({ combo: cardText(a) + cardText(b), hand: hc, probs: cell.probs, actionEvs: cell.actionEvs, reach: cell.reach })
  }

  for (const item of allCombos) {
    const c1 = item.combo.slice(0, 2)
    const c2 = item.combo.slice(2, 4)
    if (!c1 || !c2 || blocked.has(c1) || blocked.has(c2) || c1 === c2) continue
    if (manualSet && !manualSet.has(item.hand)) continue
    if (settings.handsMode === 'hand_type' && !matchesHandType(item.hand, settings.handType)) continue

    const playFreq = 1 - (item.probs.F ?? 0)
    if (playFreq < minFreq - 0.001 || playFreq > maxFreq + 0.001) continue

    const evs = Object.values(item.actionEvs).sort((a, b) => b - a)
    const evDelta = evs.length >= 2 ? Math.abs(evs[0]! - evs[1]!) : 1
    if (settings.handsMode === 'close_decisions' && evDelta > 0.45) continue

    candidates.push({
      c1,
      c2,
      weight: Math.max(0.05, item.reach),
      evDelta,
    })
  }

  if (candidates.length === 0) throw new Error('当前节点没有符合筛选且有策略数据的手牌。请调整手牌筛选或输入范围。')

  if (settings.handsMode === 'close_decisions') {
    candidates.sort((a, b) => a.evDelta - b.evDelta)
    const topSlice = candidates.slice(0, Math.max(4, Math.ceil(candidates.length * 0.35)))
    const pick = topSlice[Math.floor(rand() * topSlice.length)]!
    return [pick.c1, pick.c2]
  }

  const totalW = candidates.reduce((s, c) => s + c.weight, 0)
  let r = rand() * totalW
  for (const c of candidates) {
    r -= c.weight
    if (r <= 0) return [c.c1, c.c2]
  }
  const last = candidates[candidates.length - 1]!
  return [last.c1, last.c2]
}

export function deriveTrainerDefaultRange(pos: string, potType: string, isPreflop: boolean): string {
  if (isPreflop && (potType === 'RFI' || potType === 'SRP' || potType === 'limp' || potType === 'iso')) {
    return '*'
  }
  if (potType === '4bet' || potType === '5bet') {
    return 'AA,KK,QQ,JJ,TT,AKs,AQs,A5s,A4s,AKo'
  }
  if (potType === '3bet') {
    return 'AA,KK,QQ,JJ,TT,99,88,77,AKs,AQs,AJs,ATs,A5s,A4s,KQs,KJs,QJs,JTs,T9s,98s,AKo,AQo'
  }
  if (potType === 'limp' || potType === 'iso') {
    return 'TT,99,88,77,66,55,44,33,22,AJs,ATs,A9s,A8s,A7s,A6s,A5s,A4s,A3s,A2s,KQs,KJs,KTs,K9s,QJs,QTs,Q9s,JTs,J9s,T9s,98s,87s,76s,65s,54s,AQo,AJo,ATo,KQo,KJo,QJo,JTo'
  }
  if (pos === 'UTG' || pos === 'HJ') {
    return 'AA,KK,QQ,JJ,TT,99,88,77,66,AKs,AQs,AJs,ATs,A5s,A4s,KQs,KJs,KTs,QJs,QTs,JTs,T9s,98s,AKo,AQo,AJo,KQo'
  }
  if (pos === 'BB') {
    return 'JJ,TT,99,88,77,66,55,44,33,22,AQs,AJs,ATs,A9s,A8s,A7s,A6s,A5s,A4s,A3s,A2s,KQs,KJs,KTs,K9s,K8s,QJs,QTs,Q9s,JTs,J9s,T9s,T8s,98s,87s,76s,65s,54s,AQo,AJo,ATo,KQo,KJo,QJo,JTo'
  }
  return 'AA,KK,QQ,JJ,TT,99,88,77,66,55,44,33,22,AKs,AQs,AJs,ATs,A9s,A8s,A7s,A6s,A5s,A4s,A3s,A2s,KQs,KJs,KTs,K9s,QJs,QTs,Q9s,JTs,J9s,T9s,98s,87s,76s,65s,54s,AKo,AQo,AJo,ATo,KQo,KJo,QJo'
}

export function getTrainerInputRanges(params: {
  gametype: string
  depth: string
  preflopActions: string
  board?: string
  actorPos: string
  villainPos: string
  potType: string
  heroRange?: string
  villainRange?: string
}): { heroRange: string; villainRange: string } {
  const isPreflop = (params.board?.length ?? 0) < 6
  const preflop = isPreflop ? undefined : analyzePreflopActions(
    params.preflopActions, inferPlayersCountFromGametype(params.gametype), Number(params.depth), params.gametype,
  )
  const rangeForSeat = (position: string, override?: string) => {
    const raw = override?.trim()
    if (raw) {
      try {
        if (parseRange(raw).length) return raw
      } catch {
        // Existing drills with invalid range syntax fall back to the inferred range.
      }
    }
    return preflop?.readyForFlop && !preflop.invalidAction && preflop.activePositions.includes(position)
      ? derivePreflopRangeForSeat(preflop, position)
      : deriveTrainerDefaultRange(position, params.potType, isPreflop)
  }

  return {
    heroRange: rangeForSeat(params.actorPos, params.heroRange),
    villainRange: rangeForSeat(params.villainPos, params.villainRange),
  }
}

export function dealVillainHand(
  boardCards: string[],
  heroHole: [string, string],
  randOrRange: (() => number) | string = Math.random,
  randArg = Math.random,
): [string, string] {
  const rangeStr = typeof randOrRange === 'string' ? randOrRange : ''
  const rand = typeof randOrRange === 'function' ? randOrRange : randArg
  const blockedCards = new Set([...boardCards, ...heroHole])
  if (rangeStr.trim()) {
    try {
      const blockedIndices = cards([...blockedCards].join(' ')) as number[]
      const parsed = parseRange(rangeStr, blockedIndices)
      if (parsed.length > 0) {
        const totalW = parsed.reduce((s, c) => s + c.w, 0)
        let r = rand() * totalW
        for (const c of parsed) {
          r -= c.w
          if (r <= 0) return [deck[c.a]!, deck[c.b]!]
        }
        const last = parsed[parsed.length - 1]!
        return [deck[last.a]!, deck[last.b]!]
      }
    } catch {}
  }
  const live = deck.filter((c) => !blockedCards.has(c))
  const i1 = Math.floor(rand() * live.length)
  const c1 = live.splice(i1, 1)[0] ?? 'Qh'
  const i2 = Math.floor(rand() * live.length)
  const c2 = live.splice(i2, 1)[0] ?? 'Jd'
  return [c1, c2]
}

export function sampleSpotActionForHand(
  spot: SpotSolutionPayload,
  hole: [string, string],
  rand = Math.random,
): GtoSpotAction | null {
  if (spot.actions.length === 0) return null
  const { probs } = lookupHandStrategy(spot, hole)
  let sum = 0
  const weights = spot.actions.map((a) => {
    const p = Math.max(0, Number(probs[a.code] ?? a.totalFreq ?? 0))
    sum += p
    return p
  })
  if (sum <= 0) {
    sum = 0
    for (let i = 0; i < spot.actions.length; i++) {
      const tf = Math.max(0, Number(spot.actions[i]!.totalFreq ?? 0))
      weights[i] = tf
      sum += tf
    }
  }
  if (sum <= 0) return spot.actions[0]!
  let target = rand() * sum
  for (let i = 0; i < spot.actions.length; i++) {
    const weight = weights[i]!
    if (weight <= 0) continue
    target -= weight
    if (target <= 0) return spot.actions[i]!
  }
  return spot.actions[spot.actions.length - 1]!
}

export async function fetchMatchingFlopReports(
  blueprint: SpotBlueprint,
  settings: TrainerSettings,
): Promise<GtoFlopReportRow[]> {
  const key = `${blueprint.gametype}|${blueprint.depth}|${settings.suitClass}|${settings.pairClass}|${settings.connClass}|${settings.subset}|${settings.highCard}|${settings.midCard}|${settings.lowCard}`
  const cached = reportCache.get(key)
  if (cached) return cached
  try {
    const res = await apiListAggregatedReports({
      gametype: blueprint.gametype,
      depth: blueprint.depth,
      suitClass: settings.suitClass,
      pairClass: settings.pairClass,
      connClass: settings.connClass,
      subset: settings.subset === '184' ? 'all' : settings.subset,
      highCard: settings.highCard,
      limit: 85,
    })
    cacheTrainerResult(reportCache, key, res.rows)
    return res.rows
  } catch {
    return []
  }
}

export async function resolveTrainerSpotSolution(params: {
  gametype: string
  depth: string
  preflopActions: string
  flopActions?: string
  turnActions?: string
  riverActions?: string
  board?: string
  historySpot?: number
  potBb: number
  stackBb: number
  actorPos: string
  villainPos: string
  heroRelPos: 'IP' | 'OOP'
  potType: string
  isFacingBet?: boolean
  facingBetBb?: number
  committedBb?: number
  heroRange?: string
  villainRange?: string
  preferredHeroHands?: readonly string[]
  difficulty?: 'standard' | 'simple'
}): Promise<{ spot: SpotSolutionPayload; sourceMode: 'precomputed' | 'browser-cfr' }> {
  if (/^PLO[45]/i.test(params.gametype)) throw new Error('训练器目前支持两张底牌的德州扑克。')
  const boardNorm = (params.board ?? '').replace(/\s+/g, '')
  const baseKey = [
    params.gametype,
    params.depth,
    params.preflopActions,
    params.flopActions ?? '',
    params.turnActions ?? '',
    params.riverActions ?? '',
    boardNorm,
    params.historySpot ?? 0,
    params.potBb,
    params.stackBb,
    params.actorPos,
    params.villainPos,
    params.potType,
    params.heroRelPos,
    params.isFacingBet ? 1 : 0,
    params.facingBetBb ?? 0,
    params.committedBb ?? 0,
    params.heroRange ?? '',
    params.villainRange ?? '',
    params.difficulty ?? 'standard',
  ].join('|')
  const preferredHeroHands = boardNorm ? [] : [...new Set((params.preferredHeroHands ?? []).flatMap((raw) => {
    const name = raw.trim()
    const hand = name.slice(0, 2).toUpperCase() + name.slice(2).toLowerCase()
    if (grid.includes(hand)) return [hand]
    try {
      const [a, b] = cards(name)
      if (a != null && b != null) return [cardText(Math.min(a, b)) + cardText(Math.max(a, b))]
    } catch {
      // Invalid entries cannot prioritize a combination in the acting range.
    }
    return []
  }))]
  const cacheKey = preferredHeroHands.length ? `${baseKey}|${preferredHeroHands.join(',')}` : baseKey
  const baseline = preferredHeroHands.length ? spotCache.get(baseKey) : undefined
  const cached = spotCache.get(cacheKey) ?? (baseline && preferredHeroHands.every((hand) => hand.length > 3
    ? lookupHandStrategy(baseline, [hand.slice(0, 2), hand.slice(2)]).source !== 'unavailable'
    : Boolean(getTrainerActionMix(baseline.actions, baseline.matrix[hand]?.probs))) ? baseline : undefined)
  if (cached) return { spot: cached, sourceMode: cached.solvedInBrowser ? 'browser-cfr' : 'precomputed' }

  // 1. Try precomputed GTO DB via GET /solutions/spot-solution/
  const res = await apiGetSpotSolution({
    gametype: params.gametype,
    depth: params.depth,
    preflopActions: params.preflopActions,
    flopActions: params.flopActions,
    turnActions: params.turnActions,
    riverActions: params.riverActions,
    board: boardNorm,
    historySpot: params.historySpot ?? 0,
  }).catch(() => null)
  if (res?.found && res.spot) {
    if (!hasConditionalGtoStats(res.spot)) {
      throw new Error('该节点可在学习页查看策略频率，EV 评分暂不可用。')
    }
    cacheTrainerResult(spotCache, cacheKey, res.spot)
    return { spot: res.spot, sourceMode: 'precomputed' }
  }

  // 2. Fallback to Browser CFR Web Worker (ZERO server-side dynamic solver calls)
  const isPreflop = boardNorm.length < 6
  const preflop = isPreflop ? computePreflopFallbackSpot({
    gametype: params.gametype,
    depth: params.depth,
    preflopActions: params.preflopActions,
    historySpot: params.historySpot ?? 0,
    solve: false,
  }) : undefined
  if (preflop && preflop.actions.length === 0) throw new Error('此翻前节点已结束，请选择仍有行动的节点。')

  const actorPos = preflop?.actorPos ?? params.actorPos
  const villainPos = preflop?.villainPos ?? params.villainPos
  const actorSide = preflop && actorPos !== params.actorPos
    ? inferRelPos(actorPos as SeatPos, villainPos as SeatPos)
    : params.heroRelPos
  const { heroRange, villainRange } = getTrainerInputRanges({ ...params, board: boardNorm, actorPos, villainPos })
  const [oopRange, ipRange] = actorSide === 'OOP' ? [heroRange, villainRange] : [villainRange, heroRange]
  let facingAmt = params.isFacingBet ? Math.max(0, Number(params.facingBetBb ?? 0)) : 0
  if (preflop) {
    const replay = analyzePreflopActions(params.preflopActions, inferPlayersCountFromGametype(params.gametype), Number(params.depth), params.gametype)
    facingAmt = Math.max(0, replay.highestBet - (replay.committed[actorPos] ?? 0))
  }
  const displayPot = preflop?.potBb ?? params.potBb
  const cfrPot = Math.max(0.5, Number((displayPot - facingAmt).toFixed(2)))
  const solveReq = {
    board: boardNorm,
    pot: cfrPot,
    displayPotBb: displayPot,
    stack: preflop ? (Number(params.depth) || params.stackBb) : params.stackBb,
    displayStackBb: preflop?.stackBb,
    oopRange,
    ipRange,
    betSizes: params.difficulty === 'simple' ? [50] : [33, 75, 125],
    iterations: 180,
    actor: actorSide,
    actorPos,
    villainPos,
    facingBetBb: facingAmt,
    customActions: preflop?.actions,
    preferredHeroHands,
    sizeUnit: preflop ? 'bb' as const : undefined,
  }
  const solved =
    typeof window !== 'undefined' ? await runBrowserCfrSolve(solveReq) : solveCustomSpotInBrowser(solveReq)
  const committedBb = params.committedBb ?? 0

  const payload: SpotSolutionPayload = {
    spotKey: solved.spotKey,
    gametype: params.gametype,
    depth: params.depth,
    street: solved.street,
    board: boardNorm,
    preflopActions: params.preflopActions,
    flopActions: params.flopActions ?? '',
    turnActions: params.turnActions ?? '',
    riverActions: params.riverActions ?? '',
    historySpot: params.historySpot ?? 0,
    actorPos,
    villainPos,
    potType: params.potType,
    potBb: solved.potBb,
    stackBb: solved.stackBb,
    exactPrecomputed: false,
    solvedInBrowser: true,
    rangeCoverage: solved.rangeCoverage,
    handCoverage: solved.handCoverage,
    heroInputRange: heroRange,
    actions: !preflop && committedBb > 0 ? solved.actions.map((action) => {
      if (action.kind !== 'raise' && action.kind !== 'allin') return action
      const sizeBb = Number(((action.sizeBb ?? 0) + committedBb).toFixed(2))
      return { ...action, sizeBb, label: `${action.kind === 'raise' ? 'Raise' : 'Allin'} ${sizeBb}` }
    }) : solved.actions,
    heroRangeCount: solved.heroRangeCount || Object.values(solved.matrix).reduce((s, c) => s + c.combos, 0),
    villainRangeCount: solved.villainRangeCount,
    avgEv: solved.avgEv,
    avgEq: solved.avgEq,
    avgEqr: solved.avgEqr,
    matrix: solved.matrix,
    combos: solved.combos,
    breakdown: solved.breakdown,
    blockers: solved.blockers,
  }
  cacheTrainerResult(spotCache, cacheKey, payload)
  return { spot: payload, sourceMode: 'browser-cfr' }
}

export function getTrainerActionMix(
  actions: readonly GtoSpotAction[], probs: Record<string, number> | undefined,
): number[] | undefined {
  if (!probs) return
  const weights = actions.map(({ code }) => {
    const weight = Number(probs[code] ?? 0)
    return Number.isFinite(weight) ? Math.max(0, weight) : 0
  })
  const total = weights.reduce((sum, weight) => sum + weight, 0)
  return total > 0 ? weights.map((weight) => weight / total) : undefined
}

export interface TrainerHandStrategy {
  handCls: string
  source: 'combo' | 'hand-class' | 'unavailable'
  probs: Record<string, number>
  actionEvs: Record<string, number>
}

export function lookupHandStrategy(spot: SpotSolutionPayload, heroHole: [string, string]): TrainerHandStrategy {
  const unavailable: TrainerHandStrategy = { handCls: '—', source: 'unavailable', probs: {}, actionEvs: {} }
  let hole: ReturnType<typeof cards>
  try {
    hole = cards(heroHole.join(' '))
  } catch {
    return unavailable
  }
  const [first, second] = hole
  if (first == null || second == null) return unavailable
  const handCls = handClass(first, second)
  unavailable.handCls = handCls
  const boardCards = cards(spot.board)
  if (boardCards.includes(first) || boardCards.includes(second)) return unavailable

  const a = cardText(first)
  const b = cardText(second)
  const direct = spot.combos.find(({ combo }) => combo === a + b || combo === b + a)
  const exactMix = getTrainerActionMix(spot.actions, direct?.probs)
  if (exactMix && direct) {
    return { handCls, source: 'combo', probs: Object.fromEntries(spot.actions.map(({ code }, i) => [code, exactMix[i]!])), actionEvs: direct.actionEvs }
  }
  const cell = spot.matrix[handCls]
  const classMix = getTrainerActionMix(spot.actions, cell?.probs)
  if (!classMix || !cell) return unavailable
  if (spot.heroInputRange && !parseRange(spot.heroInputRange, boardCards).some(({ a, b }) =>
    a === Math.min(first, second) && b === Math.max(first, second))) {
    return unavailable
  }
  return { handCls, source: 'hand-class', probs: Object.fromEntries(spot.actions.map(({ code }, i) => [code, classMix[i]!])), actionEvs: cell.actionEvs }
}

/**
 * Resolve which action corresponds to an RNG dice roll [0..100]
 * by matching the dice against cumulative GTO action frequencies.
 */
export function resolveRngTargetAction(
  actions: GtoSpotAction[],
  probs: Record<string, number>,
  rngRoll: number,
  rngMode: TrainerSettings['rngMode'],
): GtoSpotAction | null {
  if (rngMode === 'off' || actions.length === 0) return null

  // In 'low' RNG mode, minor mix frequencies (<15%) are simplified into the dominant bucket
  const weights = actions.map((a) => {
    const p = probs[a.code] ?? 0
    if (rngMode === 'low' && p < 0.15) return 0
    return p
  })
  const wSum = weights.reduce((s, w) => s + w, 0)
  const norm = wSum > 0 ? weights.map((w) => w / wSum) : actions.map((a) => probs[a.code] ?? 0)

  const clamped = Math.min(99.999, Math.max(0, rngRoll))
  let cum = 0
  let lastPositive: GtoSpotAction = actions[0]
  for (let i = 0; i < actions.length; i++) {
    const w = norm[i] ?? 0
    if (w > 0) lastPositive = actions[i]
    cum += w * 100
    if (clamped < cum) return actions[i]
  }
  return lastPositive
}

export function gradeTrainerDecision(params: {
  spot: SpotSolutionPayload
  heroHole: [string, string]
  chosenCode: string
  rngMode: TrainerSettings['rngMode']
  rngRoll: number
}): TrainerDecisionResult {
  const { spot, heroHole, chosenCode, rngMode, rngRoll } = params
  const { handCls, source, probs, actionEvs } = lookupHandStrategy(spot, heroHole)
  if (source === 'unavailable') throw new Error('当前底牌缺少策略数据，无法评分。')
  const actions = spot.actions
  const chosenAct = actions.find((a) => a.code === chosenCode) ?? actions[0]

  // Determine highest-EV / highest-freq pure GTO action
  let bestAct = actions[0]
  let maxEv = -Infinity
  let maxFreq = -1
  for (const a of actions) {
    const ev = Number(actionEvs[a.code] ?? 0)
    const p = Number(probs[a.code] ?? 0)
    if (ev > maxEv + 0.005 || (Math.abs(ev - maxEv) <= 0.005 && p > maxFreq)) {
      maxEv = ev
      maxFreq = p
      bestAct = a
    }
  }

  const rngTarget = resolveRngTargetAction(actions, probs, rngRoll, rngMode)

  const chosenEv = Number(actionEvs[chosenAct.code] ?? 0)
  const chosenFreq = Number(probs[chosenAct.code] ?? 0)
  const evLossBb = Math.max(0, Number((maxEv - chosenEv).toFixed(2)))
  const evLossPotPct = spot.potBb > 0 ? Number(((evLossBb / spot.potBb) * 100).toFixed(2)) : 0

  let grade: GradeKind
  let gtoScore: number
  let freqDiffPct: number

  if (rngMode !== 'off' && rngTarget) {
    // With RNG active, matching the dice bucket is the mandated best move
    if (chosenAct.code === rngTarget.code) {
      grade = 'best'
      gtoScore = 100
      freqDiffPct = 0
    } else {
      freqDiffPct = Number(((1 - chosenFreq) * 100).toFixed(1))
      if (chosenFreq >= 0.2 && evLossPotPct <= 2) {
        grade = 'inaccuracy'
        gtoScore = Math.max(60, Math.round(78 - evLossPotPct * 3))
      } else if (chosenFreq >= 0.05 && evLossPotPct <= 8) {
        grade = 'mistake'
        gtoScore = Math.max(30, Math.round(58 - evLossPotPct * 2.5))
      } else {
        grade = 'blunder'
        gtoScore = Math.max(0, Math.round(28 - evLossPotPct * 1.5))
      }
    }
  } else {
    freqDiffPct = Number((Math.max(0, maxFreq - chosenFreq) * 100).toFixed(1))
    if (chosenAct.code === bestAct.code || (evLossBb <= 0.02 && chosenFreq >= 0.35)) {
      grade = 'best'
      gtoScore = 100
    } else if (evLossBb <= 0.08 || (chosenFreq >= 0.15 && evLossPotPct <= 2.5)) {
      grade = 'correct'
      gtoScore = Math.max(78, Math.round(95 - evLossPotPct * 3))
    } else if (evLossPotPct <= 6 || chosenFreq >= 0.05) {
      grade = 'inaccuracy'
      gtoScore = Math.max(55, Math.round(75 - evLossPotPct * 2.5))
    } else if (evLossPotPct <= 14) {
      grade = 'mistake'
      gtoScore = Math.max(25, Math.round(50 - evLossPotPct * 1.5))
    } else {
      grade = 'blunder'
      gtoScore = Math.max(0, Math.round(22 - evLossPotPct * 0.6))
    }
  }

  return {
    chosenCode: chosenAct.code,
    chosenLabel: chosenAct.label,
    bestCode: bestAct.code,
    bestLabel: bestAct.label,
    rngTargetCode: rngTarget?.code ?? null,
    rngTargetLabel: rngTarget?.label ?? null,
    rngRoll: rngMode !== 'off' ? rngRoll : null,
    grade,
    gradeLabel: GRADE_META[grade].label,
    gtoScore,
    evLossBb,
    evLossPotPct,
    freqDiffPct,
    chosenFreqPct: Number((chosenFreq * 100).toFixed(1)),
    bestFreqPct: Number((maxFreq * 100).toFixed(1)),
    handClass: handCls,
    actionBreakdown: actions.map((a) => ({
      code: a.code,
      label: a.label,
      kind: a.kind,
      freq: Number(((probs[a.code] ?? 0) * 100).toFixed(1)),
      ev: Number((actionEvs[a.code] ?? 0).toFixed(2)),
      isChosen: a.code === chosenAct.code,
      isBest: a.code === bestAct.code,
      isRngTarget: rngTarget ? a.code === rngTarget.code : false,
    })),
  }
}

export function gradeFrequencyInput(params: {
  spot: SpotSolutionPayload
  heroHole: [string, string]
  userFreqs: Record<string, number> // 0..100 percentages
}): TrainerDecisionResult {
  const { spot, heroHole, userFreqs } = params
  const { handCls, source, probs, actionEvs } = lookupHandStrategy(spot, heroHole)
  if (source === 'unavailable') throw new Error('当前底牌缺少策略数据，无法评分。')

  let diffSum = 0
  let bestAct = spot.actions[0]
  let maxFreq = -1
  let userTopAct = spot.actions[0]
  let userTopVal = -1

  for (const a of spot.actions) {
    const gtoPct = (probs[a.code] ?? 0) * 100
    const usrPct = Number(userFreqs[a.code] ?? 0)
    diffSum += Math.abs(gtoPct - usrPct)
    if (gtoPct > maxFreq) {
      maxFreq = gtoPct
      bestAct = a
    }
    if (usrPct > userTopVal) {
      userTopVal = usrPct
      userTopAct = a
    }
  }

  const freqDiffPct = Number((diffSum * 0.5).toFixed(1))
  const gtoScore = Math.max(0, Math.round(100 - freqDiffPct))
  const grade: GradeKind =
    freqDiffPct <= 8 ? 'best' : freqDiffPct <= 18 ? 'correct' : freqDiffPct <= 32 ? 'inaccuracy' : freqDiffPct <= 55 ? 'mistake' : 'blunder'

  // Compute exact expected EV loss of user's mixed strategy relative to optimal GTO EV (zero magic constants)
  let maxEv = -Infinity
  let usrWeightSum = 0
  let usrWeightedEv = 0
  for (const a of spot.actions) {
    const ev = Number(actionEvs[a.code] ?? 0)
    const pGto = Number(probs[a.code] ?? 0)
    if (pGto > 0.01 && ev > maxEv) maxEv = ev
    const uWeight = Math.max(0, Number(userFreqs[a.code] ?? 0))
    usrWeightSum += uWeight
    usrWeightedEv += uWeight * ev
  }
  if (!Number.isFinite(maxEv)) {
    maxEv = spot.actions.reduce((mx, a) => Math.max(mx, Number(actionEvs[a.code] ?? 0)), 0)
  }
  const userMixEv =
    usrWeightSum > 0
      ? usrWeightedEv / usrWeightSum
      : Number(actionEvs[spot.actions[0]?.code ?? ''] ?? maxEv)
  const evLossBb = Math.max(0, Number((maxEv - userMixEv).toFixed(2)))
  const evLossPotPct = spot.potBb > 0 ? Number(((evLossBb / spot.potBb) * 100).toFixed(2)) : 0

  return {
    chosenCode: userTopAct.code,
    chosenLabel: `频率输入 (${userTopAct.label} ${Math.round(userTopVal)}%)`,
    bestCode: bestAct.code,
    bestLabel: bestAct.label,
    rngTargetCode: null,
    rngTargetLabel: null,
    rngRoll: null,
    grade,
    gradeLabel: GRADE_META[grade].label,
    gtoScore,
    evLossBb,
    evLossPotPct,
    freqDiffPct,
    chosenFreqPct: Number(((probs[userTopAct.code] ?? 0) * 100).toFixed(1)),
    bestFreqPct: Number(maxFreq.toFixed(1)),
    handClass: handCls,
    actionBreakdown: spot.actions.map((a) => ({
      code: a.code,
      label: a.label,
      kind: a.kind,
      freq: Number(((probs[a.code] ?? 0) * 100).toFixed(1)),
      ev: Number((actionEvs[a.code] ?? 0).toFixed(2)),
      isChosen: a.code === userTopAct.code,
      isBest: a.code === bestAct.code,
      isRngTarget: false,
    })),
  }
}

export function createIdleTable(index: number, settings: TrainerSettings): TrainerTableState {
  return {
    tableIndex: index,
    handNo: 0,
    handId: '',
    phase: 'idle',
    gametype: settings.gametype,
    format: 'Cash',
    depth: settings.depth,
    potType: settings.preflopAction === 'random' ? 'SRP' : settings.preflopAction,
    street: settings.startSpot === 'preflop' ? 'preflop' : settings.street,
    boardCards: [],
    heroPos: settings.heroPos === 'random' ? 'BB' : settings.heroPos,
    villainPos: settings.villainPos === 'random' ? 'BTN' : settings.villainPos,
    heroRelPos: settings.relPos === 'random' ? 'OOP' : settings.relPos,
    heroHole: ['As', 'Ks'],
    villainHole: ['Qh', 'Jd'],
    villainRevealed: false,
    potBb: 5.5,
    heroStackBb: Number(settings.depth) || 100,
    villainStackBb: Number(settings.depth) || 100,
    streetCommitted: {},
    lastWagers: {},
    preflopActions: '',
    flopActions: '',
    turnActions: '',
    riverActions: '',
    historySpot: 0,
    spot: null,
    freqInputs: {},
    rngRoll: 50,
    trail: [],
    lastDecision: null,
    settlementNote: '',
    sourceMode: 'precomputed',
    error: '',
  }
}

export function dealRandomCardExcluding(used: Set<string>, rand = Math.random): string {
  const pool = deck.filter((c) => !used.has(c))
  if (pool.length === 0) return '2c'
  return pool[Math.floor(rand() * pool.length)]!
}

export function evaluateShowdownWinner(
  boardCards: string[],
  heroHole: [string, string],
  villainHole: [string, string],
): 'hero' | 'villain' | 'tie' {
  const b = cards(boardCards.join('')) as number[]
  const h = cards(heroHole.join('')) as number[]
  const v = cards(villainHole.join('')) as number[]
  if (h.length < 2 || v.length < 2) return 'tie'
  if (b.length >= 5) {
    const hs = score([...b.slice(0, 5), h[0]!, h[1]!])
    const vs = score([...b.slice(0, 5), v[0]!, v[1]!])
    return hs > vs ? 'hero' : hs < vs ? 'villain' : 'tie'
  }
  if (b.length < 3) return 'tie'
  const used = new Set([...b, ...h, ...v])
  const remaining = Array.from({ length: 52 }, (_, i) => i).filter((c) => !used.has(c))
  let heroWins = 0
  let villainWins = 0
  if (b.length === 4) {
    for (const r of remaining) {
      const hs = score([...b, r, h[0]!, h[1]!])
      const vs = score([...b, r, v[0]!, v[1]!])
      if (hs > vs) heroWins++
      else if (vs > hs) villainWins++
    }
  } else {
    // 3-card flop: exact enumeration of all C(45, 2) = 990 two-card runouts
    const evalHero = [b[0]!, b[1]!, b[2]!, 0, 0, h[0]!, h[1]!]
    const evalVil = [b[0]!, b[1]!, b[2]!, 0, 0, v[0]!, v[1]!]
    for (let i = 0; i < remaining.length; i++) {
      const t = remaining[i]!
      evalHero[3] = t
      evalVil[3] = t
      for (let j = i + 1; j < remaining.length; j++) {
        const r = remaining[j]!
        evalHero[4] = r
        evalVil[4] = r
        const hs = score(evalHero)
        const vs = score(evalVil)
        if (hs > vs) heroWins++
        else if (vs > hs) villainWins++
      }
    }
  }
  return heroWins > villainWins ? 'hero' : villainWins > heroWins ? 'villain' : 'tie'
}
