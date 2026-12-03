/** Expand Broadway+ shorthand like AQs+ or ATo+ into explicit classes supported by poker.js parseRange */
export function normalizeRangeTextForCfr(input: string): string {
  const rankOrder = 'AKQJT98765432'
  return String(input ?? '')
    .split(/[\s,;]+/)
    .filter(Boolean)
    .flatMap((token) => {
      const m = /^([2-9tjqka])([2-9tjqka])([so])\+(?::([0-9.]+))?$/i.exec(token)
      if (!m) return [token]
      const hi = m[1]!.toUpperCase()
      const lo = m[2]!.toUpperCase()
      const kind = m[3]!.toLowerCase()
      const weight = m[4] ? `:${m[4]}` : ''
      const hiIdx = rankOrder.indexOf(hi)
      const loIdx = rankOrder.indexOf(lo)
      if (hiIdx < 0 || loIdx <= hiIdx) return [token]
      const expanded: string[] = []
      for (let i = loIdx; i > hiIdx; i--) {
        expanded.push(`${hi}${rankOrder[i]}${kind}${weight}`)
      }
      return expanded
    })
    .join(',')
}
