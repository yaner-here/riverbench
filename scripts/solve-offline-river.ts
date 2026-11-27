import { createHash } from 'node:crypto'
import { copyFileSync, constants, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { solveOmahaRiver, solveTree } from '../app/data/reference/river.js'

const usage = 'Usage: bun scripts/solve-offline-river.ts <input.json> <new-output-directory>'
const offlineWorkLimit = 1_500_000_000

function sha256(data: Uint8Array | string): string {
  return createHash('sha256').update(data).digest('hex')
}

function parseJob(bytes: Uint8Array) {
  const job = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes))
  // Require the full game model; the interactive solver's defaults would change it.
  if (job?.schemaVersion !== 1 || typeof job.source !== 'string' || !job.source.trim()) {
    throw new Error('Expected schemaVersion 1 and a description of the input source')
  }
  if (typeof job.maxNashConvBb !== 'number' || !Number.isFinite(job.maxNashConvBb) || job.maxNashConvBb <= 0) {
    throw new Error('maxNashConvBb must be a finite positive number')
  }
  const variant = job.variant === undefined ? 'nlholdem' : job.variant
  if (variant !== 'nlholdem' && variant !== 'plo4' && variant !== 'plo5') {
    throw new Error('variant must be nlholdem, plo4, or plo5')
  }
  const model = job.model
  const fields = ['board', 'oop', 'ip', 'pot', 'stack', 'betSizes', 'raiseSizes', 'maxRaises', 'iterations']
  if (variant !== 'nlholdem') fields.push('minBet')
  if (!model || typeof model !== 'object' || Array.isArray(model) ||
    Object.keys(model).length !== fields.length || !fields.every((field) => Object.hasOwn(model, field)) ||
    typeof model.board !== 'string' || typeof model.oop !== 'string' || typeof model.ip !== 'string' ||
    ![model.pot, model.stack, model.maxRaises, model.iterations].every(Number.isFinite) ||
    (variant !== 'nlholdem' && !Number.isFinite(model.minBet)) ||
    !Array.isArray(model.betSizes) || !Array.isArray(model.raiseSizes)) {
    throw new Error('Expected an explicit unlocked heads-up river model with no extra fields')
  }
  return { source: job.source, maxNashConvBb: job.maxNashConvBb, variant, model }
}

function run(inputPath: string, outputDir: string): number {
  const input = readFileSync(inputPath)
  const job = parseJob(input)
  const started = performance.now()
  mkdirSync(outputDir)
  const inputSha256 = sha256(input)
  const archivedInput = join(outputDir, 'input.json')
  writeFileSync(archivedInput, input, { flag: 'wx' })

  const enginePaths = [
    'reference/river.js', 'reference/river-model.js', 'reference/omaha-range.js',
    'public/poker.js', 'public/wasm-solver.ts', 'public/river-gto.wasm',
  ]
  const solverFiles = Object.fromEntries(enginePaths.map((path) => {
    const from = join(import.meta.dir, '../app/data', path)
    const to = join(outputDir, 'engine', path)
    mkdirSync(join(to, '..'), { recursive: true })
    copyFileSync(from, to, constants.COPYFILE_EXCL)
    return [path, sha256(readFileSync(to))]
  }))
  const options = { workLimit: offlineWorkLimit }
  const raw = job.variant === 'nlholdem'
    ? solveTree(job.model, options)
    : solveOmahaRiver(job.model, job.variant, options)
  if (!Number.isFinite(raw.nashConv) || raw.nashConv < 0 || !Number.isFinite(raw.oopValue)) {
    throw new Error('Solver returned invalid numerical metrics')
  }
  const rawJson = `${JSON.stringify(raw)}\n`
  writeFileSync(join(outputDir, 'raw-solve.json'), rawJson, { flag: 'wx' })
  const passed = raw.nashConv <= job.maxNashConvBb
  const report = {
    schemaVersion: 1,
    source: job.source,
    game: job.variant === 'nlholdem'
      ? 'heads-up-no-limit-holdem-river-zero-rake'
      : `heads-up-pot-limit-${job.variant}-river-zero-rake`,
    solver: raw.version,
    solverFiles,
    runtime: `Bun ${Bun.version}`,
    inputSha256,
    rawSha256: sha256(rawJson),
    maxNashConvBb: job.maxNashConvBb,
    nashConvBb: raw.nashConv,
    passed,
    iterations: raw.iterations,
    legalMatchups: raw.matchups,
    decisionNodes: raw.nodes.filter((node) => node.actor != null).length,
    work: raw.work,
    rawBytes: Buffer.byteLength(rawJson),
    elapsedMs: performance.now() - started,
    peakRssKiB: process.resourceUsage().maxRSS,
  }
  const reportJson = `${JSON.stringify(report, null, 2)}\n`
  writeFileSync(join(outputDir, 'report.json'), reportJson, { flag: 'wx' })
  process.stdout.write(reportJson)
  return passed ? 0 : 2
}

const [inputPath, outputDir, ...extra] = Bun.argv.slice(2)
if (inputPath === '--help' && !outputDir) {
  console.log(usage)
} else if (!inputPath || !outputDir || extra.length) {
  console.error(usage)
  process.exitCode = 1
} else {
  try {
    process.exitCode = run(inputPath, outputDir)
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error))
    process.exitCode = 1
  }
}
