import { expect, test } from 'bun:test'
import { projectMultiStreetRanges } from '../../../scripts/gto/posterior.ts'

const board = ['As', 'Kd', '7c']
const afterOpen = '/0=raise:5'
const afterFold = `${afterOpen}/1=fold`
const atFlop = `${afterFold}/2=call/board,20,45,51`

function strategyRow(player: number, hand: string[], history: string, actions: string[], probabilities: number[]) {
  const codes = hand.map(card => 4 * '23456789TJQKA'.indexOf(card[0]!) + 'cdhs'.indexOf(card[1]!))
  const information_set = `${codes.sort((a, b) => a - b).join(',')},|${history}`
  return { player, information_set, actions, probabilities }
}

function fixture() {
  const queens = ['Qs', 'Qd']
  const jacks = ['Js', 'Jd']
  const boardBlocked = ['As', 'Ah']
  const eliminatedNine = ['9c', '9d']
  const suitedOther = ['7d', '8h']
  const tens = ['Tc', 'Td']
  const kings = ['Ks', 'Kh']
  const nines = ['9s', '9d']
  return {
    chipsPerBb: 2,
    startingRanges: [
      { stack: 200, streetCommitted: 0, folded: false, hands: [
        { cards: queens, weight: 2 }, { cards: jacks, weight: 1 },
        { cards: boardBlocked, weight: 7 }, { cards: eliminatedNine, weight: 1 },
      ] },
      { stack: 199, streetCommitted: 1, folded: false, hands: [
        { cards: suitedOther, weight: 2 }, { cards: tens, weight: 1 },
      ] },
      { stack: 198, streetCommitted: 2, folded: false, hands: [
        { cards: kings, weight: 1 }, { cards: nines, weight: 3 },
      ] },
    ],
    steps: [{ kind: 'action' as const, seat: 0, action: 'raise:5', legacyAction: 'R2.5' }, { kind: 'action' as const, seat: 1, action: 'fold', legacyAction: 'F' },
      { kind: 'action' as const, seat: 2, action: 'call', legacyAction: 'C' }, { kind: 'deal' as const, cards: board }],
    strategy: [
      strategyRow(0, queens, '', ['fold', 'raise:5'], [.75, .25]),
      strategyRow(0, jacks, '', ['fold', 'raise:5'], [.25, .75]),
      strategyRow(0, eliminatedNine, '', ['fold', 'raise:5'], [1, 0]),
      strategyRow(1, suitedOther, afterOpen, ['fold', 'call'], [.2, .8]),
      strategyRow(1, tens, afterOpen, ['fold', 'call'], [.8, .2]),
      strategyRow(2, kings, afterFold, ['fold', 'call'], [.5, .5]),
      strategyRow(2, nines, afterFold, ['fold', 'call'], [.5, .5]),
      strategyRow(2, kings, atFlop, ['check'], [1]),
      strategyRow(2, nines, atFlop, ['check'], [1]),
    ],
  }
}

test('preflop posterior independently weights each observed decision and preserves folded dead cards', () => {
  const projected = projectMultiStreetRanges(fixture())
  expect(projected.actorSeat).toBe(2)
  expect(projected.publicHistory).toBe(atFlop)
  expect(projected.ranges[0]).toMatchObject({ seat: 0, folded: false, startingHands: 4, blockedHands: 1, eliminatedByActions: 1 })
  expect(projected.ranges[1]).toMatchObject({ seat: 1, folded: true, startingHands: 2, blockedHands: 0, eliminatedByActions: 0 })
  expect(projected.ranges[2]).toMatchObject({ seat: 2, folded: false, startingHands: 2, blockedHands: 0, eliminatedByActions: 0 })

  // Multiplying priors by native action likelihoods gives opener [.5, .75],
  // folded small blind [.4, .8], and calling big blind [.5, 1.5].
  const weighted = [
    [['QdQs', .5 / .75], ['JdJs', 1]],
    [['7d8h', .4 / .8], ['TcTd', 1]],
    [['KhKs', .5 / 1.5], ['9d9s', 1]],
  ] as const
  for (const [seat, expected] of weighted.entries()) {
    const actual = Object.fromEntries(projected.ranges[seat]!.hands.map(({ cards, weight }) => [cards.join(''), weight]))
    expect(Object.keys(actual).sort()).toEqual(expected.map(([cards]) => cards).sort())
    for (const [cards, weight] of expected) expect(actual[cards]).toBeCloseTo(weight, 12)
  }
  expect(projected.ranges[0]!.normalizationLog).toBeCloseTo(Math.log(.75), 12)
  expect(projected.ranges[1]!.normalizationLog).toBeCloseTo(Math.log(.8), 12)
  expect(projected.ranges[2]!.normalizationLog).toBeCloseTo(Math.log(1.5), 12)
})

test('preflop posterior does not infer actions, chip sizes, or a flop root from unrelated strategy rows', () => {
  const wrongSize = fixture()
  wrongSize.steps[0]!.legacyAction = 'R2.6'
  expect(() => projectMultiStreetRanges(wrongSize)).toThrow('legacy action')

  const wrongActor = fixture()
  wrongActor.steps[1]!.seat = 2
  expect(() => projectMultiStreetRanges(wrongActor)).toThrow('Step actor disagrees')

  const missingAction = fixture()
  missingAction.strategy[0]!.actions = ['fold', 'raise:6']
  expect(() => projectMultiStreetRanges(missingAction)).toThrow('is absent')

  const missingHand = fixture()
  missingHand.strategy.splice(0, 1)
  expect(() => projectMultiStreetRanges(missingHand)).toThrow('Missing native strategy row')

  const missingRoot = fixture()
  missingRoot.strategy = missingRoot.strategy.filter(row => !row.information_set.endsWith(atFlop))
  expect(() => projectMultiStreetRanges(missingRoot)).toThrow('no unique actor at target history')

  const ambiguous = fixture()
  ambiguous.strategy.push(strategyRow(0, ['Qs', 'Qd'], atFlop, ['check'], [1]))
  expect(() => projectMultiStreetRanges(ambiguous)).toThrow('no unique actor')
})

test('a restricted deck must preserve the same flop chance for every surviving private deal', () => {
  const runoutDeck = ['As', 'Kd', '7c', '2c', '3d', '4h', '5s']
  expect(projectMultiStreetRanges({ ...fixture(), runoutDeck })).toEqual(projectMultiStreetRanges(fixture()))
  expect(() => projectMultiStreetRanges({ ...fixture(), runoutDeck: [...runoutDeck, 'Qs'] }))
    .toThrow(/restricted|availability|varies|deck/i)
  expect(() => projectMultiStreetRanges({ ...fixture(), runoutDeck: runoutDeck.slice(1) }))
    .toThrow(/exact flop|restricted|deck/i)
})

test('a folded seat may foreclose every joint deal after conditioning', () => {
  const impossible = fixture()
  const queens = ['Qs', 'Qd']
  impossible.startingRanges[0]!.hands = [{ cards: queens, weight: 1 }]
  impossible.startingRanges[1]!.hands = [{ cards: queens, weight: 1 }]
  impossible.strategy.push(strategyRow(1, queens, afterOpen, ['fold', 'call'], [1, 0]))
  expect(() => projectMultiStreetRanges(impossible)).toThrow('no compatible joint deal')
})
