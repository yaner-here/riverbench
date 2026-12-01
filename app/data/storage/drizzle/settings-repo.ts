import { and, desc, eq } from 'drizzle-orm'

import { DEFAULT_LOCALE, isSupportedLocale } from '../../public/locale.ts'
import { createDefaultAppearancePrefs, createDefaultHotkeysPrefs, DEFAULT_DASHBOARD_TILES } from '../../public/settings-defaults.ts'

import type { PokerVariant } from '../../public/gto-library-types.ts'
import type { IUserSettingsRepository, SavedSpotRecord, UserSettingsRecord } from '../interfaces.ts'
import type { WorkbenchDb } from './connection.ts'
import { recordId, requireUserId, resolveUserId } from './integer-id.ts'
import { savedSpots, userSettings } from './schema.ts'

const DEFAULT_GAME_SETTINGS = {
  cash: { type: 'General', rake: 'NL50' },
  spins: { type: 'General', withLimp: 'No' },
  mtt: { mode: 'Auto' },
}

const DEFAULT_TRAINER_PREFS = {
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
    locale: DEFAULT_LOCALE,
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

function mapSettings(row: typeof userSettings.$inferSelect): UserSettingsRecord {
  return {
    userId: String(row.userId),
    locale: isSupportedLocale(row.locale) ? row.locale : DEFAULT_LOCALE,
    variant: (row.variant as PokerVariant) ?? 'nlholdem',
    appearanceJson: row.appearanceJson,
    hotkeysJson: row.hotkeysJson,
    gameSettingsJson: row.gameSettingsJson,
    dashboardTilesJson: row.dashboardTilesJson,
    trainerPrefsJson: row.trainerPrefsJson,
    updatedAt: row.updatedAt,
  }
}

function mapSavedSpot(row: typeof savedSpots.$inferSelect): SavedSpotRecord {
  return {
    id: String(row.id),
    userId: String(row.userId),
    name: row.name,
    gametype: row.gametype,
    depth: row.depth,
    urlQuery: row.urlQuery,
    configJson: row.configJson,
    starred: row.starred === 1,
    createdAt: row.createdAt,
  }
}

export class DrizzleUserSettingsRepository implements IUserSettingsRepository {
  constructor(private readonly db: WorkbenchDb) {}

  getSettings(userId: string): UserSettingsRecord {
    const ownerId = requireUserId(this.db, userId)
    const owner = eq(userSettings.userId, ownerId)
    const row = this.db.select().from(userSettings).where(owner).get()
    if (row) return mapSettings(row)
    const defaults = defaultUserSettings(String(ownerId))
    const inserted = this.db.insert(userSettings).values({ ...defaults, userId: ownerId })
      .onConflictDoNothing({ target: userSettings.userId }).returning().get()
    return mapSettings(inserted ?? this.db.select().from(userSettings).where(owner).get()!)
  }

  upsertSettings(
    userId: string,
    patch: Partial<Omit<UserSettingsRecord, 'userId' | 'updatedAt'>>,
  ): UserSettingsRecord {
    return this.db.transaction((tx) => {
      const ownerId = requireUserId(tx, userId)
      const owner = eq(userSettings.userId, ownerId)
      const existing = tx.select().from(userSettings).where(owner).get()
      const current = existing ? mapSettings(existing) : defaultUserSettings(String(ownerId))
      const next = {
        locale: patch.locale ?? current.locale,
        variant: patch.variant ?? current.variant,
        appearanceJson: patch.appearanceJson ?? current.appearanceJson,
        hotkeysJson: patch.hotkeysJson ?? current.hotkeysJson,
        gameSettingsJson: patch.gameSettingsJson ?? current.gameSettingsJson,
        dashboardTilesJson: patch.dashboardTilesJson ?? current.dashboardTilesJson,
        trainerPrefsJson: mergeJsonObjects(current.trainerPrefsJson, patch.trainerPrefsJson),
        updatedAt: Date.now(),
      }
      const row = existing
        ? tx.update(userSettings).set(next).where(owner).returning().get()!
        : tx.insert(userSettings).values({ ...next, userId: ownerId }).returning().get()!
      return mapSettings(row)
    }, { behavior: 'immediate' })
  }

  listSavedSpots(userId: string): SavedSpotRecord[] {
    const ownerId = resolveUserId(this.db, userId)
    if (ownerId === undefined) return []
    return this.db
      .select()
      .from(savedSpots)
      .where(eq(savedSpots.userId, ownerId))
      .orderBy(desc(savedSpots.createdAt))
      .all()
      .map(mapSavedSpot)
  }

  createSavedSpot(
    userId: string,
    input: Omit<SavedSpotRecord, 'id' | 'userId' | 'createdAt'>,
  ): SavedSpotRecord {
    const inserted = this.db
      .insert(savedSpots)
      .values({
        userId: requireUserId(this.db, userId),
        name: input.name,
        gametype: input.gametype,
        depth: input.depth,
        urlQuery: input.urlQuery,
        configJson: input.configJson,
        starred: input.starred ? 1 : 0,
        createdAt: Date.now(),
      })
      .returning().get()!
    return mapSavedSpot(inserted)
  }

  deleteSavedSpot(userId: string, id: string): boolean {
    const ownerId = resolveUserId(this.db, userId)
    if (ownerId === undefined) return false
    return Boolean(this.db
      .delete(savedSpots)
      .where(and(recordId(savedSpots.id, savedSpots.legacyId, id), eq(savedSpots.userId, ownerId)))
      .returning({ id: savedSpots.id })
      .get())
  }
}
