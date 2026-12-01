import { deck, score } from '../../../data/public/poker.js'

export const BIG_BLIND = 100
export const SPARRING_SEAT_COUNTS = [2, 3, 6] as const
const POSITIONS = ['BTN', 'SB', 'BB', 'UTG', 'HJ', 'CO']
const STREETS = ['preflop', 'flop', 'turn', 'river'] as const
export type SparringStreet = (typeof STREETS)[number]

export type SparringAction =
  | { kind: 'fold' | 'check' | 'call' }
  | { kind: 'wager'; to: number }

type Seat = {
  pos: string
  hole: string[]
  start: number
  stack: number
  streetChips: number
  total: number
  folded: boolean
  actedAt: number | null
}

export type SparringEvent = {
  street: SparringStreet
  seat: number
  kind: 'smallBlind' | 'bigBlind' | 'fold' | 'check' | 'call' | 'bet' | 'raise'
  amount: number
  added: number
  allIn: boolean
}

type Settlement = {
  showdown: boolean
  pots: { amount: number; winners: number[] }[]
  refunds: number[]
}

export type SparringHand = {
  seats: Seat[]
  button: number
  actor: number | null
  street: SparringStreet
  board: string[]
  remainingDeck: number[]
  bet: number
  fullRaise: number
  history: SparringEvent[]
  result: Settlement | null
}

export function sparringPot(hand: SparringHand): number {
  return hand.seats.reduce((sum, seat) => sum + seat.total, 0)
}

function pay(seat: Seat, amount: number): void {
  seat.stack -= amount
  seat.streetChips += amount
  seat.total += amount
}

function draw(hand: SparringHand): number {
  return hand.remainingDeck.pop()!
}

export function dealSparringHand(stacks: readonly number[], button: number, random = Math.random): SparringHand {
  const count = stacks.length
  if (!SPARRING_SEAT_COUNTS.some((n) => n === count) ||
      stacks.some((stack) => !Number.isSafeInteger(stack) || stack <= 0) ||
      !Number.isInteger(button) || button < 0 || button >= count) {
    throw new RangeError('牌桌人数、筹码或按钮位无效')
  }
  const remainingDeck = deck.map((_, index) => index)
  for (let i = remainingDeck.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1))
    ;[remainingDeck[i], remainingDeck[j]] = [remainingDeck[j], remainingDeck[i]]
  }
  const smallBlind = count === 2 ? button : (button + 1) % count
  const bigBlind = (smallBlind + 1) % count
  const hand: SparringHand = {
    seats: stacks.map((stack, index) => ({
      pos: count === 2 ? (index === button ? 'BTN/SB' : 'BB') : POSITIONS[(index - button + count) % count],
      hole: [],
      start: stack,
      stack,
      streetChips: 0,
      total: 0,
      folded: false,
      actedAt: null,
    })),
    button,
    actor: null,
    street: 'preflop',
    board: [],
    remainingDeck,
    bet: BIG_BLIND,
    fullRaise: BIG_BLIND,
    history: [],
    result: null,
  }
  for (let round = 0; round < 2; round++) {
    for (let offset = 0; offset < count; offset++) {
      hand.seats[(smallBlind + offset) % count].hole.push(deck[draw(hand)])
    }
  }
  for (const [index, kind, blind] of [[smallBlind, 'smallBlind', BIG_BLIND / 2], [bigBlind, 'bigBlind', BIG_BLIND]] as const) {
    const seat = hand.seats[index]
    const amount = Math.min(blind, seat.stack)
    pay(seat, amount)
    hand.history.push({ street: 'preflop', seat: index, kind, amount, added: amount, allIn: seat.stack === 0 })
  }
  advance(hand, bigBlind)
  return hand
}

function playersWithChips(hand: SparringHand): Seat[] {
  return hand.seats.filter((seat) => !seat.folded && seat.stack > 0)
}

function callTarget(hand: SparringHand, seat: Seat, canContestWager: boolean): number {
  // When everyone else is all-in, only their actual contributions can be called.
  return canContestWager ? hand.bet : Math.max(0, ...hand.seats
    .filter((other) => other !== seat && !other.folded)
    .map((other) => other.streetChips))
}

export function sparringOptions(hand: SparringHand) {
  if (hand.actor === null || hand.result) return null
  const seat = hand.seats[hand.actor]
  const canContestWager = playersWithChips(hand).length > 1
  const owed = Math.max(0, callTarget(hand, seat, canContestWager) - seat.streetChips)
  const max = seat.streetChips + seat.stack
  const reopened = seat.actedAt === null || hand.bet - seat.actedAt >= hand.fullRaise
  // A short all-in is the only legal wager below the normal minimum.
  const wager = canContestWager && max > hand.bet && reopened
    ? { min: Math.min(max, hand.bet + hand.fullRaise), max, kind: hand.bet ? 'raise' as const : 'bet' as const }
    : null
  return { call: Math.min(owed, seat.stack), wager }
}

