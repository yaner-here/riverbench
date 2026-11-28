import { Database } from 'bun:sqlite'
import { createHash } from 'node:crypto'
import * as fs from 'node:fs'
import * as path from 'node:path'

import { normalizeSampleEvidence } from '../app/data/public/gto-sample-evidence.ts'
import type { GtoSampleEvidence, GtoSpotPayload } from '../app/data/public/gto-library-types.ts'
import { openGtoLibrarySqlite } from '../app/data/storage/drizzle/connection.ts'
import { GAME_MODES_CATALOG } from './baseline-gto-generator.ts'
import { publishGtoLibrary } from './gto/publish-library.ts'

const encoder = new TextEncoder()
const r3 = (x: number) => Math.round(x * 1000) / 1000
const r1 = (x: number) => Math.round(x * 10) / 10
const sha256Hex = (buf: string | Uint8Array) => createHash('sha256').update(buf).digest('hex')
const defaultDbPath = path.resolve(import.meta.dirname, '../data/gto-library.sqlite')

export interface ManifestScenario {
  profileId: string
  depthBb?: number
  defaultDepthBb?: number
  srpPreflopLine?: string
  counts: {
    totalSpots: number
    byStreet: { preflop: number; flop: number; turn: number; river: number }
    flopReports: number
  }
  spotsJsonlPath: string
  spotsJsonlSha256: string
  flopReportsPath?: string
}

export interface ResultsManifest {
  schema: string
  solverBinarySha256: string
  scenariosSolved?: number
  groupsSolved?: number
  totalSpots: number
  totalFlopReports?: number
  samplingEvidenceSha256?: string
  scenarios: ManifestScenario[]
}

