/** @jsxImportSource remix/component */
import { Database } from 'bun:sqlite'
import { describe, expect, spyOn, test } from 'bun:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { RemixNode } from 'remix/component'
import { renderToStream } from 'remix/component/server'
import { buildHandBrowserCfrSpot, gradeHandWithBrowserCfr } from '../../../app/features/analyze/public/replay/cfr-grading.ts'
import { HandsTableView } from '../../../app/features/analyze/public/hands/hands-view.tsx'
import { HandReplayDrawer } from '../../../app/features/analyze/public/replay/drawer.tsx'
import { ReportsView } from '../../../app/features/analyze/public/reports/gto-reports.tsx'
import { ResultsView } from '../../../app/features/analyze/public/reports/results-view.tsx'
import { buildApiFilterPayload, createDefaultFilterState } from '../../../app/features/analyze/public/filters/filter-state.ts'
import { buildFilteredHandsCsv } from '../../../app/features/analyze/public/hands/export-csv.ts'
import { parseHandGrading, parseHandReplay } from '../../../app/features/analyze/public/replay/hand-replay.ts'
import { DEMO_BATCHES } from '../../../app/features/analyze/public/uploads/demo-hands.ts'
import { DEFAULT_COLUMNS } from '../../../app/features/analyze/public/hands/hand-columns.ts'
import { importMultiFormatHands } from '../../../app/data/hand-history-importer.ts'
import { SAMPLE_POKERSTARS_HAND } from '../../fixtures/sample-hand-history.ts'
import { openGtoLibrarySqlite } from '../../../app/data/storage/drizzle/connection.ts'
import { gtoGameModes } from '../../../app/data/storage/drizzle/gto-schema.ts'
import { createDrizzleStorageContext } from '../../../app/data/storage/index.ts'
import type { GtoReportMetricRow, HandHistoryRecord, HandResultsSummary } from '../../../app/data/public/hand-history-types.ts'
import { createAppRouter } from '../../../app/router.ts'
import { routes } from '../../../app/routes.ts'
import { emptyGto } from '../../fixtures/empty-gto.ts'

const resolveClientEntry = async (_id: string, component: { name: string }) => ({
  href: '/test/analyze.js',
  exportName: component.name,
  importMap: { imports: {} },
  preloads: [],
})

async function renderHtml(node: RemixNode) {
  return await new Response(renderToStream(node, { resolveClientEntry })).text()
}

function withIsolatedApp(
  run: (ctx: {
    app: ReturnType<typeof createAppRouter>
    storage: ReturnType<typeof createDrizzleStorageContext>
    wbPath: string
  }) => Promise<void>,
) {
  const dir = mkdtempSync(join(tmpdir(), 'rw-analyze-biz-'))
  const gtoPath = join(dir, 'gto.sqlite')
  const wbPath = join(dir, 'wb.sqlite')

  const gtoSeed = openGtoLibrarySqlite(gtoPath, { readonly: false })
  try {
    gtoSeed.db
      .insert(gtoGameModes)
      .values({
        modeKey: 'Cash6mGeneral_6mNL50R50',
        variant: 'nlholdem',
        format: 'Cash',
        gameType: 'regular',
        players: 6,
        stackBb: 100,
        treeStyle: 'General',
        stakes: 'NL50',
        openSize: '2.5x',
        cashDrop: 'none',
        name: 'Cash • 6Max • NL50',
        isDefault: 1,
        nodeCount: 0,
        spotCount: 0,
      })
      .run()
  } finally {
    gtoSeed.sqlite.close()
  }

  const storage = createDrizzleStorageContext({
    workbenchDbPath: wbPath,
    gtoDbPath: gtoPath,
    readonlyGto: true,
    seedDefaults: true,
  })
  const app = createAppRouter({ storage })
  return run({ app, storage, wbPath }).finally(() => {
    storage.close()
    Bun.gc(true)
    try {
      rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 })
    } catch {}
  })
}

