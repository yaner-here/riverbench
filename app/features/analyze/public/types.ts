export type AnalyzeSection = 'hands' | 'reports' | 'uploads'

export interface QuotaSummary {
  usedHands: number
  limitHands: number
  totalHands: number
  totalMoves: number
  correctMoves: number
  mistakeMoves: number
}
