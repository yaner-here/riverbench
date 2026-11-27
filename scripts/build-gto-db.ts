import { createHash } from 'node:crypto'
import * as fs from 'node:fs'
import * as path from 'node:path'

import type { GtoHandClassCell, GtoSpotPayload } from '../app/data/storage/interfaces.ts'
import { openGtoLibrarySqlite } from '../app/data/storage/drizzle/connection.ts'
import { gtoGameModes } from '../app/data/storage/drizzle/schema.ts'

export const RANKS_DESC = ['A', 'K', 'Q', 'J', 'T', '9', '8', '7', '6', '5', '4', '3', '2'] as const

const encoder = new TextEncoder()
const r3 = (x: number) => Math.round(x * 1000) / 1000
const r1 = (x: number) => Math.round(x * 10) / 10
const sha256Hex = (buf: string | Uint8Array) => createHash('sha256').update(buf).digest('hex')

export const GAME_MODES_CATALOG: Array<Omit<typeof gtoGameModes.$inferInsert, 'nodeCount' | 'spotCount'>> = [
  { id: 'Cash6mGeneral_6mNL25R25', variant: 'nlholdem', format: 'Cash', gameType: 'regular', players: 6, stackBb: 30, treeStyle: 'General', stakes: 'NL25', openSize: '2.5x', cashDrop: 'none', name: 'Cash • 6Max • NL25 • 允许冷跟 2.5x', isDefault: 1 },
  { id: 'Cash6mGeneral_6mNL50R50', variant: 'nlholdem', format: 'Cash', gameType: 'regular', players: 6, stackBb: 100, treeStyle: 'General', stakes: 'NL50', openSize: '2.5x', cashDrop: 'none', name: 'Cash • 6Max • NL50 • 允许冷跟 2.5x', isDefault: 1 },
  { id: 'Cash6mGeneral_6mNL100R100', variant: 'nlholdem', format: 'Cash', gameType: 'regular', players: 6, stackBb: 100, treeStyle: 'General', stakes: 'NL100', openSize: '2.5x', cashDrop: 'none', name: 'Cash • 6Max • NL100 • 允许冷跟 2.5x', isDefault: 0 },
  { id: 'Cash6mGeneral_6mNL500R500', variant: 'nlholdem', format: 'Cash', gameType: 'regular', players: 6, stackBb: 100, treeStyle: 'General', stakes: 'NL500', openSize: '2.5x', cashDrop: 'none', name: 'Cash • 6Max • NL500 • 允许冷跟 2.5x', isDefault: 0 },
  { id: 'Cash6mSimple_6mNL50R50', variant: 'nlholdem', format: 'Cash', gameType: 'regular', players: 6, stackBb: 100, treeStyle: 'Simple', stakes: 'NL50', openSize: '2.5x', cashDrop: 'none', name: 'Cash • 6Max • NL50 • 无冷跟', isDefault: 0 },
  { id: 'Cash6mResearch_6mNL500R500', variant: 'nlholdem', format: 'Cash', gameType: 'regular', players: 6, stackBb: 100, treeStyle: 'Research', stakes: 'NL500', openSize: '2.5x', cashDrop: 'none', name: 'Cash • 6Max • NL500 • 研究树 Research', isDefault: 0 },
  { id: 'Cash4mGeneral_4mNL50R50', variant: 'nlholdem', format: 'Cash', gameType: 'regular', players: 4, stackBb: 100, treeStyle: 'General', stakes: 'NL50', openSize: '2.5x', cashDrop: 'none', name: 'Cash • 4Max • NL50 • 允许冷跟 2.5x', isDefault: 0 },
  { id: 'Cash4mGeneral_4mNL100R100', variant: 'nlholdem', format: 'Cash', gameType: 'regular', players: 4, stackBb: 100, treeStyle: 'General', stakes: 'NL100', openSize: '2.5x', cashDrop: 'none', name: 'Cash • 4Max • NL100 • 允许冷跟 2.5x', isDefault: 0 },
  { id: 'CashHuGeneral_HuNL100R100', variant: 'nlholdem', format: 'Cash', gameType: 'regular', players: 2, stackBb: 100, treeStyle: 'General', stakes: 'NL100', openSize: '2.5x', cashDrop: 'none', name: 'Cash • HU • NL100 • 常规', isDefault: 0 },
  { id: 'Cash9mAnte_9mNL100R100', variant: 'nlholdem', format: 'Cash', gameType: 'ante', players: 9, stackBb: 100, treeStyle: 'General', stakes: 'NL100', openSize: '2.25x', cashDrop: 'none', name: 'Cash • 9Max Ante • NL100', isDefault: 0 },
  { id: 'Cash6mStraddleAnte_6mNL100', variant: 'nlholdem', format: 'Cash', gameType: 'straddle_ante', players: 6, stackBb: 100, treeStyle: 'General', stakes: 'NL100', openSize: '2.5x', cashDrop: 'none', name: 'Cash • 6Max Straddle+Ante • NL100', isDefault: 0 },
  { id: 'Mtt8mClassic_Ante40', variant: 'nlholdem', format: 'Mtt', gameType: 'ante', players: 8, stackBb: 40, treeStyle: 'General', stakes: 'cEV', openSize: '2.1x', cashDrop: 'none', name: 'MTT • 8Max Classic • 40bb', isDefault: 0 },
  { id: 'Mtt8mClassic_Regular25', variant: 'nlholdem', format: 'Mtt', gameType: 'regular', players: 8, stackBb: 25, treeStyle: 'General', stakes: 'cEV', openSize: '2.1x', cashDrop: 'none', name: 'MTT • 8Max Classic • 25bb', isDefault: 0 },
  { id: 'Mtt8mAnte_60bb', variant: 'nlholdem', format: 'Mtt', gameType: 'ante', players: 8, stackBb: 60, treeStyle: 'Research', stakes: 'cEV', openSize: '2.1x', cashDrop: 'none', name: 'MTT • 8Max Ante • 60bb', isDefault: 0 },
  { id: 'Mtt8mPko_Pko40', variant: 'nlholdem', format: 'Mtt', gameType: 'pko', players: 8, stackBb: 40, treeStyle: 'General', stakes: 'cEV', openSize: '2.1x', cashDrop: 'none', name: 'MTT • 8Max PKO • 40bb', isDefault: 0 },
  { id: 'Spins3mGeneral_NoLimp', variant: 'nlholdem', format: 'Spins', gameType: 'regular', players: 3, stackBb: 20, treeStyle: 'General', stakes: 'cEV', openSize: '2x', cashDrop: 'none', name: 'Spin & Go • 3Max • No Limp', isDefault: 0 },
  { id: 'HuSngGeneral_Hu20', variant: 'nlholdem', format: 'HuSng', gameType: 'regular', players: 2, stackBb: 20, treeStyle: 'General', stakes: 'cEV', openSize: '2x', cashDrop: 'none', name: 'HU SnG • 2Max • 20bb', isDefault: 0 },
  { id: 'PLO4Cash6m500zSimpleAI', variant: 'plo4', format: 'Cash', gameType: 'regular', players: 6, stackBb: 100, treeStyle: 'SingleSize', stakes: 'PLO500', openSize: '2.5x', cashDrop: 'none', name: 'PLO4 • 6Max • 500z SimpleAI', isDefault: 0 },
  { id: 'PLO5Cash6m500zSimpleAI', variant: 'plo5', format: 'Cash', gameType: 'regular', players: 6, stackBb: 100, treeStyle: 'SingleSize', stakes: 'PLO500', openSize: '2.5x', cashDrop: 'none', name: 'PLO5 • 6Max • 500z SimpleAI', isDefault: 0 },
]

