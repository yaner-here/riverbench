import { randomUUID } from 'node:crypto'
import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { chmod, copyFile, mkdir, mkdtemp, open, readFile, rename, rm, stat } from 'node:fs/promises'
import { basename, dirname, join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import {
  hashValue, inspectModel, integer, list, object, parseCatalog, parseJob, parseProfiles, resource,
  sha256, sourceProvenance, validateOutput, validateSource, type Job, type JsonObject, type Profile, type Resource, type SolverBackend, type Spot,
} from './batch-validation.ts'
import { checkReplay, isFlopRoot, isPreflopSpot } from './replay-validation.ts'

const protocol = 'river-gto-batch/v1'
const resultSchema = 'river-gto-result/v1'
const maxModelBytes = 512 * 1024 * 1024
const maxMetadataBytes = 128 * 1024 * 1024
const maxStdoutBytes = 512 * 1024 * 1024
const maxStderrBytes = 64 * 1024

function describe(error: unknown) {
  return error instanceof Error ? error.message : String(error)
}

export async function hashFile(path: string) {
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(path)) hash.update(chunk)
  return hash.digest('hex')
}

async function fileText(path: string, max: number) {
  const metadata = await stat(path)
  if (!metadata.isFile() || metadata.size > max) throw new Error(`File is not regular or exceeds ${max} bytes`)
  return readFile(path, 'utf8')
}

async function syncDirectory(path: string) {
  if (process.platform === 'win32') return
  const directory = await open(path, 'r')
  try {
    await directory.sync()
  } finally {
    await directory.close()
  }
}

async function atomicFile(destination: string, fill: (file: string) => Promise<unknown>) {
  const directory = dirname(destination)
  await mkdir(directory, { recursive: true })
  const scratch = join(directory, `.pending-${randomUUID()}`)
  try {
    await fill(scratch)
    const handle = await open(scratch, 'r+')
    try {
      await handle.sync()
    } finally {
      await handle.close()
    }
    await rename(scratch, destination)
    await syncDirectory(directory)
  } finally {
    await rm(scratch, { force: true })
  }
}

export function atomicJSON(path: string, data: unknown) {
  return atomicFile(path, async (scratch) => {
    const handle = await open(scratch, 'wx')
    try {
      await handle.writeFile(`${JSON.stringify(data)}\n`)
    } finally {
      await handle.close()
    }
  })
}

class Evidence {
  private readonly staged = new Map<string, Promise<string>>()

  constructor(private readonly root: string) {}

  path(hash: string) {
    return join(this.root, 'evidence', 'sha256', hash.slice(0, 2), hash)
  }

  stage(base: string, file: Resource) {
    const source = resolve(base, file.path)
    const key = `${file.sha256}:${source}`
    if (!this.staged.has(key)) this.staged.set(key, this.copy(source, file.sha256, this.path(file.sha256)))
    return this.staged.get(key)!
  }

  async copy(source: string, expected: string, destination: string, executable = false) {
    const sourceStat = await stat(source)
    if (!sourceStat.isFile()) throw new Error('Evidence input must be a regular file')
    if (await hashFile(source) !== expected) throw new Error(`Evidence SHA-256 mismatch for ${basename(source)}`)
    if (await exists(destination) && await hashFile(destination) === expected) return destination
    await atomicFile(destination, async (scratch) => {
      await copyFile(source, scratch)
      if (await hashFile(scratch) !== expected) throw new Error('Evidence input changed while being staged')
      if (executable && process.platform !== 'win32') await chmod(scratch, 0o755)
    })
    return destination
  }
}

async function exists(path: string) {
  try {
    await stat(path)
    return true
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false
    throw error
  }
}

async function execute(
  binary: string, args: string[], workspace: string, timeoutMs?: number,
): Promise<{ exitCode: number; timedOut: boolean; stdout: string; stderr: string }> {
  const stdout = join(workspace, 'stdout')
  const stderr = join(workspace, 'stderr')
  const out = await open(stdout, 'wx')
  const err = await open(stderr, 'wx')
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    const child = Bun.spawn([binary, ...args], { stdin: 'ignore', stdout: out.fd, stderr: err.fd })
    let timedOut = false
    if (timeoutMs !== undefined) {
      timer = setTimeout(() => {
        timedOut = true
        child.kill('SIGKILL')
      }, timeoutMs)
    }
    const exitCode = await child.exited
    return { exitCode, timedOut, stdout, stderr }
  } finally {
    clearTimeout(timer)
    await out.close()
    await err.close()
  }
}

