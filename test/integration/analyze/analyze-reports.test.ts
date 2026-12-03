import { afterEach, beforeEach, expect, test } from 'bun:test'
import type {
  AnalysisBatchRecord,
  GtoReportMetricRow,
  HandHistoryRecord,
  HandResultsSummary,
  HandStatsSummary,
} from '../../../app/data/public/hand-history-types.ts'
import type { GtoSpotPayload } from '../../../app/data/public/gto-library-types.ts'
import { createDrizzleStorageContext } from '../../../app/data/storage/index.ts'
import { createAppRouter } from '../../../app/router.ts'
import { routes } from '../../../app/routes.ts'
import {
  BB_ISO_HAND, CASH_HAND, LIMP_RERAISE_HAND, MULTIWAY_ALL_IN_HAND, OMAHA_HAND, SHORT_MTT_HAND,
} from '../../fixtures/analyze-reports-histories.ts'

let storage: ReturnType<typeof createDrizzleStorageContext>
let app: ReturnType<typeof createAppRouter>

beforeEach(() => {
  storage = createDrizzleStorageContext({ workbenchDbPath: ':memory:', gtoDbPath: ':memory:', seedDefaults: true })
  app = createAppRouter({ storage })
})
afterEach(() => storage.close())

async function request<T>(path: string, body: unknown, method = 'POST'): Promise<T> {
  const response = await app.fetch(new Request(new URL(path, 'http://127.0.0.1'), {
    method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  }))
  if (!response.ok) throw new Error(`${response.status} ${await response.text()}`)
  return await response.json() as T
}

async function upload(text: string): Promise<HandHistoryRecord> {
  const { hands } = await request<{ hands: HandHistoryRecord[] }>(
    routes.workbenchApi.hhUpload.href(), { text, filename: 'reports-fixture.txt' },
  )
  expect(hands).toHaveLength(1)
  return hands[0]!
}

async function reports(body: object) {
  const { metrics } = await request<{ metrics: GtoReportMetricRow[] }>(routes.workbenchApi.hhReports.href(), body)
  return Object.fromEntries(metrics.map((metric) => [metric.statKey, metric]))
}

test('report benchmark checks actual format and variant and is weighted by eligible positions', async () => {
  const cash = await upload(CASH_HAND)
  const tournament = await upload(SHORT_MTT_HAND)
  const omaha = await upload(OMAHA_HAND)

  expect(cash.format).toBe('Cash')
  expect(tournament.format).toBe('MTT')
  expect(tournament.playersCount).toBe(2)
  expect((await reports({ filter: { formats: ['MTT'] } })).VPIP).toMatchObject({
    sampleCount: 1, heroPct: 100, gtoPct: null, diffPct: null,
  })
  expect((await reports({ variant: 'nlholdem', filter: { playersCounts: [2] } })).VPIP).toMatchObject({
    sampleCount: 2, gtoPct: null,
  })
  expect((await reports({ variant: 'nlholdem', filter: { batchId: omaha.batchId } })).VPIP).toMatchObject({
    sampleCount: 0, gtoPct: null,
  })
  expect((await reports({ variant: 'plo', filter: { batchId: omaha.batchId } })).VPIP).toMatchObject({
    sampleCount: 1, gtoPct: null,
  })
  const btn = (await reports({ filter: { batchId: cash.batchId, heroPositions: ['BTN'] } })).VPIP!
  expect(btn).toMatchObject({ sampleCount: 1, gtoPct: 82, diffPct: 18 })
  expect(btn.byPosition.find((row) => row.pos === 'BTN')).toMatchObject({ gtoPct: 82, diffPct: 18 })
})

test('only metrics and positions backed by library samples get a library benchmark label', async () => {
  const hand = await upload(CASH_HAND)
  storage.gto.hasData = () => true
  storage.gto.getSpotSolution = ({ preflopActions, board }) => preflopActions === '' && !board
    ? { actions: [{ kind: 'raise', totalFreq: 0.6 }, { kind: 'fold', totalFreq: 0.4 }] } as GtoSpotPayload
    : null
  const { RFI, VPIP, FLOP_CBET, RIVER_CBET } = await reports({ filter: { batchId: hand.batchId } })
  expect(RFI).toMatchObject({ gtoPct: 60, benchmarkLabel: expect.stringContaining('预计算 GTO 库实算') })
  expect(RFI!.byPosition.find((row) => row.pos === 'BTN')).toMatchObject({ benchmarkSource: 'library' })
  expect(VPIP).toMatchObject({ gtoPct: 82, benchmarkLabel: expect.stringContaining('理论参考') })
  expect(FLOP_CBET!.benchmarkLabel).toContain('理论参考')
  expect(RIVER_CBET).toMatchObject({ gtoPct: 45, benchmarkLabel: expect.stringContaining('理论参考') })
})

