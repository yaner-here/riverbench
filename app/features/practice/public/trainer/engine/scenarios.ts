import { getTableSeatsForPlayers, holdemActorRole, inferPlayersCountFromGametype, simulateHandProgression } from '../../../../../data/public/hand-progression.ts'
import type { TrainerSettings } from '../settings/model.ts'
import type { PotTypeKey, SeatPos, GtoGameModeItem } from '../../types.ts'

export interface SpotBlueprint {
  customPotWithoutHistory?: true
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
}

type Exercise = Exclude<TrainerSettings['preflopAction'], 'random'>
type Scenario = readonly [Exercise, string, string?]

const PREFLOP_SCENARIOS: readonly Scenario[] = [
  ['SRP', ''], ['SRP', 'F-F'], ['SRP', 'F-F-F'], ['SRP', 'F-F-F-R2.5-F'],
  ['3bet', 'F-F-F-R2.5'], ['4bet', 'F-F-F-R2.5-F-R10.5'], ['5bet', 'F-F-R2.5-R7.5-F-F-R19'],
  ['squeeze', 'F-F-R2.5-C-F'], ['limp', 'F-F-F-F-C'], ['iso', 'F-F-F-F-C'],
]
const POSTFLOP_SCENARIOS: readonly Scenario[] = [
  ['SRP', 'F-F-F-R2.5-F-C'], ['SRP', 'F-F-F-R2.5-F-C', 'X'], ['SRP', 'F-F-F-R2.5-F-C', 'X-B33'],
  ['SRP', 'F-F-R2.5-F-F-C', 'X'], ['3bet', 'F-F-R2.5-R7.5-F-F-C', 'X'], ['3bet', 'F-F-R2.5-F-F-R7-C'],
  ['4bet', 'F-F-R2.5-R7.5-F-F-R19-C'], ['5bet', 'F-F-R2.5-R7.5-F-F-R19-R36-C'],
  ['limp', 'F-F-F-F-C-X'], ['iso', 'F-F-F-F-C-R3.5-C', 'X'], ['squeeze', 'F-F-R2.5-C-F-R11-C-F'],
]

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

  const isPreflop = settings.startSpot === 'preflop' ||
    (settings.startSpot === 'custom' && settings.customHistorySpot !== null && !settings.specificBoard[0])
  const seats = inferPlayersCountFromGametype(settings.gametype)
  const street = isPreflop ? 'preflop' : settings.street
  const board = isPreflop ? '' : 'AsKdQcJhTs'.slice(0, street === 'river' ? 10 : street === 'turn' ? 8 : 6)
  const atNode = (potType: PotTypeKey, preflopActions: string, flopActions = '', turnActions = '', riverActions = ''): SpotBlueprint | undefined => {
    const line = { gametype: settings.gametype, depth, preflopActions, flopActions, turnActions, riverActions }
    const state = simulateHandProgression({ ...line, board })
    if (!state.actorPos || state[street].closed || state.street !== street || state.preflop.disallowedOpeningLimp ||
      [state.preflop, state.flop, state.turn, state.river].some(round => round.invalidAction) ||
      (!isPreflop && !state.preflop.readyForFlop) || (board.length >= 8 && !state.flop.closed) ||
      (board.length === 10 && !state.turn.closed)) return
    const actorPos = state.actorPos as SeatPos
    const villainPos = state.villainPos as SeatPos
    const historySpot = isPreflop ? state.preflop.steps.length : state.flop.steps.length + state.turn.steps.length + state.river.steps.length
    return { ...line, format, potType, historySpot, actorPos, villainPos, heroRelPos: holdemActorRole(actorPos, villainPos),
      potBb: state.currentPotBb, facingBetBb: state.facingBetBb, isFacingBet: state.facingBetBb > 0 }
  }
  if (settings.customHistorySpot !== null && (settings.startSpot === 'custom' || isPreflop)) {
    const node = atNode(normalizePotKey(settings.preflopAction), settings.customPreflopActions,
      settings.customFlopActions, settings.customTurnActions, settings.customRiverActions)
    if (!node || node.historySpot !== settings.customHistorySpot) throw new Error('行动线未到达指定的决策节点，请检查前序行动和街道。')
    return node
  }
  if (settings.startSpot === 'custom' && !settings.customPreflopActions) {
    if (settings.seatCount > 2 || /^PLO|pko/i.test(settings.gametype)) throw new Error('多人牌桌、奥马哈和 PKO 自定义题需要完整行动线，可从学习页进入或选择翻牌开始。')
    if (settings.customPotBb <= 0 || settings.customStackBb <= 0) throw new Error('自定义底池和有效筹码必须大于零。')
    const actorPos = settings.heroPos !== 'random' ? settings.heroPos : settings.customActorSide === 'IP' ? 'BTN' : 'BB'
    const villainPos = settings.villainPos !== 'random' ? settings.villainPos : actorPos === 'BB' ? 'BTN' : 'BB'
    if (actorPos === villainPos) throw new Error('Hero 和对手需要选择不同的座位。')
    return { customPotWithoutHistory: true, gametype: settings.gametype, depth: String(settings.customStackBb), format,
      potType: normalizePotKey(settings.preflopAction), preflopActions: '', flopActions: '', turnActions: '', riverActions: '',
      historySpot: 0, actorPos, villainPos, heroRelPos: holdemActorRole(actorPos, villainPos),
      potBb: settings.customPotBb, isFacingBet: false, facingBetBb: 0 }
  }

  const hero = settings.swapPositions ? settings.villainPos : settings.heroPos
  const villain = settings.swapPositions ? settings.heroPos : settings.villainPos
  const relative = !settings.swapPositions || settings.relPos === 'random' ? settings.relPos : settings.relPos === 'IP' ? 'OOP' : 'IP'
  const matches = (spot: SpotBlueprint | undefined): spot is SpotBlueprint => Boolean(spot &&
    (hero === 'random' || hero === spot.actorPos) && (villain === 'random' || villain === spot.villainPos) &&
    (relative === 'random' || relative === spot.heroRelPos))
  const noMatch = () => new Error(`没有符合条件的训练局面（${settings.preflopAction}，${hero} 对 ${villain}，${relative}）。请调整底池类型或位置。`)
  if (settings.customPreflopActions) {
    const line = settings.customPreflopActions
    const count = simulateHandProgression({ gametype: settings.gametype, depth, preflopActions: line }).preflop.activePositions.length
    const checks = Array<string>(count).fill('X').join('-')
    for (let i = 0; i < (isPreflop ? 1 : count); i++) {
      const current = Array<string>(i).fill('X').join('-')
      const node = atNode(normalizePotKey(settings.preflopAction), line,
        street === 'flop' ? current : isPreflop ? '' : checks,
        street === 'turn' ? current : street === 'river' ? checks : '', street === 'river' ? current : '')
      if (matches(node)) return node
    }
    throw noMatch()
  }
  if (settings.seatCount > 2 || seats !== 6 || /^PLO/i.test(settings.gametype)) {
    const count = Math.min(settings.seatCount, seats)
    if (settings.preflopAction === 'squeeze' && count < 3) throw noMatch()
    const preflop = Array<string>(seats - count).fill('F')
    const potType = normalizePotKey(settings.preflopAction)
    const straddle = /straddle/i.test(settings.gametype)
    const opening = straddle ? 'R4' : 'R2.5'
    const raises = [opening, straddle ? 'R10' : 'R6', 'R14', 'R30']
    const raiseCount = potType === '5bet' ? 4 : potType === '4bet' ? 3 : potType === '3bet' ? 2 : 1
    if (potType === 'limp') {
      preflop.push(...Array<string>(isPreflop ? 1 : count - 1).fill('C'))
      if (!isPreflop) preflop.push('X')
    } else {
      if (potType === 'iso') preflop.push('C')
      if (settings.preflopAction === 'squeeze' && count > 2) preflop.push(raises.shift()!, 'C')
      const needed = raiseCount - (isPreflop ? 1 : 0) - (settings.preflopAction === 'squeeze' && count > 2 ? 1 : 0)
      preflop.push(...raises.slice(0, needed))
      if (!isPreflop) preflop.push(...Array<string>(count - 1).fill('C'))
    }
    const checks = Array<string>(count).fill('X').join('-')
    const node = atNode(potType, preflop.join('-'), !isPreflop && street !== 'flop' ? checks : '',
      street === 'river' ? checks : '')
    if (!matches(node)) throw noMatch()
    return node
  }
  const candidates: SpotBlueprint[] = []
  const add = ([exercise, preflop, current = '']: Scenario) => {
    if (settings.preflopAction !== 'random' && settings.preflopAction !== exercise) return
    const node = atNode(normalizePotKey(exercise), preflop,
      street === 'turn' || street === 'river' ? 'X-X' : current,
      street === 'river' ? 'X-X' : street === 'turn' ? current : '', street === 'river' ? current : '')
    if (matches(node)) candidates.push(node)
  }
  for (const scenario of isPreflop ? PREFLOP_SCENARIOS : POSTFLOP_SCENARIOS) add(scenario)
  if (!candidates.length && !isPreflop && (settings.preflopAction === 'SRP' || settings.preflopAction === 'random')) {
    const order = getTableSeatsForPlayers(seats)
    for (let opener = 0; opener < order.length - 1; opener++) {
      for (let caller = opener + 1; caller < order.length; caller++) {
        const line = order.map((_, i) => i === opener ? 'R2.5' : i === caller ? 'C' : 'F').join('-')
        add(['SRP', line])
        add(['SRP', line, 'X'])
      }
    }
  }
  if (!candidates.length) throw noMatch()
  return candidates[Math.min(candidates.length - 1, Math.floor(rand() * candidates.length))]!
}
