import { Database } from 'bun:sqlite'
import { describe, expect, test } from 'bun:test'
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { projectRoot } from '../../support/project-root.ts'
import { drizzle } from 'drizzle-orm/bun-sqlite'
import { migrate } from 'drizzle-orm/bun-sqlite/migrator'

import { openGtoLibrarySqlite } from '../../../app/data/storage/drizzle/connection.ts'
import { gtoFlopReports, gtoGameModes, gtoNodes } from '../../../app/data/storage/drizzle/schema.ts'
import { createDrizzleStorageContext } from '../../../app/data/storage/index.ts'
import { importMultiFormatHands } from '../../../app/data/hand-history-importer.ts'
import { SAMPLE_POKERSTARS_HAND } from '../../fixtures/sample-hand-history.ts'
import { practiceHandWrite } from '../../fixtures/practice-hand.ts'

test('grading rolls the hand back if the batch summary fails', () => {
  withTempStorage((ctx, dir) => {
    const user = ctx.users.createUser({ email: 'grade-rollback@test.local', displayName: 'Test', passwordHash: 'unused' })
    const { hands } = importMultiFormatHands(SAMPLE_POKERSTARS_HAND, ctx.gto)
    const imported = ctx.analysis.importHands(user.id, 'PokerStars', 'rollback.txt', hands)
    if (imported.status !== 'imported') throw new Error('Fixture import failed')
    const hand = imported.hands[0]!
    const sqlite = new Database(join(dir, 'wb.sqlite'))
    try {
      sqlite.exec("CREATE TRIGGER fail_grade_rollup BEFORE UPDATE ON analysis_batches BEGIN SELECT RAISE(ABORT, 'test rollback'); END;")
      const patch = { gtoScore: 80, evLossBb: 1, evLossPct: 4, freqDiffPct: 5, gtoResult: 'correct', status: 'solved' } as const
      expect(() => ctx.analysis.updateHandGrade(user.id, hand.id, patch)).toThrow('test rollback')
      expect(ctx.analysis.getHand(user.id, hand.id)).toEqual(hand)
      expect(ctx.analysis.listBatches(user.id)).toEqual([imported.batch])
      sqlite.exec('DROP TRIGGER fail_grade_rollup')
      expect(ctx.analysis.updateHandGrade(user.id, hand.id, patch)).toMatchObject(patch)
      expect(ctx.analysis.listBatches(user.id)[0]).toMatchObject({ gradedCount: 1, avgGtoScore: 80 })
    } finally {
      sqlite.close()
    }
  })
})

