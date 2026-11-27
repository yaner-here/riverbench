import { eq } from 'drizzle-orm'

import type { IStorageContext } from '../interfaces.ts'
import { DrizzleHandAnalysisRepository } from './analysis-repo.ts'
import { openGtoLibrarySqlite, openWorkbenchSqlite, type WorkbenchDb } from './connection.ts'
import { DrizzleGtoLibraryRepository } from './gto-library-repo.ts'
import { DrizzlePracticeRepository } from './practice-repo.ts'
import { practiceDrills, users } from './schema.ts'
import { DrizzleUserSettingsRepository, defaultUserSettings } from './settings-repo.ts'
import { DrizzleUserRepository } from './user-repo.ts'

export interface CreateDrizzleStorageOptions {
  workbenchDbPath: string
  gtoDbPath: string
  readonlyGto?: boolean
  seedDefaults?: boolean
}

const PUBLIC_WORKBENCH_DRILLS = [
  {
    id: 'rwb-public-btn-vs-bb-srp',
    name: 'BTN Open vs BB Defend (SRP 100bb Flop C-Bet)',
    format: 'Cash',
    tags: ['Postflop', 'SRP', 'IP C-Bet'],
    config: {
      gametype: 'Cash6mGeneral_6mNL50R50',
      depth: '100',
      preflopActions: 'F-F-F-R2.5-F-C',
      potType: 'SRP',
      heroPos: 'BTN',
      villainPos: 'BB',
      startSpot: 'flop',
    },
  },
  {
    id: 'rwb-public-bb-vs-co-3bet',
    name: 'BTN Open vs BB 3-Bet (100bb 4-Bet Defense)',
    format: 'Cash',
    tags: ['3-Bet Pot', 'Defense', 'Preflop'],
    config: {
      gametype: 'Cash6mGeneral_6mNL50R50',
      depth: '100',
      preflopActions: 'F-F-F-R2.5-F-R10.5',
      potType: '4bet',
      heroPos: 'BTN',
      villainPos: 'BB',
      startSpot: 'preflop',
    },
  },
  {
    id: 'rwb-public-sb-limp-bb',
    name: '6-Max NL25 Short-Stack SRP (30bb Flop Defense)',
    format: 'Cash',
    tags: ['Shortstack', 'SRP', 'NL25'],
    config: {
      gametype: 'Cash6mGeneral_6mNL25R25',
      depth: '30',
      preflopActions: 'F-F-F-R2.5-F-C',
      potType: 'SRP',
      heroPos: 'BB',
      villainPos: 'BTN',
      startSpot: 'flop',
    },
  },
  {
    id: 'rwb-public-mtt-40bb-iso',
    name: 'MTT 8-Max 40bb ICM Pressure Spots',
    format: 'Mtt',
    tags: ['MTT', '40bb', 'ICM'],
    config: {
      gametype: 'Mtt8mClassic_Ante40',
      depth: '40',
      preflopActions: 'F-F-F-F-F-R2.1-F-C',
      potType: 'SRP',
      heroPos: 'BTN',
      villainPos: 'BB',
      startSpot: 'flop',
    },
  },
  {
    id: 'rwb-public-spins-20bb',
    name: 'Spin & Go 3-Max 20bb BTN vs BB SRP',
    format: 'Spins',
    tags: ['Spin & Go', 'Shortstack'],
    config: {
      gametype: 'Spins3mGeneral_NoLimp',
      depth: '20',
      preflopActions: 'R2-F-C',
      potType: 'SRP',
      heroPos: 'BTN',
      villainPos: 'BB',
      startSpot: 'flop',
    },
  },
]

function seedDefaultEntities(db: WorkbenchDb) {
  const now = Date.now()
  const existingUsers = db.select().from(users).all()
  if (existingUsers.length === 0) {
    const demoPass = Bun.password.hashSync('player123')
    const demoId = 'user-demo-player'
    db.insert(users)
      .values([
        {
          id: demoId,
          email: 'player@example.com',
          displayName: 'Player Demo',
          passwordHash: demoPass,
          role: 'premium',
          subscriptionTier: 'elite',
          monthlyHandLimit: 100000,
          createdAt: now,
          updatedAt: now,
        },
      ])
      .onConflictDoNothing()
      .run()

    const settingsRepo = new DrizzleUserSettingsRepository(db)
    settingsRepo.upsertSettings(demoId, defaultUserSettings(demoId))
  }

  for (let i = 0; i < PUBLIC_WORKBENCH_DRILLS.length; i++) {
    const d = PUBLIC_WORKBENCH_DRILLS[i]
    const row = db.select().from(practiceDrills).where(eq(practiceDrills.id, d.id)).get()
    if (!row) {
      db.insert(practiceDrills)
        .values({
          id: d.id,
          userId: null,
          isPublic: 1,
          name: d.name,
          format: d.format,
          tagsJson: JSON.stringify(d.tags),
          starred: 0,
          sortOrder: i,
          configJson: JSON.stringify(d.config),
          handsPlayed: 0,
          avgGtoScore: 0,
          createdAt: now,
          updatedAt: now,
        })
        .onConflictDoNothing()
        .run()
    }
  }
}

export function createDrizzleStorageContext(options: CreateDrizzleStorageOptions): IStorageContext {
  const wb = openWorkbenchSqlite(options.workbenchDbPath)
  if (options.seedDefaults !== false) {
    seedDefaultEntities(wb.db)
  }
  const gtoHandle = openGtoLibrarySqlite(options.gtoDbPath, { readonly: options.readonlyGto ?? true })
  const gto = new DrizzleGtoLibraryRepository(gtoHandle.db, () => gtoHandle.sqlite.close())
  const userRepo = new DrizzleUserRepository(wb.db)
  const settings = new DrizzleUserSettingsRepository(wb.db)
  const analysis = new DrizzleHandAnalysisRepository(wb.db, gto)
  const practice = new DrizzlePracticeRepository(wb.db)

  return {
    gto,
    users: userRepo,
    settings,
    analysis,
    practice,
    close() {
      try {
        gto.close()
      } catch {}
      try {
        gtoHandle.sqlite.close()
      } catch {}
      try {
        wb.sqlite.exec('PRAGMA wal_checkpoint(TRUNCATE);')
        wb.sqlite.close()
      } catch {}
    },
  }
}
