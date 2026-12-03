import { score } from './poker.js'

export function madeStrength(hole: number[], board: number[]) {
  if (hole.length === 2) return score([...hole, ...board])
  let best = 0
  for (let a = 0; a < hole.length; a++) for (let b = a + 1; b < hole.length; b++) {
    for (let x = 0; x < board.length; x++) for (let y = x + 1; y < board.length; y++) {
      for (let z = y + 1; z < board.length; z++) best = Math.max(best, score([hole[a]!, hole[b]!, board[x]!, board[y]!, board[z]!]))
    }
  }
  return best
}
