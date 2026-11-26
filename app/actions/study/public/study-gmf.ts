import type { GameModeItem } from './study-types.ts'

export const DEFAULT_GAME_MODES: GameModeItem[] = [
  { id: 'Cash6mGeneral_6mNL25R25', variant: 'nlholdem', format: 'Cash', gameType: 'regular', players: 6, stackBb: 30, treeStyle: 'General', stakes: 'NL25', openSize: '2.5x', cashDrop: 'none', name: 'Cash • 6Max • NL25 • 允许冷跟 2.5x', isDefault: true, nodeCount: 420, spotCount: 49 },
  { id: 'Cash6mGeneral_6mNL50R50', variant: 'nlholdem', format: 'Cash', gameType: 'regular', players: 6, stackBb: 100, treeStyle: 'General', stakes: 'NL50', openSize: '2.5x', cashDrop: 'none', name: 'Cash • 6Max • NL50 • 允许冷跟 2.5x', isDefault: true, nodeCount: 680, spotCount: 85 },
  { id: 'Cash6mGeneral_6mNL500R500', variant: 'nlholdem', format: 'Cash', gameType: 'regular', players: 6, stackBb: 100, treeStyle: 'General', stakes: 'NL500', openSize: '2.5x', cashDrop: 'none', name: 'Cash • 6Max • NL500 • 允许冷跟 2.5x', isDefault: false, nodeCount: 240, spotCount: 49 },
  { id: 'Cash6mSimple_6mNL50R50', variant: 'nlholdem', format: 'Cash', gameType: 'regular', players: 6, stackBb: 100, treeStyle: 'Simple', stakes: 'NL50', openSize: '2.5x', cashDrop: 'none', name: 'Cash • 6Max • NL50 • 无冷跟', isDefault: false, nodeCount: 160, spotCount: 25 },
  { id: 'Cash4mGeneral_4mNL50R50', variant: 'nlholdem', format: 'Cash', gameType: 'regular', players: 4, stackBb: 100, treeStyle: 'General', stakes: 'NL50', openSize: '2.5x', cashDrop: 'none', name: 'Cash • 4Max • NL50 • 允许冷跟 2.5x', isDefault: false, nodeCount: 240, spotCount: 85 },
  { id: 'Cash4mGeneral_4mNL100R100', variant: 'nlholdem', format: 'Cash', gameType: 'regular', players: 4, stackBb: 100, treeStyle: 'General', stakes: 'NL100', openSize: '2.5x', cashDrop: 'none', name: 'Cash • 4Max • NL100 • 允许冷跟 2.5x', isDefault: false, nodeCount: 180, spotCount: 85 },
  { id: 'CashHuGeneral_HuNL100R100', variant: 'nlholdem', format: 'Cash', gameType: 'regular', players: 2, stackBb: 100, treeStyle: 'General', stakes: 'NL100', openSize: '2.5x', cashDrop: 'none', name: 'Cash • HU • NL100 • 常规', isDefault: false, nodeCount: 120, spotCount: 25 },
  { id: 'Cash9mAnte_9mNL100R100', variant: 'nlholdem', format: 'Cash', gameType: 'ante', players: 9, stackBb: 100, treeStyle: 'General', stakes: 'NL100', openSize: '2.25x', cashDrop: 'none', name: 'Cash • 9Max Ante • NL100', isDefault: false, nodeCount: 100, spotCount: 25 },
  { id: 'Mtt8mClassic_Ante40', variant: 'nlholdem', format: 'Mtt', gameType: 'ante', players: 8, stackBb: 40, treeStyle: 'General', stakes: 'cEV', openSize: '2.1x', cashDrop: 'none', name: 'MTT • 8Max Classic • 40bb', isDefault: false, nodeCount: 180, spotCount: 25 },
  { id: 'Mtt8mPko_Pko40', variant: 'nlholdem', format: 'Mtt', gameType: 'pko', players: 8, stackBb: 40, treeStyle: 'General', stakes: 'cEV', openSize: '2.1x', cashDrop: 'none', name: 'MTT • 8Max PKO • 40bb', isDefault: false, nodeCount: 120, spotCount: 25 },
  { id: 'Spins3mGeneral_NoLimp', variant: 'nlholdem', format: 'Spins', gameType: 'regular', players: 3, stackBb: 20, treeStyle: 'General', stakes: 'cEV', openSize: '2x', cashDrop: 'none', name: 'Spin & Go • 3Max • No Limp', isDefault: false, nodeCount: 120, spotCount: 25 },
  { id: 'HuSngGeneral_Hu20', variant: 'nlholdem', format: 'HuSng', gameType: 'regular', players: 2, stackBb: 20, treeStyle: 'General', stakes: 'cEV', openSize: '2x', cashDrop: 'none', name: 'HU SnG • 2Max • 20bb', isDefault: false, nodeCount: 100, spotCount: 25 },
  { id: 'PLO4Cash6m500zSimpleAI', variant: 'plo4', format: 'Cash', gameType: 'regular', players: 6, stackBb: 100, treeStyle: 'SingleSize', stakes: 'NL500', openSize: 'GTO', cashDrop: 'none', name: 'PLO4 • 6Max • 500z SimpleAI', isDefault: false, nodeCount: 80, spotCount: 25 },
  { id: 'PLO5Cash6m500zSimpleAI', variant: 'plo5', format: 'Cash', gameType: 'regular', players: 6, stackBb: 100, treeStyle: 'SingleSize', stakes: 'NL500', openSize: 'GTO', cashDrop: 'none', name: 'PLO5 • 6Max • 500z SimpleAI', isDefault: false, nodeCount: 80, spotCount: 25 },
]

