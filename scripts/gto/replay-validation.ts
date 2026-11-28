import { integer, list, object, parseSpotKey, real, text, type Job, type Profile, type Spot } from './batch-validation.ts'
import { legalLegacyLabel, legalPostflopLegacyLabel } from './legacy-actions.ts'
import { readPreflopSizes, rebasePreflopSizes } from '../../app/data/gto/preflop-sizes.ts'

const ranks = '23456789TJQKA'
const suits = 'cdhs'
const cardPattern = /^[2-9TJQKA][cdhs]$/
const actionPattern = /^(?:fold|check|call|raise:[1-9][0-9]*)$/

class Tokens {
  private readonly fields: string[]
  private at = 0

  constructor(input: string) { this.fields = input.trim().split(/\s+/) }
  peek() { return this.fields[this.at] }
  word() { return text(this.fields[this.at++], 'native input token') }
  expect(name: string) { if (this.word() !== name) throw new Error(`Expected native input field ${name}`) }
  integer(label: string, minimum = 0) {
    const word = this.word()
    if (!/^-?[0-9]+$/.test(word)) throw new Error(`Invalid ${label}`)
    return integer(Number(word), label, minimum)
  }
  real(label: string) { return real(Number(this.word()), label) }
  count(label: string, maximum: number) {
    const amount = this.integer(label)
    if (amount > maximum) throw new Error(`Invalid ${label}`)
    return amount
  }
  flag(label: string) { return this.count(label, 1) === 1 }
  cards(size: number) {
    const result = Array.from({ length: size }, () => this.word())
    if (new Set(result).size !== result.length || result.some((card) => !cardPattern.test(card))) throw new Error('Invalid native cards')
    return result
  }
  end() { if (this.at !== this.fields.length) throw new Error('Unexpected trailing native input') }
}

function parseSizeTokens(state: Tokens, label: string): string[] {
  const sizes = state.count(`${label} size count`, 256)
  const tokens = new Set<string>()
  for (let s = 0; s < sizes; s++) {
    const kind = state.word()
    if (kind === 'to') tokens.add(`to:${state.integer('model raise-to', 1)}`)
    else if (kind === 'pot') {
      const fraction = state.real('model pot-fraction raise')
      if (fraction <= 0) throw new Error('Invalid model raise pot fraction')
      tokens.add(`pot:${fraction}`)
    } else if (kind === 'allin') tokens.add('allin')
    else throw new Error('Unknown model raise sizing')
  }
  return [...tokens].sort()
}

