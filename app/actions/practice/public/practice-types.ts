import type { GradeKind } from '../../../ui/public/icons.tsx'
import type { BrowserSolveResult } from '../../../data/public/browser-cfr.ts'
import type { PracticeAction, PracticeHandRecord, PracticeHandWrite } from '../../../data/public/practice-records.ts'
import { routes } from '../../../routes.ts'
import type {
  GtoBlockerImpact,
  GtoBreakdownBucket,
  GtoHandClassCell,
  GtoSampleEvidence,
  GtoSpotAction,
} from '../../../data/public/gto-library-types.ts'
import { SPARRING_SEAT_COUNTS, type SparringHand } from './sparring-hand.ts'
import type { OpponentStyle } from './sparring-opponent.ts'

export type PracticeSub = 'play' | 'trainer' | 'range-builder' | 'sessions' | 'stats' | 'hands'

export type DrillFormat = 'Cash' | 'Mtt' | 'Spins' | 'HuSng' | 'Straddle+Ante' | 'Custom'
export type PotTypeKey = 'SRP' | '3bet' | '4bet' | '5bet' | 'iso' | 'limp'
export type SeatPos = 'UTG' | 'HJ' | 'CO' | 'BTN' | 'SB' | 'BB'

export interface GtoGameModeItem {
  id: string
  variant: string
  format: 'Cash' | 'Mtt' | 'Spins' | 'HuSng'
  gameType: string
  players: number
  stackBb: number
  treeStyle: string
  stakes: string
  openSize: string
  cashDrop: string
  name: string
  isDefault: boolean
  nodeCount: number
  spotCount: number
}

export interface SpotComboDetail {
  combo: string
  hand: string
  weight: number
  ev: number
  eq: number
  eqr: number
  blockerEvDelta?: number
  blockerFoldDelta?: number
  probs: Record<string, number>
  actionEvs: Record<string, number>
  handCategory: string
  drawCategory: string
}

export interface SpotSolutionPayload {
  spotKey: string
  gametype: string
  depth: string
  street: 'preflop' | 'flop' | 'turn' | 'river'
  board: string
  preflopActions: string
  flopActions: string
  turnActions: string
  riverActions: string
  historySpot: number
  actorPos: string
  villainPos: string
  potType: string
  potBb: number
  stackBb: number
  exactPrecomputed: boolean
  sampleEvidence?: GtoSampleEvidence
  solvedInBrowser?: boolean
  rangeCoverage?: BrowserSolveResult['rangeCoverage']
  handCoverage?: BrowserSolveResult['handCoverage']
  heroInputRange?: string
  actions: GtoSpotAction[]
  heroRangeCount: number
  villainRangeCount: number
  avgEv: number
  avgEq: number
  avgEqr: number
  matrix: Record<string, GtoHandClassCell>
  combos: SpotComboDetail[]
  breakdown: GtoBreakdownBucket[]
  blockers: GtoBlockerImpact[]
}

export interface PracticeDrillItem {
  id: string
  userId: string | null
  isPublic: boolean
  name: string
  format: DrillFormat
  tags: string[]
  starred: boolean
  sortOrder: number
  configJson: string
  handsPlayed: number
  avgGtoScore: number
  createdAt: number
  updatedAt: number
}

export interface PracticeSessionItem {
  id: string
  userId: string
  drillId: string | null
  name: string
  format: string
  handsCount: number
  movesCount: number
  mistakesCount: number
  gtoScoreAvg: number
  evLossTotal: number
  evLossAvg: number
  freqDiffAvg: number
  starred: boolean
  gradingCounts: Record<GradeKind, number>
  createdAt: number
}

export type PracticeHandItem = PracticeHandRecord

export interface PracticeStatsOverview {
  handsCount: number
  movesCount: number
  mistakesCount: number
  gtoScoreAvg: number
  evLossTotal: number
  evLossAvg: number
  evLossPerMistake: number
  freqDiffAvg: number
  gradingCounts: Record<GradeKind, number>
  byPotType: Array<{
    potType: PotTypeKey
    label: string
    handsCount: number
    gtoScoreAvg: number
    evLossTotal: number
  }>
  scoreProgression: Array<{ handIndex: number; gtoScore: number }>
}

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
  const opponentStyle = style === 'balanced' || style === 'tight' || style === 'aggressive'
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

