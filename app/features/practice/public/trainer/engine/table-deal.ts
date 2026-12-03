import { cards, cardText, deck, parseRange } from '../../../../../data/public/poker.js'
import { parseOmahaStudyRange } from '../../../../../data/public/omaha-range.ts'

/** Deal constrained ranges first. Backtrack when a holding blocks a later seat. */
export function dealTableHoldings(board: string[], ranges: Record<string, string>, count: 2 | 4 | 5,
  fixed: Record<string, string[]>, random = Math.random): Record<string, string[]> {
  const blocked = new Set([...board, ...Object.values(fixed).flat()])
  if (blocked.size !== board.length + Object.keys(fixed).length * count ||
      Object.values(fixed).some(hole => hole.length !== count) || [...blocked].some(card => !deck.includes(card))) {
    throw new Error('固定底牌的张数、牌面或阻挡关系无效。')
  }
  const result = { ...fixed }
  const wild: string[] = []
  const constrained = Object.entries(ranges).flatMap(([pos, raw]) => {
    if (pos in fixed) return []
    if (!raw || raw === '*') { wild.push(pos); return [] }
    const dead = cards([...blocked].join('')) as number[]
    const hands = count === 2 ? parseRange(raw, dead).map(c => ({ cards: [cardText(c.a), cardText(c.b)], w: c.w })) :
      parseOmahaStudyRange(raw.split(/[\s,;]+/).filter(Boolean), count, dead).map(c => ({ cards: c.cards.map(cardText), w: c.weight }))
    return [{ pos, hands: hands.filter(h => h.w > 0).map(h => ({ ...h, order: -Math.log(1 - random()) / h.w }))
      .sort((a, b) => a.order - b.order) }]
  }).sort((a, b) => a.hands.length - b.hands.length)
  const assign = (index: number): boolean => {
    const seat = constrained[index]
    if (!seat) return true
    for (const h of seat.hands) {
      if (h.cards.some(c => blocked.has(c))) continue
      h.cards.forEach(c => blocked.add(c))
      result[seat.pos] = h.cards
      if (assign(index + 1)) return true
      h.cards.forEach(c => blocked.delete(c))
    }
    return false
  }
  if (!assign(0)) throw new Error('各座位的范围无法组成互不冲突的底牌。')
  const pool = deck.filter(c => !blocked.has(c))
  for (const pos of wild) result[pos] = Array.from({ length: count }, () => pool.splice(Math.floor(random() * pool.length), 1)[0]!)
  return result
}