test('migrating cumulative decision records preserves actions, stars and archived scores', () => {
  const dir = mkdtempSync(join(tmpdir(), 'rw-legacy-practice-'))
  const legacyMigrations = join(dir, 'legacy-migrations')
  const workbenchDbPath = join(dir, 'wb.sqlite')
  try {
    cpSync(join(projectRoot, 'drizzle/workbench'), legacyMigrations, { recursive: true })
    const journalPath = join(legacyMigrations, 'meta/_journal.json')
    const journal = JSON.parse(readFileSync(journalPath, 'utf8')) as { entries: Array<{ idx: number }> }
    journal.entries = journal.entries.filter(({ idx }) => idx <= 4)
    writeFileSync(journalPath, JSON.stringify(journal))

    const old = new Database(workbenchDbPath)
    const firstAction = { street: 'flop', actor: 'BB', label: 'Bet 33%', code: 'B33', potBb: 9, isHero: true }
    const latestActions = [
      firstAction,
      { street: 'flop', actor: 'BTN', label: 'Call', code: 'C', potBb: 12, isHero: false },
      { street: 'turn', actor: 'BB', label: 'Check', code: 'X', potBb: 15, isHero: true },
    ]
    try {
      old.exec('PRAGMA foreign_keys=ON')
      migrate(drizzle(old), { migrationsFolder: legacyMigrations })
      old.query(`INSERT INTO users (id,email,display_name,password_hash,created_at,updated_at)
        VALUES ('old-user','legacy@example.invalid','Legacy','fixture',1,1)`).run()
      old.query(`INSERT INTO practice_sessions (id,user_id,name,format,hands_count,moves_count,grading_counts_json,created_at)
        VALUES ('old-session','old-user','Legacy session','Cash',2,3,'{}',1)`).run()
      const insert = old.query(`INSERT INTO practice_hands (
        id,user_id,session_id,hand_id,format,pot_type,hero_pos,hole_cards,board,grade,gto_score,ev_loss_bb,
        ev_loss_pot_pct,freq_diff_pct,actions_json,spot_url,starred,created_at
      ) VALUES (?, 'old-user','old-session',?,'Cash','SRP','BB','7h7d',?,?,?,?,0,0,?,'/study/strategy',?,?)`)
      insert.run('old-move-1', 'old-hand', 'AsKd7c', 'best', 100, 0, JSON.stringify([firstAction]), 0, 2)
      insert.run('old-move-2', 'old-hand', 'AsKd7c4h', 'mistake', 40, 2, JSON.stringify(latestActions), 1, 3)
      insert.run('legacy-without-hand-id', null, 'AsKd7c', 'best', 100, 0, '[]', 0, 4)
    } finally {
      old.close()
    }

    const migrated = createDrizzleStorageContext({ workbenchDbPath, gtoDbPath: ':memory:', seedDefaults: false })
    try {
      const restored = migrated.practice.getPracticeHand('old-user', 'old-hand')
      expect(restored).toMatchObject({ status: 'partial', board: 'AsKd7c4h', starred: true, actions: latestActions })
      expect(restored?.decisions).toMatchObject([
        { id: expect.any(Number), board: 'AsKd7c', actionIndex: 0, gtoScore: 100 },
        { id: expect.any(Number), board: 'AsKd7c4h', actionIndex: 2, gtoScore: 40 },
      ])
      const standalone = migrated.practice.getPracticeHand('old-user', 'legacy-without-hand-id')
      expect(standalone).toMatchObject({ status: 'partial', board: 'AsKd7c', actions: [], decisions: [], grade: null })
      expect(migrated.practice.getPracticeSession('old-user', 'old-session')).toMatchObject({ handsCount: 2, movesCount: 2 })
      const fresh = new Database(workbenchDbPath)
      try {
        expect(fresh.query('SELECT count(*) AS n FROM practice_legacy_decisions').get()).toEqual({ n: 3 })
        expect(fresh.query(`SELECT grade, gto_score FROM practice_legacy_decisions WHERE legacy_id = 'legacy-without-hand-id'`).get())
          .toEqual({ grade: 'best', gto_score: 100 })
        expect(fresh.query('PRAGMA foreign_key_check').all()).toEqual([])
      } finally {
        fresh.close()
      }
    } finally {
      migrated.close()
    }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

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
    try {
      rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 })
    } catch {}
  }
}