export function trainerSimulationStyle(setup: TrainerTableSetup): OpponentStyle | null {
  return setup.opponentStyle === 'gto' ? (setup.seatCount > 2 ? 'balanced' : null) : setup.opponentStyle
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

export interface TrainerActionTrailStep extends PracticeAction {
  grade?: GradeKind
  evLossBb?: number
}

export interface TrainerDecisionResult {
  chosenCode: string
  chosenLabel: string
  bestCode: string
  bestLabel: string
  rngTargetCode: string | null
  rngTargetLabel: string | null
  rngRoll: number | null
  grade: GradeKind
  gradeLabel: string
  gtoScore: number
  evLossBb: number
  evLossPotPct: number
  freqDiffPct: number
  chosenFreqPct: number
  bestFreqPct: number
  handClass: string
  actionBreakdown: Array<{
    code: string
    label: string
    kind: GtoSpotAction['kind']
    freq: number
    ev: number
    isChosen: boolean
    isBest: boolean
    isRngTarget: boolean
  }>
}

export interface TrainerTableState {
  simulation?: SparringHand
  tableIndex: number
  handNo: number
  handId: string
  recordRevision: number
  recordStatus: PracticeHandWrite['status']
  phase: 'idle' | 'loading' | 'awaiting_action' | 'after_action' | 'hand_complete'
  gametype: string
  format: string
  depth: string
  potType: string
  street: 'preflop' | 'flop' | 'turn' | 'river'
  boardCards: string[]
  heroPos: string
  villainPos: string
  heroRelPos: 'IP' | 'OOP'
  heroHole: [string, string]
  villainHole: [string, string]
  villainRevealed: boolean
  potBb: number
  facingBetBb?: number
  heroStackBb: number
  villainStackBb: number
  streetCommitted: Record<string, number>
  preflopActions: string
  flopActions: string
  turnActions: string
  riverActions: string
  historySpot: number
  spot: SpotSolutionPayload | null
  freqInputs: Record<string, number>
  rngRoll: number
  trail: TrainerActionTrailStep[]
  lastDecision: TrainerDecisionResult | null
  settlementNote: string
  sourceMode: 'precomputed' | 'browser-cfr'
  error: string
}

export interface SessionTelemetryHand {
  id: string
  handNo: number
  heroHole: string
  board: string
  heroPos: string
  potType: string
  grade: GradeKind
  gtoScore: number
  evLossBb: number
  evLossPotPct: number
  freqDiffPct: number
  chosenLabel: string
  spotUrl: string
  timestamp: number
}

export const SEAT_POSITIONS: ReadonlyArray<SeatPos> = ['UTG', 'HJ', 'CO', 'BTN', 'SB', 'BB']

export const PREFLOP_ACTION_OPTIONS: ReadonlyArray<{
  value: TrainerSettings['preflopAction']
  label: string
}> = [
  { value: 'random', label: '随机的' },
  { value: 'SRP', label: '单次加注底池 (SRP)' },
  { value: '3bet', label: '3bet' },
  { value: '4bet', label: '4bet' },
  { value: '5bet', label: '5bet' },
  { value: 'squeeze', label: '挤压' },
  { value: 'limp', label: '溜入' },
  { value: 'iso', label: '隔离' },
]

export const BOARD_SUIT_OPTIONS = [
  { value: 'all', label: '随机', labelEn: 'Random' },
  { value: 'rainbow', label: '彩虹', labelEn: 'Rainbow' },
  { value: 'flush_draw', label: '同花听牌', labelEn: 'Flush draw' },
  { value: 'monotone', label: '单色面', labelEn: 'Monotone' },
] as const

export const BOARD_PAIR_OPTIONS = [
  { value: 'all', label: '随机', labelEn: 'Random' },
  { value: 'unpaired', label: '无对', labelEn: 'Unpaired' },
  { value: 'paired', label: '成对', labelEn: 'Paired' },
  { value: 'trips', label: '明三条', labelEn: 'Trips' },
] as const

export const BOARD_CONN_OPTIONS = [
  { value: 'all', label: '随机', labelEn: 'Random' },
  { value: 'disconnected', label: '非连接', labelEn: 'Disconnected' },
  { value: 'oesd', label: '存在双头顺', labelEn: 'Open-ended straight draw' },
  { value: 'connected', label: '连接', labelEn: 'Connected' },
] as const

export const BOARD_SUBSET_OPTIONS = [
  { value: 'all', label: '随机', labelEn: 'Random' },
  { value: '25', label: '25', labelEn: '25' },
  { value: '49', label: '49', labelEn: '49' },
  { value: '85', label: '85', labelEn: '85' },
  { value: '184', label: '184', labelEn: '184' },
] as const

export const BOARD_RANK_OPTIONS = ['all', 'A', 'K', 'Q', 'J', 'T', '9', '8', '7', '6', '5', '4', '3', '2'] as const

export const DISPLAY_TOGGLE_DEFS: ReadonlyArray<{
  key: keyof Pick<
    TrainerSettings,
    | 'showHints'
    | 'showQuickResults'
    | 'showStreakIcon'
    | 'showRngIcon'
    | 'showHeroRange'
    | 'showVillainRange'
    | 'showEquityChart'
    | 'showRangeComparison'
    | 'showHandInfo'
    | 'showOverallFreq'
    | 'showHeroStrategy'
    | 'showHandTypeStrategy'
    | 'showDrawTypeStrategy'
  >
  label: string
  labelEn: string
  desc: string
  descEn: string
}> = [
  { key: 'showHints', label: '显示提示', labelEn: 'Show hints', desc: '决策前显示场景提示与底池赔率说明', descEn: 'Show spot hints and pot odds before you act.' },
  { key: 'showQuickResults', label: '显示快速结果', labelEn: 'Show quick results', desc: '行动后立即展示 5 级评分与 EV 损失横幅', descEn: 'Show your grade and EV loss after you act.' },
  { key: 'showStreakIcon', label: '显示连胜图标', labelEn: 'Show streak', desc: '右侧检查器显示当前 GTO 最佳连续命中次数', descEn: 'Show your streak of best GTO decisions in the inspector.' },
  { key: 'showRngIcon', label: '显示 RNG 图标', labelEn: 'Show RNG icon', desc: '牌桌上方显示黄色 0-100 随机数骰子', descEn: 'Show the 0–100 dice above the table.' },
  { key: 'showHeroRange', label: '显示玩家范围', labelEn: 'Show hero range', desc: '在范围页签展示玩家当前节点的范围分布', descEn: 'Show your range for the current node in the Range tab.' },
  { key: 'showVillainRange', label: '显示对手的范围', labelEn: 'Show opponent range', desc: '在范围页签展示 GTO 对手范围轮廓', descEn: 'Show the GTO opponent range in the Range tab.' },
  { key: 'showEquityChart', label: '显示权益图表', labelEn: 'Show equity chart', desc: '对比双方的平均权益与 EQR', descEn: 'Compare both ranges by average equity and EQR.' },
  { key: 'showRangeComparison', label: '显示范围对比', labelEn: 'Show range comparison', desc: '对比玩家与对手的组合数和 EV', descEn: 'Compare combo counts and EV between you and your opponent.' },
  { key: 'showHandInfo', label: '显示手牌信息', labelEn: 'Show hand information', desc: '展示当前手牌成牌/听牌分类及阻断效应', descEn: 'Show made hands, draws, and blocker effects.' },
  { key: 'showOverallFreq', label: '显示总体频率', labelEn: 'Show overall frequencies', desc: '展示整体范围各行动的聚合频率比例', descEn: 'Show action frequencies across the full range.' },
  { key: 'showHeroStrategy', label: '显示玩家策略', labelEn: 'Show hero strategy', desc: '在策略页签展示当前节点的 13×13 GTO 策略矩阵', descEn: 'Show the current 13 × 13 GTO matrix in the Strategy tab.' },
  { key: 'showHandTypeStrategy', label: '展示手牌类型策略', labelEn: 'Show made-hand strategy', desc: '按顶对/超对/两对等成牌类别分解行动频率', descEn: 'Break down action frequencies by made hands such as top pair, overpairs, and two pair.' },
  { key: 'showDrawTypeStrategy', label: '显示听牌分类的策略', labelEn: 'Show draw strategy', desc: '按同花听牌/双头顺等听牌类别分解频率', descEn: 'Break down frequencies by draws such as flush draws and open-ended straight draws.' },
]

export const GRADE_META: Record<GradeKind, { label: string; colorVar: string; textHex: string }> = {
  best: { label: '最佳移动', colorVar: 'var(--app-clr-best_move)', textHex: '#82ded1' },
  correct: { label: '正确', colorVar: 'var(--app-clr-correct_move)', textHex: '#77be7e' },
  inaccuracy: { label: '不准确', colorVar: 'var(--app-clr-inaccuracy)', textHex: '#fff176' },
  mistake: { label: '错误', colorVar: 'var(--app-clr-mistake)', textHex: '#ee5b5b' },
  blunder: { label: '巨大错误', colorVar: 'var(--app-clr-blunder)', textHex: '#e72341' },
}

export const POT_TYPE_CARDS: ReadonlyArray<{ key: PotTypeKey; label: string; short: string }> = [
  { key: 'SRP', label: '单次加注底池 (SRP)', short: 'SRP' },
  { key: '3bet', label: '3bet', short: '3bet' },
  { key: '4bet', label: '4bet', short: '4bet' },
  { key: '5bet', label: '5bet', short: '5bet' },
  { key: 'iso', label: '隔离 (iso)', short: 'iso' },
  { key: 'limp', label: '溜入 (limp)', short: 'limp' },
]

export interface TrainerUrlInit {
  patch: Partial<TrainerSettings>
  boardStr: string
  heroCardsStr: string
  drillId: string | null
  autoStart: boolean
  openSettingsModal: boolean
}

export function parseTrainerUrlParams(search: string): TrainerUrlInit {
  const q = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search)
  const patch: Partial<TrainerSettings> = {}

  const gametype = q.get('gametype')
  if (gametype) patch.gametype = gametype

  const depth = q.get('depth')
  if (depth) patch.depth = depth

  const startSpot = q.get('fh_start_spot')
  if (startSpot === 'custom_spot') patch.startSpot = 'custom'
  else if (startSpot === 'preflop') patch.startSpot = 'preflop'
  else if (startSpot === 'flop') patch.startSpot = 'flop'

  const preflopActions = q.get('preflop_actions') ?? ''
  const flopActions = q.get('flop_actions') ?? ''
  const turnActions = q.get('turn_actions') ?? ''
  const riverActions = q.get('river_actions') ?? ''
  if (preflopActions) patch.customPreflopActions = preflopActions
  if (flopActions) patch.customFlopActions = flopActions
  if (turnActions) patch.customTurnActions = turnActions
  if (riverActions) patch.customRiverActions = riverActions

  const boardRaw = (q.get('board') ?? q.get('board_tmp') ?? '').replace(/\s+/g, '')
  const boardCards: [string, string, string, string, string] = ['', '', '', '', '']
  for (let i = 0; i < 5 && i * 2 + 1 < boardRaw.length; i++) {
    boardCards[i] = boardRaw.slice(i * 2, i * 2 + 2)
  }
  if (boardRaw.length >= 6) {
    patch.specificBoard = boardCards
    patch.street = boardRaw.length >= 10 ? 'river' : boardRaw.length >= 8 ? 'turn' : 'flop'
    if (!patch.startSpot) patch.startSpot = 'flop'
  } else if ((q.has('preflop_actions') || startSpot === 'preflop') && !boardRaw) {
    if (patch.startSpot !== 'custom') patch.startSpot = 'preflop'
  }

  const hasActionLine = ['preflop_actions', 'flop_actions', 'turn_actions', 'river_actions'].some((key) => q.has(key))
  if (boardRaw && (hasActionLine || q.has('history_spot'))) patch.startSpot = 'custom'
  if (hasActionLine || q.has('history_spot')) {
    const actionLine = boardRaw ? [flopActions, turnActions, riverActions].join('-') : preflopActions
    const history = Number(q.get('history_spot') ?? -1)
    patch.customHistorySpot = Number.isSafeInteger(history) && history >= 0
      ? history
      : actionLine.split('-').filter(Boolean).length
  }
  if (patch.startSpot === 'custom' && depth && Number(depth) > 0 && Number.isFinite(Number(depth))) {
    patch.customStackBb = Number(depth)
  }

  const tables = Number(q.get('fh_trainer_tables'))
  if (tables === 1 || tables === 2 || tables === 3 || tables === 4) patch.tablesCount = tables

  const mode = q.get('fh_trainer_mode')
  if (mode === 'stop_end_of_hand') patch.gameMode = 'full_hand'
  else if (mode === 'stop_end_of_street') patch.gameMode = 'street'
  else if (mode === 'single_spot') patch.gameMode = 'spot'

  const groups = q.get('fh_groups')
  const positions = groups?.match(/^([A-Z]+)_vs_([A-Z]+)$/)
  if (groups && !positions && q.get('fh_groups_selection') === 'manual') {
    patch.handsMode = 'manual'
    patch.manualHands = groups
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
  }

  const potType = q.get('potType')
  if (potType === 'SRP' || potType === '3bet' || potType === '4bet' || potType === '5bet' || potType === 'iso' || potType === 'limp') {
    patch.preflopAction = potType
  } else if (preflopActions) {
    const rCount = (preflopActions.match(/R/g) ?? []).length
    if (rCount >= 4) patch.preflopAction = '5bet'
    else if (rCount === 3) patch.preflopAction = '4bet'
    else if (rCount === 2) patch.preflopAction = '3bet'
    else if (rCount === 1) patch.preflopAction = 'SRP'
    else if (preflopActions.includes('C')) patch.preflopAction = 'limp'
  }

  const heroPos = q.get('heroPos') ?? q.get('hero_pos') ?? q.get('fh_hero_tmp') ?? positions?.[1]
  if (heroPos && (SEAT_POSITIONS as readonly string[]).includes(heroPos)) {
    patch.heroPos = heroPos as SeatPos
  }
  const villainPos = q.get('villainPos') ?? q.get('villain_pos') ?? positions?.[2]
  if (villainPos && (SEAT_POSITIONS as readonly string[]).includes(villainPos)) {
    patch.villainPos = villainPos as SeatPos
  }

  const dialogs = q.get('dialogs') ?? ''
  const openSettingsModal = dialogs.includes('trainer-advanced-filter-dialog')
  const drillId = q.get('drillId')
  const heroCardsStr = (q.get('hand_tmp') ?? q.get('holeCards') ?? '').replace(/\s+/g, '')
  const autoStart = Boolean(
    gametype || boardRaw || drillId || startSpot === 'custom_spot' || startSpot === 'preflop' || q.has('preflop_actions'),
  )

  return { patch, boardStr: boardRaw, heroCardsStr, drillId, autoStart, openSettingsModal }
}

