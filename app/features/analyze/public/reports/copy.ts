import type { GtoReportMetricRow } from '../../../../data/public/hand-history-types.ts'
import type { LocaleCode } from '../../../../ui/public/i18n/i18n.ts'

const zh = {
  stage: '阶段',
  vsGto: '对比 GTO',
  higher: '更高',
  lower: '更低',
  values: '数值视图',
  format: '赛制',
  formatFilter: '报告格式筛选',
  heroAverage: 'Hero 均值',
  benchmark: 'GTO 基准',
  deviation: '偏差',
  opportunities: '机会样本数',
  sample: (count: number) => `（共 ${count} 次机会样本）`,
  noSample: '无样本',
  noBenchmark: '无对应赛制基准',
  library: '预计算 GTO 库实算',
  reference: '理论参考基准',
}

const en: typeof zh = {
  stage: 'Street',
  vsGto: 'Compared with GTO',
  higher: 'Higher',
  lower: 'Lower',
  values: 'Values',
  format: 'Format',
  formatFilter: 'Filter reports by format',
  heroAverage: 'Hero average',
  benchmark: 'GTO benchmark',
  deviation: 'Deviation',
  opportunities: 'Sampled opportunities',
  sample: (count) => `(${count} sampled opportunities)`,
  noSample: 'No sample',
  noBenchmark: 'No benchmark for this format',
  library: 'Precomputed GTO library',
  reference: 'Theoretical reference',
}

export function analyzeReportCopy(locale: LocaleCode) {
  return locale === 'zh' ? zh : en
}

type MetricCopy = { label?: string; definition?: string; proTip?: string; articleTitle?: string }

const zhMetrics: Record<string, MetricCopy> = {
  VPIP: {
    definition: '翻牌前自愿投入底池的频率，不含大盲免费过牌与无人入池时的自动赢池。',
    articleTitle: '翻前范围结构',
  },
  PFR: {
    definition: '翻牌前主动加注进入底池的频率，包含开池、隔离加注、3-Bet 和 4-Bet。',
    articleTitle: '掌握翻前范围',
  },
  VPIP_TO_PFR: { articleTitle: '何时适合跛入' },
  RFI: {
    definition: '无人入池时 Hero 率先开池加注的频率。',
    articleTitle: '率先开池范围图解',
  },
  LIMP: {
    label: '跛入',
    proTip: '6 人现金桌在 BTN 之前通常不采用跛入策略。SB 对抗 BB 时，尤其在 20–40 BB 筹码深度，可以构建跛入范围。',
    articleTitle: '小盲跛入策略',
  },
  SQUEEZE: {
    label: '挤压加注',
    definition: '前方已有开池者和至少一名跟注者时，翻前再加注的频率。',
    proTip: '用 Axs、Kxs 或高张组合的阻断作用压迫前方较宽的跟注范围，跟注人数越多，通常需要更大的加注尺度。',
    articleTitle: '翻前挤压加注',
  },
  THREE_BET: { articleTitle: '线性与极化 3-Bet' },
  FOUR_BET: { articleTitle: '现金桌 4-Bet 策略' },
  FIVE_BET: { articleTitle: '5-Bet 全下范围' },
  FLOP_CBET: {
    label: '翻牌持续下注',
    definition: '翻前最后加注方在翻牌圈有机会率先下注时实际下注的频率。',
    articleTitle: '翻牌持续下注理论',
  },
  TURN_CBET: {
    label: '转牌持续下注',
    definition: '翻牌已持续下注，转牌有机会率先下注时继续下注的频率。',
    proTip: '转牌高张或花顺听牌完成会改变双方坚果优势。依据变化调整过牌保护与极化超池下注的分配。',
    articleTitle: '转牌持续下注与超池下注',
  },
  RIVER_CBET: {
    label: '河牌进攻频率',
    proTip: '河牌优先用阻断对手价值跟注范围、且本身缺少摊牌价值的组合诈唬。',
    articleTitle: '如何选择河牌诈唬组合',
  },
}

