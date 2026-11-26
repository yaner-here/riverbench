import { describe, expect, test } from 'bun:test'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { openGtoLibrarySqlite } from '../app/data/storage/drizzle/connection.ts'
import { gtoFlopReports, gtoGameModes, gtoNodes } from '../app/data/storage/drizzle/schema.ts'
import { createDrizzleStorageContext } from '../app/data/storage/index.ts'

function withTempStorage(fn: (ctx: ReturnType<typeof createDrizzleStorageContext>, dir: string) => void) {
  const dir = mkdtempSync(join(tmpdir(), 'rw-drizzle-storage-'))
  const gtoPath = join(dir, 'gto.sqlite')
  const wbPath = join(dir, 'wb.sqlite')

  // Seed sample GTO DB readwrite first, then reopen read-only via createDrizzleStorageContext
  const gtoInit = openGtoLibrarySqlite(gtoPath, { readonly: false })
  try {
    gtoInit.db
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
        name: 'Cash • 6Max • NL50 • 常规',
        isDefault: 1,
        nodeCount: 2,
        spotCount: 2,
      })
      .run()

    const preflopPayload = {
      spotKey: 'Cash6mGeneral_6mNL50R50|100||0|',
      gametype: 'Cash6mGeneral_6mNL50R50',
      depth: '100',
      street: 'preflop',
      board: '',
      preflopActions: '',
      flopActions: '',
      turnActions: '',
      riverActions: '',
      historySpot: 0,
      actorPos: 'UTG',
      villainPos: 'BB',
      potType: 'RFI',
      potBb: 1.5,
      stackBb: 100,
      exactPrecomputed: true,
      actions: [
        { code: 'F', label: 'Fold', sizeBb: null, kind: 'fold', totalFreq: 0.818, combosCount: 1084 },
        { code: 'R2.5', label: 'Raise 2.5', sizeBb: 2.5, kind: 'raise', totalFreq: 0.182, combosCount: 242 },
      ],
      heroRangeCount: 1326,
      villainRangeCount: 1326,
      avgEv: 0.14,
      avgEq: 0.51,
      avgEqr: 1.04,
      matrix: {
        AA: { hand: 'AA', combos: 6, reach: 1, ev: 8.95, eq: 0.852, eqr: 1.15, probs: { F: 0, 'R2.5': 1 }, actionEvs: { F: 0, 'R2.5': 8.95 } },
      },
      combos: [
        {
          combo: 'AsAh',
          hand: 'AA',
          weight: 1,
          ev: 8.95,
          eq: 0.852,
          eqr: 1.15,
          blockerEvDelta: 0.12,
          blockerFoldDelta: 2.4,
          probs: { F: 0, 'R2.5': 1 },
          actionEvs: { F: 0, 'R2.5': 8.95 },
          handCategory: 'overpair',
          drawCategory: 'none',
        },
      ],
      breakdown: [{ category: 'overpair', group: 'made', combos: 6, pct: 0.45, ev: 8.95, eq: 0.852, probs: { F: 0, 'R2.5': 1 } }],
      blockers: [{ card: 'As', rank: 'A', suit: 's', heroFoldDeltaPct: -1.8, villainContinueDeltaPct: -2.4, evShiftBb: 0.12 }],
      historyTrail: [],
    }

    gtoInit.db
      .insert(gtoNodes)
      .values({
        spotKey: preflopPayload.spotKey,
        gametype: 'Cash6mGeneral_6mNL50R50',
        depth: '100',
        preflopActions: '',
        flopActions: '',
        turnActions: '',
        riverActions: '',
        board: '',
        historySpot: 0,
        street: 'preflop',
        actorPos: 'UTG',
        villainPos: 'BB',
        potType: 'RFI',
        potBb: 1.5,
        stackBb: 100,
        payloadZstd: Buffer.from(Bun.zstdCompressSync(new TextEncoder().encode(JSON.stringify(preflopPayload)))),
      })
      .run()

    gtoInit.db
      .insert(gtoFlopReports)
      .values({
        gametype: 'Cash6mGeneral_6mNL50R50',
        depth: '100',
        preflopActions: 'F-F-F-R2.5-F-C',
        flop: 'AsKd7c',
        suitClass: 'rainbow',
        pairClass: 'unpaired',
        connClass: 'disconnected',
        highCard: 'A',
        midCard: 'K',
        lowCard: '7',
        subset25: 1,
        subset49: 1,
        subset85: 1,
        oopEq: 41.2,
        ipEq: 58.8,
        oopEv: 1.85,
        ipEv: 3.65,
        potBb: 5.5,
        actionFreqsJson: JSON.stringify({ X: 0.18, B33: 0.54, B75: 0.28 }),
      })
      .run()
  } finally {
    gtoInit.sqlite.close()
  }

  const ctx = createDrizzleStorageContext({
    workbenchDbPath: wbPath,
    gtoDbPath: gtoPath,
    readonlyGto: true,
    seedDefaults: true,
  })
  try {
    fn(ctx, dir)
  } finally {
    ctx.close()
    Bun.gc(true)
    try {
      ctx.close()
    } catch {}
    rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 })
  }
}

