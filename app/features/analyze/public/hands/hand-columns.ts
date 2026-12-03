import type { LocaleCode } from '../../../../ui/public/i18n/i18n.ts'

export interface HandColumnDef {
  key: string
  label: string
  sortable: boolean
  defaultVisible: boolean
}

export const DEFAULT_COLUMNS: HandColumnDef[] = [
  { key: 'playedAt', label: '日期', sortable: true, defaultVisible: true },
  { key: 'format', label: '格式', sortable: false, defaultVisible: true },
  { key: 'site', label: '平台', sortable: false, defaultVisible: true },
  { key: 'heroPos', label: '位置', sortable: false, defaultVisible: true },
  { key: 'holeCards', label: '手牌', sortable: false, defaultVisible: true },
  { key: 'board', label: '牌面', sortable: false, defaultVisible: true },
  { key: 'potType', label: '底池类型', sortable: false, defaultVisible: true },
  { key: 'preflop', label: '翻前', sortable: false, defaultVisible: true },
  { key: 'flop', label: '翻牌', sortable: false, defaultVisible: true },
  { key: 'turn', label: '转牌', sortable: false, defaultVisible: true },
  { key: 'river', label: '河牌', sortable: false, defaultVisible: true },
  { key: 'potBb', label: '底池 (bb)', sortable: true, defaultVisible: true },
  { key: 'winLossBb', label: '盈亏 (bb)', sortable: true, defaultVisible: true },
  { key: 'evLossBb', label: 'EV损失 (bb)', sortable: true, defaultVisible: true },
  { key: 'evLossPct', label: 'EV损失%', sortable: true, defaultVisible: true },
  { key: 'gtoResult', label: 'GTO 结果', sortable: false, defaultVisible: true },
  { key: 'gtoScore', label: 'GTO 分数%', sortable: true, defaultVisible: true },
  { key: 'freqDiffPct', label: '频率 差异%', sortable: true, defaultVisible: false },
  { key: 'stakes', label: '级别', sortable: false, defaultVisible: true },
  { key: 'rake', label: '抽水', sortable: false, defaultVisible: false },
  { key: 'heroNickname', label: '昵称', sortable: false, defaultVisible: false },
  { key: 'effStackBb', label: '有效筹码量(bb)', sortable: true, defaultVisible: true },
  { key: 'playersCount', label: '玩家', sortable: false, defaultVisible: false },
  { key: 'tag', label: '标签', sortable: false, defaultVisible: true },
]

const EN_COLUMN_LABELS: Record<string, string> = {
  playedAt: 'Date', format: 'Format', site: 'Site', heroPos: 'Position', holeCards: 'Hole cards',
  board: 'Board', potType: 'Pot type', preflop: 'Preflop', flop: 'Flop', turn: 'Turn', river: 'River',
  potBb: 'Pot (BB)', winLossBb: 'Winnings (BB)', evLossBb: 'EV loss (BB)', evLossPct: 'EV loss %',
  gtoResult: 'GTO result', gtoScore: 'GTO score %', freqDiffPct: 'Frequency difference %',
  stakes: 'Stakes', rake: 'Rake', heroNickname: 'Nickname', effStackBb: 'Effective stack (BB)',
  playersCount: 'Players', tag: 'Tag',
}

export function columnLabel(column: HandColumnDef, locale: LocaleCode): string {
  if (locale !== 'zh') return EN_COLUMN_LABELS[column.key] ?? column.label
  return DEFAULT_COLUMNS.find((item) => item.key === column.key)?.label ?? column.label
}
