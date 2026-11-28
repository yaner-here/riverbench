import { createHash } from 'node:crypto'
import { readPreflopSizes, type PreflopSizeOverride } from '../../app/data/gto/preflop-sizes.ts'

export type JsonObject = Record<string, unknown>
export type Resource = { path: string; sha256: string; reference?: string }
export type ExactBackend = 'solve' | 'compact'
export type SolverBackend = ExactBackend | 'sample'
export type SampleJobConfig = {
  seed: number
  abstraction?: 'none' | 'canonical' | 'bucketed' | 'canonical_preflop'
  buckets?: number
  evalIterations: number
  uniformPrivate?: boolean
  cfrPlus?: boolean
  initialStreetOnly?: boolean
}
export type CompactJobConfig = {
  singlePrecision?: boolean
  compressRunouts?: boolean
  maxCells?: number
  initialStreetOnly?: boolean
}
export type Spot = { spotKey: string; profile: string; depth: number; actorPos?: string;
  livePositions?: string[]; seatPositions?: string[]; startingStacksBb?: number[]; publicPotBb?: number }
export type Job = Spot & {
  actorSeat: number
  backend?: SolverBackend
  sample?: SampleJobConfig
  compact?: CompactJobConfig
  model: Resource
  source: Resource & { reference: string }
  threshold: { nashConv: number; units: 'chips' | 'prize_units' }
}
export type Profile = { variant: string; seats: number; depths: Set<number> }

const ranks = '23456789TJQKA'
const suits = 'cdhs'
const card = /^[2-9TJQKA][cdhs]$/
const compactSchemas: Record<number, string> = {
  3: 'river-gto-compact-flop/v1',
  4: 'river-gto-compact-turn/v1',
  5: 'river-gto-compact-river/v1',
}

export function sha256(bytes: string | Uint8Array) {
  return createHash('sha256').update(bytes).digest('hex')
}

export function object(input: unknown, label: string): JsonObject {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error(`Invalid ${label}`)
  return input as JsonObject
}

export function text(input: unknown, label: string) {
  if (typeof input !== 'string' || input.trim() === '' || /[\u0000-\u001f]/.test(input)) throw new Error(`Invalid ${label}`)
  return input
}

export function list(input: unknown, label: string) {
  if (!Array.isArray(input)) throw new Error(`Invalid ${label}`)
  return input as unknown[]
}

export function integer(input: unknown, label: string, min = 0) {
  if (typeof input !== 'number' || !Number.isSafeInteger(input) || input < min) throw new Error(`Invalid ${label}`)
  return input
}

export function real(input: unknown, label: string) {
  if (typeof input !== 'number' || !Number.isFinite(input)) throw new Error(`Invalid ${label}`)
  return input
}

function parseDecimal(input: string | undefined, label: string, min = 0) {
  if (!input || !/^(0|[1-9][0-9]*)$/.test(input)) throw new Error(`Invalid ${label}`)
  return integer(Number(input), label, min)
}

export function hashValue(input: unknown, label: string) {
  const hash = text(input, label)
  if (!/^[a-f0-9]{64}$/.test(hash)) throw new Error(`Invalid ${label}`)
  return hash
}

export function resource(input: unknown, label: string, referenced: true): Resource & { reference: string }
export function resource(input: unknown, label: string, referenced?: false): Resource
export function resource(input: unknown, label: string, referenced = false): Resource {
  const data = object(input, label)
  const result: Resource = { path: text(data.path, `${label} path`), sha256: hashValue(data.sha256, `${label} SHA-256`) }
  if (referenced) result.reference = text(data.reference, `${label} reference`)
  return result
}

function cardsFor(board: string) {
  const cards = board.match(/.{1,2}/g) ?? []
  if (![0, 3, 4, 5].includes(cards.length) || new Set(cards).size !== cards.length || cards.some((c) => !card.test(c))) {
    throw new Error('Invalid exact spot board')
  }
  return cards
}

