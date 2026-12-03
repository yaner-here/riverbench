import { grid } from '../poker.js'

export function gradeRangeBuilderGrid(
  userProbs: Record<string, Record<string, number>>,
  gtoMatrix: Record<string, { probs: Record<string, number>; reach?: number; combos?: number }>,
  difficulty: 'easy' | 'medium' | 'hard' | 'exact' = 'medium',
): { accuracyPct: number; mistakes: Array<{ hand: string; delta: number }>; gradedCells: number } {
  const stepTol = difficulty === 'exact' ? 0 : difficulty === 'easy' ? 0.35 : difficulty === 'medium' ? 0.18 : 0.06
  const mistakes: Array<{ hand: string; delta: number }> = []
  let errSum = 0
  let count = 0

  for (const hc of grid) {
    const gtoCell = gtoMatrix[hc]
    const gto = gtoCell?.probs
    if (!gto) continue
    const usr = userProbs[hc] ?? {}
    const gtoActive =
      (gtoCell.reach ?? 0) > 0 ||
      (gtoCell.combos ?? 0) > 0 ||
      Object.values(gto).some((p) => Number(p) > 0)
    const userActive = Object.values(usr).some((p) => Number(p) > 0)
    if (!gtoActive && !userActive) continue
    let cellErr = 0
    for (const [act, pGto] of Object.entries(gto)) {
      const pUsr = Number(usr[act] ?? 0)
      cellErr += Math.abs(pUsr - pGto) * 0.5
    }
    count++
    const penalized = cellErr <= stepTol ? 0 : cellErr
    errSum += penalized
    const delta = Number((cellErr * 100).toFixed(1))
    if (difficulty === 'exact' ? delta > 0 : penalized > 0.25) mistakes.push({ hand: hc, delta })
  }
  const accuracyPct = count > 0 ? Math.max(0, Number(((1 - errSum / count) * 100).toFixed(1))) : 100
  mistakes.sort((a, b) => b.delta - a.delta)
  return { accuracyPct, mistakes: mistakes.slice(0, 25), gradedCells: count }
}
