import { expect, spyOn, test } from 'bun:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { solveCustomSpotInBrowser } from '../../../app/data/public/browser-cfr.ts'
import type { PracticeHandWriteResult } from '../../../app/data/public/practice-records.ts'
import { openGtoLibrarySqlite } from '../../../app/data/storage/drizzle/connection.ts'
import { gtoFlopReports, gtoGameModes, gtoNodes } from '../../../app/data/storage/drizzle/gto-schema.ts'
import { createDrizzleStorageContext } from '../../../app/data/storage/index.ts'
import { createAppRouter } from '../../../app/router.ts'
import { apiListPracticeTags } from '../../../app/features/practice/public/api.ts'
import type { SpotSolutionPayload } from '../../../app/features/practice/public/types.ts'
import { practiceHandWrite } from '../../fixtures/practice-hand.ts'
import { resolveTrainerSpotSolution } from '../../../app/features/practice/public/trainer/engine.ts'

test('Practice API rejects a success response that cannot be parsed as JSON', async () => {
  const fetchMock = spyOn(globalThis, 'fetch').mockResolvedValue(new Response('<html>'))
  try {
    await expect(apiListPracticeTags()).rejects.toThrow()
  } finally {
    fetchMock.mockRestore()
  }
})

function withPracticeTestApp(run: (app: ReturnType<typeof createAppRouter>) => Promise<void>) {
  const dir = mkdtempSync(join(tmpdir(), 'rw-practice-ui-'))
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

    const solved = solveCustomSpotInBrowser({
      board: 'AsKd7c',
      pot: 5.5,
      stack: 97,
      oopRange: 'AA,KK,QQ,AKs,AQs,JTs,77',
      ipRange: 'AA,KK,QQ,JJ,AKs,AQs,AQo,KQs,T9s',
      betSizes: [33, 75],
      iterations: 80,
      actor: 'OOP',
    })

    const spotPayload: SpotSolutionPayload = {
      spotKey: 'Cash6mGeneral_6mNL50R50|100|F-F-F-R2.5-F-C|0|AsKd7c|||',
      gametype: 'Cash6mGeneral_6mNL50R50',
      depth: '100',
      street: 'flop',
      board: 'AsKd7c',
      preflopActions: 'F-F-F-R2.5-F-C',
      flopActions: '',
      turnActions: '',
      riverActions: '',
      historySpot: 0,
      actorPos: 'BB',
      villainPos: 'BTN',
      potType: 'SRP',
      potBb: 5.5,
      stackBb: 97,
      exactPrecomputed: true,
      actions: solved.actions,
      heroRangeCount: 120,
      villainRangeCount: 100,
      avgEv: solved.avgEv,
      avgEq: solved.avgEq,
      avgEqr: solved.avgEqr,
      matrix: solved.matrix,
      combos: solved.combos,
      breakdown: solved.breakdown,
      blockers: solved.blockers,
    }

    gtoSeed.db
      .insert(gtoNodes)
      .values({
        spotKey: spotPayload.spotKey,
        gametype: spotPayload.gametype,
        depth: '100',
        preflopActions: 'F-F-F-R2.5-F-C',
        flopActions: '',
        turnActions: '',
        riverActions: '',
        board: 'AsKd7c',
        historySpot: 0,
        street: 'flop',
        actorPos: 'BB',
        villainPos: 'BTN',
        potType: 'SRP',
        potBb: 5.5,
        stackBb: 97,
        payloadZstd: Buffer.from(Bun.zstdCompressSync(new TextEncoder().encode(JSON.stringify(spotPayload)))),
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
        actionFreqsJson: JSON.stringify({ X: 0.4, B33: 0.6 }),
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


test('Trainer resolves precomputed spots via /solutions/spot-solution/ and falls back to Browser CFR without /api/solve*', async () => {
  await withPracticeTestApp(async (app) => {
    const requestedUrls: string[] = []
    const origFetch = globalThis.fetch
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const u = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
      requestedUrls.push(u)
      const rel = u.startsWith('http') ? u : `http://127.0.0.1${u}`
      return app.fetch(new Request(rel, init))
    }) as typeof fetch

    try {
      // Precomputed spot hit
      const hit = await resolveTrainerSpotSolution({
        gametype: 'Cash6mGeneral_6mNL50R50',
        depth: '100',
        preflopActions: 'F-F-F-R2.5-F-C',
        board: 'AsKd7c',
        historySpot: 0,
        potBb: 5.5,
        stackBb: 97,
        actorPos: 'BB',
        villainPos: 'BTN',
        heroRelPos: 'OOP',
        potType: 'SRP',
      })
      expect(hit.sourceMode).toBe('precomputed')
      expect(hit.spot.exactPrecomputed).toBe(true)

      // Unseen spot falls back to Browser CFR
      const miss = await resolveTrainerSpotSolution({
        gametype: 'Cash6mGeneral_6mNL50R50',
        depth: '100',
        preflopActions: 'F-F-F-R2.5-F-C',
        board: '9c8h2d',
        historySpot: 0,
        potBb: 5.5,
        stackBb: 97,
        actorPos: 'BB',
        villainPos: 'BTN',
        heroRelPos: 'OOP',
        potType: 'SRP',
      })
      expect(miss.sourceMode).toBe('browser-cfr')
      expect(miss.spot.solvedInBrowser).toBe(true)

      // Zero server-side dynamic solver cache calls!
      expect(requestedUrls.some((u) => u.includes('/api/solve'))).toBe(false)
      expect(requestedUrls.some((u) => u.includes('/solutions/spot-solution/'))).toBe(true)
    } finally {
      globalThis.fetch = origFetch
    }
  })
})

test('Practice API routes persist drills, hands, totals, sessions, and range-builder attempts cleanly', async () => {
  await withPracticeTestApp(async (app) => {
    // 1. Practice pages return 200 SSR HTML
    for (const p of [
      '/practice/play',
      '/practice/trainer',
      '/practice/range-builder',
      '/practice/drills',
      '/practice/sessions',
      '/practice/stats',
      '/practice/hands?ffph_shortcut_type=3bet',
    ]) {
      const res = await app.fetch(new Request('http://127.0.0.1' + p))
      expect(res.status).toBe(200)
    }

    // 2. Create Drill -> List -> Star -> Delete
    const createDrill = await app.fetch(
      new Request('http://127.0.0.1/poker/practice/drills/', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: 'Custom BTN 3bet Drill',
          format: 'Cash',
          tags: ['3bet', 'IP'],
          starred: true,
          config: { gametype: 'Cash6mGeneral_6mNL50R50', depth: '100', potType: '3bet' },
        }),
      }),
    )
    expect(createDrill.status).toBe(201)
    const drill = await createDrill.json()
    expect(drill.name).toBe('Custom BTN 3bet Drill')

    // 3. Create Session -> Record Practice Hand linked to Session -> Query with ffph_shortcut_type -> Check Totals
    const createSess = await app.fetch(
      new Request('http://127.0.0.1/poker/practice/sessions/', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: '3bet Session',
          format: 'Cash',
          handsCount: 0,
          movesCount: 0,
          mistakesCount: 0,
          gtoScoreAvg: 0,
          evLossTotal: 0,
          evLossAvg: 0,
          freqDiffAvg: 0,
          gradingCounts: { best: 0, correct: 0, inaccuracy: 0, mistake: 0, blunder: 0 },
        }),
      }),
    )
    expect(createSess.status).toBe(201)
    const sess = await createSess.json()

    const recHand = await app.fetch(
      new Request('http://127.0.0.1/poker/practice/practice-hands/', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(practiceHandWrite({ sessionId: sess.id, potType: '3bet', holeCards: 'AsKs', board: 'Ts7h3s' })),
      }),
    )
    expect(recHand.status).toBe(201)

    const filteredHands = await (
      await app.fetch(new Request('http://127.0.0.1/poker/practice/practice-hands/?ffph_shortcut_type=3bet'))
    ).json()
    expect(filteredHands.total).toBe(1)
    expect(filteredHands.rows[0].potType).toBe('3bet')

    const totals = await (
      await app.fetch(new Request('http://127.0.0.1/poker/practice/practice-hands/totals/'))
    ).json()
    expect(totals.handsCount).toBe(1)
    expect(totals.byPotType).toHaveLength(6)
    expect(totals.byPotType.find((x: any) => x.potType === '3bet').handsCount).toBe(1)

    // 4. Star & Rename Session
    const patchSess = await app.fetch(
      new Request('http://127.0.0.1/poker/practice/sessions/', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: sess.id, starred: true, name: '3bet Session Renamed' }),
      }),
    )
    expect(patchSess.status).toBe(200)
    const patchSessJson = (await patchSess.json()) as { ok: boolean; session: { name: string; starred: boolean } }
    expect(patchSessJson.session.name).toBe('3bet Session Renamed')
    expect(patchSessJson.session.starred).toBe(true)

    // 4b. Trainer flow: create linked session first -> record 2 hands with sessionId -> verify auto-synced session, drill & hands filter
    const linkedSessRes = await app.fetch(
      new Request('http://127.0.0.1/poker/practice/sessions/', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          drillId: drill.id,
          name: drill.name,
          format: 'Cash',
          handsCount: 0,
          movesCount: 0,
          mistakesCount: 0,
          gtoScoreAvg: 0,
          evLossTotal: 0,
          evLossAvg: 0,
          freqDiffAvg: 0,
          gradingCounts: { best: 0, correct: 0, inaccuracy: 0, mistake: 0, blunder: 0 },
        }),
      }),
    )
    expect(linkedSessRes.status).toBe(201)
    const linkedSess = (await linkedSessRes.json()) as { id: string }

    for (const h of [
      { holeCards: 'AhKh', board: 'As7d2c' },
      { holeCards: 'QcJc', board: 'Kc8h3s', grade: 'mistake', gtoScore: 60, evLossBb: 1.5, evLossPotPct: 12, freqDiffPct: 30 },
    ] as const) {
      const postHand = await app.fetch(
        new Request('http://127.0.0.1/poker/practice/practice-hands/', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(practiceHandWrite({ sessionId: linkedSess.id, potType: '3bet', ...h })),
        }),
      )
      expect(postHand.status).toBe(201)
    }

    const sessionsAfter = (await (await app.fetch(new Request('http://127.0.0.1/poker/practice/sessions/'))).json()) as {
      results: Array<{
        id: string
        handsCount: number
        movesCount: number
        mistakesCount: number
        gtoScoreAvg: number
        evLossTotal: number
        gradingCounts: Record<string, number>
      }>
    }
    const synced = sessionsAfter.results.find((s) => s.id === linkedSess.id)!
    expect(synced.handsCount).toBe(2)
    expect(synced.movesCount).toBe(2)
    expect(synced.mistakesCount).toBe(1)
    expect(synced.gtoScoreAvg).toBe(80)
    expect(synced.evLossTotal).toBe(1.5)
    expect(synced.gradingCounts).toEqual({ best: 1, correct: 0, inaccuracy: 0, mistake: 1, blunder: 0 })

    const bySessionHands = (await (
      await app.fetch(new Request(`http://127.0.0.1/poker/practice/practice-hands/?sessionId=${linkedSess.id}`))
    ).json()) as { total: number; rows: Array<{ sessionId: string }> }
    expect(bySessionHands.total).toBe(2)
    expect(bySessionHands.rows.every((r) => r.sessionId === linkedSess.id)).toBe(true)

    // 4c. Session Detail SSR route (/practice/sessions/:id) returns HTTP 200 with PracticeSessionDetailView
    const sessionDetailRes = await app.fetch(new Request(`http://127.0.0.1/practice/sessions/${linkedSess.id}`))
    expect(sessionDetailRes.status).toBe(200)
    const sessionDetailHtml = await sessionDetailRes.text()
    expect(sessionDetailHtml).toContain('data-initial-page="practice"')
    expect(sessionDetailHtml).toContain(`data-initial-subpage="sessions/${linkedSess.id}"`)
    expect(sessionDetailHtml).toContain('data-tst="session-detail-view"')
    expect(sessionDetailHtml).toContain(`data-session-id="${linkedSess.id}"`)
    expect(sessionDetailHtml).not.toContain('data-tst="session-detail-back-link"')

    const missingDetailRes = await app.fetch(new Request('http://127.0.0.1/practice/sessions/non-existent-session'))
    expect(missingDetailRes.status).toBe(200)
    expect(await missingDetailRes.text()).toContain('data-session-id="non-existent-session"')

    const detailAssetRes = await app.fetch(
      new Request('http://127.0.0.1/assets/app/features/practice/public/sessions/session-detail.tsx'),
    )
    expect(detailAssetRes.status).toBe(200)
    expect(detailAssetRes.headers.get('Content-Type')).toContain('javascript')

    const drillsAfter = (await (await app.fetch(new Request('http://127.0.0.1/poker/practice/drills/?type=my'))).json()) as {
      results: Array<{ id: string; handsPlayed: number; avgGtoScore: number }>
    }
    const syncedDrill = drillsAfter.results.find((d) => d.id === drill.id)!
    expect(syncedDrill.handsPlayed).toBe(2)
    expect(syncedDrill.avgGtoScore).toBe(80)

    const totalsAfter = (await (
      await app.fetch(new Request('http://127.0.0.1/poker/practice/practice-hands/totals/'))
    ).json()) as { handsCount: number; evLossTotal: number }
    expect(totalsAfter.handsCount).toBe(3)
    expect(totalsAfter.evLossTotal).toBe(1.5)

    // 5. Range Builder Attempt POST + GET
    const rbSave = await app.fetch(
      new Request('http://127.0.0.1/poker/practice/range-builder/', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          gametype: 'Cash6mGeneral_6mNL50R50',
          depth: '100',
          spotKey: 'test-spot',
          difficulty: 'easy',
          accuracyPct: 92.4,
          userGrid: { AA: { R2_5: 1 } },
        }),
      }),
    )
    expect(rbSave.status).toBe(201)

    const rbList = await (await app.fetch(new Request('http://127.0.0.1/poker/practice/range-builder/'))).json()
    expect(rbList.attempts).toHaveLength(1)
    expect(rbList.attempts[0].accuracyPct).toBeCloseTo(92.4)
  })
})

