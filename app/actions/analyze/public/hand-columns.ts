export interface HandColumnDef {
  key: string
  label: string
  sortable: boolean
  defaultVisible: boolean
}

export const DEFAULT_COLUMNS: HandColumnDef[] = [
  { key: 'playedAt', label: '日期', sortable: true, defaultVisible: true },
  { key: 'format', label: '格式', sortable: false, defaultVisible: true },
  { key: 'site', label: 'Site', sortable: false, defaultVisible: true },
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
  { key: 'stakes', label: 'Stakes', sortable: false, defaultVisible: true },
  { key: 'rake', label: 'Rake', sortable: false, defaultVisible: false },
  { key: 'heroNickname', label: '昵称', sortable: false, defaultVisible: false },
  { key: 'effStackBb', label: '有效筹码量(bb)', sortable: true, defaultVisible: true },
  { key: 'playersCount', label: '玩家', sortable: false, defaultVisible: false },
  { key: 'tag', label: '标签', sortable: false, defaultVisible: true },
]
