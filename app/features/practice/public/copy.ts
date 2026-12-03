import type { Handle } from 'remix/component'
import type { PracticeDecisionRecord, PracticeHandStatus } from '../../../data/public/practice-records.ts'
import type { LocaleCode } from '../../../ui/public/i18n/i18n.ts'
import type { GradeKind } from '../../../ui/public/icons.tsx'
import { getUiLocale } from '../../../ui/public/i18n/locale-scope.tsx'
import { GRADE_META } from './hands/grades.ts'
import type { PracticeDrillItem } from './types.ts'
import type { OpponentStyle } from './trainer/sparring-opponent.ts'

const ENGLISH_GRADES: Record<GradeKind, string> = {
  best: 'Best', correct: 'Correct', inaccuracy: 'Inaccuracy', mistake: 'Mistake', blunder: 'Blunder',
}

const HAND_STATUS: Record<PracticeHandStatus, [string, string]> = {
  in_progress: ['进行中', 'In progress'], completed: ['已完成', 'Completed'], partial: ['中途结束', 'Partial'],
}

const FORMATS: Record<string, [string, string]> = {
  Cash: ['现金桌', 'Cash'],
  Mtt: ['多桌锦标赛（MTT）', 'MTT'],
  Spins: ['Spin & Go', 'Spin & Go'],
  HuSng: ['单挑 Sit & Go', 'Heads-up Sit & Go'],
  'Straddle+Ante': ['跨位盲注与前注', 'Straddle + Ante'],
  Custom: ['自定义', 'Custom'],
}

const POT_TYPES: Record<string, [string, string]> = {
  SRP: ['单次加注底池（SRP）', 'Single-raised pot (SRP)'],
  '3bet': ['3-bet 底池', '3-bet pot'],
  '4bet': ['4-bet 底池', '4-bet pot'],
  '5bet': ['5-bet 底池', '5-bet pot'],
  squeeze: ['挤压加注', 'Squeeze'],
  iso: ['隔离加注', 'Isolation raise'],
  limp: ['平跟入池', 'Limped pot'],
  RFI: ['率先加注入池（RFI）', 'Raise first in (RFI)'],
  random: ['随机', 'Random'],
}

const STREETS: Record<string, [string, string]> = {
  preflop: ['翻前', 'Preflop'],
  flop: ['翻牌', 'Flop'],
  turn: ['转牌', 'Turn'],
  river: ['河牌', 'River'],
  spot: ['节点', 'Spot'],
}

const ACTION_CODES: Record<string, string> = { F: 'Fold', X: 'Check', C: 'Call' }

const ZH_ACTIONS: Record<string, string> = {
  Fold: '弃牌', Check: '过牌', Call: '跟注', Bet: '下注', Raise: '加注至', Allin: '全下', 'All-in': '全下',
  Limp: '平跟', Iso: '隔离加注至', Squeeze: '挤压加注至',
}

const OPPONENTS: Record<OpponentStyle, [string, string]> = {
  balanced: ['均衡', 'Balanced'], tight: ['偏紧', 'Tight'], aggressive: ['激进', 'Aggressive'],
}

const ZH_BUILT_IN_DRILLS: Record<string, string> = {
  'rwb-public-btn-vs-bb-srp': 'BTN 开池对 BB 防守（100 BB 单次加注底池翻牌持续下注）',
  'rwb-public-bb-vs-co-3bet': 'BTN 开池遭遇 BB 3-bet（100 BB 4-bet 防守）',
  'rwb-public-sb-limp-bb': '6 人桌 NL25 短筹码单次加注底池（30 BB 翻牌防守）',
  'rwb-public-mtt-40bb-iso': 'MTT 8 人桌 40 BB ICM 压力场景',
  'rwb-public-spins-20bb': 'Spin & Go 3 人桌 20 BB BTN 对 BB 单次加注底池',
}

export function practiceCopy<Props>(handle: Handle<Props>) {
  const locale = getUiLocale(handle)
  const zh = locale === 'zh'
  const text = (chinese: string, english: string) => zh ? chinese : english
  return {
    locale,
    text,
    dateLocale: zh ? 'zh-CN' : locale,
    grade: (value: GradeKind) => (zh ? GRADE_META[value]?.label : ENGLISH_GRADES[value]) ?? value,
    handStatus: (value: PracticeHandStatus) => HAND_STATUS[value][zh ? 0 : 1],
    format: (value: string) => FORMATS[value]?.[zh ? 0 : 1] ?? value,
    modeName: (value: string) => zh ? value
      .replace(/^Cash\b/, '现金桌').replace(/(\d+)Max/i, '$1 人桌')
      .replace('HU SnG', '单挑 Sit & Go').replace(/\bHU\b/, '单挑')
      .replace('Straddle+Ante', '跨位盲注与前注').replace('Ante', '前注')
      .replace('No Limp', '禁止平跟入池').replace('Classic', '经典').replace('研究树 Research', '研究树')
      : value
        .replace('仅 SB 可首入跟注', 'SB completion only').replace('可首入跟注', 'Open limps allowed')
        .replace('仅小盲可补齐', 'SB completion only').replace('允许冷跟', 'Cold calls allowed')
        .replace(/(?:禁止|无)冷跟/, 'No cold calls').replace('研究树 Research', 'Research tree').replace('常规', 'Regular'),
    drillName: (drill: Pick<PracticeDrillItem, 'name' | 'isPublic' | 'presetKey'>) =>
      zh && drill.isPublic && drill.presetKey ? ZH_BUILT_IN_DRILLS[drill.presetKey] ?? drill.name : drill.name,
    pot: (value: string) => POT_TYPES[value]?.[zh ? 0 : 1] ?? value,
    opponent: (value: OpponentStyle) => OPPONENTS[value][zh ? 0 : 1],
    street: (value: string) => formatPracticeStreet(value, locale),
    action: (value: string) => formatPracticeAction(value, locale),
    recordedAction: ({ label, code, decision }: { label: string; code: string; decision?: PracticeDecisionRecord }) =>
      decision?.answer?.frequencies ? text('频率答题', 'Frequency answer') : formatPracticeAction(label || code, locale),
  }
}

export function formatPracticeStreet(value: string, locale: LocaleCode = 'zh'): string {
  return STREETS[value.toLowerCase()]?.[locale === 'zh' ? 0 : 1] ?? value
}

export function formatPracticeAction(value: string, locale: LocaleCode = 'zh'): string {
  const label = Object.hasOwn(ACTION_CODES, value) ? ACTION_CODES[value]! : value
  if (locale !== 'zh') return label.replace(/^Allin\b/, 'All-in')
  return label
    .replace(/^(\d)-Bet(?=\s|$)/i, '$1-bet 至')
    .replace(/^(Fold|Check|Call|Bet|Raise(?: to)?|All-in(?: to)?|Allin|Limp|Iso|Squeeze)(?=\s|$)/, (name) => ZH_ACTIONS[name.replace(/ to$/, '')]!)
}