export interface RawFlopReport {
  gametype: string
  depth: string | number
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

export interface OverlayCoverageSummary {
  ok: true
  dbPath: string
  batchesApplied: Array<{
    resultsDir: string
    schema: string
    solverBinarySha256: string
    spotsProcessed: number
    flopReportsProcessed: number
  }>
  solverBinarySha256: string
  totalNodes: number
  nativeCfrNodes: number
  baselineFallbackNodes: number
  replacedBaselineNodes: number
  upgradedExistingNativeNodes: number
  insertedNewNodes: number
  nativeCoveragePct: number
  flopReportRows: number
  updatedFlopReports: number
  insertedFlopReports: number
  byStreetNative: {
    preflop: number
    flop: number
    turn: number
    river: number
  }
  byScenario: Record<
    string,
    {
      totalNodes: number
      nativeNodes: number
      baselineNodes: number
      nativeCoveragePct: number
    }
  >
  fileBytes: number
  elapsedMs: number
}

function maxCanonicalClassCombos(hc: string): number {
  if (hc.length === 2) return 6
  if (hc.endsWith('s')) return 4
  return 12
}

export function makeLookupTupleKey(p: {
  gametype: string
  depth: string
  preflopActions: string
  flopActions: string
  turnActions: string
  riverActions: string
  board: string
  historySpot: number
}): string {
  return `${p.gametype}|${p.depth}|${p.preflopActions}|${p.flopActions}|${p.turnActions}|${p.riverActions}|${p.board}|${p.historySpot}`
}

/**
 * Normalizes joint-tree reach scalars from native `river-gto` batches into conditional
 * node range weights `[0, 1]` and combo counts across multi-branch preflop and postflop
 * trees without altering solver strategy probabilities (`probs`), `actionEvs`, `ev`, `eq`,
 * `eqr`, or `blockers`.
 */
export function normalizeSolvedScenarioSpots(spots: GtoSpotPayload[]): GtoSpotPayload[] {
  const normalizedByIndex = new Array<GtoSpotPayload>(spots.length)
  const preflopIndicesByGroup = new Map<string, number[]>()

  for (let i = 0; i < spots.length; i++) {
    const raw = spots[i]!
    // The converter already calculated the range weights and effective combo counts.
    if (raw.solverSource === 'sampled_mccfr') {
      if (raw.street !== 'preflop' || !normalizeSampleEvidence(raw.sampleEvidence)) {
        throw new Error(`Invalid sampled preflop evidence for ${raw.spotKey}`)
      }
      normalizedByIndex[i] = { ...structuredClone(raw), exactPrecomputed: false }
    } else if (raw.reachSource) {
      normalizedByIndex[i] = { ...structuredClone(raw), exactPrecomputed: true, solverSource: 'native_cfr' }
    }
    if (raw.street === 'preflop') {
      const gKey = `${raw.gametype}|${raw.depth}`
      let list = preflopIndicesByGroup.get(gKey)
      if (!list) {
        list = []
        preflopIndicesByGroup.set(gKey, list)
      }
      list.push(i)
    }
  }

  for (const indices of preflopIndicesByGroup.values()) {
    indices.sort((a, b) => spots[a]!.historySpot - spots[b]!.historySpot)
    const processedInGroup: GtoSpotPayload[] = []

    for (const idx of indices) {
      const normalized = normalizedByIndex[idx]
      if (normalized) {
        processedInGroup.push(normalized)
        continue
      }
      const spot: GtoSpotPayload = structuredClone(spots[idx]!)
      spot.exactPrecomputed = true
      spot.solverSource = 'native_cfr'
      const cells = Object.values(spot.matrix)

      let parentSpot: GtoSpotPayload | null = null
      for (const prev of processedInGroup) {
        if (prev.actorPos !== spot.actorPos || prev.spotKey === spot.spotKey) continue
        const isPrefix =
          prev.preflopActions === ''
            ? spot.preflopActions.length > 0
            : spot.preflopActions.startsWith(`${prev.preflopActions}-`)
        if (!isPrefix) continue
        if (!parentSpot || prev.preflopActions.length > parentSpot.preflopActions.length) {
          parentSpot = prev
        }
      }

      let priorActionCode: string | null = null
      if (parentSpot) {
        const suffix = parentSpot.preflopActions
          ? spot.preflopActions.slice(parentSpot.preflopActions.length + 1)
          : spot.preflopActions
        priorActionCode = suffix.split('-')[0] ?? null
      }

      let activeCombosSum = 0
      for (const cell of cells) {
        if (cell.combos <= 0) {
          cell.reach = 0
          continue
        }
        if (priorActionCode && parentSpot) {
          const parentCell = parentSpot.matrix[cell.hand]
          const parentReach = parentCell?.reach ?? 1
          const priorProb = parentCell?.probs[priorActionCode] ?? 0
          cell.reach = r3(Math.min(1, Math.max(0.01, parentReach * priorProb)))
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
          } else if (priorActionCode && parentSpot?.ploBuckets?.[pb.hand]) {
            const parentPb = parentSpot.ploBuckets[pb.hand]!
            const pPrior = parentPb.probs[priorActionCode] ?? 0
            pb.reach = r3(Math.min(1, Math.max(0.01, parentPb.reach * pPrior)))
          } else if (maxPloReach > 0) {
            pb.reach = r3(Math.min(1, Math.max(0.05, pb.reach / maxPloReach)))
          } else {
            pb.reach = 1
          }
        }
      }

      const comboScale = activeCombosSum > 0 ? activeCombosSum : spot.heroRangeCount
      spot.heroRangeCount = Math.max(1, Math.round(comboScale))
      for (const a of spot.actions) {
        a.combosCount = Math.round(a.totalFreq * comboScale)
      }
      for (const b of spot.breakdown) {
        b.combos = r1((b.pct / 100) * comboScale)
      }

      processedInGroup.push(spot)
      normalizedByIndex[idx] = spot
    }
  }

  for (let i = 0; i < spots.length; i++) {
    if (normalizedByIndex[i]) continue
    const spot: GtoSpotPayload = structuredClone(spots[i]!)
    spot.exactPrecomputed = true
    spot.solverSource = 'native_cfr'
    const cells = Object.values(spot.matrix)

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

    normalizedByIndex[i] = spot
  }

  return normalizedByIndex
}

export function discoverNativeResultDirs(exportsRoot = path.resolve(import.meta.dirname, '../exports')): string[] {
  if (!fs.existsSync(exportsRoot)) return []
  const primary = path.join(exportsRoot, 'gto-results')
  const batchRoot = path.join(exportsRoot, 'gto', 'batches')
  const extras = [exportsRoot, batchRoot]
    .filter((root) => fs.existsSync(root))
    .flatMap((root) =>
      fs
        .readdirSync(root, { withFileTypes: true })
        .filter((d) => d.isDirectory() && d.name.startsWith('gto-results-'))
        .map((d) => path.join(root, d.name)),
    )
    .filter((dir) => fs.existsSync(path.join(dir, 'manifest.json')))
    .sort()

  const ordered: string[] = [...extras]
  if (fs.existsSync(path.join(primary, 'manifest.json'))) ordered.push(primary)
  return ordered
}

