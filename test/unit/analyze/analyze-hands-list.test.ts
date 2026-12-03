import { expect, test } from 'bun:test'
import { createDefaultFilterState } from '../../../app/features/analyze/public/filters/filter-state.ts'
import { buildFilteredHandsCsv, buildHandsCsv } from '../../../app/features/analyze/public/hands/export-csv.ts'
import { makeSampleHand } from '../../fixtures/analyze-hand.ts'
import { applyClientRangeRefinements } from '../../../app/features/analyze/public/filters/filter-state.ts'

test('CSV export consumes every filtered page and writes one header', async () => {
  const ids = Array.from({ length: 501 }, (_, index) => `hand-${index}`)
  const sizes: number[] = []
  const chunks = await buildFilteredHandsCsv(ids, async (pageIds) => {
    sizes.push(pageIds.length)
    return pageIds.toReversed().map((id) => makeSampleHand({ id }))
  })
  expect(sizes).toEqual([500, 1])
  expect(chunks.join('').trimEnd().split('\r\n').slice(1).map((row) => row.split(',')[0])).toEqual(ids.map((id) => `"${id}"`))
  expect(await buildFilteredHandsCsv([], async () => [])).toEqual([])
  await expect(buildFilteredHandsCsv(['deleted'], async () => [])).rejects.toThrow('手牌列表已变化')
})

test('CSV escapes formula text and preserves numeric losses', () => {
  const csv = buildHandsCsv([makeSampleHand({ note: '=SUM(A1:A2)', tag: '+evil', winLossBb: -15.5 })])
  expect(csv).toContain(`"'=SUM(A1:A2)"`)
  expect(csv).toContain(`"'+evil"`)
  expect(csv).toContain(`"-15.5"`)
  expect(csv).not.toContain(`"'-15.5"`)
})

test('effective stack buckets include the lower part and exclude the next boundary', () => {
  const f = createDefaultFilterState()
  f.effStackBuckets = [10]
  const matched = applyClientRangeRefinements(
    [makeSampleHand({ id: 'in', effStackBb: 10.6 }), makeSampleHand({ id: 'out', effStackBb: 11.0 })],
    f,
  )
  expect(matched.map((r) => r.id)).toEqual(['in'])
})