export function parseSpotKey(spotKey: string) {
  const parts = spotKey.split('|')
  if (parts.length !== 5 && parts.length !== 8) throw new Error('Invalid legacy spot key layout')
  const [profile, depth, preflopActions, historySpot, board, flopActions = '', turnActions = '', riverActions = ''] = parts
  const cards = cardsFor(board!)
  if ((parts.length === 5) !== (cards.length === 0)) throw new Error('Legacy spot key shape does not match its board')
  return { profile: text(profile, 'key profile'), depth: parseDecimal(depth, 'key depth', 1),
    preflopActions: preflopActions!, historySpot: parseDecimal(historySpot, 'key history index'), board: board!,
    cards, flopActions, turnActions, riverActions }
}

export function parseSpot(input: unknown): Spot {
  const data = object(input, 'catalog spot')
  const spotKey = text(data.spotKey, 'spot key')
  const profile = text(data.profile, 'profile')
  const depth = integer(data.depth, 'depth', 1)
  const decoded = parseSpotKey(spotKey)
  if (profile !== decoded.profile || depth !== decoded.depth) throw new Error('Profile or depth does not match the exact spot key')
  const actorPos = data.actorPos === undefined ? undefined : text(data.actorPos, 'actor position')
  const namedPositions = (input: unknown, label: string) => {
    if (input === undefined) return undefined
    const positions = list(input, label).map((name) => text(name, label))
    if (positions.length < 2 || positions.length > 10 || new Set(positions).size !== positions.length ||
      (actorPos !== undefined && !positions.includes(actorPos))) throw new Error(`Invalid ${label}`)
    return positions
  }
  const livePositions = namedPositions(data.livePositions, 'expected live positions')
  const seatPositions = namedPositions(data.seatPositions, 'expected clockwise seat positions')
  if (livePositions && seatPositions && livePositions.some((name) => !seatPositions.includes(name))) {
    throw new Error('Live positions must be present in the named seats')
  }
  const startingStacksBb = data.startingStacksBb === undefined ? undefined : list(data.startingStacksBb, 'starting stacks')
    .map((stack) => real(stack, 'starting stack in BB'))
  if (startingStacksBb && (startingStacksBb.length < 2 || startingStacksBb.length > 10 ||
    startingStacksBb.some((amount) => amount <= 0) || (seatPositions && startingStacksBb.length !== seatPositions.length))) {
    throw new Error('Invalid exact catalog starting stacks')
  }
  const publicPotBb = data.publicPotBb === undefined ? undefined : real(data.publicPotBb, 'catalog public pot in BB')
  if (publicPotBb !== undefined && publicPotBb <= 0) throw new Error('Invalid exact catalog public pot')
  return { spotKey, profile, depth, actorPos, ...(livePositions && { livePositions }), ...(seatPositions && { seatPositions }),
    ...(startingStacksBb && { startingStacksBb }), ...(publicPotBb !== undefined && { publicPotBb }) }
}

export function parseCatalog(input: unknown) {
  const data = object(input, 'catalog')
  if (data.schema !== 'river-gto-catalog/v1') throw new Error('Unsupported catalog schema')
  const result = new Map<string, Spot>()
  for (const value of list(data.spots, 'catalog spots')) {
    const spot = parseSpot(value)
    if (result.has(spot.spotKey)) throw new Error(`Duplicate catalog key ${spot.spotKey}`)
    result.set(spot.spotKey, spot)
  }
  if (result.size === 0) throw new Error('Reference catalog must contain at least one spot')
  return result
}