function publicModel(input: string, profile: Profile) {
  const state = new Tokens(input)
  const header = state.word()
  if (header !== 'river-gto-v1' && header !== 'river-gto-v2') {
    throw new Error('Expected native input header river-gto-v1 or river-gto-v2')
  }
  const version = header === 'river-gto-v2' ? 2 : 1
  state.expect('mode')
  const id = state.word()
  const depth = state.integer('model depth', 1)
  const bb = state.integer('model big blind unit', 1)
  state.expect('variant')
  const variant = state.word()
  if (variant !== profile.variant) throw new Error('Replay model variant differs from the native profile')
  state.expect('utility')
  const utility = state.word()
  state.expect('limits')
  for (let field = 0; field < 6; field++) state.integer('native limit')
  if (version === 2) {
    state.expect('algorithm')
    const alg = state.word()
    if (!['vanilla', 'cfr_plus', 'cfr+', 'dcfr'].includes(alg)) throw new Error('Invalid replay model algorithm')
  }
  state.expect('state')
  const first = state.integer('model first actor')
  const postflopFirst = state.integer('model postflop first actor')
  const oddChipFirst = state.integer('model odd chip first')
  const minimumBet = state.integer('model minimum bet', 1)
  const currentBet = state.integer('model current bet')
  const lastFullRaise = state.integer('model last full raise', 1)
  const deadPot = state.integer('model dead pot')
  const limp = state.flag('model allow limp')
  const cold = state.flag('model allow cold call')
  const initialStreetRaises = version === 2 ? state.count('model initial street raises', 256) : 0
  state.expect('straddle')
  const straddle = [state.integer('model straddle seat', -1), state.integer('model straddle amount')]
  state.expect('rake')
  const rake = state.flag('model rake present')
    ? [state.real('model rake fraction'), state.integer('model rake cap'), state.flag('model no-flop-no-drop')] : null
  state.expect('board')
  const board = state.cards(state.count('board card count', 5))
  state.expect('deck')
  const deck = state.cards(state.count('deck card count', 52))
  state.expect('seats')
  const count = state.count('model seat count', 10)
  if (count !== profile.seats) throw new Error('Wrong replay model seat count')
  const hole = variant === 'plo5' ? 5 : variant === 'plo4' ? 4 : 2
  const seats = Array.from({ length: count }, () => {
    state.expect('seat')
    const seat = { stack: state.integer('model stack'), committed: state.integer('model total committed'),
      street_committed: state.integer('model street committed'), dead_committed: state.integer('model dead committed'),
      folded: state.flag('model folded') }
    const lastActed = state.integer('model last acted price', -1)
    const hands = state.count('model range size', 1_000_000)
    for (let h = 0; h < hands; h++) {
      state.expect('hand')
      if (state.real('model hand weight') <= 0) throw new Error('Invalid model hand weight')
      state.cards(hole)
    }
    return { seat, lastActed }
  })
  const raises = version === 1
    ? Array.from({ length: 4 }, (_, street) => {
        state.expect('raises')
        if (state.integer('model raise street') !== street) throw new Error('Invalid model raise street order')
        return { maxRaises: -1, raises: parseSizeTokens(state, 'model raise') }
      })
    : Array.from({ length: 4 }, (_, street) => {
        state.expect('street_tree')
        if (state.integer('model street_tree index') !== street) throw new Error('Invalid model street_tree order')
        state.expect('max_raises')
        const maxRaises = state.integer('model max_raises', -1)
        const parts: Record<string, string[] | null> = {}
        for (const key of ['bets', 'oop_bets', 'ip_bets', 'raises', 'oop_raises', 'ip_raises']) {
          state.expect(key)
          parts[key] = state.flag(`${key} specified`) ? parseSizeTokens(state, key) : null
        }
        return { maxRaises, ...parts }
      })
  if (version === 2) {
    state.expect('locks')
    const lockCount = state.count('model lock count', 4096)
    if (lockCount > 0) throw new Error('Replay certification models must not declare behavioral locks')
  }
  const preflopSizes = version === 2 ? readPreflopSizes(state, count, board.length === 0) : []
  let tournament = null
  if (utility === 'chip_ev_pko') {
    state.expect('bounties')
    const bounties = [state.real('model bounty cash fraction'), state.real('model bounty valuation'),
      ...Array.from({ length: count }, () => state.real('model bounty'))]
    tournament = { prizes: [], outside: [], bounties }
  } else if (utility === 'icm' || utility === 'pko') {
    state.expect('prizes')
    const prizes = Array.from({ length: state.count('model prizes count', 16) }, () => state.real('model prize'))
    state.expect('outside')
    const outside = Array.from({ length: state.count('model outside count', 10000) }, () => state.integer('model outside stack', 1))
    let bounties = null
    if (utility === 'pko') {
      state.expect('bounties')
      bounties = [state.real('model bounty cash fraction'), state.real('model bounty valuation'),
        ...Array.from({ length: count }, () => state.real('model bounty'))]
    }
    tournament = { prizes, outside, bounties }
  } else if (utility !== 'chip_ev') {
    throw new Error('Unsupported replay model utility')
  }
  state.end()
  return { id, depth, variant, bb, utility, first, postflopFirst, oddChipFirst, minimumBet, currentBet,
    lastFullRaise, deadPot, limp, cold, initialStreetRaises, straddle, rake, board, deck, seats, raises, preflopSizes, tournament }
}

type TraceV2Step =
  | { kind: 'act'; player: number; action: string }
  | { kind: 'flop'; cards: string[] }
  | { kind: 'turn'; card: string }
  | { kind: 'river'; card: string }

