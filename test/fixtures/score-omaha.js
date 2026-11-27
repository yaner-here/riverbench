import { score } from '../../app/data/public/poker.js'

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