export const GMF_FORMATS = [
  { value: 'Cash', label: 'Cash', color: 'var(--clr-cash)' },
  { value: 'Mtt', label: 'Mtt', color: 'var(--clr-mtt)' },
  { value: 'Spins', label: 'Spin & Go', color: 'var(--clr-spins)' },
  { value: 'HuSng', label: 'Hu SnG', color: 'var(--clr-husng)' },
] as const

export const GMF_CASH_TYPES = [
  { value: 'all', label: '全部' },
  { value: 'regular', label: '经典' },
  { value: 'short', label: 'Short' },
  { value: 'ante', label: 'Ante' },
  { value: 'straddle', label: '强抓' },
  { value: 'straddle_ante', label: '强抓+前注' },
  { value: 'double_straddle', label: '双强抓' },
  { value: 'mississippi', label: 'MississippiStraddle' },
] as const

export const GMF_MTT_TYPES = [
  { value: 'all', label: '全部' },
  { value: 'ante', label: '带Ante' },
  { value: 'regular', label: '经典' },
  { value: 'pko', label: 'PKO' },
] as const

export const GMF_PLAYERS = [
  { value: 'all', label: '随机的' },
  { value: 2, label: '单挑' },
  { value: 3, label: '3Max' },
  { value: 4, label: '4Max' },
  { value: 6, label: '6Max' },
  { value: 8, label: '8Max' },
  { value: 9, label: '9max' },
] as const

export const GMF_CASH_STACKS = [300, 200, 150, 125, 100, 90, 80, 70, 60, 50, 40, 30, 20] as const
export const GMF_MTT_STACKS = [72, 60, 40, 25, 20, 15, 10, 5, 1] as const

export const GMF_PREFLOP_STYLES = [
  { value: 'all', label: '随机的' },
  { value: 'Simple', label: '无冷跟' },
  { value: 'General', label: '允许冷跟' },
  { value: 'Research', label: '研究' },
] as const

export const GMF_STAKES = [
  'all', 'cEV', 'NL10', 'NL25', 'NL50', 'NL100', 'NL200', 'NL500', 'NL1k', 'NL2k', 'NL5k', 'NL10k', 'GG NL500',
] as const

export const GMF_OPEN_SIZES = ['all', 'GTO', '2x', '2.1x', '2.25x', '2.5x', '3x'] as const
export const GMF_CASH_DROPS = [
  { value: 'all', label: '随机的' },
  { value: 'none', label: '无' },
  { value: '10bb', label: '10bb' },
  { value: '20bb', label: '20bb' },
] as const

export interface StudyPlanLesson {
  step: number
  title: string
  module: string
  duration: string
  kind: 'Video' | 'Article' | 'Drill' | 'Study'
  studyQuery?: string
  summary: string
}

export interface StudyPlanItem {
  slug: string
  format: 'CASH' | 'MTT' | 'SPIN & GO'
  title: string
  sub: string
  steps: number
  tier: 'Free' | 'Premium'
  img: string
  audience: string
  lessons: StudyPlanLesson[]
}

