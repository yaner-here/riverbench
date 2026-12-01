import type { GtoGameMode } from '../../../data/public/gto-library-types.ts'
import type { LocaleCode } from '../../../ui/public/i18n.ts'

const zh = {
  choose: '选择解算结果库',
  browse: '浏览本地解算库',
  resetHistory: '启用历史重置',
  newWindow: '在单独的窗口打开',
  pin: '固定',
  matches: (count: number) => `共匹配 ${count} 个解算方案`,
  favoritesOnly: '只显示收藏',
  reset: '重置筛选',
  search: '搜索解算库配置…',
  searchLabel: '搜索解算结果库',
  list: '列表',
  grid: '网格',
  filters: '筛选解算库',
  format: '赛制',
  gameType: '类型',
  players: '玩家人数',
  postflopSizes: '翻后下注尺度',
  effectiveStack: '有效筹码 (bb)',
  stakesAndRake: '级别 / 抽水',
  openSize: '开池尺度',
  all: '全部',
  any: '随机的',
  new: '新',
  favorites: '收藏',
  name: '名称',
  depth: '筹码深度',
  tree: '策略树',
  stakes: '级别',
  open: '开池',
  nodes: '节点数',
  star: (name: string) => `收藏 ${name}`,
  sbLimp: '仅 SB 可首入跟注',
  allLimp: '可首入跟注',
  formats: { Cash: '现金桌', Mtt: 'MTT', Spins: 'Spin & Go', HuSng: 'HU SnG' },
  gameTypes: {
    all: '全部', regular: '经典', short: '短牌', ante: '前注', straddle: '强抓',
    straddle_ante: '强抓 + 前注', double_straddle: '双强抓', mississippi: '密西西比强抓', pko: 'PKO',
  },
  playerCounts: { all: '随机的', 2: '单挑', 3: '3 人桌', 4: '4 人桌', 6: '6 人桌', 8: '8 人桌', 9: '9 人桌' },
  preflopStyles: { all: '随机的', Simple: '无冷跟', General: '允许冷跟', Research: '研究' },
  treeStyles: { General: '通用', Research: '研究', Simple: '简化', Basic: '基础', SingleSize: '单一尺度', MultiSize: '多种尺度' },
  cashDrops: { all: '随机的', none: '无', '10bb': '10bb', '20bb': '20bb' },
}

const en: typeof zh = {
  choose: 'Choose a solver library',
  browse: 'Browse local solver libraries',
  resetHistory: 'Reset action history',
  newWindow: 'Open in a new window',
  pin: 'Pin',
  matches: (count) => `${count} matching solutions`,
  favoritesOnly: 'Favorites only',
  reset: 'Reset filters',
  search: 'Search library configurations…',
  searchLabel: 'Search solver libraries',
  list: 'List',
  grid: 'Grid',
  filters: 'Library filters',
  format: 'Format',
  gameType: 'Game type',
  players: 'Players',
  postflopSizes: 'Postflop bet sizes',
  effectiveStack: 'Effective stack (bb)',
  stakesAndRake: 'Stakes / rake',
  openSize: 'Open size',
  all: 'All',
  any: 'Any',
  new: 'New',
  favorites: 'Favorites',
  name: 'Name',
  depth: 'Stack depth',
  tree: 'Tree style',
  stakes: 'Stakes',
  open: 'Open',
  nodes: 'Nodes',
  star: (name) => `Star ${name}`,
  sbLimp: 'Only SB may open-limp',
  allLimp: 'Open limping allowed',
  formats: { Cash: 'Cash', Mtt: 'MTT', Spins: 'Spin & Go', HuSng: 'HU SnG' },
  gameTypes: {
    all: 'All', regular: 'Classic', short: 'Short Deck', ante: 'Ante', straddle: 'Straddle',
    straddle_ante: 'Straddle + ante', double_straddle: 'Double straddle', mississippi: 'Mississippi straddle', pko: 'PKO',
  },
  playerCounts: { all: 'Any', 2: 'Heads-up', 3: '3-max', 4: '4-max', 6: '6-max', 8: '8-max', 9: '9-max' },
  preflopStyles: { all: 'Any', Simple: 'No cold calls', General: 'Cold calls allowed', Research: 'Research' },
  treeStyles: { General: 'General', Research: 'Research', Simple: 'Simple', Basic: 'Basic', SingleSize: 'Single size', MultiSize: 'Multiple sizes' },
  cashDrops: { all: 'Any', none: 'None', '10bb': '10bb', '20bb': '20bb' },
}

export function studyGameModeCopy(locale: LocaleCode) {
  return locale === 'zh' ? zh : en
}

export function studyGameModeName(mode: GtoGameMode, locale: LocaleCode): string {
  const labelTranslations: readonly (readonly [string, string])[] = locale === 'zh'
    ? [
        ['Cash', '现金桌'],
        ['研究树 Research', '研究树'],
        ['No Limp', '无跛入'],
        ['Classic', '经典'],
        ['Straddle+Ante', '强抓 + 前注'],
        ['Ante', '前注'],
      ]
    : [
        ['允许冷跟', 'Cold calls allowed'],
        ['无冷跟', 'No cold calls'],
        ['研究树 Research', 'Research tree'],
        ['仅 SB 可首入跟注', 'Only SB may open-limp'],
        ['可首入跟注', 'Open limping allowed'],
        ['常规', 'Regular'],
      ]
  return labelTranslations.reduce((name, [source, translation]) => name.replaceAll(source, translation), mode.name)
}
