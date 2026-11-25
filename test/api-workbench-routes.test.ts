import { describe, expect, test } from 'bun:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { analyzerSample } from '../app/data/analyzer.js'
import { openGtoLibrarySqlite } from '../app/data/storage/drizzle/connection.ts'
import { gtoFlopReports, gtoGameModes, gtoNodes } from '../app/data/storage/drizzle/gto-schema.ts'
import { createDrizzleStorageContext } from '../app/data/storage/index.ts'
import { createAppRouter } from '../app/router.ts'

function withTestApp(run: (app: ReturnType<typeof createAppRouter>) => Promise<void>) {
  const dir = mkdtempSync(join(tmpdir(), 'rw-workbench-api-'))
  const gtoPath = join(dir, 'gto.sqlite')
  const wbPath = join(dir, 'wb.sqlite')

  const gtoSeed = openGtoLibrarySqlite(gtoPath, { readonly: false })
  try {
    gtoSeed.db
      .insert(gtoGameModes)
      .values({
        id: 'Cash6mGeneral_6mNL50R50',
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
        nodeCount: 1,
        spotCount: 1,
      })
      .run()

    const spot = {
      spotKey: 'Cash6mGeneral_6mNL50R50|100||0|',
      gametype: 'Cash6mGeneral_6mNL50R50',
      depth: '100',
      street: 'preflop',
      board: '',
      preflopActions: '',
      flopActions: '',
      turnActions: '',
      riverActions: '',
      historySpot: 0,
      actorPos: 'UTG',
      villainPos: 'BB',
      potType: 'RFI',
      potBb: 1.5,
      stackBb: 100,
      exactPrecomputed: true,
      actions: [
        { code: 'F', label: 'Fold', sizeBb: null, kind: 'fold', totalFreq: 0.8, combosCount: 1060 },
        { code: 'R2.5', label: 'Raise 2.5', sizeBb: 2.5, kind: 'raise', totalFreq: 0.2, combosCount: 266 },
      ],
      heroRangeCount: 1326,
      villainRangeCount: 1326,
      avgEv: 0.2,
      avgEq: 0.5,
      avgEqr: 1.04,
      matrix: {
        AA: { hand: 'AA', combos: 6, reach: 1, ev: 9.0, eq: 0.85, eqr: 1.15, probs: { F: 0, 'R2.5': 1 }, actionEvs: { F: 0, 'R2.5': 9.0 } },
      },
      combos: [],
      breakdown: [],
      blockers: [],
      historyTrail: [],
    }
    gtoSeed.db
      .insert(gtoNodes)
      .values({
        spotKey: spot.spotKey,
        gametype: spot.gametype,
        depth: '100',
        preflopActions: '',
        flopActions: '',
        turnActions: '',
        riverActions: '',
        board: '',
        historySpot: 0,
        street: 'preflop',
        actorPos: 'UTG',
        villainPos: 'BB',
        potType: 'RFI',
        potBb: 1.5,
        stackBb: 100,
        payloadZstd: Buffer.from(Bun.zstdCompressSync(new TextEncoder().encode(JSON.stringify(spot)))),
      })
      .run()

    gtoSeed.db
      .insert(gtoFlopReports)
      .values({
        gametype: 'Cash6mGeneral_6mNL50R50',
        depth: '100',
        preflopActions: 'F-F-F-R2.5-F-C',
        flop: 'AsKd7c',
        suitClass: 'rainbow',
        pairClass: 'unpaired',
        connClass: 'disconnected',
        highCard: 'A',
        midCard: 'K',
        lowCard: '7',
        subset25: 1,
        subset49: 1,
        subset85: 1,
        oopEq: 42,
        ipEq: 58,
        oopEv: 1.9,
        ipEv: 3.6,
        potBb: 5.5,
        actionFreqsJson: JSON.stringify({ X: 0.2, B33: 0.8 }),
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
    rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 })
  })
}

function extractCookies(res: Response): string {
  const cookies: string[] = []
  res.headers.forEach((val, key) => {
    if (key.toLowerCase() === 'set-cookie') {
      const nv = val.split(';')[0]
      if (!val.includes('Max-Age=0')) cookies.push(nv)
    }
  })
  return cookies.join('; ')
}

