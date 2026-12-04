import { expect, test } from 'bun:test'
import { createReplaySelection } from '../../../app/features/analyze/public/replay/selection.ts'
import { buildPracticeDeepLink, buildStudyDeepLink } from '../../../app/features/analyze/public/hands/deep-links.ts'
import {
  parseActionsByStreet,
  parseCardPairs,
  parseHandReplay,
} from '../../../app/features/analyze/public/replay/hand-replay.ts'
import { DEMO_BATCHES } from '../../../app/features/analyze/public/uploads/demo-hands.ts'
import type { HandHistoryRecord } from '../../../app/data/public/hand-history-types.ts'
import { createReplayOddsCalculator } from '../../../app/features/analyze/public/replay/controls.tsx'
import { importMultiFormatHands } from '../../../app/data/hand-history-importer.ts'
import { MULTIWAY_ALL_IN_HAND } from '../../fixtures/analyze-reports-histories.ts'
import { SAMPLE_POKERSTARS_HAND } from '../../fixtures/sample-hand-history.ts'
import { emptyGto } from '../../fixtures/empty-gto.ts'
import { makeSampleHand } from '../../fixtures/analyze-hand.ts'

test('stale replay responses cannot overwrite a newer selection or reopen a closed drawer', async () => {
  const requests = new Map<string, ReturnType<typeof Promise.withResolvers<HandHistoryRecord>>>()
  const displayed: Array<string | null> = []
  let errors = 0
  const replay = createReplaySelection({
    signal: new AbortController().signal,
    fetchHand: (id) => {
      const pending = Promise.withResolvers<HandHistoryRecord>()
      requests.set(id, pending)
      return pending.promise
    },
    showHand: (hand) => displayed.push(hand?.id ?? null),
    showError: () => { errors++ },
  })
  const first = replay.load('first')
  const second = replay.load('second')
  requests.get('second')!.resolve(makeSampleHand({ id: 'second' }))
  await second
  requests.get('first')!.resolve(makeSampleHand({ id: 'first' }))
  await first
  const failing = replay.load('failing')
  const closing = replay.load('closing')
  replay.select(null)
  requests.get('failing')!.reject(new Error('superseded'))
  requests.get('closing')!.resolve(makeSampleHand({ id: 'closing' }))
  await Promise.all([failing, closing])
  expect(displayed).toEqual(['second', null])
  expect(errors).toBe(0)
})

test('replay helpers decode cards, actions and street visibility', () => {
  expect(parseCardPairs('AsKd')).toEqual([
    ['A', 's'],
    ['K', 'd'],
  ])
  expect(parseCardPairs('Ah 7d 2c 9s 4h')).toHaveLength(5)
  const sample = makeSampleHand()
  expect(parseActionsByStreet(sample.actionsJson)).toEqual({
    preflop: 'R2.5',
    flop: 'B1.8',
    turn: 'B6',
    river: 'B14',
  })
  const replay = parseHandReplay(sample)
  expect(replay.steps.map((s) => s.boardVisibleCount)).toEqual([0, 3, 4, 5])
})

test('a four-bet replay preserves the dead blind after the uncalled bet is refunded', () => {
  const fourBetHand = makeSampleHand({
    stakes: '0.5/1',
    potBb: 45.5,
    replayJson: JSON.stringify({
      hole: ['Ad', 'Qd'],
      board: ['Qs', '9c', '4d'],
      heroPos: 'UTG',
      villainPos: 'BTN',
      potBb: 45.5,
      steps: [
        { street: 'preflop', player: 'PlayerSB', type: 'small-blind', amount: 0.5 },
        { street: 'preflop', player: 'PlayerBB', type: 'big-blind', amount: 1.0 },
        { street: 'preflop', player: 'DeadPlayer', type: 'dead-blind', amount: 1.0 },
        { street: 'preflop', player: 'Hero', type: 'raise', amount: 1.5, to: 2.5 },
        { street: 'preflop', player: 'Villain', type: 'raise', amount: 5.5, to: 8.0 },
        { street: 'preflop', player: 'Hero', type: 'raise', amount: 14.0, to: 22.0 },
        { street: 'preflop', player: 'Villain', type: 'call', amount: 14.0 },
        { street: 'flop', player: 'Hero', type: 'bet', amount: 14.0 },
        { street: 'flop', player: 'Villain', type: 'fold' },
        { street: 'flop', player: 'Hero', type: 'refund', amount: 14.0 },
      ],
    }),
  })
  const replay = parseHandReplay(fourBetHand)
  const lastStep = replay.steps[replay.steps.length - 1]!
  expect(lastStep.potEstimateBb).toBe(46.5) // 45.5 + 1.0 dead-blind
})

