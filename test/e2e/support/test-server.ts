import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DEMO_BATCHES } from '../../../app/features/analyze/public/uploads/demo-hands.ts'
import { DEFAULT_GAME_MODES } from '../../../app/features/study/public/game-modes/catalog.ts'
import { computePreflopFallbackSpot } from '../../../app/data/public/preflop-spot.ts'
import { DEFAULT_SOLVED_NLH_SPOT as DEFAULT_OFFLINE_SPOT } from '../../../app/features/study/public/spot/default-solved-spot.ts'
import { solveCustomSpotInBrowser } from '../../../app/data/public/browser-cfr.ts'
import { cards, cardText, handClass, parseRange } from '../../../app/data/public/poker.js'
import { openGtoLibrarySqlite } from '../../../app/data/storage/drizzle/connection.ts'
import { gtoFlopReports, gtoGameModes, gtoNodes } from '../../../app/data/storage/drizzle/gto-schema.ts'
import { createDrizzleStorageContext } from '../../../app/data/storage/index.ts'
import { createAppRouter } from '../../../app/router.ts'
import { livePreflopAncestors } from '../../fixtures/live-preflop.ts'
import { practiceHandWrite } from '../../fixtures/practice-hand.ts'

export async function seedAndStartTestServer() {
  const dir = mkdtempSync(join(tmpdir(), 'rw-acceptance-'))
  const gtoPath = join(dir, 'gto.sqlite')
  const wbPath = join(dir, 'wb.sqlite')
  const denseBoard = 'Th7h3s'
  const denseCombos = parseRange('*', cards(denseBoard)).map(({ a, b }, index) => ({
    ...DEFAULT_OFFLINE_SPOT.combos[0]!,
    combo: cardText(a) + cardText(b),
    hand: handClass(a, b),
    ev: index / 100 - 5,
  }))
  const denseStudySpot = {
    ...DEFAULT_OFFLINE_SPOT,
    board: denseBoard,
    spotKey: DEFAULT_OFFLINE_SPOT.spotKey.replace(DEFAULT_OFFLINE_SPOT.board, denseBoard),
    combos: denseCombos,
    heroRangeCount: denseCombos.length,
    solverSource: 'baseline_fallback',
  }

  const gtoSeed = openGtoLibrarySqlite(gtoPath, { readonly: false })
  try {
    for (const mode of DEFAULT_GAME_MODES.slice(0, 12)) {
      gtoSeed.db
        .insert(gtoGameModes)
        .values({
          modeKey: mode.id,
          variant: mode.variant,
          format: mode.format,
          gameType: mode.gameType,
          players: mode.players,
          stackBb: mode.stackBb,
          treeStyle: mode.treeStyle,
          stakes: mode.stakes,
          openSize: mode.openSize,
          cashDrop: mode.cashDrop,
          name: mode.name,
          isDefault: mode.isDefault ? 1 : 0,
          nodeCount: mode.nodeCount,
          spotCount: mode.spotCount,
        })
        .onConflictDoNothing()
        .run()
    }

    const nl50Solved = solveCustomSpotInBrowser({
      board: 'AsKd7c',
      pot: 5.5,
      stack: 97,
      oopRange: 'AA,KK,QQ,AKs,AQs,JTs,77',
      ipRange: 'AA,KK,QQ,JJ,AKs,AQs,AQo,KQs,T9s',
      betSizes: [33, 75],
      iterations: 60,
      actor: 'OOP',
    })

    const spotsToSeed = [
      {
        spotKey: DEFAULT_OFFLINE_SPOT.spotKey,
        gametype: DEFAULT_OFFLINE_SPOT.gametype,
        depth: DEFAULT_OFFLINE_SPOT.depth,
        preflopActions: DEFAULT_OFFLINE_SPOT.preflopActions,
        board: DEFAULT_OFFLINE_SPOT.board,
        actorPos: DEFAULT_OFFLINE_SPOT.actorPos,
        villainPos: DEFAULT_OFFLINE_SPOT.villainPos,
        potType: DEFAULT_OFFLINE_SPOT.potType,
        potBb: DEFAULT_OFFLINE_SPOT.potBb,
        stackBb: DEFAULT_OFFLINE_SPOT.stackBb,
        payload: {
          ...DEFAULT_OFFLINE_SPOT,
          solverSource: 'baseline_fallback',
          breakdown: DEFAULT_OFFLINE_SPOT.breakdown.map((row, index) =>
            index === 0 ? { ...row, category: '同花听牌', group: 'draw' as const } : row,
          ),
        },
      },
      {
        ...denseStudySpot,
        payload: denseStudySpot,
      },
      {
        spotKey: 'Cash6mGeneral_6mNL50R50|100|F-F-F-R2.5-F-C|0|AsKd7c|||',
        gametype: 'Cash6mGeneral_6mNL50R50',
        depth: '100',
        preflopActions: 'F-F-F-R2.5-F-C',
        board: 'AsKd7c',
        actorPos: 'BB',
        villainPos: 'BTN',
        potType: 'SRP',
        potBb: 5.5,
        stackBb: 97,
        payload: {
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
          solverSource: 'native_cfr',
          actions: nl50Solved.actions,
          heroRangeCount: 120,
          villainRangeCount: 100,
          avgEv: nl50Solved.avgEv,
          avgEq: nl50Solved.avgEq,
          avgEqr: nl50Solved.avgEqr,
          matrix: nl50Solved.matrix,
          combos: nl50Solved.combos,
          breakdown: nl50Solved.breakdown,
          blockers: nl50Solved.blockers,
        },
      },
    ]

    for (const [solverSource, preflopActions, historySpot] of [
      ['sampled_mccfr', 'R2.5-F-F-C-C', 5],
      ['baseline_fallback', 'R2.5-F-F-C', 4],
      ['baseline_fallback', 'R2.5-F-F-F-F', 5],
    ] as const) {
      const preview = computePreflopFallbackSpot({
        gametype: 'Cash6mGeneral_6mNL50R50', depth: '100', preflopActions, historySpot, solve: false,
      })
      const { preflopActionPreview: _, ...spot } = preview
      const payload = {
        ...spot,
        solverSource,
        sampleEvidence: solverSource === 'sampled_mccfr' ? {
          modelSha256: 'a'.repeat(64), continuation: 'sampled-showdown', rangeSource: 'test-priors',
          livePositions: ['UTG', 'BTN', 'SB', 'BB'], seeds: [42, 43],
          trainingIterations: 600000, evaluationIterations: 400000, sampledNashConvBb100: -0.125,
          conditionalStatsAvailable: false, sampledBrEvaluation: 'holdout' as const,
        } : undefined,
        actions: spot.actions.map((action) => ({ ...action, totalFreq: action.code === 'C' ? 0.25 : 0.75 / (spot.actions.length - 1) })),
        heroRangeCount: 6,
        matrix: { AA: { ...spot.matrix.AA, combos: 6, reach: 1, ev: 0.5, eq: 0.65, probs: { C: 0.25, F: 0.75 } } },
      }
      gtoSeed.db.insert(gtoNodes).values({
        ...spot,
        payloadZstd: Buffer.from(Bun.zstdCompressSync(new TextEncoder().encode(JSON.stringify(payload)))),
      }).run()
    }

    for (const payload of livePreflopAncestors()) {
      gtoSeed.db.insert(gtoNodes).values({
        ...payload,
        payloadZstd: Buffer.from(Bun.zstdCompressSync(new TextEncoder().encode(JSON.stringify(payload)))),
      }).run()
    }

    for (const s of spotsToSeed) {
      gtoSeed.db
        .insert(gtoNodes)
        .values({
          spotKey: s.spotKey,
          gametype: s.gametype,
          depth: s.depth,
          preflopActions: s.preflopActions,
          flopActions: '',
          turnActions: '',
          riverActions: '',
          board: s.board,
          historySpot: 0,
          street: 'flop',
          actorPos: s.actorPos,
          villainPos: s.villainPos,
          potType: s.potType,
          potBb: s.potBb,
          stackBb: s.stackBb,
          payloadZstd: Buffer.from(Bun.zstdCompressSync(new TextEncoder().encode(JSON.stringify(s.payload)))),
        })
        .onConflictDoNothing()
        .run()
    }

    const sparseRiverNode = {
      spotKey: 'six-way-sparse-river', gametype: 'Cash6mGeneral_6mNL25R25', depth: '30',
      preflopActions: 'C-C-R4.5-C-C-C-C-C', flopActions: 'B33-F-C-F-F-F', turnActions: 'X-X', riverActions: '',
      board: 'Ac3hKhAdAh', historySpot: 8, street: 'river', actorPos: 'SB', villainPos: 'UTG',
      potType: 'SRP', potBb: 44.8, stackBb: 16.6,
    }
    gtoSeed.db.insert(gtoNodes).values({
      ...sparseRiverNode,
      payloadZstd: Buffer.from(Bun.zstdCompressSync(new TextEncoder().encode(JSON.stringify({
        ...DEFAULT_OFFLINE_SPOT, ...sparseRiverNode, solverSource: 'baseline_fallback',
        matrix: { JJ: DEFAULT_OFFLINE_SPOT.matrix.JJ },
      })))),
    }).run()

    for (const rep of [
      {
        flop: 'AsKd7c',
        suitClass: 'rainbow',
        pairClass: 'unpaired',
        connClass: 'disconnected',
        highCard: 'A',
        midCard: 'K',
        lowCard: '7',
      },
      {
        flop: 'Ts7h3s',
        suitClass: 'flush_draw',
        pairClass: 'unpaired',
        connClass: 'disconnected',
        highCard: 'T',
        midCard: '7',
        lowCard: '3',
      },
      {
        flop: 'QhJd9s',
        suitClass: 'rainbow',
        pairClass: 'unpaired',
        connClass: 'connected',
        highCard: 'Q',
        midCard: 'J',
        lowCard: '9',
      },
    ]) {
      gtoSeed.db
        .insert(gtoFlopReports)
        .values({
          gametype: 'Cash6mGeneral_6mNL50R50',
          depth: '100',
          preflopActions: 'F-F-F-R2.5-F-C',
          ...rep,
          subset25: 1,
          subset49: 1,
          subset85: 1,
          oopEq: 44.5,
          ipEq: 55.5,
          oopEv: 2.1,
          ipEv: 3.4,
          potBb: 5.5,
          actionFreqsJson: JSON.stringify({ X: 0.45, B33: 0.35, B75: 0.15, B125: 0.05 }),
        })
        .run()
    }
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
  const server = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    maxRequestBodySize: 16 * 1024 * 1024,
    fetch(request) {
      return app.fetch(request)
    },
  })

  const baseUrl = `http://127.0.0.1:${server.port}`

  for (const demo of DEMO_BATCHES.slice(0, 2)) {
    await fetch(`${baseUrl}/hand-history/upload/`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(demo),
    })
  }
  const sessRes = await fetch(`${baseUrl}/poker/practice/sessions/`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: 'Acceptance Seed Session',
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
  })
  const sess = (await sessRes.json()) as { id: string }
  const practiceWrite = practiceHandWrite({ sessionId: sess.id, holeCards: 'AhAd', board: 'AsKd7c', gtoScore: 98, freqDiffPct: 2 })
  const seededHand = await fetch(`${baseUrl}/poker/practice/practice-hands/`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(practiceWrite),
  })
  if (!seededHand.ok) throw new Error(`Practice hand fixture failed (${seededHand.status})`)
  const practiceHand = { ...await seededHand.json() as { id: number }, sessionId: sess.id }
  await fetch(`${baseUrl}/solutions/saved-spots/`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: 'CO vs BB Seed Spot',
      gametype: 'Cash6mGeneral_6mNL25R25',
      depth: '30',
      urlQuery: 'board=Ts7h3s',
      configJson: JSON.stringify({ gametype: 'Cash6mGeneral_6mNL25R25', depth: '30', board: 'Ts7h3s' }),
      starred: true,
    }),
  })
  await fetch(`${baseUrl}/poker/saved-filters/`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      scope: 'analyze',
      name: 'Seeded SRP Filter',
      filterJson: JSON.stringify({ potTypes: ['SRP'] }),
    }),
  })

  return {
    baseUrl,
    app,
    practiceHand,
    denseStudySpot,
    cleanup: async () => {
      try {
        await server.stop(true)
      } catch {}
      try {
        storage.close()
      } catch {}
      Bun.gc(true)
      try {
        rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 })
      } catch {}
    },
  }
}
