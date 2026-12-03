import { describe, expect, test } from 'bun:test'
import { parseActionsByStreet, parseHandGrading } from '../../../app/features/analyze/public/replay/hand-replay.ts'
import { DEMO_BATCHES } from '../../../app/features/analyze/public/uploads/demo-hands.ts'
import { importMultiFormatHands } from '../../../app/data/hand-history-importer.ts'
import { SAMPLE_POKERSTARS_HAND } from '../../fixtures/sample-hand-history.ts'
import type { GtoSpotPayload } from '../../../app/data/public/gto-library-types.ts'
import type { IGtoLibraryRepository } from '../../../app/data/storage/interfaces.ts'
import { emptyGto } from '../../fixtures/empty-gto.ts'

describe('Hand history importer', () => {
  test('ignores SUMMARY seat lines (no phantom seats) and excludes sitting-out seats', () => {
    // SAMPLE_POKERSTARS_HAND has "*** SUMMARY *** Seat 1: Hero (button) (small blind) showed [As Kd] and won ($12)"
    const res = importMultiFormatHands(SAMPLE_POKERSTARS_HAND, emptyGto)
    expect(res.hands).toHaveLength(1)
    const hand = res.hands[0]!
    expect(hand.playersCount).toBe(2)
    expect(hand.heroPos).toBe('BTN')
    expect(hand.villainPos).toBe('BB')
    expect(hand.relPos).toBe('IP')
    // Non-all-in hand: allInEvBb must equal winLossBb exactly
    expect(hand.allInEvBb).toBe(hand.winLossBb)
    // Raise $2 to $3 on $0.50/$1.00 must store raise-to 3 (R3), not increment 2 (R2)
    expect(parseActionsByStreet(hand.actionsJson).preflop).toContain('R3')

    const sittingOutHand = `PokerStars Hand #88001: Hold'em No Limit ($0.50/$1.00 USD) - 2026/11/20 12:00:00 ET
Table 'Six' 6-max Seat #1 is the button
Seat 1: Hero ($200 in chips)
Seat 2: Villain ($25 in chips)
Seat 3: AwayPlayer ($100 in chips) is sitting out
Hero: posts small blind $0.50
Villain: posts big blind $1.00
*** HOLE CARDS ***
Dealt to Hero [As Ks]
Hero: raises $1.50 to $2.50
Villain: folds
Uncalled bet ($1.50) returned to Hero
Hero collected $2.00 from pot
*** SUMMARY ***
Total pot $2.00 | Rake $0
Seat 1: Hero (button) (small blind) collected ($2.00)
Seat 2: Villain (big blind) folded before Flop`

    const sitRes = importMultiFormatHands(sittingOutHand, emptyGto)
    expect(sitRes.hands).toHaveLength(1)
    expect(sitRes.hands[0]!.playersCount).toBe(2)
    expect(sitRes.hands[0]!.heroPos).toBe('BTN')
    // Effective stack = min(Hero 200bb, Villain 25bb) = 25bb
    expect(sitRes.hands[0]!.effStackBb).toBe(25)
    // Pure uncalled RFI steal preflop is RFI, not SRP
    expect(sitRes.hands[0]!.potType).toBe('RFI')
  })

  test('parses real playedAt timestamps in ascending chronological order', () => {
    const text = `PokerStars Hand #99001: Hold'em No Limit ($0.50/$1.00 USD) - 2026/11/19 14:10:00 ET
Table 'T' 2-max Seat #1 is the button
Seat 1: Hero ($100 in chips)
Seat 2: Villain ($100 in chips)
Hero: posts small blind $0.50
Villain: posts big blind $1.00
*** HOLE CARDS ***
Dealt to Hero [As Ks]
Hero: raises $1.50 to $2.50
Villain: folds
Uncalled bet ($1.50) returned to Hero
Hero collected $2.00 from pot
*** SUMMARY ***
Total pot $2.00 | Rake $0

PokerStars Hand #99002: Hold'em No Limit ($0.50/$1.00 USD) - 2026/11/19 14:32:00 ET
Table 'T' 2-max Seat #1 is the button
Seat 1: Hero ($100 in chips)
Seat 2: Villain ($100 in chips)
Hero: posts small blind $0.50
Villain: posts big blind $1.00
*** HOLE CARDS ***
Dealt to Hero [Qh Qd]
Hero: raises $1.50 to $2.50
Villain: folds
Uncalled bet ($1.50) returned to Hero
Hero collected $2.00 from pot
*** SUMMARY ***
Total pot $2.00 | Rake $0`

    const res = importMultiFormatHands(text, emptyGto)
    expect(res.hands).toHaveLength(2)
    expect(res.hands[0]!.playedAt).toBe(Date.UTC(2026, 10, 19, 19, 10, 0))
    expect(res.hands[1]!.playedAt).toBe(Date.UTC(2026, 10, 19, 19, 32, 0))
    expect(res.hands[1]!.playedAt).toBeGreaterThan(res.hands[0]!.playedAt)
  })

  test('imports seasonal US zones while honoring explicit standard time and numeric offsets', () => {
    for (const [date, expected] of [
      ['2025/07/08 19:01:00 ET', '2025-07-08T23:01:00.000Z'],
      ['2025/07/08 19:01:00 CT', '2025-07-09T00:01:00.000Z'],
      ['2025/07/08 19:01:00 MT', '2025-07-09T01:01:00.000Z'],
      ['2025/07/08 19:01:00 PT', '2025-07-09T02:01:00.000Z'],
      ['2025/07/08 19:01:00 EST', '2025-07-09T00:01:00.000Z'],
      ['2025/07/08 19:01:00 -0400', '2025-07-08T23:01:00.000Z'],
      ['2025/11/02 01:30:00 ET', '2025-11-02T05:30:00.000Z'],
      ['2025/03/09 02:30:00 ET', '2025-03-09T07:30:00.000Z'],
    ] as const) {
      const text = SAMPLE_POKERSTARS_HAND.replace('2025/02/08 19:01:00 ET', date)
      const [hand] = importMultiFormatHands(text, emptyGto).hands
      expect(new Date(hand!.playedAt).toISOString()).toBe(expected)
    }
  })

  test('computes real equity-adjusted All-in EV on pre-river all-in showdown', () => {
    // AA vs KK preflop all-in for 100bb each; K hits on river so Hero loses -100bb actual,
    // but AA has ~82% equity preflop -> All-in EV should be ~ +64bb!
    const allInHand = `PokerStars Hand #77001: Hold'em No Limit ($0.50/$1.00 USD) - 2026/11/20 10:00:00 UTC
Table 'HU' 2-max Seat #1 is the button
Seat 1: Hero ($100 in chips)
Seat 2: Villain ($100 in chips)
Hero: posts small blind $0.50
Villain: posts big blind $1.00
*** HOLE CARDS ***
Dealt to Hero [As Ah]
Hero: raises $99.50 to $100.00 and is all-in
Villain: calls $99.00 and is all-in
*** FLOP *** [2c 7d 9s]
*** TURN *** [2c 7d 9s] [4h]
*** RIVER *** [2c 7d 9s 4h] [Kd]
*** SHOW DOWN ***
Hero: shows [As Ah] (a pair of Aces)
Villain: shows [Kc Ks] (three of a kind, Kings)
Villain collected $200.00 from pot
*** SUMMARY ***
Total pot $200.00 | Rake $0
Board [2c 7d 9s 4h Kd]`

    const res = importMultiFormatHands(allInHand, emptyGto)
    expect(res.hands).toHaveLength(1)
    const hand = res.hands[0]!
    expect(hand.winLossBb).toBe(-100)
    expect(hand.allInEvBb).toBeGreaterThan(55)
    expect(hand.allInEvBb).toBeLessThan(72)
  })

  test('classifies Walk, Iso, Squeeze, 5-Bet, fold_to_rfi, limp, and true preflop aggression accurately', () => {
    const multiScenario = `PokerStars Hand #61001: Hold'em No Limit ($0.50/$1.00 USD) - 2026/11/20 10:01:00 UTC
Table 'Six' 6-max Seat #6 is the button
Seat 1: SB ($100 in chips)
Seat 2: Hero ($100 in chips)
Seat 3: UTG ($100 in chips)
Seat 4: HJ ($100 in chips)
Seat 5: CO ($100 in chips)
Seat 6: BTN ($100 in chips)
SB: posts small blind $0.50
Hero: posts big blind $1.00
*** HOLE CARDS ***
Dealt to Hero [9c 4d]
UTG: folds
HJ: folds
CO: folds
BTN: folds
SB: folds
Uncalled bet ($0.50) returned to Hero
Hero collected $1.00 from pot
*** SUMMARY ***
Total pot $1.00 | Rake $0

PokerStars Hand #61002: Hold'em No Limit ($0.50/$1.00 USD) - 2026/11/20 10:02:00 UTC
Table 'Six' 6-max Seat #6 is the button
Seat 1: SB ($100 in chips)
Seat 2: BB ($100 in chips)
Seat 3: UTG ($100 in chips)
Seat 4: HJ ($100 in chips)
Seat 5: Hero ($100 in chips)
Seat 6: BTN ($100 in chips)
SB: posts small blind $0.50
BB: posts big blind $1.00
*** HOLE CARDS ***
Dealt to Hero [Ac Kh]
UTG: raises $1.50 to $2.50
HJ: calls $2.50
Hero: raises $9.50 to $12.00
BTN: folds
SB: folds
BB: folds
UTG: folds
HJ: folds
Uncalled bet ($9.50) returned to Hero
Hero collected $6.50 from pot
*** SUMMARY ***
Total pot $6.50 | Rake $0

PokerStars Hand #61003: Hold'em No Limit ($0.50/$1.00 USD) - 2026/11/20 10:03:00 UTC
Table 'Six' 6-max Seat #6 is the button
Seat 1: SB ($100 in chips)
Seat 2: BB ($100 in chips)
Seat 3: UTG ($100 in chips)
Seat 4: Hero ($100 in chips)
Seat 5: CO ($100 in chips)
Seat 6: BTN ($100 in chips)
SB: posts small blind $0.50
BB: posts big blind $1.00
*** HOLE CARDS ***
Dealt to Hero [7c 2d]
UTG: raises $1.50 to $2.50
Hero: folds
CO: folds
BTN: folds
SB: folds
BB: folds
Uncalled bet ($1.50) returned to UTG
UTG collected $2.50 from pot
*** SUMMARY ***
Total pot $2.50 | Rake $0

PokerStars Hand #61004: Hold'em No Limit ($0.50/$1.00 USD) - 2026/11/20 10:04:00 UTC
Table 'Six' 6-max Seat #6 is the button
Seat 1: SB ($100 in chips)
Seat 2: BB ($100 in chips)
Seat 3: UTG ($100 in chips)
Seat 4: Hero ($100 in chips)
Seat 5: CO ($100 in chips)
Seat 6: BTN ($100 in chips)
SB: posts small blind $0.50
BB: posts big blind $1.00
*** HOLE CARDS ***
Dealt to Hero [Jc Js]
UTG: calls $1.00
Hero: raises $3.00 to $4.00
CO: folds
BTN: folds
SB: folds
BB: folds
UTG: calls $3.00
*** FLOP *** [Ts 6h 2d]
UTG: checks
Hero: bets $4.00
UTG: folds
Uncalled bet ($4.00) returned to Hero
Hero collected $9.50 from pot
*** SUMMARY ***
Total pot $9.50 | Rake $0
Board [Ts 6h 2d]`

    const res = importMultiFormatHands(multiScenario, emptyGto)
    expect(res.hands).toHaveLength(4)
    // Hand 1: BB Walk
    expect(res.hands[0]!.potType).toBe('Walk')
    expect(res.hands[0]!.heroPreflopAction).toBe('walk')
    expect(res.hands[0]!.aggression).toBe('Blind')
    // Hand 2: Squeeze
    expect(res.hands[1]!.potType).toBe('Squeeze')
    expect(res.hands[1]!.heroPreflopAction).toBe('squeeze')
    expect(res.hands[1]!.aggression).toBe('Raiser')
    // Hand 3: Fold facing UTG RFI (NOT fold_unopened, NOT Caller!)
    expect(res.hands[2]!.heroPreflopAction).toBe('fold_to_rfi')
    expect(res.hands[2]!.aggression).toBe('None')
    // Hand 4: Iso over UTG limper
    expect(res.hands[3]!.potType).toBe('Iso')
    expect(res.hands[3]!.heroPreflopAction).toBe('iso')
    expect(res.hands[3]!.aggression).toBe('Raiser')
  })

  test('normalizes mixed multi-site uploads independently and grades honestly', () => {
    const mixedText = `Poker Hand #TM1001: Tournament #55, Hold'em No Limit (100/200) - 2026/11/20 11:00:00
Table 'T' 2-max Seat #1 is the button
Seat 1: Hero (2000 in chips)
Seat 2: Villain (2000 in chips)
Hero: posts small blind 100
Villain: posts big blind 200
*** HOLE CARDS ***
Dealt to Hero [As Ks]
Hero: raises 300 to 500
Villain: folds
Uncalled bet (300) returned to Hero
Hero collected 400 from pot
*** SUMMARY ***
Total pot 400 | Rake 0

Poker Hand #RC1001: Hold'em No Limit ($0.50/$1.00 USD) - 2026/11/20 11:05:00
Table 'Rush' 2-max Seat #1 is the button
Seat 1: Hero ($100 in chips)
Seat 2: Villain ($100 in chips)
Hero: posts small blind $0.50
Villain: posts big blind $1.00
*** HOLE CARDS ***
Dealt to Hero [Ah Qh]
Hero: raises $1.50 to $2.50
Villain: folds
Uncalled bet ($1.50) returned to Hero
Hero collected $2.00 from pot
*** SUMMARY ***
Total pot $2.00 | Rake $0

WPT Global Hand #W5501: Tournament #88, Hold'em No Limit (50/100) - 2026/11/20 11:10:00
Table 'WPT' 2-max Seat #1 is the button
Seat 1: Hero (5000 in chips)
Seat 2: Villain (5000 in chips)
Hero: posts small blind 50
Villain: posts big blind 100
*** HOLE CARDS ***
Dealt to Hero [Kd Qd]
Hero: raises 150 to 250
Villain: folds
Uncalled bet (150) returned to Hero
Hero collected 200 from pot
*** SUMMARY ***
Total pot 200 | Rake 0`

    const res = importMultiFormatHands(mixedText, emptyGto)
    // TM1001 and RC1001 must NOT collide as duplicates, and WPT Global in same batch must parse!
    expect(res.hands).toHaveLength(3)
    expect(res.hands[0]!.site).toBe('GGPoker')
    expect(res.hands[0]!.format).toBe('MTT')
    // 2000/200 = 10bb < 15bb -> unsupported_depth
    expect(res.hands[0]!.status).toBe('unsupported_depth')
    expect(res.hands[1]!.site).toBe('GGPoker')
    expect(res.hands[1]!.format).toBe('Cash')
    expect(res.hands[1]!.externalHandId).toBe('RC1001')
    expect(res.hands[2]!.site).toBe('WPT')
    expect(res.hands[2]!.format).toBe('MTT')
  })

  test('grades covered demo hands and leaves hands without strategy data unsolved', () => {
    const spot: GtoSpotPayload = {
      spotKey: 'fixture-btn-open', gametype: 'Cash6mGeneral_6mNL50R50', depth: '100',
      street: 'preflop', board: '', preflopActions: 'F-F-F', flopActions: '', turnActions: '', riverActions: '',
      historySpot: 3, actorPos: 'BTN', villainPos: 'BB', potType: 'SRP', potBb: 1.5, stackBb: 100,
      exactPrecomputed: true, solverSource: 'native_cfr',
      actions: [
        { code: 'F', label: 'Fold', kind: 'fold', totalFreq: 0, combosCount: 0 },
        { code: 'R2.5', label: 'Raise', kind: 'raise', sizeBb: 2.5, totalFreq: 1, combosCount: 4 },
      ],
      heroRangeCount: 4, villainRangeCount: 0, avgEv: 1, avgEq: 0, avgEqr: 0,
      matrix: {
        AKs: { hand: 'AKs', combos: 4, reach: 1, ev: 1, eq: 0, eqr: 0,
          probs: { F: 0, 'R2.5': 1 }, actionEvs: { F: 0, 'R2.5': 1 } },
      },
      combos: [], breakdown: [], blockers: [], historyTrail: [],
    }
    const gradeDemo = (gto: IGtoLibraryRepository) => DEMO_BATCHES.flatMap((batch) =>
      importMultiFormatHands(batch.text, gto, { sourceOverride: batch.source }).hands,
    )
    const gto: IGtoLibraryRepository = {
      ...emptyGto,
      getSpotSolution: (query) =>
        query.gametype === spot.gametype && query.depth === spot.depth &&
        query.preflopActions === spot.preflopActions && !query.board ? spot : null,
    }
    const hands = gradeDemo(gto)
    expect(hands).toHaveLength(8)
    expect(hands.filter((hand) => hand.status === 'solved')).toEqual([
      expect.objectContaining({ externalHandId: '9101001', gtoResult: 'best', gtoScore: 100 }),
    ])
    spot.solverSource = 'sampled_mccfr'
    spot.exactPrecomputed = false
    const sampledHand = () => gradeDemo(gto).find((hand) => hand.externalHandId === '9101001')!
    expect(parseHandGrading(sampledHand().replayJson)).toMatchObject({ source: 'sampled-mccfr' })
    spot.sampleEvidence = {
      modelSha256: '0'.repeat(64), continuation: 'fixture', rangeSource: 'fixture', livePositions: ['BTN', 'BB'],
      seeds: [1], trainingIterations: 1, evaluationIterations: 1, conditionalStatsAvailable: false,
    }
    expect(sampledHand()).toMatchObject({ status: 'unsolved', gtoResult: 'unsolved' })
    spot.sampleEvidence.conditionalStatsAvailable = true
    const uncovered = { ...spot.matrix.AKs!, combos: 0, reach: 0, probs: { F: 0, 'R2.5': 0 } }
    spot.matrix.AKs = uncovered
    expect(gradeDemo(gto).find((hand) => hand.externalHandId === '9101001')).toMatchObject({
      status: 'unsolved', gtoResult: 'unsolved',
    })
  })
})
