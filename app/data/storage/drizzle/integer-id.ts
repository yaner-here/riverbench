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
  id: AnySQLiteColumn<{ data: number }>, alias: AnySQLiteColumn<{ data: string }>, value: string | number,
): SQL {
  const parsed = numericId(value)
  if (parsed === undefined) return typeof value === 'string' ? eq(alias, value) : sql`0`
  if (typeof value === 'number') return eq(id, parsed)
  return eq(id, sql`coalesce(
    (select ${id} from ${id.table} where ${id} = ${parsed}),
    (select ${id} from ${id.table} where ${alias} = ${value})
  )`)
}

export function resolveUserId(db: WorkbenchDb, value: string | number): number | undefined {
  return db.select({ id: users.id }).from(users).where(recordId(users.id, users.legacyId, value)).get()?.id
}

export function requireUserId(db: WorkbenchDb, value: string | number): number {
  const id = resolveUserId(db, value)
  if (id === undefined) throw new Error('未找到用户。')
  return id
}
