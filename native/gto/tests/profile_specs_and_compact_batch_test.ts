import { afterEach, describe, expect, test } from 'bun:test'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, relative, resolve } from 'node:path'

import { parseProfiles } from '../tools/batch-validation.ts'
import { legalPostflopLegacyLabel } from '../tools/legacy-actions.ts'
import {
  PROFILE_SPECS_LIST,
  buildPublicBettingTree,
  createInitialForcedSeats,
  emitProfileGtoModel,
  emitProfileReplayTrace,
  getProfileSpec,
} from '../tools/profile-specs.ts'

const sha256 = (bytes: string | Buffer) => createHash('sha256').update(bytes).digest('hex')
const nativeDir = resolve(import.meta.dir, '..')
const batchTool = join(nativeDir, 'tools', 'batch.ts')
const auditTool = join(nativeDir, 'tools', 'audit.ts')

function ensureNativeSolver(): string {
  if (process.env.RIVER_GTO_BIN && existsSync(process.env.RIVER_GTO_BIN)) {
    return process.env.RIVER_GTO_BIN
  }
  const repoRoot = resolve(nativeDir, '../..')
  const buildDir = join(repoRoot, 'tmp', 'build-gto')
  const exe = join(buildDir, process.platform === 'win32' ? 'river-gto.exe' : 'river-gto')
  if (!existsSync(exe)) {
    const cfg = Bun.spawnSync(['cmake', '-S', nativeDir, '-B', buildDir, '-G', 'Ninja', '-DCMAKE_BUILD_TYPE=Release'])
    if (cfg.exitCode !== 0) throw new Error(cfg.stderr.toString())
    const bld = Bun.spawnSync(['cmake', '--build', buildDir])
    if (bld.exitCode !== 0) throw new Error(bld.stderr.toString())
  }
  return exe
}

const tempRoots: string[] = []
afterEach(() => {
  for (const r of tempRoots.splice(0)) rmSync(r, { recursive: true, force: true })
})

describe('19-profile specs, structured tree generator, and compact batch certification', () => {
  test('all 19 profile specs match native --profiles, carry explicit rake/ante/straddle/ICM/PKO rules, and cover all 65 depths', () => {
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
          expect(spec.defaultUtility).toBe('pko')
          expect(spec.tournament!.bounties?.startingBounties).toHaveLength(spec.seats.length)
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
      iterations: 80,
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
})
