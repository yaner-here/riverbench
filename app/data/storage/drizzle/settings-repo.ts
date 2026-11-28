import { and, desc, eq } from 'drizzle-orm'

import { createDefaultAppearancePrefs, createDefaultHotkeysPrefs } from '../../public/settings-defaults.ts'

import type { PokerVariant } from '../../public/gto-library-types.ts'
import type { IUserSettingsRepository, LocaleCode, SavedSpotRecord, UserSettingsRecord } from '../interfaces.ts'
import type { WorkbenchDb } from './connection.ts'
import { savedSpots, userSettings } from './schema.ts'

export const DEFAULT_GAME_SETTINGS = {
  cash: { type: 'General', rake: 'NL50' },
  spins: { type: 'General', withLimp: 'No' },
  mtt: { mode: 'Auto' },
}

export const DEFAULT_DASHBOARD_TILES = [
  'StudySolutions_lib',
  'PracticeTrainer',
  'AnalyzeFilesV4',
  'StudyCustomSolutions',
  'PracticeRangeBuilder',
  'AnalyzeHandsV4',
  'StudyReports',
  'external_HelpCenter',
]

export const DEFAULT_TRAINER_PREFS = {
  tables: 1,
  mode: 'stop_end_of_hand',
  grouping: 'swv_grouping_none',
  gameMode: 'trainer_actions',
  showResult: 'after_mistake',
  speed: 'normal',
  autoplay: 'off',
  rng: 'off',
  learningMode: false,
  timebank: 'off',
  sessionLength: 'off',
  showTips: true,
  quickResult: true,
  streakVisible: true,
  rngVisible: true,
  heroRange: true,
  opponentRange: false,
  equityChart: false,
  rangesComparison: false,
  handStrength: false,
  totalFrequency: true,
  heroStrategy: false,
  categoryHands: false,
  categoryDraws: false,
}

export function defaultUserSettings(userId: string): UserSettingsRecord {
  const appearance = createDefaultAppearancePrefs()
  const { cardBack, ...colors } = appearance.colors
  return {
    userId,
    locale: 'zh',
    variant: 'nlholdem',
    appearanceJson: JSON.stringify({ ...appearance, cardBack, colors }),
    hotkeysJson: JSON.stringify(createDefaultHotkeysPrefs()),
    gameSettingsJson: JSON.stringify(DEFAULT_GAME_SETTINGS),
    dashboardTilesJson: JSON.stringify(DEFAULT_DASHBOARD_TILES),
    trainerPrefsJson: JSON.stringify(DEFAULT_TRAINER_PREFS),
    updatedAt: Date.now(),
  }
}

function mergeJsonObjects(existingJson: string, incomingJson: string | undefined): string {
  if (incomingJson === undefined) return existingJson
  try {
    const incoming = JSON.parse(incomingJson)
    if (incoming && typeof incoming === 'object' && !Array.isArray(incoming)) {
      let existing: Record<string, unknown> = {}
      try {
        const parsed = JSON.parse(existingJson)
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          existing = parsed as Record<string, unknown>
        }
      } catch {}
      const merged: Record<string, unknown> = { ...existing }
      for (const [k, v] of Object.entries(incoming as Record<string, unknown>)) {
        if (
          v &&
          typeof v === 'object' &&
          !Array.isArray(v) &&
          merged[k] &&
          typeof merged[k] === 'object' &&
          !Array.isArray(merged[k])
        ) {
          merged[k] = { ...(merged[k] as Record<string, unknown>), ...(v as Record<string, unknown>) }
        } else {
          merged[k] = v
        }
      }
      return JSON.stringify(merged)
    }
  } catch {}
  return incomingJson
}

export class DrizzleUserSettingsRepository implements IUserSettingsRepository {
  constructor(private readonly db: WorkbenchDb) {}

  getSettings(userId: string): UserSettingsRecord {
    const row = this.db.select().from(userSettings).where(eq(userSettings.userId, userId)).get()
    if (row) {
      return {
        userId: row.userId,
        locale: (row.locale as LocaleCode) ?? 'zh',
        variant: (row.variant as PokerVariant) ?? 'nlholdem',
        appearanceJson: row.appearanceJson,
        hotkeysJson: row.hotkeysJson,
        gameSettingsJson: row.gameSettingsJson,
        dashboardTilesJson: row.dashboardTilesJson,
        trainerPrefsJson: row.trainerPrefsJson,
        updatedAt: row.updatedAt,
      }
    }
    const defaults = defaultUserSettings(userId)
    this.db.insert(userSettings).values(defaults).onConflictDoNothing().run()
    return defaults
  }

  upsertSettings(
    userId: string,
    patch: Partial<Omit<UserSettingsRecord, 'userId' | 'updatedAt'>>,
  ): UserSettingsRecord {
    const current = this.getSettings(userId)
    const now = Date.now()
    const next: UserSettingsRecord = {
      userId,
      locale: patch.locale ?? current.locale,
      variant: patch.variant ?? current.variant,
      appearanceJson: patch.appearanceJson ?? current.appearanceJson,
      hotkeysJson: patch.hotkeysJson ?? current.hotkeysJson,
      gameSettingsJson: patch.gameSettingsJson ?? current.gameSettingsJson,
      dashboardTilesJson: patch.dashboardTilesJson ?? current.dashboardTilesJson,
      trainerPrefsJson: mergeJsonObjects(current.trainerPrefsJson, patch.trainerPrefsJson),
      updatedAt: now,
    }
    this.db
      .insert(userSettings)
      .values(next)
      .onConflictDoUpdate({
        target: userSettings.userId,
        set: {
          locale: next.locale,
          variant: next.variant,
          appearanceJson: next.appearanceJson,
          hotkeysJson: next.hotkeysJson,
          gameSettingsJson: next.gameSettingsJson,
          dashboardTilesJson: next.dashboardTilesJson,
          trainerPrefsJson: next.trainerPrefsJson,
          updatedAt: now,
        },
      })
      .run()
    return next
  }

  listSavedSpots(userId: string): SavedSpotRecord[] {
    return this.db
      .select()
      .from(savedSpots)
      .where(eq(savedSpots.userId, userId))
      .orderBy(desc(savedSpots.createdAt))
      .all()
      .map((r) => ({
        id: r.id,
        userId: r.userId,
        name: r.name,
        gametype: r.gametype,
        depth: r.depth,
        urlQuery: r.urlQuery,
        configJson: r.configJson,
        starred: r.starred === 1,
        createdAt: r.createdAt,
      }))
  }

  createSavedSpot(
    userId: string,
    input: Omit<SavedSpotRecord, 'id' | 'userId' | 'createdAt'>,
  ): SavedSpotRecord {
    const now = Date.now()
    const id = crypto.randomUUID()
    this.db
      .insert(savedSpots)
      .values({
        id,
        userId,
        name: input.name,
        gametype: input.gametype,
        depth: input.depth,
        urlQuery: input.urlQuery,
        configJson: input.configJson,
        starred: input.starred ? 1 : 0,
        createdAt: now,
      })
      .run()
    return { ...input, id, userId, createdAt: now }
  }

  deleteSavedSpot(userId: string, id: string): boolean {
    const deleted = this.db
      .delete(savedSpots)
      .where(and(eq(savedSpots.id, id), eq(savedSpots.userId, userId)))
      .returning({ id: savedSpots.id })
      .all()
    return deleted.length > 0
  }
}