export function parseJob(input: unknown): Job {
  const data = object(input, 'job')
  const threshold = object(data.threshold, 'threshold')
  const nashConv = real(threshold.nashConv, 'NashConv threshold')
  if (nashConv < 0 || (threshold.units !== 'chips' && threshold.units !== 'prize_units')) {
    throw new Error('Threshold must have a nonnegative NashConv and explicit utility units')
  }
  let backend: SolverBackend | undefined
  if (data.backend !== undefined) {
    if (data.backend !== 'solve' && data.backend !== 'compact' && data.backend !== 'sample') {
      throw new Error('Unsupported job solver backend')
    }
    backend = data.backend
  }
  let sample: SampleJobConfig | undefined
  if (data.sample !== undefined) {
    const s = object(data.sample, 'sample configuration')
    const seed = integer(s.seed, 'sample seed', 0)
    const evalIterations = integer(s.evalIterations, 'sample evalIterations', 1)
    let abstraction: SampleJobConfig['abstraction']
    if (s.abstraction !== undefined) {
      if (s.abstraction !== 'none' && s.abstraction !== 'canonical' &&
        s.abstraction !== 'bucketed' && s.abstraction !== 'canonical_preflop') {
        throw new Error('Invalid sample abstraction')
      }
      abstraction = s.abstraction
    }
    const buckets = s.buckets === undefined ? undefined : integer(s.buckets, 'sample buckets', 2)
    if (buckets !== undefined && buckets > 4096) throw new Error('Invalid sample buckets')
    if (s.uniformPrivate !== undefined && typeof s.uniformPrivate !== 'boolean') {
      throw new Error('Invalid sample uniformPrivate')
    }
    if (s.cfrPlus !== undefined && typeof s.cfrPlus !== 'boolean') {
      throw new Error('Invalid sample cfrPlus')
    }
    if (s.initialStreetOnly !== undefined && typeof s.initialStreetOnly !== 'boolean') {
      throw new Error('Invalid sample initialStreetOnly')
    }
    sample = {
      seed,
      ...(abstraction !== undefined && { abstraction }),
      ...(buckets !== undefined && { buckets }),
      evalIterations,
      ...(s.uniformPrivate !== undefined && { uniformPrivate: s.uniformPrivate }),
      ...(s.cfrPlus !== undefined && { cfrPlus: s.cfrPlus }),
      ...(s.initialStreetOnly !== undefined && { initialStreetOnly: s.initialStreetOnly }),
    }
  }
  let compact: CompactJobConfig | undefined
  if (data.compact !== undefined) {
    const c = object(data.compact, 'compact configuration')
    if (c.singlePrecision !== undefined && typeof c.singlePrecision !== 'boolean') {
      throw new Error('Invalid compact singlePrecision')
    }
    if (c.compressRunouts !== undefined && typeof c.compressRunouts !== 'boolean') {
      throw new Error('Invalid compact compressRunouts')
    }
    if (c.initialStreetOnly !== undefined && typeof c.initialStreetOnly !== 'boolean') {
      throw new Error('Invalid compact initialStreetOnly')
    }
    const maxCells = c.maxCells === undefined ? undefined : integer(c.maxCells, 'compact maxCells', 1)
    compact = {
      ...(c.singlePrecision !== undefined && { singlePrecision: c.singlePrecision }),
      ...(c.compressRunouts !== undefined && { compressRunouts: c.compressRunouts }),
      ...(maxCells !== undefined && { maxCells }),
      ...(c.initialStreetOnly !== undefined && { initialStreetOnly: c.initialStreetOnly }),
    }
  }
  if (backend === 'sample' && !sample) {
    throw new Error('Sample backend job requires explicit sample seed and evalIterations')
  }
  return { ...parseSpot(data), actorSeat: integer(data.actorSeat, 'actor seat'), ...(backend && { backend }),
    ...(sample && { sample }), ...(compact && { compact }), model: resource(data.model, 'model'), source: resource(data.source, 'source', true),
    threshold: { nashConv, units: threshold.units } }
}

export function validateSource(input: unknown, job: Job) {
  const data = object(input, 'source envelope')
  if (data.schema !== 'river-gto-source/v1' ||
    (data.kind !== 'self_generated' && data.kind !== 'authorized_external')) {
    throw new Error('Source must declare self_generated or authorized_external production provenance')
  }
  const spot = parseSpot(data)
  if (spot.spotKey !== job.spotKey || spot.actorPos !== job.actorPos || data.actorSeat !== job.actorSeat ||
    data.modelSha256 !== job.model.sha256 || data.reference !== job.source.reference) {
    throw new Error('Source provenance does not match the exact spot, actor, reference and model checksum')
  }
  const attachments = list(data.attachments ?? [], 'source attachments')
    .map((item) => resource(item, 'source attachment', true))
  if (data.kind === 'authorized_external' && attachments.length === 0) throw new Error('External provenance requires a raw attachment')
  const proof = data.replay === undefined ? undefined : object(data.replay, 'native replay provenance')
  const replay = proof === undefined ? undefined : {
    startModel: resource(proof.startModel, 'replay start model', true),
    trace: resource(proof.trace, 'public replay trace', true),
  }
  return { kind: data.kind, attachments, replay }
}

