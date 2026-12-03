import { cards } from './poker.js'

export function parseOmahaStudyRange(terms: readonly string[], holeCount: number, blocked: readonly number[]) {
  const holdings = new Map<string, { cards: number[]; weight: number }>()
  for (const term of terms) {
    const [token, rawWeight, ...extra] = term.split(':')
    const weight = rawWeight === undefined ? 1 : Number(rawWeight)
    if (extra.length || rawWeight === '' || !Number.isFinite(weight) || weight < 0 || weight > 1) {
      throw new Error('范围权重须介于 0 和 1。')
    }
    const hole = (cards(token) as number[]).sort((a, b) => a - b)
    if (hole.length !== holeCount) {
      throw new Error(`每个范围项须提供 ${holeCount} 张不同的底牌。`)
    }
    if (hole.some((card) => blocked.includes(card))) continue
    const key = hole.join(',')
    if (weight > 0) holdings.set(key, { cards: hole, weight })
    else holdings.delete(key)
  }
  return [...holdings.values()]
}
