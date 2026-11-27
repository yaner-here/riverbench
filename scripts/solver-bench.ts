import { solveFlop } from '../app/data/reference/flop.js'
import { solveTree } from '../app/data/reference/river.js'
import { solveTurn } from '../app/data/reference/turn.js'

const weighted = { oop: 'AsAh:0.35 3s3h', ip: 'KsKh QsQh:0.65', pot: 10, stack: 25 }
const fixtures = {
  river: () =>
    solveTree({
      ...weighted,
      board: '2c 7d Jc 3c Qd',
      betSizes: [4, 8],
      raiseSizes: [12, 25],
      maxRaises: 1,
      iterations: 350,
    }),
  turn: () =>
    solveTurn({
      ...weighted,
      board: '2c 7d Jc 3c',
      turnBets: [4],
      riverBets: [5],
      iterations: 120,
    }),
  'flop-expanded': () =>
    solveFlop(
      {
        ...weighted,
        board: '2c 7d Jc',
        flopBets: [],
        turnBets: [4],
        riverBets: [5],
        iterations: 35,
      },
      { expandedTree: true },
    ),
} as const
const usage = 'Usage: bun run solver:bench <river|turn|flop-expanded> [repeats: 1–5]'

const [name, repeatArg, ...unknown] = Bun.argv.slice(2)
if (name === '--help' && repeatArg === undefined) {
  console.log(usage)
} else if (
  !name ||
  !Object.hasOwn(fixtures, name) ||
  unknown.length ||
  (repeatArg !== undefined && !/^[1-5]$/.test(repeatArg))
) {
  console.error(usage)
  process.exitCode = 1
} else {
  const repeats = repeatArg === undefined ? 1 : Number(repeatArg)
  const solve = fixtures[name as keyof typeof fixtures]
  function sample() {
    const start = performance.now()
    const r = solve()
    const ms = performance.now() - start
    return {
      ms,
      result: {
        solverVersion: r.version,
        iterations: r.iterations,
        nodes: r.nodes.length,
        matchups: r.matchups,
        work: r.work,
        nashConvBB: r.nashConv,
        oopEVBB: r.oopValue,
      },
    }
  }
  const first = sample()
  const samplesMs = [first.ms]
  const signature = JSON.stringify(first.result)
  for (let i = 1; i < repeats; i++) {
    const next = sample()
    if (JSON.stringify(next.result) !== signature) {
      throw Error('Inconsistent solver result across repetitions')
    }
    samplesMs.push(next.ms)
  }
  const sorted = samplesMs.slice().sort((a, b) => a - b)
  const median = (sorted[Math.floor((repeats - 1) / 2)] + sorted[Math.floor(repeats / 2)]) / 2
  console.log(
    JSON.stringify(
      {
        fixture: name,
        bunVersion: Bun.version,
        platform: process.platform,
        arch: process.arch,
        ...first.result,
        repeats,
        samplesMs: samplesMs.map((n) => Number(n.toFixed(3))),
        medianMs: Number(median.toFixed(3)),
        processPeakRssKiB: process.resourceUsage().maxRSS,
      },
      null,
      2,
    ),
  )
}
