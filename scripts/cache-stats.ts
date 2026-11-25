import { join } from 'node:path'
import {
  parseCacheBudget,
  readSolveCacheFileSizes,
  readSolveCacheStats,
} from '../app/data/solve-cache.ts'

const path = process.env.GTO_DB || join(import.meta.dir, '../research.sqlite')
try {
  const maxBytes = parseCacheBudget(process.env.GTO_CACHE_MAX_BYTES) ?? null
  const files = readSolveCacheFileSizes(path)
  const usage = readSolveCacheStats(path)
  console.log(
    JSON.stringify(
      {
        ...(usage ?? {
          rows: null,
          payloadBytes: null,
          textRows: null,
          textBytes: null,
          zstdRows: null,
          zstdBytes: null,
        }),
        maxBytes,
        files,
      },
      null,
      2,
    ),
  )
} catch (e) {
  console.error('Cannot read solver cache usage:', e instanceof Error ? e.message : String(e))
  process.exitCode = 1
}
