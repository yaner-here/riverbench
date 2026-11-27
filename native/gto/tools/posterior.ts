import { readFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { atomicJSON } from './batch.ts'
import { hashValue, inspectModel, integer, list, object, parseJob, parseSpotKey, real, resource,
  sha256, text, validateOutput } from './batch-validation.ts'
import { legalLegacyLabel } from './legacy-actions.ts'

const ranks = '23456789TJQKA'
const suits = 'cdhs'

type Hand = { cards: string[]; weight: number }
type Seat = { stack: number; streetCommitted: number; folded: boolean; hands: Hand[] }
type TraceStep = { seat: number; action: string; legacyAction: string }
type ProjectInput = { startingRanges: Seat[]; trace: TraceStep[]; board: string[]; strategy: unknown[]; chipsPerBb: number;
  runoutDeck?: string[] }
type WorkingHand = { cards: string[]; key: string; mask: bigint; logWeight: number }

function code(card: string) {
  if (!/^[2-9TJQKA][cdhs]$/.test(card)) throw new Error(`Invalid card ${card}`)
  return ranks.indexOf(card[0]!) * 4 + suits.indexOf(card[1]!)
}

function compatible(ranges: WorkingHand[][]) {
  const ordered = [...ranges].sort((a, b) => a.length - b.length)
  let attempts = 0
  const visit = (seat: number, used: bigint): boolean => {
    if (seat === ordered.length) return true
    for (const hand of ordered[seat]!) {
      if (++attempts > 1_000_000) throw new Error('Posterior compatibility search exceeded its work budget')
      if ((used & hand.mask) === 0n && visit(seat + 1, used | hand.mask)) return true
    }
    return false
  }
  return visit(0, 0n)
}

export function projectPreflopRanges(input: ProjectInput) {
  if (input.startingRanges.length < 2 || input.startingRanges.length > 10 || input.trace.length === 0) {
    throw new Error('Projection requires 2–10 seats and a nonempty preflop action trace')
  }
  const chipsPerBb = integer(input.chipsPerBb, 'chips per big blind', 1)
  const boardCodes = input.board.map(code).sort((a, b) => a - b)
  if (boardCodes.length !== 3 || new Set(boardCodes).size !== 3) throw new Error('Projection needs one exact flop')
  const blockers = new Set(boardCodes)
  const runout = input.runoutDeck?.map(code) ?? []
  const deck = new Set(runout)
  if (deck.size > 0 && (runout.length !== deck.size || boardCodes.some((value) => !deck.has(value)))) {
    throw new Error('Restricted preflop deck does not contain the exact flop or has duplicates')
  }
  const rows = new Map<string, ReturnType<typeof object>>()
  const byHistory = new Map<string, Set<number>>()
  for (const raw of input.strategy) {
    const row = object(raw, 'native strategy row')
    const player = integer(row.player, 'strategy player')
    const info = text(row.information_set, 'information set')
    const parts = info.split('|')
    if (player >= input.startingRanges.length || parts.length !== 2 || rows.has(`${player}|${info}`)) {
      throw new Error('Native strategy has an invalid or duplicate information set')
    }
    rows.set(`${player}|${info}`, row)
    const history = parts[1]!
    if (!byHistory.has(history)) byHistory.set(history, new Set())
    byHistory.get(history)!.add(player)
  }
  const folded = input.startingRanges.map((seat) => seat.folded)
  const working = input.startingRanges.map((seat) => {
    const seen = new Set<string>()
    const hands: WorkingHand[] = []
    let deckBlockers: number | undefined
    for (const hand of seat.hands) {
      const sorted = [...hand.cards].sort((a, b) => code(a) - code(b))
      const codes = sorted.map(code)
      if (![2, 4, 5].includes(codes.length) || new Set(codes).size !== codes.length ||
        !Number.isFinite(hand.weight) || hand.weight <= 0) throw new Error('Invalid prior private range')
      const key = `${codes.join(',')},`
      if (seen.has(key)) throw new Error('Duplicate prior private hand')
      seen.add(key)
      if (codes.some((value) => blockers.has(value))) continue
      if (deck.size > 0) {
        const count = codes.filter((value) => deck.has(value)).length
        if (deckBlockers !== undefined && count !== deckBlockers) {
          throw new Error('Observed flop likelihood is not factorizable with the restricted private-card blockers')
        }
        deckBlockers = count
      }
      const mask = codes.reduce((used, value) => used | (1n << BigInt(value)), 0n)
      hands.push({ cards: sorted, key, mask, logWeight: Math.log(hand.weight) })
    }
    return hands
  })
  const blockedHands = working.map((range, seat) => input.startingRanges[seat]!.hands.length - range.length)
  const beforeActions = working.map((range) => range.length)
  let history = ''
  for (const step of input.trace) {
    const seat = input.startingRanges[integer(step.seat, 'trace seat')]
    if (!seat || folded[step.seat]) throw new Error('Trace actor has already folded or does not exist')
    const cap = integer(seat.stack + seat.streetCommitted, 'seat effective preflop cap')
    if (!legalLegacyLabel(step.action, step.legacyAction, cap, chipsPerBb)) throw new Error('Native action does not match the legacy action label')
    if (!byHistory.get(history)?.has(step.seat)) throw new Error('Trace actor disagrees with native preflop strategy')
    working[step.seat] = working[step.seat]!.filter((hand) => {
      const row = rows.get(`${step.seat}|${hand.key}|${history}`)
      if (!row) throw new Error(`Missing native strategy row for seat ${step.seat}, hand ${hand.cards.join('')}, history ${history}`)
      const actions = list(row.actions, 'native actions').map((item) => text(item, 'native action'))
      const probabilities = list(row.probabilities, 'native probabilities').map((item) => real(item, 'native probability'))
      if (actions.length !== probabilities.length || new Set(actions).size !== actions.length ||
        probabilities.some((p) => p < 0 || p > 1) || Math.abs(probabilities.reduce((a, b) => a + b, 0) - 1) > 1e-9) {
        throw new Error('Invalid native strategy probabilities')
      }
      const index = actions.indexOf(step.action)
      if (index < 0) throw new Error(`Trace action ${step.action} is absent from native strategy`)
      const probability = probabilities[index]!
      if (probability === 0) return false
      hand.logWeight += Math.log(probability)
      return true
    })
    if (working[step.seat]!.length === 0) throw new Error('The observed action has zero posterior range weight')
    if (step.action === 'fold') folded[step.seat] = true
    history += `/${step.seat}=${step.action}`
  }
  const publicHistory = `${history}/board,${boardCodes.join(',')}`
  const actors = byHistory.get(publicHistory)
  if (!actors || actors.size !== 1) throw new Error('Native preflop tree has no unique actor at the exact flop root')
  const [actorSeat] = actors
  if (actorSeat === undefined || folded[actorSeat]) throw new Error('Invalid projected flop actor')
  if (!compatible(working)) throw new Error('Projected ranges have no compatible joint private deal')
  const ranges = working.map((range, seat) => {
    const normalizationLog = range.reduce((largest, hand) => Math.max(largest, hand.logWeight), -Infinity)
    return { seat, folded: folded[seat], startingHands: input.startingRanges[seat]!.hands.length,
      blockedHands: blockedHands[seat], eliminatedByActions: beforeActions[seat]! - range.length, normalizationLog,
      hands: range.map((hand) => {
        const weight = Math.exp(hand.logWeight - normalizationLog)
        if (weight === 0) throw new Error('Positive projected hand weight underflow')
        return { cards: hand.cards, weight }
      }) }
  })
  return { actorSeat, publicHistory, ranges }
}

function priorRanges(model: string, seatCount: number, hole: number): Seat[] {
  // inspectModel verifies the native header and the seat count first.
  const fields = model.trim().split(/\s+/)
  let index = fields.indexOf('seats') + 2
  const states: Seat[] = []
  for (let i = 0; i < seatCount; i++) {
    if (fields[index++] !== 'seat') throw new Error('Prior native model does not contain the declared seats')
    const stack = integer(Number(fields[index++]), 'initial stack')
    index++  // Chips committed in whole hand.
    const streetCommitted = integer(Number(fields[index++]), 'initial street commitment')
    index++  // Dead commitment.
    const folded = fields[index++] === '1'
    index++  // Prior action price.
    const count = integer(Number(fields[index++]), 'prior range size', 1)
    const hands: Hand[] = []
    for (let cardCount = 0; cardCount < count; cardCount++) {
      if (fields[index++] !== 'hand') throw new Error('Missing prior native model hand')
      const weight = real(Number(fields[index++]), 'prior native weight')
      const cards = fields.slice(index, index + hole)
      if (cards.length !== hole) throw new Error('Wrong prior native hand length')
      index += hole
      hands.push({ cards, weight })
    }
    states.push({ stack, streetCommitted, folded, hands })
  }
  return states
}

async function checked(path: string, expected: string) {
  const bytes = await readFile(path)
  if (sha256(bytes) !== expected) throw new Error('Posterior input evidence checksum mismatch')
  return bytes.toString('utf8')
}

async function main() {
  const { values } = parseArgs({ options: { request: { type: 'string' }, evidence: { type: 'string' },
    output: { type: 'string' }, help: { type: 'boolean' } } })
  if (values.help) {
    console.log('Usage: bun native/gto/tools/posterior.ts --request FILE --evidence BATCH_OUTPUT_DIR --output FILE')
    return
  }
  if (!values.request || !values.evidence || !values.output) throw new Error('Specify --request, --evidence and --output')
  const requestPath = resolve(values.request)
  const request = object(JSON.parse(await readFile(requestPath, 'utf8')), 'posterior request')
  if (request.schema !== 'river-gto-posterior/v1') throw new Error('Unsupported posterior request schema')
  const prior = resource(request.priorReceipt, 'prior receipt')
  const receiptPath = resolve(dirname(requestPath), prior.path)
  if (resolve(values.output) === receiptPath || resolve(values.output) === requestPath) throw new Error('Output must differ from request and receipt')
  const receipt = object(JSON.parse(await checked(receiptPath, prior.sha256)), 'prior accepted receipt')
  if (receipt.schema !== 'river-gto-result/v1' || receipt.status !== 'accepted') throw new Error('Prior receipt must be accepted')
  const assertions = object(receipt.assertions, 'prior assertions')
  const identity = object(assertions.identity, 'prior receipt identity')
  if (receipt.resultId !== sha256(JSON.stringify(identity))) throw new Error('Prior receipt identity checksum mismatch')
  const modelSha256 = hashValue(identity.modelSha256, 'prior model SHA-256')
  const sourceSha256 = hashValue(identity.sourceSha256, 'prior source SHA-256')
  const stdoutSha256 = hashValue(receipt.stdoutSha256, 'prior native output SHA-256')
  const evidenceRoot = resolve(values.evidence)
  const blob = (digest: string) => join(evidenceRoot, 'evidence', 'sha256', digest.slice(0, 2), digest)
  if (resolve(values.output) === blob(modelSha256) || resolve(values.output) === blob(stdoutSha256) ||
    resolve(values.output) === blob(sourceSha256)) throw new Error('Output must differ from archived evidence')
  const [model, strategyText] = await Promise.all([checked(blob(modelSha256), modelSha256),
    checked(blob(stdoutSha256), stdoutSha256), checked(blob(sourceSha256), sourceSha256)])
  const priorJob = parseJob({ ...identity, model: { path: '.', sha256: modelSha256 },
    source: { path: '.', sha256: sourceSha256, reference: identity.sourceReference } })
  const targetSpotKey = text(request.targetSpotKey, 'target exact flop key')
  const target = parseSpotKey(targetSpotKey)
  const base = parseSpotKey(priorJob.spotKey)
  if (base.cards.length !== 0 || target.cards.length !== 3 || target.historySpot !== 0 ||
    target.flopActions || target.turnActions || target.riverActions || base.profile !== target.profile || base.depth !== target.depth) {
    throw new Error('Projection needs an accepted preflop spot and flop root at the same profile and depth')
  }
  const trace = list(request.actions, 'observed actions').map((input): TraceStep => {
    const step = object(input, 'preflop trace step')
    return { seat: integer(step.seat, 'trace seat'), action: text(step.action, 'native action'),
      legacyAction: text(step.legacyAction, 'legacy action') }
  })
  if ([base.preflopActions, ...trace.map((step) => step.legacyAction)].filter(Boolean).join('-') !== target.preflopActions) {
    throw new Error('Prior public actions and supplied trace do not match the exact flop key')
  }
  const strategy = object(JSON.parse(strategyText), 'prior native strategy')
  const variant = text(strategy.variant, 'prior variant')
  if (!['nlhe', 'plo4', 'plo5'].includes(variant)) throw new Error('Unsupported prior variant')
  const hole = variant === 'plo5' ? 5 : variant === 'plo4' ? 4 : 2
  const seats = list(strategy.expected_utilities, 'prior expected utilities').length
  const profile = { variant, seats, depths: new Set([base.depth]) }
  const headers = inspectModel(model, priorJob, profile)
  const metrics = validateOutput(strategy, priorJob, profile, headers)
  if (metrics.nashConv > priorJob.threshold.nashConv || JSON.stringify(metrics) !== JSON.stringify(receipt.metrics)) {
    throw new Error('Prior native strategy does not meet its accepted threshold')
  }
  const fields = model.trim().split(/\s+/)
  const deckIndex = fields.indexOf('deck') + 1
  const runoutDeck = fields.slice(deckIndex + 1, deckIndex + 1 + Number(fields[deckIndex]))
  const result = projectPreflopRanges({ startingRanges: priorRanges(model, seats, hole), trace,
    board: target.cards, chipsPerBb: headers.chipsPerBb, strategy: list(strategy.strategy, 'prior strategy rows'), runoutDeck })
  await atomicJSON(resolve(values.output), { schema: 'river-gto-projected-ranges/v1', targetSpotKey,
    priorSpotKey: priorJob.spotKey, priorReceiptSha256: prior.sha256, modelSha256, sourceSha256, stdoutSha256, ...result })
  console.log(`Projected ${result.ranges.length} exact private ranges for ${targetSpotKey}`)
}

if (import.meta.main) {
  try {
    await main()
  } catch (error) {
    console.error(`river-gto posterior: ${error instanceof Error ? error.message : String(error)}`)
    process.exitCode = 2
  }
}
