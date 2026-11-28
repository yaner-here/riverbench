import { expect, test } from 'bun:test'
import { createReplaySelection } from '../app/actions/analyze/public/analyze-replay-selection.ts'
import {
  buildFilteredHandsCsv,
  buildHandsCsv,
  buildPracticeDeepLink,
  buildStudyDeepLink,
  createDefaultFilterState,
  parseActionsByStreet,
  parseCardPairs,
  parseHandReplay,
} from '../app/actions/analyze/public/analyze-types.ts'
import { DEMO_BATCHES } from '../app/actions/analyze/public/analyze-demo-hands.ts'
import type { HandHistoryRecord } from '../app/data/public/hand-history-types.ts'
import { buildHandBrowserCfrSpot, gradeHandWithBrowserCfr } from '../app/actions/analyze/public/analyze-browser-cfr.ts'
import { createReplayOddsCalculator } from '../app/actions/analyze/public/analyze-replay-ui.tsx'
import { importMultiFormatHands } from '../app/data/hand-history-importer.ts'
import { MULTIWAY_ALL_IN_HAND } from './fixtures/analyze-reports-histories.ts'
import { SAMPLE_POKERSTARS_HAND } from './fixtures/sample-hand-history.ts'
import { emptyGto } from './fixtures/empty-gto.ts'
import { makeSampleHand } from './fixtures/analyze-hand.ts'

test('CSV export consumes every filtered page and writes one header', async () => {
  const ids = Array.from({ length: 501 }, (_, index) => `hand-${index}`)
  const sizes: number[] = []
  const chunks = await buildFilteredHandsCsv(ids, async (pageIds) => {
    sizes.push(pageIds.length)
    return pageIds.toReversed().map((id) => makeSampleHand({ id }))
  })
  expect(sizes).toEqual([500, 1])
  expect(chunks.join('').trimEnd().split('\r\n').slice(1).map((row) => row.split(',')[0])).toEqual(ids.map((id) => `"${id}"`))
  expect(await buildFilteredHandsCsv([], async () => [])).toEqual([])
  await expect(buildFilteredHandsCsv(['deleted'], async () => [])).rejects.toThrow('手牌列表已变化')
})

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

test('pure helpers parse cards, actions, replay board steps, and CSV safely', () => {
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
  const csv = buildHandsCsv([makeSampleHand({ note: '=SUM(A1:A2)', tag: '+evil', winLossBb: -15.5 })])
  expect(csv).toContain(`"'=SUM(A1:A2)"`)
  expect(csv).toContain(`"'+evil"`)
  expect(csv).toContain(`"-15.5"`)
  expect(csv).not.toContain(`"'-15.5"`)
})

test('H27/H28/M20: parseHandReplay tracks 4-bet pot + dead-blind accurately, stack buckets align [b, b+1), and Practice deep link includes heroPos', async () => {
  const { applyClientRangeRefinements } = await import('../app/actions/analyze/public/analyze-types.ts')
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

  // H28: effStackBuckets [10, 11) alignment
  const f = createDefaultFilterState()
  f.effStackBuckets = [10]
  const matched = applyClientRangeRefinements(
    [makeSampleHand({ id: 'in', effStackBb: 10.6 }), makeSampleHand({ id: 'out', effStackBb: 11.0 })],
    f,
  )
  expect(matched.map((r) => r.id)).toEqual(['in'])

  // M20: Practice deep link includes heroPos and fh_start_spot=preflop when no board
  const pfLink = buildPracticeDeepLink(makeSampleHand({ board: '', heroPos: 'CO' }))
  expect(pfLink).toContain('heroPos=CO')
  expect(pfLink).toContain('fh_start_spot=preflop')
})

test('dead-blind replay pot tracking and Practice deep link preserve gametype & 4-Bet/5-Bet', () => {
  const deadBlindRaiseHand: HandHistoryRecord = {
    id: 'h-db',
    userId: 'u1',
    batchId: 'b1',
    site: 'PokerStars',
    format: 'MTT',
    playersCount: 6,
    stakes: '0.5/1',
    rake: '0',
    heroNickname: 'Hero',
    heroPos: 'HJ',
    villainPos: 'CO',
    relPos: 'OOP',
    holeCards: 'AsKd',
    handClass: 'AKo',
    board: '',
    streetReached: 'preflop',
    potType: '4-Bet',
    heroPreflopAction: 'made_rfi',
    aggression: 'Raiser',
    effStackBb: 40,
    potBb: 6.5,
    winLossBb: 1,
    allInEvBb: 1,
    wonWithSdBb: 0,
    wonWithoutSdBb: 1,
    evLossBb: 0,
    evLossPct: 0,
    gtoResult: 'unsolved',
    gtoScore: 0,
    freqDiffPct: 0,
    status: 'unsolved',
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
    tag: '',
    tagColor: '',
    note: '',
    playedAt: Date.now(),
    createdAt: Date.now(),
  }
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
  // Hand #9101004: UTG raises to 2.5, HJ F, CO F, BTN 3-bets to 8, SB F, BB F, UTG 4-bets to 22, BTN C
  expect(studyUrl).toContain('preflop_actions=R2.5-F-F-R8-F-F-R22-C')
  expect(studyUrl).toContain('flop_actions=B30.7692-F')
  expect(studyUrl).toContain('board=Qs9c4d')

  const riverDraft = importMultiFormatHands(SAMPLE_POKERSTARS_HAND, emptyGto).hands[0]!
  expect(buildStudyDeepLink({ ...row, ...riverDraft })).toContain('river_actions=B50-C')
})

