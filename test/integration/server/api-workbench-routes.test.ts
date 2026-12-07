import { describe, expect, spyOn, test } from 'bun:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { openGtoLibrarySqlite } from '../../../app/data/storage/drizzle/connection.ts'
import { SAMPLE_POKERSTARS_HAND } from '../../fixtures/sample-hand-history.ts'
import { gtoFlopReports, gtoGameModes, gtoNodes } from '../../../app/data/storage/drizzle/gto-schema.ts'
import { createDrizzleStorageContext } from '../../../app/data/storage/index.ts'
import { createAppRouter, defaultStorage } from '../../../app/router.ts'
import { router } from '../../../app/router.ts'
import { routes } from '../../../app/routes.ts'
import { practiceHandWrite } from '../../fixtures/practice-hand.ts'

function withTestApp(
  run: (
    app: ReturnType<typeof createAppRouter>,
    storage: ReturnType<typeof createDrizzleStorageContext>,
  ) => Promise<void>,
) {
  const dir = mkdtempSync(join(tmpdir(), 'rw-api-'))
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
  return run(app, storage).finally(() => {
    storage.close()
    Bun.gc(true)
    try {
      rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 })
    } catch {}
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

describe('RiverBench APIs & multi-user auth isolation', () => {
  test('auth/me returns quota totals without reading replay actions', async () => {
    await withTestApp(async (app, storage) => {
      const upload = await app.fetch(new Request('http://127.0.0.1/hand-history/upload/', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: SAMPLE_POKERSTARS_HAND }),
      }))
      expect(upload.status).toBe(201)
      const usage = spyOn(storage.analysis, 'getQuotaUsage')
      try {
        const me = await app.fetch(new Request('http://127.0.0.1/auth/me/'))
        expect(me.status).toBe(200)
        expect((await me.json()).quota).toMatchObject({ usedHands: 1, totalHands: 1 })
        expect(usage).not.toHaveBeenCalled()
        const detail = await app.fetch(new Request('http://127.0.0.1/hand-history/quota/'))
        expect(await detail.json()).toMatchObject({ usedHands: 1, totalHands: 1, totalMoves: 4 })
        expect(usage).toHaveBeenCalledTimes(1)
      } finally {
        usage.mockRestore()
      }
    })
  })

  test('supports canonical page routes and read-only /solutions/* lookup', async () => {
    await withTestApp(async (app) => {
      for (const routePath of [
        '/login',
        '/solutions?strategy_view=strategy',
        '/solutions/plo',
        '/analyze/v4/hands/table',
        '/analyze/v4/hands/results',
        '/analyze/v4/hands/stats',
        '/analyze/v4/uploads/all',
        '/analyze/reports/general/preflop/VPIP',
        '/subscription',
        '/subscription/tier-overview',
        '/code',
      ]) {
        const res = await app.fetch(new Request('http://127.0.0.1' + routePath))
        expect(res.status).toBe(200)
      }

      const modes = await (await app.fetch(new Request('http://127.0.0.1/game-modes/'))).json()
      expect(modes.results.map((mode: { id: string }) => mode.id).sort()).toEqual([
        'Cash6mGeneralSbComplete_6mNL25R25', 'Cash6mGeneral_6mNL50R50',
      ])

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
          body: JSON.stringify({ text: SAMPLE_POKERSTARS_HAND, filename: 'alice.txt', source: 'PokerStars' }),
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

      // Seeded Demo JSON login returns rw_session cookie & isolated profile; removed Pro account is rejected
      const loginDemo = await app.fetch(
        new Request('http://127.0.0.1/auth/login/', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: 'player@example.com', password: 'player123' }),
        }),
      )
      expect(loginDemo.status).toBe(200)
      const demoCookie = extractCookies(loginDemo)
      expect(demoCookie).toContain('rw_session=')
      const demoMe = await (
        await app.fetch(new Request('http://127.0.0.1/auth/me/', { headers: { Cookie: demoCookie } }))
      ).json()
      expect(demoMe.user.email).toBe('player@example.com')

      const removedProLogin = await app.fetch(
        new Request('http://127.0.0.1/auth/login/', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: 'pro@riverworkbench.local', password: 'pro123' }),
        }),
      )
      expect(removedProLogin.status).toBe(401)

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

  test('regression H1/H2/H6/H7/M2/M3/M4/M5/M6/L1: auth cookies, redirects, validation & admin role preservation', async () => {
    // L1: calling close() on uninitialized defaultStorage must not throw or eagerly initialize
    expect(() => defaultStorage.close()).not.toThrow()

    await withTestApp(async (app, storage) => {
      // H1: logged-out page redirect uses relative Location '/login' preserving non-80 port
      const logoutDemo = await app.fetch(new Request('http://127.0.0.1:3150/auth/logout/', { method: 'POST' }))
      const loggedOutCookie = extractCookies(logoutDemo)
      const redirRes = await app.fetch(new Request('http://127.0.0.1:3150/', { headers: { Cookie: loggedOutCookie } }))
      expect(redirRes.status).toBe(302)
      expect(redirRes.headers.get('location')).toBe('/login')

      // M5: expired or revoked rw_session cookie (without rw_logged_out=1) must return 401, not impersonate demo user
      const regRes = await app.fetch(
        new Request('http://127.0.0.1:3150/auth/register/', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: 'm5user@test.local', displayName: 'M5User', password: 'password123' }),
        }),
      )
      expect(regRes.status).toBe(201)
      const activeSessionCookie = extractCookies(regRes)
      const meBefore = await app.fetch(new Request('http://127.0.0.1:3150/auth/me/', { headers: { Cookie: activeSessionCookie } }))
      expect(meBefore.status).toBe(200)
      const m5UserId = ((await meBefore.json()) as { user: { id: string } }).user.id
      // Revoke session in storage directly (simulates expiry/revocation without rw_logged_out cookie)
      storage.users.deleteExpiredSessions(Date.now() + 1000 * 60 * 60 * 24 * 60)

      const meRevoked = await app.fetch(new Request('http://127.0.0.1:3150/auth/me/', { headers: { Cookie: activeSessionCookie } }))
      expect(meRevoked.status).toBe(401)
      const pageRevoked = await app.fetch(new Request('http://127.0.0.1:3150/study', { headers: { Cookie: activeSessionCookie } }))
      expect(pageRevoked.status).toBe(302)
      expect(pageRevoked.headers.get('location')).toBe('/login')
      const tamperedMe = await app.fetch(new Request('http://127.0.0.1:3150/auth/me/', { headers: { Cookie: 'rw_session=tampered-invalid-sig' } }))
      expect(tamperedMe.status).toBe(401)

      // M6: redeemCode preserves admin role
      storage.users.updateUser(m5UserId, { role: 'admin', subscriptionTier: 'free', monthlyHandLimit: 100 })
      const adminLogin = await app.fetch(
        new Request('http://127.0.0.1:3150/auth/login/', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: 'm5user@test.local', password: 'password123' }),
        }),
      )
      const adminCookie = extractCookies(adminLogin)
      const redeemRes = await app.fetch(
        new Request('http://127.0.0.1:3150/payments/redeem-code/', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
          body: JSON.stringify({ code: 'RIVER2026' }),
        }),
      )
      expect(redeemRes.status).toBe(200)
      const redeemJson = (await redeemRes.json()) as { user: { role: string; subscriptionTier: string } }
      expect(redeemJson.user.role).toBe('admin')
      expect(redeemJson.user.subscriptionTier).toBe('elite')

      // H7: PATCH /accounts/settings/ merges trainerPrefs instead of wiping defaults
      const patchSettingsRes = await app.fetch(
        new Request('http://127.0.0.1:3150/accounts/settings/', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
          body: JSON.stringify({ trainerPrefs: { customFlag: true } }),
        }),
      )
      expect(patchSettingsRes.status).toBe(200)
      const settingsJson = (await patchSettingsRes.json()) as { trainerPrefsJson: string }
      const prefsObj = JSON.parse(settingsJson.trainerPrefsJson)
      expect(prefsObj.tables).toBe(1)
      expect(prefsObj.customFlag).toBe(true)

      // H6: malformed JSON / null bodies return 400 instead of 500
      for (const [method, url, body] of [
        ['PATCH', '/poker/practice/sessions/', '{bad'],
        ['PATCH', '/poker/practice/practice-hands/', 'null'],
        ['POST', '/poker/saved-filters/', '{bad'],
        ['POST', '/solutions/saved-spots/', '[]'],
        ['PATCH', '/hand-history/hands/note/', '{bad'],
        ['POST', '/hand-history/hands/', '{bad'],
        ['POST', '/hand-history/hands/', JSON.stringify({ streets: 'flop' })],
        ['POST', '/hand-history/hands/results/', JSON.stringify({ potTypes: 'SRP' })],
        ['POST', '/hand-history/hand-statistics/', JSON.stringify({ playersCounts: ['6'] })],
        ['POST', '/hand-history/reports/', JSON.stringify({ players: 'six' })],
      ] as const) {
        const res = await app.fetch(
          new Request('http://127.0.0.1:3150' + url, {
            method,
            headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
            body,
          }),
        )
        expect({ url, method, status: res.status }).toEqual({ url, method, status: 400 })
      }

      // M2: invalid grade & missing sessionId return 400
      const write = practiceHandWrite({ sessionId: 'practice-invalid', board: '7c4h2s', holeCards: 'AsKd' })
      const missingSessRes = await app.fetch(
        new Request('http://127.0.0.1:3150/poker/practice/practice-hands/', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
          body: JSON.stringify({ ...write, sessionId: undefined }),
        }),
      )
      expect(missingSessRes.status).toBe(400)

      const badGradeRes = await app.fetch(
        new Request('http://127.0.0.1:3150/poker/practice/practice-hands/', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
          body: JSON.stringify({ ...write, decision: { ...write.decision, grade: 'cheated' } }),
        }),
      )
      expect(badGradeRes.status).toBe(400)

      // M3: tags: null on drill update returns 400
      const drillRes = await app.fetch(
        new Request('http://127.0.0.1:3150/poker/practice/drills/', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
          body: JSON.stringify({ name: 'Test Drill', format: 'Cash', tags: ['3bet'] }),
        }),
      )
      const drill = (await drillRes.json()) as { id: string }
      const badTagsRes = await app.fetch(
        new Request(`http://127.0.0.1:3150/poker/practice/drills/${drill.id}/`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
          body: JSON.stringify({ tags: null }),
        }),
      )
      expect(badTagsRes.status).toBe(400)

      // H2 via HTTP: blank session rename returns 200 without crashing
      const sessRes = await app.fetch(
        new Request('http://127.0.0.1:3150/poker/practice/sessions/', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
          body: JSON.stringify({ name: 'Original Name', format: 'Cash' }),
        }),
      )
      const sess = (await sessRes.json()) as { id: string }
      const blankRenameRes = await app.fetch(
        new Request('http://127.0.0.1:3150/poker/practice/sessions/', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
          body: JSON.stringify({ id: sess.id, name: '   ' }),
        }),
      )
      expect(blankRenameRes.status).toBe(200)
      expect(((await blankRenameRes.json()) as { session: { name: string } }).session.name).toBe('Original Name')

      // M4: negative limit/offset/history_spot clamped safely
      const negHandsRes = await app.fetch(
        new Request('http://127.0.0.1:3150/poker/practice/practice-hands/?limit=-1&offset=-5', {
          headers: { Cookie: adminCookie },
        }),
      )
      expect(negHandsRes.status).toBe(200)
      const negSpotRes = await app.fetch(
        new Request(
          'http://127.0.0.1:3150/solutions/spot-solution/?gametype=Cash6mGeneral_6mNL50R50&depth=100&history_spot=-3',
        ),
      )
      expect(negSpotRes.status).toBe(200)
      expect(((await negSpotRes.json()) as { query: { historySpot: number } }).query.historySpot).toBe(0)
    })
  })
})

