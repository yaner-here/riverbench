import { eq, lt } from 'drizzle-orm'

import type { CreateUserInput, IUserRepository, PublicUser, SessionRecord, UserRecord } from '../interfaces.ts'
import type { WorkbenchDb } from './connection.ts'
import { sessions, users } from './schema.ts'

function mapUser(row: typeof users.$inferSelect): UserRecord {
  return {
    id: row.id,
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

export function toPublicUser(user: UserRecord): PublicUser {
  return {
    id: user.id,
    email: user.email,
    displayName: user.displayName,
    role: user.role,
    subscriptionTier: user.subscriptionTier,
    monthlyHandLimit: user.monthlyHandLimit,
    createdAt: user.createdAt,
  }
}

export class DrizzleUserRepository implements IUserRepository {
  constructor(private readonly db: WorkbenchDb) {}

  findById(id: string): UserRecord | null {
    const row = this.db.select().from(users).where(eq(users.id, id)).get()
    return row ? mapUser(row) : null
  }

  findByEmail(email: string): UserRecord | null {
    const row = this.db.select().from(users).where(eq(users.email, email.trim().toLowerCase())).get()
    return row ? mapUser(row) : null
  }

  createUser(input: CreateUserInput): UserRecord {
    const now = Date.now()
    const id = input.id ?? crypto.randomUUID()
    const record: typeof users.$inferInsert = {
      id,
      email: input.email.trim().toLowerCase(),
      displayName: input.displayName.trim(),
      passwordHash: input.passwordHash,
      role: input.role ?? 'premium',
      subscriptionTier: input.subscriptionTier ?? 'elite',
      monthlyHandLimit: input.monthlyHandLimit ?? 100000,
      createdAt: now,
      updatedAt: now,
    }
    this.db.insert(users).values(record).run()
    return this.findById(id)!
  }

  updateUser(
    id: string,
    patch: Partial<Pick<UserRecord, 'displayName' | 'role' | 'subscriptionTier' | 'monthlyHandLimit'>>,
  ): UserRecord | null {
    const current = this.findById(id)
    if (!current) return null
    const now = Date.now()
    this.db
      .update(users)
      .set({
        ...(patch.displayName !== undefined ? { displayName: patch.displayName.trim() } : {}),
        ...(patch.role !== undefined ? { role: patch.role } : {}),
        ...(patch.subscriptionTier !== undefined ? { subscriptionTier: patch.subscriptionTier } : {}),
        ...(patch.monthlyHandLimit !== undefined ? { monthlyHandLimit: patch.monthlyHandLimit } : {}),
        updatedAt: now,
      })
      .where(eq(users.id, id))
      .run()
    return this.findById(id)
  }

  createSession(userId: string, ttlMs: number): SessionRecord {
    const now = Date.now()
    const id = crypto.randomUUID() + '-' + Buffer.from(crypto.getRandomValues(new Uint8Array(12))).toString('hex')
    const expiresAt = now + ttlMs
    this.db.insert(sessions).values({ id, userId, expiresAt, createdAt: now }).run()
    return { id, userId, expiresAt, createdAt: now }
  }

  findSession(sessionId: string): { session: SessionRecord; user: PublicUser } | null {
    const s = this.db.select().from(sessions).where(eq(sessions.id, sessionId)).get()
    if (!s) return null
    if (s.expiresAt <= Date.now()) {
      this.deleteSession(sessionId)
      return null
    }
    const u = this.findById(s.userId)
    if (!u) return null
    return {
      session: { id: s.id, userId: s.userId, expiresAt: s.expiresAt, createdAt: s.createdAt },
      user: toPublicUser(u),
    }
  }

  deleteSession(sessionId: string): void {
    this.db.delete(sessions).where(eq(sessions.id, sessionId)).run()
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
