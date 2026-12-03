import type { TrainerSettings } from './model.ts'
import type { SeatPos, PotTypeKey } from '../../types.ts'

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

export const POT_TYPE_CARDS: ReadonlyArray<{ key: PotTypeKey; label: string; short: string }> = [
  { key: 'SRP', label: '单次加注底池 (SRP)', short: 'SRP' },
  { key: '3bet', label: '3bet', short: '3bet' },
  { key: '4bet', label: '4bet', short: '4bet' },
  { key: '5bet', label: '5bet', short: '5bet' },
  { key: 'iso', label: '隔离 (iso)', short: 'iso' },
  { key: 'limp', label: '溜入 (limp)', short: 'limp' },
]