test('Practice keeps one hand, its star and its latest action history across late and retried decisions', async () => {
  await withPracticeTestApp(async (app) => {
    const sessions = '/poker/practice/sessions/'
    const hands = '/poker/practice/practice-hands/'
    const request = (url: string, method = 'GET', body?: unknown) => app.fetch(new Request(`http://127.0.0.1${url}`, {
      method,
      headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    }))
    const session = await (await request(sessions, 'POST', { name: 'Turn decisions' })).json()
    const first = practiceHandWrite({ sessionId: session.id, heroPos: 'BB', board: 'AsKd7c', holeCards: '7h7d' })
    for (const frequencies of [{ X: 0, B33: 0 }, { X: 45, B33: 0 }, { X: 100, B33: 5 }, { Unknown: 100 }]) {
      const invalid = { ...first, decision: { ...first.decision, answer: { frequencies, actionFrequencies: { X: 50, B33: 50 } } } }
      expect((await request(hands, 'POST', invalid)).status).toBe(400)
    }
    const actions = [
      { street: 'flop', actor: 'BB', label: 'Bet 3', code: 'B33', potBb: 9.1, addedBb: 3, potAfterBb: 12.1, isHero: true },
      { street: 'flop', actor: 'BTN', label: 'Call', code: 'C', potBb: 12.1, addedBb: 3, potAfterBb: 15.1, isHero: false },
      { street: 'turn', actor: 'BB', label: 'Check', code: 'X', potBb: 15.1, addedBb: 0, potAfterBb: 15.1, isHero: true },
      { street: 'turn', actor: 'BTN', label: 'Check', code: 'X', potBb: 15.1, addedBb: 0, potAfterBb: 15.1, isHero: false },
      { street: 'river', actor: 'BB', label: 'Check', code: 'X', potBb: 15.1, addedBb: 0, potAfterBb: 15.1, isHero: true },
      { street: 'river', actor: 'BTN', label: 'Check', code: 'X', potBb: 15.1, addedBb: 0, potAfterBb: 15.1, isHero: false },
    ] as const
    first.actions = [actions[0]]
    const turn = {
      ...first, revision: 2, actions: actions.slice(0, 3), board: 'AsKd7c4h',
      decision: {
        ...first.decision, writeKey: crypto.randomUUID(), actionIndex: 2, board: 'AsKd7c4h', grade: 'mistake',
        gtoScore: 40, evLossBb: 1.5, evLossPotPct: 10, freqDiffPct: 20,
      },
    }
    const completed = {
      ...first, revision: 3, status: 'completed', decision: undefined, actions, board: 'AsKd7c4h2s',
      result: { kind: 'showdown', winner: 'hero', potBb: 15.1 },
    }

    const started = await request(hands, 'POST', first)
    expect(started.status).toBe(201)
    const firstWrite = await started.json() as Required<PracticeHandWriteResult>
    expect(firstWrite).toMatchObject({ writeKey: first.writeKey, decisionWriteKey: first.decision.writeKey })
    expect(Number.isSafeInteger(firstWrite.id)).toBe(true)
    expect(firstWrite.id).toBeGreaterThan(0)
    expect(Number.isSafeInteger(firstWrite.decisionId)).toBe(true)
    expect(firstWrite.decisionId).toBeGreaterThan(0)
    expect((await request(hands, 'PATCH', { id: firstWrite.id, starred: true })).status).toBe(200)
    expect((await request(hands, 'POST', completed)).status).toBe(201)

    const lateTurn = await request(hands, 'POST', turn)
    expect(lateTurn.status).toBe(201)
    const turnWrite = await lateTurn.json() as Required<PracticeHandWriteResult>
    expect(turnWrite).toMatchObject({ id: firstWrite.id, writeKey: first.writeKey, decisionWriteKey: turn.decision.writeKey })
    expect(Number.isSafeInteger(turnWrite.decisionId)).toBe(true)
    expect(turnWrite.decisionId).toBeGreaterThan(firstWrite.decisionId)
    for (const [update, expected] of [
      [first, firstWrite], [turn, turnWrite], [completed, { id: firstWrite.id, writeKey: first.writeKey }],
    ] as const) {
      const retry = await request(hands, 'POST', update)
      expect(retry.status).toBe(201)
      expect(await retry.json()).toEqual(expected)
    }

    for (const conflict of [
      { ...completed, revision: 4, decision: { ...turn.decision, writeKey: crypto.randomUUID() } },
      { ...completed, result: { ...completed.result, potBb: 16.1 } },
      { ...turn, decision: { ...turn.decision, gtoScore: 25 } },
    ]) {
      expect((await request(hands, 'POST', conflict)).status).toBe(400)
    }

    const stored = await (await request(`${hands}${firstWrite.id}/`)).json()
    expect(stored).toMatchObject({
      id: firstWrite.id, revision: 3, board: completed.board, status: 'completed', result: completed.result,
      starred: true, actions,
    })
    const { writeKey: firstDecisionKey, ...firstDecision } = first.decision
    const { writeKey: turnDecisionKey, ...turnDecision } = turn.decision
    expect(stored.decisions).toEqual([
      { ...firstDecision, id: firstWrite.decisionId },
      { ...turnDecision, id: turnWrite.decisionId },
    ])
    expect(await (await request(`${hands}${first.writeKey}/`)).json()).toEqual(stored)
    const listed = await (await request(`${hands}?sessionId=${session.id}&starred=true`)).json()
    expect(listed.total).toBe(1)
    expect(listed.rows.map((row: { id: number }) => row.id)).toEqual([firstWrite.id])
    expect(await (await request(`${sessions}${session.id}/`)).json()).toMatchObject({
      id: session.id, handsCount: 1, movesCount: 2, mistakesCount: 1, gtoScoreAvg: 70, evLossTotal: 1.5,
    })
    expect(await (await request(`${hands}totals/`)).json()).toMatchObject({ handsCount: 1, movesCount: 2 })

    const replayed = practiceHandWrite({ sessionId: session.id, heroPos: 'BB', board: first.board, holeCards: first.holeCards })
    const legacyWrite = await request(hands, 'POST', {
      ...replayed, writeKey: undefined, id: replayed.writeKey,
      decision: { ...replayed.decision, writeKey: undefined, id: replayed.decision.writeKey },
    })
    expect(legacyWrite.status).toBe(201)
    expect(await legacyWrite.json()).toEqual({ id: replayed.writeKey, decisionId: replayed.decision.writeKey })
    const canonicalRetry = await request(hands, 'POST', replayed)
    expect(canonicalRetry.status).toBe(201)
    const replayWrite = await canonicalRetry.json() as PracticeHandWriteResult
    expect(Number.isSafeInteger(replayWrite.id)).toBe(true)
    expect(replayWrite.id).toBeGreaterThan(firstWrite.id)
    expect(await (await request(`${hands}${replayed.writeKey}/`)).json()).toMatchObject({
      id: replayWrite.id, decisions: [{ id: replayWrite.decisionId }],
    })
    const page = await (await request(`${hands}?limit=1`)).json()
    expect(page.total).toBe(2)
    const outsideFirstPage = page.rows[0].id === firstWrite.id ? replayWrite.id : firstWrite.id
    expect(await (await request(`${hands}${outsideFirstPage}/`)).json()).toMatchObject({ id: outsideFirstPage })
    const otherSession = await (await request(sessions, 'POST', { name: 'Another session' })).json()
    const sessionPage = await (await request(`${sessions}?limit=1`)).json()
    const outsideSessionPage = sessionPage.results[0].id === session.id ? otherSession.id : session.id
    expect(await (await request(`${sessions}${outsideSessionPage}/`)).json()).toMatchObject({ id: outsideSessionPage })
  })
})
