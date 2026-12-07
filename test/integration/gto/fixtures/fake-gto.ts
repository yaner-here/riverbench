import { appendFileSync } from 'node:fs'
import { basename } from 'node:path'

const [command, modelPath] = process.argv.slice(2)
const profile = 'CashHuGeneral_HuNL100R100'
if (command === '--profiles') {
  console.log(`${profile}\tnlhe\t2\t50\t100\t200`)
  process.exit(0)
}
if (command !== 'solve' || !modelPath) process.exit(2)

const trace = process.env.FAKE_GTO_TRACE
if (trace) appendFileSync(trace, `${basename(modelPath)}\n`)
const kind = JSON.parse(process.env.FAKE_GTO_CASES ?? '{}')[basename(modelPath)] ?? 'valid'
if (kind === 'exit-error') {
  console.error('intentional test solver failure')
  process.exit(2)
}
if (kind === 'invalid-json') {
  console.log('{broken')
  process.exit(0)
}

const model = await Bun.file(modelPath).text()
const field = (name: string) => model.split(/\r?\n/).find(line => line.startsWith(`${name} `))!.split(' ').slice(1)
const [, depth, chipsPerBb] = field('mode')
const [iterations, threads] = field('limits')
const [actorSeat] = field('state')
const [, ...board] = field('board')
const encodeCard = (card: string) => '23456789TJQKA'.indexOf(card[0]!) * 4 + 'cdhs'.indexOf(card[1]!)
const nashConv = kind === 'above-threshold' ? .02 : .01
const ownCards = field('hand').slice(1).map(encodeCard).sort((a, b) => a - b)
const rootHistory = `/${board.map(encodeCard).join('/')}`
const root = `${ownCards.join(',')},|${rootHistory}${kind === 'nonroot' ? '/0=check' : ''}`
const row = {
  player: kind === 'wrong-actor' ? 1 : Number(actorSeat),
  information_set: root,
  actions: ['check', 'raise:10'],
  probabilities: kind === 'invalid-probabilities' ? [.75, .75] : [.75, .25],
  reach: kind === 'invalid-zero-reach' ? 0 : 1,
  counterfactual_reach: kind === 'invalid-counterfactual-reach' ? .5 : 1,
  action_evs: kind === 'invalid-action-ev' ? [null, 0] : [-nashConv / .75, 0],
}
console.log(JSON.stringify({
  schema: kind === 'sampled-output' ? 'river-gto-sampled/v1' : 'river-gto-exact/v1',
  profile: kind === 'wrong-profile' ? 'HuSngGeneral_Hu20' : profile,
  variant: 'nlhe',
  depth_bb: Number(depth),
  chips_per_bb: Number(chipsPerBb),
  utility: 'chip_ev',
  utility_units: kind === 'wrong-units' ? 'prize_units' : 'chips',
  iterations: Number(iterations),
  threads_requested: Number(threads),
  threads_used: 2,
  nodes: 24,
  nash_conv: kind === 'inconsistent-nashconv' ? 0 : nashConv,
  expected_utilities: [-nashConv, nashConv],
  best_response_utilities: [0, nashConv],
  strategy: kind === 'duplicate-row' ? [row, row] : [row],
}))
