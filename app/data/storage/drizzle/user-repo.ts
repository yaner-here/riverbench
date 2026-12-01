import { eq, lt } from 'drizzle-orm'

import type { CreateUserInput, IUserRepository, PublicUser, SessionRecord, UserRecord } from '../interfaces.ts'
import { toPublicUser } from '../public-user.ts'
import type { WorkbenchDb } from './connection.ts'
import { recordId, requireUserId } from './integer-id.ts'
import { sessions, users } from './schema.ts'

function mapUser(row: typeof users.$inferSelect): UserRecord {
  return {
    id: String(row.id),
    email: row.email,
    displayName: row.displayName,
    passwordHash: row.passwordHash,
    role: (row.role as UserRecord['role']) ?? 'premium',
    subscriptionTier: (row.subscriptionTier as UserRecord['subscriptionTier']) ?? 'elite',
    monthlyHandLimit: row.monthlyHandLimit,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  }
}

function mapSession(row: typeof sessions.$inferSelect): SessionRecord {
  return { id: row.id, token: row.token, userId: String(row.userId), expiresAt: row.expiresAt, createdAt: row.createdAt }
}

export class DrizzleUserRepository implements IUserRepository {
  constructor(private readonly db: WorkbenchDb) {}

  findById(id: string): UserRecord | null {
    const row = this.db.select().from(users).where(recordId(users.id, users.legacyId, id)).get()
    return row ? mapUser(row) : null
  }

  findByEmail(email: string): UserRecord | null {
    const row = this.db.select().from(users).where(eq(users.email, email.trim().toLowerCase())).get()
    return row ? mapUser(row) : null
  }

  createUser(input: CreateUserInput): UserRecord {
    const now = Date.now()
    const record = this.db.insert(users).values({
      email: input.email.trim().toLowerCase(),
      displayName: input.displayName.trim(),
      passwordHash: input.passwordHash,
      role: input.role ?? 'premium',
      subscriptionTier: input.subscriptionTier ?? 'elite',
      monthlyHandLimit: input.monthlyHandLimit ?? 100000,
      createdAt: now,
      updatedAt: now,
    }).returning().get()!
    return mapUser(record)
  }

  updateUser(
    id: string,
    patch: Partial<Pick<UserRecord, 'displayName' | 'role' | 'subscriptionTier' | 'monthlyHandLimit'>>,
  ): UserRecord | null {
    const now = Date.now()
    const updated = this.db
      .update(users)
      .set({
        ...(patch.displayName !== undefined ? { displayName: patch.displayName.trim() } : {}),
        ...(patch.role !== undefined ? { role: patch.role } : {}),
        ...(patch.subscriptionTier !== undefined ? { subscriptionTier: patch.subscriptionTier } : {}),
        ...(patch.monthlyHandLimit !== undefined ? { monthlyHandLimit: patch.monthlyHandLimit } : {}),
        updatedAt: now,
      })
      .where(recordId(users.id, users.legacyId, id))
      .returning()
      .get()
    return updated ? mapUser(updated) : null
  }

  createSession(userId: string, ttlMs: number): SessionRecord {
    const now = Date.now()
    const token = crypto.randomUUID() + '-' + Buffer.from(crypto.getRandomValues(new Uint8Array(12))).toString('hex')
    const expiresAt = now + ttlMs
    const row = this.db.insert(sessions).values({
      token, userId: requireUserId(this.db, userId), expiresAt, createdAt: now,
    }).returning().get()!
    return mapSession(row)
  }

  findSession(token: string): { session: SessionRecord; user: PublicUser } | null {
    const s = this.db.select().from(sessions).where(eq(sessions.token, token)).get()
    if (!s) return null
    if (s.expiresAt <= Date.now()) {
      this.deleteSession(token)
      return null
    }
    const u = this.db.select().from(users).where(eq(users.id, s.userId)).get()
    if (!u) return null
    return {
      session: mapSession(s),
      user: toPublicUser(mapUser(u)),
    }
  }

  deleteSession(token: string): void {
    this.db.delete(sessions).where(eq(sessions.token, token)).run()
  }

  deleteExpiredSessions(now: number): number {
    const deleted = this.db
      .delete(sessions)
      .where(lt(sessions.expiresAt, now))
      .returning({ id: sessions.id })
      .all()
    return deleted.length
  }
}
