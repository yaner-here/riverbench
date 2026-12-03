import { Database } from 'bun:sqlite'
import { expect, test } from 'bun:test'
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { projectRoot } from '../../support/project-root.ts'
import { drizzle } from 'drizzle-orm/bun-sqlite'
import { migrate } from 'drizzle-orm/bun-sqlite/migrator'

import { openGtoLibrarySqlite, openWorkbenchSqlite } from '../../../app/data/storage/drizzle/connection.ts'
import { DrizzleGtoLibraryRepository } from '../../../app/data/storage/drizzle/gto-library-repo.ts'
import { createDrizzleStorageContext } from '../../../app/data/storage/index.ts'
import { sessionCookie } from '../../../app/middleware/auth.ts'
import { createAppRouter } from '../../../app/router.ts'
import { practiceHandWrite } from '../../fixtures/practice-hand.ts'

function openLegacyDatabase(dir: string, kind: 'workbench' | 'gto', revision: number) {
  const migrations = join(dir, kind + '-legacy-migrations')
  cpSync(join(projectRoot, 'drizzle', kind), migrations, { recursive: true })
  const path = join(migrations, 'meta/_journal.json')
  const journal = JSON.parse(readFileSync(path, 'utf8')) as { entries: { idx: number }[] }
  journal.entries = journal.entries.filter(({ idx }) => idx <= revision)
  writeFileSync(path, JSON.stringify(journal))
  const sqlite = new Database(join(dir, kind + '.sqlite'))
  sqlite.exec('PRAGMA foreign_keys=ON')
  migrate(drizzle(sqlite), { migrationsFolder: migrations })
  return sqlite
}

const applicationTables = (sqlite: Database) => sqlite.query<{ name: string; sql: string }, []>(
  "SELECT name, sql FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name != '__drizzle_migrations' ORDER BY name",
).all()

function expectIntegerPrimaryKeys(sqlite: Database, tables: ReturnType<typeof applicationTables>) {
  for (const { name, sql } of tables) {
    expect(sql).toMatch(/\bAUTOINCREMENT\b/i)
    expect(sqlite.query(`PRAGMA table_info('${name}')`).all()).toContainEqual(
      expect.objectContaining({ name: 'id', type: 'INTEGER', pk: 1 }),
    )
    expect(sqlite.query(`SELECT count(*) AS n FROM "${name}" WHERE typeof(id) != 'integer'`).get()).toEqual({ n: 0 })
  }
}