export function sourceProvenance(source: ReturnType<typeof validateSource>) {
  const summarize = ({ sha256, reference }: Resource) => ({ sha256, reference })
  return { kind: source.kind, attachments: source.attachments.map(summarize),
    actionPathBasis: source.replay ? 'native_public_replay' : 'exact_source_assertion',
    ...(source.replay && { replay: { startModel: summarize(source.replay.startModel), trace: summarize(source.replay.trace),
      scope: 'public_state' } }) }
}

export function parseProfiles(output: string) {
  const profiles = new Map<string, Profile>()
  for (const line of output.trim().split(/\r?\n/)) {
    const [name, variant, seats, ...depths] = line.split('\t')
    if (!name || profiles.has(name) || !variant || !['nlhe', 'plo4', 'plo5'].includes(variant) || depths.length === 0) {
      throw new Error('Malformed solver profile listing')
    }
    profiles.set(name, { variant, seats: parseDecimal(seats, 'solver seat count', 2),
      depths: new Set(depths.map((depth) => parseDecimal(depth, 'solver profile depth', 1))) })
  }
  return profiles
}

export function inspectModel(model: string, job: Job, profile: Profile) {
  const lines = model.trim().split(/\s+/)
  let at = 0
  const shift = () => lines[at++]
  const expect = (label: string) => {
    if (shift() !== label) throw new Error(`Malformed model. Expected ${label}`)
  }
  const header = shift()
  if (header !== 'river-gto-v1' && header !== 'river-gto-v2') {
    throw new Error('Malformed model. Expected river-gto-v1 or river-gto-v2')
  }
  const version = header === 'river-gto-v2' ? 2 : 1
  expect('mode')
  if (shift() !== job.profile || parseDecimal(shift(), 'model depth', 1) !== job.depth) {
    throw new Error('Model profile or depth differs from the exact spot')
  }
  const chipsPerBb = parseDecimal(shift(), 'model chips per big blind', 1)
  expect('variant')
  if (shift() !== profile.variant) throw new Error('Model variant does not match the native profile')
  expect('utility')
  const utility = shift()
  if (utility !== 'chip_ev' && utility !== 'icm' && utility !== 'pko' && utility !== 'chip_ev_pko') {
    throw new Error('Invalid model utility')
  }
  if (((utility === 'chip_ev' || utility === 'chip_ev_pko') ? 'chips' : 'prize_units') !== job.threshold.units) {
    throw new Error('Threshold units differ from the model utility')
  }
  expect('limits')
  const iterations = parseDecimal(shift(), 'model iterations', 1)
  const threads = parseDecimal(shift(), 'model thread count', 1)
  at += 4
  let algorithm = 'vanilla'
  if (version === 2) {
    expect('algorithm')
    const alg = shift()
    if (alg !== 'vanilla' && alg !== 'cfr_plus' && alg !== 'cfr+' && alg !== 'dcfr') {
      throw new Error('Invalid model algorithm')
    }
    algorithm = alg === 'cfr+' ? 'cfr_plus' : alg
  }
  expect('state')
  const firstActor = parseDecimal(shift(), 'model first actor')
  if (firstActor !== job.actorSeat) throw new Error('Model first actor does not match source actor seat')
  at += version === 2 ? 9 : 8
  expect('straddle')
  at += 2
  expect('rake')
  const rake = parseDecimal(shift(), 'model rake flag')
  if (rake > 1) throw new Error('Invalid model rake flag')
  at += rake * 3
  expect('board')
  const boardCount = parseDecimal(shift(), 'model board count')
  const decoded = parseSpotKey(job.spotKey)
  if (boardCount !== decoded.cards.length) throw new Error('Model board differs from exact spot board')
  if (job.sample?.abstraction === 'canonical_preflop' && (profile.variant !== 'nlhe' || boardCount !== 0)) {
    throw new Error('Canonical preflop abstraction requires a preflop NLHE model')
  }
  const board = decoded.cards.map(() => shift())
  if (board.join('') !== decoded.board) throw new Error('Model board differs from exact spot board')
  expect('deck')
  const cardsInDeck = parseDecimal(shift(), 'model deck count')
  if (cardsInDeck > 52) throw new Error('Invalid model deck count')
  at += cardsInDeck
  expect('seats')
  const seatCount = parseDecimal(shift(), 'model seat count')
  if (seatCount !== profile.seats) throw new Error('Model seat count differs from exact profile')
  const hole = profile.variant === 'plo5' ? 5 : profile.variant === 'plo4' ? 4 : 2
  for (let s = 0; s < seatCount; s++) {
    expect('seat')
    at += 6
    const handCount = parseDecimal(shift(), 'model seat hand count')
    for (let h = 0; h < handCount; h++) {
      expect('hand')
      at += 1 + hole
    }
  }
  let lockCount = 0
  let preflopSizes: PreflopSizeOverride<string>[] = []
  if (version === 2) {
    for (let st = 0; st < 4; st++) {
      expect('street_tree')
      if (parseDecimal(shift(), 'street_tree index') !== st) throw new Error('Invalid street_tree index')
      expect('max_raises')
      const mr = shift()
      if (!mr || !/^-?[0-9]+$/.test(mr) || Number(mr) < -1) throw new Error('Invalid street_tree max_raises')
      for (const field of ['bets', 'oop_bets', 'ip_bets', 'raises', 'oop_raises', 'ip_raises']) {
        expect(field)
        const specFlag = parseDecimal(shift(), `${field} flag`)
        if (specFlag > 1) throw new Error(`Invalid ${field} flag`)
        if (specFlag === 1) {
          const cnt = parseDecimal(shift(), `${field} count`)
          for (let k = 0; k < cnt; k++) {
            const kind = shift()
            if (kind === 'to' || kind === 'pot') at += 1
            else if (kind !== 'allin') throw new Error(`Unknown size kind in ${field}`)
          }
        }
      }
    }
    expect('locks')
    lockCount = parseDecimal(shift(), 'model lock count')
    if (lockCount > 0) throw new Error('Certified batch models must not contain behavioral nodelocks')
    preflopSizes = readPreflopSizes({ peek: () => lines[at], word: () => text(shift(), 'model sizing token'), expect },
      seatCount, boardCount === 0)
  }
  if (lines.slice(at).some((token) => token === 'preflop_sizes' || token === 'preflop_size')) {
    throw new Error('Unexpected preflop sizing field')
  }
  const publicHistory = decoded.cards.map((code) => `/${4 * ranks.indexOf(code[0]!) + suits.indexOf(code[1]!)}`).join('')
  return { version, chipsPerBb, utility, iterations, threads, algorithm, boardCount, lockCount, publicHistory, preflopSizes }
}

