import { Database } from 'bun:sqlite'
import { randomBytes } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  createSolveCache,
  readSolveCacheFileSizes,
  readSolveCacheStats,
} from '../app/data/solve-cache.ts'

const cap = 8 * 1024 * 1024
const writes = 96
const inputBytes = 512 * 1024

async function measure() {
  const dir = mkdtempSync(join(tmpdir(), 'rw-cache-churn-'))
  const path = join(dir, 'cache.sqlite')
  try {
    const writer = new Worker(import.meta.path)
    const done = new Promise<string>((resolve, reject) => {
      writer.onmessage = ({ data }) => resolve(data)
      writer.onerror = (e) => reject(Error(e.message))
    })
    writer.postMessage(path)
    let result: string | undefined
    let failure: unknown
    void done.then(
      (mode) => {
        result = mode
      },
      (error) => {
        failure = error
      },
    )
    let peak = null as ReturnType<typeof readSolveCacheFileSizes>
    let samples = 0
    try {
      while (!result && !failure) {
        const files = readSolveCacheFileSizes(path)
        if (files?.totalBytes != null && files.totalBytes > (peak?.totalBytes ?? 0)) peak = files
        samples++
        await Bun.sleep(1)
      }
      if (failure) throw failure
      console.log(
        JSON.stringify(
          {
            mode: result,
            budgetBytes: cap,
            writes,
            inputBytes,
            samples,
            peakSample: peak,
            settled: readSolveCacheFileSizes(path),
            logical: readSolveCacheStats(path),
          },
          null,
          2,
        ),
      )
    } finally {
      writer.terminate()
    }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

if (Bun.isMainThread) await measure()
else {
  self.onmessage = ({ data: path }) => {
    const cache = createSolveCache(path, { maxBytes: cap })
    try {
      const db = new Database(path, { readonly: true })
      const { journal_mode: mode } = db
        .query<{ journal_mode: string }, []>('PRAGMA journal_mode')
        .get()!
      db.close()
      for (let i = 0; i < writes; i++) {
        cache('churn-fixture', i, () => randomBytes(inputBytes).toString('base64'))
      }
      postMessage(mode)
    } finally {
      cache.close()
    }
  }
}