export function buildSolutionsUrl(params: {
  gametype: string
  depth: string
  board?: string
  preflopActions?: string
  flopActions?: string
  turnActions?: string
  riverActions?: string
  historySpot?: number
}): string {
  const sp = new URLSearchParams()
  sp.set('gametype', params.gametype || 'Cash6mGeneral_6mNL50R50')
  sp.set('depth', params.depth || '100')
  sp.set('solution_type', 'library')
  if (params.board) sp.set('board', params.board.replace(/\s+/g, ''))
  if (params.preflopActions !== undefined) sp.set('preflop_actions', params.preflopActions)
  if (params.flopActions) sp.set('flop_actions', params.flopActions)
  if (params.turnActions) sp.set('turn_actions', params.turnActions)
  if (params.riverActions) sp.set('river_actions', params.riverActions)
  sp.set('history_spot', String(params.historySpot ?? 0))
  sp.set('strategy_view', 'strategy')
  return `${routes.study.strategy.href()}?${sp.toString()}`
}

export function recordedStudyHref(value?: string): string | undefined {
  if (!value?.startsWith('/study/')) return
  const origin = 'https://riverbench.invalid'
  const url = new URL(value, origin)
  if (url.origin === origin && url.pathname.startsWith('/study/')) return url.pathname + url.search + url.hash
}