export function validateOutput(input: unknown, job: Job, profile: Profile, model: ReturnType<typeof inspectModel>,
  replayActions?: readonly string[], expectedBackend?: SolverBackend) {
  const data = object(input, 'solver output')
  if (expectedBackend === 'sample') {
    if (data.schema !== 'river-gto-sampled/v1') {
      throw new Error('Expected sampled solver certification output')
    }
    if (data.locked_information_sets !== undefined && integer(data.locked_information_sets, 'locked sets') > 0) {
      throw new Error('Certified batch receipts cannot accept nodelocked profiles')
    }
    const sampleCfg = job.sample
    if (!sampleCfg) throw new Error('Sampled job missing sample configuration')
    if (data.profile !== job.profile || data.variant !== profile.variant || data.depth_bb !== job.depth ||
      data.utility_units !== job.threshold.units || data.chips_per_bb !== model.chipsPerBb ||
      data.utility !== model.utility || data.iterations !== model.iterations ||
      data.seed !== String(sampleCfg.seed)) {
      throw new Error('Sampled solver output identity differs from the model and spot')
    }
    const expectedAbs = sampleCfg.abstraction ?? 'none'
    if (data.abstraction !== expectedAbs) throw new Error('Sampled abstraction differs from job configuration')
    if ((expectedAbs === 'bucketed' || expectedAbs === 'canonical_preflop') && data.buckets !== (sampleCfg.buckets ?? 64)) {
      throw new Error('Sampled bucket count differs from job configuration')
    }
    const evalIterations = integer(data.eval_iterations, 'sampled eval_iterations', 1)
    if (evalIterations !== sampleCfg.evalIterations) throw new Error('Sampled eval_iterations differs from job configuration')
    const nashConv = real(data.sampled_nash_conv, 'sampled NashConv')
    const holdout = data.sampled_br_evaluation === 'holdout'
    if (data.sampled_br_evaluation !== undefined && !holdout) throw new Error('Unknown sampled best response evaluation')
    if (nashConv < 0) throw new Error('Negative sampled NashConv cannot certify a strategy')
    const expected = list(data.expected_utilities, 'expected utility').map((x) => real(x, 'expected utility'))
    const responses = list(data.sampled_best_response_utilities, 'sampled best response utility')
      .map((x) => real(x, 'sampled best response utility'))
    if (expected.length !== profile.seats || responses.length !== profile.seats) {
      throw new Error('Incorrect sampled utility vector size')
    }
    let total = 0
    let roundingAllowance = 1e-9
    for (const [i, value] of expected.entries()) {
      const response = responses[i]!
      const tolerance = 8 * Number.EPSILON * Math.max(1, Math.abs(value), Math.abs(response))
      if (!holdout && response < value - tolerance) throw new Error('Sampled best response utility is below policy utility')
      total += holdout ? response - value : Math.max(response - value, 0)
      roundingAllowance += tolerance
    }
    if (!Number.isFinite(total) || Math.abs(total - nashConv) > roundingAllowance) {
      throw new Error('Sampled NashConv is inconsistent with reported utilities')
    }
    const seen = new Set<string>()
    const roots: JsonObject[] = []
    for (const value of list(data.strategy, 'strategy')) {
      const row = object(value, 'strategy row')
      const player = integer(row.player, 'strategy player')
      const info = text(row.information_set, 'strategy information set')
      const rowIdentity = `${player}|${info}`
      if (player >= profile.seats || seen.has(rowIdentity)) throw new Error('Out-of-range or duplicate strategy row')
      seen.add(rowIdentity)
      const actions = list(row.actions, 'strategy actions').map((x) => text(x, 'strategy action'))
      const probabilities = list(row.probabilities, 'strategy probabilities').map((x) => real(x, 'strategy probability'))
      if (actions.length === 0 || actions.length !== probabilities.length || new Set(actions).size !== actions.length ||
        actions.some((action) => !/^(?:(?:fold|check|call)|raise:[1-9][0-9]*)$/.test(action)) ||
        probabilities.some((p) => p < 0 || p > 1) || Math.abs(probabilities.reduce((a, b) => a + b, 0) - 1) > 1e-9) {
        throw new Error('Invalid strategy actions or probabilities')
      }
      const reach = real(row.reach, 'sampled profile reach')
      const counterfactual = real(row.counterfactual_reach, 'sampled counterfactual reach')
      const evs = list(row.action_evs, 'sampled action EVs')
      if (reach < 0 || reach > 1 || counterfactual < 0 || counterfactual > 1 || reach > counterfactual + 1e-9 ||
        evs.length !== actions.length || evs.some((v) => counterfactual === 0 ? v !== null :
          typeof v !== 'number' || !Number.isFinite(v))) {
        throw new Error('Invalid sampled per-action EV or reach')
      }
      if (row.equity !== undefined && row.equity !== null) {
        const eq = real(row.equity, 'sampled equity')
        if (eq < -1e-9 || eq > 1 + 1e-9) throw new Error('Invalid sampled equity')
      }
      const bar = info.indexOf('|')
      if (expectedAbs === 'canonical_preflop') {
        const postflop = info.indexOf('/board:', bar + 1) !== -1
        const key = /^C:(0|[1-9][0-9]*),(0|[1-9][0-9]*),(?:;B:([0-9]+(?:,[0-9]+)*))?\|/.exec(info)
        const low = Number(key?.[1])
        const high = Number(key?.[2])
        if (!key || low >= high || high > 49 || low % 4 !== 0 || high % 4 > 1 ||
          postflop !== (key[3] !== undefined) || (sampleCfg.initialStreetOnly && postflop)) {
          throw new Error('Invalid canonical preflop information set')
        }
      }
      if (bar > 0) {
        const history = info.slice(bar + 1)
        const isRootHistory = model.boardCount === 0
          ? history === ''
          : (history === model.publicHistory || (expectedAbs === 'canonical' && history.split('/').length === model.boardCount + 1))
        if (player === job.actorSeat && isRootHistory) {
          if (replayActions && (actions.length !== replayActions.length || actions.some((action, a) => action !== replayActions[a]))) {
            throw new Error('Solved root action sizing differs from the native public replay')
          }
          roots.push(row)
        }
      }
    }
    if (roots.length === 0) throw new Error('Sampled solver output does not contain root actor strategy rows')
    return { nashConv, certificationKind: 'sampled_mccfr' as const, evalIterations, rootRows: roots.length, strategyRows: seen.size }
  }

  const expectedCompactSchema = compactSchemas[model.boardCount]
  const isCompactOutput = typeof data.schema === 'string' && Object.values(compactSchemas).includes(data.schema)
  if (data.schema !== undefined && data.schema !== 'river-gto-exact/v1' && !isCompactOutput) {
    throw new Error('Unsupported solver output certification format')
  }
  if (expectedBackend === 'compact' && !isCompactOutput) {
    throw new Error('Expected compact solver certification output')
  }
  if (expectedBackend === 'solve' && isCompactOutput) {
    throw new Error('Unexpected compact output for standard solve job')
  }
  if (isCompactOutput) {
    if (!['nlhe', 'plo4', 'plo5'].includes(profile.variant) || !expectedCompactSchema || data.schema !== expectedCompactSchema) {
      throw new Error('Compact solver schema does not match the variant and board street')
    }
    integer(data.public_nodes, 'compact public nodes', 2)
    integer(data.compatible_deals, 'compact compatible deals', 1)
    const supported = list(data.supported_hands, 'compact supported hands').map((x) => integer(x, 'supported hand count', 1))
    if (supported.length !== 2) throw new Error('Invalid compact supported_hands tuple')
  }
  if (data.locked_information_sets !== undefined && integer(data.locked_information_sets, 'locked sets') > 0) {
    throw new Error('Certified batch receipts cannot accept nodelocked profiles')
  }
  if (data.profile !== job.profile || data.variant !== profile.variant || data.depth_bb !== job.depth ||
    data.utility_units !== job.threshold.units || data.chips_per_bb !== model.chipsPerBb ||
    data.utility !== model.utility || data.iterations !== model.iterations || data.threads_requested !== model.threads) {
    throw new Error('Solver output identity differs from the model and spot')
  }
  const threads = integer(data.threads_used, 'used solver threads', 1)
  const maxAllowedThreads = isCompactOutput ? model.threads : Math.min(model.threads, profile.seats)
  if (threads > maxAllowedThreads) throw new Error('Solver thread count exceeds configured limits')
  const nodes = integer(data.nodes, 'solver nodes', 2)
  const nashConv = real(data.nash_conv, 'solver NashConv')
  if (nashConv < 0) throw new Error('Negative solver NashConv')
  const expected = list(data.expected_utilities, 'expected utility').map((x) => real(x, 'expected utility'))
  const responses = list(data.best_response_utilities, 'best response utility').map((x) => real(x, 'best response utility'))
  if (expected.length !== profile.seats || responses.length !== profile.seats) throw new Error('Incorrect solver utility vector size')
  let total = 0
  let roundingAllowance = 1e-9
  for (const [i, value] of expected.entries()) {
    const response = responses[i]!
    const tolerance = 8 * Number.EPSILON * Math.max(1, Math.abs(value), Math.abs(response))
    if (response < value - tolerance) throw new Error('Best response utility is below the reported policy utility')
    total += Math.max(response - value, 0)
    roundingAllowance += tolerance
  }
  if (!Number.isFinite(total) || Math.abs(total - nashConv) > roundingAllowance) throw new Error('Solver NashConv is inconsistent with reported utilities')

  const seen = new Set<string>()
  const roots: JsonObject[] = []
  const hole = profile.variant === 'plo5' ? 5 : profile.variant === 'plo4' ? 4 : 2
  const boardCodes = new Set(model.publicHistory.split('/').slice(1).map(Number))
  for (const value of list(data.strategy, 'strategy')) {
    const row = object(value, 'strategy row')
    const player = integer(row.player, 'strategy player')
    const info = text(row.information_set, 'strategy information set')
    const rowIdentity = `${player}|${info}`
    if (player >= profile.seats || seen.has(rowIdentity)) throw new Error('Out-of-range or duplicate strategy row')
    seen.add(rowIdentity)
    const actions = list(row.actions, 'strategy actions').map((x) => text(x, 'strategy action'))
    const probabilities = list(row.probabilities, 'strategy probabilities').map((x) => real(x, 'strategy probability'))
    if (actions.length === 0 || actions.length !== probabilities.length || new Set(actions).size !== actions.length ||
      actions.some((action) => !/^(?:(?:fold|check|call)|raise:[1-9][0-9]*)$/.test(action)) ||
      probabilities.some((p) => p < 0 || p > 1) || Math.abs(probabilities.reduce((a, b) => a + b, 0) - 1) > 1e-9) {
      throw new Error('Invalid strategy actions or probabilities')
    }
    if (row.reach !== undefined || row.counterfactual_reach !== undefined || row.action_evs !== undefined) {
      const reach = real(row.reach, 'information set profile reach')
      const counterfactual = real(row.counterfactual_reach, 'information set counterfactual reach')
      const evs = list(row.action_evs, 'conditional action EVs')
      if (reach < 0 || reach > 1 || counterfactual < 0 || counterfactual > 1 || reach > counterfactual + 1e-9 ||
        evs.length !== actions.length || evs.some((value) => reach === 0 ? value !== null :
          typeof value !== 'number' || !Number.isFinite(value))) throw new Error('Invalid native per-action EV or reach')
    }
    if (row.equity !== undefined && row.equity !== null) {
      const eq = real(row.equity, 'information set equity')
      if (eq < -1e-9 || eq > 1 + 1e-9) throw new Error('Invalid native information set equity')
    }
    const [hand, history, extra] = info.split('|')
    if (player === job.actorSeat && history === model.publicHistory && extra === undefined) {
      if (!hand || !/^(?:(?:0|[1-9][0-9]*),)+$/.test(hand)) throw new Error('Invalid native root hand code')
      const privateCodes = hand.slice(0, -1).split(',').map(Number)
      if (privateCodes.length !== hole || privateCodes.some((code, index) => code > 51 || boardCodes.has(code) ||
        (index > 0 && code <= privateCodes[index - 1]!))) throw new Error('Invalid root private hand')
      if (replayActions && (actions.length !== replayActions.length || actions.some((action, a) => action !== replayActions[a]))) {
        throw new Error('Solved root action sizing differs from the native public replay')
      }
      roots.push(row)
    }
  }
  if (roots.length === 0 || seen.size >= nodes) throw new Error('Solver output does not contain the required root actor strategy')
  return { nashConv, nodes, rootRows: roots.length, strategyRows: seen.size }
}