test('full-tree requests reject raw duplicate, invalid and excess cards', async () => {
  const query = new URLSearchParams({
    cache_policy: 'bypass', full_tree_algorithm: 'cfr_plus',
    gametype: 'Cash6mGeneral_6mNL50R50', depth: '100', preflop_actions: 'F-F-F-R2.5-F-C',
    flop_actions: 'X-X', turn_actions: 'X-X',
  })
  const request = () => router.fetch(new Request('http://127.0.0.1' + routes.workbenchApi.spotSolution.href() + '?' + query))
  for (const board of ['AsKd7c4h2sAs', 'AsKd7c4h2s3d', 'AsKd7c4h2s??', 'AsKd7cAs']) {
    query.set('board', board)
    const response = await request()
    expect(response.status).toBe(422)
    expect(await response.json()).toEqual({ error: '公共牌无效。' })
  }
  query.set('board', 'as Kd 7c 4h 2s')
  expect((await request()).status).toBe(200)
  for (const iterations of ['0', '1201', '1.5', 'abc']) {
    query.set('full_tree_iterations', iterations)
    expect((await request()).status).toBe(400)
  }
  query.set('full_tree_iterations', '11')
  const response = await request()
  expect(response.status).toBe(200)
  expect((await response.json() as { plan: { model: string } }).plan.model).toContain('\nlimits 11 1 unlimited 0 ')
})

