import type { GtoGameMode } from '../../../../data/public/gto-library-types.ts'
import { NL25_LIMP_LABEL, NL25_LIMP_PROFILE, NL25_SB_COMPLETE_MODE } from '../../../../data/public/nl25-game-modes.ts'
import type { LocaleCode } from '../../../../ui/public/i18n/i18n.ts'
import { studyPloCopy } from '../omaha/copy.ts'

export const DEFAULT_GAME_MODES: GtoGameMode[] = [
  { id: NL25_LIMP_PROFILE, variant: 'nlholdem', format: 'Cash', gameType: 'regular', players: 6, stackBb: 30, treeStyle: 'General', stakes: 'NL25', openSize: '2.5x', cashDrop: 'none', name: NL25_LIMP_LABEL, isDefault: true, nodeCount: 0, spotCount: 0 },
  NL25_SB_COMPLETE_MODE,
  { id: 'Cash6mGeneral_6mNL50R50', variant: 'nlholdem', format: 'Cash', gameType: 'regular', players: 6, stackBb: 100, treeStyle: 'General', stakes: 'NL50', openSize: '2.5x', cashDrop: 'none', name: 'Cash • 6Max • NL50 • 允许冷跟 2.5x', isDefault: true, nodeCount: 0, spotCount: 0 },
  { id: 'Cash6mGeneral_6mNL100R100', variant: 'nlholdem', format: 'Cash', gameType: 'regular', players: 6, stackBb: 100, treeStyle: 'General', stakes: 'NL100', openSize: '2.5x', cashDrop: 'none', name: 'Cash • 6Max • NL100 • 允许冷跟 2.5x', isDefault: false, nodeCount: 0, spotCount: 0 },
  { id: 'Cash6mGeneral_6mNL500R500', variant: 'nlholdem', format: 'Cash', gameType: 'regular', players: 6, stackBb: 100, treeStyle: 'General', stakes: 'NL500', openSize: '2.5x', cashDrop: 'none', name: 'Cash • 6Max • NL500 • 允许冷跟 2.5x', isDefault: false, nodeCount: 0, spotCount: 0 },
  { id: 'Cash6mSimple_6mNL50R50', variant: 'nlholdem', format: 'Cash', gameType: 'regular', players: 6, stackBb: 100, treeStyle: 'Simple', stakes: 'NL50', openSize: '2.5x', cashDrop: 'none', name: 'Cash • 6Max • NL50 • 无冷跟', isDefault: false, nodeCount: 0, spotCount: 0 },
  { id: 'Cash6mResearch_6mNL500R500', variant: 'nlholdem', format: 'Cash', gameType: 'regular', players: 6, stackBb: 100, treeStyle: 'Research', stakes: 'NL500', openSize: '2.5x', cashDrop: 'none', name: 'Cash • 6Max • NL500 • 研究树 Research', isDefault: false, nodeCount: 0, spotCount: 0 },
  { id: 'Cash4mGeneral_4mNL50R50', variant: 'nlholdem', format: 'Cash', gameType: 'regular', players: 4, stackBb: 100, treeStyle: 'General', stakes: 'NL50', openSize: '2.5x', cashDrop: 'none', name: 'Cash • 4Max • NL50 • 允许冷跟 2.5x', isDefault: false, nodeCount: 0, spotCount: 0 },
  { id: 'Cash4mGeneral_4mNL100R100', variant: 'nlholdem', format: 'Cash', gameType: 'regular', players: 4, stackBb: 100, treeStyle: 'General', stakes: 'NL100', openSize: '2.5x', cashDrop: 'none', name: 'Cash • 4Max • NL100 • 允许冷跟 2.5x', isDefault: false, nodeCount: 0, spotCount: 0 },
  { id: 'CashHuGeneral_HuNL100R100', variant: 'nlholdem', format: 'Cash', gameType: 'regular', players: 2, stackBb: 100, treeStyle: 'General', stakes: 'NL100', openSize: '2.5x', cashDrop: 'none', name: 'Cash • HU • NL100 • 常规', isDefault: false, nodeCount: 0, spotCount: 0 },
  { id: 'Cash9mAnte_9mNL100R100', variant: 'nlholdem', format: 'Cash', gameType: 'ante', players: 9, stackBb: 100, treeStyle: 'General', stakes: 'NL100', openSize: '2.25x', cashDrop: 'none', name: 'Cash • 9Max Ante • NL100', isDefault: false, nodeCount: 0, spotCount: 0 },
  { id: 'Cash6mStraddleAnte_6mNL100', variant: 'nlholdem', format: 'Cash', gameType: 'straddle_ante', players: 6, stackBb: 100, treeStyle: 'General', stakes: 'NL100', openSize: '2.5x', cashDrop: 'none', name: 'Cash • 6Max Straddle+Ante • NL100', isDefault: false, nodeCount: 0, spotCount: 0 },
  { id: 'Mtt8mClassic_Ante40', variant: 'nlholdem', format: 'Mtt', gameType: 'ante', players: 8, stackBb: 40, treeStyle: 'General', stakes: 'cEV', openSize: '2.1x', cashDrop: 'none', name: 'MTT • 8Max Classic • 40bb', isDefault: false, nodeCount: 0, spotCount: 0 },
  { id: 'Mtt8mClassic_Regular25', variant: 'nlholdem', format: 'Mtt', gameType: 'regular', players: 8, stackBb: 25, treeStyle: 'General', stakes: 'cEV', openSize: '2.1x', cashDrop: 'none', name: 'MTT • 8Max Classic • 25bb', isDefault: false, nodeCount: 0, spotCount: 0 },
  { id: 'Mtt8mAnte_60bb', variant: 'nlholdem', format: 'Mtt', gameType: 'ante', players: 8, stackBb: 60, treeStyle: 'Research', stakes: 'cEV', openSize: '2.1x', cashDrop: 'none', name: 'MTT • 8Max Ante • 60bb', isDefault: false, nodeCount: 0, spotCount: 0 },
  { id: 'Mtt8mPko_Pko40', variant: 'nlholdem', format: 'Mtt', gameType: 'pko', players: 8, stackBb: 40, treeStyle: 'General', stakes: 'cEV', openSize: '2.1x', cashDrop: 'none', name: 'MTT • 8Max PKO • 40bb', isDefault: false, nodeCount: 0, spotCount: 0 },
  { id: 'Spins3mGeneral_NoLimp', variant: 'nlholdem', format: 'Spins', gameType: 'regular', players: 3, stackBb: 20, treeStyle: 'General', stakes: 'cEV', openSize: '2x', cashDrop: 'none', name: 'Spin & Go • 3Max • No Limp', isDefault: false, nodeCount: 0, spotCount: 0 },
  { id: 'HuSngGeneral_Hu20', variant: 'nlholdem', format: 'HuSng', gameType: 'regular', players: 2, stackBb: 20, treeStyle: 'General', stakes: 'cEV', openSize: '2x', cashDrop: 'none', name: 'HU SnG • 2Max • 20bb', isDefault: false, nodeCount: 0, spotCount: 0 },
  { id: 'PLO4Cash6m500zSimpleAI', variant: 'plo4', format: 'Cash', gameType: 'regular', players: 6, stackBb: 100, treeStyle: 'SingleSize', stakes: 'PLO500', openSize: '2.5x', cashDrop: 'none', name: 'PLO4 • 6Max • 500z SimpleAI', isDefault: false, nodeCount: 0, spotCount: 0 },
  { id: 'PLO5Cash6m500zSimpleAI', variant: 'plo5', format: 'Cash', gameType: 'regular', players: 6, stackBb: 100, treeStyle: 'SingleSize', stakes: 'PLO500', openSize: '2.5x', cashDrop: 'none', name: 'PLO5 • 6Max • 500z SimpleAI', isDefault: false, nodeCount: 0, spotCount: 0 },
]

