function straightHighRank(rankMask: number): number {
  for (let high = 14; high >= 5; high--) {
    const run = 31 << (high - 4)
    if ((rankMask & run) === run) return high
  }
  return 0
}

function holdemStraightDraw(rankMask: number, boardRanks: readonly number[], hasTwoOvercards: boolean) {
  const boardMask = boardRanks.reduce((mask, rank) => mask | (rank === 14 ? (1 << 14) | (1 << 1) : 1 << rank), 0)
  const outs = new Set<number>()
  for (let high = 5; high <= 14; high++) {
    const run = 31 << (high - 4)
    const missing = run & ~rankMask
    if (missing === 0 || (missing & (missing - 1)) !== 0) continue
    const isAce = missing === (1 << 1) || missing === (1 << 14)
    const nextBoard = boardMask | (isAce ? (1 << 14) | (1 << 1) : missing)
    if (straightHighRank(nextBoard) < high) outs.add(isAce ? 1 << 14 : missing)
  }
  for (let high = 5; high <= 13 && outs.size > 1; high++) {
    const run = 15 << (high - 3)
    const lowOut = high === 5 ? 14 : high - 4
    if ((rankMask & run) === run && outs.has(1 << lowOut) && outs.has(1 << (high + 1))) return '双头顺听牌'
  }
  if (outs.size > 1) return '双卡顺听牌'
  if (outs.size === 1) return hasTwoOvercards ? '卡顺+高牌' : '卡顺听牌'
}

export function classifyPostflopCombo(holeCards: readonly number[], boardCards: readonly number[]): { made: string; draw: string } {
  if (boardCards.length < 3) return { made: '起手牌', draw: '翻前' }
  const all = [...holeCards, ...boardCards]
  const hr = holeCards.map((c) => 14 - (c >> 2)).sort((x, y) => y - x)
  const br = boardCards.map((c) => 14 - (c >> 2)).sort((x, y) => y - x)
  const rc = new Map<number, number>()
  const sc = new Map<number, number>()
  let rankMask = 0
  for (const c of all) {
    const r = 14 - (c >> 2)
    rc.set(r, (rc.get(r) ?? 0) + 1)
    sc.set(c & 3, (sc.get(c & 3) ?? 0) + 1)
    rankMask |= 1 << r
  }
  if (rankMask & (1 << 14)) rankMask |= 1 << 1
  const hasStraight = straightHighRank(rankMask) > 0
  const maxS = Math.max(...sc.values())
  const flushSuit = [...sc.entries()].find(([, cnt]) => cnt === 4)?.[0]
  const hasFlushDraw =
    flushSuit !== undefined && boardCards.length < 5 && holeCards.some((c) => (c & 3) === flushSuit)
  const trips = [...rc.values()].filter((v) => v === 3).length
  const pairs = [...rc.values()].filter((v) => v === 2).length
  const topB = br[0]!
  const midB = br[1] ?? topB
  let made = '高牌'
  if ([...rc.values()].some((v) => v === 4) || trips >= 2 || (trips > 0 && pairs > 0)) made = '葫芦/四条'
  else if (maxS >= 5) made = '同花'
  else if (hasStraight) made = '顺子'
  else if (trips > 0) made = hr[0] === hr[1] ? '暗三条' : '明三条'
  else if (pairs >= 2 && hr.some((r) => br.includes(r))) made = '两对'
  else if (hr[0] === hr[1] && hr[0]! > topB) made = '超对'
  else if (hr.includes(topB)) made = '顶对'
  else if (hr.includes(midB) || (hr[0] === hr[1] && hr[0]! > midB)) made = '中对'
  else if (hr.some((r) => br.includes(r)) || hr[0] === hr[1]) made = '底对'

  const hasTwoOvercards = boardCards.length < 5 && hr.length >= 2 && hr[0]! > topB && hr[1]! > topB
  const straightDraw = holeCards.length === 2 && !hasStraight && maxS < 5 && boardCards.length < 5
    ? holdemStraightDraw(rankMask, br, hasTwoOvercards)
    : undefined
  const draw = hasFlushDraw ? '同花听牌' : straightDraw ?? (hasTwoOvercards ? '两张高牌' : '无听牌')
  return { made, draw }
}