interface ManifestScenario {
  profileId: string
  variant: 'nlhe' | 'plo4' | 'plo5'
  defaultDepthBb: number
  srpPreflopLine: string
  counts: {
    totalSpots: number
    byStreet: { preflop: number; flop: number; turn: number; river: number }
    flopReports: number
  }
  spotsJsonlPath: string
  spotsJsonlSha256: string
  flopReportsPath: string
}

interface ResultsManifest {
  schema: string
  solverBinarySha256: string
  scenariosSolved: number
  totalSpots: number
  totalFlopReports: number
  scenarios: ManifestScenario[]
}

interface RawFlopReport {
  gametype: string
  depth: string
  preflopActions: string
  flop: string
  suitClass: string
  pairClass: string
  connClass: string
  highCard: string
  midCard: string
  lowCard: string
  subset25: boolean
  subset49: boolean
  subset85: boolean
  oopEq: number
  ipEq: number
  oopEv: number
  ipEv: number
  potBb: number
  actionFreqs: Record<string, number>
}

function maxCanonicalClassCombos(hc: string): number {
  if (hc.length === 2) return 6
  if (hc.endsWith('s')) return 4
  return 12
}

/**
 * Normalizes joint-tree reach scalars from `exports/gto-results` into conditional
 * node range weights `[0, 1]` and combo counts without altering any solver
 * strategy probabilities (`probs`), `actionEvs`, `ev`, `eq`, `eqr`, or `blockers`.
 */