test('links Omaha records only to matching Study presets', () => {
  for (const [kind, holeCards] of [[4, 'AsKd5c6c'], [5, 'AsKd5c6c7c']] as const) {
    const draft = importMultiFormatHands(SAMPLE_POKERSTARS_HAND, emptyGto).hands[0]!
    const hand: HandHistoryRecord = { ...draft, id: 'plo', userId: 'u1', batchId: 'b1', createdAt: 0, holeCards, playersCount: 6 }
    expect(buildStudyDeepLink(hand)).toContain(`gametype=PLO${kind}Cash6m500zSimpleAI`)
    expect(buildStudyDeepLink({ ...hand, playersCount: 2 })).toBeNull()
    expect(buildPracticeDeepLink(hand)).toBeNull()
  }
})

test('Browser CFR never peeks at Villain showdown cards and rejects off-tree actions honestly', async () => {
  const showdownHand: HandHistoryRecord = {
    id: 'h-no-peek',
    userId: 'u1',
    batchId: 'b1',
    site: 'PokerStars',
    format: 'Cash',
    playersCount: 6,
    stakes: '0.5/1',
    rake: '0',
    heroNickname: 'Hero',
    heroPos: 'BTN',
    villainPos: 'UTG',
    relPos: 'IP',
    holeCards: 'AsKs',
    handClass: 'AKs',
    board: 'Ah9d4c2s7h',
    streetReached: 'river',
    potType: 'SRP',
    heroPreflopAction: 'called_rfi',
    aggression: 'Caller',
    effStackBb: 100,
    potBb: 30,
    winLossBb: 15,
    allInEvBb: 15,
    wonWithSdBb: 15,
    wonWithoutSdBb: 0,
    evLossBb: 0,
    evLossPct: 0,
    gtoResult: 'unsolved',
    gtoScore: 0,
    freqDiffPct: 0,
    status: 'unsolved',
    actionsJson: '[]',
    replayJson: JSON.stringify({
      hole: ['As', 'Ks'],
      board: ['Ah', '9d', '4c', '2s', '7h'],
      heroPos: 'BTN',
      villainPos: 'UTG',
      potBb: 30,
      steps: [
        { street: 'preflop', player: 'SB', type: 'small-blind', amount: 0.5 },
        { street: 'preflop', player: 'BB', type: 'big-blind', amount: 1.0 },
        { street: 'preflop', player: 'Villain', type: 'raise', amount: 2.5, to: 2.5 },
        { street: 'preflop', player: 'Hero', type: 'call', amount: 2.5 },
        { street: 'flop', player: 'Villain', type: 'bet', amount: 3.0 },
        { street: 'flop', player: 'Hero', type: 'call', amount: 3.0 },
        { street: 'turn', player: 'Villain', type: 'bet', amount: 8.0 },
        { street: 'turn', player: 'Hero', type: 'call', amount: 8.0 },
        { street: 'river', player: 'Villain', type: 'bet', amount: 12.0 },
        { street: 'river', player: 'Hero', type: 'call', amount: 12.0 },
        { street: 'showdown', player: 'Villain', type: 'show', shownCards: ['7c', '2d'] },
      ],
    }),
    rawText: '',
    tag: '',
    tagColor: '',
    note: '',
    playedAt: Date.now(),
    createdAt: Date.now(),
  }

  const spot = buildHandBrowserCfrSpot(showdownHand, 40)
  expect(spot).not.toBeNull()
  // Villain's revealed 7c2d must NEVER be injected into UTG's range
  expect(spot!.request.oopRange).not.toContain('7c2d')
  expect(spot!.request.oopRange).not.toContain('72o')
  // Start-of-river pot is 0.5+1.0+2.5+2.5+3+3+8+8 = 28.5bb (before Villain's 12bb river bet)
  expect(spot!.request.pot).toBe(28.5)
  expect(spot!.request.facingBetBb).toBe(12)
  expect(spot!.request.displayPotBb).toBe(40.5)
  // Prior committed by Hero/Villain before river = 2.5 + 3.0 + 8.0 = 13.5bb -> remaining stack = 86.5bb
  expect(spot!.request.stack).toBe(86.5)

  // Off-tree action (open fold when facingBetBb === 0) must return null instead of fake 100% bestEntry
  const offTreeHand: HandHistoryRecord = {
    ...showdownHand,
    id: 'h-off-tree',
    replayJson: JSON.stringify({
      hole: ['As', 'Ks'],
      board: ['Ah', '9d', '4c', '2s', '7h'],
      heroPos: 'BTN',
      villainPos: 'UTG',
      potBb: 10,
      steps: [
        { street: 'preflop', player: 'Villain', type: 'raise', amount: 2.5, to: 2.5 },
        { street: 'preflop', player: 'Hero', type: 'call', amount: 2.5 },
        { street: 'river', player: 'Villain', type: 'check' },
        { street: 'river', player: 'Hero', type: 'fold' },
      ],
    }),
  }
  const offTreeGrade = await gradeHandWithBrowserCfr(offTreeHand, { iterations: 30 })
  expect(offTreeGrade).toBeNull()

})