class JobFailure extends Error {
  constructor(readonly status: 'invalid' | 'solver_failed' | 'threshold_failed', message: string) {
    super(message)
  }
}

type JobReport = {
  spotKey: string
  status: 'accepted' | 'reused' | JobFailure['status']
  detail?: string
  receipt?: string
  nashConv?: number
}
type Context = {
  base: string
  output: string
  evidence: Evidence
  solver: string
  solverSha256: string
  profileListingSha256: string
  manifestSha256: string
  catalogSha256: string
  catalogReference: string
  catalog: Map<string, Spot>
  profiles: Map<string, Profile>
  defaultBackend?: SolverBackend
  requireReplay: boolean
  requirePreflopReplay: boolean
  timeoutMs?: number
}

async function runJob(job: Job, ctx: Context): Promise<JobReport> {
  const { spotKey } = job
  const directoryKey = sha256(spotKey)
  const selectedBackend: SolverBackend = job.backend ?? ctx.defaultBackend ?? 'solve'
  const recordBackend = job.backend !== undefined || ctx.defaultBackend === 'compact' || ctx.defaultBackend === 'sample'
  const identity = {
    schema: resultSchema,
    spotKey,
    profile: job.profile,
    depth: job.depth,
    actorSeat: job.actorSeat,
    ...(job.actorPos !== undefined && { actorPos: job.actorPos }),
    ...(recordBackend && { backend: selectedBackend }),
    ...(job.sample !== undefined && { sample: job.sample }),
    ...(job.compact !== undefined && { compact: job.compact }),
    threshold: job.threshold,
    modelSha256: job.model.sha256,
    sourceSha256: job.source.sha256,
    sourceReference: job.source.reference,
    catalogSha256: ctx.catalogSha256,
    catalogReference: ctx.catalogReference,
    solverSha256: ctx.solverSha256,
  }
  const resultId = sha256(JSON.stringify(identity))
  const resultFile = join(ctx.output, 'results', directoryKey, `${resultId}.json`)
  const attemptFile = join(ctx.output, 'attempts', directoryKey, `${resultId}.json`)
  let stderrEvidence: string | undefined
  let stdoutEvidence: string | undefined
  let replayOutputSha256: string | undefined
  let failedNashConv: number | undefined
  try {
    const spot = ctx.catalog.get(spotKey)
    if (!spot || (spot.actorPos !== undefined && spot.actorPos !== job.actorPos)) {
      throw new JobFailure('invalid', 'Exact spot key or catalog actor position mismatch')
    }
    const profile = ctx.profiles.get(job.profile)
    if (!profile || !profile.depths.has(job.depth) || job.actorSeat >= profile.seats) {
      throw new JobFailure('invalid', 'Profile, depth or actor seat is outside native catalog bounds')
    }
    const modelPath = await ctx.evidence.stage(ctx.base, job.model)
    const finalText = await fileText(modelPath, maxModelBytes)
    const model = inspectModel(finalText, job, profile)
    const sourcePath = await ctx.evidence.stage(ctx.base, job.source)
    const source = validateSource(JSON.parse(await fileText(sourcePath, maxMetadataBytes)), job)
    const sourceBase = dirname(resolve(ctx.base, job.source.path))
    if (ctx.requireReplay && isFlopRoot(spot) && !source.replay) throw new Error('Exact flop root requires native replay evidence')
    if (ctx.requirePreflopReplay && isPreflopSpot(spot) && !source.replay) throw new Error('Exact preflop decision requires native replay evidence')
    await Promise.all(source.attachments.map((attachment) => ctx.evidence.stage(sourceBase, attachment)))
    const replay = source.replay && await (async () => {
      const [startPath, tracePath] = await Promise.all([
        ctx.evidence.stage(sourceBase, source.replay!.startModel), ctx.evidence.stage(sourceBase, source.replay!.trace),
      ])
      const [start, trace] = await Promise.all([fileText(startPath, maxModelBytes), fileText(tracePath, maxMetadataBytes)])
      return { startPath, tracePath, validate: (report: unknown) => checkReplay(start, trace, finalText, report, job, spot, profile) }
    })()
    const assertions = { identity, provenance: sourceProvenance(source) }
    const verify = async (rawOutput: string, replayActions?: readonly string[]) => {
      const metrics = validateOutput(JSON.parse(await fileText(rawOutput, maxStdoutBytes)), job, profile, model, replayActions, selectedBackend)
      if (metrics.nashConv > job.threshold.nashConv) {
        failedNashConv = metrics.nashConv
        throw new JobFailure('threshold_failed', 'Measured NashConv exceeds the spot threshold')
      }
      return metrics
    }

    if (await exists(resultFile)) {
      try {
        const old = object(JSON.parse(await fileText(resultFile, maxMetadataBytes)), 'stored result')
        if (old.schema !== resultSchema || old.status !== 'accepted' || old.resultId !== resultId ||
          JSON.stringify(old.assertions) !== JSON.stringify(assertions)) throw new Error('Stored result identity mismatch')
        const priorManifest = hashValue(old.manifestSha256, 'stored manifest SHA-256')
        const priorListing = hashValue(old.profileListingSha256, 'stored native profile listing SHA-256')
        if (priorListing !== ctx.profileListingSha256 || (priorManifest !== ctx.manifestSha256 &&
          await hashFile(ctx.evidence.path(priorManifest)) !== priorManifest)) throw new Error('Stored manifest or native profile listing checksum mismatch')
        const saved = hashValue(old.stdoutSha256, 'stored native output SHA-256')
        const rawOutput = ctx.evidence.path(saved)
        if (await hashFile(rawOutput) !== saved) throw new Error('Stored solver output checksum mismatch')
        if (old.stderrSha256 !== undefined) {
          const diagnostic = hashValue(old.stderrSha256, 'stored native diagnostic SHA-256')
          if (await hashFile(ctx.evidence.path(diagnostic)) !== diagnostic) throw new Error('Stored solver diagnostic checksum mismatch')
        }
        let replayActions: readonly string[] | undefined
        if (replay) {
          const replayDigest = hashValue(old.replayOutputSha256, 'stored replay output SHA-256')
          const replayPath = ctx.evidence.path(replayDigest)
          if (await hashFile(replayPath) !== replayDigest) throw new Error('Stored replay output checksum mismatch')
          replayActions = replay.validate(JSON.parse(await fileText(replayPath, maxMetadataBytes))).actions
        } else if (old.replayOutputSha256 !== undefined) {
          throw new Error('Stored receipt has undeclared replay evidence')
        }
        const metrics = await verify(rawOutput, replayActions)
        if (JSON.stringify(old.metrics) !== JSON.stringify(metrics)) throw new Error('Stored evidence metrics mismatch')
        return { spotKey, status: 'reused', receipt: resultFile, nashConv: metrics.nashConv }
      } catch {
        const quarantine = join(ctx.output, 'invalid-receipts', directoryKey, `${resultId}-${randomUUID()}.json`)
        await mkdir(dirname(quarantine), { recursive: true })
        await rename(resultFile, quarantine)
      }
    }

    const workspace = await mkdtemp(join(ctx.output, '.job-'))
    try {
      let replayActions: readonly string[] | undefined
      if (replay) {
        const replayWorkspace = join(workspace, 'replay')
        await mkdir(replayWorkspace)
        const played = await execute(ctx.solver, ['replay', replay.startPath, replay.tracePath], replayWorkspace, ctx.timeoutMs)
        if (played.timedOut) throw new Error('Native public replay exceeded the configured timeout')
        if (played.exitCode !== 0) {
          const detail = (await fileText(played.stderr, maxStderrBytes)).trim().slice(0, 1000)
          throw new Error(`Native public replay rejected the trace${detail ? `: ${detail}` : ''}`)
        }
        replayActions = replay.validate(JSON.parse(await fileText(played.stdout, maxMetadataBytes))).actions
        replayOutputSha256 = await hashFile(played.stdout)
        await ctx.evidence.stage(replayWorkspace, { path: played.stdout, sha256: replayOutputSha256 })
      }
      const solverArgs = selectedBackend === 'sample'
        ? (() => {
            if (!job.sample) throw new JobFailure('invalid', 'Sample backend requires sample configuration on job')
            const args = ['sample', modelPath, String(job.sample.seed)]
            if (job.sample.uniformPrivate) args.push('--uniform-private')
            if (job.sample.algorithm) args.push('--algorithm', job.sample.algorithm)
            if (job.sample.initialStreetOnly) args.push('--initial-street-only')
            if (job.sample.abstraction === 'canonical') args.push('--canonical')
            else if (job.sample.abstraction === 'bucketed') args.push('--buckets', String(job.sample.buckets ?? 64))
            else if (job.sample.abstraction === 'canonical_preflop') args.push('--postflop-buckets', String(job.sample.buckets ?? 64))
            args.push('--eval', String(job.sample.evalIterations))
            return args
          })()
        : selectedBackend === 'compact'
          ? (() => {
              const args = ['compact', modelPath]
              if (job.compact?.singlePrecision) args.push('--float')
              if (job.compact?.compressRunouts) args.push('--compress-runouts')
              if (job.compact?.initialStreetOnly) args.push('--initial-street-only')
              if (job.compact?.maxCells !== undefined) args.push('--max-cells', String(job.compact.maxCells))
              return args
            })()
          : [selectedBackend, modelPath]
      const executed = await execute(ctx.solver, solverArgs, workspace, ctx.timeoutMs)
      if (await exists(executed.stderr) && (await stat(executed.stderr)).size <= maxStderrBytes) {
        stderrEvidence = await hashFile(executed.stderr)
        await ctx.evidence.stage(workspace, { path: executed.stderr, sha256: stderrEvidence })
      }
      if (executed.timedOut) throw new JobFailure('solver_failed', 'Native solver exceeded the configured timeout')
      if (executed.exitCode !== 0) {
        const stderr = stderrEvidence ? (await fileText(executed.stderr, maxStderrBytes)).trim().slice(0, 1000) : ''
        throw new JobFailure('solver_failed', `Native solver exit ${executed.exitCode}${stderr ? `: ${stderr}` : ''}`)
      }
      if ((await stat(executed.stdout)).size > maxStdoutBytes) throw new JobFailure('solver_failed', 'Native solver output exceeds size limit')
      stdoutEvidence = await hashFile(executed.stdout)
      await ctx.evidence.stage(workspace, { path: executed.stdout, sha256: stdoutEvidence })
      const metrics = await verify(executed.stdout, replayActions)
      await atomicJSON(resultFile, { schema: resultSchema, resultId, status: 'accepted', assertions, metrics,
        manifestSha256: ctx.manifestSha256, profileListingSha256: ctx.profileListingSha256,
        stdoutSha256: stdoutEvidence, stderrSha256: stderrEvidence, replayOutputSha256 })
      return { spotKey, status: 'accepted', receipt: resultFile, nashConv: metrics.nashConv }
    } finally {
      await rm(workspace, { recursive: true, force: true })
    }
  } catch (err) {
    const status = err instanceof JobFailure ? err.status : 'invalid'
    const detail = describe(err)
    await atomicJSON(attemptFile, { schema: 'river-gto-attempt/v1', resultId, identity, status, detail,
      stdoutSha256: stdoutEvidence, stderrSha256: stderrEvidence, replayOutputSha256, nashConv: failedNashConv })
    return { spotKey, status, detail, nashConv: failedNashConv }
  }
}

