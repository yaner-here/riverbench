import type { HandGradingProvenance } from '../../../../data/public/hand-history-types.ts'
import type { LocaleCode } from '../../../../ui/public/i18n/i18n.ts'

const zh = {
  heading: '手牌实录回放',
  close: '关闭回放',
  effectiveStack: (stack: number) => `有效 ${stack} bb`,
  overview: '总览',
  pot: '底池',
  noBoard: '翻前阶段（尚未发公共牌）',
  opponent: '对手',
  stepControls: '回放步进控制',
  jumpStreet: '街道快捷跳转',
  first: '第一步',
  previous: '← 上一步',
  next: '下一步 →',
  last: '最后一步',
  steps: (step: number, total: number) => total ? `第 ${step} / ${total} 步` : '0 步',
  keyboard: '支持 ← / → 键盘切换',
  raiseTo: (amount: number) => `至 ${amount}`,
  allIn: '（全下）',
  potOdds: '底池赔率 · 跟注所需权益',
  callAndPot: (call: number, pot: number) => `跟注 ${call} BB · 底池 ${pot} BB`,
  oddsMethod: '按总池计算，未扣抽水或拆分边池',
  shortStack: '短码全下，需按可争夺底池计算',
  onlyFacingBet: '仅在 Hero 面对下注时显示',
  heroEquity: 'Hero 摊牌权益',
  exact: '精确枚举',
  sampled: '抽样估算',
  estimateUnknown: (count: number) => `${count} 名对手按随机底牌`,
  knownCards: '按已亮底牌',
  noEquity: '当前步骤无可用的德州权益',
  streets: { preflop: '翻前', flop: '翻牌', turn: '转牌', river: '河牌', showdown: '摊牌', summary: '结算' } as Record<string, string>,
  actions: {
    deal: '发公共牌', 'small-blind': '小盲', 'big-blind': '大盲', straddle: '强抓', ante: '前注',
    fold: '弃牌', check: '过牌', call: '跟注', bet: '下注', raise: '加注',
    refund: '退回未跟注筹码', show: '亮牌', muck: '盖牌', collect: '收池',
  } as Record<string, string>,
  sources: {
    'browser-cfr': '浏览器 CFR 实算', 'native-cfr': '预计算 GTO 库',
    'sampled-mccfr': '预计算采样策略库（近似）', 'heuristic-library': '启发式参考库（近似）', unsolved: '未解算',
  },
  sourceBadges: { native: 'GTO 库', sampled: '采样库', heuristic: '近似库' },
  noProvenance: '未记录评分来源；可在浏览器 Web Worker 中运行 CFR 求解。',
  cancelCfr: (pct: number) => `浏览器 CFR 计算中 ${pct}% · 取消`,
  rerunCfr: '重新运行浏览器 CFR',
  runCfr: '浏览器 CFR 实算本手',
  gtoScore: 'GTO 评分',
  evLoss: 'EV 损失',
  shareOfPot: (pct: string) => `占底池 ${pct}%`,
  winnings: '实际盈亏',
  frequency: '频率差异',
  timeline: '实录行动时间线',
  notes: '手牌标签与复盘笔记',
  tagColor: (color: string) => `标签颜色 ${color}`,
  tagPlaceholder: '自定义标签文字（如河牌抓诈唬）…',
  tag: '标签文字',
  notePlaceholder: '添加本手牌复盘笔记…',
  note: '复盘笔记内容',
  save: '保存标签与笔记',
  study: '研究此场景',
  practice: '练习此场景',
}