describe('Analyze import, reports and grading integration', () => {
  test('imports matching hand numbers from separate sites and deduplicates within each site', async () => {
    await withIsolatedApp(async ({ app }) => {
      const pokerStars = SAMPLE_POKERSTARS_HAND
      const ggPoker = pokerStars.replace('PokerStars Hand', 'GGPoker Poker Hand').replaceAll('As Kd', 'Kh Qd')
      const upload = (text: string) => app.fetch(new Request('http://127.0.0.1/hand-history/upload/', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text }),
      }))

      const response = await upload([pokerStars, ggPoker, pokerStars].join('\n\n'))
      expect(response.status).toBe(201)
      const imported = await response.json()
      expect(imported.hands.map((hand: HandHistoryRecord) => [hand.site, hand.externalHandId, hand.holeCards]))
        .toEqual([['PokerStars', '876543210', 'AsKd'], ['GGPoker', '876543210', 'KhQd']])
      expect(imported.warnings).toContain('跳过 1 个重复牌谱编号。')
      expect((await upload(ggPoker)).status).toBe(409)
    })
  })

  test('exports the same hand IDs in snapshot order after a score changes between requests', async () => {
    await withIsolatedApp(async ({ app, storage }) => {
      const actor = storage.users.findByEmail('player@example.com')!
      const draft = importMultiFormatHands(SAMPLE_POKERSTARS_HAND, emptyGto).hands[0]!
      const handDrafts = [91, 80, 70, 60].map((gtoScore, index) => ({
        ...draft, externalHandId: String(index), status: 'solved' as const, gtoScore,
      }))
      const imported = storage.analysis.importHands(actor.id, 'PokerStars', 'csv.txt', handDrafts)
      if (imported.status !== 'imported') throw new Error('CSV fixture import failed')
      const exportHands = async (body: object) => {
        const response = await app.fetch(new Request('http://127.0.0.1' + routes.workbenchApi.hhHandsExport.href(), {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
        }))
        expect(response.status).toBe(200)
        return response.json()
      }
      const { ids } = await exportHands({ sortBy: 'gtoScore', sortDir: 'desc' })
      expect(ids).toEqual(imported.hands.map(({ id }) => id))
      storage.analysis.updateHandGrade(actor.id, ids[3], {
        gtoScore: 100, evLossBb: 0, evLossPct: 0, freqDiffPct: 0, gtoResult: 'best', status: 'solved',
      })
      const csv = await buildFilteredHandsCsv(ids, async (pageIds) => (await exportHands({ ids: pageIds })).rows)
      expect(csv.join('').trimEnd().split('\r\n').slice(1).map((row) => row.split(',')[0])).toEqual(ids.map((id: string) => `"${id}"`))
    })
  })

  test('grading rejects a damaged replay without overwriting it', async () => {
    await withIsolatedApp(async ({ storage }) => {
      const { id: userId } = storage.users.findByEmail('player@example.com')!
      const draft = importMultiFormatHands(SAMPLE_POKERSTARS_HAND, emptyGto).hands[0]!
      const replayJson = '{broken'
      const imported = storage.analysis.importHands(userId, 'PokerStars', 'damaged.txt', [{
        ...draft, allInEvBb: 0, replayJson,
      }])
      if (imported.status !== 'imported') throw new Error('Damaged replay fixture import failed')
      const hand = imported.hands[0]!

      expect(() => storage.analysis.updateHandGrade(userId, hand.id, {
        gtoScore: 100, evLossBb: 0, evLossPct: 0, freqDiffPct: 0, gtoResult: 'best', status: 'solved', grading: {},
      })).toThrow(SyntaxError)
      expect(storage.analysis.getHand(userId, hand.id)).toMatchObject({
        replayJson, gtoScore: hand.gtoScore, status: hand.status,
      })
    })
  })

  test('rolls back a failed quota write and allows a clean upload retry', async () => {
    await withIsolatedApp(async ({ app, storage, wbPath }) => {
      const sqlite = new Database(wbPath)
      try {
        sqlite.exec(`CREATE TRIGGER fail_quota_write BEFORE INSERT ON quota_usage_logs
          BEGIN SELECT RAISE(ABORT, 'simulated write failure'); END`)
        const userId = storage.users.findByEmail('player@example.com')!.id
        const upload = () => app.fetch(new Request('http://127.0.0.1/hand-history/upload/', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text: SAMPLE_POKERSTARS_HAND }),
        }))
        const failed = await upload()
        expect(failed.status).toBe(400)
        expect(await failed.json()).toMatchObject({ error: expect.stringContaining('simulated write failure') })
        expect(storage.analysis.listBatches(userId)).toEqual([])
        expect(storage.analysis.getQuotaUsage(userId)).toMatchObject({ totalHands: 0, usedHands: 0 })

        sqlite.exec('DROP TRIGGER fail_quota_write')
        expect((await upload()).status).toBe(201)
        expect(storage.analysis.listBatches(userId)).toHaveLength(1)
        expect(storage.analysis.getQuotaUsage(userId)).toMatchObject({ totalHands: 1, usedHands: 1 })
      } finally {
        sqlite.close()
      }
    })
  })

  test('skips scoring duplicate and over-quota uploads but scores an admitted hand', async () => {
    await withIsolatedApp(async ({ app, storage }) => {
      const actor = storage.users.findByEmail('player@example.com')!
      storage.users.updateUser(actor.id, { monthlyHandLimit: 1 })
      const upload = (text: string) => app.fetch(new Request('http://127.0.0.1' + routes.workbenchApi.hhUpload.href(), {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text }),
      }))
      const lookup = spyOn(storage.gto, 'getSpotSolution')
      try {
        expect((await upload(SAMPLE_POKERSTARS_HAND)).status).toBe(201)
        expect(lookup).toHaveBeenCalled()
        lookup.mockClear()
        expect((await upload(SAMPLE_POKERSTARS_HAND)).status).toBe(409)
        expect((await upload(SAMPLE_POKERSTARS_HAND.replace('#876543210', '#876543211'))).status).toBe(403)
        expect(lookup).not.toHaveBeenCalled()
      } finally {
        lookup.mockRestore()
      }
    })
  })

  test('enforces XML rejection, cross-batch dedup, monthly quota limit, and non-refund on batch delete', async () => {
    await withIsolatedApp(async ({ app, storage }) => {
      // 1. Reject XML payload
      const xmlRes = await app.fetch(
        new Request('http://127.0.0.1/hand-history/upload/', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text: '<?xml version="1.0"?><session></session>', filename: 'test.xml' }),
        }),
      )
      expect(xmlRes.status).toBe(400)

      // 2. Upload 1 hand -> succeeds
      const up1 = await app.fetch(
        new Request('http://127.0.0.1/hand-history/upload/', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text: SAMPLE_POKERSTARS_HAND, filename: 's1.txt' }),
        }),
      )
      expect(up1.status).toBe(201)
      const up1Json = await up1.json()
      expect(up1Json.hands).toHaveLength(1)

      // 3. Re-upload exact same hand -> 409 duplicate rejected
      const dupRes = await app.fetch(
        new Request('http://127.0.0.1/hand-history/upload/', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text: SAMPLE_POKERSTARS_HAND, filename: 's1-copy.txt' }),
        }),
      )
      expect(dupRes.status).toBe(409)
      const dupJson = await dupRes.json()
      expect(dupJson.duplicateCount).toBe(1)

      // 4. Delete batch -> hands are gone, but monthly quota usedHands stays 1!
      const delRes = await app.fetch(
        new Request(`http://127.0.0.1/hand-history/analysis-batches/?id=${encodeURIComponent(up1Json.batch.id)}`, {
          method: 'DELETE',
        }),
      )
      expect(delRes.status).toBe(200)
      const quotaAfterDel = await (await app.fetch(new Request('http://127.0.0.1/hand-history/quota/'))).json()
      expect(quotaAfterDel.totalHands).toBe(0)
      expect(quotaAfterDel.usedHands).toBe(1)

      // 5. Set user monthly limit to 1 -> next upload must be rejected with 403
      const meJson = await (await app.fetch(new Request('http://127.0.0.1/auth/me/'))).json()
      storage.users.updateUser(meJson.user.id, { monthlyHandLimit: 1 })
      const overQuota = await app.fetch(
        new Request('http://127.0.0.1/hand-history/upload/', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text: SAMPLE_POKERSTARS_HAND, filename: 'over.txt' }),
        }),
      )
      expect(overQuota.status).toBe(403)
    })
  })

  test('handles >520 hands with native server evLossPct/freqDiff/effStackBuckets filters, full summary, 8-max positions & single-hand GET', async () => {
    await withIsolatedApp(async ({ app, storage }) => {
      const meJson = await (await app.fetch(new Request('http://127.0.0.1/auth/me/'))).json()
      const demoUserId = meJson.user.id as string
      const batch = storage.analysis.createBatch(demoUserId, {
        source: 'PokerStars',
        filename: 'big-520.txt',
        handCount: 520,
        gradedCount: 520,
        avgGtoScore: 85,
        netWonBb: 520,
        allInEvBb: 520,
        status: 'completed',
      })
      const rows = Array.from({ length: 520 }, (_, i) => ({
        externalHandId: `BIG-${i + 1}`,
        site: 'PokerStars',
        format: 'Cash',
        playersCount: 8,
        stakes: '0.5/1',
        rake: '0',
        heroNickname: 'Hero',
        heroPos: i < 10 ? 'MP' : i < 20 ? 'LJ' : 'BTN',
        villainPos: 'BB',
        relPos: 'IP' as const,
        holeCards: 'AsKs',
        handClass: i === 0 ? 'AA' : 'AKs',
        board: 'Ah7d2c9s4h',
        streetReached: 'river' as const,
        potType: (i === 5 ? '5-Bet' : 'SRP') as '5-Bet' | 'SRP',
        heroPreflopAction: 'made_rfi',
        aggression: 'Raiser' as const,
        effStackBb: i === 519 ? 10.5 : 100,
        potBb: 20,
        winLossBb: 1,
        allInEvBb: 1,
        wonWithSdBb: 1,
        wonWithoutSdBb: 0,
        evLossBb: i < 260 ? 2.0 : 0.0,
        evLossPct: i === 519 ? 45.0 : 2.0,
        gtoResult: 'best' as const,
        gtoScore: 90,
        freqDiffPct: i === 519 ? 35.0 : 5.0,
        status: 'solved' as const,
        actionsJson: '[]',
        replayJson: JSON.stringify({
          hole: ['As', 'Ks'],
          board: ['Ah', '7d', '2c', '9s', '4h'],
          heroPos: i < 10 ? 'MP' : i < 20 ? 'LJ' : 'BTN',
          villainPos: 'BB',
          potBb: 20,
          steps: [
            { street: 'preflop', player: 'Hero', type: 'raise', amount: 1.5, to: 2.5 },
            { street: 'flop', player: 'Hero', type: 'bet', amount: 2 },
            { street: 'turn', player: 'Hero', type: 'bet', amount: 5 },
            { street: 'river', player: 'Hero', type: 'check' },
          ],
        }),
        rawText: `raw-${i}`,
        tag: '',
        tagColor: '',
        note: i === 0 || i === 519 ? 'Étiquette 牌谱' : '',
        playedAt: 1700000000000 + i * 1000,
      }))
      const inserted = storage.analysis.insertHands(demoUserId, batch.id, rows)

      // 1. Server-side evLossPctMin + freqDiffMin + effStackBuckets finds hand #520 (beyond old 500 clamp!)
      const f = createDefaultFilterState()
      f.evLossPctMin = '40'
      f.freqDiffMin = '30'
      f.effStackBuckets = [10]
      const filteredRes = await (
        await app.fetch(
          new Request('http://127.0.0.1/hand-history/hands/', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(buildApiFilterPayload(f, { limit: 50, offset: 0 })),
          }),
        )
      ).json()
      expect(filteredRes.total).toBe(1)
      expect(filteredRes.rows[0].externalHandId).toBe('BIG-520')

      // 2. Full-set summary on paginated page 1 computes exact avgEvLossBb = 1.00 across all 520 hands (not 0.00 from recent 100!)
      const page1 = await (
        await app.fetch(
          new Request('http://127.0.0.1/hand-history/hands/', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ limit: 50, offset: 0 }),
          }),
        )
      ).json()
      expect(page1.total).toBe(520)
      expect(page1.rows).toHaveLength(50)
      expect(page1.rows[0].externalHandId).toBe('BIG-520')
      expect(page1.summary.avgEvLossBb).toBe(1)
      expect(page1.summary.netWonBb).toBe(520)

      const searchPage = storage.analysis.listHands(demoUserId, { search: 'éTIQUETTE', limit: 1, offset: 1 })
      expect(searchPage).toMatchObject({
        total: 2, rows: [{ externalHandId: 'BIG-1' }], summary: { avgEvLossBb: 1, netWonBb: 2 },
      })
      expect(storage.analysis.listHands(demoUserId, { search: 'éTIQUETTE', offset: 2 }).rows).toEqual([])
      expect(storage.analysis.getQuotaUsage(demoUserId)).toMatchObject({
        usedHands: 520, totalHands: 520, totalMoves: 2080, correctMoves: 520, mistakeMoves: 0,
      })

      // 3. Results includes full byPosition with MP & LJ (not truncated to 100 recentHands)
      const resultsRes = (await (
        await app.fetch(
          new Request('http://127.0.0.1/hand-history/hands/results/', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({}),
          }),
        )
      ).json()) as HandResultsSummary
      expect(resultsRes.byPosition?.find((p) => p.pos === 'MP')?.hands).toBe(10)
      expect(resultsRes.byPosition?.find((p) => p.pos === 'LJ')?.hands).toBe(10)
      expect(resultsRes.byPosition?.find((p) => p.pos === 'BTN')?.hands).toBe(500)
      // Render ResultsView with server byPosition -> must display MP and 500 BTN hands
      const resultsHtml = await renderHtml(
        <ResultsView data={resultsRes} loading={false} importingDemo={false} onOpenReplay={() => {}} onImportDemo={() => {}} />,
      )
      expect(resultsHtml).toContain('results-breakdown-row-MP')
      expect(resultsHtml).toContain('results-breakdown-row-LJ')

      // 4. Single-hand GET fetches oldest hand (#1) outside recentHands(100) for replay
      const singleRes = await app.fetch(new Request(`http://127.0.0.1/hand-history/hands/${inserted[0]!.id}/`))
      expect(singleRes.status).toBe(200)
      const singleHand = await singleRes.json()
      expect(singleHand.handClass).toBe('AA')

      // 5. Stats: real movesCount = 520 * 4 = 2080 (NOT 520 * 2), byStreet includes preflop/flop/turn/river, byPreflopAction includes 5-Bet, byPosition includes MP/LJ
      const statsRes = await (
        await app.fetch(
          new Request('http://127.0.0.1/hand-history/hand-statistics/', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({}),
          }),
        )
      ).json()
      expect(statsRes.movesCount).toBe(2080)
      expect(statsRes.byStreet.find((s: any) => s.key === 'preflop').totalMoves).toBe(520)
      expect(statsRes.byStreet.find((s: any) => s.key === 'flop').totalMoves).toBe(520)
      expect(statsRes.byPreflopAction.find((s: any) => s.key === '5-Bet').totalMoves).toBe(1)
      expect(statsRes.byPosition.find((s: any) => s.key === 'MP').totalMoves).toBe(10)
    })
  })

  test('GTO Reports compute true opportunity-based frequencies, honor filters, fix VPIP benchmark, and do not count check-fold as C-Bet', async () => {
    await withIsolatedApp(async ({ app }) => {
      // Hand 1: Hero opens CO, BTN 3-bets, Hero folds (Hero faced 3-bet -> 4-Bet opp=1 hit=0; PFR=1, VPIP=1)
      // Hand 2: Villain opens UTG, Hero in BB checks? No, Villain limps SB, Hero in BB checks (checked_bb -> VPIP=0, PFR=0)
      // Hand 3: Hero opens BTN, BB calls, Flop BB checks, Hero CHECK-FOLDS on turn? Better: Hero checks flop (FLOP_CBET opp=1, hit=0!)
      // Hand 4: Hero opens BTN, BB calls, Flop BB checks, Hero BETS flop (FLOP_CBET opp=1, hit=1!), Turn BB checks, Hero CHECKS turn (TURN_CBET opp=1, hit=0!)
      const reportHands = `PokerStars Hand #51001: Hold'em No Limit ($0.50/$1.00 USD) - 2026/11/20 12:00:00 UTC
Table 'R' 6-max Seat #6 is the button
Seat 1: SB ($100 in chips)
Seat 2: BB ($100 in chips)
Seat 3: UTG ($100 in chips)
Seat 4: HJ ($100 in chips)
Seat 5: Hero ($100 in chips)
Seat 6: BTN ($100 in chips)
SB: posts small blind $0.50
BB: posts big blind $1.00
*** HOLE CARDS ***
Dealt to Hero [Ad Td]
UTG: folds
HJ: folds
Hero: raises $1.50 to $2.50
BTN: raises $5.50 to $8.00
SB: folds
BB: folds
Hero: folds
Uncalled bet ($5.50) returned to BTN
BTN collected $6.50 from pot
*** SUMMARY ***
Total pot $6.50 | Rake $0

PokerStars Hand #51002: Hold'em No Limit ($0.50/$1.00 USD) - 2026/11/20 12:05:00 UTC
Table 'R' 2-max Seat #1 is the button
Seat 1: Villain ($100 in chips)
Seat 2: Hero ($100 in chips)
Villain: posts small blind $0.50
Hero: posts big blind $1.00
*** HOLE CARDS ***
Dealt to Hero [6c 3d]
Villain: calls $0.50
Hero: checks
*** FLOP *** [As 8h 2d]
Hero: checks
Villain: checks
*** SUMMARY ***
Total pot $2.00 | Rake $0
Board [As 8h 2d]

PokerStars Hand #51003: Hold'em No Limit ($0.50/$1.00 USD) - 2026/11/20 12:10:00 UTC
Table 'R' 2-max Seat #1 is the button
Seat 1: Hero ($100 in chips)
Seat 2: Villain ($100 in chips)
Hero: posts small blind $0.50
Villain: posts big blind $1.00
*** HOLE CARDS ***
Dealt to Hero [Kc Jc]
Hero: raises $1.50 to $2.50
Villain: calls $1.50
*** FLOP *** [9s 7d 2c]
Villain: checks
Hero: checks
*** TURN *** [9s 7d 2c] [4h]
Villain: bets $3.00
Hero: folds
Uncalled bet ($3.00) returned to Villain
Villain collected $5.00 from pot
*** SUMMARY ***
Total pot $5.00 | Rake $0
Board [9s 7d 2c 4h]

PokerStars Hand #51004: Hold'em No Limit ($0.50/$1.00 USD) - 2026/11/20 12:15:00 UTC
Table 'R' 2-max Seat #1 is the button
Seat 1: Hero ($100 in chips)
Seat 2: Villain ($100 in chips)
Hero: posts small blind $0.50
Villain: posts big blind $1.00
*** HOLE CARDS ***
Dealt to Hero [As Qh]
Hero: raises $1.50 to $2.50
Villain: calls $1.50
*** FLOP *** [Ac 5d 2s]
Villain: checks
Hero: bets $2.00
Villain: calls $2.00
*** TURN *** [Ac 5d 2s] [8c]
Villain: checks
Hero: checks
*** RIVER *** [Ac 5d 2s 8c] [3h]
Villain: checks
Hero: bets $5.00
Villain: folds
Uncalled bet ($5.00) returned to Hero
Hero collected $9.00 from pot
*** SUMMARY ***
Total pot $9.00 | Rake $0
Board [Ac 5d 2s 8c 3h]`

      const up = await app.fetch(
        new Request('http://127.0.0.1/hand-history/upload/', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text: reportHands, filename: 'reports.txt' }),
        }),
      )
      expect(up.status).toBe(201)

      const repRes = (await (
        await app.fetch(
          new Request('http://127.0.0.1/hand-history/reports/', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ street: 'all', diff: 'all', filter: {} }),
          }),
        )
      ).json()) as { metrics: GtoReportMetricRow[] }

      const byKey = new Map(repRes.metrics.map((m) => [m.statKey, m]))
      // Mixed 6-max + 2-max hands under unfiltered {} must NOT falsely compare against 6-Max Cash!
      expect(byKey.get('VPIP')!.gtoPct).toBeNull()
      expect(byKey.get('VPIP')!.diffPct).toBeNull()
      expect(byKey.get('VPIP')!.heroPct).toBe(75.0)
      expect(byKey.get('VPIP')!.sampleCount).toBe(4)

      // The 6-max sample contains only CO opportunities.
      const cash6Rep = (await (
        await app.fetch(
          new Request('http://127.0.0.1/hand-history/reports/', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ street: 'all', diff: 'all', filter: { playersCounts: [6] } }),
          }),
        )
      ).json()) as { metrics: GtoReportMetricRow[] }
      expect(cash6Rep.metrics.find((m) => m.statKey === 'VPIP')!.gtoPct).toBe(27.6)

      // When filtered to 2-max HU (Hands 2-4), HU 2-Max benchmark applies (VPIP = 72.5%, BTN & BB only!)
      const huRep = (await (
        await app.fetch(
          new Request('http://127.0.0.1/hand-history/reports/', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ street: 'all', diff: 'all', filter: { playersCounts: [2] } }),
          }),
        )
      ).json()) as { metrics: GtoReportMetricRow[] }
      const huVpip = huRep.metrics.find((m) => m.statKey === 'VPIP')!
      expect(huVpip.gtoPct).toBe(Number((huVpip.byPosition.reduce((sum, row) => sum + row.sampleCount * row.gtoPct!, 0) / huVpip.sampleCount).toFixed(1)))
      expect(huVpip.byPosition.map((p) => p.pos)).toEqual(['BTN', 'BB'])

      // PFR = 3/4 = 75%, VPIP/PFR = 100% (never > 100%)
      expect(byKey.get('PFR')!.heroPct).toBe(75.0)
      expect(byKey.get('VPIP_TO_PFR')!.heroPct).toBe(100.0)

      // Hand 1 was a 3-Bet pot by BTN (NOT Hero!) -> Hero THREE_BET opportunities = 0, FOUR_BET opp = 1 hit = 0
      expect(byKey.get('THREE_BET')!.sampleCount).toBe(0)
      expect(byKey.get('FOUR_BET')!.sampleCount).toBe(1)
      expect(byKey.get('FOUR_BET')!.heroPct).toBe(0)

      // FLOP_CBET: Hand 3 (opp=1, Hero checked -> hit=0) + Hand 4 (opp=1, Hero bet -> hit=1) => 1/2 = 50%!
      expect(byKey.get('FLOP_CBET')!.sampleCount).toBe(2)
      expect(byKey.get('FLOP_CBET')!.heroPct).toBe(50.0)

      // TURN_CBET: Hand 4 only (opp=1 after flop c-bet, Hero checked -> hit=0) => 0%!
      expect(byKey.get('TURN_CBET')!.sampleCount).toBe(1)
      expect(byKey.get('TURN_CBET')!.heroPct).toBe(0)

      // RIVER_CBET: Hand 4 (opp=1, Hero bet -> hit=1) => 100%
      expect(byKey.get('RIVER_CBET')!.sampleCount).toBe(1)
      expect(byKey.get('RIVER_CBET')!.heroPct).toBe(100.0)

      // Filter propagation: filtering to heroPositions=['CO'] scopes GTO Reports to Hand 1 only!
      const coRep = (await (
        await app.fetch(
          new Request('http://127.0.0.1/hand-history/reports/', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ street: 'all', diff: 'all', filter: { heroPositions: ['CO'] } }),
          }),
        )
      ).json()) as { metrics: GtoReportMetricRow[] }
      expect(coRep.metrics.find((m) => m.statKey === 'VPIP')!.sampleCount).toBe(1)
      expect(coRep.metrics.find((m) => m.statKey === 'FLOP_CBET')!.sampleCount).toBe(0)

      // VPIP-only filter on /hand-history/hands/ must exclude Hand 2 (checked_bb) -> 3 hands
      const vpipHands = await (
        await app.fetch(
          new Request('http://127.0.0.1/hand-history/hands/', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ vpipOnly: true }),
          }),
        )
      ).json()
      expect(vpipHands.total).toBe(3)

      // ReportsView renders "—" for 0-sample metrics and renders clickable article link
      const reportsHtml = await renderHtml(
        <ReportsView
          metrics={coRep.metrics}
          loading={false}
          streetFilter="all"
          diffFilter="all"
          valuesMode="relative"
          formatFilter=""
          selectedStatKey="FLOP_CBET"
          onChangeFilter={() => {}}
        />,
      )
      expect(reportsHtml).toContain('—')
      expect(reportsHtml).toContain('href="/study/guide"')
    })
  })

  test('grades the recorded PLO4 and PLO5 river combo with browser DCFR', async () => {
    await withIsolatedApp(async ({ app }) => {
      for (const holeCount of [4, 5]) {
        const hero = holeCount === 4 ? 'As Ah Kd Qh' : 'As Ah Kd Qh 6d'
        const villain = holeCount === 4 ? 'Kh Ks Qc Tc' : 'Kh Ks Qc Tc 8s'
        let text = SAMPLE_POKERSTARS_HAND
          .replace('876543210', `87654321${holeCount}`)
          .replace("Hold'em No Limit", holeCount === 4 ? 'Omaha Pot Limit' : '5 Card Omaha Pot Limit')
          .replaceAll('[As Kd]', `[${hero}]`)
          .replaceAll('[Ah Qc]', `[${villain}]`)
        if (holeCount === 5) {
          const additionalSeats = [3, 4, 5, 6]
          text = text.replace('2-max', '6-max')
            .replace('Hero: posts small blind', additionalSeats.map((n) => `Seat ${n}: Player${n} ($100 in chips)`).join('\n') + '\nHero: posts small blind')
            .replace('Hero: raises', additionalSeats.map((n) => `Player${n}: folds`).join('\n') + '\nHero: raises')
        }
        const up = await app.fetch(new Request('http://127.0.0.1/hand-history/upload/', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text, filename: `plo${holeCount}.txt`, source: 'PokerStars' }),
        }))
        expect(up.status).toBe(201)
        const { hands } = (await up.json()) as { hands: HandHistoryRecord[] }
        const [hand] = hands
        const replay = parseHandReplay(hand!)
        expect(replay.hole).toEqual(hero.split(' '))
        expect(replay.steps.find((step) => step.type === 'show' && step.player === 'Villain')?.shownCards).toEqual(villain.split(' '))
        expect(buildHandBrowserCfrSpot(hand!, 40)?.request).toMatchObject({
          board: '7c4h2sJdAc', variant: `plo${holeCount}`, precisionMode: 'exact',
        })
        const grade = await gradeHandWithBrowserCfr(hand!, { iterations: 40 })
        expect(grade?.grading).toMatchObject({ source: 'browser-cfr', street: 'river', heroAction: 'C' })
        expect(grade?.grading.spotKey).toContain(`custom|plo${holeCount}|exact|`)
        expect(Number.isFinite(grade?.evLossBb)).toBe(true)
      }
    })
  })

  test('runs Browser CFR purely client-side, persists via PATCH /hand-history/hands/grade/, and renders honest CFR vs heuristic provenance badges', async () => {
    await withIsolatedApp(async ({ app }) => {
      // 1. Upload Hand #9101001 (goes to river)
      const up = await app.fetch(
        new Request('http://127.0.0.1/hand-history/upload/', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text: DEMO_BATCHES[0]!.text, filename: 'ps.txt', source: 'PokerStars' }),
        }),
      )
      expect(up.status).toBe(201)
      const upJson = (await up.json()) as { hands: HandHistoryRecord[] }
      const riverHand = upJson.hands[0]!
      // Server upload never runs CFR (only heuristic library or unsolved)
      expect(parseHandGrading(riverHand.replayJson)?.source).not.toBe('browser-cfr')

      // 2. Build Browser CFR spot & solve in browser-cfr engine (no /api/solve* call)
      const spot = buildHandBrowserCfrSpot(riverHand, 80)
      expect(spot).not.toBeNull()
      expect(spot!.street).toBe('river')
      expect(spot!.request.board).toBe('Ah7d2c9s4h')

      const cfrResult = await gradeHandWithBrowserCfr(riverHand, { iterations: 80 })
      expect(cfrResult).not.toBeNull()
      expect(cfrResult!.status).toBe('solved')
      expect(cfrResult!.grading.source).toBe('browser-cfr')
      expect(cfrResult!.grading.label).toBe('浏览器 CFR 实算')
      expect(Number.isFinite(cfrResult!.grading.exploitabilityBb100)).toBe(true)

      // 3. Persist Browser CFR grade via PATCH /hand-history/hands/grade/
      const patchRes = await app.fetch(
        new Request('http://127.0.0.1/hand-history/hands/grade/', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ id: riverHand.id, ...cfrResult }),
        }),
      )
      expect(patchRes.status).toBe(200)
      const savedHand = (await patchRes.json()) as HandHistoryRecord
      expect(parseHandGrading(savedHand.replayJson)?.source).toBe('browser-cfr')

      // 4. UI transparently renders CFR badge in HandsTableView & Browser CFR button/provenance in HandReplayDrawer
      const tableHtml = await renderHtml(
        <HandsTableView
          rows={[savedHand]}
          total={1}
          loading={false}
          importingDemo={false}
          columns={DEFAULT_COLUMNS}
          visibleColumnKeys={DEFAULT_COLUMNS.filter((c) => c.defaultVisible).map((c) => c.key)}
          sortBy="playedAt"
          sortDir="desc"
          density="normal"
          page={1}
          pageSize={50}
          savingNote={false}
          onSort={() => {}}
          onToggleDensity={() => {}}
          onToggleColumn={() => {}}
          onReorderColumn={() => {}}
          onMoveColumnStep={() => {}}
          onResetColumns={() => {}}
          onPageChange={() => {}}
          onOpenReplay={() => {}}
          onSaveNoteTag={async () => true}
          onBatchBrowserCfr={() => {}}
          onImportDemo={() => {}}
        />,
      )
      expect(tableHtml).toContain('hands-browser-cfr-btn')
      expect(tableHtml).toContain('>CFR<')

      const drawerHtml = await renderHtml(
        <HandReplayDrawer
          hand={savedHand}
          savingNote={false}
          onRunBrowserCfr={() => {}}
          onClose={() => {}}
          onSaveNoteTag={async () => true}
        />,
      )
      expect(drawerHtml).toContain('浏览器 CFR 实算')
      expect(drawerHtml).toContain('replay-run-cfr-btn')
    })
  })
})
