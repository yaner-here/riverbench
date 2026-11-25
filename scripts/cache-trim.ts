import { parseArgs } from 'node:util'
import { trimSolveCache } from '../app/data/solve-cache.ts'

try {
  const { values } = parseArgs({
    options: { db: { type: 'string' }, 'max-bytes': { type: 'string' }, apply: { type: 'boolean' } },
  })
  if (!values.db || values['max-bytes'] === undefined) {
    throw Error('Usage: bun run cache:trim --db PATH --max-bytes N [--apply]')
  }
  if (!/^\d+$/.test(values['max-bytes'])) throw Error('--max-bytes must be a nonnegative integer.')
  const maxBytes = Number(values['max-bytes'])
  if (!Number.isSafeInteger(maxBytes)) throw Error('--max-bytes must be a safe integer.')
  console.log(JSON.stringify(trimSolveCache(values.db, maxBytes, { apply: values.apply }), null, 2))
} catch (e) {
  console.error('Cannot trim solver cache:', e instanceof Error ? e.message : String(e))
  process.exitCode = 1
}