export function withOfflineGameModes(offlineModes: readonly GtoGameMode[]): GtoGameMode[] {
  const modes = new Map(DEFAULT_GAME_MODES.map((mode) => [mode.id, mode]))
  for (const mode of offlineModes) modes.set(mode.id, mode)
  return [...modes.values()]
}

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
  { value: 'all', label: '全部' },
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
  { value: 'all', label: '全部' },
  { value: 'Simple', label: '无冷跟' },
  { value: 'General', label: '允许冷跟' },
  { value: 'Research', label: '研究' },
] as const

export const GMF_STAKES = [
  'all', 'cEV', 'NL10', 'NL25', 'NL50', 'NL100', 'NL200', 'NL500', 'PLO500', 'NL1k', 'NL2k', 'NL5k', 'NL10k', 'GG NL500',
] as const

export const GMF_OPEN_SIZES = ['all', 'GTO', '2x', '2.1x', '2.25x', '2.5x', '3x'] as const
export const GMF_CASH_DROPS = [
  { value: 'all', label: '全部' },
  { value: 'none', label: '无' },
  { value: '10bb', label: '10bb' },
  { value: '20bb', label: '20bb' },
] as const

export interface PloSolvedSpotPreset {
  id: string
  label: string
  street: 'preflop' | 'flop' | 'turn' | 'river'
  board: string
  preflopActions: string
  flopActions: string
  turnActions: string
  riverActions: string
  historySpot: number
}