test('counts a limp-reraise opportunity and excludes BB from limp opportunities', async () => {
  const reraise = await upload(LIMP_RERAISE_HAND)
  const iso = await upload(BB_ISO_HAND)
  expect((await reports({ filter: { batchId: reraise.batchId } })).THREE_BET).toMatchObject({
    sampleCount: 1, heroPct: 100,
  })
  expect((await reports({ filter: { batchId: iso.batchId } })).LIMP).toMatchObject({
    sampleCount: 0, diffPct: null,
  })
})

test('does not expose a fabricated heads-up EV for a multiway preflop all-in, including legacy rows', async () => {
  const { batch, hands: [hand] } = await request<{ batch: AnalysisBatchRecord; hands: [HandHistoryRecord] }>(
    routes.workbenchApi.hhUpload.href(), { text: MULTIWAY_ALL_IN_HAND, filename: 'multiway.txt' },
  )
  expect(hand.winLossBb).toBe(20)
  expect(hand.allInEvBb).toBeNull()
  expect(batch).toMatchObject({ netWonBb: 20, allInEvBb: null })

  const report = (batchId: string) => request<HandResultsSummary>(routes.workbenchApi.hhHandsResults.href(), { batchId })
  const current = await report(hand.batchId)
  expect(current).toMatchObject({ handsCount: 1, netWonBb: 20, allInEvBb: null })
  expect(current.series[0]).toMatchObject({ cumWonBb: 20, cumEvBb: null })
  expect(current.recentHands[0]!.allInEvBb).toBeNull()

  const replay = JSON.parse(hand.replayJson)
  delete replay.allInEvUnavailable
  const legacyBatch = storage.analysis.createBatch(hand.userId, {
    source: hand.site, filename: 'legacy.txt', handCount: 1, gradedCount: 0,
    avgGtoScore: 0, netWonBb: 20, allInEvBb: 17.36, status: 'completed',
  })
  storage.analysis.insertHands(hand.userId, legacyBatch.id, [{
    ...hand, externalHandId: 'legacy-preflop-all-in', allInEvBb: 17.36, replayJson: JSON.stringify(replay),
  }])
  const legacy = await report(legacyBatch.id)
  expect(legacy.recentHands[0]!.allInEvBb).toBeNull()
  expect(legacy.allInEvBb).toBeNull()

  const known = await upload(CASH_HAND)
  const { results } = await request<{ results: AnalysisBatchRecord[] }>(
    routes.workbenchApi.hhBatchesList.href(), undefined, 'GET',
  )
  expect(results.find((row) => row.id === batch.id)?.allInEvBb).toBeNull()
  expect(results.find((row) => row.id === legacyBatch.id)?.allInEvBb).toBeNull()
  expect(results.find((row) => row.id === known.batchId)?.allInEvBb).toBe(known.allInEvBb)

  const sidePot = await upload(MULTIWAY_ALL_IN_HAND
    .replace('#876543225', '#876543226')
    .replace('C: calls $9', 'C: raises $20 to $30\nB: raises $60 to $90\nC: folds\nUncalled bet ($60) returned to B')
    .replace('\nB: bets $2\nC: folds\nUncalled bet ($2) returned to B', '')
    .replace('A collected $30 from pot', 'A collected $30 from main pot\nB collected $40 from side pot')
    .replace('Total pot $30 |', 'Total pot $70 Main pot $30. Side pot $40. |'))
  expect(sidePot.winLossBb).toBe(20)
  expect(sidePot.allInEvBb).toBeNull()
})

test('distinguishes ungraded statistics from measured zero', async () => {
  const hand = await upload(CASH_HAND)
  const getStats = () => request<HandStatsSummary>(routes.workbenchApi.hhHandStatistics.href(), { batchId: hand.batchId })
  const initial = await getStats()
  expect(initial).toMatchObject({ handsCount: 1, movesCount: 4, gtoScorePct: null, avgEvLossPer100HandsBb: null })
  expect(initial.byPosition.find((row) => row.key === 'BTN')).toMatchObject({ gtoScorePct: null, avgEvLossBb: null })
  await request(routes.workbenchApi.hhHandsGrade.href(), {
    id: hand.id, gtoScore: 0, evLossBb: 0, evLossPct: 0, freqDiffPct: 0, gtoResult: 'best', status: 'solved',
  }, 'PATCH')
  const graded = await getStats()
  expect(graded).toMatchObject({ gtoScorePct: 0, avgEvLossPer100HandsBb: 0, evLossPer100MistakesBb: null })
  expect(graded.byPosition.find((row) => row.key === 'BTN')).toMatchObject({ gtoScorePct: 0, avgEvLossBb: 0 })
})