test('sampled Study flop plans preserve the legal deck and explicit convergence target', async () => {
  const query = new URLSearchParams({
    cache_policy: 'bypass', full_tree_algorithm: 'cfr_plus',
    gametype: 'Cash6mGeneral_6mNL50R50', depth: '100', preflop_actions: 'F-F-F-R2.5-F-C', board: 'AsKd7c',
  })
  const request = () => router.fetch(new Request('http://127.0.0.1' + routes.workbenchApi.spotSolution.href() + '?' + query))
  const response = await request()
  expect(response.status).toBe(200)
  const result = await response.json() as { plan: { trace: string; nashConvTarget?: number } }
  expect(result.plan).toMatchObject({ sampledStudy: true })
  expect(result.plan.trace.split(' ').slice(-2)).toEqual(['0', 'sampled_study'])
  expect(result.plan.trace).not.toContain('target_nash_conv')
  expect(result.plan.nashConvTarget).toBeUndefined()
  expect(result.plan).not.toHaveProperty('deck')
  query.set('full_tree_deck', 'complete')
  expect(await (await request()).json()).toEqual(result)
  for (const target of ['-0.2', 'Infinity', '']) {
    query.set('full_tree_nash_conv_target', target)
    expect((await request()).status).toBe(400)
  }
  query.set('full_tree_nash_conv_target', 'off')
  const disabled = await request()
  expect(disabled.status).toBe(200)
  const { plan: disabledPlan } = await disabled.json() as typeof result
  expect(disabledPlan.nashConvTarget).toBeUndefined()
  expect(disabledPlan.trace).toBe(result.plan.trace)
  for (const target of ['0.2', '0']) {
    query.set('full_tree_nash_conv_target', target)
    const withTarget = await request()
    expect(withTarget.status).toBe(200)
    const { plan } = await withTarget.json() as typeof result
    expect(plan.nashConvTarget).toBe(Number(target))
    expect(plan.trace).toBe(disabledPlan.trace.replace('sampled_study', `target_nash_conv ${target} sampled_study`))
  }
})

