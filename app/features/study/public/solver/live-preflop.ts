import type { LivePreflopAlgorithm, LivePreflopProgress, LivePreflopResult } from '../../../../data/public/live-preflop.ts'
import type { MatrixCell, SpotAction } from '../../../../data/public/gto-library-types.ts'
import type { SpotSolutionModel } from '../../../../data/public/spot-solution.ts'

export type StudyPreflopAlgorithm = LivePreflopAlgorithm | 'fast'

export const PREFLOP_ALGORITHM_LABELS: Record<StudyPreflopAlgorithm, string> = {
  sample: 'sample（MCCFR + CFR+）',
  mccfr: 'MCCFR（Vanilla）',
  fast: '快速 CFR+（摊牌近似）',
}

export function formatLivePreflopProgress(progress: LivePreflopProgress, algorithm: LivePreflopAlgorithm): string {
  const phase = progress.phase === 'train'
    ? `训练 ${progress.completed.toLocaleString('zh-CN')} / ${progress.target.toLocaleString('zh-CN')} 轮`
    : `评估 ${progress.deals.toLocaleString('zh-CN')} 次发牌`
  return `实时采样中 · ${PREFLOP_ALGORITHM_LABELS[algorithm]} · 种子 ${progress.seed}/2 · ${phase}`
}

export function livePreflopSpot(preview: SpotSolutionModel, result: LivePreflopResult): SpotSolutionModel {
  const actions = result.actions.map((action): SpotAction => {
    const base = { totalFreq: 0, combosCount: 0 }
    if (action === 'fold') return { ...base, code: 'F', label: 'Fold', kind: 'fold', sizeBb: null }
    if (action === 'check') return { ...base, code: 'X', label: 'Check', kind: 'check', sizeBb: null }
    if (action === 'call') return { ...base, code: 'C', label: 'Call', kind: 'call', sizeBb: result.callBb }
    const sizeBb = Number(action.slice(6))
    if (sizeBb === result.allInToBb) return { ...base, code: 'RAI', label: `Allin ${sizeBb}`, kind: 'allin', sizeBb }
    return { ...base, code: `R${sizeBb}`, label: `Raise ${sizeBb}`, kind: 'raise', sizeBb }
  })
  const matrix = { ...preview.matrix }
  const plo = result.variant !== 'nlhe'
  const ploBuckets: Record<string, MatrixCell> = {}
  const physicalCombos = (hand: string) => hand.length === 2 ? 6 : hand.endsWith('s') ? 4 : 12
  const maxMassPerCombo = Math.max(...result.rows.map((row) => row.mass / physicalCombos(row.hand)))
  const publishedMass = result.rows.reduce((total, row) => total + row.mass, 0)
  let avgEv = 0
  let avgEq = 0
  let comboCount = 0
  for (const row of result.rows) {
    const combos = plo ? Math.round(row.mass * result.evidence.evaluationIterations * result.evidence.seeds.length)
      : physicalCombos(row.hand)
    const reach = plo ? 1 : row.mass / combos / maxMassPerCombo
    const mass = row.mass / publishedMass
    const cell: MatrixCell = { hand: row.hand, combos, reach, ev: 0, eq: row.equity, eqr: 0, probs: {}, actionEvs: {} }
    for (const [i, action] of actions.entries()) {
      const p = row.probs[i]!
      const ev = row.evs[i]!
      action.totalFreq += mass * p
      action.combosCount += combos * reach * p
      cell.probs[action.code] = p
      cell.actionEvs[action.code] = ev
      cell.ev += p * ev
    }
    if (plo) ploBuckets[row.hand] = cell
    else matrix[row.hand] = cell
    comboCount += combos
    avgEq += mass * cell.eq
    avgEv += mass * cell.ev
  }
  return {
    ...preview, potBb: result.potBb, stackBb: result.stackBb, actions, matrix, avgEq, avgEv,
    heroRangeCount: comboCount, solvedInBrowser: true, solverBackend: 'wasm_sampled_mccfr', preflopActionPreview: false,
    livePreflopEvidence: result.evidence, ...(plo ? { ploBuckets } : {}),
  }
}
