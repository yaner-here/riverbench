import { afterEach, describe, expect, test } from 'bun:test'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, relative, resolve } from 'node:path'

import { openGtoLibrarySqlite } from '../../app/data/storage/drizzle/connection.ts'
import { DrizzleGtoLibraryRepository } from '../../app/data/storage/drizzle/gto-library-repo.ts'
import { parseProfiles } from '../../scripts/gto/batch-validation.ts'
import { legalPostflopLegacyLabel } from '../../scripts/gto/legacy-actions.ts'
import { convertNativeSolveToSpotPayload } from '../../scripts/gto/convert-native-output.ts'
import { projectMultiStreetRanges } from '../../scripts/gto/posterior.ts'
import {
  PROFILE_SPECS_LIST,
  buildPublicBettingTree,
  createInitialForcedSeats,
  emitProfileGtoModel,
  emitProfileReplayTrace,
  getProfileSpec,
} from '../../app/data/gto/profile-specs.ts'
import { overlayNativeGtoResults, type ResultsManifest } from '../../scripts/overlay-native-gto.ts'

const sha256 = (bytes: string | Buffer) => createHash('sha256').update(bytes).digest('hex')
const repoRoot = resolve(import.meta.dir, '../..')
const nativeDir = join(repoRoot, 'native/gto')
const toolsDir = join(repoRoot, 'scripts/gto')
const batchTool = join(toolsDir, 'batch.ts')
const auditTool = join(toolsDir, 'audit.ts')
const posteriorTool = join(toolsDir, 'posterior.ts')
const preflopCatalogTool = join(toolsDir, 'solve-preflop-catalog.ts')

function ensureNativeSolver(): string {
  if (process.env.RIVER_GTO_BIN && existsSync(process.env.RIVER_GTO_BIN)) {
    return process.env.RIVER_GTO_BIN
  }
  const buildDir = join(repoRoot, 'tmp', 'build-gto')
  const exe = join(buildDir, process.platform === 'win32' ? 'river-gto.exe' : 'river-gto')
  if (!existsSync(join(buildDir, 'CMakeCache.txt'))) {
    const cfg = Bun.spawnSync(['cmake', '-S', nativeDir, '-B', buildDir, '-G', 'Ninja', '-DCMAKE_BUILD_TYPE=Release'])
    if (cfg.exitCode !== 0) throw new Error(cfg.stderr.toString())
  }
  const bld = Bun.spawnSync(['cmake', '--build', buildDir])
  if (bld.exitCode !== 0) throw new Error(bld.stderr.toString())
  return exe
}

test('the default preflop entry point generates base decisions and the four expanded lines together', () => {
  const out = mkdtempSync(join(tmpdir(), 'rw-preflop-catalog-'))
  tempRoots.push(out)
  const profile = 'Cash6mGeneral_6mNL25R25'
  const result = Bun.spawnSync([process.execPath, preflopCatalogTool, '--bin', ensureNativeSolver(),
    '--out', out, '--profile', profile, '--depth', '20', '--dry-run'])
  if (result.exitCode !== 0) throw new Error(result.stderr.toString())
  const catalog = JSON.parse(readFileSync(join(out, 'preflop-catalog.json'), 'utf8')) as {
    spots: { spotKey: string; features: string[]; base: boolean; tokens: string[] }[]
  }
  const group = catalog.spots
  const keys = new Set(group.map(spot => spot.spotKey))
  expect(keys.size).toBe(289)
  expect(group.filter(spot => spot.base)).toHaveLength(48)
  for (const [line, feature] of [
    ['F-F-R2.5-C-C', 'multiway_call'],
    ['F-F-F-R2.5-C-R10-F', 'squeeze'],
    ['F-F-F-F-R2.5-R7.5-R19', 'four_bet'],
    ['F-F-F-F-R2.5-R7.5-RAI', 'all_in_response'],
  ]) {
    expect(group.find(spot => spot.spotKey === `${profile}|20|${line}|${line.split('-').length}|`)?.features).toContain(feature)
  }
  for (const spot of group) {
    for (let length = 0; length < spot.tokens.length; length++) {
      expect(keys.has(`${profile}|20|${spot.tokens.slice(0, length).join('-')}|${length}|`)).toBe(true)
    }
  }
  expect(existsSync(join(out, '.work', profile + '__d20', 'solver.gto'))).toBe(true)
  expect(existsSync(join(out, 'manifest.json'))).toBe(false)
}, 120_000)

test('the generated sampled catalog imports into a clean strategy library with its evidence', () => {
  const root = mkdtempSync(join(tmpdir(), 'rw-preflop-solve-'))
  tempRoots.push(root)
  const out = join(root, 'out')
  const bin = ensureNativeSolver()
  const profile = 'CashHuGeneral_HuNL100R100'
  const result = Bun.spawnSync([process.execPath, preflopCatalogTool, '--bin', bin, '--out', out, '--profile', profile, '--depth', '50'])
  if (result.exitCode !== 0) throw new Error(result.stderr.toString())
  const manifest = JSON.parse(readFileSync(join(out, 'manifest.json'), 'utf8')) as ResultsManifest
  expect(manifest.totalSpots).toBe(9)
  expect(manifest.totalFlopReports).toBe(0)
  const dbPath = join(root, 'gto.sqlite')
  openGtoLibrarySqlite(dbPath, { readonly: false }).sqlite.close()
  const overlay = overlayNativeGtoResults({ dbPath, resultsDirs: [out], verifyChecksums: true, vacuum: false })
  expect(overlay.totalNodes).toBe(9)
  const library = openGtoLibrarySqlite(dbPath, { readonly: true })
  try {
    const repo = new DrizzleGtoLibraryRepository(library.db)
    const lookup = repo.getSpotSolution({ gametype: profile, depth: '50', preflopActions: '', historySpot: 0 })
    expect(lookup?.solverSource).toBe('sampled_mccfr')
    expect(lookup?.sampleEvidence?.sampledBrEvaluation).toBe('holdout')
    expect(lookup?.actions.reduce((sum, action) => sum + action.totalFreq, 0)).toBeCloseTo(1, 7)
  } finally {
    library.sqlite.close()
  }
}, 120_000)

