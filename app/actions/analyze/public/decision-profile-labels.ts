import type { ProfileLineAction, ProfileLineFilter, ProfileLineMove } from '../../../data/public/decision-profile-types.ts'

export const PROFILE_ACTION_LABELS = { fold: '弃牌', check: '过牌', call: '跟注', bet: '下注', raise: '加注' } as const
export const PROFILE_STREET_LABELS = { preflop: '翻前', flop: '翻牌', turn: '转牌', river: '河牌' } as const

const PROFILE_LINE_LABELS: Record<ProfileLineMove, string> = {
  ...PROFILE_ACTION_LABELS,
  'open-raise': 'Open Raise',
  'iso-raise': '隔离加注',
  '3-bet': '3Bet',
  '4-bet': '4Bet',
  '5-bet-plus': '5Bet+',
  squeeze: 'Squeeze（3Bet）',
  limp: 'Limp',
  overlimp: 'Overlimp',
  'call-open': '跟注开池',
  'call-reraise': '跟注再加注',
  straddle: 'Straddle',
  'straddled-pot': 'Straddle 底池',
  donk: 'Donk',
  'c-bet': 'C-Bet',
  'check-raise': 'Check-Raise',
  'bet-after-check': '被过牌到后下注',
}

export const PROFILE_LINE_FILTER_LABELS: Record<ProfileLineFilter, string> = {
  '3-bet': '3Bet / Squeeze',
  '4-bet-plus': '4Bet+',
  limp: 'Limp / Overlimp',
  straddle: 'Straddle',
  donk: 'Donk',
  'c-bet': 'C-Bet',
  'check-raise': 'Check-Raise',
  bluff: '疑似 Bluff',
}

export function actionLineLabel(action: ProfileLineAction) {
  const bluff = action.endsWith(':bluff')
  const move = action.replace(/:bluff$/, '') as ProfileLineMove
  return PROFILE_LINE_LABELS[move] + (bluff ? ' · 疑似 Bluff' : '')
}

export function actionLineColor(action: ProfileLineAction) {
  if (action.endsWith(':bluff')) return 'bluff'
  if (action === 'donk' || action === 'c-bet' || action === 'bet-after-check') return 'bet'
  if (action === 'limp' || action === 'overlimp' || action.startsWith('call-')) return 'call'
  if (action === 'straddle' || action === 'straddled-pot') return 'straddle'
  return action in PROFILE_ACTION_LABELS ? action : 'raise'
}
