import { describe, expect, test } from 'bun:test'
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { Database } from 'bun:sqlite'

import { cards } from '../app/data/public/poker.js'
import { createDrizzleStorageContext } from '../app/data/storage/index.ts'
import {
  CANONICAL_85_FLOPS,
  GAME_MODES_CATALOG,
  POSTFLOP_PROGRAMS,
  buildLibrary,
  buildPostflopSpotPayload,
  buildPreflopSpecsForMode,
  buildPreflopSpotPayload,
  classifyFlop,
  evaluatePostflopHand,
  selectCanonicalRiverCards,
  selectCanonicalTurnCards,
} from '../scripts/build-gto-db.ts'

describe('GTO Decision Database generator & coverage', () => {
  test('buildPreflopSpotPayload covers formations with clean probability normalization and 169 matrix cells', () => {
    const rfi = buildPreflopSpotPayload('Cash6mGeneral_6mNL50R50', 100, {
      preflopActions: '',
      historySpot: 0,
      actorPos: 'UTG',
      villainPos: 'BB',
      potType: 'RFI',
      potBb: 1.5,
      openThreshold: 0.61,
    })
    expect(rfi.street).toBe('preflop')
    expect(rfi.exactPrecomputed).toBe(true)
    expect(Object.keys(rfi.matrix)).toHaveLength(169)
    expect(rfi.combos.length).toBeGreaterThanOrEqual(32)
    expect(rfi.combos.length).toBeLessThanOrEqual(48)
    for (const cell of Object.values(rfi.matrix)) {
      const sum = Object.values(cell.probs).reduce((a, b) => a + b, 0)
      expect(sum).toBeCloseTo(1, 3)
    }

    const fiveBetCall = buildPreflopSpotPayload('Cash6mGeneral_6mNL50R50', 100, {
      preflopActions: 'F-F-R2.5-R7.5-F-F-R19-RAI',
      historySpot: 8,
      actorPos: 'CO',
      villainPos: 'BTN',
      potType: '5-Bet',
      potBb: 119,
      openThreshold: 0.80,
      facingBet: true,
      facingAllin: true,
    })
    expect(fiveBetCall.actions.map((a) => a.code)).toEqual(['F', 'C'])
    expect(fiveBetCall.matrix.AA!.probs.C).toBeGreaterThan(0.95)
    expect(fiveBetCall.matrix['72o']!.probs.F).toBeGreaterThan(0.98)
  })

  test('evaluatePostflopHand handles wheel straights, flushes, trips, and avoids false turn/river draws', () => {
    const wheel = evaluatePostflopHand(cards('As 2h') as [number, number], cards('3d 4c 5s') as number[])
    expect(wheel.madeCat).toBe('顺子')

    const riverNoDraw = evaluatePostflopHand(cards('As Ks') as [number, number], cards('Qs Js 4d 7c 2h') as number[])
    expect(riverNoDraw.drawCat).toBe('无听牌')

    // 4 spades on turn, hero holds no spades -> must NOT count as flush draw
    const noFlushHero = evaluatePostflopHand(cards('Ah Kd') as [number, number], cards('Qs Js 9s 2s') as number[])
    expect(noFlushHero.drawCat).not.toBe('同花听牌')

    const flopFlushDraw = evaluatePostflopHand(cards('As Ks') as [number, number], cards('Qs 7h 3s') as number[])
    expect(flopFlushDraw.drawCat).toBe('同花听牌')
  })

  test('buildPostflopSpotPayload generates clean flop, turn, and river spots with diverse combos', () => {
    const flopFacing = buildPostflopSpotPayload({
      gametype: 'Cash6mGeneral_6mNL25R25',
      stackBb: 30,
      preflopActions: 'F-F-R2.5-F-F-R7-C',
      flopActions: 'X-B33',
      board: 'Ts7h3s',
      street: 'flop',
      historySpot: 2,
      actorPos: 'BB',
      villainPos: 'CO',
      potType: '3bet',
      potBb: 19.3,
      oopRangeCutoff: 0.54,
      ipRangeCutoff: 0.58,
      isFacingBet: true,
      betFacingBb: 4.8,
      isOop: true,
    })
    expect(Object.keys(flopFacing.payload.matrix)).toHaveLength(169)
    expect(flopFacing.payload.combos.length).toBeGreaterThanOrEqual(24)
    expect(flopFacing.payload.combos.length).toBeLessThanOrEqual(48)
    // Raise code must be cleanly rounded (R14.4, not R14.399999999999999)
    expect(flopFacing.payload.actions[2]!.code).toBe('R14.4')

    const riverNode = buildPostflopSpotPayload({
      gametype: 'Cash6mGeneral_6mNL50R50',
      stackBb: 100,
      preflopActions: 'F-F-F-R2.5-F-C',
      flopActions: 'X-B33-C',
      turnActions: 'X-B75-C',
      riverActions: '',
      board: 'AsKd7c4h2s',
      street: 'river',
      historySpot: 6,
      actorPos: 'BB',
      villainPos: 'BTN',
      potType: 'SRP',
      potBb: 22.7,
      oopRangeCutoff: 0.54,
      ipRangeCutoff: 0.48,
      isFacingBet: false,
      isOop: true,
    })
    expect(riverNode.payload.street).toBe('river')
    expect(riverNode.payload.combos.every((c) => c.drawCategory === '无听牌')).toBe(true)
    for (const cell of Object.values(riverNode.payload.matrix)) {
      if (cell.reach > 0) {
        const sum = Object.values(cell.probs).reduce((a, b) => a + b, 0)
        expect(sum).toBeCloseTo(1, 3)
      }
    }
  })

  test('canonical turn & river selection avoids board collisions and keeps Ts7h3s2d out of precomputed DB', () => {
    expect(CANONICAL_85_FLOPS).toHaveLength(85)
    expect(classifyFlop('AsKd7c').suitClass).toBe('rainbow')
    expect(classifyFlop('AcKcQc').suitClass).toBe('monotone')

    for (const flop of CANONICAL_85_FLOPS.slice(0, 25)) {
      const flopSet = new Set([flop.slice(0, 2), flop.slice(2, 4), flop.slice(4, 6)])
      const turns = selectCanonicalTurnCards(flop, 8)
      expect(turns).toHaveLength(8)
      for (const tc of turns) {
        expect(flopSet.has(tc)).toBe(false)
      }
      if (flop === 'Ts7h3s') {
        expect(turns).toContain('Jc')
        expect(turns).not.toContain('2d')
      }
      const rivers = selectCanonicalRiverCards(flop + turns[0]!, 4)
      expect(rivers).toHaveLength(4)
      for (const rc of rivers) {
        expect(flopSet.has(rc)).toBe(false)
        expect(rc).not.toBe(turns[0])
      }
    }
  })

  test('buildLibrary compactPreview writes valid temp SQLite readable by DrizzleGtoLibraryRepository', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'rw-gto-compact-'))
    const gtoPath = join(dir, 'gto-preview.sqlite')
    const wbPath = join(dir, 'wb.sqlite')
    try {
      const summary = await buildLibrary({ outPath: gtoPath, compactPreview: true })
      expect(summary.ok).toBe(true)
      expect(summary.gameModes).toBe(GAME_MODES_CATALOG.length)
      expect(summary.nodes).toBeGreaterThan(800)
      expect(summary.flopReportRows).toBe(300)

      const ctx = createDrizzleStorageContext({
        workbenchDbPath: wbPath,
        gtoDbPath: gtoPath,
        readonlyGto: true,
        seedDefaults: false,
      })
      try {
        const modes = ctx.gto.listGameModes()
        expect(modes).toHaveLength(GAME_MODES_CATALOG.length)
        const totalModeNodes = modes.reduce((s, m) => s + m.nodeCount, 0)
        expect(totalModeNodes).toBe(summary.nodes)

        const turnSpot = ctx.gto.getSpotSolution({
          gametype: 'Cash6mGeneral_6mNL25R25',
          depth: '30',
          preflopActions: 'F-F-R2.5-F-F-R7-C',
          flopActions: 'X-B33-C',
          turnActions: '',
          board: 'AsKd7c4h',
          historySpot: 3,
        })
        expect(turnSpot).not.toBeNull()
        expect(turnSpot!.street).toBe('turn')

        const riverSpot = ctx.gto.getSpotSolution({
          gametype: 'Cash6mGeneral_6mNL50R50',
          depth: '100',
          preflopActions: 'F-F-F-R2.5-F-C',
          flopActions: 'X-B33-C',
          turnActions: 'X-B75-C',
          riverActions: '',
          board: 'AsKd7c4h2s',
          historySpot: 6,
        })
        expect(riverSpot).not.toBeNull()
        expect(riverSpot!.street).toBe('river')
      } finally {
        ctx.close()
        Bun.gc(true)
      }
    } finally {
      rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 })
    }
  }, 15000)

  test('expanded data/gto-library.sqlite (when present) stays under 1GB and serves multi-street trees & 85-flop reports', () => {
    const realGtoPath = join(import.meta.dir, '../data/gto-library.sqlite')
    if (!existsSync(realGtoPath)) return

    const stat = statSync(realGtoPath)
    const sizeMb = stat.size / (1024 * 1024)
    expect(sizeMb).toBeGreaterThan(80)
    expect(sizeMb).toBeLessThan(950)

    const dir = mkdtempSync(join(tmpdir(), 'rw-gto-real-check-'))
    const wbPath = join(dir, 'wb.sqlite')
    const ctx = createDrizzleStorageContext({
      workbenchDbPath: wbPath,
      gtoDbPath: realGtoPath,
      readonlyGto: true,
      seedDefaults: false,
    })
    try {
      const modes = ctx.gto.listGameModes()
      expect(modes.length).toBeGreaterThanOrEqual(16)
      for (const m of modes) {
        expect(m.nodeCount).toBeGreaterThan(0)
        expect(m.spotCount).toBeGreaterThan(0)
      }

      // 85-flop aggregated reports across primary formats
      for (const q of [
        { gametype: 'Cash6mGeneral_6mNL50R50', depth: '100', preflopActions: 'F-F-F-R2.5-F-C' },
        { gametype: 'Cash4mGeneral_4mNL50R50', depth: '100', preflopActions: 'F-R2.5-F-C' },
        { gametype: 'Cash6mGeneral_6mNL25R25', depth: '30', preflopActions: 'F-F-R2.5-F-F-R7-C' },
        { gametype: 'Mtt8mClassic_Ante40', depth: '40', preflopActions: 'F-F-F-F-F-R2.1-F-C' },
        { gametype: 'Spins3mGeneral_NoLimp', depth: '20', preflopActions: 'R2-F-C' },
      ]) {
        const rep = ctx.gto.listAggregatedReports({ ...q, subset: '85' })
        expect(rep.total).toBe(85)
      }

      // Deep Flop branches (Root, Check, vs B33, vs B75, vs B125, vs XR, vs Donk)
      for (const [flopAct, hs] of [
        ['', 0],
        ['X', 1],
        ['X-B33', 2],
        ['X-B75', 2],
        ['X-B125', 2],
        ['X-B33-R5.4', 3],
        ['B33', 1],
      ] as const) {
        const node = ctx.gto.getSpotSolution({
          gametype: 'Cash6mGeneral_6mNL50R50',
          depth: '100',
          preflopActions: 'F-F-F-R2.5-F-C',
          flopActions: flopAct,
          board: 'AsKd7c',
          historySpot: hs,
        })
        expect(node).not.toBeNull()
      }

      // Precomputed Turn & River branches (including flagship Ts7h3sJc -> 5d and AsKd7c4h -> 2s)
      const turnFlagship = ctx.gto.getSpotSolution({
        gametype: 'Cash6mGeneral_6mNL25R25',
        depth: '30',
        preflopActions: 'F-F-R2.5-F-F-R7-C',
        flopActions: 'X-B33-C',
        turnActions: '',
        board: 'Ts7h3sJc',
        historySpot: 3,
      })
      expect(turnFlagship?.street).toBe('turn')

      const turnBranch = ctx.gto.getSpotSolution({
        gametype: 'Cash6mGeneral_6mNL50R50',
        depth: '100',
        preflopActions: 'F-F-F-R2.5-F-C',
        flopActions: 'X-B75-C',
        turnActions: 'X-B75',
        board: 'AsKd7c4h',
        historySpot: 2,
      })
      expect(turnBranch?.street).toBe('turn')

      const riverBranch = ctx.gto.getSpotSolution({
        gametype: 'Cash6mGeneral_6mNL25R25',
        depth: '30',
        preflopActions: 'F-F-R2.5-F-F-R7-C',
        flopActions: 'X-B33-C',
        turnActions: 'X-B33-C',
        riverActions: 'X',
        board: 'Ts7h3sJc5d',
        historySpot: 1,
      })
      expect(riverBranch?.street).toBe('river')

      // Custom turn outside precomputed DB remains null so client Web Worker CFR fallback test passes
      const miss = ctx.gto.getSpotSolution({
        gametype: 'Cash6mGeneral_6mNL25R25',
        depth: '30',
        preflopActions: 'F-F-R2.5-F-F-R7-C',
        board: 'Ts7h3s2d',
        historySpot: 3,
      })
      expect(miss).toBeNull()
    } finally {
      ctx.close()
      Bun.gc(true)
      rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 })
    }
  })

  test('19-scenario catalog contract aligns 100% with offline-tier3 audits (0 illegal preflop nodes, 0 misaligned flop routes, Pot-Limit respected)', () => {
    const preCatPath = join(import.meta.dir, '../data/offline-tier3/corrected-preflop-catalog.json')
    const preAuditPath = join(import.meta.dir, '../data/offline-tier3/corrected-preflop-audit.json')
    const flopCatPath = join(import.meta.dir, '../data/offline-tier3/corrected-flop-catalog-v2.json')
    const realGtoPath = join(import.meta.dir, '../data/gto-library.sqlite')

    const preCat = JSON.parse(readFileSync(preCatPath, 'utf8'))
    const preAudit = JSON.parse(readFileSync(preAuditPath, 'utf8'))
    const flopCat = JSON.parse(readFileSync(flopCatPath, 'utf8'))

    const refPreMap = new Map<string, string>(preCat.spots.map((s: any) => [s.spotKey, s.actorPos]))
    const historicalIllegalOnlyKeys = new Set<string>(
      preAudit.legacyLineage
        .filter((x: any) => x.newKey === null && !refPreMap.has(String(x.oldKey)))
        .map((x: any) => String(x.oldKey)),
    )
    const historicalIllegalSpotActors = new Set<string>(
      preAudit.legacyLineage
        .filter((x: any) => x.newKey === null)
        .map((x: any) => `${x.oldKey}@${x.oldActorPos}`),
    )
    expect(historicalIllegalSpotActors.size).toBe(410)

    // Verify PLO preflop & postflop Pot-Limit caps
    const ploMode = GAME_MODES_CATALOG.find((m) => m.id === 'PLO4Cash6m500zSimpleAI')!
    const plo100Specs = buildPreflopSpecsForMode(ploMode, 100, false)
    expect(plo100Specs.some((s) => s.preflopActions.includes('R3.5'))).toBe(false)
    expect(plo100Specs.some((s) => s.preflopActions.includes('RAI'))).toBe(false)
    const ploRfi = buildPreflopSpotPayload('PLO4Cash6m500zSimpleAI', 100, plo100Specs[0]!)
    expect(ploRfi.actions.some((a) => a.code === 'RAI')).toBe(false)
    const ploLimpBb = plo100Specs.find((s) => s.preflopActions === 'F-F-F-F-C')!
    const ploLimpPayload = buildPreflopSpotPayload('PLO4Cash6m500zSimpleAI', 100, ploLimpBb)
    expect(ploLimpPayload.actions[0]?.code).toBe('X') // BB checks option, never folds

    const ploFlopRoot = buildPostflopSpotPayload({
      gametype: 'PLO4Cash6m500zSimpleAI',
      stackBb: 100,
      preflopActions: 'F-F-F-R2.5-F-C',
      flopActions: '',
      board: 'AsKd7c',
      street: 'flop',
      historySpot: 0,
      actorPos: 'BB',
      villainPos: 'BTN',
      potType: 'SRP',
      potBb: 5.5,
      oopRangeCutoff: 0.44,
      ipRangeCutoff: 0.36,
      isFacingBet: false,
      isOop: true,
    })
    expect(ploFlopRoot.payload.actions.map((a) => a.code)).toEqual(['X', 'B33', 'B75', 'B100'])

    expect(POSTFLOP_PROGRAMS).toHaveLength(40)

    if (!existsSync(realGtoPath)) return
    const db = new Database(realGtoPath, { readonly: true })
    try {
      const dbPreflop = db
        .query<{ spotKey: string; actorPos: string }, []>(
          "SELECT spot_key AS spotKey, actor_pos AS actorPos FROM gto_nodes WHERE street = 'preflop'",
        )
        .all()
      expect(dbPreflop).toHaveLength(preCat.spots.length) // 1,639 exact preflop spots
      for (const row of dbPreflop) {
        expect(historicalIllegalOnlyKeys.has(row.spotKey)).toBe(false)
        expect(historicalIllegalSpotActors.has(`${row.spotKey}@${row.actorPos}`)).toBe(false)
        expect(refPreMap.get(row.spotKey)).toBe(row.actorPos)
      }

      const dbFlopRoots = db
        .query<{ spotKey: string; actorPos: string; potBb: number }, []>(
          "SELECT spot_key AS spotKey, actor_pos AS actorPos, pot_bb AS potBb FROM gto_nodes WHERE street = 'flop' AND history_spot = 0 AND flop_actions = '' AND turn_actions = '' AND river_actions = ''",
        )
        .all()
      expect(dbFlopRoots).toHaveLength(flopCat.spots.length) // 3,400 exact flop roots
      const refFlopMap = new Map<string, { actorPos: string; potBb: number }>(
        flopCat.spots.map((s: any) => [s.spotKey, { actorPos: s.actorPos, potBb: s.publicPotBb }]),
      )
      for (const row of dbFlopRoots) {
        const expected = refFlopMap.get(row.spotKey)
        expect(expected).toBeDefined()
        expect(row.actorPos).toBe(expected!.actorPos)
        expect(row.potBb).toBeCloseTo(expected!.potBb, 4)
      }
    } finally {
      db.close()
    }
  })
})
