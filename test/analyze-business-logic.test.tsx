/** @jsxImportSource remix/component */
import { Database } from 'bun:sqlite'
import { describe, expect, spyOn, test } from 'bun:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { RemixNode } from 'remix/component'
import { renderToStream } from 'remix/component/server'

import { buildHandBrowserCfrSpot, gradeHandWithBrowserCfr } from '../app/actions/analyze/public/analyze-browser-cfr.ts'
import { HandsTableView } from '../app/actions/analyze/public/analyze-hands-view.tsx'
import { HandReplayDrawer } from '../app/actions/analyze/public/analyze-replay-drawer.tsx'
import { createReplayOddsCalculator } from '../app/actions/analyze/public/analyze-replay-ui.tsx'
import { ReportsView } from '../app/actions/analyze/public/analyze-reports-view.tsx'
import { ResultsView } from '../app/actions/analyze/public/analyze-results-view.tsx'
import {
  buildApiFilterPayload,
  buildFilteredHandsCsv,
  buildPracticeDeepLink,
  buildStudyDeepLink,
  createDefaultFilterState,
  parseActionsByStreet,
  parseHandGrading,
  parseHandReplay,
} from '../app/actions/analyze/public/analyze-types.ts'
import { DEMO_BATCHES } from '../app/actions/analyze/public/analyze-demo-hands.ts'
import { DEFAULT_COLUMNS } from '../app/actions/analyze/public/hand-columns.ts'
import { importMultiFormatHands } from '../app/data/hand-history-importer.ts'
import { MULTIWAY_ALL_IN_HAND } from './fixtures/analyze-reports-histories.ts'
import { SAMPLE_POKERSTARS_HAND } from './fixtures/sample-hand-history.ts'
import { openGtoLibrarySqlite } from '../app/data/storage/drizzle/connection.ts'
import { gtoGameModes } from '../app/data/storage/drizzle/gto-schema.ts'
import { createDrizzleStorageContext } from '../app/data/storage/index.ts'
import type { GtoReportMetricRow, HandHistoryRecord, HandResultsSummary } from '../app/data/public/hand-history-types.ts'
import type { GtoSpotPayload } from '../app/data/public/gto-library-types.ts'
import type { IGtoLibraryRepository } from '../app/data/storage/interfaces.ts'
import { createAppRouter } from '../app/router.ts'
import { routes } from '../app/routes.ts'

const resolveClientEntry = async (_id: string, component: { name: string }) => ({
  href: '/test/analyze.js',
  exportName: component.name,
  importMap: { imports: {} },
  preloads: [],
})

async function renderHtml(node: RemixNode) {
  return await new Response(renderToStream(node, { resolveClientEntry })).text()
}