export function normalizeSolvedScenarioSpots(spots: GtoSpotPayload[]): GtoSpotPayload[] {
  const preflopByActor = new Map<string, { preflopActions: string; actionToken: string; spot: GtoSpotPayload }>()

  for (const s of spots) {
    if (s.street !== 'preflop') continue
    // Record Hero's first preflop node so any 4-bet re-action node can inherit Hero's exact opening action probability
    if (!preflopByActor.has(s.actorPos)) {
      preflopByActor.set(s.actorPos, { preflopActions: s.preflopActions, actionToken: '', spot: s })
    }
  }

  return spots.map((raw) => {
    const spot: GtoSpotPayload = structuredClone(raw)
    const cells = Object.values(spot.matrix)

    if (spot.street === 'preflop') {
      const firstNode = preflopByActor.get(spot.actorPos)
      const isSecondActionForActor =
        firstNode !== undefined &&
        firstNode.spot.spotKey !== spot.spotKey &&
        spot.preflopActions.startsWith(firstNode.preflopActions ? `${firstNode.preflopActions}-` : '')

      let priorActionCode: string | null = null
      if (isSecondActionForActor && firstNode) {
        const suffix = firstNode.preflopActions
          ? spot.preflopActions.slice(firstNode.preflopActions.length + 1)
          : spot.preflopActions
        priorActionCode = suffix.split('-')[0] ?? null
      }

      let activeCombosSum = 0
      for (const cell of cells) {
        if (cell.combos <= 0) {
          cell.reach = 0
          continue
        }
        if (priorActionCode && firstNode) {
          const priorProb = firstNode.spot.matrix[cell.hand]?.probs[priorActionCode] ?? 0
          cell.reach = r3(Math.min(1, Math.max(0.01, priorProb)))
        } else {
          cell.reach = 1
        }
        activeCombosSum += cell.combos * cell.reach
      }

      if (spot.ploBuckets) {
        let maxPloReach = 0
        for (const pb of Object.values(spot.ploBuckets)) {
          if (pb.combos > 0 && pb.reach > maxPloReach) maxPloReach = pb.reach
        }
        for (const pb of Object.values(spot.ploBuckets)) {
          if (pb.combos <= 0) {
            pb.reach = 0
          } else if (priorActionCode && firstNode?.spot.ploBuckets?.[pb.hand]) {
            const pPrior = firstNode.spot.ploBuckets[pb.hand]!.probs[priorActionCode] ?? 0
            pb.reach = r3(Math.min(1, Math.max(0.01, pPrior)))
          } else if (maxPloReach > 0) {
            pb.reach = r3(Math.min(1, Math.max(0.05, pb.reach / maxPloReach)))
          } else {
            pb.reach = 1
          }
        }
      }

      const comboScale = activeCombosSum > 0 ? activeCombosSum : spot.heroRangeCount
      spot.heroRangeCount = Math.round(comboScale)
      for (const a of spot.actions) {
        a.combosCount = Math.round(a.totalFreq * comboScale)
      }
      for (const b of spot.breakdown) {
        b.combos = r1((b.pct / 100) * comboScale)
      }
    } else {
      // Postflop: normalize joint-tree reach by max active cell reach so relative weights span (0, 1]
      let maxReach = 0
      for (const cell of cells) {
        if (cell.combos > 0 && cell.reach > maxReach) maxReach = cell.reach
      }
      let activeCombosSum = 0
      for (const cell of cells) {
        if (cell.combos <= 0) {
          cell.reach = 0
          continue
        }
        if (maxReach > 0) {
          cell.reach = r3(Math.min(1, Math.max(0.01, cell.reach / maxReach)))
        } else {
          cell.reach = r3(Math.min(1, cell.combos / maxCanonicalClassCombos(cell.hand)))
        }
        activeCombosSum += cell.combos * cell.reach
      }

      if (spot.ploBuckets) {
        let maxPloReach = 0
        for (const pb of Object.values(spot.ploBuckets)) {
          if (pb.combos > 0 && pb.reach > maxPloReach) maxPloReach = pb.reach
        }
        for (const pb of Object.values(spot.ploBuckets)) {
          if (pb.combos <= 0) pb.reach = 0
          else if (maxPloReach > 0) pb.reach = r3(Math.min(1, Math.max(0.01, pb.reach / maxPloReach)))
          else pb.reach = 1
        }
      }

      let maxComboWeight = 0
      for (const c of spot.combos) {
        if (c.weight > maxComboWeight) maxComboWeight = c.weight
      }
      if (maxComboWeight > 0) {
        for (const c of spot.combos) {
          c.weight = r3(Math.min(1, Math.max(0.01, c.weight / maxComboWeight)))
        }
      }

      const comboScale = spot.heroRangeCount > 0 ? spot.heroRangeCount : Math.max(1, Math.round(activeCombosSum))
      for (const a of spot.actions) {
        a.combosCount = Math.round(a.totalFreq * comboScale)
      }
      for (const b of spot.breakdown) {
        b.combos = r1((b.pct / 100) * comboScale)
      }
    }

    return spot
  })
}