export const STUDY_PLANS: StudyPlanItem[] = [
  {
    slug: 'cash_range_practice',
    format: 'CASH',
    title: '现金桌范围练习',
    sub: '通过本地策略矩阵与训练器练习现金桌范围。',
    steps: 2,
    tier: '本地',
    img: '/svg/icon-study.svg',
    audience: 'Low-stakes 6Max Cash (NL10 - NL100)',
    lessons: [
  { step: 1, title: '阅读翻前范围矩阵', module: '策略', duration: '', kind: 'Study', summary: '比较翻前不同位置的合法动作。' },
  { step: 2, title: '复习一个已解算节点', module: '练习', duration: '', kind: 'Drill', summary: '从策略页打开本地训练，记录答错的手牌。' },
],
  },
  {
    slug: 'mtt_fundamentals',
    format: 'MTT',
    title: 'MTT Fundamentals',
    sub: 'Low to Mid stakes MTT roadmap covering ante open sizing, stack depth transitions (15bb-72bb+), and final table ICM pressure.',
    steps: 30,
    tier: 'Premium',
    img: '/svg/art/plan-mtt-fundamentals.svg',
    audience: 'Multi-Table Tournament Players (15bb - 72bb+)',
    lessons: [
      { step: 1, title: 'Ante Economics: Why 8Max MTT Calls Wider', module: 'Module 1 · Tournament Chip EV', duration: '14 min', kind: 'Study', studyQuery: 'gametype=Mtt8mClassic_Ante40&depth=40&history_spot=0&strategy_view=strategy', summary: 'Dead money from antes compresses fold thresholds and reshapes BB defense frequencies.' },
      { step: 2, title: '40bb Deep vs 20bb Re-Jam Thresholds', module: 'Module 1 · Tournament Chip EV', duration: '17 min', kind: 'Study', studyQuery: 'gametype=Mtt8mClassic_Ante40&depth=25&preflop_actions=F-F-R2.5&history_spot=3&strategy_view=strategy', summary: 'Comparing flat-call vs 3-bet shove EV with suited broadways and pocket pairs.' },
      { step: 3, title: 'Flop C-Betting at 40bb in Ante Pots', module: 'Module 2 · Postflop Stack Preservation', duration: '19 min', kind: 'Drill', studyQuery: 'gametype=Mtt8mClassic_Ante40&depth=40&board=AsKd7c&preflop_actions=F-F-F-R2.1-F-C&history_spot=1&strategy_view=strategy', summary: 'How shallower SPR reduces multi-street bluff sizing while raising top-pair value thresholds.' },
      { step: 4, title: 'Bubble & Final Table Risk Premium', module: 'Module 3 · ICM & Endgame', duration: '22 min', kind: 'Video', summary: 'Quantifying bubble factor and adjusting calling ranges against big-stack aggression.' },
    ],
  },
  {
    slug: 'pko_study_plan',
    format: 'MTT',
    title: 'PKO Study Plan',
    sub: 'Free 10-step progressive knockout curriculum covering bounty value conversions, covering-stack aggression, and postflop adjustments.',
    steps: 10,
    tier: 'Free',
    img: '/svg/art/plan-pko-bounty.svg',
    audience: 'Progressive Knockout (PKO) MTT Grinders',
    lessons: [
      { step: 1, title: 'Converting Bounties into Starting-Stack BB', module: 'Core PKO Math', duration: '10 min', kind: 'Article', studyQuery: 'gametype=Mtt8mPko_Pko40&depth=40&history_spot=0&strategy_view=strategy', summary: 'Why a 1x starting bounty typically adds ~25-33% of a starting stack to pot equity.' },
      { step: 2, title: 'Calling All-ins When Covering a Short Stack', module: 'Core PKO Math', duration: '13 min', kind: 'Study', studyQuery: 'gametype=Mtt8mPko_Pko40&depth=40&preflop_actions=F-F-F-R2.5-F&history_spot=5&strategy_view=strategy', summary: 'Broadening bluff-catchers and dominated suited aces when a bounty prize is on the line.' },
      { step: 3, title: 'Postflop Value Betting vs Covered Opponents', module: 'PKO Postflop', duration: '15 min', kind: 'Drill', studyQuery: 'gametype=Mtt8mPko_Pko40&depth=40&board=AsKd7c&preflop_actions=F-F-F-R2.1-F-C&history_spot=1&strategy_view=strategy', summary: 'How reduced fold equity changes thin value sizing and check-raising incentives.' },
    ],
  },
  {
    slug: 'spin_and_go_study_plan',
    format: 'SPIN & GO',
    title: 'Spin & Go Study Plan',
    sub: 'High-variance 3-way & heads-up preflop tactics, short-stack c-betting, and Nash equilibrium push/fold mastery across 23 steps.',
    steps: 23,
    tier: 'Premium',
    img: '/svg/art/plan-spin-and-go.svg',
    audience: '3-Max Spin & Go & Hyper-Turbo Sit & Go',
    lessons: [
      { step: 1, title: '3-Max BTN Opening & SB Limp-Raise Trees', module: '3-Max Preflop', duration: '11 min', kind: 'Study', studyQuery: 'gametype=Spins3mGeneral_NoLimp&depth=20&history_spot=0&strategy_view=strategy', summary: 'Balancing min-raises, open-limps, and trap hands at 20bb effective.' },
      { step: 2, title: 'Heads-Up 15bb-20bb Postflop Survival', module: 'Heads-Up Postflop', duration: '16 min', kind: 'Drill', studyQuery: 'gametype=Spins3mGeneral_NoLimp&depth=20&board=AsKd7c&preflop_actions=R2-F-C&history_spot=1&strategy_view=strategy', summary: 'Defending wide ranges with bottom pair, backdoors, and high-card equity at low SPR.' },
      { step: 3, title: 'Short-Stack Turn Jamming & Bluff Selection', module: 'Heads-Up Postflop', duration: '14 min', kind: 'Video', summary: 'Choosing optimal combo draws and blocked hands for geometric turn shoves.' },
    ],
  },
]

