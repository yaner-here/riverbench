import { expect, test } from 'bun:test'
import { deck } from '../../../app/data/public/poker.js'
import {
  dealSparringHand, playSparringAction, sparringOptions, sparringPot, type SparringAction, type SparringHand,
} from '../../../app/features/practice/public/trainer/sparring-hand.ts'
import { chooseSparringAction } from '../../../app/features/practice/public/trainer/sparring-opponent.ts'

function play(hand: SparringHand, actor: number, action: SparringAction): void {
  expect(hand.actor).toBe(actor)
  expect(playSparringAction(hand, actor, action)).toBe(true)
}

function rigShowdown(hand: SparringHand, holes: string[], board: string): void {
  const boardCards = board.split(' ')
  holes.forEach((hole, index) => { hand.seats[index].hole = hole.split(' ') })
  const used = new Set([...boardCards, ...hand.seats.flatMap((seat) => seat.hole)])
  const drawOrder = [...boardCards, ...deck.filter((card) => !used.has(card))]
  hand.remainingDeck = drawOrder.reverse().map((card) => deck.indexOf(card))
}

test('three seats rotate correctly and re-raises reopen the same street for previous callers', () => {
  const hand = dealSparringHand([10000, 10000, 10000], 0, () => 0.5)
  expect(hand.seats.map((seat) => seat.pos)).toEqual(['BTN', 'SB', 'BB'])
  expect(sparringPot(hand)).toBe(150)
  expect(playSparringAction(hand, 2, { kind: 'call' })).toBe(false)
  expect(playSparringAction(hand, 0, { kind: 'wager', to: 199 })).toBe(false)
  expect(playSparringAction(hand, 0, { kind: 'check' })).toBe(false)
  play(hand, 0, { kind: 'wager', to: 300 })
  play(hand, 1, { kind: 'call' })
  play(hand, 2, { kind: 'wager', to: 900 })
  expect(sparringOptions(hand)).toMatchObject({ call: 600, wager: { min: 1500 } })
  play(hand, 0, { kind: 'call' })
  expect(hand.street).toBe('preflop')
  play(hand, 1, { kind: 'fold' })
  expect(hand.street).toBe('flop')
  expect(sparringPot(hand)).toBe(2100)
  play(hand, 2, { kind: 'check' })
  play(hand, 0, { kind: 'check' })
  expect(hand.street).toBe('turn')
  expect(hand.actor).toBe(2)
})

test('heads-up button starts preflop while big blind has the option and acts first postflop', () => {
  const hand = dealSparringHand([4000, 4000], 1, () => 0.5)
  expect(hand.history.map(({ seat, amount }) => [seat, amount])).toEqual([[1, 50], [0, 100]])
  play(hand, 1, { kind: 'call' })
  expect(sparringOptions(hand)).toMatchObject({ call: 0, wager: { min: 200 } })
  play(hand, 0, { kind: 'check' })
  expect(hand.street).toBe('flop')
  expect(hand.actor).toBe(0)
})

test('a single short shove does not reopen raising; cumulative short shoves can', () => {
  const single = dealSparringHand([2000, 350, 2000], 0, () => 0.5)
  play(single, 0, { kind: 'wager', to: 300 })
  play(single, 1, { kind: 'wager', to: 350 })
  expect(sparringOptions(single)).toMatchObject({ wager: { min: 550 } })
  play(single, 2, { kind: 'call' })
  expect(sparringOptions(single)).toEqual({ call: 50, wager: null })
  expect(playSparringAction(single, 0, { kind: 'wager', to: 550 })).toBe(false)
  play(single, 0, { kind: 'call' })
  expect(single.street).toBe('flop')

  const cumulative = dealSparringHand([2000, 2000, 2000, 2000, 350, 500], 0, () => 0.5)
  play(cumulative, 3, { kind: 'wager', to: 300 })
  play(cumulative, 4, { kind: 'wager', to: 350 })
  play(cumulative, 5, { kind: 'wager', to: 500 })
  play(cumulative, 0, { kind: 'call' })
  play(cumulative, 1, { kind: 'fold' })
  play(cumulative, 2, { kind: 'fold' })
  expect(sparringOptions(cumulative)).toMatchObject({ call: 200, wager: { min: 700 } })
  play(cumulative, 3, { kind: 'wager', to: 700 })
  expect(cumulative.actor).toBe(0)
})

test('a short big blind keeps the nominal bring-in until only one other player can act', () => {
  const multiway = dealSparringHand([4000, 4000, 70], 0, () => 0.5)
  expect(sparringOptions(multiway)).toMatchObject({ call: 100, wager: { min: 200 } })
  play(multiway, 0, { kind: 'fold' })
  expect(sparringOptions(multiway)).toEqual({ call: 20, wager: null })
  play(multiway, 1, { kind: 'call' })
  expect(multiway.result).toMatchObject({ showdown: true, pots: [{ amount: 140 }] })
})

