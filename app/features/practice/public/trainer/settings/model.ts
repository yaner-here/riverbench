import { SPARRING_SEAT_COUNTS } from '../sparring-hand.ts'
import type { OpponentStyle } from '../sparring-opponent.ts'
import type { SeatPos } from '../../types.ts'

export interface TrainerTableSetup {
  seatCount: (typeof SPARRING_SEAT_COUNTS)[number]
  opponentStyle: 'gto' | OpponentStyle
  stackDistribution: 'uniform' | 'mixed'
}

export const DEFAULT_TRAINER_TABLE_SETUP: TrainerTableSetup = {
  seatCount: 2,
  opponentStyle: 'gto',
  stackDistribution: 'uniform',
}

export function readTrainerTableSetup(config: Record<string, unknown>): TrainerTableSetup {
  const savedSeats = typeof config.seatCount === 'string' ? Number(config.seatCount) : config.seatCount
  const seatCount = SPARRING_SEAT_COUNTS.find((count) => count === savedSeats) ?? 2
  const style = config.opponentStyle
  const opponentStyle = style === 'gto' || style === 'balanced' || style === 'tight' || style === 'aggressive'
    ? style : seatCount > 2 ? 'balanced' : 'gto'
  return {
    seatCount,
    opponentStyle,
    stackDistribution: config.stackDistribution === 'mixed' ? 'mixed' : 'uniform',
  }
}

export function trainerStartingDepthBb(value: unknown): number {
  const depth = typeof value === 'number' || typeof value === 'string' ? Number(value) : NaN
  return Number.isFinite(depth) && depth >= 1 && depth <= 1000 ? depth : 100
}

export function parseTrainerDrillConfig(raw: string): Record<string, unknown> {
  try {
    const parsed: unknown = JSON.parse(raw)
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed as Record<string, unknown>
  } catch {}
  return {}
}

export function trainerSimulationStyle(setup: TrainerTableSetup & { gametype?: string }): OpponentStyle | null {
  return setup.opponentStyle === 'gto' || /^plo/i.test(setup.gametype ?? '') ? null : setup.opponentStyle
}

export interface TrainerSettings extends TrainerTableSetup {
  // Tab 1: 游戏
  gametype: string
  depth: string
  startSpot: 'preflop' | 'flop' | 'custom'
  preflopAction: 'random' | 'SRP' | '3bet' | '4bet' | '5bet' | 'squeeze' | 'limp' | 'iso'
  heroPos: 'random' | SeatPos
  villainPos: 'random' | SeatPos
  relPos: 'random' | 'IP' | 'OOP'
  swapPositions: boolean
  customPotBb: number
  customStackBb: number
  customHeroRange: string
  customVillainRange: string
  customActorSide: 'OOP' | 'IP'
  customPreflopActions: string
  customFlopActions: string
  customTurnActions: string
  customRiverActions: string
  customHistorySpot: number | null

  // Tab 2: 牌面
  street: 'flop' | 'turn' | 'river'
  specificBoard: [string, string, string, string, string]
  suitClass: 'all' | 'rainbow' | 'flush_draw' | 'monotone'
  pairClass: 'all' | 'unpaired' | 'paired' | 'trips'
  connClass: 'all' | 'disconnected' | 'oesd' | 'connected'
  subset: 'all' | '25' | '49' | '85' | '184'
  highCard: string
  midCard: string
  lowCard: string

  // Tab 3: 手牌
  handsMode: 'manual' | 'hand_type' | 'close_decisions'
  manualHands: string[]
  handType: 'all' | 'pairs' | 'suited_aces' | 'suited_broadway' | 'suited_connectors' | 'offsuit_broadway'
  freqMin: 0 | 25 | 50 | 75 | 100
  freqMax: 0 | 25 | 50 | 75 | 100

  // Tab 4: 模式
  tablesCount: 1 | 2 | 3 | 4
  gameMode: 'full_hand' | 'street' | 'spot'
  cachePolicy: 'prefer' | 'only' | 'bypass'
  difficulty: 'standard' | 'simple'
  inputMode: 'actions' | 'frequency'
  showResultAfter: 'off' | 'mistakes' | 'actions'
  gameSpeed: 'normal' | 'fast' | 'instant'
  autoNextHand: 'off' | '3s' | 'instant'
  rngMode: 'off' | 'low' | 'large'
  learningMode: boolean
  timeBank: 'off' | '7s' | '15s' | '25s'
  sessionHandsLimit: 0 | 20 | 50 | 100 | 200 | 420

  // Tab 5: 显示 (all 13 toggles)
  showHints: boolean
  showQuickResults: boolean
  showStreakIcon: boolean
  showRngIcon: boolean
  showHeroRange: boolean
  showVillainRange: boolean
  showEquityChart: boolean
  showRangeComparison: boolean
  showHandInfo: boolean
  showOverallFreq: boolean
  showHeroStrategy: boolean
  showHandTypeStrategy: boolean
  showDrawTypeStrategy: boolean
}

export const DEFAULT_TRAINER_SETTINGS: TrainerSettings = {
  ...DEFAULT_TRAINER_TABLE_SETUP,
  gametype: 'Cash6mGeneral_6mNL50R50',
  depth: '100',
  startSpot: 'flop',
  preflopAction: 'SRP',
  heroPos: 'random',
  villainPos: 'random',
  relPos: 'random',
  swapPositions: false,
  customPotBb: 14.5,
  customStackBb: 85,
  customHeroRange: '',
  customVillainRange: '',
  customActorSide: 'OOP',
  customPreflopActions: '',
  customFlopActions: '',
  customTurnActions: '',
  customRiverActions: '',
  customHistorySpot: null,

  street: 'flop',
  specificBoard: ['', '', '', '', ''],
  suitClass: 'all',
  pairClass: 'all',
  connClass: 'all',
  subset: 'all',
  highCard: 'all',
  midCard: 'all',
  lowCard: 'all',

  handsMode: 'manual',
  manualHands: [],
  handType: 'all',
  freqMin: 0,
  freqMax: 100,

  tablesCount: 1,
  gameMode: 'full_hand',
  cachePolicy: 'prefer',
  difficulty: 'standard',
  inputMode: 'actions',
  showResultAfter: 'actions',
  gameSpeed: 'normal',
  autoNextHand: 'off',
  rngMode: 'off',
  learningMode: false,
  timeBank: 'off',
  sessionHandsLimit: 0,

  showHints: true,
  showQuickResults: true,
  showStreakIcon: true,
  showRngIcon: true,
  showHeroRange: true,
  showVillainRange: true,
  showEquityChart: true,
  showRangeComparison: true,
  showHandInfo: true,
  showOverallFreq: true,
  showHeroStrategy: true,
  showHandTypeStrategy: true,
  showDrawTypeStrategy: true,
}