export function getStudyPlanBySlug(slug: string): StudyPlanItem {
  return STUDY_PLANS.find((p) => p.slug === slug) ?? STUDY_PLANS[0]!
}

export interface CoachingSessionItem {
  id: string
  num: number
  title: string
  date: string
  coach: string
  format: 'Cash' | 'MTT' | 'Spin & Go' | '理论'
  duration: string
  img: string
  summary: string
  keyTakeaways: string[]
}

export const COACHING_SESSIONS: CoachingSessionItem[] = [
  { id: 'local-range-review', num: 1, title: '复盘一个本地范围', date: '', coach: 'RiverBench', format: 'Cash', duration: '', img: '/svg/icon-study.svg', summary: '在策略页选择一个已解算节点，再用训练器练习该节点。', keyTakeaways: ['从一个已解算节点开始，核对合法动作及各自频率。'] },
]

export const UPCOMING_COACHINGS: { date: string; format: string; coach: string; title: string; desc: string }[] = []

export const WEEKLY_PRACTICE_ARCHIVE = [
  { week: '每周练习', title: '从按钮位练习首次行动', context: '选择常规现金桌，在按钮位查看一次翻前首次行动。', deepDive: '比较不同起手牌的动作频率，并记录需要复习的组合。', img: '/svg/icon-study.svg', studyQuery: 'gametype=Cash6mGeneral_6mNL25R25&depth=30&preflop_actions=F-F-F&history_spot=3&strategy_view=strategy', timeLeft: '' },
]

export interface PloBucketRow {
  bucket: string
  category: string
  combos: string
  checkOrFold: number
  callOrBet33: number
  raiseOrBet75: number
  ev: string
  eq: string
}

export const PLO_BUCKETS: Record<'plo4' | 'plo5', PloBucketRow[]> = {
  plo4: [
    { bucket: 'AAxx (Double Suited)', category: 'Premium Aces', combos: '1,080', checkOrFold: 4, callOrBet33: 32, raiseOrBet75: 64, ev: '+8.42', eq: '64.5%' },
    { bucket: 'KKxx (DS / Rundown)', category: 'High Pairs', combos: '2,420', checkOrFold: 14, callOrBet33: 48, raiseOrBet75: 38, ev: '+4.85', eq: '56.1%' },
    { bucket: 'AKQJ / QJT9 (DS)', category: 'Broadway Rundowns', combos: '6,840', checkOrFold: 18, callOrBet33: 46, raiseOrBet75: 36, ev: '+3.90', eq: '54.8%' },
    { bucket: 'T987 / 9876 (DS)', category: 'Connected Rundowns', combos: '8,120', checkOrFold: 26, callOrBet33: 52, raiseOrBet75: 22, ev: '+2.34', eq: '51.2%' },
    { bucket: 'Axxx (Nut Flush Draw)', category: 'Single Suited Ax', combos: '18,400', checkOrFold: 48, callOrBet33: 40, raiseOrBet75: 12, ev: '+0.76', eq: '46.4%' },
    { bucket: 'Rainbow / Disconnected', category: 'Trash / Fold', combos: '42,900', checkOrFold: 89, callOrBet33: 9, raiseOrBet75: 2, ev: '-0.82', eq: '35.0%' },
  ],
  plo5: [
    { bucket: 'AAxxx (Triple/DS)', category: 'PLO5 Super Premium', combos: '9,450', checkOrFold: 2, callOrBet33: 24, raiseOrBet75: 74, ev: '+9.80', eq: '66.9%' },
    { bucket: 'KKQJT (Double Suited)', category: '5-Card Broadway Wrap', combos: '14,200', checkOrFold: 9, callOrBet33: 43, raiseOrBet75: 48, ev: '+5.65', eq: '58.4%' },
    { bucket: 'JT987 (Connected DS)', category: '20-Out Wrap Potential', combos: '22,600', checkOrFold: 16, callOrBet33: 54, raiseOrBet75: 30, ev: '+3.72', eq: '53.9%' },
    { bucket: 'Axxxx (Two-Tone Backdoors)', category: 'Nut Suit + Pair', combos: '48,100', checkOrFold: 41, callOrBet33: 45, raiseOrBet75: 14, ev: '+1.18', eq: '48.2%' },
    { bucket: 'Unconnected High Pairs', category: 'Low Connectivity', combos: '61,300', checkOrFold: 78, callOrBet33: 19, raiseOrBet75: 3, ev: '-0.44', eq: '39.6%' },
  ],
}
