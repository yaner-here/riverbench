import { cards, cardText, score } from './public/poker.js'

export function parseOmahaRange(input, board, holeCount) {
  const range = []
  const seen = new Set()
  for (const token of input.split(/[\s,;]+/).filter(Boolean)) {
    const [hand, weight, ...extra] = token.split(':')
    const holes = cards(hand).sort((a, b) => a - b)
    if (holes.length !== holeCount) throw new Error(`PLO${holeCount} 范围要求逐一指定 ${holeCount} 张底牌的组合。`)
    const w = weight === undefined ? 1 : Number(weight)
    if (extra.length || !Number.isFinite(w) || w <= 0 || w > 1) {
      throw new Error('奥马哈组合权重须大于 0 且不超过 1。')
    }
    const combo = holes.map(cardText).join('')
    if (seen.has(combo)) throw new Error(`重复的奥马哈组合：${combo}`)
    seen.add(combo)
    if (!holes.some((card) => board.includes(card))) range.push({ holes, combo, w })
  }
  return range
}

export function scoreOmahaRiver(holes, board) {
  let best = 0
  for (let a = 0; a < holes.length - 1; a++) {
    for (let b = a + 1; b < holes.length; b++) {
      for (let x = 0; x < 3; x++) {
        for (let y = x + 1; y < 4; y++) {
          for (let z = y + 1; z < 5; z++) {
            best = Math.max(best, score([holes[a], holes[b], board[x], board[y], board[z]]))
          }
        }
      }
    }
  }
  return best
}
