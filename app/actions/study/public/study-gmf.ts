import type { GameModeItem } from './study-types.ts'

export const DEFAULT_GAME_MODES: GameModeItem[] = [
  { id: 'Cash6mGeneral_6mNL25R25', variant: 'nlholdem', format: 'Cash', gameType: 'regular', players: 6, stackBb: 30, treeStyle: 'General', stakes: 'NL25', openSize: '2.5x', cashDrop: 'none', name: 'Cash • 6Max • NL25 • 允许冷跟 2.5x', isDefault: true, nodeCount: 420, spotCount: 49 },
  { id: 'Cash6mGeneral_6mNL50R50', variant: 'nlholdem', format: 'Cash', gameType: 'regular', players: 6, stackBb: 100, treeStyle: 'General', stakes: 'NL50', openSize: '2.5x', cashDrop: 'none', name: 'Cash • 6Max • NL50 • 允许冷跟 2.5x', isDefault: true, nodeCount: 680, spotCount: 85 },
  { id: 'Cash6mGeneral_6mNL100R100', variant: 'nlholdem', format: 'Cash', gameType: 'regular', players: 6, stackBb: 100, treeStyle: 'General', stakes: 'NL100', openSize: '2.5x', cashDrop: 'none', name: 'Cash • 6Max • NL100 • 允许冷跟 2.5x', isDefault: false, nodeCount: 320, spotCount: 85 },
  { id: 'Cash6mGeneral_6mNL500R500', variant: 'nlholdem', format: 'Cash', gameType: 'regular', players: 6, stackBb: 100, treeStyle: 'General', stakes: 'NL500', openSize: '2.5x', cashDrop: 'none', name: 'Cash • 6Max • NL500 • 允许冷跟 2.5x', isDefault: false, nodeCount: 240, spotCount: 49 },
  { id: 'Cash6mSimple_6mNL50R50', variant: 'nlholdem', format: 'Cash', gameType: 'regular', players: 6, stackBb: 100, treeStyle: 'Simple', stakes: 'NL50', openSize: '2.5x', cashDrop: 'none', name: 'Cash • 6Max • NL50 • 无冷跟', isDefault: false, nodeCount: 160, spotCount: 25 },
  { id: 'Cash6mResearch_6mNL500R500', variant: 'nlholdem', format: 'Cash', gameType: 'regular', players: 6, stackBb: 100, treeStyle: 'Research', stakes: 'NL500', openSize: '2.5x', cashDrop: 'none', name: 'Cash • 6Max • NL500 • 研究树 Research', isDefault: false, nodeCount: 180, spotCount: 25 },
  { id: 'Cash4mGeneral_4mNL50R50', variant: 'nlholdem', format: 'Cash', gameType: 'regular', players: 4, stackBb: 100, treeStyle: 'General', stakes: 'NL50', openSize: '2.5x', cashDrop: 'none', name: 'Cash • 4Max • NL50 • 允许冷跟 2.5x', isDefault: false, nodeCount: 240, spotCount: 85 },
  { id: 'Cash4mGeneral_4mNL100R100', variant: 'nlholdem', format: 'Cash', gameType: 'regular', players: 4, stackBb: 100, treeStyle: 'General', stakes: 'NL100', openSize: '2.5x', cashDrop: 'none', name: 'Cash • 4Max • NL100 • 允许冷跟 2.5x', isDefault: false, nodeCount: 180, spotCount: 85 },
  { id: 'CashHuGeneral_HuNL100R100', variant: 'nlholdem', format: 'Cash', gameType: 'regular', players: 2, stackBb: 100, treeStyle: 'General', stakes: 'NL100', openSize: '2.5x', cashDrop: 'none', name: 'Cash • HU • NL100 • 常规', isDefault: false, nodeCount: 120, spotCount: 25 },
  { id: 'Cash9mAnte_9mNL100R100', variant: 'nlholdem', format: 'Cash', gameType: 'ante', players: 9, stackBb: 100, treeStyle: 'General', stakes: 'NL100', openSize: '2.25x', cashDrop: 'none', name: 'Cash • 9Max Ante • NL100', isDefault: false, nodeCount: 100, spotCount: 25 },
  { id: 'Cash6mStraddleAnte_6mNL100', variant: 'nlholdem', format: 'Cash', gameType: 'straddle_ante', players: 6, stackBb: 100, treeStyle: 'General', stakes: 'NL100', openSize: '4x', cashDrop: 'none', name: 'Cash • 6Max Straddle+Ante • NL100', isDefault: false, nodeCount: 140, spotCount: 25 },
  { id: 'Mtt8mClassic_Ante40', variant: 'nlholdem', format: 'Mtt', gameType: 'ante', players: 8, stackBb: 40, treeStyle: 'General', stakes: 'cEV', openSize: '2.1x', cashDrop: 'none', name: 'MTT • 8Max Classic • 40bb', isDefault: false, nodeCount: 180, spotCount: 25 },
  { id: 'Mtt8mClassic_Regular25', variant: 'nlholdem', format: 'Mtt', gameType: 'regular', players: 8, stackBb: 25, treeStyle: 'General', stakes: 'cEV', openSize: '2.1x', cashDrop: 'none', name: 'MTT • 8Max Classic • 25bb', isDefault: false, nodeCount: 140, spotCount: 25 },
  { id: 'Mtt8mAnte_60bb', variant: 'nlholdem', format: 'Mtt', gameType: 'ante', players: 8, stackBb: 60, treeStyle: 'Research', stakes: 'cEV', openSize: '2.1x', cashDrop: 'none', name: 'MTT • 8Max Ante • 60bb', isDefault: false, nodeCount: 160, spotCount: 25 },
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
