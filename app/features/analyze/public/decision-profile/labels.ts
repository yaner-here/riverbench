import {
  PROFILE_SIZES, type ProfileAction, type ProfileLineAction, type ProfileLineFilter, type ProfileLineMove, type ProfileStreet,
} from '../../../../data/public/decision-profile-types.ts'
import type { LocaleCode } from '../../../../ui/public/i18n/i18n.ts'

const zh = {
  actions: { fold: '弃牌', check: '过牌', call: '跟注', bet: '下注', raise: '加注' } satisfies Record<ProfileAction, string>,
  streets: { preflop: '翻前', flop: '翻牌', turn: '转牌', river: '河牌' } satisfies Record<ProfileStreet, string>,
  sizes: PROFILE_SIZES as readonly string[],
  lineMoves: {
    'open-raise': '开池加注',
    'iso-raise': '隔离加注',
    '3-bet': '3-bet',
    '4-bet': '4-bet',
    '5-bet-plus': '5-bet+',
    squeeze: '挤压加注',
    limp: '平跟入池',
    overlimp: '多人平跟',
    'call-open': '跟注开池加注',
    'call-reraise': '跟注再加注',
    straddle: '抓位盲注',
    'straddled-pot': '抓位盲注底池',
    donk: '领打',
    'c-bet': '持续下注',
    'check-raise': '过牌加注',
    'bet-after-check': '对手过牌后下注',
  } satisfies Record<Exclude<ProfileLineMove, ProfileAction>, string>,
  lineFilters: {
    '3-bet': '3-bet / 挤压加注',
    '4-bet-plus': '4-bet+',
    limp: '平跟入池 / 多人平跟',
    straddle: '抓位盲注',
    donk: '领打',
    'c-bet': '持续下注',
    'check-raise': '过牌加注',
    bluff: '疑似诈唬',
  } satisfies Record<ProfileLineFilter, string>,
  hands: (count: string) => count + ' 手',
}

const en: typeof zh = {
  actions: { fold: 'Fold', check: 'Check', call: 'Call', bet: 'Bet', raise: 'Raise' },
  streets: { preflop: 'Preflop', flop: 'Flop', turn: 'Turn', river: 'River' },
  sizes: ['< ⅓ pot', '⅓–¾ pot', '¾–1 pot', '≥ 1 pot', 'All-in'],
  lineMoves: {
    'open-raise': 'Open raise',
    'iso-raise': 'Isolation raise',
    '3-bet': '3-bet',
    '4-bet': '4-bet',
    '5-bet-plus': '5-bet+',
    squeeze: 'Squeeze',
    limp: 'Limp',
    overlimp: 'Overlimp',
    'call-open': 'Call open raise',
    'call-reraise': 'Call a reraise',
    straddle: 'Straddle',
    'straddled-pot': 'Straddled pot',
    donk: 'Donk bet',
    'c-bet': 'C-bet',
    'check-raise': 'Check-raise',
    'bet-after-check': 'Bet after a check',
  },
  lineFilters: {
    '3-bet': '3-bet / Squeeze',
    '4-bet-plus': '4-bet+',
    limp: 'Limp / Overlimp',
    straddle: 'Straddle',
    donk: 'Donk bet',
    'c-bet': 'C-bet',
    'check-raise': 'Check-raise',
    bluff: 'Possible bluff',
  },
  hands: (count) => count + (count === '1' ? ' hand' : ' hands'),
}

export function decisionProfileLabels(locale: LocaleCode) {
  return locale === 'zh' ? zh : en
}

function isProfileAction(action: string): action is ProfileAction {
  return Object.hasOwn(zh.actions, action)
}

export function actionLineLabel(action: ProfileLineAction, labels: ReturnType<typeof decisionProfileLabels>) {
  const bluff = action.endsWith(':bluff')
  const move = action.replace(/:bluff$/, '') as ProfileLineMove
  const label = isProfileAction(move) ? labels.actions[move] : labels.lineMoves[move]
  return label + (bluff ? ' · ' + labels.lineFilters.bluff : '')
}

export function actionLineColor(action: ProfileLineAction) {
  if (action.endsWith(':bluff')) return 'bluff'
  if (action === 'donk' || action === 'c-bet' || action === 'bet-after-check') return 'bet'
  if (action === 'limp' || action === 'overlimp' || action.startsWith('call-')) return 'call'
  if (action === 'straddle' || action === 'straddled-pot') return 'straddle'
  return isProfileAction(action) ? action : 'raise'
}

const englishReviewLabels = {
  format: { Cash: 'Cash', MTT: 'MTT', 'Hu SnG': 'HU SnG' },
  pot: { Limp: 'Limped pot', Iso: 'Isolation raise', Squeeze: 'Squeeze', Walk: 'Big blind walk' },
  depth: { 起始深度未知: 'Starting stacks unknown' },
  pressure: { 无需跟注: 'Nothing to call', '< ⅓ 池': '< ⅓ pot', '⅓–⅔ 池': '⅓–⅔ pot', '≥ ⅔ 池': '≥ ⅔ pot' },
  texture: { 有公对: 'Paired board', 三张同花以上: 'Three or more cards of one suit', '无公对 / 至多两张同花': 'Unpaired / at most two of one suit' },
  made: {
    高牌: 'High card', 一对: 'One pair', 两对: 'Two pair', 三条: 'Three of a kind', 顺子: 'Straight',
    同花: 'Flush', 葫芦: 'Full house', 四条: 'Four of a kind', 同花顺: 'Straight flush',
  },
  draw: { 同花听牌: 'Flush draw', 单卡点顺子听牌: 'One-rank straight draw', 多卡点顺子听牌: 'Multiple-rank straight draw' },
}

type ReviewValueKind = keyof typeof englishReviewLabels

const chineseReviewLabels: Partial<Record<ReviewValueKind, Readonly<Record<string, string>>>> = {
  format: { Cash: '现金桌', 'Hu SnG': '单挑 SnG' },
  pot: { Limp: '平跟底池', Iso: '隔离加注', Squeeze: '挤压加注', Walk: '大盲保池' },
}

// These are presentation labels for values also used by the API to group decisions.
export function reviewValueLabel(locale: LocaleCode, kind: ReviewValueKind, value: string): string {
  const labels: Readonly<Record<string, string>> | undefined = (locale === 'zh' ? chineseReviewLabels : englishReviewLabels)[kind]
  if (locale !== 'zh' && kind === 'made' && value.endsWith('（公共牌已有）')) {
    const category = value.slice(0, -'（公共牌已有）'.length)
    return reviewValueLabel(locale, kind, category) + ' (on the board)'
  }
  return labels && Object.hasOwn(labels, value) ? labels[value] : value
}