test('Workbench upgrades revision 0006 with intact payloads, aliases, ownership and authentication', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'rw-integer-workbench-'))
  const workbenchDbPath = join(dir, 'workbench.sqlite')
  const token = '46a10000-ddb2-44bf-a851-f3ce030751d4'
  const oldHandId = '6e4744d7-e86d-4530-bfcd-ee83832c98a7'
  const actionsJson = JSON.stringify([
    { street: 'flop', actor: 'BB', label: 'Check', code: 'X', potBb: 5.5, isHero: true },
  ])
  const gridJson = '{"AA":{"R2.5":1}}'
  const counts = (sqlite: Database) => Object.fromEntries(applicationTables(sqlite)
    .map(({ name }) => [name, sqlite.query(`SELECT count(*) AS n FROM "${name}"`).get()]))
  try {
    const legacy = openLegacyDatabase(dir, 'workbench', 6)
    const before = (() => {
      try {
        legacy.exec(`
          INSERT INTO users (id, email, display_name, password_hash, created_at, updated_at) VALUES
            ('old-owner','owner@example.invalid','Owner','fixture',2,2),
            ('20','other@example.invalid','Other','fixture',1,1);
          INSERT INTO user_settings (user_id, locale, variant, appearance_json, hotkeys_json,
            game_settings_json, dashboard_tiles_json, trainer_prefs_json, updated_at)
            VALUES ('old-owner','en','plo4','{}','{}','{}','{}','{}',3);
          INSERT INTO saved_spots (id,user_id,name,gametype,depth,url_query,config_json,starred,created_at)
            VALUES ('old-spot','old-owner','Starred spot','fixture','100','board=AsKd7c','{}',1,4);
          INSERT INTO saved_filters (id,user_id,scope,name,filter_json,created_at)
            VALUES ('old-filter','old-owner','analyze','Cash','{"format":"Cash"}',4);
          INSERT INTO analysis_batches (id,user_id,source,filename,hand_count,net_won_bb,created_at)
            VALUES ('old-batch','old-owner','PokerStars','example.txt',1,2.5,5);
          INSERT INTO hand_histories (id,user_id,batch_id,site,format,players_count,stakes,rake,hero_nickname,
            hero_pos,villain_pos,rel_pos,hole_cards,hand_class,board,street_reached,pot_type,hero_preflop_action,
            aggression,eff_stack_bb,pot_bb,win_loss_bb,all_in_ev_bb,won_with_sd_bb,won_without_sd_bb,
            ev_loss_bb,ev_loss_pct,gto_result,gto_score,freq_diff_pct,status,actions_json,replay_json,raw_text,
            note,played_at,created_at,external_hand_id)
            VALUES ('old-analysis-hand','old-owner','old-batch','PokerStars','Cash',6,'NL50','0','Fixture',
              'BTN','BB','IP','AhAd','AA','AsKd7c','flop','SRP','made_rfi','Raiser',100,5.5,2.5,2.5,
              0,2.5,0,0,'best',100,0,'solved','[]','{}','fixture raw','note persists',6,6,'external-101');
          INSERT INTO quota_usage_logs (id,user_id,month_key,hands_count,batch_id,created_at) VALUES
            ('old-quota','old-owner','2026-01',1,'old-batch',6),
            ('deleted-batch-quota','old-owner','2026-01',2,'deleted-batch',6);
          INSERT INTO practice_drills (id,user_id,is_public,name,format,tags_json,config_json,created_at,updated_at)
            VALUES ('old-drill','old-owner',0,'Private drill','Cash','[]','{}',7,7);
          INSERT INTO practice_sessions (id,user_id,drill_id,name,format,hands_count,moves_count,grading_counts_json,created_at)
            VALUES ('old-practice-session','old-owner','old-drill','Session','Cash',1,1,
              '{"best":1,"correct":0,"inaccuracy":0,"mistake":0,"blunder":0}',8);
          INSERT INTO practice_legacy_decisions (id,user_id,session_id,format,pot_type,hero_pos,hole_cards,
            board,grade,gto_score,ev_loss_bb,ev_loss_pot_pct,freq_diff_pct,actions_json,spot_url,created_at,hand_id)
            VALUES ('old-archive','old-owner','old-practice-session','Cash','SRP','BB','7h7d',
              'AsKd7c','correct',90,0,0,0,'[]','/study/strategy',9,'old-archive-hand');
        `)
        legacy.query('INSERT INTO sessions (id,user_id,expires_at,created_at) VALUES (?,?,?,?)')
          .run(token, 'old-owner', Date.now() + 60_000, 2)
        legacy.query(`INSERT INTO practice_hands (id,user_id,session_id,format,pot_type,hero_pos,hole_cards,
          board,revision,status,actions_json,result_json,starred,created_at) VALUES
          (?,'old-owner','old-practice-session','Cash','SRP','BB','AhAd','AsKd7c',3,'completed',?,
            '{"kind":"exercise","potBb":5.5}',1,9)`).run(oldHandId, actionsJson)
        legacy.query(`INSERT INTO practice_decisions (id,hand_id,action_index,board,grade,gto_score,
          ev_loss_bb,ev_loss_pot_pct,freq_diff_pct,spot_url,answer_json,created_at) VALUES
          ('old-decision',?,0,'AsKd7c','best',100,0,0,0,'/study/strategy','{"rngRoll":45}',9)`).run(oldHandId)
        legacy.query(`INSERT INTO range_builder_attempts (id,user_id,gametype,depth,spot_key,difficulty,accuracy_pct,user_grid_json,created_at)
          VALUES ('old-attempt','old-owner','fixture','100','spot','medium',93.5,?,10)`).run(gridJson)
        legacy.query(`INSERT INTO range_strategies (id,user_id,name,gametype,depth,spot_id,grid_json,created_at,updated_at)
          VALUES ('old-strategy','old-owner','Strategy','fixture','100','spot',?,10,10)`).run(gridJson)
        expect(legacy.query('PRAGMA foreign_key_check').all()).toEqual([])
        return counts(legacy)
      } finally {
        legacy.close()
      }
    })()

    const migrated = createDrizzleStorageContext({ workbenchDbPath, gtoDbPath: ':memory:', seedDefaults: false })
    let migratedHandId: number
    try {
      const sqlite = new Database(workbenchDbPath, { readonly: true })
      try {
        const tables = applicationTables(sqlite)
        expect(tables).toHaveLength(15)
        expectIntegerPrimaryKeys(sqlite, tables)
        expect(counts(sqlite)).toEqual(before)
        expect(sqlite.query('PRAGMA foreign_key_check').all()).toEqual([])
        expect(sqlite.query(`SELECT q.hands_count, b.legacy_id AS batch, q.legacy_batch_id
          FROM quota_usage_logs q LEFT JOIN analysis_batches b ON q.batch_id = b.id ORDER BY q.hands_count`).all()).toEqual([
          { hands_count: 1, batch: 'old-batch', legacy_batch_id: null },
          { hands_count: 2, batch: null, legacy_batch_id: 'deleted-batch' },
        ])
        expect(sqlite.query(`SELECT grid_json FROM range_strategies WHERE legacy_id = 'old-strategy'`).get()).toEqual({ grid_json: gridJson })
        expect(sqlite.query(`SELECT user_grid_json FROM range_builder_attempts WHERE legacy_id = 'old-attempt'`).get()).toEqual({ user_grid_json: gridJson })
      } finally {
        sqlite.close()
      }
      const owner = migrated.users.findById('old-owner')!
      expect(Number(owner.id)).toBeGreaterThan(20)
      expect(migrated.users.findByEmail('other@example.invalid')?.id).toBe('20')
      const activeSession = migrated.users.findSession(token)!
      expect(Number.isSafeInteger(activeSession.session.id)).toBe(true)
      expect(activeSession).toMatchObject({ user: { id: owner.id }, session: { token } })
      expect(migrated.users.findSession(String(activeSession.session.id))).toBeNull()
      expect(migrated.settings.getSettings(owner.id)).toMatchObject({ locale: 'en', variant: 'plo4' })
      expect(migrated.settings.listSavedSpots(owner.id)).toMatchObject([{ starred: true, urlQuery: 'board=AsKd7c' }])
      expect(migrated.analysis.getHand(owner.id, 'old-analysis-hand')).toMatchObject({
        id: expect.stringMatching(/^\d+$/), externalHandId: 'external-101', note: 'note persists',
      })
      expect(migrated.analysis.listHands(owner.id, { batchId: 'old-batch' }).total).toBe(1)
      expect(migrated.analysis.listHands('20', { batchId: 'old-batch' }).total).toBe(0)
      expect(migrated.analysis.planHandImport(owner.id, [{ site: 'PokerStars', externalHandId: 'external-101' }]))
        .toMatchObject({ status: 'duplicate', duplicateCount: 1 })
      expect(migrated.analysis.planHandImport('20', [{ site: 'PokerStars', externalHandId: 'external-101' }]))
        .toMatchObject({ status: 'ready' })

      const hand = migrated.practice.getPracticeHand(owner.id, oldHandId)!
      const session = migrated.practice.getPracticeSession(owner.id, 'old-practice-session')!
      expect(Number.isSafeInteger(hand.id)).toBe(true)
      expect(Number.isSafeInteger(hand.decisions[0]?.id)).toBe(true)
      expect(hand).toMatchObject({
        sessionId: session.id, revision: 3, starred: true,
        result: { kind: 'exercise', potBb: 5.5 }, actions: JSON.parse(actionsJson),
        decisions: [{ actionIndex: 0, answer: { rngRoll: 45 } }],
      })
      migratedHandId = hand.id
      expect(migrated.practice.getPracticeHand('20', hand.id)).toBeNull()
      expect(migrated.practice.getPracticeHand('20', oldHandId)).toBeNull()
      const app = createAppRouter({ storage: migrated })
      const cookie = (await sessionCookie.serialize(token)).split(';')[0]!
      const response = await app.fetch(new Request(`http://127.0.0.1/poker/practice/practice-hands/${oldHandId}/`, {
        headers: { cookie },
      }))
      expect(response.status).toBe(200)
      expect(await response.json()).toEqual(hand)
      const legacyDrill = 'http://127.0.0.1/poker/practice/drills/?id=old-drill'
      const ownDrill = await app.fetch(new Request(legacyDrill, { headers: { cookie } }))
      expect(await ownDrill.json()).toMatchObject({ results: [{ id: session.drillId, name: 'Private drill' }] })
      const otherSession = migrated.users.createSession('20', 60_000)
      const otherCookie = (await sessionCookie.serialize(otherSession.token)).split(';')[0]!
      const otherDrill = await app.fetch(new Request(legacyDrill, { headers: { cookie: otherCookie } }))
      expect(await otherDrill.json()).toMatchObject({ results: [] })

      const write = practiceHandWrite({ sessionId: session.id, holeCards: 'KhKd', board: 'Ks7d2c' })
      const saved = migrated.practice.recordPracticeHand(owner.id, write)
      expect(saved.id).toBeGreaterThan(hand.id)
      expect(migrated.practice.recordPracticeHand(owner.id, write)).toEqual(saved)
    } finally {
      migrated.close()
    }

    const reopened = openWorkbenchSqlite(workbenchDbPath)
    try {
      expect(reopened.sqlite.query('SELECT id FROM practice_hands WHERE write_key = ?').get(oldHandId)).toEqual({ id: migratedHandId })
      expect(reopened.sqlite.query('SELECT count(*) AS n FROM practice_hands').get()).toEqual({ n: 2 })
      expect(reopened.sqlite.query('PRAGMA foreign_key_check').all()).toEqual([])
    } finally {
      reopened.sqlite.close()
    }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('GTO 0000 remains readable and migrates lookup keys and compressed decisions without duplication', () => {
  const dir = mkdtempSync(join(tmpdir(), 'rw-integer-gto-'))
  const path = join(dir, 'gto.sqlite')
  const query = { gametype: 'Cash6mGeneral_6mNL50R50', depth: '100', board: 'AsKd7c', historySpot: 1,
    preflopActions: 'F-F-F-R2.5-F-C', flopActions: 'X', turnActions: '', riverActions: '' }
  const spot = { ...query, spotKey: 'fixture-node', street: 'flop', actions: [], matrix: {}, exactPrecomputed: true }
  const payload = Buffer.from(Bun.zstdCompressSync(Buffer.from(JSON.stringify(spot))))
  try {
    const legacy = openLegacyDatabase(dir, 'gto', 0)
    try {
      legacy.query(`INSERT INTO gto_game_modes (id,variant,format,game_type,players,stack_bb,tree_style,
        stakes,open_size,cash_drop,name,node_count,spot_count) VALUES
        (?,'nlholdem','Cash','regular',6,100,'General','NL50','2.5x','none','Fixture',1,1)`).run(query.gametype)
      legacy.query(`INSERT INTO gto_nodes (spot_key,gametype,depth,preflop_actions,flop_actions,turn_actions,
        river_actions,board,history_spot,street,actor_pos,villain_pos,pot_type,pot_bb,stack_bb,payload_zstd) VALUES
        (?,?,?,?,?,?,?,?,?,'flop','BTN','BB','SRP',5.5,97.5,?)`).run(spot.spotKey, query.gametype, query.depth,
        query.preflopActions, query.flopActions, query.turnActions, query.riverActions, query.board, query.historySpot, payload)
      legacy.query(`INSERT INTO gto_flop_reports (gametype, depth, preflop_actions, flop, suit_class, pair_class,
        conn_class, high_card, mid_card, low_card, oop_eq, ip_eq, oop_ev, ip_ev, pot_bb, action_freqs_json) VALUES
        (?,?,?,?,'rainbow','unpaired','disconnected','A','K','7',40,60,2,3.5,5.5,'{"X":1}')`)
        .run(query.gametype, query.depth, query.preflopActions, query.board)
    } finally {
      legacy.close()
    }
    const original = readFileSync(path)
    const verify = (library: ReturnType<typeof openGtoLibrarySqlite>) => {
      const repo = new DrizzleGtoLibraryRepository(library.db)
      expect(repo.listGameModes()).toMatchObject([{ id: query.gametype, nodeCount: 1 }])
      expect(repo.getSpotSolution(query)).toMatchObject(spot)
      expect(repo.getSpotSolution({ ...query, modelId: '0'.repeat(64) })).toMatchObject(spot)
      expect(repo.listAggregatedReports({ gametype: query.gametype, depth: query.depth, preflopActions: query.preflopActions }))
        .toMatchObject({ total: 1, rows: [{ flop: query.board, potBb: 5.5 }] })
    }
    const readonly = openGtoLibrarySqlite(path, { readonly: true })
    try {
      verify(readonly)
    } finally {
      readonly.sqlite.close()
    }
    expect(readFileSync(path)).toEqual(original)

    const upgraded = openGtoLibrarySqlite(path, { readonly: true, migrateLegacy: true })
    try {
      verify(upgraded)
      expectIntegerPrimaryKeys(upgraded.sqlite, applicationTables(upgraded.sqlite))
      expect(() => upgraded.sqlite.exec('DELETE FROM gto_nodes')).toThrow(/readonly/i)
    } finally {
      upgraded.sqlite.close()
    }

    for (let pass = 0; pass < 2; pass++) {
      const migrated = openGtoLibrarySqlite(path, { readonly: false })
      try {
        const tables = applicationTables(migrated.sqlite)
        expect(tables).toHaveLength(4)
        expectIntegerPrimaryKeys(migrated.sqlite, tables)
        verify(migrated)
        expect(migrated.sqlite.query('SELECT id, spot_key FROM gto_nodes').all()).toEqual([{ id: 1, spot_key: spot.spotKey }])
        expect(() => migrated.sqlite.exec(`UPDATE gto_game_modes SET id = 'not-an-integer'`)).toThrow()
        expect(() => migrated.sqlite.exec(`INSERT INTO gto_game_modes (mode_key,variant,format,game_type,players,
          stack_bb,tree_style,stakes,open_size,cash_drop,name) SELECT mode_key,variant,format,game_type,
          players,stack_bb,tree_style,stakes,open_size,cash_drop,name FROM gto_game_modes`)).toThrow(/UNIQUE constraint failed/)
        expect(Buffer.from(migrated.sqlite.query<{ payload_zstd: Uint8Array }, []>('SELECT payload_zstd FROM gto_nodes').get()!.payload_zstd))
          .toEqual(payload)
      } finally {
        migrated.sqlite.close()
      }
    }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
