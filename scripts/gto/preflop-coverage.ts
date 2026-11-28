import { closeSync, mkdirSync, openSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import basePaths from './preflop-base-paths.json' with { type: 'json' }
import { sha256 } from './batch-validation.ts'
import { emitProfileGtoModel, emitProfileReplayTrace, getProfileSpec, type EmitModelOptions, type ProfileSpec, type SizeSpec } from '../../app/data/gto/profile-specs.ts'

const representativeSizes = [2, 2.1, 2.25, 2.5, 3, 3.5, 4, 6.5, 7, 7.5, 8, 8.5, 9, 9.5, 10, 10.5, 11, 13, 14, 19, 21, 22, 24, 36]
export const coverageFeatures = ['multiway_call', 'squeeze', 'four_bet', 'all_in_response'] as const
type Feature = typeof coverageFeatures[number]
type Step = { kind: 'act'; seatPos: string; action: string }

export interface PublicReplay {
  actor_seat: number
  actor_pos: string
  pot: number
  current_bet: number
  last_full_raise: number
  initial_street_raises: number
  external_dead_pot: number
  action_history: string
  actions: string[]
  seats: {
    position: string
    stack: number
    committed: number
    street_committed: number
    dead_committed: number
    last_acted_bet: number | null
    folded: boolean
  }[]
}

interface Decision {
  tokens: string[]
  steps: Step[]
  state: PublicReplay
}

export interface CoverageSpot {
  spotKey: string
  actorPos: string
  actorSeat: number
  livePositions: string[]
  publicPotBb: number
  history: string
  steps: Step[]
  tokens: string[]
  actions: string[]
  legacyActions: string[]
  features: Feature[]
  base: boolean
}

export interface CoverageGroup {
  id: string
  spec: ProfileSpec
  depth: number
  bb: number
  modelPath: string
  modelSha256: string
  spots: CoverageSpot[]
  baseCount: number
  iterations: number
  evalIterations: number
  buckets: number
}

export function coverageModelOptions(spec: ProfileSpec, depth: number, iterations: number, threads: number): EmitModelOptions {
  return {
    profileId: spec.id, depthBb: depth, iterations, threads,
    maxNodes: 2_500_000, maxWork: 250_000_000_000, algorithm: 'cfr_plus',
    streetOverrides: {
      0: { maxRaises: spec.streets[0].maxRaises, raises: [], oopRaises: null, ipRaises: null },
      1: { maxRaises: 0, oopBets: [], ipBets: spec.potLimit ? [{ kind: 'pot', fraction: 0.75 }] : [{ kind: 'pot', fraction: 0.75 }, { kind: 'allin' }], raises: [] },
      2: { maxRaises: 0, bets: [], raises: [] },
      3: { maxRaises: 0, bets: [], raises: [] },
    },
  }
}

export function replayDecision(bin: string, model: string, tracePath: string, spec: ProfileSpec, steps: Step[], actorPos?: string) {
  writeFileSync(tracePath, emitProfileReplayTrace({
    profileId: spec.id, steps, stop: { street: 'preflop', expectedActorPos: actorPos },
  }))
  // Redirect to a file so repeated synchronous replays can read stdout after the child closes it on Windows.
  const stdoutPath = tracePath + '.json'
  const stdout = openSync(stdoutPath, 'w')
  const result = (() => {
    try { return Bun.spawnSync([bin, 'replay', model, tracePath], { stdin: 'ignore', stdout, stderr: 'pipe' }) }
    finally { closeSync(stdout) }
  })()
  if (result.exitCode !== 0) {
    const reason = result.stderr.toString().trim()
    if (reason === 'river-gto: replay target has no pending decision') return
    throw new Error(`Native replay failed for ${spec.id} ${steps.map(step => step.action).join('/')}: ${reason || result.exitCode}`)
  }
  return JSON.parse(readFileSync(stdoutPath, 'utf8')) as PublicReplay
}

function legacyLabel(state: PublicReplay, action: string, bb: number): string {
  if (action === 'fold') return 'F'
  if (action === 'call') return 'C'
  if (action === 'check') return 'X'
  const amount = Number(action.slice(6))
  const seat = state.seats[state.actor_seat]!
  return amount === seat.stack + seat.street_committed ? 'RAI' : `R${amount / bb}`
}

function classify(node: Decision): Feature[] {
  const { tokens, state } = node
  const open = tokens.findIndex(token => token.startsWith('R'))
  const later = tokens.slice(open + 1)
  const reraise = later.findIndex(token => token.startsWith('R'))
  const features: Feature[] = []
  if (open >= 0 && later.filter(token => token === 'C').length >= 2) features.push('multiway_call')
  if (open >= 0 && reraise >= 0 && later.slice(0, reraise).includes('C')) features.push('squeeze')
  if (tokens.filter(token => token.startsWith('R')).length >= 3) features.push('four_bet')
  if (tokens.includes('RAI') || state.seats.some(seat => !seat.folded && seat.stack === 0)) features.push('all_in_response')
  return features
}

export function prepareCoverageGroup(bin: string, dir: string, spec: ProfileSpec, depth: number, threads: number): CoverageGroup {
  mkdirSync(dir, { recursive: true })
  const id = `${spec.id}__d${depth}`
  const bb = spec.defaultChipsPerBb
  const base = (basePaths as Record<string, string[]>)[`${spec.id}|${depth}`] ?? []
  const seeds = new Map(base.map(entry => {
    const [line, actor] = entry.split(':') as [string, string]
    return [line, actor]
  }))
  if (seeds.size !== base.length) throw new Error(`Duplicate base paths for ${id}`)
  const sizes = new Set([...representativeSizes, spec.openSizeBb])
  for (const line of seeds.keys()) {
    for (const token of line.split('-')) if (/^R\d/.test(token)) sizes.add(Number(token.slice(1)))
  }
  const raises: SizeSpec[] = [...sizes].filter(n => n > 0 && n < depth).map(n => ({ kind: 'bb', bb: n }))
  if (spec.potLimit) raises.push({ kind: 'pot', fraction: 1 })
  raises.push({ kind: 'allin' })
  const auditModel = join(dir, 'replay.gto')
  const tracePath = join(dir, 'replay.trace')
  writeFileSync(auditModel, emitProfileGtoModel({
    profileId: spec.id, depthBb: depth, iterations: 1, threads: 1,
    streetOverrides: { 0: { maxRaises: spec.streets[0].maxRaises, raises, oopRaises: null, ipRaises: null } },
  }))
  const visited = new Map<string, Decision | undefined>()
  function visit(tokens: string[], steps: Step[]): Decision | undefined {
    const line = tokens.join('-')
    if (visited.has(line)) return visited.get(line)
    const state = replayDecision(bin, auditModel, tracePath, spec, steps)
    const node = state ? { tokens, steps, state } : undefined
    visited.set(line, node)
    return node
  }
  function follow(node: Decision, token: string): Decision | undefined {
    const action = node.state.actions.find(action => legacyLabel(node.state, action, bb) === token)
    if (action) return visit([...node.tokens, token], [...node.steps, { kind: 'act', seatPos: node.state.actor_pos, action }])
  }
  function raiseNear(node: Decision, target: number) {
    return node.state.actions.filter(action => action.startsWith('raise:') && legacyLabel(node.state, action, bb) !== 'RAI')
      .map(action => Number(action.slice(6)))
      .sort((a, b) => Math.abs(a - target) - Math.abs(b - target) || a - b)[0]
  }
  function followRaise(node: Decision, target: number): Decision | undefined {
    const amount = raiseNear(node, target)
    if (amount !== undefined) return follow(node, `R${amount / bb}`)
  }
  function* afterFolds(root: Decision | undefined) {
    for (let node = root; node; node = follow(node, 'F')) yield node
  }
  const root = visit([], [])
  if (!root) throw new Error(`No opening decision for ${id}`)
  const included = new Map<string, Decision>()
  function include(node: Decision) {
    for (let length = 0; length <= node.tokens.length; length++) {
      const line = node.tokens.slice(0, length).join('-')
      const prefix = visited.get(line)
      if (!prefix) throw new Error(`Missing navigation prefix for ${id} ${line}`)
      included.set(line, prefix)
    }
  }
  for (const [line, actor] of seeds) {
    const tokens = line ? line.split('-') : []
    const node = tokens.reduce<Decision | undefined>((node, token) => node && follow(node, token), root)
    if (node?.state.actor_pos !== actor) throw new Error(`Base path failed replay in ${id}: ${line} (expected ${actor})`)
    include(node)
  }
  function includeShoveResponses(node: Decision) {
    for (const response of afterFolds(follow(node, 'RAI'))) {
      include(response)
      for (const next of afterFolds(follow(response, 'C'))) include(next)
    }
  }

  for (const opener of afterFolds(root)) {
    include(opener)
    includeShoveResponses(opener)
    const opening = raiseNear(opener, spec.openSizeBb * bb)
    if (opening === undefined) continue
    for (const response of afterFolds(follow(opener, `R${opening / bb}`))) {
      includeShoveResponses(response)
      for (const overcaller of afterFolds(follow(response, 'C'))) {
        for (const next of afterFolds(follow(overcaller, 'C'))) include(next)
        for (const next of afterFolds(followRaise(overcaller, opening * 4))) include(next)
      }
      const facingThreeBet = [...afterFolds(followRaise(response, opening * 3))]
        .find(node => node.state.actor_pos === opener.state.actor_pos)
      if (!facingThreeBet) continue
      includeShoveResponses(facingThreeBet)
      for (const next of afterFolds(followRaise(facingThreeBet, facingThreeBet.state.current_bet * 2.3))) include(next)
    }
  }

  const sizesByHistory = new Map<string, Set<number>>()
  function includeSize(history: string, amount: number) {
    const amounts = sizesByHistory.get(history) ?? new Set<number>()
    amounts.add(amount)
    sizesByHistory.set(history, amounts)
  }
  for (const node of included.values()) {
    const last = node.steps.at(-1)
    if (last?.action.startsWith('raise:')) {
      const parent = visited.get(node.tokens.slice(0, -1).join('-'))!
      includeSize(parent.state.action_history, Number(last.action.slice(6)))
    }
    const depth = node.tokens.filter(token => token.startsWith('R')).length
    const { state } = node
    const suggestion = raiseNear(node, depth === 0 ? spec.openSizeBb * bb : state.current_bet * (depth === 1 ? 3 : 2.3))
    if (suggestion !== undefined) includeSize(state.action_history, suggestion)
    const shove = state.actions.find(action => legacyLabel(state, action, bb) === 'RAI')
    if (shove) includeSize(state.action_history, Number(shove.slice(6)))
  }
  const preflopSizes = [...sizesByHistory].sort(([a], [b]) => a.localeCompare(b)).map(([publicHistory, amounts]) => ({
    publicHistory, sizes: [...amounts].sort((a, b) => a - b).map(chips => ({ kind: 'to' as const, chips })),
  }))
  const iterations = spec.seats.length <= 3 ? 6500 : spec.seats.length <= 6 ? 7500 : 8500
  const model = emitProfileGtoModel({ ...coverageModelOptions(spec, depth, iterations, threads), preflopSizes })
  const modelPath = join(dir, 'solver.gto')
  writeFileSync(modelPath, model)
  const spots = [...included].map(([line, node]) => {
    const { state, steps, tokens } = node
    const history = state.action_history
    const actions = state.actions.filter(action => !action.startsWith('raise:') || sizesByHistory.get(history)?.has(Number(action.slice(6))))
    return {
      spotKey: `${spec.id}|${depth}|${line}|${tokens.length}|`, actorPos: state.actor_pos, actorSeat: state.actor_seat,
      livePositions: state.seats.filter(seat => !seat.folded).map(seat => seat.position),
      publicPotBb: state.pot / bb, history, steps, tokens, actions, legacyActions: actions.map(action => legacyLabel(state, action, bb)),
      features: classify(node), base: seeds.has(line),
    }
  }).sort((a, b) => a.spotKey.localeCompare(b.spotKey))
  return { id, spec, depth, bb, modelPath, modelSha256: sha256(model), spots, baseCount: seeds.size, iterations, evalIterations: 2500, buckets: spec.potLimit ? 48 : 36 }
}

if (import.meta.main) {
  const [bin, dir, profile, depth, threads] = process.argv.slice(2)
  if (!bin || !dir || !profile || !depth || !threads) throw new Error('Missing preflop plan worker inputs')
  console.log(JSON.stringify(prepareCoverageGroup(bin, dir, getProfileSpec(profile), Number(depth), Number(threads))))
}
