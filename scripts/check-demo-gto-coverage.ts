import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { DEMO_BATCHES } from '../app/actions/analyze/public/analyze-types.ts'
import { importMultiFormatHands } from '../app/data/hand-history-importer.ts'
import { openGtoLibrarySqlite } from '../app/data/storage/drizzle/connection.ts'
import { DrizzleGtoLibraryRepository } from '../app/data/storage/drizzle/gto-library-repo.ts'

const path = process.argv[2] ?? process.env.RW_GTO_DB ?? join(import.meta.dir, '../data/gto-library.sqlite')
if (!existsSync(path)) throw new Error(`GTO library not found: ${path}`)

const { db, sqlite } = openGtoLibrarySqlite(path, { readonly: true })
const library = new DrizzleGtoLibraryRepository(db, () => sqlite.close())
try {
  const hands = DEMO_BATCHES.flatMap(({ text, source }) =>
    importMultiFormatHands(text, library, { sourceOverride: source }).hands,
  )
  const uncovered = hands.filter((hand) => hand.status !== 'solved')
  console.log(JSON.stringify({
    path,
    covered: hands.length - uncovered.length,
    total: hands.length,
    uncovered: uncovered.map(({ site, externalHandId, handClass, status }) => ({ site, externalHandId, handClass, status })),
  }, null, 2))
} finally {
  library.close()
}
