import { parseStraddlePost } from './history.js'
import type { StoredReplayStep } from './hand-history-types.ts'

const VOLUNTARY = new Set(['fold', 'check', 'call', 'bet', 'raise'])

// Earlier imports recorded explicit straddles in the raw history but omitted the replay event.
export function restoreStraddles<T extends StoredReplayStep>(steps: T[], rawText?: string): Array<T | StoredReplayStep> {
  if (!rawText || !/\bstraddle/i.test(rawText) || steps.some(({ type }) => type === 'straddle')) return steps
  const preflop = rawText.split(/^\*{3}\s*(?:FLOP|TURN|RIVER|SHOW DOWN|SHOWDOWN|SUMMARY)\b/im, 1)[0]
  const posts = preflop.split(/\r?\n/).flatMap((line) => {
    const post = parseStraddlePost(line.trim())
    return post ? [post] : []
  })
  if (!posts.length) return steps
  const firstDecision = steps.findIndex(({ street, type }) => street !== 'preflop' || VOLUNTARY.has(type))
  const index = firstDecision < 0 ? steps.length : firstDecision
  return [...steps.slice(0, index), ...posts, ...steps.slice(index)]
}
