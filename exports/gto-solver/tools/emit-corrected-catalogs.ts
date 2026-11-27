import { readFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { atomicJSON } from './batch.ts'
import { hashValue, integer, list, object, parseCatalog, parseSpot, parseSpotKey, real, sha256, text, type Spot } from './batch-validation.ts'
import { isFlopRoot } from './replay-validation.ts'

type Line = {
  profile: string; depth: number; path: string; seatPositions: string[]; actor: string; villain: string
  potBb: number; original: string; archiveSha256: string; mappings: unknown[]
}

function names(input: unknown) {
  const result = list(input, 'audited seat names').map((name) => text(name, 'audited seat name'))
  if (result.length < 2 || result.length > 10 || result.length !== new Set(result).size) throw new Error('Invalid audited named seats')
  return result
}

function lineContext(line: Line, useUniformDepth: boolean) {
  return { seatPositions: line.seatPositions, ...(useUniformDepth && { startingStacksBb: line.seatPositions.map(() => line.depth) }) }
}

export function emitCorrectedCatalogs(flopAuditBytes: Uint8Array, ancestorBytes: Uint8Array, useUniformDepth: boolean) {
  const flopDigest = sha256(flopAuditBytes)
  const ancestorDigest = sha256(ancestorBytes)
  const flopFile = object(JSON.parse(new TextDecoder().decode(flopAuditBytes)), 'flop geometry audit')
  const ancestorFile = object(JSON.parse(new TextDecoder().decode(ancestorBytes)), 'ancestor index')
  if (hashValue(ancestorFile.flopAuditSha256, 'ancestor source flop audit digest') !== flopDigest) {
    throw new Error('Ancestor audit is not indexed to the supplied flop audit bytes')
  }
  const byLine = new Map<string, Line>()
  const originalKeys = new Set<string>()
  const flopSpots: Array<Spot & Record<string, unknown>> = []
  for (const record of list(flopFile.lines, 'flop audit lines')) {
    const line = object(record, 'flop audit line')
    const profile = text(line.profile, 'line profile')
    const depth = integer(line.depth, 'line depth', 1)
    const path = text(line.path, 'line path')
    const oldPath = text(line.oldPath, 'original line path')
    const key = `${profile}|${depth}|${path}`
    const original = `${profile}|${depth}|${oldPath}`
    if (line.legacyLine !== original || line.proposedLine !== key || byLine.has(key)) throw new Error('Incorrect or repeated audited family path')
    const seatPositions = names(line.seats)
    const actor = text(line.actor, 'audited flop actor')
    const villain = text(line.villain, 'audited other live player')
    const potBb = real(line.expectedPotBb, 'audited flop pot')
    if (!seatPositions.includes(actor) || !seatPositions.includes(villain) || actor === villain || potBb <= 0 || line.replayedPotBb !== potBb) {
      throw new Error('Named flop geometry lacks matching native replay evidence')
    }
    const info: Line = { profile, depth, path, seatPositions, actor, villain, potBb, original,
      archiveSha256: hashValue(line.geometryReportSha256, 'native family geometry report digest'), mappings: list(line.mappings, 'board mappings') }
    byLine.set(key, info)
    const boards = new Set<string>()
    for (const raw of info.mappings) {
      const mapping = object(raw, 'board-key mapping')
      const spot = parseSpot({ ...mapping, profile, depth })
      const current = parseSpotKey(spot.spotKey)
      const legacyKey = text(mapping.legacyKey, 'original exact spot key')
      const legacy = parseSpotKey(legacyKey)
      if (!isFlopRoot(spot) || current.preflopActions !== path || current.board !== mapping.board || spot.actorPos !== actor ||
        legacy.profile !== profile || legacy.depth !== depth || legacy.preflopActions !== oldPath || legacy.board !== current.board ||
        !isFlopRoot({ spotKey: legacyKey }) || boards.has(current.board) || originalKeys.has(legacyKey)) {
        throw new Error('Flop correction does not preserve a one-to-one exact original board key')
      }
      boards.add(current.board)
      originalKeys.add(legacyKey)
      flopSpots.push({ ...spot, ...lineContext(info, useUniformDepth), livePositions: [actor, villain],
        legacyKey, legacyActorPos: text(mapping.legacyActorPos, 'original flop actor'), publicPotBb: potBb,
        nativeGeometryReportSha256: info.archiveSha256 })
    }
    if (boards.size === 0) throw new Error('Audited family has no exact boards')
  }
  const ancestorSpots = list(ancestorFile.records, 'ancestor audit records').map((raw) => {
    const record = object(raw, 'ancestor audit record')
    const spot = parseSpot(record)
    const ancestor = parseSpotKey(spot.spotKey)
    const consumers = list(record.consumers, 'ancestor consumers')
    if (ancestor.cards.length !== 0 || consumers.length === 0 || !spot.actorPos) throw new Error('Invalid exact ancestor decision')
    const checked = consumers.map((raw) => {
      const consumer = object(raw, 'ancestor consumer')
      const flopLine = text(consumer.flopLine, 'consuming flop line')
      const context = byLine.get(flopLine)
      const before = ancestor.preflopActions ? ancestor.preflopActions.split('-') : []
      const after = context?.path.split('-') ?? []
      if (!context || context.profile !== spot.profile || context.depth !== spot.depth || !context.seatPositions.includes(spot.actorPos!) ||
        before.length >= after.length || before.some((value, index) => value !== after[index])) {
        throw new Error('Ancestor decision is not an exact prefix of its audited consumer')
      }
      return { context, flopLine }
    })
    const first = checked[0]!.context
    if (checked.some(({ context }) => JSON.stringify(context.seatPositions) !== JSON.stringify(first.seatPositions))) {
      throw new Error('Ancestor consumers use incompatible named table geometry')
    }
    return { ...spot, ...lineContext(first, useUniformDepth), consumers: [...new Set(checked.map(({ flopLine }) => flopLine))].sort(),
      ...(record.legacyActorPos != null && { legacyActorPos: text(record.legacyActorPos, 'original ancestor actor') }) }
  })
  const sort = <T extends Spot>(spots: T[]) => spots.sort((a, b) => a.spotKey < b.spotKey ? -1 : a.spotKey > b.spotKey ? 1 : 0)
  const shared = { schema: 'river-gto-catalog/v1', strategyStatus: 'uncovered', auditInputs: { flopAuditSha256: flopDigest, ancestorAuditSha256: ancestorDigest },
    ...(useUniformDepth && { startingStackBasis: 'explicit_uniform_modeled_depth' }) }
  const flop = { ...shared, publicGeometry: 'native_replayed_source_audit', spots: sort(flopSpots) }
  const preflop = { ...shared, publicGeometry: 'ancestor_index_of_native_replayed_flop_paths', spots: sort(ancestorSpots) }
  parseCatalog(flop)
  parseCatalog(preflop)
  return { flop, preflop, lineCount: byLine.size }
}

async function main() {
  const { values } = parseArgs({ options: { 'flop-audit': { type: 'string' }, 'ancestor-audit': { type: 'string' },
    'output-dir': { type: 'string' }, 'verified-uniform-depth': { type: 'boolean' }, help: { type: 'boolean' } } })
  if (values.help) {
    console.log('Usage: bun native/gto/tools/emit-corrected-catalogs.ts --flop-audit FILE --ancestor-audit FILE --output-dir DIR [--verified-uniform-depth]')
    return
  }
  if (!values['flop-audit'] || !values['ancestor-audit'] || !values['output-dir']) throw new Error('Provide both audit inputs and the output directory')
  const flopInput = resolve(values['flop-audit'])
  const ancestorInput = resolve(values['ancestor-audit'])
  const root = resolve(values['output-dir'])
  const flopPath = join(root, 'corrected-flop-catalog-v2.json')
  const preflopPath = join(root, 'flop-ancestor-preflop-catalog-v2.json')
  if ([flopPath, preflopPath].includes(flopInput) || [flopPath, preflopPath].includes(ancestorInput)) {
    throw new Error('Catalog output cannot replace an original audit')
  }
  const [flopBytes, ancestorBytes] = await Promise.all([readFile(flopInput), readFile(ancestorInput)])
  const emitted = emitCorrectedCatalogs(flopBytes, ancestorBytes, values['verified-uniform-depth'] ?? false)
  await Promise.all([atomicJSON(flopPath, emitted.flop), atomicJSON(preflopPath, emitted.preflop)])
  console.log(JSON.stringify({ flopLines: emitted.lineCount, flopSpots: emitted.flop.spots.length,
    ancestorSpots: emitted.preflop.spots.length, strategyStatus: 'uncovered' }))
}

if (import.meta.main) {
  try {
    await main()
  } catch (error) {
    console.error(`river-gto corrected catalogs: ${error instanceof Error ? error.message : String(error)}`)
    process.exitCode = 2
  }
}
