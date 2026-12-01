import type { LocaleCode } from '../../../ui/public/i18n.ts'

const zh = {
  browser: 'PLO 求解浏览器',
  variant: (mode: string, cards: number) => `${mode} · ${cards} 张底牌`,
  switchVariant: '使用顶部菜单切换 Hold’em、PLO4 或 PLO5。',
  nodes: '决策节点',
  customRiver: '自定义河牌',
  seatRangeHelp: (cards: number) => `每个组合填写 ${cards} 张未出现在公共牌中的底牌，例如 ${cards === 5 ? 'AcAdJhTh7s' : 'AcAdJhTh'}:0.75。用逗号分隔多个组合。用 * 表示均匀范围，留空沿用行动推断范围。`,
  matrix: (mode: string, street: string, actor: string, opponent: string) => `${mode} 手牌类别矩阵 · ${street}（${actor} 对 ${opponent}）`,
  sampledCount: (count: number) => `${count} 次已展示评估样本`,
  representativeCount: (count: number) => `${count} 组代表起手组合`,
  potStack: (pot: number, stack: number) => `底池 ${pot} BB · 筹码 ${stack} BB`,
  strength: '强度桶', structure: '手牌结构桶', category: '分类',
  evaluationSamples: '评估样本', combinations: '组合数', distribution: '频率分布', nodeLock: '节点锁',
  noBuckets: '当前节点暂无分桶数据', preflopStrength: '翻前强度桶',
  edit: '编辑锁定', lock: '锁定', lockHand: (hand: string) => `锁定 ${hand}`,
  table: 'PLO 节点牌桌状态', emptyBoard: '翻前决策', actor: '行动方', opponent: '对手',
  summary: '当前节点均衡汇总', averageEv: '范围平均 EV', averageEq: '范围平均 EQ / EQR', blockers: '关键阻断牌偏移（实算）',
  foldDelta: '弃牌差',
  suits: { double: '双同花', single: '单同花', rainbow: '彩虹' },
  bucketTypes: { aces: '顶级对 A', kings: '高对 K', broadway: '高张顺连', connected: '中低顺连', suitedAce: '坚果花色', other: '其他结构' },
  solvingRiver: '正在浏览器中求解河牌…',
  loading: '正在加载预计算节点…',
  failure: (message: string) => `加载或求解失败：${message}`,
  changedNode: '节点已变更，请重新选取要锁定的手牌。',
  stopped: '已取消浏览器求解',
}

const en: typeof zh = {
  browser: 'PLO solution browser',
  variant: (mode, cards) => `${mode} · ${cards} hole cards`,
  switchVariant: 'Use the top menu to switch between Hold’em, PLO4, and PLO5.',
  nodes: 'Decision nodes',
  customRiver: 'Custom river',
  seatRangeHelp: (cards) => `Enter ${cards} hole cards that are absent from the board per combination, such as ${cards === 5 ? 'AcAdJhTh7s' : 'AcAdJhTh'}:0.75. Separate combinations with commas. Use * for a uniform range or leave a seat blank to use its inferred range.`,
  matrix: (mode, street, actor, opponent) => `${mode} hand-class matrix · ${street} (${actor} vs ${opponent})`,
  sampledCount: (count) => `${count} evaluation samples shown`,
  representativeCount: (count) => `${count} representative starting combinations`,
  potStack: (pot, stack) => `Pot ${pot} BB · Stack ${stack} BB`,
  strength: 'Strength bucket', structure: 'Hand structure bucket', category: 'Category',
  evaluationSamples: 'Evaluation samples', combinations: 'Combinations', distribution: 'Frequency distribution', nodeLock: 'Node lock',
  noBuckets: 'No bucket data is available for this node.', preflopStrength: 'Preflop strength bucket',
  edit: 'Edit lock', lock: 'Lock', lockHand: (hand) => `Lock ${hand}`,
  table: 'PLO table state', emptyBoard: 'Preflop decision', actor: 'Acting player', opponent: 'Opponent',
  summary: 'Node equilibrium summary', averageEv: 'Average range EV', averageEq: 'Average range EQ / EQR', blockers: 'Calculated shifts from key blockers',
  foldDelta: 'Fold Δ',
  suits: { double: 'Double-suited', single: 'Single-suited', rainbow: 'Rainbow' },
  bucketTypes: { aces: 'Pocket aces', kings: 'Pocket kings', broadway: 'Broadway rundown', connected: 'Middle or low rundown', suitedAce: 'Nut suit', other: 'Other hand structures' },
  solvingRiver: 'Solving the river in the browser…',
  loading: 'Loading the precomputed node…',
  failure: (message) => `Failed to load or solve the node: ${message}`,
  changedNode: 'The node changed. Select the hand to lock again.',
  stopped: 'Browser solve canceled',
}

export function studyPloCopy(locale: LocaleCode) {
  return locale === 'zh' ? zh : en
}