export async function buildLibrary(options: {
  outPath?: string
  resultsDir?: string
  compactPreview?: boolean
  verifyChecksums?: boolean
} = {}) {
  const startedAt = Date.now()
  const outPath = options.outPath ?? path.resolve(import.meta.dirname, '../data/gto-library.sqlite')
  const resultsDir = options.resultsDir ?? path.resolve(import.meta.dirname, '../exports/gto-results')
  const verifyChecksums = options.verifyChecksums !== false

  const manifestPath = path.join(resultsDir, 'manifest.json')
  if (!fs.existsSync(manifestPath)) {
    throw new Error(`Missing solved GTO manifest at ${manifestPath}`)
  }
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as ResultsManifest
  if (manifest.schema !== 'river-gto-19-scenarios-manifest/v1' || !Array.isArray(manifest.scenarios)) {
    throw new Error(`Unexpected GTO manifest schema: ${String(manifest.schema)}`)
  }

  if (fs.existsSync(outPath)) fs.unlinkSync(outPath)
  const { sqlite } = openGtoLibrarySqlite(outPath, { readonly: false })
  sqlite.exec('PRAGMA journal_mode = DELETE; PRAGMA synchronous = OFF; PRAGMA temp_store = MEMORY;')

  const insertModeStmt = sqlite.prepare(`
    INSERT INTO gto_game_modes (
      id, variant, format, game_type, players, stack_bb, tree_style,
      stakes, open_size, cash_drop, name, is_default, node_count, spot_count
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `)

  const insertNodeStmt = sqlite.prepare(`
    INSERT OR REPLACE INTO gto_nodes (
      spot_key, gametype, depth, preflop_actions, flop_actions, turn_actions, river_actions,
      board, history_spot, street, actor_pos, villain_pos, pot_type, pot_bb, stack_bb, payload_zstd
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `)

  const insertReportStmt = sqlite.prepare(`
    INSERT INTO gto_flop_reports (
      gametype, depth, preflop_actions, flop, suit_class, pair_class, conn_class,
      high_card, mid_card, low_card, subset_25, subset_49, subset_85,
      oop_eq, ip_eq, oop_ev, ip_ev, pot_bb, action_freqs_json
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `)

  const modeNodeCounts = new Map<string, number>()
  const modeSpotRoots = new Map<string, Set<string>>()
  for (const m of GAME_MODES_CATALOG) {
    modeNodeCounts.set(m.id, 0)
    modeSpotRoots.set(m.id, new Set())
  }

  let totalNodes = 0
  let totalFlopReports = 0

  try {
    const tx = sqlite.transaction(() => {
      for (const sc of manifest.scenarios) {
        const spotsPath = path.join(resultsDir, sc.spotsJsonlPath)
        const rawSpotsText = fs.readFileSync(spotsPath, 'utf8')
        if (verifyChecksums) {
          const actualHash = sha256Hex(rawSpotsText)
          if (actualHash !== sc.spotsJsonlSha256) {
            throw new Error(
              `SHA-256 mismatch for ${sc.spotsJsonlPath}: expected ${sc.spotsJsonlSha256}, got ${actualHash}`,
            )
          }
        }

        const rawSpots = rawSpotsText
          .trim()
          .split(/\r?\n/)
          .filter(Boolean)
          .map((line) => JSON.parse(line) as GtoSpotPayload)

        const normalizedSpots = normalizeSolvedScenarioSpots(rawSpots)
        for (const p of normalizedSpots) {
          const compressed = Bun.zstdCompressSync(encoder.encode(JSON.stringify(p)), { level: 3 })
          insertNodeStmt.run(
            p.spotKey,
            p.gametype,
            p.depth,
            p.preflopActions,
            p.flopActions,
            p.turnActions,
            p.riverActions,
            p.board,
            p.historySpot,
            p.street,
            p.actorPos,
            p.villainPos,
            p.potType,
            p.potBb,
            p.stackBb,
            compressed,
          )
          totalNodes++
          modeNodeCounts.set(p.gametype, (modeNodeCounts.get(p.gametype) ?? 0) + 1)
          const rootKey = p.board
            ? `${p.depth}|${p.preflopActions}|${p.board.slice(0, 6)}`
            : `${p.depth}|${p.preflopActions}`
          modeSpotRoots.get(p.gametype)?.add(rootKey)
        }

        const repPath = path.join(resultsDir, sc.flopReportsPath)
        if (fs.existsSync(repPath)) {
          const reports = JSON.parse(fs.readFileSync(repPath, 'utf8')) as RawFlopReport[]
          for (const rep of reports) {
            insertReportStmt.run(
              rep.gametype,
              String(rep.depth),
              rep.preflopActions,
              rep.flop,
              rep.suitClass,
              rep.pairClass,
              rep.connClass,
              rep.highCard,
              rep.midCard,
              rep.lowCard,
              rep.subset25 ? 1 : 0,
              rep.subset49 ? 1 : 0,
              rep.subset85 ? 1 : 0,
              rep.oopEq,
              rep.ipEq,
              rep.oopEv,
              rep.ipEv,
              rep.potBb,
              JSON.stringify(rep.actionFreqs),
            )
            totalFlopReports++
          }
        }
      }

      for (const m of GAME_MODES_CATALOG) {
        const nodeCount = modeNodeCounts.get(m.id) ?? 0
        const spotCount = modeSpotRoots.get(m.id)?.size ?? 0
        insertModeStmt.run(
          m.id,
          m.variant,
          m.format,
          m.gameType,
          m.players,
          m.stackBb,
          m.treeStyle,
          m.stakes,
          m.openSize,
          m.cashDrop,
          m.name,
          m.isDefault ?? 0,
          nodeCount,
          spotCount,
        )
      }
    })

    tx()
    sqlite.exec('ANALYZE; VACUUM;')
  } finally {
    sqlite.close()
  }

  const fileBytes = fs.statSync(outPath).size
  return {
    ok: true,
    outPath,
    solverBinarySha256: manifest.solverBinarySha256,
    gameModes: GAME_MODES_CATALOG.length,
    nodes: totalNodes,
    flopReportRows: totalFlopReports,
    fileBytes,
    elapsedMs: Date.now() - startedAt,
  }
}

if (import.meta.main) {
  const summary = await buildLibrary()
  console.log(
    `[build-gto-db] Packed ${summary.nodes} native-solved GTO nodes & ${summary.flopReportRows} flop reports ` +
      `across ${summary.gameModes} game modes into ${summary.outPath} ` +
      `(${(summary.fileBytes / 1024 / 1024).toFixed(2)} MB in ${summary.elapsedMs}ms, solver=${summary.solverBinarySha256.slice(0, 12)})`,
  )
}
