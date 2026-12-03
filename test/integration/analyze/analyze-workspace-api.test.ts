import { describe, expect, test } from 'bun:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { buildApiFilterPayload, createDefaultFilterState } from '../../../app/features/analyze/public/filters/filter-state.ts'
import { DEMO_BATCHES } from '../../../app/features/analyze/public/uploads/demo-hands.ts'
import { openGtoLibrarySqlite } from '../../../app/data/storage/drizzle/connection.ts'
import { gtoGameModes } from '../../../app/data/storage/drizzle/gto-schema.ts'
import { createDrizzleStorageContext } from '../../../app/data/storage/index.ts'
import { createAppRouter } from '../../../app/router.ts'

function withIsolatedApp(run: (app: ReturnType<typeof createAppRouter>) => Promise<void>) {
  const dir = mkdtempSync(join(tmpdir(), 'rw-ui-analyze-'))
  const gtoPath = join(dir, 'gto.sqlite')
  const wbPath = join(dir, 'wb.sqlite')

  const gtoSeed = openGtoLibrarySqlite(gtoPath, { readonly: false })
  try {
    gtoSeed.db
      .insert(gtoGameModes)
      .values({
        modeKey: 'Cash6mGeneral_6mNL50R50',
        variant: 'nlholdem',
        format: 'Cash',
        gameType: 'regular',
        players: 6,
        stackBb: 100,
        treeStyle: 'General',
        stakes: 'NL50',
        openSize: '2.5x',
        cashDrop: 'none',
        name: 'Cash • 6Max • NL50',
        isDefault: 1,
        nodeCount: 0,
        spotCount: 0,
      })
      .run()
  } finally {
    gtoSeed.sqlite.close()
  }

  const storage = createDrizzleStorageContext({
    workbenchDbPath: wbPath,
    gtoDbPath: gtoPath,
    readonlyGto: true,
    seedDefaults: true,
  })
  const app = createAppRouter({ storage })
  return run(app).finally(() => {
    storage.close()
    Bun.gc(true)
    try {
      rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 })
    } catch {}
  })
}

describe('Analyze Workspace SQLite API end-to-end persistence', () => {
  test('uploads Demo Batches across PokerStars/GGPoker/RiverBench and powers filters, notes, stats, results, reports, and saved filters', async () => {
    await withIsolatedApp(async (app) => {
      // 1. Upload all 3 demo batches
      const batchIds: string[] = []
      for (const demo of DEMO_BATCHES) {
        const upRes = await app.fetch(
          new Request('http://127.0.0.1/hand-history/upload/', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(demo),
          }),
        )
        expect(upRes.status).toBe(201)
        const upJson = await upRes.json()
        expect(upJson.hands.length).toBeGreaterThan(0)
        batchIds.push(upJson.batch.id)
      }

      // 2. Check batches & quota
      const batchesRes = await (
        await app.fetch(new Request('http://127.0.0.1/hand-history/analysis-batches/'))
      ).json()
      expect(batchesRes.results).toHaveLength(3)
      expect(batchesRes.quota.totalHands).toBe(8)

      // 3. Check 24 columns metadata
      const colsRes = await (
        await app.fetch(new Request('http://127.0.0.1/hand-history/reports/columns/'))
      ).json()
      expect(colsRes.columns).toHaveLength(24)

      // 4. Filter by formatGroup & sites & heroPreflopActions
      const fState = createDefaultFilterState()
      fState.formatGroup = 'RIVERBENCH'
      const arenaHands = await (
        await app.fetch(
          new Request('http://127.0.0.1/hand-history/hands/', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(buildApiFilterPayload(fState)),
          }),
        )
      ).json()
      expect(arenaHands.total).toBe(2)

      // 5. Update inline note & tag color via PATCH /hand-history/hands/note/
      const targetId = arenaHands.rows[0].id
      const patchRes = await app.fetch(
        new Request('http://127.0.0.1/hand-history/hands/note/', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ id: targetId, note: 'Check turn c-bet bluff', tag: 'HU Review', tagColor: 'purple' }),
        }),
      )
      expect(patchRes.status).toBe(200)
      const patched = await patchRes.json()
      expect(patched.tagColor).toBe('purple')
      expect(patched.note).toBe('Check turn c-bet bluff')

      const tagFiltered = await (
        await app.fetch(
          new Request('http://127.0.0.1/hand-history/hands/', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ tagColors: ['purple'] }),
          }),
        )
      ).json()
      expect(tagFiltered.total).toBe(1)
      expect(tagFiltered.rows[0].id).toBe(targetId)

      // 6. Results, Stats, and Reports endpoints
      const resultsRes = await (
        await app.fetch(
          new Request('http://127.0.0.1/hand-history/hands/results/', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({}),
          }),
        )
      ).json()
      expect(resultsRes.handsCount).toBe(8)
      expect(resultsRes.series).toHaveLength(8)

      const statsRes = await (
        await app.fetch(
          new Request('http://127.0.0.1/hand-history/hand-statistics/', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({}),
          }),
        )
      ).json()
      expect(statsRes.handsCount).toBe(8)
      expect(statsRes.byStreet).toHaveLength(4)

      const reportsRes = await (
        await app.fetch(
          new Request('http://127.0.0.1/hand-history/reports/', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ street: 'all', diff: 'all' }),
          }),
        )
      ).json()
      expect(reportsRes.metrics).toHaveLength(12)

      // 7. Saved Filters CRUD (/poker/saved-filters/?scope=analyze)
      const saveFilterRes = await app.fetch(
        new Request('http://127.0.0.1/poker/saved-filters/', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            scope: 'analyze',
            name: 'Purple Tagged',
            filterJson: JSON.stringify({ tagColors: ['purple'] }),
          }),
        }),
      )
      expect(saveFilterRes.status).toBe(201)
      const savedFilter = await saveFilterRes.json()

      const listFiltersRes = await (
        await app.fetch(new Request('http://127.0.0.1/poker/saved-filters/?scope=analyze'))
      ).json()
      expect(listFiltersRes.results.some((r: any) => r.id === savedFilter.id)).toBe(true)

      const delFilterRes = await app.fetch(
        new Request(`http://127.0.0.1/poker/saved-filters/?id=${encodeURIComponent(savedFilter.id)}`, {
          method: 'DELETE',
        }),
      )
      expect(delFilterRes.status).toBe(200)

      // 8. Delete batch cascades hands
      const delBatchRes = await app.fetch(
        new Request(`http://127.0.0.1/hand-history/analysis-batches/?id=${encodeURIComponent(batchIds[2]!)}`, {
          method: 'DELETE',
        }),
      )
      expect(delBatchRes.status).toBe(200)

      const remainingHands = await (
        await app.fetch(
          new Request('http://127.0.0.1/hand-history/hands/', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({}),
          }),
        )
      ).json()
      expect(remainingHands.total).toBe(6)
    })
  })
})