function publicTrace(input: string) {
  const trace = new Tokens(input)
  const header = trace.word()
  if (header !== 'river-gto-trace-v1' && header !== 'river-gto-trace-v2') {
    throw new Error('Expected river-gto-trace-v1 or river-gto-trace-v2')
  }
  const version = header === 'river-gto-trace-v2' ? 2 : 1
  trace.expect('seats')
  const names = Array.from({ length: trace.count('trace seat count', 10) }, () => trace.word())
  if (new Set(names).size !== names.length || names.some((name) => !/^[A-Za-z0-9+_/-]+$/.test(name))) {
    throw new Error('Invalid or duplicate public seat names')
  }
  const seat = () => {
    const index = names.indexOf(trace.word())
    if (index < 0) throw new Error('Unknown public trace seat')
    return index
  }
  trace.expect('forced')
  const button = seat()
  const smallSeat = seat()
  const bigSeat = seat()
  const smallBlind = trace.integer('trace small blind', 1)
  const bigBlind = trace.integer('trace big blind', 1)
  if (version === 1) {
    trace.expect('actions')
    const actions = Array.from({ length: trace.count('trace action count', 1024) }, () => {
      trace.expect('act')
      const player = seat()
      const action = trace.word()
      if (!actionPattern.test(action)) throw new Error('Unsupported public trace action')
      return { player, action }
    })
    const stop = trace.word()
    if (stop !== 'flop' && stop !== 'preflop') throw new Error('Invalid replay target stage')
    const board = stop === 'flop' ? trace.cards(trace.count('trace flop card count', 3)) : []
    const expectedActor = stop === 'preflop' ? seat() : undefined
    trace.end()
    return { version: 1 as const, names, button, smallSeat, bigSeat, smallBlind, bigBlind, actions, board, expectedActor, stop }
  }

  trace.expect('steps')
  const stepCount = trace.count('trace step count', 1024)
  const steps: TraceV2Step[] = []
  const board: string[] = []
  for (let i = 0; i < stepCount; i++) {
    const kind = trace.word()
    if (kind === 'act') {
      const player = seat()
      const action = trace.word()
      if (!actionPattern.test(action)) throw new Error('Unsupported public trace action')
      steps.push({ kind: 'act', player, action })
    } else if (kind === 'flop') {
      const cards = trace.cards(3)
      board.push(...cards)
      steps.push({ kind: 'flop', cards })
    } else if (kind === 'turn' || kind === 'river') {
      const cards = trace.cards(1)
      board.push(cards[0]!)
      steps.push({ kind, card: cards[0]! })
    } else {
      throw new Error(`Unknown v2 replay step ${kind}`)
    }
  }
  if (new Set(board).size !== board.length) throw new Error('Duplicate community card in v2 trace')
  trace.expect('stop')
  const stop = trace.word()
  if (!['preflop', 'flop', 'turn', 'river'].includes(stop)) throw new Error('Invalid v2 replay target stage')
  const actorToken = trace.word()
  const expectedActor = actorToken === '*' ? undefined : (() => {
    const idx = names.indexOf(actorToken)
    if (idx < 0) throw new Error('Unknown v2 expected actor seat')
    return idx
  })()
  trace.end()
  return {
    version: 2 as const,
    names,
    button,
    smallSeat,
    bigSeat,
    smallBlind,
    bigBlind,
    steps,
    board,
    expectedActor,
    stop: stop as 'preflop' | 'flop' | 'turn' | 'river',
  }
}

export function isPreflopSpot(spot: Pick<Spot, 'spotKey'>) {
  return parseSpotKey(spot.spotKey).cards.length === 0
}

export function isFlopRoot(spot: Pick<Spot, 'spotKey'>) {
  const key = parseSpotKey(spot.spotKey)
  return key.cards.length === 3 && key.historySpot === 0 && !key.flopActions && !key.turnActions && !key.riverActions
}

export function isTurnSpot(spot: Pick<Spot, 'spotKey'>) {
  return parseSpotKey(spot.spotKey).cards.length === 4
}

export function isRiverSpot(spot: Pick<Spot, 'spotKey'>) {
  return parseSpotKey(spot.spotKey).cards.length === 5
}

const equivalent = (left: unknown, right: unknown) => JSON.stringify(left) === JSON.stringify(right)
const cardCode = (card: string) => 4 * ranks.indexOf(card[0]!) + suits.indexOf(card[1]!)

