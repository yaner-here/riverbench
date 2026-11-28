import * as fs from 'node:fs'
import * as path from 'node:path'

import {
  ALL_169_CLASSES,
  CANONICAL_85_FLOPS,
  GAME_MODES_CATALOG,
  POSTFLOP_PROGRAMS,
  RANKS_DESC,
  SUITS,
  buildBaselineLibrary,
  buildPostflopSpotPayload,
  buildPreflopSpecsForMode,
  buildPreflopSpotPayload,
  classifyFlop,
  evaluatePostflopHand,
  selectCanonicalRiverCards,
  selectCanonicalTurnCards,
  writeBaselineLibrary,
} from './baseline-gto-generator.ts'
import { publishGtoLibrary } from './gto/publish-library.ts'
import {
  discoverNativeResultDirs,
  normalizeSolvedScenarioSpots,
  overlayNativeGtoResults,
  type OverlayCoverageSummary,
} from './overlay-native-gto.ts'

export {
  ALL_169_CLASSES,
  CANONICAL_85_FLOPS,
  GAME_MODES_CATALOG,
  POSTFLOP_PROGRAMS,
  RANKS_DESC,
  SUITS,
  buildBaselineLibrary,
  buildPostflopSpotPayload,
  buildPreflopSpecsForMode,
  buildPreflopSpotPayload,
  classifyFlop,
  discoverNativeResultDirs,
  evaluatePostflopHand,
  normalizeSolvedScenarioSpots,
  overlayNativeGtoResults,
  selectCanonicalRiverCards,
  selectCanonicalTurnCards,
}

type LibraryOptions = {
  outPath?: string
  resultsDir?: string
  resultsDirs?: string[]
  skipNativeOverlay?: boolean
  verifyChecksums?: boolean
}

export async function buildLibrary(options: LibraryOptions = {}) {
  const outPath = options.outPath ?? path.resolve(import.meta.dirname, '../data/gto-library.sqlite')
  const summary = await publishGtoLibrary(outPath, (stagedPath) => buildStagedLibrary(stagedPath, options))
  return { ...summary, outPath }
}

async function buildStagedLibrary(outPath: string, options: LibraryOptions) {
  const startedAt = Date.now()
  const skipNativeOverlay = Boolean(options.skipNativeOverlay)

  // 1. Generate the full 64,679-node + 3,400-flop-report baseline fallback foundation
  const baseline = await writeBaselineLibrary(outPath, {
    skipVacuum: !skipNativeOverlay,
  })

  if (skipNativeOverlay) {
    const fileBytes = fs.statSync(outPath).size
    return {
      ok: true as const,
      outPath,
      solverBinarySha256: '',
      gameModes: baseline.gameModes,
      baselineNodes: baseline.nodes,
      nodes: baseline.nodes,
      nativeCfrNodes: 0,
      baselineFallbackNodes: baseline.nodes,
      replacedBaselineNodes: 0,
      insertedNewNodes: 0,
      nativeCoveragePct: 0,
      flopReportRows: baseline.flopReportRows,
      updatedFlopReports: 0,
      fileBytes,
      sizeBytes: fileBytes,
      sizeMb: Number((fileBytes / (1024 * 1024)).toFixed(2)),
      elapsedMs: Date.now() - startedAt,
    }
  }

  // 2. Overlay solved native C++ river-gto batches via INSERT OR REPLACE by spot_key
  const resultsDirs = options.resultsDirs ?? (options.resultsDir ? [options.resultsDir] : discoverNativeResultDirs())

  const overlay: OverlayCoverageSummary = overlayNativeGtoResults({
    dbPath: outPath,
    resultsDirs,
    verifyChecksums: options.verifyChecksums,
    vacuum: true,
    assumeUnmatchedAreBaseline: true,
  })

  return {
    ok: true as const,
    outPath,
    solverBinarySha256: overlay.solverBinarySha256,
    gameModes: GAME_MODES_CATALOG.length,
    baselineNodes: baseline.nodes,
    nodes: overlay.totalNodes,
    nativeCfrNodes: overlay.nativeCfrNodes,
    baselineFallbackNodes: overlay.baselineFallbackNodes,
    replacedBaselineNodes: overlay.replacedBaselineNodes,
    upgradedExistingNativeNodes: overlay.upgradedExistingNativeNodes,
    insertedNewNodes: overlay.insertedNewNodes,
    nativeCoveragePct: overlay.nativeCoveragePct,
    byStreetNative: overlay.byStreetNative,
    flopReportRows: overlay.flopReportRows,
    updatedFlopReports: overlay.updatedFlopReports,
    fileBytes: overlay.fileBytes,
    sizeBytes: overlay.fileBytes,
    sizeMb: Number((overlay.fileBytes / (1024 * 1024)).toFixed(2)),
    elapsedMs: Date.now() - startedAt,
  }
}

if (import.meta.main) {
  const args = process.argv.slice(2)
  const skipNativeOverlay = args.includes('--baseline-only')
  const outIdx = args.indexOf('--out')
  const outPath = outIdx >= 0 && args[outIdx + 1] ? path.resolve(args[outIdx + 1]!) : undefined
  const summary = await buildLibrary({ outPath, skipNativeOverlay })
  console.log(
    `[build-gto-db] Built hybrid GTO library at ${summary.outPath}: ` +
      `${summary.nodes} total nodes (${summary.nativeCfrNodes} native_cfr [${summary.nativeCoveragePct}%], ` +
      `replaced=${summary.replacedBaselineNodes}, inserted=${summary.insertedNewNodes}, ` +
      `fallback=${summary.baselineFallbackNodes}) & ${summary.flopReportRows} flop reports ` +
      `(updated=${summary.updatedFlopReports}) (${summary.sizeMb} MB in ${summary.elapsedMs}ms)`,
  )
}
