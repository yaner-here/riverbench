export interface PreflopSizeOverride<Size> {
  publicHistory: string
  sizes: readonly Size[]
}

export const maxPreflopSizeOverrides = 4096
export const maxPreflopSizes = 256
export const maxPreflopSizeChips = 1_000_000_000_000

const actionSegment = /^([0-9])=(?:fold|check|call|raise:([1-9][0-9]*))$/

export function validatePreflopSizeHistory(history: string, seatCount: number) {
  if (history === '') return
  const segments = history.slice(1).split('/')
  if (history.length >= 512 || !history.startsWith('/') || /\s/.test(history) || segments.some((segment) => {
    const action = actionSegment.exec(segment)
    return !action || Number(action[1]) >= seatCount || (action[2] !== undefined && Number(action[2]) > maxPreflopSizeChips)
  })) throw new Error('Invalid preflop sizing public history')
}

export function rebasePreflopSizes<Size>(rules: readonly PreflopSizeOverride<Size>[], history: string) {
  return rules.filter(({ publicHistory }) => publicHistory === history || publicHistory.startsWith(`${history}/`))
    .map(({ publicHistory, sizes }) => ({ publicHistory: publicHistory.slice(history.length), sizes }))
}

/** Read a v2 preflop size block when present, leaving the utility tail untouched. */
export function readPreflopSizes(state: {
  peek(): string | undefined
  word(): string
  expect(label: string): void
}, seatCount: number, isPreflop: boolean): PreflopSizeOverride<string>[] {
  if (state.peek() !== 'preflop_sizes') return []
  const readCount = (label: string, maximum: number) => {
    const token = state.word()
    const count = Number(token)
    if (!/^[0-9]+$/.test(token) || count > maximum) throw new Error(`Invalid ${label}`)
    return count
  }
  state.expect('preflop_sizes')
  const count = readCount('preflop sizing override count', maxPreflopSizeOverrides)
  if (count > 0 && !isPreflop) throw new Error('Preflop sizing overrides require a preflop model')
  const histories = new Set<string>()
  const rules: PreflopSizeOverride<string>[] = []
  for (let index = 0; index < count; index++) {
    state.expect('preflop_size')
    const token = state.word()
    const publicHistory = token === '-' ? '' : token
    validatePreflopSizeHistory(publicHistory, seatCount)
    if (histories.has(publicHistory)) throw new Error('Duplicate preflop sizing public history')
    histories.add(publicHistory)
    const sizeCount = readCount('preflop override size count', maxPreflopSizes)
    const sizes = new Set<string>()
    for (let sizeIndex = 0; sizeIndex < sizeCount; sizeIndex++) {
      const kind = state.word()
      if (kind === 'allin') {
        sizes.add(kind)
        continue
      }
      if (kind !== 'to' && kind !== 'pot') throw new Error('Unknown preflop override size kind')
      const token = state.word()
      const amount = Number(token)
      const valid = kind === 'to' ? /^[0-9]+$/.test(token) && amount <= maxPreflopSizeChips :
        /^[+]?(?:[0-9]+(?:\.[0-9]*)?|\.[0-9]+)(?:[eE][+-]?[0-9]+)?$/.test(token) && Number.isFinite(amount)
      if (!valid || amount <= 0) throw new Error('Invalid preflop override size amount')
      sizes.add(`${kind}:${amount}`)
    }
    rules.push({ publicHistory, sizes: [...sizes].sort() })
  }
  return rules.sort((a, b) => {
    if (a.publicHistory < b.publicHistory) return -1
    if (a.publicHistory > b.publicHistory) return 1
    return 0
  })
}