function checkPreflopSizes(start: ReturnType<typeof publicModel>, final: ReturnType<typeof publicModel>, actionHistory: string) {
  const expected = final.board.length === 0 ? rebasePreflopSizes(start.preflopSizes, actionHistory) : []
  if (!equivalent(expected, final.preflopSizes)) {
    throw new Error('Final replay model disagrees with the rebased preflop sizing overrides')
  }
}

export function checkReplay(startText: string, traceText: string, finalText: string, input: unknown,
  job: Job, spot: Spot, profile: Profile) {
  const key = parseSpotKey(spot.spotKey)
  const start = publicModel(startText, profile)
  const final = publicModel(finalText, profile)
  const trace = publicTrace(traceText)
  const result = object(input, 'native public replay report')

  const { smallSeat, bigSeat, button, smallBlind, bigBlind } = trace
  const seatCount = profile.seats
  const buttonLabels = seatCount === 2 ? ['SB', 'BTN', 'BU', 'SB/BTN', 'BTN/SB'] : ['BTN', 'BU']
  if (!buttonLabels.includes(trace.names[button]!) || trace.names[bigSeat] !== 'BB' ||
    (seatCount > 2 && trace.names[smallSeat] !== 'SB') ||
    (spot.seatPositions && !equivalent(spot.seatPositions, trace.names))) {
    throw new Error('Replay named seats disagree with the catalog or the physical button and blinds')
  }
  const small = seatCount === 2 ? button : (button + 1) % seatCount
  const straddle = start.straddle[0]!
  const straddleAmount = start.straddle[1]!
  const lastPost = straddle < 0 ? bigSeat : straddle
  if (small !== smallSeat || bigSeat !== (smallSeat + 1) % seatCount ||
    bigBlind <= smallBlind || (straddle < 0 ? straddleAmount !== 0 :
      seatCount < 3 || straddle !== (bigSeat + 1) % seatCount || straddleAmount <= bigBlind) ||
    start.minimumBet !== bigBlind || start.bb !== bigBlind ||
    start.currentBet !== (straddle < 0 ? bigBlind : straddleAmount) ||
    (straddle < 0 && start.lastFullRaise !== bigBlind) || start.first !== (lastPost + 1) % seatCount ||
    start.postflopFirst !== (button + 1) % seatCount) throw new Error('Replay start has inconsistent forced betting geometry')
  if (spot.startingStacksBb && !equivalent(spot.startingStacksBb,
    start.seats.map(({ seat }) => (seat.stack + seat.committed + seat.dead_committed) / start.bb))) {
    throw new Error('Replayed starting stack in big blinds differs from the exact catalog')
  }
  for (const [i, entry] of start.seats.entries()) {
    const seat = entry.seat
    const cap = seat.stack + seat.street_committed
    const posted = i === smallSeat ? smallBlind : i === bigSeat ? bigBlind : i === straddle ? straddleAmount : 0
    if (seat.folded || entry.lastActed !== -1 || seat.committed !== seat.street_committed ||
      seat.street_committed !== Math.min(cap, posted) || (i === straddle && seat.street_committed !== straddleAmount)) {
      throw new Error('Replay start has undeclared or inconsistent forced posts')
    }
  }

  if (trace.version === 2) {
    const targetStreet = ['preflop', 'flop', 'turn', 'river'].indexOf(trace.stop)
    const expectedBoardLen = [0, 3, 4, 5][targetStreet]!
    if (key.cards.length !== expectedBoardLen || start.id !== job.profile || final.id !== job.profile ||
      start.depth !== job.depth || final.depth !== job.depth || start.board.length !== 0 ||
      final.board.join('') !== key.board || trace.board.join('') !== key.board ||
      trace.names.length !== profile.seats || job.actorPos === undefined || trace.names[job.actorSeat] !== job.actorPos ||
      (trace.expectedActor !== undefined && trace.expectedActor !== job.actorSeat) ||
      start.initialStreetRaises !== 0) {
      throw new Error('v2 replay model, trace board or named actor do not match the exact catalog spot')
    }

    const staticProfile = (model: typeof start) => ({ variant: model.variant, bb: model.bb, utility: model.utility,
      postflopFirst: model.postflopFirst, oddChipFirst: model.oddChipFirst, minimumBet: model.minimumBet,
      deadPot: model.deadPot, limp: model.limp, cold: model.cold, straddle: model.straddle,
      rake: model.rake, tournament: model.tournament, sizes: model.raises.slice(targetStreet),
      deck: (model.deck.length ? model.deck : [...ranks].flatMap((rank) => [...suits].map((suit) => rank + suit)))
        .filter((card) => !trace.board.includes(card)).sort() })
    if (!equivalent(staticProfile(start), staticProfile(final))) {
      throw new Error('Start and final v2 replay models disagree on rules, utility or native sizing')
    }

    const simSeats = start.seats.map(({ seat }) => ({
      stack: seat.stack,
      committed: seat.committed,
      street: seat.street_committed,
      dead: seat.dead_committed,
      folded: false,
      acted: null as number | null,
    }))
    let curStreet = 0
    let curPrice = start.currentBet
    let usedRaises = 0
    let actionHistory = ''
    const streetActionBuckets: [string[], string[], string[], string[]] = [[], [], [], []]
    const expectedLegacyByStreet = [
      key.preflopActions ? key.preflopActions.split('-') : [],
      key.flopActions ? key.flopActions.split('-') : [],
      key.turnActions ? key.turnActions.split('-') : [],
      key.riverActions ? key.riverActions.split('-') : [],
    ] as const

    for (const step of trace.steps) {
      if (step.kind === 'flop') {
        curStreet = 1
        curPrice = 0
        usedRaises = 0
        for (const s of simSeats) { s.street = 0; s.acted = null }
        const sortedCodes = step.cards.map(cardCode).sort((a, b) => a - b)
        actionHistory += `/board,${sortedCodes.join(',')}`
      } else if (step.kind === 'turn' || step.kind === 'river') {
        curStreet = step.kind === 'turn' ? 2 : 3
        curPrice = 0
        usedRaises = 0
        for (const s of simSeats) { s.street = 0; s.acted = null }
        actionHistory += `/board,${cardCode(step.card)}`
      } else {
        const s = simSeats[step.player]!
        const idxInStreet = streetActionBuckets[curStreet]!.length
        const expectedLegacy = expectedLegacyByStreet[curStreet]![idxInStreet]
        if (!expectedLegacy) throw new Error('v2 trace has more actions on street than exact spotKey')
        const cap = s.stack + s.street
        const potBefore = start.deadPot + simSeats.reduce((acc, x) => acc + x.committed + x.dead, 0)
        const ok = curStreet === 0
          ? legalLegacyLabel(step.action, expectedLegacy, cap, start.bb)
          : legalPostflopLegacyLabel(step.action, expectedLegacy, potBefore, curPrice, cap, start.bb)
        if (!ok) throw new Error(`v2 trace action ${step.action} disagrees with legacy token ${expectedLegacy}`)
        streetActionBuckets[curStreet]!.push(expectedLegacy)

        if (step.action === 'fold') {
          s.folded = true
        } else if (step.action === 'check' || step.action === 'call') {
          const owed = Math.max(0, curPrice - s.street)
          const call = Math.min(owed, s.stack)
          s.stack -= call
          s.committed += call
          s.street += call
          s.acted = curPrice
        } else {
          const target = Number(step.action.slice(6))
          const debit = target - s.street
          s.stack -= debit
          s.committed += debit
          s.street = target
          if (curPrice > 0) usedRaises++
          curPrice = target
          s.acted = curPrice
        }
        actionHistory += `/${step.player}=${step.action}`
      }
    }
    for (let st = 0; st < 4; st++) {
      if (streetActionBuckets[st]!.length !== expectedLegacyByStreet[st]!.length) {
        throw new Error('v2 trace street actions do not exhaust exact spotKey action tokens')
      }
    }
    checkPreflopSizes(start, final, actionHistory)
    if (result.schema !== 'river-gto-replay/v2' || result.profile !== job.profile || result.variant !== profile.variant ||
      result.depth_bb !== job.depth || result.chips_per_bb !== final.bb || result.street !== targetStreet ||
      result.initial_street_raises !== usedRaises || final.initialStreetRaises !== usedRaises ||
      result.actor_seat !== job.actorSeat || result.actor_pos !== job.actorPos || final.first !== job.actorSeat ||
      result.postflop_first !== final.postflopFirst || result.odd_chip_first !== final.oddChipFirst ||
      result.minimum_bet !== final.minimumBet || result.external_dead_pot !== final.deadPot ||
      result.current_bet !== final.currentBet || result.last_full_raise !== final.lastFullRaise ||
      result.action_history !== actionHistory || !equivalent(result.board, trace.board)) {
      throw new Error('Native v2 replay report differs from the final public snapshot')
    }
    const pot = integer(result.pot, 'native v2 replay pot')
    if (spot.publicPotBb !== undefined && pot / final.bb !== spot.publicPotBb) {
      throw new Error('Native v2 replay pot differs from the exact catalog public pot')
    }
    if (pot !== final.seats.reduce((sum, { seat }) => sum + seat.committed + seat.dead_committed, final.deadPot)) {
      throw new Error('Native v2 replay pot differs from final contributions')
    }
    const reportedSeats = list(result.seats, 'native v2 replay seats')
    if (reportedSeats.length !== profile.seats || final.seats.some(({ seat, lastActed }, i) => {
      const reported = object(reportedSeats[i], 'native v2 replay seat')
      const sim = simSeats[i]!
      const expectedActed = lastActed === -1 ? null : lastActed
      return reported.position !== trace.names[i] ||
        seat.stack !== sim.stack || seat.committed !== sim.committed || seat.street_committed !== sim.street ||
        seat.dead_committed !== sim.dead || seat.folded !== sim.folded || expectedActed !== sim.acted ||
        reported.last_acted_bet !== expectedActed ||
        Object.entries(seat).some(([name, value]) => reported[name] !== value)
    })) {
      throw new Error('Native v2 replay seat balances or public flags differ from the final snapshot')
    }
    if (spot.livePositions && !equivalent([...spot.livePositions].sort(),
      trace.names.filter((_, idx) => !simSeats[idx]!.folded).sort())) {
      throw new Error('Replayed live positions differ from the exact catalog lineup')
    }
    const actions = list(result.actions, 'native v2 replay next legal actions').map((item) => text(item, 'native v2 replay next action'))
    if (actions.length === 0 || new Set(actions).size !== actions.length || actions.some((a) => !actionPattern.test(a))) {
      throw new Error('Invalid native v2 replay root actions')
    }
    return { actions, pot, actionHistory }
  }

  const preflop = key.cards.length === 0
  if (!preflop && !isFlopRoot(spot)) throw new Error('Native replay v1 proof supports an exact preflop decision or flop root')
  if (start.id !== job.profile || final.id !== job.profile || start.depth !== job.depth || final.depth !== job.depth ||
    start.board.length !== 0 || final.board.join('') !== key.board || trace.board.join('') !== key.board ||
    trace.names.length !== profile.seats || job.actorPos === undefined || trace.names[job.actorSeat] !== job.actorPos ||
    (preflop ? trace.stop !== 'preflop' || trace.expectedActor !== job.actorSeat : trace.stop !== 'flop')) {
    throw new Error('Replay model, trace board or named actor do not match the exact catalog spot')
  }
  if (start.initialStreetRaises !== 0 || (!preflop && final.initialStreetRaises !== 0)) {
    throw new Error('Replay start or flop root has nonzero initial street raises')
  }
  const expectedLine = key.preflopActions
  const legacy = expectedLine ? expectedLine.split('-') : []
  if (legacy.length !== trace.actions.length || trace.actions.some(({ player, action }, i) => {
    const seat = start.seats[player]!.seat
    return !legalLegacyLabel(action, legacy[i]!, seat.stack + seat.street_committed, start.bb)
  })) throw new Error('Native trace actions do not match the catalog replay action line')

  const staticProfile = (model: typeof start) => ({ variant: model.variant, bb: model.bb, utility: model.utility,
    postflopFirst: model.postflopFirst, oddChipFirst: model.oddChipFirst, minimumBet: model.minimumBet,
    deadPot: model.deadPot, limp: model.limp, cold: model.cold, straddle: model.straddle,
    rake: model.rake, tournament: model.tournament, sizes: model.raises.slice(preflop ? 0 : 1),
    deck: (model.deck.length ? model.deck : [...ranks].flatMap((rank) => [...suits].map((suit) => rank + suit)))
      .filter((card) => !trace.board.includes(card)).sort() })
  if (!equivalent(staticProfile(start), staticProfile(final))) throw new Error('Start and final replay models disagree on rules, utility or native sizing')

  const codes = trace.board.map((card) => 4 * ranks.indexOf(card[0]!) + suits.indexOf(card[1]!)).sort((a, b) => a - b)
  const actionHistory = trace.actions.map(({ player, action }) => `/${player}=${action}`).join('') +
    (preflop ? '' : `/board,${codes.join(',')}`)
  checkPreflopSizes(start, final, actionHistory)
  if (preflop && start.preflopSizes.length > 0) {
    const usedRaises = trace.actions.filter(({ action }) => action.startsWith('raise:')).length
    if (final.initialStreetRaises !== usedRaises || result.initial_street_raises !== usedRaises) {
      throw new Error('Final replay model disagrees with the preflop raise count')
    }
  }
  if (result.schema !== 'river-gto-replay/v1' || result.profile !== job.profile || result.variant !== profile.variant ||
    result.depth_bb !== job.depth || result.chips_per_bb !== final.bb || result.actor_seat !== job.actorSeat ||
    result.actor_pos !== job.actorPos || final.first !== job.actorSeat || result.postflop_first !== final.postflopFirst ||
    result.odd_chip_first !== final.oddChipFirst || result.minimum_bet !== final.minimumBet ||
    result.external_dead_pot !== final.deadPot || result.current_bet !== final.currentBet ||
    result.last_full_raise !== final.lastFullRaise || (!preflop && (final.currentBet !== 0 || final.lastFullRaise !== final.minimumBet)) ||
    result.action_history !== actionHistory || !equivalent(result.board, trace.board)) {
    throw new Error('Native replay report differs from the final public snapshot')
  }
  const pot = integer(result.pot, 'native replay pot')
  if (spot.publicPotBb !== undefined && pot / final.bb !== spot.publicPotBb) {
    throw new Error('Native replay pot differs from the exact catalog public pot')
  }
  if (pot !== final.seats.reduce((sum, { seat }) => sum + seat.committed + seat.dead_committed, final.deadPot)) {
    throw new Error('Native replay pot differs from final contributions')
  }
  const reportedSeats = list(result.seats, 'native replay seats')
  const folded = new Set(trace.actions.filter(({ action }) => action === 'fold').map(({ player }) => player))
  if (reportedSeats.length !== profile.seats || final.seats.some(({ seat, lastActed }, i) => {
    const reported = object(reportedSeats[i], 'native replay seat')
    const initial = start.seats[i]!.seat
    const expectedActed = lastActed === -1 ? null : lastActed
    const incorrectStreet = preflop ? seat.street_committed !== seat.committed || reported.last_acted_bet !== expectedActed :
      lastActed !== -1 || seat.street_committed !== 0 || (reported.last_acted_bet !== undefined && reported.last_acted_bet !== null)
    return reported.position !== trace.names[i] || incorrectStreet ||
      seat.folded !== folded.has(i) || seat.dead_committed !== initial.dead_committed ||
      seat.stack + seat.committed !== initial.stack + initial.committed || seat.committed < initial.committed ||
      Object.entries(seat).some(([name, value]) => reported[name] !== value)
  })) throw new Error('Native replay seat balances or public flags differ from the final snapshot')
  if (spot.livePositions && !equivalent([...spot.livePositions].sort(),
    trace.names.filter((_, seat) => !folded.has(seat)).sort())) throw new Error('Replayed live positions differ from the exact catalog lineup')
  const actions = list(result.actions, 'native replay next legal actions').map((item) => text(item, 'native replay next action'))
  if (actions.length === 0 || new Set(actions).size !== actions.length ||
    (preflop ? actions.some((action) => !actionPattern.test(action)) :
      actions[0] !== 'check' || actions.slice(1).some((action) => !/^raise:[1-9][0-9]*$/.test(action)))) {
    throw new Error('Invalid native replay root actions')
  }
  return { actions, pot, actionHistory }
}