export function playSparringAction(hand: SparringHand, index: number, action: SparringAction): boolean {
  const options = sparringOptions(hand)
  if (!options || hand.actor !== index) return false

  const seat = hand.seats[index]
  const stackBefore = seat.stack
  let kind: SparringEvent['kind']
  let amount = 0
  switch (action.kind) {
    case 'fold':
      if (!options.call) return false
      seat.folded = true
      kind = 'fold'
      break
    case 'check':
      if (options.call) return false
      kind = 'check'
      break
    case 'call':
      if (!options.call) return false
      pay(seat, options.call)
      amount = options.call
      kind = 'call'
      break
    case 'wager': {
      const bounds = options.wager
      if (!bounds || !Number.isInteger(action.to) || action.to < bounds.min || action.to > bounds.max) return false
      const increment = action.to - hand.bet
      if (increment >= hand.fullRaise) hand.fullRaise = increment
      hand.bet = action.to
      pay(seat, action.to - seat.streetChips)
      amount = action.to
      kind = bounds.kind
      break
    }
  }
  seat.actedAt = hand.bet
  hand.history.push({ street: hand.street, seat: index, kind, amount, added: stackBefore - seat.stack, allIn: seat.stack === 0 })
  advance(hand, index)
  return true
}

function advance(hand: SparringHand, lastActor: number): void {
  const { seats } = hand
  if (seats.filter((seat) => !seat.folded).length === 1) {
    settle(hand, false)
    return
  }
  const canContestWager = playersWithChips(hand).length > 1
  for (let offset = 1; offset <= seats.length; offset++) {
    const index = (lastActor + offset) % seats.length
    const seat = seats[index]
    if (seat.folded || !seat.stack) continue
    const needsAction = seat.streetChips < callTarget(hand, seat, canContestWager) ||
      (canContestWager && seat.actedAt === null)
    if (needsAction) {
      hand.actor = index
      return
    }
  }
  if (!canContestWager || hand.street === 'river') {
    while (hand.board.length < 5) hand.board.push(deck[draw(hand)])
    hand.street = 'river'
    settle(hand, true)
    return
  }
  hand.street = STREETS[STREETS.indexOf(hand.street) + 1]
  const boardSize = hand.street === 'flop' ? 3 : hand.street === 'turn' ? 4 : 5
  while (hand.board.length < boardSize) hand.board.push(deck[draw(hand)])
  hand.bet = 0
  hand.fullRaise = BIG_BLIND
  for (const seat of seats) {
    seat.streetChips = 0
    seat.actedAt = null
  }
  advance(hand, hand.button)
}

function settle(hand: SparringHand, showdown: boolean): void {
  const { seats } = hand
  // In a tie, award the first odd chip to the winner closest clockwise to the button.
  const clockwise = Array.from(seats, (_, offset) => (hand.button + offset + 1) % seats.length)
  const scores = seats.map((seat) => seat.folded ? -1 : showdown
    ? score([...seat.hole, ...hand.board].map((card) => deck.indexOf(card)))
    : 0)
  const levels = [...new Set(seats.map((seat) => seat.total).filter(Boolean))].sort((a, b) => a - b)
  const pools: { amount: number; eligible: number[] }[] = []
  const refunds = seats.map(() => 0)
  let previous = 0
  for (const level of levels) {
    const contributors = clockwise.filter((index) => seats[index].total >= level)
    const amount = (level - previous) * contributors.length
    previous = level
    if (contributors.length === 1) {
      refunds[contributors[0]] += amount
      seats[contributors[0]].stack += amount
      continue
    }
    const eligible = contributors.filter((index) => !seats[index].folded)
    const prior = pools.at(-1)
    // Folded contributions add dead money; they do not create a new pot by themselves.
    if (prior && eligible.length === prior.eligible.length) prior.amount += amount
    else pools.push({ amount, eligible })
  }
  const pots = pools.map(({ amount, eligible }) => {
    const best = Math.max(...eligible.map((index) => scores[index]))
    const winners = eligible.filter((index) => scores[index] === best)
    winners.forEach((index, order) => {
      seats[index].stack += Math.floor(amount / winners.length) + Number(order < amount % winners.length)
    })
    return { amount, winners }
  })
  hand.actor = null
  hand.result = { showdown, pots, refunds }
}
