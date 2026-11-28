import { Database } from 'bun:sqlite'
import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, renameSync, rmSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'

const sidecars = ['-journal', '-wal', '-shm']

export async function publishGtoLibrary<T>(outPath: string, populate: (stagedPath: string) => Promise<T>): Promise<T> {
  const directory = dirname(outPath)
  mkdirSync(directory, { recursive: true })
  const stagedPath = join(directory, `.${basename(outPath)}-${randomUUID()}.sqlite`)
  try {
    const result = await populate(stagedPath)
    const sqlite = new Database(stagedPath, { readonly: true })
    try {
      const check = sqlite.query<{ quick_check: string }, []>('PRAGMA quick_check(1)').get()
      if (check?.quick_check !== 'ok') throw new Error(`Invalid staged GTO library: ${check?.quick_check}`)
    } finally {
      sqlite.close()
    }
    if (sidecars.some((suffix) => existsSync(outPath + suffix))) {
      throw new Error('The existing GTO library has SQLite sidecar files. Close its writers before replacing it.')
    }
    renameSync(stagedPath, outPath)
    return result
  } finally {
    for (const suffix of ['', ...sidecars]) rmSync(stagedPath + suffix, { force: true })
  }
}
