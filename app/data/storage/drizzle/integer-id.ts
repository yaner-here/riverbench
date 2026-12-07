import { eq, sql, type SQL } from 'drizzle-orm'
import type { AnySQLiteColumn } from 'drizzle-orm/sqlite-core'

import type { WorkbenchDb } from './connection.ts'
import { users } from './workbench-schema.ts'

export function numericId(value: string | number): number | undefined {
  if (typeof value === 'string' && !/^[1-9][0-9]*$/.test(value)) return undefined
  const id = Number(value)
  return Number.isSafeInteger(id) && id > 0 ? id : undefined
}

export function recordId(
  id: AnySQLiteColumn<{ data: number }>, value: string | number,
): SQL {
  const parsed = numericId(value)
  return parsed === undefined ? sql`0` : eq(id, parsed)
}

export function resolveUserId(db: WorkbenchDb, value: string | number): number | undefined {
  return db.select({ id: users.id }).from(users).where(recordId(users.id, value)).get()?.id
}

export function requireUserId(db: WorkbenchDb, value: string | number): number {
  const id = resolveUserId(db, value)
  if (id === undefined) throw new Error('未找到用户。')
  return id
}
