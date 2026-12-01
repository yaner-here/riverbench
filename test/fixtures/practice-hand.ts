import type { PracticeDecisionInput, PracticeGrade, PracticeHandWrite } from '../../app/data/public/practice-records.ts'

export function practiceHandWrite({
  sessionId, holeCards, board, format = 'Cash', potType = 'SRP', heroPos = 'BTN',
  grade = 'best', gtoScore = 100, evLossBb = 0, evLossPotPct = 0, freqDiffPct = 0,
}: {
  sessionId: string
  holeCards: string
  board: string
  format?: string
  potType?: string
  heroPos?: string
  grade?: PracticeGrade
  gtoScore?: number
  evLossBb?: number
  evLossPotPct?: number
  freqDiffPct?: number
}): PracticeHandWrite & { decision: PracticeDecisionInput } {
  const street = board.length >= 10 ? 'river' : board.length >= 8 ? 'turn' : board.length >= 6 ? 'flop' : 'preflop'
  return {
    writeKey: crypto.randomUUID(),
    sessionId, format, potType, heroPos, holeCards, board,
    revision: 1,
    status: 'in_progress',
    actions: [{ street, actor: heroPos, label: 'Check', code: 'X', potBb: 2, isHero: true }],
    decision: {
      writeKey: crypto.randomUUID(), actionIndex: 0, board, grade, gtoScore, evLossBb, evLossPotPct, freqDiffPct,
      spotUrl: '/study/strategy',
    },
  }
}