const emptyGto: IGtoLibraryRepository = {
  listGameModes: () => [],
  getSpotSolution: () => null,
  listBoardUsage: () => [],
  listAggregatedReports: () => ({ rows: [], total: 0 }),
  hasData: () => false,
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
        id: 'Cash6mGeneral_6mNL50R50',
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

describe('Analyze Phase 1: Importer parsing, poker math, positions, All-in EV & grading', () => {
  test('ignores SUMMARY seat lines (no phantom seats) and excludes sitting-out seats', () => {
    // SAMPLE_POKERSTARS_HAND has "*** SUMMARY *** Seat 1: Hero (button) (small blind) showed [As Kd] and won ($12)"
    const res = importMultiFormatHands(SAMPLE_POKERSTARS_HAND, emptyGto)
    expect(res.hands).toHaveLength(1)
    const hand = res.hands[0]!
    expect(hand.playersCount).toBe(2)
    expect(hand.heroPos).toBe('BTN')
    expect(hand.villainPos).toBe('BB')
    expect(hand.relPos).toBe('IP')
    // Non-all-in hand: allInEvBb must equal winLossBb exactly
    expect(hand.allInEvBb).toBe(hand.winLossBb)
    // Raise $2 to $3 on $0.50/$1.00 must store raise-to 3 (R3), not increment 2 (R2)
    expect(parseActionsByStreet(hand.actionsJson).preflop).toContain('R3')

    const sittingOutHand = `PokerStars Hand #88001: Hold'em No Limit ($0.50/$1.00 USD) - 2026/11/20 12:00:00 ET
Table 'Six' 6-max Seat #1 is the button
Seat 1: Hero ($200 in chips)
Seat 2: Villain ($25 in chips)
Seat 3: AwayPlayer ($100 in chips) is sitting out
Hero: posts small blind $0.50
Villain: posts big blind $1.00
*** HOLE CARDS ***
Dealt to Hero [As Ks]
Hero: raises $1.50 to $2.50
Villain: folds
Uncalled bet ($1.50) returned to Hero
Hero collected $2.00 from pot
*** SUMMARY ***
Total pot $2.00 | Rake $0
Seat 1: Hero (button) (small blind) collected ($2.00)
Seat 2: Villain (big blind) folded before Flop`

    const sitRes = importMultiFormatHands(sittingOutHand, emptyGto)
    expect(sitRes.hands).toHaveLength(1)
    expect(sitRes.hands[0]!.playersCount).toBe(2)
    expect(sitRes.hands[0]!.heroPos).toBe('BTN')
    // Effective stack = min(Hero 200bb, Villain 25bb) = 25bb
    expect(sitRes.hands[0]!.effStackBb).toBe(25)
    // Pure uncalled RFI steal preflop is RFI, not SRP
    expect(sitRes.hands[0]!.potType).toBe('RFI')
  })

  test('parses real playedAt timestamps in ascending chronological order', () => {
    const text = `PokerStars Hand #99001: Hold'em No Limit ($0.50/$1.00 USD) - 2026/11/19 14:10:00 ET
Table 'T' 2-max Seat #1 is the button
Seat 1: Hero ($100 in chips)
Seat 2: Villain ($100 in chips)
Hero: posts small blind $0.50
Villain: posts big blind $1.00
*** HOLE CARDS ***
Dealt to Hero [As Ks]
Hero: raises $1.50 to $2.50
Villain: folds
Uncalled bet ($1.50) returned to Hero
Hero collected $2.00 from pot
*** SUMMARY ***
Total pot $2.00 | Rake $0

PokerStars Hand #99002: Hold'em No Limit ($0.50/$1.00 USD) - 2026/11/19 14:32:00 ET
Table 'T' 2-max Seat #1 is the button
Seat 1: Hero ($100 in chips)
Seat 2: Villain ($100 in chips)
Hero: posts small blind $0.50
Villain: posts big blind $1.00
*** HOLE CARDS ***
Dealt to Hero [Qh Qd]
Hero: raises $1.50 to $2.50
Villain: folds
Uncalled bet ($1.50) returned to Hero
Hero collected $2.00 from pot
*** SUMMARY ***
Total pot $2.00 | Rake $0`

    const res = importMultiFormatHands(text, emptyGto)
    expect(res.hands).toHaveLength(2)
    expect(res.hands[0]!.playedAt).toBe(Date.UTC(2026, 10, 19, 19, 10, 0))
    expect(res.hands[1]!.playedAt).toBe(Date.UTC(2026, 10, 19, 19, 32, 0))
    expect(res.hands[1]!.playedAt).toBeGreaterThan(res.hands[0]!.playedAt)
  })

  test('imports seasonal US zones while honoring explicit standard time and numeric offsets', () => {
    for (const [date, expected] of [
      ['2025/07/08 19:01:00 ET', '2025-07-08T23:01:00.000Z'],
      ['2025/07/08 19:01:00 CT', '2025-07-09T00:01:00.000Z'],
      ['2025/07/08 19:01:00 MT', '2025-07-09T01:01:00.000Z'],
      ['2025/07/08 19:01:00 PT', '2025-07-09T02:01:00.000Z'],
      ['2025/07/08 19:01:00 EST', '2025-07-09T00:01:00.000Z'],
      ['2025/07/08 19:01:00 -0400', '2025-07-08T23:01:00.000Z'],
      ['2025/11/02 01:30:00 ET', '2025-11-02T05:30:00.000Z'],
      ['2025/03/09 02:30:00 ET', '2025-03-09T07:30:00.000Z'],
    ] as const) {
      const text = SAMPLE_POKERSTARS_HAND.replace('2025/02/08 19:01:00 ET', date)
      const [hand] = importMultiFormatHands(text, emptyGto).hands
      expect(new Date(hand!.playedAt).toISOString()).toBe(expected)
    }
  })

  test('computes real equity-adjusted All-in EV on pre-river all-in showdown', () => {
    // AA vs KK preflop all-in for 100bb each; K hits on river so Hero loses -100bb actual,
    // but AA has ~82% equity preflop -> All-in EV should be ~ +64bb!
    const allInHand = `PokerStars Hand #77001: Hold'em No Limit ($0.50/$1.00 USD) - 2026/11/20 10:00:00 UTC
Table 'HU' 2-max Seat #1 is the button
Seat 1: Hero ($100 in chips)
Seat 2: Villain ($100 in chips)
Hero: posts small blind $0.50
Villain: posts big blind $1.00
*** HOLE CARDS ***
Dealt to Hero [As Ah]
Hero: raises $99.50 to $100.00 and is all-in
Villain: calls $99.00 and is all-in
*** FLOP *** [2c 7d 9s]
*** TURN *** [2c 7d 9s] [4h]
*** RIVER *** [2c 7d 9s 4h] [Kd]
*** SHOW DOWN ***
Hero: shows [As Ah] (a pair of Aces)
Villain: shows [Kc Ks] (three of a kind, Kings)
Villain collected $200.00 from pot
*** SUMMARY ***
Total pot $200.00 | Rake $0
Board [2c 7d 9s 4h Kd]`

    const res = importMultiFormatHands(allInHand, emptyGto)
    expect(res.hands).toHaveLength(1)
    const hand = res.hands[0]!
    expect(hand.winLossBb).toBe(-100)
    expect(hand.allInEvBb).toBeGreaterThan(55)
    expect(hand.allInEvBb).toBeLessThan(72)
  })

  test('classifies Walk, Iso, Squeeze, 5-Bet, fold_to_rfi, limp, and true preflop aggression accurately', () => {
    const multiScenario = `PokerStars Hand #61001: Hold'em No Limit ($0.50/$1.00 USD) - 2026/11/20 10:01:00 UTC
Table 'Six' 6-max Seat #6 is the button
Seat 1: SB ($100 in chips)
Seat 2: Hero ($100 in chips)
Seat 3: UTG ($100 in chips)
Seat 4: HJ ($100 in chips)
Seat 5: CO ($100 in chips)
Seat 6: BTN ($100 in chips)
SB: posts small blind $0.50
Hero: posts big blind $1.00
*** HOLE CARDS ***
Dealt to Hero [9c 4d]
UTG: folds
HJ: folds
CO: folds
BTN: folds
SB: folds
Uncalled bet ($0.50) returned to Hero
Hero collected $1.00 from pot
*** SUMMARY ***
Total pot $1.00 | Rake $0

PokerStars Hand #61002: Hold'em No Limit ($0.50/$1.00 USD) - 2026/11/20 10:02:00 UTC
Table 'Six' 6-max Seat #6 is the button
Seat 1: SB ($100 in chips)
Seat 2: BB ($100 in chips)
Seat 3: UTG ($100 in chips)
Seat 4: HJ ($100 in chips)
Seat 5: Hero ($100 in chips)
Seat 6: BTN ($100 in chips)
SB: posts small blind $0.50
BB: posts big blind $1.00
*** HOLE CARDS ***
Dealt to Hero [Ac Kh]
UTG: raises $1.50 to $2.50
HJ: calls $2.50
Hero: raises $9.50 to $12.00
BTN: folds
SB: folds
BB: folds
UTG: folds
HJ: folds
Uncalled bet ($9.50) returned to Hero
Hero collected $6.50 from pot
*** SUMMARY ***
Total pot $6.50 | Rake $0

PokerStars Hand #61003: Hold'em No Limit ($0.50/$1.00 USD) - 2026/11/20 10:03:00 UTC
Table 'Six' 6-max Seat #6 is the button
Seat 1: SB ($100 in chips)
Seat 2: BB ($100 in chips)
Seat 3: UTG ($100 in chips)
Seat 4: Hero ($100 in chips)
Seat 5: CO ($100 in chips)
Seat 6: BTN ($100 in chips)
SB: posts small blind $0.50
BB: posts big blind $1.00
*** HOLE CARDS ***
Dealt to Hero [7c 2d]
UTG: raises $1.50 to $2.50
Hero: folds
CO: folds
BTN: folds
SB: folds
BB: folds
Uncalled bet ($1.50) returned to UTG
UTG collected $2.50 from pot
*** SUMMARY ***
Total pot $2.50 | Rake $0

PokerStars Hand #61004: Hold'em No Limit ($0.50/$1.00 USD) - 2026/11/20 10:04:00 UTC
Table 'Six' 6-max Seat #6 is the button
Seat 1: SB ($100 in chips)
Seat 2: BB ($100 in chips)
Seat 3: UTG ($100 in chips)
Seat 4: Hero ($100 in chips)
Seat 5: CO ($100 in chips)
Seat 6: BTN ($100 in chips)
SB: posts small blind $0.50
BB: posts big blind $1.00
*** HOLE CARDS ***
Dealt to Hero [Jc Js]
UTG: calls $1.00
Hero: raises $3.00 to $4.00
CO: folds
BTN: folds
SB: folds
BB: folds
UTG: calls $3.00
*** FLOP *** [Ts 6h 2d]
UTG: checks
Hero: bets $4.00
UTG: folds
Uncalled bet ($4.00) returned to Hero
Hero collected $9.50 from pot
*** SUMMARY ***
Total pot $9.50 | Rake $0
Board [Ts 6h 2d]`

    const res = importMultiFormatHands(multiScenario, emptyGto)
    expect(res.hands).toHaveLength(4)
    // Hand 1: BB Walk
    expect(res.hands[0]!.potType).toBe('Walk')
    expect(res.hands[0]!.heroPreflopAction).toBe('walk')
    expect(res.hands[0]!.aggression).toBe('Blind')
    // Hand 2: Squeeze
    expect(res.hands[1]!.potType).toBe('Squeeze')
    expect(res.hands[1]!.heroPreflopAction).toBe('squeeze')
    expect(res.hands[1]!.aggression).toBe('Raiser')
    // Hand 3: Fold facing UTG RFI (NOT fold_unopened, NOT Caller!)
    expect(res.hands[2]!.heroPreflopAction).toBe('fold_to_rfi')
    expect(res.hands[2]!.aggression).toBe('None')
    // Hand 4: Iso over UTG limper
    expect(res.hands[3]!.potType).toBe('Iso')
    expect(res.hands[3]!.heroPreflopAction).toBe('iso')
    expect(res.hands[3]!.aggression).toBe('Raiser')
  })

  test('normalizes mixed multi-site uploads independently and grades honestly', () => {
    const mixedText = `Poker Hand #TM1001: Tournament #55, Hold'em No Limit (100/200) - 2026/11/20 11:00:00
Table 'T' 2-max Seat #1 is the button
Seat 1: Hero (2000 in chips)
Seat 2: Villain (2000 in chips)
Hero: posts small blind 100
Villain: posts big blind 200
*** HOLE CARDS ***
Dealt to Hero [As Ks]
Hero: raises 300 to 500
Villain: folds
Uncalled bet (300) returned to Hero
Hero collected 400 from pot
*** SUMMARY ***
Total pot 400 | Rake 0

Poker Hand #RC1001: Hold'em No Limit ($0.50/$1.00 USD) - 2026/11/20 11:05:00
Table 'Rush' 2-max Seat #1 is the button
Seat 1: Hero ($100 in chips)
Seat 2: Villain ($100 in chips)
Hero: posts small blind $0.50
Villain: posts big blind $1.00
*** HOLE CARDS ***
Dealt to Hero [Ah Qh]
Hero: raises $1.50 to $2.50
Villain: folds
Uncalled bet ($1.50) returned to Hero
Hero collected $2.00 from pot
*** SUMMARY ***
Total pot $2.00 | Rake $0

WPT Global Hand #W5501: Tournament #88, Hold'em No Limit (50/100) - 2026/11/20 11:10:00
Table 'WPT' 2-max Seat #1 is the button
Seat 1: Hero (5000 in chips)
Seat 2: Villain (5000 in chips)
Hero: posts small blind 50
Villain: posts big blind 100
*** HOLE CARDS ***
Dealt to Hero [Kd Qd]
Hero: raises 150 to 250
Villain: folds
Uncalled bet (150) returned to Hero
Hero collected 200 from pot
*** SUMMARY ***
Total pot 200 | Rake 0`

    const res = importMultiFormatHands(mixedText, emptyGto)
    // TM1001 and RC1001 must NOT collide as duplicates, and WPT Global in same batch must parse!
    expect(res.hands).toHaveLength(3)
    expect(res.hands[0]!.site).toBe('GGPoker')
    expect(res.hands[0]!.format).toBe('MTT')
    // 2000/200 = 10bb < 15bb -> unsupported_depth
    expect(res.hands[0]!.status).toBe('unsupported_depth')
    expect(res.hands[1]!.site).toBe('GGPoker')
    expect(res.hands[1]!.format).toBe('Cash')
    expect(res.hands[1]!.externalHandId).toBe('RC1001')
    expect(res.hands[2]!.site).toBe('WPT')
    expect(res.hands[2]!.format).toBe('MTT')
  })

  test('grades covered demo hands and leaves hands without strategy data unsolved', () => {
    const spot: GtoSpotPayload = {
      spotKey: 'fixture-btn-open', gametype: 'Cash6mGeneral_6mNL50R50', depth: '100',
      street: 'preflop', board: '', preflopActions: 'F-F-F', flopActions: '', turnActions: '', riverActions: '',
      historySpot: 3, actorPos: 'BTN', villainPos: 'BB', potType: 'SRP', potBb: 1.5, stackBb: 100,
      exactPrecomputed: true, solverSource: 'native_cfr',
      actions: [
        { code: 'F', label: 'Fold', kind: 'fold', totalFreq: 0, combosCount: 0 },
        { code: 'R2.5', label: 'Raise', kind: 'raise', sizeBb: 2.5, totalFreq: 1, combosCount: 4 },
      ],
      heroRangeCount: 4, villainRangeCount: 0, avgEv: 1, avgEq: 0, avgEqr: 0,
      matrix: {
        AKs: { hand: 'AKs', combos: 4, reach: 1, ev: 1, eq: 0, eqr: 0,
          probs: { F: 0, 'R2.5': 1 }, actionEvs: { F: 0, 'R2.5': 1 } },
      },
      combos: [], breakdown: [], blockers: [], historyTrail: [],
    }
    const gradeDemo = (gto: IGtoLibraryRepository) => DEMO_BATCHES.flatMap((batch) =>
      importMultiFormatHands(batch.text, gto, { sourceOverride: batch.source }).hands,
    )
    const gto: IGtoLibraryRepository = {
      ...emptyGto,
      getSpotSolution: (query) =>
        query.gametype === spot.gametype && query.depth === spot.depth &&
        query.preflopActions === spot.preflopActions && !query.board ? spot : null,
    }
    const hands = gradeDemo(gto)
    expect(hands).toHaveLength(8)
    expect(hands.filter((hand) => hand.status === 'solved')).toEqual([
      expect.objectContaining({ externalHandId: '9101001', gtoResult: 'best', gtoScore: 100 }),
    ])
    spot.solverSource = 'sampled_mccfr'
    spot.exactPrecomputed = false
    const sampledHand = () => gradeDemo(gto).find((hand) => hand.externalHandId === '9101001')!
    expect(parseHandGrading(sampledHand().replayJson)).toMatchObject({ source: 'sampled-mccfr' })
    spot.sampleEvidence = {
      modelSha256: '0'.repeat(64), continuation: 'fixture', rangeSource: 'fixture', livePositions: ['BTN', 'BB'],
      seeds: [1], trainingIterations: 1, evaluationIterations: 1, conditionalStatsAvailable: false,
    }
    expect(sampledHand()).toMatchObject({ status: 'unsolved', gtoResult: 'unsolved' })
    spot.sampleEvidence.conditionalStatsAvailable = true
    const uncovered = { ...spot.matrix.AKs!, combos: 0, reach: 0, probs: { F: 0, 'R2.5': 0 } }
    spot.matrix.AKs = uncovered
    expect(gradeDemo(gto).find((hand) => hand.externalHandId === '9101001')).toMatchObject({
      status: 'unsolved', gtoResult: 'unsolved',
    })
  })
})

describe('Analyze Phases 2-4: Dedup, Monthly Quota, Full-Set Filters, Stats & GTO Reports', () => {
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

  test('dead-blind replay pot tracking and Practice deep link preserve gametype & 4-Bet/5-Bet', () => {
    const deadBlindRaiseHand: HandHistoryRecord = {
      id: 'h-db',
      userId: 'u1',
      batchId: 'b1',
      site: 'PokerStars',
      format: 'MTT',
      playersCount: 6,
      stakes: '0.5/1',
      rake: '0',
      heroNickname: 'Hero',
      heroPos: 'HJ',
      villainPos: 'CO',
      relPos: 'OOP',
      holeCards: 'AsKd',
      handClass: 'AKo',
      board: '',
      streetReached: 'preflop',
      potType: '4-Bet',
      heroPreflopAction: 'made_rfi',
      aggression: 'Raiser',
      effStackBb: 40,
      potBb: 6.5,
      winLossBb: 1,
      allInEvBb: 1,
      wonWithSdBb: 0,
      wonWithoutSdBb: 1,
      evLossBb: 0,
      evLossPct: 0,
      gtoResult: 'unsolved',
      gtoScore: 0,
      freqDiffPct: 0,
      status: 'unsolved',
      actionsJson: '[]',
      replayJson: JSON.stringify({
        hole: ['As', 'Kd'],
        board: [],
        heroPos: 'HJ',
        villainPos: 'CO',
        potBb: 6.5,
        steps: [
          { street: 'preflop', player: 'SB', type: 'small-blind', amount: 0.5 },
          { street: 'preflop', player: 'BB', type: 'big-blind', amount: 1.0 },
          { street: 'preflop', player: 'Hero', type: 'dead-blind', amount: 1.5 },
          { street: 'preflop', player: 'Hero', type: 'raise', amount: 2.0, to: 3.0 },
        ],
      }),
      rawText: '',
      tag: '',
      tagColor: '',
      note: '',
      playedAt: Date.now(),
      createdAt: Date.now(),
    }
    const replay = parseHandReplay(deadBlindRaiseHand)
    // 0.5 (SB) + 1.0 (BB) + 1.5 (Hero dead+live) + 2.0 (raise delta to 3.0) = 5.0 BB (not 6.0!)
    expect(replay.steps.at(-1)!.potEstimateBb).toBe(5)
    expect(replay.steps.at(-1)!.callOdds).toBeUndefined()

    const practiceUrl = buildPracticeDeepLink(deadBlindRaiseHand)
    expect(practiceUrl).toContain('gametype=Mtt8mClassic_Ante40')
    expect(practiceUrl).toContain('preflop_actions=R3')
    expect(practiceUrl).toContain('heroPos=HJ')
  })

  test('replay computes pre-action pot odds and uses only the cards visible at the selected step', () => {
    const draft = importMultiFormatHands(SAMPLE_POKERSTARS_HAND, emptyGto).hands[0]!
    const hand: HandHistoryRecord = { ...draft, id: 'odds', userId: 'u1', batchId: 'b1', createdAt: 0 }
    const replay = parseHandReplay(hand)
    const calculateOdds = createReplayOddsCalculator()
    const preflopRaise = replay.steps.find((step) => step.type === 'raise')!
    expect(preflopRaise.callOdds).toEqual({ potBb: 1.5, callBb: 0.5 })
    const riverCallIndex = replay.steps.findIndex((step) => step.street === 'river' && step.type === 'call')
    expect(replay.steps[riverCallIndex]!.callOdds).toEqual({ potBb: 9, callBb: 3 })
    expect(calculateOdds(hand, replay, riverCallIndex)).toMatchObject({ exact: false, unknownOpponents: 1 })
    expect(calculateOdds(hand, replay, riverCallIndex + 1)).toEqual({ equity: 1, exact: true, unknownOpponents: 0 })
    expect(calculateOdds(hand, replay, 0)).toMatchObject({ exact: false, unknownOpponents: 1 })

    const raw = JSON.parse(hand.replayJson)
    raw.steps[riverCallIndex] = { ...raw.steps[riverCallIndex], allIn: true, amount: 2 }
    const shortCall = parseHandReplay({ ...hand, replayJson: JSON.stringify(raw) })
    expect(shortCall.steps[riverCallIndex]!.callOdds).toBeNull()
  })

  test('replay exposes each all-in runout street and drops folded opponents from equity', () => {
    const draft = importMultiFormatHands(MULTIWAY_ALL_IN_HAND, emptyGto).hands[0]!
    const hand: HandHistoryRecord = { ...draft, id: 'runout', userId: 'u1', batchId: 'b1', createdAt: 0 }
    const replay = parseHandReplay(hand)
    const calculateOdds = createReplayOddsCalculator()
    const turn = replay.steps.findIndex((step) => step.street === 'turn')
    const river = replay.steps.findIndex((step) => step.street === 'river')

    expect(replay.steps.slice(turn, river + 1).map((step) => [step.type, step.boardVisibleCount])).toEqual([
      ['deal', 4],
      ['deal', 5],
    ])
    expect(calculateOdds(hand, replay, 0)).toMatchObject({ unknownOpponents: 2 })
    expect(calculateOdds(hand, replay, turn)).toMatchObject({ exact: false, unknownOpponents: 1 })
    expect(calculateOdds(hand, replay, river + 1)).toEqual({ equity: 1, exact: true, unknownOpponents: 0 })
  })

  test('rebuilds Study/Practice deep links from real recorded preflop & postflop actions', () => {
    const fourBetDraft = importMultiFormatHands(DEMO_BATCHES[0]!.text, emptyGto).hands[3]!
    const row: HandHistoryRecord = {
      id: 'h-4bet',
      userId: 'u1',
      batchId: 'b1',
      createdAt: Date.now(),
      ...fourBetDraft,
    }
    const studyUrl = buildStudyDeepLink(row)
    // Hand #9101004: UTG raises to 2.5, HJ F, CO F, BTN 3-bets to 8, SB F, BB F, UTG 4-bets to 22, BTN C
    expect(studyUrl).toContain('preflop_actions=R2.5-F-F-R8-F-F-R22-C')
    expect(studyUrl).toContain('flop_actions=B30.7692-F')
    expect(studyUrl).toContain('board=Qs9c4d')

    const riverDraft = importMultiFormatHands(SAMPLE_POKERSTARS_HAND, emptyGto).hands[0]!
    expect(buildStudyDeepLink({ ...row, ...riverDraft })).toContain('river_actions=B50-C')
  })

  test('links Omaha records only to matching Study presets', () => {
    for (const [kind, holeCards] of [[4, 'AsKd5c6c'], [5, 'AsKd5c6c7c']] as const) {
      const draft = importMultiFormatHands(SAMPLE_POKERSTARS_HAND, emptyGto).hands[0]!
      const hand: HandHistoryRecord = { ...draft, id: 'plo', userId: 'u1', batchId: 'b1', createdAt: 0, holeCards, playersCount: 6 }
      expect(buildStudyDeepLink(hand)).toContain(`gametype=PLO${kind}Cash6m500zSimpleAI`)
      expect(buildStudyDeepLink({ ...hand, playersCount: 2 })).toBeNull()
      expect(buildPracticeDeepLink(hand)).toBeNull()
    }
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

  test('Browser CFR never peeks at Villain showdown cards and rejects off-tree actions honestly', async () => {
    const showdownHand: HandHistoryRecord = {
      id: 'h-no-peek',
      userId: 'u1',
      batchId: 'b1',
      site: 'PokerStars',
      format: 'Cash',
      playersCount: 6,
      stakes: '0.5/1',
      rake: '0',
      heroNickname: 'Hero',
      heroPos: 'BTN',
      villainPos: 'UTG',
      relPos: 'IP',
      holeCards: 'AsKs',
      handClass: 'AKs',
      board: 'Ah9d4c2s7h',
      streetReached: 'river',
      potType: 'SRP',
      heroPreflopAction: 'called_rfi',
      aggression: 'Caller',
      effStackBb: 100,
      potBb: 30,
      winLossBb: 15,
      allInEvBb: 15,
      wonWithSdBb: 15,
      wonWithoutSdBb: 0,
      evLossBb: 0,
      evLossPct: 0,
      gtoResult: 'unsolved',
      gtoScore: 0,
      freqDiffPct: 0,
      status: 'unsolved',
      actionsJson: '[]',
      replayJson: JSON.stringify({
        hole: ['As', 'Ks'],
        board: ['Ah', '9d', '4c', '2s', '7h'],
        heroPos: 'BTN',
        villainPos: 'UTG',
        potBb: 30,
        steps: [
          { street: 'preflop', player: 'SB', type: 'small-blind', amount: 0.5 },
          { street: 'preflop', player: 'BB', type: 'big-blind', amount: 1.0 },
          { street: 'preflop', player: 'Villain', type: 'raise', amount: 2.5, to: 2.5 },
          { street: 'preflop', player: 'Hero', type: 'call', amount: 2.5 },
          { street: 'flop', player: 'Villain', type: 'bet', amount: 3.0 },
          { street: 'flop', player: 'Hero', type: 'call', amount: 3.0 },
          { street: 'turn', player: 'Villain', type: 'bet', amount: 8.0 },
          { street: 'turn', player: 'Hero', type: 'call', amount: 8.0 },
          { street: 'river', player: 'Villain', type: 'bet', amount: 12.0 },
          { street: 'river', player: 'Hero', type: 'call', amount: 12.0 },
          { street: 'showdown', player: 'Villain', type: 'show', shownCards: ['7c', '2d'] },
        ],
      }),
      rawText: '',
      tag: '',
      tagColor: '',
      note: '',
      playedAt: Date.now(),
      createdAt: Date.now(),
    }

    const spot = buildHandBrowserCfrSpot(showdownHand, 40)
    expect(spot).not.toBeNull()
    // Villain's revealed 7c2d must NEVER be injected into UTG's range
    expect(spot!.request.oopRange).not.toContain('7c2d')
    expect(spot!.request.oopRange).not.toContain('72o')
    // Start-of-river pot is 0.5+1.0+2.5+2.5+3+3+8+8 = 28.5bb (before Villain's 12bb river bet)
    expect(spot!.request.pot).toBe(28.5)
    expect(spot!.request.facingBetBb).toBe(12)
    expect(spot!.request.displayPotBb).toBe(40.5)
    // Prior committed by Hero/Villain before river = 2.5 + 3.0 + 8.0 = 13.5bb -> remaining stack = 86.5bb
    expect(spot!.request.stack).toBe(86.5)

    // Off-tree action (open fold when facingBetBb === 0) must return null instead of fake 100% bestEntry
    const offTreeHand: HandHistoryRecord = {
      ...showdownHand,
      id: 'h-off-tree',
      replayJson: JSON.stringify({
        hole: ['As', 'Ks'],
        board: ['Ah', '9d', '4c', '2s', '7h'],
        heroPos: 'BTN',
        villainPos: 'UTG',
        potBb: 10,
        steps: [
          { street: 'preflop', player: 'Villain', type: 'raise', amount: 2.5, to: 2.5 },
          { street: 'preflop', player: 'Hero', type: 'call', amount: 2.5 },
          { street: 'river', player: 'Villain', type: 'check' },
          { street: 'river', player: 'Hero', type: 'fold' },
        ],
      }),
    }
    const offTreeGrade = await gradeHandWithBrowserCfr(offTreeHand, { iterations: 30 })
    expect(offTreeGrade).toBeNull()

  })
})
