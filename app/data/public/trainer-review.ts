export interface TrainerDecisionReview {
  hole: string[]
  hero: string
  villain: string
  pot: number
  heroStack: number
  villainStack: number
  toCall: number
  potType: string
  source: 'precomputed' | 'browser-cfr'
  granularity: 'combo' | 'hand-class'
  solutionId: string
  algorithm?: string
  ranges: Record<string, string>
  actions: { label: string; probability: number; ev: number }[]
}

export function readTrainerReview(hash: string): TrainerDecisionReview | undefined {
  const encoded = new URLSearchParams(hash.replace(/^#/, '')).get('decision')
  if (!encoded) return
  try {
    const d = JSON.parse(encoded)
    if (!d || !Array.isArray(d.hole) || ![2, 4, 5].includes(d.hole.length) ||
      !d.hole.every((c: unknown) => typeof c === 'string' && /^[2-9TJQKA][cdhs]$/.test(c)) ||
      new Set(d.hole).size !== d.hole.length || ![d.hero, d.villain, d.potType, d.solutionId].every(x => typeof x === 'string') ||
      (d.algorithm !== undefined && typeof d.algorithm !== 'string') ||
      ![d.pot, d.heroStack, d.villainStack, d.toCall].every(x => Number.isFinite(x) && x >= 0) ||
      !['precomputed', 'browser-cfr'].includes(d.source) || !['combo', 'hand-class'].includes(d.granularity) ||
      !d.ranges || typeof d.ranges !== 'object' || Array.isArray(d.ranges) || !Object.values(d.ranges).every(x => typeof x === 'string') ||
      !Array.isArray(d.actions) || !d.actions.length || !d.actions.every((a: TrainerDecisionReview['actions'][number]) =>
        a && typeof a.label === 'string' && Number.isFinite(a.ev) && Number.isFinite(a.probability) &&
        a.probability >= 0 && a.probability <= 1)) return
    return d
  } catch { return }
}
