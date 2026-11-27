import { readFile, readdir, stat } from 'node:fs/promises'
import { basename, dirname, join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { atomicJSON, hashFile } from './batch.ts'
import { hashValue, inspectModel, list, object, parseCatalog, parseJob, parseProfiles, resource, sha256, sourceProvenance, text,
  validateOutput, validateSource, type Job, type SolverBackend, type Spot } from './batch-validation.ts'
import { checkReplay, isFlopRoot, isPreflopSpot } from './replay-validation.ts'

const metadataLimit = 128 * 1024 * 1024
const nativeOutputLimit = 512 * 1024 * 1024
const modelLimit = 512 * 1024 * 1024

async function bounded(path: string, limit: number) {
  const info = await stat(path)
  if (!info.isFile() || info.size > limit) throw new Error('Invalid audit input file size or type')
  return readFile(path)
}

class Archive {
  private readonly inventories = new Map<string, Promise<{ catalog: ReturnType<typeof resource>; jobs: Map<string, Job>; solverSha256?: string }>>()
  private readonly listings = new Map<string, Promise<ReturnType<typeof parseProfiles>>>()
  private readonly verified = new Map<string, Promise<void>>()

  constructor(readonly root: string) {}

  private evidence(hash: string) {
    return join(this.root, 'evidence', 'sha256', hash.slice(0, 2), hash)
  }

  async checkedText(hash: string, limit = metadataLimit) {
    const bytes = await bounded(this.evidence(hash), limit)
    if (sha256(bytes) !== hash) throw new Error(`Archive content SHA-256 mismatch for ${hash}`)
    return bytes.toString('utf8')
  }

  manifest(hash: string) {
    if (!this.inventories.has(hash)) this.inventories.set(hash, this.loadManifest(hash))
    return this.inventories.get(hash)!
  }

  listing(hash: string) {
    if (!this.listings.has(hash)) this.listings.set(hash, this.checkedText(hash, 64 * 1024).then(parseProfiles))
    return this.listings.get(hash)!
  }

  verifyBlob(hash: string) {
    const key = `blob:${hash}`
    if (!this.verified.has(key)) this.verified.set(key, hashFile(this.evidence(hash)).then((actual) => {
      if (actual !== hash) throw new Error(`Archive content SHA-256 mismatch for ${hash}`)
    }))
    return this.verified.get(key)!
  }

  verifySolver(hash: string) {
    const key = `solver:${hash}`
    if (!this.verified.has(key)) this.verified.set(key, this.checkSolver(hash))
    return this.verified.get(key)!
  }

  private async loadManifest(hash: string) {
    const manifest = object(JSON.parse(await this.checkedText(hash)), 'archived originating manifest')
    if (manifest.schema !== 'river-gto-batch/v1') throw new Error('Invalid originating manifest schema')
    const catalog = resource(manifest.catalog, 'originating catalog', true)
    const jobs = new Map<string, Job>()
    for (const raw of list(manifest.jobs, 'originating manifest jobs')) {
      const job = parseJob(raw)
      if (jobs.has(job.spotKey)) throw new Error('Duplicate spot in originating manifest')
      jobs.set(job.spotKey, job)
    }
    const solverSha256 = manifest.solverSha256 === undefined ? undefined : hashValue(manifest.solverSha256, 'pinned originating solver')
    return { catalog, jobs, solverSha256 }
  }

  private async checkSolver(hash: string) {
    const location = join(this.root, 'evidence', 'solvers', hash)
    const entries = await readdir(location, { withFileTypes: true })
    for (const entry of entries) {
      if (entry.isFile() && await hashFile(join(location, entry.name)) === hash) return
    }
    throw new Error('Sealed solver binary is missing or has a checksum mismatch')
  }
}

type Candidate = { spotKey: string; resultId: string; receipt: string; stdoutSha256: string;
  nashConv: number; units: Job['threshold']['units']; replayOutputSha256?: string }

async function verifyReceipt(archive: Archive, file: string, catalog: Map<string, Spot>, catalogSha256: string,
  requireReplay: boolean, requirePreflopReplay: boolean, pinnedSolver?: string): Promise<Candidate | undefined> {
  const receipt = object(JSON.parse((await bounded(file, metadataLimit)).toString('utf8')), 'result receipt')
  if (receipt.schema !== 'river-gto-result/v1' || receipt.status !== 'accepted') throw new Error('Receipt is not an accepted native result')
  const assertions = object(receipt.assertions, 'receipt assertions')
  const identity = object(assertions.identity, 'receipt identity')
  const resultId = hashValue(receipt.resultId, 'result ID')
  const spotKey = text(identity.spotKey, 'receipt spot key')
  if (identity.schema !== 'river-gto-result/v1' || sha256(JSON.stringify(identity)) !== resultId ||
    basename(file) !== `${resultId}.json` || basename(dirname(file)) !== sha256(spotKey)) {
    throw new Error('Receipt path or identity digest differs')
  }
  if (hashValue(identity.catalogSha256, 'receipt catalog SHA-256') !== catalogSha256) return undefined
  const spot = catalog.get(spotKey)
  if (!spot || (spot.actorPos !== undefined && spot.actorPos !== identity.actorPos)) throw new Error('Exact catalog key or actor mismatch')
  const manifestSha = hashValue(receipt.manifestSha256, 'originating manifest SHA-256')
  const listingSha = hashValue(receipt.profileListingSha256, 'native profiles listing SHA-256')
  const solver = hashValue(identity.solverSha256, 'solver SHA-256')
  if (pinnedSolver !== undefined && solver !== pinnedSolver) return undefined
  const [manifest, profiles] = await Promise.all([archive.manifest(manifestSha), archive.listing(listingSha),
    archive.verifySolver(solver), archive.verifyBlob(catalogSha256)])
  if (manifest.catalog.sha256 !== catalogSha256 || manifest.catalog.reference !== identity.catalogReference ||
    (manifest.solverSha256 !== undefined && manifest.solverSha256 !== solver)) throw new Error('Originating manifest catalog or solver mismatch')
  const job = manifest.jobs.get(spotKey)
  let expectedBackend: SolverBackend = 'solve'
  if (identity.backend !== undefined) {
    if (identity.backend !== 'solve' && identity.backend !== 'compact' && identity.backend !== 'sample') {
      throw new Error('Invalid receipt backend')
    }
    expectedBackend = identity.backend
  }
  if (!job || job.profile !== identity.profile || job.depth !== identity.depth || job.actorSeat !== identity.actorSeat ||
    job.actorPos !== identity.actorPos || (job.backend !== undefined && job.backend !== expectedBackend) ||
    JSON.stringify(job.sample) !== JSON.stringify(identity.sample) ||
    JSON.stringify(job.compact) !== JSON.stringify(identity.compact) ||
    job.model.sha256 !== identity.modelSha256 || job.source.sha256 !== identity.sourceSha256 ||
    job.source.reference !== identity.sourceReference || JSON.stringify(job.threshold) !== JSON.stringify(identity.threshold)) {
    throw new Error('Receipt identity does not match the archived originating job')
  }
  const profile = profiles.get(job.profile)
  if (!profile || !profile.depths.has(job.depth) || job.actorSeat >= profile.seats) throw new Error('Profile or seat is not supported by archived native listing')
  const stdoutSha = hashValue(receipt.stdoutSha256, 'native output SHA-256')
  const [modelText, sourceText, stdout] = await Promise.all([archive.checkedText(job.model.sha256, modelLimit),
    archive.checkedText(job.source.sha256), archive.checkedText(stdoutSha, nativeOutputLimit)])
  if (receipt.stderrSha256 !== undefined) await archive.verifyBlob(hashValue(receipt.stderrSha256, 'native diagnostic SHA-256'))
  const source = validateSource(JSON.parse(sourceText), job)
  await Promise.all(source.attachments.map((attachment) => archive.verifyBlob(attachment.sha256)))
  const provenance = sourceProvenance(source)
  if (JSON.stringify(provenance) !== JSON.stringify(assertions.provenance)) throw new Error('Receipt provenance differs from source attachment evidence')
  let replayOutputSha256: string | undefined
  let replayActions: readonly string[] | undefined
  if (source.replay) {
    replayOutputSha256 = hashValue(receipt.replayOutputSha256, 'native replay output SHA-256')
    const [start, trace, replay] = await Promise.all([
      archive.checkedText(source.replay.startModel.sha256, modelLimit), archive.checkedText(source.replay.trace.sha256),
      archive.checkedText(replayOutputSha256),
    ])
    replayActions = checkReplay(start, trace, modelText, JSON.parse(replay), job, spot, profile).actions
  } else if (receipt.replayOutputSha256 !== undefined) {
    throw new Error('Receipt has undeclared replay evidence')
  } else if ((requireReplay && isFlopRoot(spot)) || (requirePreflopReplay && isPreflopSpot(spot))) {
    return undefined
  }
  const model = inspectModel(modelText, job, profile)
  const metrics = validateOutput(JSON.parse(stdout), job, profile, model, replayActions, expectedBackend)
  if (metrics.nashConv > job.threshold.nashConv || JSON.stringify(metrics) !== JSON.stringify(receipt.metrics)) {
    throw new Error('Native metrics do not meet the claimed accepted receipt')
  }
  return { spotKey, resultId, receipt: file, stdoutSha256: stdoutSha, nashConv: metrics.nashConv, units: job.threshold.units,
    replayOutputSha256 }
}

async function parsePins(path: string, catalog: Map<string, Spot>) {
  const data = object(JSON.parse((await bounded(path, metadataLimit)).toString('utf8')), 'audit pins')
  if (data.schema !== 'river-gto-audit-pins/v1') throw new Error('Invalid audit pins schema')
  const pins = new Map<string, string>()
  for (const raw of list(data.pins, 'pins')) {
    const pin = object(raw, 'pin')
    const spotKey = text(pin.spotKey, 'pinned exact spot key')
    if (!catalog.has(spotKey) || pins.has(spotKey)) throw new Error('Unknown or duplicate pinned spot key')
    pins.set(spotKey, hashValue(pin.resultId, 'pinned result ID'))
  }
  return pins
}

async function main() {
  const { values } = parseArgs({ options: { catalog: { type: 'string' }, evidence: { type: 'string', multiple: true },
    output: { type: 'string' }, pins: { type: 'string' }, 'solver-sha256': { type: 'string' },
    'require-complete': { type: 'boolean' }, 'require-replay': { type: 'boolean' },
    'require-preflop-replay': { type: 'boolean' }, help: { type: 'boolean' } } })
  if (values.help) {
    console.log('Usage: bun native/gto/tools/audit.ts --catalog FILE --evidence BATCH_DIR [--evidence BATCH_DIR] --output FILE [--pins FILE] [--solver-sha256 DIGEST] [--require-complete] [--require-replay] [--require-preflop-replay]')
    return
  }
  if (!values.catalog || !values.evidence?.length || !values.output) throw new Error('Specify --catalog, --evidence and --output')
  const destination = resolve(values.output)
  if (destination === resolve(values.catalog) || (values.pins && destination === resolve(values.pins))) {
    throw new Error('Audit output must differ from its inputs')
  }
  const catalogBytes = await bounded(resolve(values.catalog), metadataLimit)
  const catalogSha256 = sha256(catalogBytes)
  const catalog = parseCatalog(JSON.parse(catalogBytes.toString('utf8')))
  const pins = values.pins ? await parsePins(resolve(values.pins), catalog) : new Map<string, string>()
  const pinnedSolver = values['solver-sha256'] === undefined ? undefined : hashValue(values['solver-sha256'], 'pinned audit solver SHA-256')
  const verified = new Map<string, Map<string, Candidate>>()
  const conflicting = new Set<string>()
  const invalidReceipts: { receipt: string; detail: string }[] = []
  let ignoredReceipts = 0
  for (const root of new Set(values.evidence.map((path) => resolve(path)))) {
    const archive = new Archive(root)
    if (!(await stat(root)).isDirectory()) throw new Error('Evidence root is not a directory')
    const files = Array.from(new Bun.Glob('results/*/*.json').scanSync({ cwd: root, absolute: true, onlyFiles: true })).sort()
    if (files.includes(destination)) throw new Error('Audit output must differ from accepted receipts')
    for (const file of files) {
      try {
        const found = await verifyReceipt(archive, file, catalog, catalogSha256, values['require-replay'] ?? false,
          values['require-preflop-replay'] ?? false, pinnedSolver)
        if (!found) {
          ignoredReceipts++
          continue
        }
        if (!verified.has(found.spotKey)) verified.set(found.spotKey, new Map())
        const candidates = verified.get(found.spotKey)!
        const current = candidates.get(found.resultId)
        if (conflicting.has(found.resultId) || (current && (current.stdoutSha256 !== found.stdoutSha256 ||
          current.replayOutputSha256 !== found.replayOutputSha256))) {
          candidates.delete(found.resultId)
          conflicting.add(found.resultId)
          throw new Error('Duplicate result identity has conflicting archived metrics or strategy')
        }
        if (!current) candidates.set(found.resultId, found)
      } catch (error) {
        invalidReceipts.push({ receipt: file, detail: error instanceof Error ? error.message : String(error) })
      }
    }
  }
  const results = [...catalog.keys()].map((spotKey) => {
    const candidates = [...(verified.get(spotKey)?.values() ?? [])].sort((a, b) => a.resultId.localeCompare(b.resultId))
    const pin = pins.get(spotKey)
    const selected = pin ? candidates.find(({ resultId }) => resultId === pin) : candidates.length === 1 ? candidates[0] : undefined
    const status = selected ? 'covered' : pin ? 'invalid_pin' : candidates.length > 1 ? 'ambiguous' : 'uncovered'
    return { spotKey, status, selected, candidates }
  })
  const covered = results.filter(({ status }) => status === 'covered').length
  const counts = { catalog: catalog.size, covered, uncovered: catalog.size - covered,
    ambiguous: results.filter(({ status }) => status === 'ambiguous').length,
    invalidPins: results.filter(({ status }) => status === 'invalid_pin').length,
    invalidReceipts: invalidReceipts.length, ignoredReceipts }
  const report = { schema: 'river-gto-audit/v1', catalogSha256, solverSha256: pinnedSolver, counts, results, invalidReceipts }
  await atomicJSON(destination, report)
  console.log(JSON.stringify({ schema: report.schema, catalogSha256, counts }))
  if (counts.invalidPins || (values['require-complete'] && counts.uncovered)) process.exitCode = 1
}

if (import.meta.main) {
  try {
    await main()
  } catch (error) {
    console.error(`river-gto audit: ${error instanceof Error ? error.message : String(error)}`)
    process.exitCode = 2
  }
}
