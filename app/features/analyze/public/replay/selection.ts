
import type { HandHistoryRecord } from '../../../../data/public/hand-history-types.ts'

export function createReplaySelection(options: {
  fetchHand: (id: string) => Promise<HandHistoryRecord>
  showHand: (hand: HandHistoryRecord | null) => void
  showError: () => void
  signal: AbortSignal
}) {
  let revision = 0
  return {
    select(hand: HandHistoryRecord | null) {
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