export function overlayNativeGtoResults(options: {
  dbPath?: string
  resultsDirs?: string[]
  verifyChecksums?: boolean
  vacuum?: boolean
  assumeUnmatchedAreBaseline?: boolean
  coverageReportPath?: string | null
} = {}): OverlayCoverageSummary {
  const startedAt = Date.now()
  const dbPath = options.dbPath ?? defaultDbPath
  if (!fs.existsSync(dbPath)) {
    throw new Error(`Target GTO SQLite library does not exist at ${dbPath}; build baseline first.`)
  }

  const resultsDirs = options.resultsDirs ?? discoverNativeResultDirs()
  if (resultsDirs.length === 0) {
    throw new Error('No native GTO result directories with manifest.json found to overlay.')
  }

  const verifyChecksums = options.verifyChecksums !== false
  const shouldVacuum = options.vacuum !== false

  const { sqlite } = openGtoLibrarySqlite(dbPath, { readonly: false })
  sqlite.exec('PRAGMA journal_mode = DELETE; PRAGMA synchronous = OFF; PRAGMA temp_store = MEMORY;')

  const selectExistingByKey = sqlite.prepare<
    { spot_key: string; payload_zstd: Uint8Array },
    [string]
  >('SELECT spot_key, payload_zstd FROM gto_nodes WHERE spot_key = ?')

  const selectExistingByTuple = sqlite.prepare<
    { spot_key: string; payload_zstd: Uint8Array },
    [string, string, string, string, string, string, string, number]
  >(
    `SELECT spot_key, payload_zstd FROM gto_nodes
     WHERE gametype = ? AND depth = ? AND preflop_actions = ? AND flop_actions = ?
       AND turn_actions = ? AND river_actions = ? AND board = ? AND history_spot = ?`,
  )

  const upsertNodeStmt = sqlite.prepare(`
    INSERT OR REPLACE INTO gto_nodes (
      spot_key, gametype, depth, preflop_actions, flop_actions, turn_actions, river_actions,
      board, history_spot, street, actor_pos, villain_pos, pot_type, pot_bb, stack_bb, payload_zstd
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `)

  const updateReportStmt = sqlite.prepare(`
    UPDATE gto_flop_reports
       SET suit_class = ?, pair_class = ?, conn_class = ?,
           high_card = ?, mid_card = ?, low_card = ?,
           subset_25 = ?, subset_49 = ?, subset_85 = ?,
           oop_eq = ?, ip_eq = ?, oop_ev = ?, ip_ev = ?, pot_bb = ?, action_freqs_json = ?
     WHERE gametype = ? AND depth = ? AND preflop_actions = ? AND flop = ?
  `)

  const insertReportStmt = sqlite.prepare(`
    INSERT INTO gto_flop_reports (
      gametype, depth, preflop_actions, flop, suit_class, pair_class, conn_class,
      high_card, mid_card, low_card, subset_25, subset_49, subset_85,
      oop_eq, ip_eq, oop_ev, ip_ev, pot_bb, action_freqs_json
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `)

  const upsertModeStmt = sqlite.prepare(`
    INSERT OR REPLACE INTO gto_game_modes (
      id, variant, format, game_type, players, stack_bb, tree_style,
      stakes, open_size, cash_drop, name, is_default, node_count, spot_count
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `)

  const decoder = new TextDecoder()
  const inspectExistingSource = (payloadZstd: Uint8Array): 'native_cfr' | 'baseline_fallback' => {
    try {
      const text = decoder.decode(Bun.zstdDecompressSync(payloadZstd))
      if (text.includes('"solverSource":"native_cfr"') || text.includes('"solverSource":"sampled_mccfr"')) return 'native_cfr'
    } catch {}
    return 'baseline_fallback'
  }

  let replacedBaselineNodes = 0
  let upgradedExistingNativeNodes = 0
  let insertedNewNodes = 0
  let updatedFlopReports = 0
  let insertedFlopReports = 0
  let latestSolverSha256 = ''
  const overlaidNativeKeys = new Set<string>()
  const batchesApplied: OverlayCoverageSummary['batchesApplied'] = []

  try {
    for (const dir of resultsDirs) {
      const manifestPath = path.join(dir, 'manifest.json')
      if (!fs.existsSync(manifestPath)) {
        throw new Error(`Missing solved GTO manifest at ${manifestPath}`)
      }
      const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as ResultsManifest
      if (!Array.isArray(manifest.scenarios) || !manifest.schema?.startsWith('river-gto-')) {
        throw new Error(`Unexpected GTO manifest schema in ${manifestPath}: ${String(manifest.schema)}`)
      }
      if (manifest.solverBinarySha256) latestSolverSha256 = manifest.solverBinarySha256

      let samplingEvidence: Map<string, GtoSampleEvidence> | undefined
      if (manifest.samplingEvidenceSha256 !== undefined) {
        const evidenceText = fs.readFileSync(path.join(dir, 'sampling-evidence.json'), 'utf8')
        if (verifyChecksums && sha256Hex(evidenceText) !== manifest.samplingEvidenceSha256) {
          throw new Error(`SHA-256 mismatch for sampling-evidence.json in ${dir}`)
        }
        const evidence = JSON.parse(evidenceText) as Record<string, GtoSampleEvidence>
        samplingEvidence = new Map(Object.entries(evidence))
      }
      let batchSpots = 0
      let batchReports = 0

      const applyBatchTx = sqlite.transaction(() => {
        for (const sc of manifest.scenarios) {
          const spotsPath = path.join(dir, sc.spotsJsonlPath)
          const rawSpotsText = fs.readFileSync(spotsPath, 'utf8')
          if (verifyChecksums && sc.spotsJsonlSha256) {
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

          if (samplingEvidence) {
            for (const spot of rawSpots) {
              const evidence = samplingEvidence.get(spot.spotKey)
              if (!evidence) throw new Error(`Missing or duplicated sampling evidence for ${spot.spotKey}`)
              spot.solverSource = 'sampled_mccfr'
              spot.sampleEvidence = evidence
              samplingEvidence.delete(spot.spotKey)
            }
          }
          const normalizedSpots = normalizeSolvedScenarioSpots(rawSpots)
          for (const p of normalizedSpots) {
            const existing =
              selectExistingByKey.get(p.spotKey) ??
              selectExistingByTuple.get(
                p.gametype,
                p.depth,
                p.preflopActions,
                p.flopActions,
                p.turnActions,
                p.riverActions,
                p.board,
                p.historySpot,
              )

            if (existing) {
              const prevSource = overlaidNativeKeys.has(existing.spot_key)
                ? 'native_cfr'
                : options.assumeUnmatchedAreBaseline
                  ? 'baseline_fallback'
                  : inspectExistingSource(existing.payload_zstd)
              if (prevSource === 'native_cfr') upgradedExistingNativeNodes++
              else replacedBaselineNodes++
            } else {
              insertedNewNodes++
            }
            overlaidNativeKeys.add(p.spotKey)

            const compressed = Bun.zstdCompressSync(encoder.encode(JSON.stringify(p)), { level: 3 })
            upsertNodeStmt.run(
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
            batchSpots++
          }

          if (sc.flopReportsPath) {
            const repPath = path.join(dir, sc.flopReportsPath)
            if (fs.existsSync(repPath)) {
              const reports = JSON.parse(fs.readFileSync(repPath, 'utf8')) as RawFlopReport[]
              for (const rep of reports) {
                const depthStr = String(rep.depth)
                const freqsJson = JSON.stringify(rep.actionFreqs)
                const upd = updateReportStmt.run(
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
                  freqsJson,
                  rep.gametype,
                  depthStr,
                  rep.preflopActions,
                  rep.flop,
                )
                if (upd.changes > 0) {
                  updatedFlopReports += upd.changes
                } else {
                  insertReportStmt.run(
                    rep.gametype,
                    depthStr,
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
                    freqsJson,
                  )
                  insertedFlopReports++
                }
                batchReports++
              }
            }
          }
        }
        if (samplingEvidence?.size) throw new Error(`Unused sampling evidence in ${dir}`)
      })

      applyBatchTx()
      batchesApplied.push({
        resultsDir: dir,
        schema: manifest.schema,
        solverBinarySha256: manifest.solverBinarySha256,
        spotsProcessed: batchSpots,
        flopReportsProcessed: batchReports,
      })
    }

    const modeNodeCounts = new Map<string, number>()
    const modeSpotRoots = new Map<string, Set<string>>()
    const byScenario: OverlayCoverageSummary['byScenario'] = {}
    for (const m of GAME_MODES_CATALOG) {
      modeNodeCounts.set(m.id, 0)
      modeSpotRoots.set(m.id, new Set())
      byScenario[m.id] = { totalNodes: 0, nativeNodes: 0, baselineNodes: 0, nativeCoveragePct: 0 }
    }

    const byStreetNative = { preflop: 0, flop: 0, turn: 0, river: 0 }
    let totalNodes = 0
    let nativeCfrNodes = 0
    let baselineFallbackNodes = 0

    if (options.assumeUnmatchedAreBaseline) {
      const lightRows = sqlite
        .prepare<
          {
            spot_key: string
            gametype: string
            depth: string
            preflop_actions: string
            board: string
            street: 'preflop' | 'flop' | 'turn' | 'river'
          },
          []
        >('SELECT spot_key, gametype, depth, preflop_actions, board, street FROM gto_nodes')
        .all()

      for (const row of lightRows) {
        totalNodes++
        modeNodeCounts.set(row.gametype, (modeNodeCounts.get(row.gametype) ?? 0) + 1)
        const rootKey = row.board
          ? `${row.depth}|${row.preflop_actions}|${row.board.slice(0, 6)}`
          : `${row.depth}|${row.preflop_actions}`
        modeSpotRoots.get(row.gametype)?.add(rootKey)

        const isNative = overlaidNativeKeys.has(row.spot_key)
        const scEntry =
          byScenario[row.gametype] ??
          (byScenario[row.gametype] = { totalNodes: 0, nativeNodes: 0, baselineNodes: 0, nativeCoveragePct: 0 })
        scEntry.totalNodes++
        if (isNative) {
          nativeCfrNodes++
          scEntry.nativeNodes++
          byStreetNative[row.street]++
        } else {
          baselineFallbackNodes++
          scEntry.baselineNodes++
        }
      }
    } else {
      const allNodeRows = sqlite
        .prepare<
          {
            spot_key: string
            gametype: string
            depth: string
            preflop_actions: string
            board: string
            street: 'preflop' | 'flop' | 'turn' | 'river'
            payload_zstd: Uint8Array
          },
          []
        >('SELECT spot_key, gametype, depth, preflop_actions, board, street, payload_zstd FROM gto_nodes')
        .all()

      for (const row of allNodeRows) {
        totalNodes++
        modeNodeCounts.set(row.gametype, (modeNodeCounts.get(row.gametype) ?? 0) + 1)
        const rootKey = row.board
          ? `${row.depth}|${row.preflop_actions}|${row.board.slice(0, 6)}`
          : `${row.depth}|${row.preflop_actions}`
        modeSpotRoots.get(row.gametype)?.add(rootKey)

        const src = overlaidNativeKeys.has(row.spot_key) ? 'native_cfr' : inspectExistingSource(row.payload_zstd)
        const scEntry =
          byScenario[row.gametype] ??
          (byScenario[row.gametype] = { totalNodes: 0, nativeNodes: 0, baselineNodes: 0, nativeCoveragePct: 0 })
        scEntry.totalNodes++
        if (src === 'native_cfr') {
          nativeCfrNodes++
          scEntry.nativeNodes++
          byStreetNative[row.street]++
        } else {
          baselineFallbackNodes++
          scEntry.baselineNodes++
        }
      }
    }

    for (const scEntry of Object.values(byScenario)) {
      scEntry.nativeCoveragePct =
        scEntry.totalNodes > 0 ? Number(((scEntry.nativeNodes / scEntry.totalNodes) * 100).toFixed(2)) : 0
    }

    const syncModesTx = sqlite.transaction(() => {
      for (const m of GAME_MODES_CATALOG) {
        upsertModeStmt.run(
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
          modeNodeCounts.get(m.id) ?? 0,
          modeSpotRoots.get(m.id)?.size ?? 0,
        )
      }
    })
    syncModesTx()

    const flopReportRows =
      sqlite.prepare<{ cnt: number }, []>('SELECT COUNT(*) AS cnt FROM gto_flop_reports').get()?.cnt ?? 0

    if (shouldVacuum) {
      sqlite.exec('ANALYZE; VACUUM;')
    } else {
      sqlite.exec('ANALYZE;')
    }
    sqlite.exec('PRAGMA journal_mode = DELETE; PRAGMA synchronous = FULL;')
    sqlite.close(true)
    Bun.gc(true)

    const fileBytes = fs.statSync(dbPath).size
    const summary: OverlayCoverageSummary = {
      ok: true,
      dbPath,
      batchesApplied,
      solverBinarySha256: latestSolverSha256,
      totalNodes,
      nativeCfrNodes,
      baselineFallbackNodes,
      replacedBaselineNodes,
      upgradedExistingNativeNodes,
      insertedNewNodes,
      nativeCoveragePct: totalNodes > 0 ? Number(((nativeCfrNodes / totalNodes) * 100).toFixed(2)) : 0,
      flopReportRows,
      updatedFlopReports,
      insertedFlopReports,
      byStreetNative,
      byScenario,
      fileBytes,
      elapsedMs: Date.now() - startedAt,
    }

    const reportPath =
      options.coverageReportPath === undefined
        ? path.resolve(dbPath) === path.resolve(defaultDbPath)
          ? path.resolve(import.meta.dirname, '../data/gto-overlay-coverage.json')
          : null
        : options.coverageReportPath
    if (reportPath) {
      fs.writeFileSync(reportPath, `${JSON.stringify(summary, null, 2)}\n`, 'utf8')
    }

    return summary
  } catch (err) {
    try {
      sqlite.close(true)
    } catch {}
    throw err
  }
}

export async function publishNativeGtoOverlay(options: Parameters<typeof overlayNativeGtoResults>[0] = {}) {
  const dbPath = path.resolve(options.dbPath ?? defaultDbPath)
  if (!fs.existsSync(dbPath)) {
    throw new Error(`Target GTO SQLite library does not exist at ${dbPath}; build baseline first.`)
  }
  const summary = await publishGtoLibrary(dbPath, async (stagedPath) => {
    const source = new Database(dbPath, { readonly: true })
    try {
      source.query('VACUUM INTO ?').run(stagedPath)
    } finally {
      source.close(true)
    }
    return overlayNativeGtoResults({ ...options, dbPath: stagedPath, coverageReportPath: null })
  })
  const published = { ...summary, dbPath }
  const reportPath = options.coverageReportPath === undefined && dbPath === defaultDbPath
    ? path.resolve(import.meta.dirname, '../data/gto-overlay-coverage.json')
    : options.coverageReportPath
  if (reportPath) fs.writeFileSync(reportPath, `${JSON.stringify(published, null, 2)}\n`, 'utf8')
  return published
}

if (import.meta.main) {
  const args = process.argv.slice(2)
  const dbIdx = args.indexOf('--db')
  const dbPath = dbIdx >= 0 && args[dbIdx + 1] ? path.resolve(args[dbIdx + 1]!) : undefined
  const dirArgs: string[] = []
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--dir' && args[i + 1]) {
      dirArgs.push(path.resolve(args[++i]!))
    }
  }
  const summary = await publishNativeGtoOverlay({
    dbPath,
    resultsDirs: dirArgs.length > 0 ? dirArgs : undefined,
  })
  console.log(
    `[overlay-native-gto] Overlaid ${summary.batchesApplied.length} batch(es) onto ${summary.dbPath}: ` +
      `${summary.nativeCfrNodes}/${summary.totalNodes} native CFR/MCCFR nodes (${summary.nativeCoveragePct}%), ` +
      `replaced=${summary.replacedBaselineNodes}, inserted=${summary.insertedNewNodes}, ` +
      `flopReports=${summary.flopReportRows} (updated=${summary.updatedFlopReports}) in ${summary.elapsedMs}ms`,
  )
}