export const PLO_SOLVED_SPOT_PRESETS: readonly PloSolvedSpotPreset[] = [
  { id: 'pre-utg', label: 'UTG RFI', street: 'preflop', board: '', preflopActions: '', flopActions: '', turnActions: '', riverActions: '', historySpot: 0 },
  { id: 'pre-btn', label: 'BTN RFI', street: 'preflop', board: '', preflopActions: 'F-F-F', flopActions: '', turnActions: '', riverActions: '', historySpot: 3 },
  { id: 'pre-bb', label: 'BB vs BTN', street: 'preflop', board: '', preflopActions: 'F-F-F-R2.5-F', flopActions: '', turnActions: '', riverActions: '', historySpot: 5 },
  { id: 'flop-ak7-oop', label: 'AsKd7c (OOP)', street: 'flop', board: 'AsKd7c', preflopActions: 'F-F-F-R2.5-F-C', flopActions: '', turnActions: '', riverActions: '', historySpot: 0 },
  { id: 'flop-ak7-ip', label: 'AsKd7c (IP vs X)', street: 'flop', board: 'AsKd7c', preflopActions: 'F-F-F-R2.5-F-C', flopActions: 'X', turnActions: '', riverActions: '', historySpot: 1 },
  { id: 'flop-t73-ip', label: 'Ts7h3s (IP vs X)', street: 'flop', board: 'Ts7h3s', preflopActions: 'F-F-F-R2.5-F-C', flopActions: 'X', turnActions: '', riverActions: '', historySpot: 1 },
  { id: 'flop-qj2-ip', label: 'QsJs2s (IP vs X)', street: 'flop', board: 'QsJs2s', preflopActions: 'F-F-F-R2.5-F-C', flopActions: 'X', turnActions: '', riverActions: '', historySpot: 1 },
  { id: 'turn-ak74-ip', label: 'AsKd7c4h (IP vs X)', street: 'turn', board: 'AsKd7c4h', preflopActions: 'F-F-F-R2.5-F-C', flopActions: 'X-B75-C', turnActions: 'X', riverActions: '', historySpot: 1 },
  { id: 'river-ak742-ip', label: 'AsKd7c4h2s (IP vs X)', street: 'river', board: 'AsKd7c4h2s', preflopActions: 'F-F-F-R2.5-F-C', flopActions: 'X-B75-C', turnActions: 'X-B75-C', riverActions: 'X', historySpot: 1 },
]

const OMAHA_BUCKET_PREFIXES = {
  AAxx: 'aces', KKxx: 'kings', 'Broadway Rundown': 'broadway', 'Connected Rundown': 'connected', 'Suited Ax': 'suitedAce',
} as const

export function describeOmahaBucketCategory(bucket: string, locale: LocaleCode): string {
  const { suits, bucketTypes } = studyPloCopy(locale)
  const suit = bucket.includes('(DS)') ? suits.double : bucket.includes('(SS)') ? suits.single : suits.rainbow
  const prefix = (Object.keys(OMAHA_BUCKET_PREFIXES) as Array<keyof typeof OMAHA_BUCKET_PREFIXES>)
    .find((known) => bucket.startsWith(known))
  return `${bucketTypes[prefix === undefined ? 'other' : OMAHA_BUCKET_PREFIXES[prefix]]} · ${suit}`
}
