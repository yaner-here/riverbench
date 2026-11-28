import type { HandHistoryRow } from './analyze-types.ts'

export function createReplaySelection(options: {
  fetchHand: (id: string) => Promise<HandHistoryRow>
  showHand: (hand: HandHistoryRow | null) => void
  showError: () => void
  signal: AbortSignal
}) {
  let revision = 0
  return {
    select(hand: HandHistoryRow | null) {
      revision++
      options.showHand(hand)
    },
    async load(id: string) {
      const request = ++revision
      try {
        const hand = await options.fetchHand(id)
        if (request === revision && !options.signal.aborted) options.showHand(hand)
      } catch {
        if (request === revision && !options.signal.aborted) options.showError()
      }
    },
  }
}