test('a preflop replay links Practice to the recorded hero seat', () => {
  const pfLink = buildPracticeDeepLink(makeSampleHand({ board: '', heroPos: 'CO' }))
  expect(pfLink).toContain('heroPos=CO')
  expect(pfLink).toContain('fh_start_spot=preflop')
})

test('the raiser’s dead blind is counted once and the MTT link preserves the seat and size', () => {
  const deadBlindRaiseHand = makeSampleHand({
    format: 'MTT',
    heroPos: 'HJ',
    villainPos: 'CO',
    relPos: 'OOP',
    holeCards: 'AsKd',
    handClass: 'AKo',
    board: '',
    streetReached: 'preflop',
    potType: '4-Bet',
    effStackBb: 40,
    potBb: 6.5,
    actionsJson: '[]',
    replayJson: JSON.stringify({
      hole: ['As', 'Kd'],
      board: [],
      heroPos: 'HJ',
      villainPos: 'CO',
      potBb: 6.5,
      steps: [
        { street: 'preflop', player: 'SB', type: 'small-blind', amount: 0.5 },
        { street: 'preflop', player: 'BB', type: 'big-blind', amount: 1.0 },
        { street: 'preflop', player: 'Hero', type: 'dead-blind', amount: 1.5 },
        { street: 'preflop', player: 'Hero', type: 'raise', amount: 2.0, to: 3.0 },
      ],
    }),
    rawText: '',
  })
  const replay = parseHandReplay(deadBlindRaiseHand)
  // 0.5 (SB) + 1.0 (BB) + 1.5 (Hero dead+live) + 2.0 (raise delta to 3.0) = 5.0 BB (not 6.0!)
  expect(replay.steps.at(-1)!.potEstimateBb).toBe(5)
  expect(replay.steps.at(-1)!.callOdds).toBeUndefined()

  const practiceUrl = buildPracticeDeepLink(deadBlindRaiseHand)
  expect(practiceUrl).toContain('gametype=Mtt8mClassic_Ante40')
  expect(practiceUrl).toContain('preflop_actions=R3')
  expect(practiceUrl).toContain('heroPos=HJ')
})

test('replay computes pre-action pot odds and uses only the cards visible at the selected step', () => {
  const draft = importMultiFormatHands(SAMPLE_POKERSTARS_HAND, emptyGto).hands[0]!
  const hand: HandHistoryRecord = { ...draft, id: 'odds', userId: 'u1', batchId: 'b1', createdAt: 0 }
  const replay = parseHandReplay(hand)
  const calculateOdds = createReplayOddsCalculator()
  const preflopRaise = replay.steps.find((step) => step.type === 'raise')!
  expect(preflopRaise.callOdds).toEqual({ potBb: 1.5, callBb: 0.5 })
  const riverCallIndex = replay.steps.findIndex((step) => step.street === 'river' && step.type === 'call')
  expect(replay.steps[riverCallIndex]!.callOdds).toEqual({ potBb: 9, callBb: 3 })
  expect(calculateOdds(hand, replay, riverCallIndex)).toMatchObject({ exact: false, unknownOpponents: 1 })
  expect(calculateOdds(hand, replay, riverCallIndex + 1)).toEqual({ equity: 1, exact: true, unknownOpponents: 0 })
  expect(calculateOdds(hand, replay, 0)).toMatchObject({ exact: false, unknownOpponents: 1 })

  const raw = JSON.parse(hand.replayJson)
  raw.steps[riverCallIndex] = { ...raw.steps[riverCallIndex], allIn: true, amount: 2 }
  const shortCall = parseHandReplay({ ...hand, replayJson: JSON.stringify(raw) })
  expect(shortCall.steps[riverCallIndex]!.callOdds).toBeNull()
})