const enMetrics: Record<string, MetricCopy> = {
  VPIP: {
    definition: 'How often a player voluntarily puts money into the pot preflop. Free checks and walks in the big blind are excluded.',
    proTip: 'If VPIP is too high, look for hands to fold preflop. If it is too low, look for hands to continue with. Practice preflop ranges by position.',
  },
  PFR: {
    definition: 'How often a player raises preflop, including opening, isolating a limper, 3-betting, and 4-betting.',
    proTip: 'A smaller gap between VPIP and PFR usually means fewer passive preflop calls. Flat calls and limps can make sense on the button or with favorable multiway odds.',
  },
  VPIP_TO_PFR: {
    definition: 'Preflop raises as a share of voluntary pot entries, showing whether a player tends to raise or call.',
    proTip: 'Early and middle positions often enter with a raise at least 95% of the time. The big blind can raise less often because it already has 1 BB in the pot.',
  },
  RFI: {
    definition: 'How often Hero opens with a raise when everyone before them has folded.',
    proTip: 'Compare opening ranges at different stack depths and rake structures. BTN and CO can pressure the blinds with frequent opens.',
  },
  LIMP: {
    label: 'Limp',
    definition: 'How often a player calls the big blind in an unraised pot. This occurs most often from the small blind with a short stack or heads-up.',
    proTip: 'In six-max cash games, limping is uncommon before the button. Consider a structured limping range in SB versus BB, especially at 20–40 BB.',
  },
  SQUEEZE: {
    label: 'Squeeze',
    definition: 'How often a player reraises preflop after an opening raise and one or more calls.',
    proTip: 'Use blockers such as suited aces, suited kings, and Broadway hands against wide calling ranges. Consider increasing your size when there are more callers.',
  },
  THREE_BET: {
    definition: 'How often a player reraises a single preflop opener.',
    proTip: 'Compare linear 3-betting, such as SB against an in-position player, with polarized 3-betting, such as BB against CO or BTN.',
  },
  FOUR_BET: {
    definition: 'How often a player responds to a preflop 3-bet with a 4-bet.',
    proTip: 'See how often high-card blockers such as A5s, AQo, and KQs bluff at different 4-bet sizes.',
  },
  FIVE_BET: {
    definition: 'How often a player reraises or shoves after facing a 4-bet.',
    proTip: 'At 100 BB, QQ+ and AK form a core value range that can be balanced with some A5s and A4s.',
  },
  FLOP_CBET: {
    definition: 'How often the last preflop raiser bets the flop when no one has bet yet.',
    proTip: 'Adjust sizing for high cards and board connectivity. A dry board often supports frequent one-third-pot bets. Wetter boards can favor larger, polarized bets.',
  },
  TURN_CBET: {
    definition: 'How often the flop continuation bettor bets again when no one has bet the turn.',
    proTip: 'Overcards and completed draws can shift the nut advantage. Rebalance protected checks and polarized overbets as the board changes.',
  },
  RIVER_CBET: {
    definition: 'How often a player bets or raises when given an opportunity to act on the river.',
    proTip: 'Prefer bluffs with little showdown value that block the opponent’s value-calling range.',
  },
}

const zhBenchmarks: readonly (readonly [string, string])[] = [
  ['6-Max Cash', '6 人现金桌'], ['8-Max MTT (含前注)', '8 人 MTT（含前注）'],
  ['2-Max Heads-Up (单挑)', '单挑'], ['3-Max Spin & Go', '3 人 Spin & Go'],
]

const enBenchmarks: readonly (readonly [string, string])[] = [
  ['8-Max MTT (含前注)', '8-max MTT (with antes)'], ['2-Max Heads-Up (单挑)', 'Heads-up'],
  ['GTO 参考基准', 'GTO reference'], ['预计算 GTO 库实算', 'precomputed GTO library'],
  ['理论参考基准', 'theoretical reference'], ['预计算 GTO 库与理论参考混合', 'mixed library and theoretical reference'],
  ['当前机会缺少可比基准', 'no comparable benchmark for these opportunities'],
  ['当前玩法、赛制或人数没有可比的 GTO 基准', 'No comparable GTO benchmark for this variant, format, or table size'],
  ['（', ' ('], ['）', ')'],
]

export function reportMetricText(metric: GtoReportMetricRow, locale: LocaleCode) {
  const copy = (locale === 'zh' ? zhMetrics : enMetrics)[metric.statKey]
  const benchmark = (locale === 'zh' ? zhBenchmarks : enBenchmarks).reduce(
    (label, [source, translated]) => label?.replaceAll(source, translated),
    metric.benchmarkLabel,
  )
  return {
    label: copy?.label ?? metric.label,
    definition: copy?.definition ?? metric.definition,
    proTip: copy?.proTip ?? metric.proTip,
    articleTitle: copy?.articleTitle ?? metric.articleTitle,
    benchmark,
  }
}