test('all-in runout awards only eligible players and refunds the uncalled excess', () => {
  const hand = dealSparringHand([1000, 2500, 1800], 0, () => 0.5)
  rigShowdown(hand, ['As Ad', 'Qs Qd', 'Ks Kd'], '2s 3h 7d 9c Jh')
  play(hand, 0, { kind: 'wager', to: 1000 })
  play(hand, 1, { kind: 'wager', to: 2500 })
  expect(sparringOptions(hand)).toEqual({ call: 1700, wager: null })
  play(hand, 2, { kind: 'call' })
  expect(hand.actor).toBeNull()
  expect(hand.board).toHaveLength(5)
  expect(hand.result).toEqual({
    showdown: true, pots: [{ amount: 3000, winners: [0] }, { amount: 1600, winners: [2] }], refunds: [0, 700, 0],
  })
  expect(hand.seats.map((seat) => seat.stack)).toEqual([3000, 700, 1600])
})

test('folded chips stay in one tied pot and the first odd chip goes clockwise from the button', () => {
  const hand = dealSparringHand([2000, 2000, 2000], 0, () => 0.5)
  rigShowdown(hand, ['2s 2h', '3s 3h', '4s 4h'], 'As Ks Qs Js Ts')
  play(hand, 0, { kind: 'wager', to: 201 })
  play(hand, 1, { kind: 'wager', to: 500 })
  play(hand, 2, { kind: 'call' })
  play(hand, 0, { kind: 'fold' })
  for (const street of ['flop', 'turn', 'river'] as const) {
    expect(hand.street).toBe(street)
    play(hand, 1, { kind: 'check' })
    play(hand, 2, { kind: 'check' })
  }
  expect(hand.result?.pots).toEqual([{ amount: 1201, winners: [1, 2] }])
  expect(hand.seats.map((seat) => seat.stack)).toEqual([1799, 2101, 2100])
})

test('bots vary legal actions and cannot use other real private cards', () => {
  const hand = dealSparringHand([4000, 4000, 4000], 0, () => 0.5)
  play(hand, 0, { kind: 'wager', to: 250 })
  const rolls = Array.from({ length: 100 }, (_, index) => index / 100)
  const decisions = rolls.map((roll) => chooseSparringAction(hand, 'balanced', () => roll))
  expect(new Set(decisions.map((action) => action?.kind))).toEqual(new Set(['fold', 'call', 'wager']))
  hand.seats[0].hole = ['As', 'Ah']
  hand.seats[2].hole = ['Ac', 'Ad']
  expect(rolls.map((roll) => chooseSparringAction(hand, 'balanced', () => roll))).toEqual(decisions)
  const counts = (style: 'tight' | 'aggressive', kind: string) =>
    rolls.filter((roll) => chooseSparringAction(hand, style, () => roll)?.kind === kind).length
  expect(counts('tight', 'fold')).toBeGreaterThan(counts('aggressive', 'fold'))
  expect(counts('aggressive', 'wager')).toBeGreaterThan(counts('tight', 'wager'))
})

test('randomized 2-, 3- and 6-player hands settle with unique cards and conserved chips', () => {
  let seed = 73
  const random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32)
  for (const numSeats of [2, 3, 6]) {
    for (let trial = 0; trial < 60; trial++) {
      const stacks = Array.from({ length: numSeats }, () => 1 + Math.floor(random() * 8000))
      const hand = dealSparringHand(stacks, trial % numSeats, random)
      for (let turn = 0; hand.actor !== null && turn < 180; turn++) {
        const options = sparringOptions(hand)!
        const roll = random()
        let action: SparringAction = { kind: options.call ? 'call' : 'check' }
        if (roll < 0.2 && options.call) action = { kind: 'fold' }
        if (roll > 0.7 && options.wager) {
          action = { kind: 'wager', to: roll > 0.92 ? options.wager.max : options.wager.min }
        }
        play(hand, hand.actor, action)
      }
      expect(hand.result).not.toBeNull()
      expect(hand.result?.pots.every((pot) => pot.winners.length > 0 && pot.winners.every((seat) => !hand.seats[seat].folded))).toBe(true)
      const dealt = [...hand.seats.flatMap((seat) => seat.hole), ...hand.board]
      expect(new Set(dealt).size).toBe(dealt.length)
      expect(hand.seats.every((seat) => seat.stack >= 0)).toBe(true)
      expect(hand.seats.reduce((sum, seat) => sum + seat.stack, 0)).toBe(stacks.reduce((sum, stack) => sum + stack, 0))
    }
  }
})