test('sampled Study plans preserve ICM utility with NashConv early stopping disabled', async () => {
  const query = new URLSearchParams({
    cache_policy: 'bypass', full_tree_algorithm: 'cfr', gametype: 'Spins3mGeneral_NoLimp', depth: '20',
  })
  const request = () => router.fetch(new Request('http://127.0.0.1' + routes.workbenchApi.spotSolution.href() + '?' + query))
  const response = await request()
  expect(response.status).toBe(200)
  const result = await response.json() as { plan: { model: string; trace: string; nashConvTarget?: number } }
  query.set('full_tree_algorithm', 'vanilla')
  const legacy = await request()
  expect(legacy.status).toBe(200)
  expect(await legacy.json()).toEqual(result)
  expect(result.plan.model).toContain('utility icm\n')
  expect(result.plan.trace).not.toContain('target_nash_conv')
  expect(result.plan.nashConvTarget).toBeUndefined()
  query.set('full_tree_nash_conv_target', '0.2')
  const custom = await request()
  expect(custom.status).toBe(200)
  const { plan } = await custom.json() as typeof result
  expect(plan).toMatchObject({ sampledStudy: true, model: result.plan.model, trace: result.plan.trace })
  expect(plan.trace.endsWith(' 0 sampled_study')).toBe(true)
  expect(plan.nashConvTarget).toBeUndefined()
})
