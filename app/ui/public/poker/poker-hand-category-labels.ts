import type { LocaleCode } from '../i18n/i18n.ts'

const ENGLISH_CATEGORIES: Readonly<Record<string, string>> = {
  起手牌: 'Starting hand',
  翻前: 'Preflop',
  高牌: 'High card',
  '葫芦/四条': 'Full house / four of a kind',
  同花: 'Flush',
  顺子: 'Straight',
  暗三条: 'Set',
  明三条: 'Trips',
  两对: 'Two pair',
  超对: 'Overpair',
  顶对: 'Top pair',
  中对: 'Middle pair',
  底对: 'Bottom pair',
  同花听牌: 'Flush draw',
  双头顺听牌: 'Open-ended straight draw',
  双卡顺听牌: 'Double gutshot',
  '卡顺+高牌': 'Gutshot + overcards',
  卡顺听牌: 'Gutshot',
  两张高牌: 'Two overcards',
  无听牌: 'No draw',
}

export function localizePokerHandCategory(value: string, locale: LocaleCode): string {
  return locale === 'zh' ? value : ENGLISH_CATEGORIES[value] ?? value
}
