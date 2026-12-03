import type { SpotAction } from '../../../../data/public/gto-library-types.ts'
import type { SpotSolutionModel } from '../../../../data/public/spot-solution.ts'
import { studyCopy } from '../copy.ts'
import type { LocaleCode } from '../../../../ui/public/i18n/i18n.ts'

export function betSizeColor(potPercent: number): string {
  if (potPercent <= 50) return 'var(--clr-small)'
  if (potPercent <= 75) return 'var(--clr-medium)'
  if (potPercent <= 100) return 'var(--clr-large)'
  return 'var(--clr-overbet)'
}

export function getActionColor({ kind, code }: Pick<SpotAction, 'kind' | 'code'>): string {
  if (kind === 'fold') return 'var(--clr-F)'
  if (kind === 'call') return 'var(--clr-C)'
  if (kind === 'check') return 'var(--clr-X)'
  if (kind === 'allin') return 'var(--clr-overbet)'
  if (kind === 'bet') {
    const match = /^B(\d+(?:\.\d+)?)$/.exec(code)
    if (match) return betSizeColor(Number(match[1]))
  }
  return 'var(--clr-R1)'
}

function raiseSize(action: SpotAction): number {
  if (action.sizeBb != null && Number.isFinite(action.sizeBb)) return action.sizeBb
  // Older packed actions may only encode their size in the action code.
  const encoded = /^R(\d+(?:\.\d+)?)$/.exec(action.code)
  return encoded ? Number(encoded[1]) : NaN
}

export function actionColorMap(actions: readonly SpotAction[]): Record<string, string> {
  const raiseSizes = [...new Set(actions.filter((action) => action.kind === 'raise').map(raiseSize).filter(Number.isFinite))]
    .sort((a, b) => a - b)
  const raiseColors = new Map(raiseSizes.map((size, index) => {
    const tint = raiseSizes.length > 1 ? 32 * (1 - index / (raiseSizes.length - 1)) : 0
    return [size, tint > 0 ? `color-mix(in srgb, var(--clr-R1), white ${tint.toFixed(2)}%)` : 'var(--clr-R1)']
  }))

  const map: Record<string, string> = {}
  for (const action of actions) {
    map[action.code] = action.kind === 'raise'
      ? raiseColors.get(raiseSize(action)) ?? getActionColor(action)
      : getActionColor(action)
  }
  return map
}

export function buildMatrixGradient(probs: Record<string, number>, actions: readonly SpotAction[]): string {
  const colorByCode = actionColorMap(actions)
  // Order left-to-right: aggressive largest-to-smallest -> call -> check -> fold
  const orderWeight = (a: SpotAction, idx: number) => {
    if (a.kind === 'allin') return 0
    if (a.kind === 'raise' || a.kind === 'bet') return 100 - idx
    if (a.kind === 'call') return 200
    if (a.kind === 'check') return 300
    return 400
  }
  const ordered = [...actions]
    .map((a, idx) => ({ a, idx, p: Math.max(0, probs[a.code] ?? 0) }))
    .filter((item) => item.p > 0.0005)
    .sort((u, v) => orderWeight(u.a, u.idx) - orderWeight(v.a, v.idx))

  const total = ordered.reduce((acc, x) => acc + x.p, 0)
  if (total <= 0) return 'var(--palette-paper-elevation4)'

  let cursor = 0
  const stops: string[] = []
  for (const item of ordered) {
    const start = cursor
    const pct = (item.p / total) * 100
    cursor = Math.min(100, start + pct)
    const clr = colorByCode[item.a.code] ?? 'var(--clr-R1)'
    stops.push(`${clr} ${start.toFixed(2)}%`, `${clr} ${cursor.toFixed(2)}%`)
  }
  return `linear-gradient(90deg, ${stops.join(', ')})`
}

export function studyHandCoverageNote(spot: SpotSolutionModel, hand: string, boardBlocked: boolean, locale: LocaleCode): string | undefined {
  const copy = studyCopy(locale).coverage
  const coverage = spot.handCoverage?.[hand]
  if (coverage) return copy.solved(coverage.solved, coverage.input)
  if ((spot.matrix[hand]?.combos ?? 0) > 0) return undefined
  if (boardBlocked) return copy.boardBlocked
  if (spot.fullTreeEvidence) return spot.handCoverage ? copy.outsideInput : copy.fullTreeMissing
  if (spot.gtoLibrarySource) return copy.libraryMissing
  if (spot.handCoverage) return copy.rangeBlocked
  return copy.noData
}
