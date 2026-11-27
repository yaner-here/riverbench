import { describe, expect, test } from 'bun:test'
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { createDrizzleStorageContext } from '../app/data/storage/index.ts'
import { GAME_MODES_CATALOG, buildLibrary } from '../scripts/build-gto-db.ts'

describe('GTO Decision Database ingestion from native river-gto exports/gto-results', () => {
  test('build-gto-db.ts contains zero synthetic hash noise, sigmoid heuristics, or fabricated blockers', () => {
    const src = readFileSync(join(import.meta.dir, '../scripts/build-gto-db.ts'), 'utf8')
    expect(src).not.toContain('deterministicNoise')
    expect(src).not.toContain('fnv1aHash')
    expect(src).not.toContain('fastSigmoid')
    expect(src).not.toContain('preflopStrength')
    expect(src).not.toContain('evaluatePostflopHandFast')
  })

  test('buildLibrary verifies SHA-256 checksums and packs all 19 solved scenarios (914 spots, 114 flop reports)', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'rw-gto-native-pack-'))
    const gtoPath = join(dir, 'gto-native.sqlite')
    const wbPath = join(dir, 'wb.sqlite')
    try {
      const summary = await buildLibrary({ outPath: gtoPath })
      expect(summary.ok).toBe(true)
      expect(summary.gameModes).toBe(19)
      expect(summary.gameModes).toBe(GAME_MODES_CATALOG.length)
      expect(summary.nodes).toBe(914)
      expect(summary.flopReportRows).toBe(114)
      expect(summary.solverBinarySha256).toHaveLength(64)

      const ctx = createDrizzleStorageContext({
        workbenchDbPath: wbPath,
        gtoDbPath: gtoPath,
        readonlyGto: true,
        seedDefaults: false,
      })
      try {
        const modes = ctx.gto.listGameModes()
        expect(modes).toHaveLength(19)
        const totalModeNodes = modes.reduce((s, m) => s + m.nodeCount, 0)
        expect(totalModeNodes).toBe(914)
        for (const m of modes) {
          expect(m.nodeCount).toBeGreaterThanOrEqual(43)
          expect(m.spotCount).toBeGreaterThan(0)
        }

        // Preflop RFI node with normalized [0..1] reach and valid probability distributions
        const utgRfi = ctx.gto.getSpotSolution({
          gametype: 'Cash6mGeneral_6mNL50R50',
          depth: '100',
          preflopActions: '',
          board: '',
          historySpot: 0,
        })
        expect(utgRfi).not.toBeNull()
        expect(utgRfi!.street).toBe('preflop')
        expect(utgRfi!.exactPrecomputed).toBe(true)
        expect(Object.keys(utgRfi!.matrix)).toHaveLength(169)
        expect(utgRfi!.matrix.AA!.reach).toBe(1)
        for (const cell of Object.values(utgRfi!.matrix)) {
          if (cell.combos > 0) {
            const sum = Object.values(cell.probs).reduce((a, b) => a + b, 0)
            expect(sum).toBeCloseTo(1, 3)
          }
        }

        // Multi-street Flop -> Turn -> River solved branches
        const flopNode = ctx.gto.getSpotSolution({
          gametype: 'Cash6mGeneral_6mNL50R50',
          depth: '100',
          preflopActions: 'F-F-F-R2.5-F-C',
          flopActions: 'X-B33',
          board: 'AsKd7c',
          historySpot: 2,
        })
        expect(flopNode?.street).toBe('flop')
        expect(flopNode!.actions.some((a) => a.combosCount > 0)).toBe(true)
        expect(Object.values(flopNode!.matrix).some((c) => c.reach > 0.5)).toBe(true)

        const turnNode = ctx.gto.getSpotSolution({
          gametype: 'Cash6mGeneral_6mNL50R50',
          depth: '100',
          preflopActions: 'F-F-F-R2.5-F-C',
          flopActions: 'X-B33-C',
          turnActions: '',
          board: 'AsKd7c4h',
          historySpot: 3,
        })
        expect(turnNode?.street).toBe('turn')

        const riverNode = ctx.gto.getSpotSolution({
          gametype: 'Cash6mGeneral_6mNL50R50',
          depth: '100',
          preflopActions: 'F-F-F-R2.5-F-C',
          flopActions: 'X-B33-C',
          turnActions: 'X-B33-C',
          riverActions: '',
          board: 'AsKd7c4h2s',
          historySpot: 6,
        })
        expect(riverNode?.street).toBe('river')

        // PLO4 & PLO5 carry genuine Omaha buckets & respect Pot-Limit sizing (no overbet B125 / RAI preflop)
        for (const ploId of ['PLO4Cash6m500zSimpleAI', 'PLO5Cash6m500zSimpleAI'] as const) {
          const ploPre = ctx.gto.getSpotSolution({
            gametype: ploId,
            depth: '100',
            preflopActions: '',
            board: '',
            historySpot: 0,
          })
          expect(ploPre).not.toBeNull()
          expect(ploPre!.ploBuckets).toBeDefined()
          expect(Object.keys(ploPre!.ploBuckets!).length).toBeGreaterThanOrEqual(8)
          expect(ploPre!.actions.some((a) => a.code === 'RAI')).toBe(false)

          const ploFlop = ctx.gto.getSpotSolution({
            gametype: ploId,
            depth: '100',
            preflopActions: 'F-F-F-R2.5-F-C',
            flopActions: '',
            board: 'AsKd7c',
            historySpot: 0,
          })
          expect(ploFlop).not.toBeNull()
          expect(ploFlop!.ploBuckets).toBeDefined()
          expect(ploFlop!.actions.some((a) => a.code === 'B125')).toBe(false)
        }

        // Aggregated Flop Reports across solved formats
        for (const q of [
          { gametype: 'Cash6mGeneral_6mNL50R50', depth: '100', preflopActions: 'F-F-F-R2.5-F-C' },
          { gametype: 'Cash4mGeneral_4mNL50R50', depth: '100', preflopActions: 'F-R2.5-F-C' },
          { gametype: 'Cash6mGeneral_6mNL25R25', depth: '30', preflopActions: 'F-F-F-R2.5-F-C' },
          { gametype: 'Mtt8mClassic_Ante40', depth: '40', preflopActions: 'F-F-F-F-F-R2.1-F-C' },
          { gametype: 'Spins3mGeneral_NoLimp', depth: '20', preflopActions: 'R2-F-C' },
        ]) {
          const rep = ctx.gto.listAggregatedReports(q)
          expect(rep.total).toBe(6)
        }

        // Uncovered custom turn board returns null so client solver fallback triggers honestly
        const miss = ctx.gto.getSpotSolution({
          gametype: 'Cash6mGeneral_6mNL25R25',
          depth: '30',
          preflopActions: 'F-F-F-R2.5-F-C',
          board: 'Ts7h3s2d',
          historySpot: 3,
        })
        expect(miss).toBeNull()
      } finally {
        ctx.close()
        Bun.gc(true)
      }
    } finally {
      rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 })
    }
  })

  test('data/gto-library.sqlite (when present) matches native-solved 19-scenario inventory', () => {
    const realGtoPath = join(import.meta.dir, '../data/gto-library.sqlite')
    if (!existsSync(realGtoPath)) return

    const stat = statSync(realGtoPath)
    expect(stat.size).toBeGreaterThan(500 * 1024)
    expect(stat.size).toBeLessThan(100 * 1024 * 1024)

    const dir = mkdtempSync(join(tmpdir(), 'rw-gto-real-verify-'))
    const wbPath = join(dir, 'wb.sqlite')
    const ctx = createDrizzleStorageContext({
      workbenchDbPath: wbPath,
      gtoDbPath: realGtoPath,
      readonlyGto: true,
      seedDefaults: false,
    })
    try {
      const modes = ctx.gto.listGameModes()
      expect(modes).toHaveLength(19)
      expect(modes.reduce((s, m) => s + m.nodeCount, 0)).toBe(914)
    } finally {
      ctx.close()
      Bun.gc(true)
      rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 })
    }
  })
})