describe('Drizzle SQLite storage & multi-user isolation', () => {
  test('repository interfaces module has zero ORM or SQLite driver imports', () => {
    const src = readFileSync(join(projectRoot, 'app/data/storage/interfaces.ts'), 'utf8')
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
      expect(Number.isSafeInteger(sA.id)).toBe(true)
      expect(ctx.users.findSession(sA.token)?.user.id).toBe(userA.id)
      ctx.users.deleteSession(sA.token)
      expect(ctx.users.findSession(sA.token)).toBeNull()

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
      const hand = practiceHandWrite({ sessionId: sessCustom.id, holeCards: 'AsKd', board: 'Qs7h2c' })
      const recorded = ctx.practice.recordPracticeHand(userA.id, hand)
      ctx.practice.recordPracticeHand(userA.id, practiceHandWrite({
        sessionId: sessCustom.id, holeCards: 'JhTd', board: 'AdKc4s',
        grade: 'mistake', gtoScore: 60, evLossBb: 1.4, evLossPotPct: 22, freqDiffPct: 35,
      }))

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
      expect(ctx.practice.getPracticeHand(userB.id, recorded.id)).toBeNull()
      expect(ctx.practice.getPracticeHand(userB.id, hand.writeKey)).toBeNull()
      expect(ctx.practice.getPracticeSession(userB.id, sessCustom.id)).toBeNull()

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
      ctx.practice.recordPracticeHand(userA.id, practiceHandWrite({
        sessionId: sessPub.id, potType: '3bet', heroPos: 'CO', holeCards: 'AcKc', board: 'Ts8h3d',
        grade: 'correct', gtoScore: 90, evLossBb: 0.1, evLossPotPct: 1, freqDiffPct: 8,
      }))
      expect(ctx.practice.listDrills(userA.id, { type: 'public' }).find((d) => d.id === publicDrillId)?.handsPlayed).toBe(1)
      expect(ctx.practice.listDrills(userB.id, { type: 'public' }).find((d) => d.id === publicDrillId)?.handsPlayed).toBe(0)
    })
  })

  test('increments practice totals exactly across retries and multiple decisions per hand', () => {
    withTempStorage((ctx, dir) => {
      const user = ctx.users.createUser({ email: 'totals@example.invalid', displayName: 'Totals', passwordHash: 'fixture' })
      const drill = ctx.practice.createDrill(user.id, {
        name: 'Drill', format: 'Cash', tags: [], starred: false, sortOrder: 0, configJson: '{}',
      })
      const session = ctx.practice.createSessionRecord(user.id, {
        drillId: drill.id, name: 'Session', format: 'Cash',
        handsCount: 4, movesCount: 5, mistakesCount: 2,
        gtoScoreAvg: 50, evLossTotal: 10, evLossAvg: 2, freqDiffAvg: 20, starred: false,
        gradingCounts: { best: 0, correct: 0, inaccuracy: 0, mistake: 2, blunder: 0 },
      })
      const input = practiceHandWrite({
        sessionId: session.id, heroPos: 'BB', holeCards: 'AsKd', board: '7c4h2s', evLossBb: 0.004, freqDiffPct: 0.04,
      })
      const turn = { ...input, board: '7c4h2s9d', revision: 2,
        actions: [...input.actions, { ...input.actions[0]!, street: 'turn' as const }],
        decision: { ...input.decision, writeKey: crypto.randomUUID(), actionIndex: 1, board: '7c4h2s9d' },
      }
      const river = { ...input, board: '7c4h2s9dTc', revision: 3,
        actions: [...turn.actions, { ...input.actions[0]!, street: 'river' as const }],
        decision: { ...input.decision, writeKey: crypto.randomUUID(), actionIndex: 2, board: '7c4h2s9dTc' },
      }
      const different = practiceHandWrite({
        sessionId: session.id, heroPos: 'BB', holeCards: 'AsKd', board: '7c4h2s', grade: 'mistake',
        gtoScore: 40, evLossBb: 0.004, freqDiffPct: 0.04,
      })
      const [initial, retried, latest, late, other] = [input, input, river, turn, different].map((write) => {
        const result = ctx.practice.recordPracticeHand(user.id, write)
        expect(Number.isSafeInteger(result.id)).toBe(true)
        expect(Number.isSafeInteger(result.decisionId)).toBe(true)
        expect(result).toMatchObject({
          writeKey: write.writeKey, decisionWriteKey: write.decision.writeKey,
        })
        return result
      })
      expect(retried).toEqual(initial!)
      expect([latest!.id, late!.id]).toEqual([initial!.id, initial!.id])
      expect(other!.id).toBeGreaterThan(initial!.id)
      const sqlite = new Database(join(dir, 'wb.sqlite'))
      try {
        expect(sqlite.query('SELECT count(*) AS n FROM practice_hands WHERE session_id = ?').get(session.id)).toEqual({ n: 2 })
        expect(sqlite.query('SELECT count(*) AS n FROM practice_decisions').get()).toEqual({ n: 4 })
      } finally {
        sqlite.close()
      }
      expect(ctx.practice.listSessions(user.id)[0]).toMatchObject({
        handsCount: 2, movesCount: 4, mistakesCount: 1, gtoScoreAvg: 85, evLossTotal: 0.02,
        gradingCounts: { best: 3, mistake: 1 },
      })
      expect(ctx.practice.listDrills(user.id, { type: 'my' })[0]).toMatchObject({ handsPlayed: 2, avgGtoScore: 85 })
      expect(ctx.practice.getPracticeHand(user.id, initial!.id)).toMatchObject({
        revision: 3, board: river.board, decisions: [
          { id: initial!.decisionId, actionIndex: 0 },
          { id: late!.decisionId, actionIndex: 1 },
          { id: latest!.decisionId, actionIndex: 2 },
        ],
      })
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

  test('regression H2/H3/H4/H5/H7/H22/L2/M1/M29: repo edge cases, search normalization, GTO fallback & transactions', () => {
    withTempStorage((ctx, dir) => {
      const userA = ctx.users.findByEmail('player@example.com')!
      const userB = ctx.users.createUser({
        email: 'repo-regress@example.com',
        displayName: 'Repo Regress',
        passwordHash: Bun.password.hashSync('secret456'),
      })

      // H7: merging trainerPrefsJson preserves default keys
      const mergedSettings = ctx.settings.upsertSettings(userA.id, {
        trainerPrefsJson: JSON.stringify({ customFlag: { enabled: true, mode: 'Study' } }),
      })
      const parsedTrainer = JSON.parse(mergedSettings.trainerPrefsJson)
      expect(parsedTrainer.tables).toBe(1)
      expect(parsedTrainer.showTips).toBe(true)
      expect(parsedTrainer.customFlag).toEqual({ enabled: true, mode: 'Study' })

      // H22: HuSng vs HuSnG case-insensitive matching across drills, sessions, hands & totals
      const huDrill = ctx.practice.createDrill(userA.id, {
        name: 'HU SNG Spot',
        format: 'HuSng' as any,
        tags: ['hu'],
        starred: false,
        sortOrder: 0,
        configJson: '{}',
      })
      const huSess = ctx.practice.createSessionRecord(userA.id, {
        drillId: huDrill.id,
        name: 'HU Session',
        format: 'HuSng',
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
      for (const hand of [
        { heroPos: 'SB', holeCards: 'AsKd', board: '7c4h2s' },
        { heroPos: 'BB', holeCards: 'AhKh', board: 'Qs7h2c', potType: '3bet', grade: 'correct',
          gtoScore: 90, evLossBb: 0.1, evLossPotPct: 1, freqDiffPct: 5 },
        { heroPos: 'BTN', holeCards: 'AdAs', board: 'Kc8d3s' },
      ] as const) {
        ctx.practice.recordPracticeHand(userA.id, practiceHandWrite({ sessionId: huSess.id, format: 'HuSng', ...hand }))
      }

      expect(ctx.practice.listDrills(userA.id, { type: 'my', format: 'HuSnG' }).map((d) => d.id)).toEqual([huDrill.id])
      expect(ctx.practice.listSessions(userA.id, { format: 'HuSnG' }).map((s) => s.id)).toEqual([huSess.id])
      expect(ctx.practice.listPracticeHands(userA.id, { format: 'HuSnG' }).total).toBe(3)
      expect(ctx.practice.getPracticeTotals(userA.id, { format: 'HuSnG' }).handsCount).toBe(3)

      // H5: handClass search matches AK / AKo / AKs / AA / exact cards
      expect(ctx.practice.listPracticeHands(userA.id, { handClass: 'AK' }).total).toBe(2)
      expect(ctx.practice.listPracticeHands(userA.id, { handClass: 'AKo' }).rows.map((h) => h.holeCards)).toEqual(['AsKd'])
      expect(ctx.practice.listPracticeHands(userA.id, { handClass: 'AKs' }).rows.map((h) => h.holeCards)).toEqual(['AhKh'])
      expect(ctx.practice.listPracticeHands(userA.id, { handClass: 'AA' }).rows.map((h) => h.holeCards)).toEqual(['AdAs'])

      // H2: blank rename / empty patch does not throw Drizzle "No values to set"
      expect(ctx.practice.updateSession(userA.id, huSess.id, { name: '   ' })?.name).toBe('HU Session')
      expect(ctx.practice.updateDrill(userA.id, huDrill.id, { name: '   ' })?.name).toBe('HU SNG Spot')

      // M1: foreign sessionId rejected
      expect(() =>
        ctx.practice.recordPracticeHand(userB.id, practiceHandWrite({
          sessionId: huSess.id, holeCards: '2c3d', board: 'AsKd7c', grade: 'blunder',
          gtoScore: 0, evLossBb: 5, evLossPotPct: 50, freqDiffPct: 100,
        })),
      ).toThrow()
      expect(ctx.practice.listPracticeHands(userA.id, { sessionId: huSess.id }).total).toBe(3)

      // H3 + L2 + M29: analysis reports VPIP_TO_PFR byPosition, players filter, and full-set byPosition in getHandsResults
      const batchA = ctx.analysis.createBatch(userA.id, {
        source: 'PokerStars',
        filename: 'm29.txt',
        handCount: 105,
        gradedCount: 105,
        avgGtoScore: 80,
        netWonBb: 105,
        allInEvBb: 105,
        status: 'completed',
      })
      const bulkHands = Array.from({ length: 105 }, (_, i) => ({
        site: 'PokerStars',
        format: 'Cash',
        playersCount: 6,
        stakes: 'NL50',
        rake: '5%',
        heroNickname: 'HeroA',
        heroPos: i < 5 ? 'UTG' : 'BTN',
        villainPos: 'BB',
        relPos: (i < 5 ? 'OOP' : 'IP') as 'IP' | 'OOP',
        holeCards: 'AsKd',
        handClass: 'AKo',
        board: '7c4h2s',
        streetReached: 'flop' as const,
        potType: 'SRP' as const,
        heroPreflopAction: 'made_rfi',
        aggression: 'Raiser' as const,
        effStackBb: 100,
        potBb: 6,
        winLossBb: 1,
        allInEvBb: 1,
        wonWithSdBb: 0,
        wonWithoutSdBb: 1,
        evLossBb: 0,
        evLossPct: 0,
        gtoResult: 'best' as const,
        gtoScore: 90,
        freqDiffPct: 0,
        status: 'solved' as const,
        actionsJson: '{}',
        replayJson: '{}',
        rawText: `raw-${i}`,
        tag: '',
        tagColor: '',
        note: '',
        playedAt: 1700000000000 + i * 1000,
      }))
      const insertedBulk = ctx.analysis.insertHands(userA.id, batchA.id, bulkHands)

      // H2 on updateHandNoteTag with empty patch
      expect(ctx.analysis.updateHandNoteTag(userA.id, insertedBulk[0]!.id, {})?.id).toBe(insertedBulk[0]!.id)

      // M29: 5 oldest hands are UTG (outside recentHands slice(0, 100)), must still appear in byPosition
      const resultsWithPos = ctx.analysis.getHandsResults(userA.id) as ReturnType<typeof ctx.analysis.getHandsResults> & {
        byPosition?: Array<{ pos: string; hands: number; net: number; ev: number; gto: number }>
      }
      expect(resultsWithPos.recentHands).toHaveLength(100)
      expect(resultsWithPos.byPosition?.find((p) => p.pos === 'UTG')?.hands).toBe(5)
      expect(resultsWithPos.byPosition?.find((p) => p.pos === 'BTN')?.hands).toBe(100)

      // H3: VPIP_TO_PFR byPosition is 100% for UTG and BTN, not 0.0%
      const rep6 = ctx.analysis.getGtoReports(userA.id, { players: 6 })
      const vpipToPfr = rep6.find((m) => m.statKey === 'VPIP_TO_PFR')!
      expect(vpipToPfr.byPosition.find((p) => p.pos === 'UTG')?.heroPct).toBe(100)
      expect(vpipToPfr.byPosition.find((p) => p.pos === 'BTN')?.heroPct).toBe(100)

      // L2: players filter excludes 6-max hands when players: 2 is queried
      const rep2 = ctx.analysis.getGtoReports(userA.id, { players: 2 })
      expect(rep2.find((m) => m.statKey === 'VPIP')?.sampleCount).toBe(0)

      // H4: gto-library-repo fallback must preserve preflopActions & avoid returning flop root for turn/river branches
      const gtoPath2 = join(dir, 'gto-h4.sqlite')
      const gtoWrite = openGtoLibrarySqlite(gtoPath2, { readonly: false })
      try {
        const flopSpot = {
          spotKey: 'Cash6mGeneral_6mNL50R50|100|F-F-F-R2.5-F-C|0|Ts7h3s',
          gametype: 'Cash6mGeneral_6mNL50R50',
          depth: '100',
          street: 'flop',
          board: 'Ts7h3s',
          preflopActions: 'F-F-F-R2.5-F-C',
          flopActions: '',
          turnActions: '',
          riverActions: '',
          historySpot: 0,
          actorPos: 'BB',
          villainPos: 'BTN',
          potType: 'SRP',
          potBb: 5.5,
          stackBb: 97.5,
          exactPrecomputed: true,
          actions: [],
          heroRangeCount: 100,
          villainRangeCount: 100,
          avgEv: 2.5,
          avgEq: 0.45,
          avgEqr: 1.0,
          matrix: {},
          combos: [],
          breakdown: [],
          blockers: [],
          historyTrail: [],
        }
        gtoWrite.db
          .insert(gtoNodes)
          .values({
            spotKey: flopSpot.spotKey,
            gametype: flopSpot.gametype,
            depth: '100',
            preflopActions: 'F-F-F-R2.5-F-C',
            flopActions: '',
            turnActions: '',
            riverActions: '',
            board: 'Ts7h3s',
            historySpot: 0,
            street: 'flop',
            actorPos: 'BB',
            villainPos: 'BTN',
            potType: 'SRP',
            potBb: 5.5,
            stackBb: 97.5,
            payloadZstd: Buffer.from(Bun.zstdCompressSync(new TextEncoder().encode(JSON.stringify(flopSpot)))),
          })
          .run()
      } finally {
        gtoWrite.sqlite.close()
      }
      const gtoReadCtx = createDrizzleStorageContext({
        workbenchDbPath: join(dir, 'wb-h4.sqlite'),
        gtoDbPath: gtoPath2,
        readonlyGto: true,
        seedDefaults: false,
      })
      try {
        expect(
          gtoReadCtx.gto.getSpotSolution({
            gametype: 'Cash6mGeneral_6mNL50R50',
            depth: '100',
            preflopActions: 'F-F-R2.5-F-R7-F-R18-C',
            board: 'Ts7h3s',
            historySpot: 0,
          }),
        ).toBeNull()
        expect(
          gtoReadCtx.gto.getSpotSolution({
            gametype: 'Cash6mGeneral_6mNL50R50',
            depth: '100',
            preflopActions: 'F-F-F-R2.5-F-C',
            turnActions: 'X',
            board: 'Ts7h3s',
            historySpot: 0,
          }),
        ).toBeNull()
        expect(
          gtoReadCtx.gto.getSpotSolution({
            gametype: 'Cash6mGeneral_6mNL50R50',
            depth: '100',
            preflopActions: 'F-F-F-R2.5-F-C',
            board: 'Ts7h3s',
            historySpot: 1,
          })?.spotKey,
        ).toBe('Cash6mGeneral_6mNL50R50|100|F-F-F-R2.5-F-C|0|Ts7h3s')
      } finally {
        gtoReadCtx.close()
      }
    })
  })
})
