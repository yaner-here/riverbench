import { POSTFLOP_SEAT_ORDER } from '../../../../data/public/hand-progression/positions.ts'
import { parseRange } from '../../../../data/public/poker.js'
import { STUDY_STREETS, type StudyStreet } from '../solver/settings.ts'
import type { StudyRangesByStreet } from './range-overview.tsx'

export const STUDY_SEAT_RANGE_KEY_PREFIX = 'riverbench.study-seat-ranges.v1.'

function seatRangeKey(street: StudyStreet, seat: string) {
  return `${STUDY_SEAT_RANGE_KEY_PREFIX}${street}.${seat}`
}

export function readStudySeatRanges(storage: Storage): StudyRangesByStreet {
  const ranges: StudyRangesByStreet = { preflop: {}, flop: {}, turn: {}, river: {} }
  for (const street of STUDY_STREETS) {
    for (const seat of POSTFLOP_SEAT_ORDER) {
      const range = storage.getItem(seatRangeKey(street, seat))?.trim()
      if (!range) continue
      try {
        if (range === '*' || parseRange(range).length > 0) ranges[street][seat] = range
      } catch {
        // Ignore a malformed saved range without dropping the other seats' ranges.
      }
    }
  }
  return ranges
}

export function writeStudySeatRange(storage: Storage, street: StudyStreet, seat: string, range?: string) {
  const key = seatRangeKey(street, seat)
  if (range === undefined) storage.removeItem(key)
  else storage.setItem(key, range)
}