describe('Drizzle SQLite storage & multi-user isolation', () => {
  test('repository interfaces module has zero ORM or SQLite driver imports', () => {
    const src = readFileSync(join(import.meta.dir, '../app/data/storage/interfaces.ts'), 'utf8')
    expect(src).not.toContain('drizzle-orm')
    expect(src).not.toContain('bun:sqlite')
  })

  test('enforces strict multi-user hand history, batch, settings, and practice isolation', () => {
    withTempStorage((ctx) => {
      const userA = ctx.users.findByEmail('player@example.com')!
      const userB = ctx.users.createUser({
        email: 'second@example.com',
        displayName: 'Second User',
        passwordHash: Bun.password.hashSync('secret456'),
      })

      expect(userA.id).not.toBe(userB.id)
      expect(Bun.password.verifySync('player123', userA.passwordHash)).toBe(true)

      // Sessions
      const sA = ctx.users.createSession(userA.id, 60_000)
      expect(ctx.users.findSession(sA.id)?.user.id).toBe(userA.id)
      ctx.users.deleteSession(sA.id)
      expect(ctx.users.findSession(sA.id)).toBeNull()

      // Settings isolation
      ctx.settings.upsertSettings(userA.id, { locale: 'en', variant: 'plo4' })
      expect(ctx.settings.getSettings(userA.id).locale).toBe('en')
      expect(ctx.settings.getSettings(userB.id).locale).toBe('zh')
      expect(ctx.settings.getSettings(userB.id).variant).toBe('nlholdem')

      // Analysis batches + hands isolation
      const batchA = ctx.analysis.createBatch(userA.id, {
        source: 'PokerStars',
        filename: 'sessionA.txt',
        handCount: 2,
        gradedCount: 2,
        avgGtoScore: 84,
        netWonBb: 6.5,
        allInEvBb: 4.0,
        status: 'completed',
      })
      const batchB = ctx.analysis.createBatch(userB.id, {
        source: 'GGPoker',
        filename: 'sessionB.txt',
        handCount: 1,
        gradedCount: 1,
        avgGtoScore: 45,
        netWonBb: -10,
        allInEvBb: -8,
        status: 'completed',
      })

      const insertedA = ctx.analysis.insertHands(userA.id, batchA.id, [
        {
          site: 'PokerStars',
          format: 'Cash',
          playersCount: 6,
          stakes: 'NL50',
          rake: '5%',
          heroNickname: 'HeroA',
          heroPos: 'BTN',
          villainPos: 'BB',
          relPos: 'IP',
          holeCards: 'AsKd',
          handClass: 'AKo',
          board: '7c4h2sJdAc',
          streetReached: 'river',
          potType: 'SRP',
          heroPreflopAction: 'made_rfi',
          aggression: 'Raiser',
          effStackBb: 100,
          potBb: 12,
          winLossBb: 6,
          allInEvBb: 4,
          wonWithSdBb: 6,
          wonWithoutSdBb: 0,
          evLossBb: 0.1,
          evLossPct: 0.8,
          gtoResult: 'best',
          gtoScore: 95,
          freqDiffPct: 2,
          status: 'solved',
          actionsJson: '{}',
          replayJson: '{}',
          rawText: 'rawA1',
          tag: 'Review',
          tagColor: 'blue',
          note: 'Good value bet',
          playedAt: 1700000001000,
        },
        {
          site: 'PokerStars',
          format: 'Cash',
          playersCount: 6,
          stakes: 'NL50',
          rake: '5%',
          heroNickname: 'HeroA',
          heroPos: 'SB',
          villainPos: 'BB',
          relPos: 'OOP',
          holeCards: 'QsJs',
          handClass: 'QJs',
          board: 'AsKd7c',
          streetReached: 'flop',
          potType: '3-Bet',
          heroPreflopAction: '3bet',
          aggression: 'Raiser',
          effStackBb: 100,
          potBb: 18,
          winLossBb: 0.5,
          allInEvBb: 0,
          wonWithSdBb: 0,
          wonWithoutSdBb: 0.5,
          evLossBb: 1.5,
          evLossPct: 8.3,
          gtoResult: 'mistake',
          gtoScore: 73,
          freqDiffPct: 18,
          status: 'solved',
          actionsJson: '{}',
          replayJson: '{}',
          rawText: 'rawA2',
          tag: '',
          tagColor: '',
          note: '',
          playedAt: 1700000002000,
        },
      ])

      ctx.analysis.insertHands(userB.id, batchB.id, [
        {
          site: 'GGPoker',
          format: 'Hu SnG',
          playersCount: 2,
          stakes: '40/80',
          rake: '0%',
          heroNickname: 'HeroB',
          heroPos: 'BB',
          villainPos: 'SB',
          relPos: 'OOP',
          holeCards: '7s2d',
          handClass: '72o',
          board: 'AcKcQc',
          streetReached: 'flop',
          potType: 'Limp',
          heroPreflopAction: 'faced_rfi',
          aggression: 'Caller',
          effStackBb: 20,
          potBb: 4,
          winLossBb: -10,
          allInEvBb: -8,
          wonWithSdBb: -10,
          wonWithoutSdBb: 0,
          evLossBb: 4,
          evLossPct: 100,
          gtoResult: 'blunder',
          gtoScore: 10,
          freqDiffPct: 90,
          status: 'solved',
          actionsJson: '{}',
          replayJson: '{}',
          rawText: 'rawB1',
          tag: '',
          tagColor: '',
          note: '',
          playedAt: 1700000003000,
        },
      ])

      expect(ctx.analysis.listHands(userA.id).total).toBe(2)
      expect(ctx.analysis.listHands(userB.id).total).toBe(1)
      expect(ctx.analysis.getHand(userB.id, insertedA[0].id)).toBeNull()
      expect(ctx.analysis.updateHandNoteTag(userB.id, insertedA[0].id, { note: 'hijack' })).toBeNull()
      expect(ctx.analysis.listBatches(userA.id).length).toBe(1)
      expect(ctx.analysis.deleteBatch(userB.id, batchA.id)).toBe(false)

      // Results & Stats & Reports computed accurately per user
      const resA = ctx.analysis.getHandsResults(userA.id)
      expect(resA.handsCount).toBe(2)
      expect(resA.netWonBb).toBe(6.5)
      expect(resA.matrix.AKo.winLossBb).toBe(6)

      const statsA = ctx.analysis.getHandsStats(userA.id)
      expect(statsA.gtoScorePct).toBe(84)

      const reportsB = ctx.analysis.getGtoReports(userB.id)
      expect(reportsB.find((m) => m.statKey === 'VPIP')?.heroPct).toBe(100)

      // Practice drills: public visible to both, custom private to owner
      const drillA = ctx.practice.createDrill(userA.id, {
        name: 'My Custom BTN Cbet',
        format: 'Cash',
        tags: ['BTN'],
        starred: true,
        sortOrder: 1,
        configJson: JSON.stringify({ potType: 'SRP' }),
      })
      expect(ctx.practice.listDrills(userA.id, { type: 'my' }).map((d) => d.id)).toEqual([drillA.id])
      expect(ctx.practice.listDrills(userB.id, { type: 'my' })).toEqual([])
      expect(ctx.practice.listDrills(userB.id, { type: 'public' }).length).toBeGreaterThanOrEqual(5)

      // Practice session + linked hands recompute session & drill metrics with strict user isolation
      const publicDrillId = ctx.practice.listDrills(userA.id, { type: 'public' })[0]!.id
      const sessCustom = ctx.practice.createSessionRecord(userA.id, {
        drillId: drillA.id,
        name: 'Custom BTN Cbet Session',
        format: 'Cash',
        handsCount: 0,
        movesCount: 0,
        mistakesCount: 0,
        gtoScoreAvg: 0,
        evLossTotal: 0,
        evLossAvg: 0,
        freqDiffAvg: 0,
        starred: false,
        gradingCounts: { best: 0, correct: 0, inaccuracy: 0, mistake: 0, blunder: 0 },
      })
      ctx.practice.recordPracticeHand(userA.id, {
        sessionId: sessCustom.id,
        format: 'Cash',
        potType: 'SRP',
        heroPos: 'BTN',
        holeCards: 'AsKd',
        board: 'Qs7h2c',
        grade: 'best',
        gtoScore: 100,
        evLossBb: 0,
        evLossPotPct: 0,
        freqDiffPct: 0,
        actionsJson: '[]',
        spotUrl: '/solutions?strategy_view=strategy',
        starred: false,
      })
      ctx.practice.recordPracticeHand(userA.id, {
        sessionId: sessCustom.id,
        format: 'Cash',
        potType: 'SRP',
        heroPos: 'BTN',
        holeCards: 'JhTd',
        board: 'AdKc4s',
        grade: 'mistake',
        gtoScore: 60,
        evLossBb: 1.4,
        evLossPotPct: 22,
        freqDiffPct: 35,
        actionsJson: '[]',
        spotUrl: '/solutions?strategy_view=strategy',
        starred: false,
      })

      const sessListA = ctx.practice.listSessions(userA.id)
      expect(sessListA).toHaveLength(1)
      expect(sessListA[0]!.handsCount).toBe(2)
      expect(sessListA[0]!.movesCount).toBe(2)
      expect(sessListA[0]!.mistakesCount).toBe(1)
      expect(sessListA[0]!.gtoScoreAvg).toBe(80)
      expect(sessListA[0]!.evLossTotal).toBe(1.4)
      expect(sessListA[0]!.gradingCounts).toEqual({ best: 1, correct: 0, inaccuracy: 0, mistake: 1, blunder: 0 })

      const filteredBySess = ctx.practice.listPracticeHands(userA.id, { sessionId: sessCustom.id })
      expect(filteredBySess.total).toBe(2)
      expect(ctx.practice.listPracticeHands(userB.id, { sessionId: sessCustom.id }).total).toBe(0)

      const updatedDrillA = ctx.practice.listDrills(userA.id, { type: 'my' })[0]!
      expect(updatedDrillA.handsPlayed).toBe(2)
      expect(updatedDrillA.avgGtoScore).toBe(80)

      // Public drill stats are aggregated per user without leaking across users
      const sessPub = ctx.practice.createSessionRecord(userA.id, {
        drillId: publicDrillId,
        name: 'Public Drill Session',
        format: 'Cash',
        handsCount: 0,
        movesCount: 0,
        mistakesCount: 0,
        gtoScoreAvg: 0,
        evLossTotal: 0,
        evLossAvg: 0,
        freqDiffAvg: 0,
        starred: false,
        gradingCounts: { best: 0, correct: 0, inaccuracy: 0, mistake: 0, blunder: 0 },
      })
      ctx.practice.recordPracticeHand(userA.id, {
        sessionId: sessPub.id,
        format: 'Cash',
        potType: '3bet',
        heroPos: 'CO',
        holeCards: 'AcKc',
        board: 'Ts8h3d',
        grade: 'correct',
        gtoScore: 90,
        evLossBb: 0.1,
        evLossPotPct: 1,
        freqDiffPct: 8,
        actionsJson: '[]',
        spotUrl: '/solutions?strategy_view=strategy',
        starred: false,
      })
      expect(ctx.practice.listDrills(userA.id, { type: 'public' }).find((d) => d.id === publicDrillId)?.handsPlayed).toBe(1)
      expect(ctx.practice.listDrills(userB.id, { type: 'public' }).find((d) => d.id === publicDrillId)?.handsPlayed).toBe(0)
    })
  })

  test('reads precomputed GTO decisions and aggregated flop reports strictly read-only', () => {
    withTempStorage((ctx) => {
      expect(ctx.gto.hasData()).toBe(true)
      const modes = ctx.gto.listGameModes({ format: 'Cash', players: 6 })
      expect(modes.length).toBe(1)
      expect(modes[0].stakes).toBe('NL50')

      const spot = ctx.gto.getSpotSolution({
        gametype: 'Cash6mGeneral_6mNL50R50',
        depth: '100',
        preflopActions: '',
      })
      expect(spot?.actorPos).toBe('UTG')
      expect(spot?.matrix.AA.ev).toBe(8.95)
      expect(spot?.blockers[0].card).toBe('As')

      const reports = ctx.gto.listAggregatedReports({
        gametype: 'Cash6mGeneral_6mNL50R50',
        depth: '100',
        subset: '25',
      })
      expect(reports.total).toBe(1)
      expect(reports.rows[0].flop).toBe('AsKd7c')
    })
  })
})