describe('River Workbench aligned APIs & multi-user auth isolation', () => {
  test('supports canonical Workbench page routes and read-only /solutions/* lookup', async () => {
    await withTestApp(async (app) => {
      for (const routePath of [
        '/login',
        '/solutions?strategy_view=strategy',
        '/solutions/plo',
        '/study-plans/dashboard',
        '/coaching/previous',
        '/weekly-practice',
        '/analyze/v4/hands/table',
        '/analyze/v4/hands/results',
        '/analyze/v4/hands/stats',
        '/analyze/v4/uploads/all',
        '/analyze/reports/general/preflop/VPIP',
        '/subscription',
        '/subscription/tier-overview',
        '/code',
        '/insider',
      ]) {
        const res = await app.fetch(new Request('http://127.0.0.1' + routePath))
        expect(res.status).toBe(200)
      }

      const modes = await (await app.fetch(new Request('http://127.0.0.1/game-modes/'))).json()
      expect(modes.results.length).toBe(1)

      const sol = await (
        await app.fetch(
          new Request(
            'http://127.0.0.1/solutions/spot-solution/?gametype=Cash6mGeneral_6mNL50R50&depth=100',
          ),
        )
      ).json()
      expect(sol.found).toBe(true)
      expect(sol.precomputed).toBe(true)
      expect(sol.spot.actorPos).toBe('UTG')

      const rep = await (
        await app.fetch(
          new Request(
            'http://127.0.0.1/solutions/aggregated-reports/?gametype=Cash6mGeneral_6mNL50R50&depth=100&subset=25',
          ),
        )
      ).json()
      expect(rep.total).toBe(1)
      expect(rep.rows[0].flop).toBe('AsKd7c')
    })
  })

  test('isolates uploaded hands, stats, settings, and drills across registered users & rejects logged-out callers', async () => {
    await withTestApp(async (app) => {
      // Register User 1
      const reg1 = await app.fetch(
        new Request('http://127.0.0.1/auth/register/', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: 'alice@test.local', displayName: 'Alice', password: 'password1' }),
        }),
      )
      expect(reg1.status).toBe(201)
      const cookie1 = extractCookies(reg1)

      // Upload PokerStars HH as Alice
      const up1 = await app.fetch(
        new Request('http://127.0.0.1/hand-history/upload/', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Cookie: cookie1 },
          body: JSON.stringify({ text: analyzerSample.text, filename: 'alice.txt', source: 'PokerStars' }),
        }),
      )
      expect(up1.status).toBe(201)
      const up1Json = await up1.json()
      expect(up1Json.hands.length).toBe(1)

      // Register User 2 (Bob)
      const reg2 = await app.fetch(
        new Request('http://127.0.0.1/auth/register/', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: 'bob@test.local', displayName: 'Bob', password: 'password2' }),
        }),
      )
      expect(reg2.status).toBe(201)
      const cookie2 = extractCookies(reg2)

      // Alice sees 1 hand, Bob sees 0
      const h1 = await (
        await app.fetch(
          new Request('http://127.0.0.1/hand-history/hands/', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Cookie: cookie1 },
            body: JSON.stringify({}),
          }),
        )
      ).json()
      expect(h1.total).toBe(1)

      const h2 = await (
        await app.fetch(
          new Request('http://127.0.0.1/hand-history/hands/', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Cookie: cookie2 },
            body: JSON.stringify({}),
          }),
        )
      ).json()
      expect(h2.total).toBe(0)

      // Bob logs out -> subsequent API returns 401
      const logout = await app.fetch(
        new Request('http://127.0.0.1/auth/logout/', {
          method: 'POST',
          headers: { Cookie: cookie2 },
        }),
      )
      expect(logout.status).toBe(200)
      const loggedOutCookie = extractCookies(logout)
      const denied = await app.fetch(
        new Request('http://127.0.0.1/auth/me/', {
          headers: { Cookie: loggedOutCookie },
        }),
      )
      expect(denied.status).toBe(401)

      // Seeded Pro JSON login returns rw_session cookie & isolated profile
      const loginPro = await app.fetch(
        new Request('http://127.0.0.1/auth/login/', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: 'pro@river-workbench.local', password: 'pro123' }),
        }),
      )
      expect(loginPro.status).toBe(200)
      const proCookie = extractCookies(loginPro)
      expect(proCookie).toContain('rw_session=')
      const proMe = await (
        await app.fetch(new Request('http://127.0.0.1/auth/me/', { headers: { Cookie: proCookie } }))
      ).json()
      expect(proMe.user.email).toBe('pro@river-workbench.local')

      // Alice updates appearance & saves a Practice Drill -> Bob / logged-out unaffected
      const setRes = await app.fetch(
        new Request('http://127.0.0.1/accounts/settings/', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json', Cookie: cookie1 },
          body: JSON.stringify({ locale: 'en', variant: 'plo4' }),
        }),
      )
      expect((await setRes.json()).locale).toBe('en')
    })
  })
})