test('replay exposes each all-in runout street and drops folded opponents from equity', () => {
  const draft = importMultiFormatHands(MULTIWAY_ALL_IN_HAND, emptyGto).hands[0]!
  const hand: HandHistoryRecord = { ...draft, id: 'runout', userId: 'u1', batchId: 'b1', createdAt: 0 }
  const replay = parseHandReplay(hand)
  const calculateOdds = createReplayOddsCalculator()
  const turn = replay.steps.findIndex((step) => step.street === 'turn')
  const river = replay.steps.findIndex((step) => step.street === 'river')

  expect(replay.steps.slice(turn, river + 1).map((step) => [step.type, step.boardVisibleCount])).toEqual([
    ['deal', 4],
    ['deal', 5],
  ])
  expect(calculateOdds(hand, replay, 0)).toMatchObject({ unknownOpponents: 2 })
  expect(calculateOdds(hand, replay, turn)).toMatchObject({ exact: false, unknownOpponents: 1 })
  expect(calculateOdds(hand, replay, river + 1)).toEqual({ equity: 1, exact: true, unknownOpponents: 0 })
})

test('rebuilds Study/Practice deep links from real recorded preflop & postflop actions', () => {
  const fourBetDraft = importMultiFormatHands(DEMO_BATCHES[0]!.text, emptyGto).hands[3]!
  const row: HandHistoryRecord = {
    id: 'h-4bet',
    userId: 'u1',
    batchId: 'b1',
    createdAt: Date.now(),
    ...fourBetDraft,
  }
  const studyUrl = buildStudyDeepLink(row)
  expect(studyUrl?.startsWith('/study/strategy?')).toBe(true)
  // Hand #9101004: UTG raises to 2.5, HJ F, CO F, BTN 3-bets to 8, SB F, BB F, UTG 4-bets to 22, BTN C
  expect(studyUrl).toContain('preflop_actions=R2.5-F-F-R8-F-F-R22-C')
  expect(studyUrl).toContain('flop_actions=B30.7692-F')
  expect(studyUrl).toContain('board=Qs9c4d')

  const recorded = JSON.parse(row.replayJson)
  const bet = recorded.steps.find((step: { type: string }) => step.type === 'bet')
  bet.amount = 14.03
  expect(buildStudyDeepLink({ ...row, replayJson: JSON.stringify(recorded) })).toContain('flop_actions=R14.03-F')

  const riverDraft = importMultiFormatHands(SAMPLE_POKERSTARS_HAND, emptyGto).hands[0]!
  expect(buildStudyDeepLink({ ...row, ...riverDraft })).toContain('river_actions=B50-C')
})

test('links Omaha records only to matching Study presets', () => {
  const draft = importMultiFormatHands(SAMPLE_POKERSTARS_HAND, emptyGto).hands[0]!
  for (const [kind, holeCards] of [[4, 'AsKd5c6c'], [5, 'AsKd5c6c7c']] as const) {
    const hand: HandHistoryRecord = { ...draft, id: 'plo', userId: 'u1', batchId: 'b1', createdAt: 0, holeCards, playersCount: 6 }
    expect(buildStudyDeepLink(hand)).toContain(`gametype=PLO${kind}Cash6m500zSimpleAI`)
    expect(buildStudyDeepLink({ ...hand, playersCount: 2 })).toBeNull()
    expect(buildPracticeDeepLink(hand)).toBeNull()
  }
})