function decimalOption(input: string, label: string, max: number) {
  if (!/^[1-9][0-9]*$/.test(input)) throw new Error(`${label} must be a positive integer`)
  const value = integer(Number(input), label, 1)
  if (value > max) throw new Error(`${label} must be at most ${max}`)
  return value
}

async function mapConcurrent<T, R>(items: T[], concurrency: number, fn: (item: T) => Promise<R>) {
  const output = new Array<R>(items.length)
  let next = 0
  await Promise.all(Array.from({ length: Math.min(items.length, concurrency) }, async () => {
    while (next < items.length) {
      const i = next++
      output[i] = await fn(items[i]!)
    }
  }))
  return output
}

async function main() {
  const { values } = parseArgs({ options: {
    manifest: { type: 'string' }, solver: { type: 'string' }, output: { type: 'string' },
    jobs: { type: 'string', default: '1' }, backend: { type: 'string' }, 'timeout-ms': { type: 'string' },
    'require-complete': { type: 'boolean' }, 'require-replay': { type: 'boolean' },
    'require-preflop-replay': { type: 'boolean' }, help: { type: 'boolean' },
  } })
  if (values.help) {
    console.log('Usage: bun scripts/gto/batch.ts --manifest FILE --solver FILE --output DIR [--jobs N] [--backend solve|compact] [--timeout-ms N] [--require-complete] [--require-replay] [--require-preflop-replay]')
    return
  }
  if (!values.manifest || !values.solver || !values.output) throw new Error('Specify --manifest, --solver and --output')
  let defaultBackend: SolverBackend | undefined
  if (values.backend !== undefined) {
    if (values.backend !== 'solve' && values.backend !== 'compact' && values.backend !== 'sample') {
      throw new Error('--backend must be solve, compact or sample')
    }
    defaultBackend = values.backend
  }
  const concurrency = decimalOption(values.jobs, 'jobs', 64)
  const timeoutMs = values['timeout-ms'] === undefined ? undefined : decimalOption(values['timeout-ms'], 'timeout-ms', 2_147_483_647)
  const output = resolve(values.output)
  await mkdir(output, { recursive: true })
  const evidence = new Evidence(output)
  const manifestPath = resolve(values.manifest)
  const base = dirname(manifestPath)
  const manifestSha256 = await hashFile(manifestPath)
  const manifestInput = await evidence.stage(base, { path: manifestPath, sha256: manifestSha256 })
  const manifest = object(JSON.parse(await fileText(manifestInput, maxMetadataBytes)), 'manifest')
  if (manifest.schema !== protocol) throw new Error('Unsupported batch manifest schema')
  const catalogResource = resource(manifest.catalog, 'catalog', true)
  const catalogInput = await evidence.stage(base, catalogResource)
  const catalog = parseCatalog(JSON.parse(await fileText(catalogInput, maxMetadataBytes)))
  const jobs = list(manifest.jobs, 'manifest jobs').map(parseJob)
  if (new Set(jobs.map(({ spotKey }) => spotKey)).size !== jobs.length) throw new Error('Duplicate job spot key')
  const solver = resolve(values.solver)
  const solverSha256 = await hashFile(solver)
  if (manifest.solverSha256 !== undefined && hashValue(manifest.solverSha256, 'solver SHA-256') !== solverSha256) {
    throw new Error('Native solver SHA-256 differs from the manifest')
  }
  const stagedSolver = await evidence.copy(solver, solverSha256,
    join(output, 'evidence', 'solvers', solverSha256, basename(solver)), true)
  const workspace = await mkdtemp(join(output, '.profiles-'))
  let profiles: Map<string, Profile>
  let profileListingSha256: string
  try {
    const probe = await execute(stagedSolver, ['--profiles'], workspace, timeoutMs)
    if (probe.exitCode !== 0 || probe.timedOut) throw new Error('Native solver failed to list profiles')
    profiles = parseProfiles(await fileText(probe.stdout, maxStderrBytes))
    profileListingSha256 = await hashFile(probe.stdout)
    await evidence.stage(workspace, { path: probe.stdout, sha256: profileListingSha256 })
    for (const spot of catalog.values()) {
      if (!profiles.get(spot.profile)?.depths.has(spot.depth)) throw new Error(`Catalog has an unsupported profile or depth: ${spot.spotKey}`)
    }
  } finally {
    await rm(workspace, { recursive: true, force: true })
  }
  const context: Context = { base, output, evidence, solver: stagedSolver, solverSha256, profileListingSha256, manifestSha256,
    catalogSha256: catalogResource.sha256, catalogReference: catalogResource.reference, catalog, profiles, defaultBackend,
    requireReplay: values['require-replay'] ?? false, requirePreflopReplay: values['require-preflop-replay'] ?? false, timeoutMs }
  const results = await mapConcurrent(jobs, concurrency, (job) => runJob(job, context))
  const accepted = results.filter(({ status }) => status === 'accepted' || status === 'reused').length
  const reused = results.filter(({ status }) => status === 'reused').length
  const failed = results.length - accepted
  const counts = { catalog: catalog.size, planned: jobs.length, accepted, reused, failed, uncovered: catalog.size - accepted }
  const summary: JsonObject = { schema: 'river-gto-run/v1', manifestSha256, solverSha256, catalogSha256: catalogResource.sha256,
    counts, results }
  await atomicJSON(join(output, 'runs', `${manifestSha256}.json`), summary)
  console.log(JSON.stringify(summary))
  if (failed > 0 || (values['require-complete'] && counts.uncovered > 0)) process.exitCode = 1
}

if (import.meta.main) {
  try {
    await main()
  } catch (error) {
    console.error(`river-gto batch: ${describe(error)}`)
    process.exitCode = 2
  }
}