const en: typeof zh = {
  heading: 'Hand replay',
  close: 'Close replay',
  effectiveStack: (stack) => `Effective stack ${stack} bb`,
  overview: 'Overview',
  pot: 'Pot',
  noBoard: 'No board cards dealt yet',
  opponent: 'Opponent',
  stepControls: 'Replay step controls',
  jumpStreet: 'Jump to a street',
  first: 'First step',
  previous: '← Previous',
  next: 'Next →',
  last: 'Last step',
  steps: (step, total) => total ? `Step ${step} / ${total}` : '0 steps',
  keyboard: 'Use the ← and → arrow keys to move',
  raiseTo: (amount) => `to ${amount}`,
  allIn: '(all-in)',
  potOdds: 'Pot odds · Equity needed to call',
  callAndPot: (call, pot) => `Call ${call} BB · Pot ${pot} BB`,
  oddsMethod: 'Calculated from the total pot before rake or side-pot splits.',
  shortStack: 'A short stack is all-in. Calculate odds from the eligible pot.',
  onlyFacingBet: 'Shown when Hero faces a bet.',
  heroEquity: 'Hero showdown equity',
  exact: 'Exact enumeration',
  sampled: 'Sampled estimate',
  estimateUnknown: (count) => count === 1 ? '1 opponent assigned random hole cards' : `${count} opponents assigned random hole cards`,
  knownCards: 'Based on revealed hole cards',
  noEquity: 'Hold’em equity is unavailable for this step.',
  streets: { preflop: 'Preflop', flop: 'Flop', turn: 'Turn', river: 'River', showdown: 'Showdown', summary: 'Summary' },
  actions: {
    deal: 'Deal board cards', 'small-blind': 'Small blind', 'big-blind': 'Big blind', straddle: 'Straddle', ante: 'Ante',
    fold: 'Fold', check: 'Check', call: 'Call', bet: 'Bet', raise: 'Raise',
    refund: 'Return uncalled chips', show: 'Show', muck: 'Muck', collect: 'Collect pot',
  },
  sources: {
    'browser-cfr': 'Browser CFR solve', 'native-cfr': 'Precomputed GTO library',
    'sampled-mccfr': 'Precomputed sampled MCCFR library (approximate)',
    'heuristic-library': 'Heuristic library (approximate)', unsolved: 'Unsolved',
  },
  sourceBadges: { native: 'GTO library', sampled: 'Sampled library', heuristic: 'Heuristic library' },
  noProvenance: 'No grading source was recorded. You can run a CFR solve in a browser Web Worker.',
  cancelCfr: (pct) => `Browser CFR ${pct}% · Cancel`,
  rerunCfr: 'Run browser CFR again',
  runCfr: 'Solve this hand with browser CFR',
  gtoScore: 'GTO score',
  evLoss: 'EV loss',
  shareOfPot: (pct) => `${pct}% of the pot`,
  winnings: 'Actual winnings',
  frequency: 'Frequency difference',
  timeline: 'Recorded actions',
  notes: 'Hand tags and review notes',
  tagColor: (color) => `Tag color ${color}`,
  tagPlaceholder: 'Enter a tag, such as River bluff catch…',
  tag: 'Tag text',
  notePlaceholder: 'Add a review note for this hand…',
  note: 'Review note',
  save: 'Save tags and notes',
  study: 'Study this spot',
  practice: 'Practice this spot',
}

export function analyzeReplayCopy(locale: LocaleCode) {
  return locale === 'zh' ? zh : en
}

export function replayGradingProvenance(grading: HandGradingProvenance | null, locale: LocaleCode): string {
  const copy = analyzeReplayCopy(locale)
  if (!grading) return copy.noProvenance
  if (locale === 'zh') return grading.provenance?.replaceAll('Straddle', '强抓') ?? copy.noProvenance

  switch (grading.source) {
    case 'native-cfr':
      return 'Graded against the native RiverBench CFR+ equilibrium library.'
    case 'sampled-mccfr':
      return 'Graded with sampled MCCFR strategies and conditional EV estimates.'
    case 'heuristic-library':
      return 'Graded against precomputed heuristic strategies.'
    case 'browser-cfr': {
      const method = grading.provenance?.includes('DCFR') ? 'DCFR' : 'CFR'
      const details = [
        grading.street ? copy.streets[grading.street] : undefined,
        grading.iterations === undefined ? undefined : `${grading.iterations} iterations`,
        grading.exploitabilityBb100 === undefined ? undefined : `${grading.exploitabilityBb100} bb/100 exploitability`,
        grading.elapsedMs === undefined ? undefined : `${(grading.elapsedMs / 1000).toFixed(3)} s`,
      ].filter(Boolean).join(' · ')
      return `Solved with ${method} in a browser Web Worker${details ? ` (${details})` : ''}.`
    }
    case 'unsolved':
      if (grading.label?.includes('Straddle')) return 'The grading library has no matching solution for this straddle structure.'
      if (grading.label === '不支持筹码深度') return 'Effective stack is outside the precomputed library’s 15–200 BB coverage.'
      if (grading.provenance?.startsWith('可在牌谱回放')) return 'You can solve Omaha hands in the browser from this replay.'
      if (grading.provenance?.startsWith('缺少有效')) return 'Valid Hero hole cards are needed to grade this hand.'
      return 'No local CFR or precomputed solution matches this node.'
    default:
      return grading.provenance ?? copy.noProvenance
  }
}