const tempRoots: string[] = []
afterEach(() => {
  for (const r of tempRoots.splice(0)) {
    for (let attempt = 0; attempt < 10; attempt++) {
      try {
        rmSync(r, { recursive: true, force: true })
        break
      } catch {
        Bun.sleepSync(40)
      }
    }
  }
})

describe('19-profile specs, structured tree generator, and compact batch certification', () => {
  test('all 19 profile specs match native --profiles, carry explicit rake/ante/straddle/cEV/ICM/PKO rules, and cover all 65 depths', () => {
    const solver = ensureNativeSolver()
    const proc = Bun.spawnSync([solver, '--profiles'])
    expect(proc.exitCode).toBe(0)
    const nativeProfiles = parseProfiles(proc.stdout.toString())
    expect(PROFILE_SPECS_LIST).toHaveLength(19)
    expect(nativeProfiles.size).toBe(19)

    let totalDepths = 0
    for (const spec of PROFILE_SPECS_LIST) {
      const nat = nativeProfiles.get(spec.id)
      expect(nat).toBeDefined()
      expect(spec.variant).toBe(nat!.variant as typeof spec.variant)
      expect(spec.seats.length).toBe(nat!.seats)
      expect(new Set(spec.depthsBb)).toEqual(nat!.depths)
      totalDepths += spec.depthsBb.length

      if (spec.format === 'cash') {
        expect(spec.rake).not.toBeNull()
        expect(spec.rake!.fraction).toBeGreaterThan(0)
        expect(spec.rake!.capBb).toBeGreaterThan(0)
        expect(spec.defaultUtility).toBe('chip_ev')
        expect(spec.tournament).toBeNull()
      } else {
        expect(spec.rake).toBeNull()
        expect(spec.tournament).not.toBeNull()
        expect(spec.tournament!.prizes.length).toBeGreaterThan(0)
        if (spec.tableRule === 'pko') {
          expect(spec.defaultUtility).toBe('chip_ev_pko')
          expect(spec.tournament!.bounties?.startingBounties).toHaveLength(spec.seats.length)
        } else if (spec.format === 'tournament') {
          expect(spec.defaultUtility).toBe('chip_ev')
        } else {
          expect(spec.defaultUtility).toBe('icm')
        }
      }
      if (spec.tableRule === 'straddle_ante') {
        expect(spec.straddle).toEqual({ seatPos: 'UTG', seatIndex: 0, amountBb: 2.0 })
        expect(spec.ante.totalBb).toBe(0.5)
      }
    }
    expect(totalDepths).toBe(65)
  })

  test('buildPublicBettingTree distinguishes OOP vs IP bets, bet vs raise sizes, maxRaises, and Pot-Limit caps', () => {
    // 1. Simple Cash flop: OOP has oopBets=[] (must check), IP has 33% & 75% c-bets, maxRaises=2
    const simpleSpec = getProfileSpec('Cash6mSimple_6mNL50R50')
    const flopSeats = simpleSpec.seats.map((_, idx) => ({
      stack: idx === 3 || idx === 5 ? 9750 : 10000,
      committed: idx === 3 || idx === 5 ? 250 : idx === 4 ? 50 : 0,
      streetCommitted: 0,
      deadCommitted: 0,
      folded: idx !== 3 && idx !== 5,
      lastActedBet: null,
    }))
    const simpleFlop = buildPublicBettingTree({
      profileId: 'Cash6mSimple_6mNL50R50',
      depthBb: 100,
      startingStreet: 1,
      singleStreetOnly: true,
      initialSeats: flopSeats,
      firstToAct: 5, // BB (OOP)
    })
    const root = simpleFlop[0]!
    expect(root.actorPos).toBe('BB')
    expect(root.isInPosition).toBe(false)
    expect(root.actions.map((a) => a.label)).toEqual(['check']) // No OOP donk bet!

    const ipNode = simpleFlop[root.actions[0]!.childId]!
    expect(ipNode.actorPos).toBe('BTN')
    expect(ipNode.isInPosition).toBe(true)
    expect(ipNode.actions.map((a) => a.kind)).toEqual(['check', 'bet', 'bet'])

    const oopVsBet = simpleFlop[ipNode.actions[1]!.childId]!
    expect(oopVsBet.actions.map((a) => a.kind)).toEqual(['fold', 'call', 'raise', 'raise'])

    // Verify maxRaises=2 stops 4-betting on the flop (Bet -> Raise #1 -> Re-raise #2 -> Fold/Call only)
    const ipVsXr = simpleFlop[oopVsBet.actions[2]!.childId]!
    expect(ipVsXr.usedRaises).toBe(1)
    const oopVs3Bet = simpleFlop[ipVsXr.actions[2]!.childId]!
    expect(oopVs3Bet.usedRaises).toBe(2)
    expect(oopVs3Bet.actions.map((a) => a.kind)).toEqual(['fold', 'call'])

    // 2. PLO4 SingleSize flop: max bet is 75% pot (<= 100% Pot-Limit), raise is 100% pot
    const ploSpec = getProfileSpec('PLO4Cash6m500zSimpleAI')
    const ploSeats = ploSpec.seats.map((_, idx) => ({
      stack: idx === 3 || idx === 5 ? 9750 : 10000,
      committed: idx === 3 || idx === 5 ? 250 : idx === 4 ? 50 : 0,
      streetCommitted: 0,
      deadCommitted: 0,
      folded: idx !== 3 && idx !== 5,
      lastActedBet: null,
    }))
    const ploFlop = buildPublicBettingTree({
      profileId: 'PLO4Cash6m500zSimpleAI',
      depthBb: 100,
      startingStreet: 1,
      singleStreetOnly: true,
      initialSeats: ploSeats,
      firstToAct: 5,
    })
    expect(ploFlop[0]!.actions.every((a) => a.targetChips <= ploFlop[0]!.potChips)).toBe(true)
    expect(legalPostflopLegacyLabel('raise:181', 'B33', 550, 0, 9750, 100)).toBe(true)
  })

  test('batch.ts and audit.ts certify compact Flop/Turn/River jobs (with river-gto-v2, DCFR, ICM/PKO, and replay proof)', () => {
    const solver = ensureNativeSolver()
    const root = mkdtempSync(join(tmpdir(), 'river-gto-compact-batch-'))
    tempRoots.push(root)

    const writeRef = (rel: string, content: string) => {
      const abs = join(root, rel)
      mkdirSync(dirname(abs), { recursive: true })
      writeFileSync(abs, content)
      return { path: relative(root, abs).replaceAll('\\', '/'), sha256: sha256(content) }
    }

    // Spot 1: Cash6mStraddleAnte_6mNL100 flop root certified via compact + native public replay
    const straddleSpec = getProfileSpec('Cash6mStraddleAnte_6mNL100')
    const chipsPerBb = 100
    const streetOverrides = {
      1: { bets: [{ kind: 'pot' as const, fraction: 0.75 }], raises: [{ kind: 'allin' as const }], maxRaises: 1 },
      2: { bets: [{ kind: 'allin' as const }], raises: [], maxRaises: 0 },
      3: { bets: [{ kind: 'allin' as const }], raises: [], maxRaises: 0 },
    }
    const startModelStr = emitProfileGtoModel({
      profileId: straddleSpec.id,
      depthBb: 100,
      chipsPerBb,
      iterations: 20,
      threads: 2,
      algorithm: 'dcfr',
      deck: ['As', 'Kd', '7c', '8s', '9c', 'Td', 'Jc', '6h'],
      streetOverrides,
    })
    const traceStr = emitProfileReplayTrace({
      profileId: straddleSpec.id,
      chipsPerBb,
      actions: [
        { seatPos: 'HJ', action: 'fold' },
        { seatPos: 'CO', action: 'fold' },
        { seatPos: 'BTN', action: 'raise:400' },
        { seatPos: 'SB', action: 'fold' },
        { seatPos: 'BB', action: 'call' },
        { seatPos: 'UTG', action: 'fold' },
      ],
      target: { kind: 'flop', cards: ['As', 'Kd', '7c'] },
    })

    // Seat 3 (BTN) and Seat 5 (BB) reach flop AsKd7c with pot = 1100 chips (11bb).
    const forced = createInitialForcedSeats(straddleSpec, 100, chipsPerBb)
    const flopSeats = forced.seats.map((s, idx) => {
      if (idx === 3) {
        return {
          stack: 10000 - 400,
          committed: 400,
          streetCommitted: 0,
          deadCommitted: 0,
          folded: false,
          lastActedBet: null,
          hands: [{ cards: ['Ah', 'Qh'], weight: 1 }, { cards: ['Ks', 'Kh'], weight: 1 }],
        }
      }
      if (idx === 5) {
        return {
          stack: 10000 - 50 - 400,
          committed: 400,
          streetCommitted: 0,
          deadCommitted: 50,
          folded: false,
          lastActedBet: null,
          hands: [{ cards: ['Ac', 'Qc'], weight: 1 }, { cards: ['Qs', 'Qd'], weight: 1 }],
        }
      }
      return {
        ...s,
        streetCommitted: 0,
        folded: true,
        lastActedBet: null,
        hands: [],
      }
    })

    const finalFlopStr = emitProfileGtoModel({
      profileId: straddleSpec.id,
      depthBb: 100,
      chipsPerBb,
      iterations: 80,
      threads: 4,
      algorithm: 'dcfr',
      board: ['As', 'Kd', '7c'],
      deck: ['As', 'Kd', '7c', '8s', '9c', 'Td', 'Jc', '6h'],
      seats: flopSeats,
      firstToAct: 5,
      currentBet: 0,
      lastFullRaise: 100,
      streetOverrides,
    })

    // Spot 2: Mtt8mPko_Pko40 river spot certified via compact PKO backend
    const pkoSpec = getProfileSpec('Mtt8mPko_Pko40')
    const pkoSeats = pkoSpec.seats.map((_, idx) => {
      if (idx === 5) {
        return {
          stack: 1200,
          committed: 2800,
          streetCommitted: 0,
          deadCommitted: 0,
          folded: false,
          lastActedBet: null,
          hands: [{ cards: ['Ah', 'Qh'], weight: 1 }, { cards: ['Jc', 'Jd'], weight: 1 }],
        }
      }
      if (idx === 7) {
        return {
          stack: 1100,
          committed: 2800,
          streetCommitted: 0,
          deadCommitted: 100,
          folded: false,
          lastActedBet: null,
          hands: [{ cards: ['Ac', 'Qc'], weight: 1 }, { cards: ['Qs', 'Qd'], weight: 1 }],
        }
      }
      return {
        stack: idx === 6 ? 3950 : 4000,
        committed: idx === 6 ? 50 : 0,
        streetCommitted: 0,
        deadCommitted: 0,
        folded: true,
        lastActedBet: null,
        hands: [],
      }
    })
    const pkoRiverStr = emitProfileGtoModel({
      profileId: pkoSpec.id,
      depthBb: 40,
      chipsPerBb,
      utility: 'pko',
      iterations: 300,
      threads: 2,
      algorithm: 'dcfr',
      board: ['As', 'Kd', '7c', '4h', '2s'],
      seats: pkoSeats,
      firstToAct: 7,
      currentBet: 0,
      lastFullRaise: 100,
    })

    const spot1Key = 'Cash6mStraddleAnte_6mNL100|100|F-F-R4-F-C-F|0|AsKd7c|||'
    const spot2Key = 'Mtt8mPko_Pko40|40|F-F-F-F-F-R2.1-F-C|4|AsKd7c4h2s|X-X|X-X|'

    const catalogObj = {
      schema: 'river-gto-catalog/v1',
      spots: [
        {
          spotKey: spot1Key,
          profile: straddleSpec.id,
          depth: 100,
          actorPos: 'BB',
          seatPositions: [...straddleSpec.seats],
          livePositions: ['BTN', 'BB'],
          startingStacksBb: [100, 100, 100, 100, 100, 100],
          publicPotBb: 11,
        },
        {
          spotKey: spot2Key,
          profile: pkoSpec.id,
          depth: 40,
          actorPos: 'BB',
        },
      ],
    }
    const catalogRef = { ...writeRef('catalog.json', `${JSON.stringify(catalogObj)}\n`), reference: 'compact test catalog' }
    const startRef = { ...writeRef('models/straddle-start.gto', startModelStr), reference: 'straddle start' }
    const traceRef = { ...writeRef('traces/straddle-flop.trace', traceStr), reference: 'straddle trace' }
    const model1Ref = writeRef('models/straddle-flop.gto', finalFlopStr)
    const model2Ref = writeRef('models/pko-river.gto', pkoRiverStr)

    const source1Ref = {
      ...writeRef(
        'sources/s1.json',
        `${JSON.stringify({
          schema: 'river-gto-source/v1',
          kind: 'self_generated',
          reference: 'straddle flop compact source',
          spotKey: spot1Key,
          profile: straddleSpec.id,
          depth: 100,
          actorPos: 'BB',
          actorSeat: 5,
          modelSha256: model1Ref.sha256,
          replay: {
            startModel: { ...startRef, path: `../${startRef.path}` },
            trace: { ...traceRef, path: `../${traceRef.path}` },
          },
        })}\n`,
      ),
      reference: 'straddle flop compact source',
    }
    const source2Ref = {
      ...writeRef(
        'sources/s2.json',
        `${JSON.stringify({
          schema: 'river-gto-source/v1',
          kind: 'self_generated',
          reference: 'pko river compact source',
          spotKey: spot2Key,
          profile: pkoSpec.id,
          depth: 40,
          actorPos: 'BB',
          actorSeat: 7,
          modelSha256: model2Ref.sha256,
        })}\n`,
      ),
      reference: 'pko river compact source',
    }

    const manifest = {
      schema: 'river-gto-batch/v1',
      catalog: catalogRef,
      jobs: [
        {
          spotKey: spot1Key,
          profile: straddleSpec.id,
          depth: 100,
          actorPos: 'BB',
          actorSeat: 5,
          backend: 'compact',
          model: model1Ref,
          source: source1Ref,
          threshold: { nashConv: 10.0, units: 'chips' },
        },
        {
          spotKey: spot2Key,
          profile: pkoSpec.id,
          depth: 40,
          actorPos: 'BB',
          actorSeat: 7,
          backend: 'compact',
          model: model2Ref,
          source: source2Ref,
          threshold: { nashConv: 0.05, units: 'prize_units' },
        },
      ],
    }
    const manifestRef = writeRef('batch.json', `${JSON.stringify(manifest)}\n`)
    const outStore = join(root, 'evidence-store')

    const runBatch = Bun.spawnSync([
      process.execPath,
      batchTool,
      '--manifest',
      join(root, manifestRef.path),
      '--solver',
      solver,
      '--output',
      outStore,
      '--jobs',
      '2',
      '--require-complete',
      '--require-replay',
    ])
    expect(runBatch.exitCode, `${runBatch.stdout.toString()}\n${runBatch.stderr.toString()}`).toBe(0)
    const summary = JSON.parse(runBatch.stdout.toString())
    expect(summary.counts).toEqual({ catalog: 2, planned: 2, accepted: 2, reused: 0, failed: 0, uncovered: 0 })

    // Independent offline audit verifies both compact receipts and replay evidence without rerunning binary
    const auditOut = join(root, 'audit.json')
    const runAudit = Bun.spawnSync([
      process.execPath,
      auditTool,
      '--catalog',
      join(root, catalogRef.path),
      '--evidence',
      outStore,
      '--output',
      auditOut,
      '--require-complete',
      '--require-replay',
    ])
    expect(runAudit.exitCode, `${runAudit.stdout.toString()}\n${runAudit.stderr.toString()}`).toBe(0)
    const auditReport = JSON.parse(readFileSync(auditOut, 'utf8'))
    expect(auditReport.counts).toMatchObject({ catalog: 2, covered: 2, uncovered: 0, invalidReceipts: 0 })
  }, 30_000)

  test('supports compact_trunk flop trees, PLO4 compact certification, sampled preflop -> multi-street posterior, v2 replay, and SQLite packing', () => {
    const solver = ensureNativeSolver()
    const root = mkdtempSync(join(tmpdir(), 'river-gto-full-pipeline-'))
    tempRoots.push(root)

    // 1. Verify compact_trunk shrinks Cash6mResearch_6mNL500R500 Flop 3-street public tree dramatically
    const researchSpec = getProfileSpec('Cash6mResearch_6mNL500R500')
    const resFlopSeats = researchSpec.seats.map((_, idx) => ({
      stack: idx === 3 || idx === 5 ? 9750 : 10000,
      committed: idx === 3 || idx === 5 ? 250 : idx === 4 ? 50 : 0,
      streetCommitted: 0,
      deadCommitted: 0,
      folded: idx !== 3 && idx !== 5,
      lastActedBet: null,
    }))
    const fullResearchTree = buildPublicBettingTree({
      profileId: researchSpec.id,
      depthBb: 100,
      startingStreet: 1,
      initialSeats: resFlopSeats,
      firstToAct: 5,
      maxNodes: 100_000,
    })
    const trunkResearchTree = buildPublicBettingTree({
      profileId: researchSpec.id,
      depthBb: 100,
      startingStreet: 1,
      continuationMode: 'compact_trunk',
      initialSeats: resFlopSeats,
      firstToAct: 5,
      maxNodes: 100_000,
    })
    expect(trunkResearchTree.length).toBeLessThan(fullResearchTree.length / 6)
    // Root flop actions remain 100% identical between full and compact_trunk
    expect(trunkResearchTree[0]!.actions.map((a) => a.label)).toEqual(fullResearchTree[0]!.actions.map((a) => a.label))

    const writeRef = (rel: string, content: string) => {
      const abs = join(root, rel)
      mkdirSync(dirname(abs), { recursive: true })
      writeFileSync(abs, content)
      return { path: relative(root, abs).replaceAll('\\', '/'), sha256: sha256(content) }
    }

    // 2. Certify a sampled canonical HU preflop job + PLO4 compact river job + Turn v2 replay job in batch.ts & audit.ts
    const huSpec = getProfileSpec('CashHuGeneral_HuNL100R100')
    const huForced = createInitialForcedSeats(huSpec, 100, 100)
    const huPreflopHands = [
      { cards: ['As', 'Ah'], weight: 1 },
      { cards: ['Ad', 'Ac'], weight: 1 },
      { cards: ['Ks', 'Qs'], weight: 1 },
      { cards: ['Kh', 'Qh'], weight: 1 },
      { cards: ['Kd', 'Qd'], weight: 1 },
      { cards: ['Kc', 'Qc'], weight: 1 },
    ]
    const huPreflopModel = emitProfileGtoModel({
      profileId: huSpec.id,
      depthBb: 100,
      chipsPerBb: 100,
      iterations: 120,
      threads: 2,
      algorithm: 'cfr_plus',
      deck: ['2c', '3d', '7h', '8s', '9c', 'Td', 'Jc', '6h'],
      seats: huForced.seats.map((s) => ({ ...s, hands: huPreflopHands })),
      streetOverrides: {
        0: { maxRaises: 1, raises: [{ kind: 'bb', bb: 2.5 }] },
        1: { maxRaises: 0, bets: [] },
        2: { maxRaises: 0, bets: [] },
        3: { maxRaises: 0, bets: [] },
      },
    })

    // PLO4 compact river spot
    const plo4Spec = getProfileSpec('PLO4Cash6m500zSimpleAI')
    const plo4Seats = plo4Spec.seats.map((_, idx) => {
      if (idx === 3) {
        return {
          stack: 9750,
          committed: 250,
          streetCommitted: 0,
          deadCommitted: 0,
          folded: false,
          lastActedBet: null,
          hands: [{ cards: ['As', 'Ks', 'Qd', 'Jd'], weight: 1 }, { cards: ['9c', '8c', '7d', '6d'], weight: 1 }],
        }
      }
      if (idx === 5) {
        return {
          stack: 9750,
          committed: 250,
          streetCommitted: 0,
          deadCommitted: 0,
          folded: false,
          lastActedBet: null,
          hands: [{ cards: ['Ah', 'Kh', 'Qc', 'Jc'], weight: 1 }, { cards: ['Tc', 'Td', '9h', '8h'], weight: 1 }],
        }
      }
      return {
        stack: idx === 4 ? 9950 : 10000,
        committed: idx === 4 ? 50 : 0,
        streetCommitted: 0,
        deadCommitted: 0,
        folded: true,
        lastActedBet: null,
        hands: [],
      }
    })
    const plo4RiverModel = emitProfileGtoModel({
      profileId: plo4Spec.id,
      depthBb: 100,
      chipsPerBb: 100,
      iterations: 60,
      threads: 2,
      algorithm: 'dcfr',
      board: ['2s', '3s', '7h', '8c', 'Kd'],
      seats: plo4Seats,
      firstToAct: 5,
      currentBet: 0,
      lastFullRaise: 100,
    })

    // Turn spot certified with v2 multi-street replay
    const turnSpotOverrides = {
      0: { maxRaises: 1, raises: [{ kind: 'bb' as const, bb: 2.5 }] },
      1: { maxRaises: 1, bets: [{ kind: 'pot' as const, fraction: 0.33 }], raises: [] },
      2: { maxRaises: 1, bets: [{ kind: 'pot' as const, fraction: 0.75 }], raises: [{ kind: 'allin' as const }] },
      3: { maxRaises: 0, bets: [{ kind: 'allin' as const }], raises: [] },
    }
    const huStartModel = emitProfileGtoModel({
      profileId: huSpec.id,
      depthBb: 100,
      chipsPerBb: 100,
      iterations: 20,
      threads: 2,
      deck: ['2c', '3d', '7h', '4s', '8s', '9c', 'Td', 'Jc'],
      streetOverrides: turnSpotOverrides,
    })
    const huTurnTraceV2 = emitProfileReplayTrace({
      profileId: huSpec.id,
      chipsPerBb: 100,
      steps: [
        { kind: 'act', seatPos: 'BTN', action: 'raise:250' },
        { kind: 'act', seatPos: 'BB', action: 'call' },
        { kind: 'flop', cards: ['2c', '3d', '7h'] },
        { kind: 'act', seatPos: 'BB', action: 'check' },
        { kind: 'act', seatPos: 'BTN', action: 'raise:165' },
        { kind: 'act', seatPos: 'BB', action: 'call' },
        { kind: 'turn', card: '4s' },
      ],
      stop: { street: 'turn', expectedActorPos: 'BB' },
    })
    const huTurnFinalModel = emitProfileGtoModel({
      profileId: huSpec.id,
      depthBb: 100,
      chipsPerBb: 100,
      iterations: 60,
      threads: 2,
      algorithm: 'dcfr',
      board: ['2c', '3d', '7h', '4s'],
      deck: ['2c', '3d', '7h', '4s', '8s', '9c', 'Td', 'Jc'],
      seats: [
        {
          stack: 10000 - 415,
          committed: 415,
          streetCommitted: 0,
          deadCommitted: 0,
          folded: false,
          lastActedBet: null,
          hands: [{ cards: ['As', 'Ah'], weight: 1 }, { cards: ['Ks', 'Qs'], weight: 1 }],
        },
        {
          stack: 10000 - 415,
          committed: 415,
          streetCommitted: 0,
          deadCommitted: 0,
          folded: false,
          lastActedBet: null,
          hands: [{ cards: ['Ad', 'Ac'], weight: 1 }, { cards: ['Kh', 'Qh'], weight: 1 }],
        },
      ],
      firstToAct: 1,
      currentBet: 0,
      lastFullRaise: 100,
      streetOverrides: turnSpotOverrides,
    })

    const preSpotKey = 'CashHuGeneral_HuNL100R100|100||0|'
    const ploSpotKey = 'PLO4Cash6m500zSimpleAI|100|F-F-F-R2.5-F-C|4|2s3s7h8cKd|X-X|X-X|'
    const turnSpotKey = 'CashHuGeneral_HuNL100R100|100|R2.5-C|3|2c3d7h4s|X-B33-C||'

    const catalogRef = {
      ...writeRef(
        'catalog.json',
        `${JSON.stringify({
          schema: 'river-gto-catalog/v1',
          spots: [
            { spotKey: preSpotKey, profile: huSpec.id, depth: 100, actorPos: 'BTN' },
            { spotKey: ploSpotKey, profile: plo4Spec.id, depth: 100, actorPos: 'BB' },
            {
              spotKey: turnSpotKey,
              profile: huSpec.id,
              depth: 100,
              actorPos: 'BB',
              seatPositions: ['BTN', 'BB'],
              livePositions: ['BTN', 'BB'],
              startingStacksBb: [100, 100],
              publicPotBb: 8.3,
            },
          ],
        })}\n`,
      ),
      reference: 'full pipeline catalog',
    }

    const preModelRef = writeRef('models/hu-pre.gto', huPreflopModel)
    const ploModelRef = writeRef('models/plo4-river.gto', plo4RiverModel)
    const turnStartRef = { ...writeRef('models/hu-turn-start.gto', huStartModel), reference: 'hu start' }
    const turnTraceRef = { ...writeRef('traces/hu-turn.trace', huTurnTraceV2), reference: 'hu v2 turn trace' }
    const turnModelRef = writeRef('models/hu-turn-final.gto', huTurnFinalModel)

    const preSrcRef = {
      ...writeRef(
        'sources/pre.json',
        `${JSON.stringify({
          schema: 'river-gto-source/v1',
          kind: 'self_generated',
          reference: 'sampled canonical preflop',
          spotKey: preSpotKey,
          profile: huSpec.id,
          depth: 100,
          actorPos: 'BTN',
          actorSeat: 0,
          modelSha256: preModelRef.sha256,
        })}\n`,
      ),
      reference: 'sampled canonical preflop',
    }
    const ploSrcRef = {
      ...writeRef(
        'sources/plo.json',
        `${JSON.stringify({
          schema: 'river-gto-source/v1',
          kind: 'self_generated',
          reference: 'plo4 compact river',
          spotKey: ploSpotKey,
          profile: plo4Spec.id,
          depth: 100,
          actorPos: 'BB',
          actorSeat: 5,
          modelSha256: ploModelRef.sha256,
        })}\n`,
      ),
      reference: 'plo4 compact river',
    }
    const turnSrcRef = {
      ...writeRef(
        'sources/turn.json',
        `${JSON.stringify({
          schema: 'river-gto-source/v1',
          kind: 'self_generated',
          reference: 'hu compact turn with v2 replay',
          spotKey: turnSpotKey,
          profile: huSpec.id,
          depth: 100,
          actorPos: 'BB',
          actorSeat: 1,
          modelSha256: turnModelRef.sha256,
          replay: {
            startModel: { ...turnStartRef, path: `../${turnStartRef.path}` },
            trace: { ...turnTraceRef, path: `../${turnTraceRef.path}` },
          },
        })}\n`,
      ),
      reference: 'hu compact turn with v2 replay',
    }

    const manifestRef = writeRef(
      'batch.json',
      `${JSON.stringify({
        schema: 'river-gto-batch/v1',
        catalog: catalogRef,
        jobs: [
          {
            spotKey: preSpotKey,
            profile: huSpec.id,
            depth: 100,
            actorPos: 'BTN',
            actorSeat: 0,
            backend: 'sample',
            sample: { seed: 77, abstraction: 'canonical', evalIterations: 200 },
            model: preModelRef,
            source: preSrcRef,
            threshold: { nashConv: 500.0, units: 'chips' },
          },
          {
            spotKey: ploSpotKey,
            profile: plo4Spec.id,
            depth: 100,
            actorPos: 'BB',
            actorSeat: 5,
            backend: 'compact',
            model: ploModelRef,
            source: ploSrcRef,
            threshold: { nashConv: 50.0, units: 'chips' },
          },
          {
            spotKey: turnSpotKey,
            profile: huSpec.id,
            depth: 100,
            actorPos: 'BB',
            actorSeat: 1,
            backend: 'compact',
            model: turnModelRef,
            source: turnSrcRef,
            threshold: { nashConv: 50.0, units: 'chips' },
          },
        ],
      })}\n`,
    )

    const evidenceDir = join(root, 'evidence-out')
    const batchProc = Bun.spawnSync([
      process.execPath,
      batchTool,
      '--manifest',
      join(root, manifestRef.path),
      '--solver',
      solver,
      '--output',
      evidenceDir,
      '--jobs',
      '2',
      '--require-complete',
    ])
    expect(batchProc.exitCode, `${batchProc.stdout.toString()}\n${batchProc.stderr.toString()}`).toBe(0)
    const batchSummary = JSON.parse(batchProc.stdout.toString())
    expect(batchSummary.counts).toEqual({ catalog: 3, planned: 3, accepted: 3, reused: 0, failed: 0, uncovered: 0 })

    // Audit all 3 jobs (sample + PLO4 compact + NLHE compact with v2 replay)
    const auditOut = join(root, 'audit.json')
    const auditProc = Bun.spawnSync([
      process.execPath,
      auditTool,
      '--catalog',
      join(root, catalogRef.path),
      '--evidence',
      evidenceDir,
      '--output',
      auditOut,
      '--require-complete',
    ])
    expect(auditProc.exitCode, `${auditProc.stdout.toString()}\n${auditProc.stderr.toString()}`).toBe(0)

    // 3. Project from certified canonical preflop receipt to flop via posterior.ts v2 CLI
    const preResultReport = batchSummary.results.find((r: { spotKey: string }) => r.spotKey === preSpotKey)!
    const preReceiptBytes = readFileSync(preResultReport.receipt, 'utf8')
    const preReceiptObj = JSON.parse(preReceiptBytes)
    const postReqRef = writeRef(
      'posterior-v2.json',
      `${JSON.stringify({
        schema: 'river-gto-posterior/v2',
        priorReceipt: {
          path: relative(root, preResultReport.receipt).replaceAll('\\', '/'),
          sha256: sha256(preReceiptBytes),
        },
        targetSpotKey: 'CashHuGeneral_HuNL100R100|100|R2.5-C|0|2c3d7h|||',
        steps: [
          { kind: 'action', seat: 0, action: 'raise:250', legacyAction: 'R2.5' },
          { kind: 'action', seat: 1, action: 'call', legacyAction: 'C' },
          { kind: 'deal', cards: ['2c', '3d', '7h'] },
        ],
      })}\n`,
    )
    const projectedOut = join(root, 'projected-flop.json')
    const postProc = Bun.spawnSync([
      process.execPath,
      posteriorTool,
      '--request',
      join(root, postReqRef.path),
      '--evidence',
      evidenceDir,
      '--output',
      projectedOut,
    ])
    expect(postProc.exitCode, `${postProc.stdout.toString()}\n${postProc.stderr.toString()}`).toBe(0)
    const projectedData = JSON.parse(readFileSync(projectedOut, 'utf8'))
    expect(projectedData.schema).toBe('river-gto-projected-ranges/v2')
    expect(projectedData.street).toBe('flop')
    expect(projectedData.actorSeat).toBe(1)

    // Also project from Turn compact output -> River root in-memory via projectMultiStreetRanges
    const turnResultReport = batchSummary.results.find((r: { spotKey: string }) => r.spotKey === turnSpotKey)!
    const turnReceiptObj = JSON.parse(readFileSync(turnResultReport.receipt, 'utf8'))
    const turnRawJson = JSON.parse(
      readFileSync(
        join(evidenceDir, 'evidence', 'sha256', turnReceiptObj.stdoutSha256.slice(0, 2), turnReceiptObj.stdoutSha256),
        'utf8',
      ),
    )
    const riverProj = projectMultiStreetRanges({
      startingRanges: [
        { stack: 9585, streetCommitted: 0, folded: false, hands: [{ cards: ['As', 'Ah'], weight: 1 }, { cards: ['Ks', 'Qs'], weight: 1 }] },
        { stack: 9585, streetCommitted: 0, folded: false, hands: [{ cards: ['Ad', 'Ac'], weight: 1 }, { cards: ['Kh', 'Qh'], weight: 1 }] },
      ],
      initialBoard: ['2c', '3d', '7h', '4s'],
      steps: [
        { kind: 'action', seat: 1, action: 'check', legacyAction: 'X' },
        { kind: 'action', seat: 0, action: 'check', legacyAction: 'X' },
        { kind: 'deal', cards: ['8s'] },
      ],
      chipsPerBb: 100,
      strategy: turnRawJson.strategy,
    })
    expect(riverProj.street).toBe('river')
    expect(riverProj.board).toEqual(['2c', '3d', '7h', '4s', '8s'])

    // 4. Import native spot payloads through the production SQLite overlay.
    const ploResultReport = batchSummary.results.find((r: { spotKey: string }) => r.spotKey === ploSpotKey)!
    const ploReceiptObj = JSON.parse(readFileSync(ploResultReport.receipt, 'utf8'))
    const ploRawJson = JSON.parse(
      readFileSync(
        join(evidenceDir, 'evidence', 'sha256', ploReceiptObj.stdoutSha256.slice(0, 2), ploReceiptObj.stdoutSha256),
        'utf8',
      ),
    )
    const preRawJson = JSON.parse(
      readFileSync(
        join(evidenceDir, 'evidence', 'sha256', preReceiptObj.stdoutSha256.slice(0, 2), preReceiptObj.stdoutSha256),
        'utf8',
      ),
    )

    const packedPre = convertNativeSolveToSpotPayload({
      spotKey: preSpotKey,
      actorSeat: 0,
      actorPos: 'BTN',
      villainPos: 'BB',
      potType: 'RFI',
      potBb: 1.5,
      stackBb: 100,
      priorCommittedChips: 50,
      publicHistory: '',
      initialBoard: [],
      nativeOutput: preRawJson,
    })
    expect(preRawJson.abstraction).toBe('canonical')
    expect(preRawJson.effective_abstraction).toBe('none')
    expect(packedPre.heroRangeCount).toBe(6) // Only the two AA and four KQs combos supplied by this model.
    expect(Object.keys(packedPre.matrix)).toHaveLength(169)

    const packedTurn = convertNativeSolveToSpotPayload({
      spotKey: turnSpotKey,
      actorSeat: 1,
      actorPos: 'BB',
      villainPos: 'BTN',
      potType: 'SRP',
      potBb: 8.3,
      stackBb: 95.85,
      priorCommittedChips: 415,
      nativeOutput: turnRawJson,
    })
    expect(packedTurn.avgEq).toBeGreaterThan(0)
    expect(packedTurn.avgEq).toBeLessThan(1)

    const packedPlo = convertNativeSolveToSpotPayload({
      spotKey: ploSpotKey,
      actorSeat: 5,
      actorPos: 'BB',
      villainPos: 'BTN',
      potType: 'SRP',
      potBb: 5.5,
      stackBb: 97.5,
      priorCommittedChips: 250,
      nativeOutput: ploRawJson,
    })
    expect(Object.keys(packedPlo.matrix).length).toBeGreaterThan(0)

    const groups = [
      {
        spots: [packedPre, packedTurn],
        byStreet: { preflop: 1, flop: 0, turn: 1, river: 0 },
      },
      {
        spots: [packedPlo],
        byStreet: { preflop: 0, flop: 0, turn: 0, river: 1 },
      },
    ]
    const scenarios = groups.map(({ spots, byStreet }) => {
      const profileId = spots[0]!.gametype
      const ref = writeRef(`${profileId}/spots.jsonl`, `${spots.map((spot) => JSON.stringify(spot)).join('\n')}\n`)
      return {
        profileId,
        counts: { totalSpots: spots.length, byStreet, flopReports: 0 },
        spotsJsonlPath: ref.path,
        spotsJsonlSha256: ref.sha256,
      }
    })
    const manifest: ResultsManifest = {
      schema: 'river-gto-19-scenarios-manifest/v1',
      solverBinarySha256: sha256(readFileSync(solver)),
      totalSpots: 3,
      scenarios,
    }
    writeRef('manifest.json', `${JSON.stringify(manifest)}\n`)

    const sqliteOut = join(root, 'library.sqlite')
    openGtoLibrarySqlite(sqliteOut, { readonly: false }).sqlite.close()
    const coverage = overlayNativeGtoResults({
      dbPath: sqliteOut,
      resultsDirs: [root],
      vacuum: false,
      coverageReportPath: null,
    })
    expect(coverage.insertedNewNodes).toBe(3)
    expect(coverage.byStreetNative).toEqual({ preflop: 1, flop: 0, turn: 1, river: 1 })

    const { db, sqlite } = openGtoLibrarySqlite(sqliteOut, { readonly: true })
    try {
      const repo = new DrizzleGtoLibraryRepository(db)
      for (const spot of [packedPre, packedTurn, packedPlo]) {
        expect(repo.getSpotSolution(spot)).toMatchObject({
          spotKey: spot.spotKey,
          actorPos: spot.actorPos,
          solverSource: 'native_cfr',
        })
      }
    } finally {
      sqlite.close()
    }
  }, 45_000)
})
