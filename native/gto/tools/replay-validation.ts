import { integer, list, object, parseSpotKey, real, text, type Job, type Profile, type Spot } from './batch-validation.ts'
import { legalLegacyLabel } from './legacy-actions.ts'

const ranks = '23456789TJQKA'
const suits = 'cdhs'
const cardPattern = /^[2-9TJQKA][cdhs]$/
const actionPattern = /^(?:fold|check|call|raise:[1-9][0-9]*)$/

class Tokens {
  private readonly fields: string[]
  private at = 0

  constructor(input: string) { this.fields = input.trim().split(/\s+/) }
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
  let tournament = null
  if (utility === 'icm' || utility === 'pko') {
    state.expect('prizes')
    const prizes = Array.from({ length: state.count('model prizes count', 16) }, () => state.real('model prize'))
    state.expect('outside')
    const outside = Array.from({ length: state.count('model outside count', 16) }, () => state.integer('model outside stack', 1))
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
    lastFullRaise, deadPot, limp, cold, initialStreetRaises, straddle, rake, board, deck, seats, raises, tournament }
}

function publicTrace(input: string) {
  const trace = new Tokens(input)
  trace.expect('river-gto-trace-v1')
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
  return { names, button, smallSeat, bigSeat, smallBlind, bigBlind, actions, board, expectedActor, stop }
}

export function isPreflopSpot(spot: Pick<Spot, 'spotKey'>) {
  return parseSpotKey(spot.spotKey).cards.length === 0
}

export function isFlopRoot(spot: Pick<Spot, 'spotKey'>) {
  const key = parseSpotKey(spot.spotKey)
  return key.cards.length === 3 && key.historySpot === 0 && !key.flopActions && !key.turnActions && !key.riverActions
}

const equivalent = (left: unknown, right: unknown) => JSON.stringify(left) === JSON.stringify(right)

export function checkReplay(startText: string, traceText: string, finalText: string, input: unknown,
  job: Job, spot: Spot, profile: Profile) {
  const key = parseSpotKey(spot.spotKey)
  const preflop = key.cards.length === 0
  if (!preflop && !isFlopRoot(spot)) throw new Error('Native replay proof supports an exact preflop decision or flop root')
  const start = publicModel(startText, profile)
  const final = publicModel(finalText, profile)
  const trace = publicTrace(traceText)
  const result = object(input, 'native public replay report')
  if (start.id !== job.profile || final.id !== job.profile || start.depth !== job.depth || final.depth !== job.depth ||
    start.board.length !== 0 || final.board.join('') !== key.board || trace.board.join('') !== key.board ||
    trace.names.length !== profile.seats || job.actorPos === undefined || trace.names[job.actorSeat] !== job.actorPos ||
    (preflop ? trace.stop !== 'preflop' || trace.expectedActor !== job.actorSeat : trace.stop !== 'flop')) {
    throw new Error('Replay model, trace board or named actor do not match the exact catalog spot')
  }
  if (start.initialStreetRaises !== 0 || (!preflop && final.initialStreetRaises !== 0)) {
    throw new Error('Replay start or flop root has nonzero initial street raises')
  }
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
