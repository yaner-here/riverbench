import {describe, expect, test} from 'bun:test';
import {parseHistory} from '../../../app/data/public/history.js';

const complete = `PokerStars Hand #123:  Hold'em No Limit ($0.10/$0.25 USD) - 2026/11/22
Table 'Example' 2-max Seat #1 is the button
Seat 1: Hero: 玩家 ($12)
Seat 2: Villain ($10)
Hero: 玩家: posts small blind $0.10
Villain: posts big blind $0.25
*** HOLE CARDS ***
Dealt to Hero: 玩家 [As Qh]
Hero: 玩家: raises $0.50 to $0.75
Villain: calls $0.50
*** FLOP *** [2s Td 3c]
Villain: checks
Hero: 玩家: bets $0.90
Villain: calls $0.90
*** TURN *** [2s Td 3c] [5s]
Villain: checks
Hero: 玩家: checks
*** RIVER *** [2s Td 3c 5s] [Jc]
Villain: checks
Hero: 玩家: bets $8.35 and is all-in
Villain: folds
Uncalled bet ($8.35) returned to Hero: 玩家
Hero: 玩家 collected $3.30 from pot
*** SUMMARY ***
Total pot $3.30 | Rake $0
Board [2s Td 3c 5s Jc]
Seat 1: Hero: 玩家 collected ($3.30)
Seat 2: Villain folded on the River
`;

const second = `PokerStars Zoom Hand #124: Tournament #789, Hold’em No Limit - Level III (100/200) - 2026/11/22
A: posts the ante 25
B: posts small blind 100
A: posts big blind 200
*** HOLE CARDS ***
Dealt to B [2h 3h]
B: folds
Uncalled bet (100) returned to A
A collected 225 from pot
*** SUMMARY ***
Total pot 225 | Rake 0
`;

describe('offline PokerStars history', () => {
  test('multiple hands, CRLF, unicode hero, no double-count from SUMMARY', () => {
    const parsed = parseHistory('\uFEFF' + (complete + second).replaceAll('\n', '\r\n'));
    const [first, other] = parsed.hands;
    expect(parsed.summary).toEqual({handCount:2,actionCount:20,heroActionCount:9,duplicateCount:0,skippedHeaderCount:0,nonReplayableCount:0});
    expect(parsed.warnings).toEqual([]);
    expect(first).toMatchObject({id:'123', stakes:{smallBlind:0.10,bigBlind:0.25,currency:'USD'}, hero:'Hero: 玩家', hole:['As','Qh'], board:['2s','Td','3c','5s','Jc'], warnings:[]});
    expect(other).toMatchObject({id:'124', stakes:{smallBlind:100,bigBlind:200,currency:null}, hero:'B', hole:['2h','3h'], board:[], warnings:[]});
    expect(other.actions[0]).toEqual({street:'preflop',player:'A',type:'ante',amount:25,to:null,allIn:false});
    expect(first.actions.find(a=>a.type==='raise')).toEqual({street:'preflop',player:'Hero: 玩家',type:'raise',amount:0.5,to:0.75,allIn:false});
    expect(first.actions.filter(a=>a.allIn).map(a=>[a.street,a.amount])).toEqual([['river',8.35]]);
  });
  test('invalid street and overlap; a malformed/duplicate hand does not leak into next hand', () => {
    const broken = complete.replace('2s Td 3c]','As Td 3c]').replace('bets $0.90','bets ???');
    const unsupported = complete.replace('#123:', '#?:');
    const parsed = parseHistory(broken+complete+unsupported+second);
    expect(parsed.summary).toMatchObject({handCount:2,duplicateCount:1});
    expect(parsed.hands[0].warnings.length).toBe(2);
    expect(parsed.hands[0].actions.some(a=>a.type==='bet'&&a.street==='flop')).toBe(false);
    expect(parsed.hands[0].board).toEqual(['2s','Td','3c','5s','Jc']);
    expect(parsed.hands[1].actions).toHaveLength(6);
    expect(parsed.warnings).toHaveLength(2);
  });
  test('truncated unsupported multi-board records are explicitly flagged, not parsed as ordinary streets', () => {
    const twoRuns = complete.replace('*** RIVER ***', '*** FIRST RIVER ***')+second;
    const {hands} = parseHistory(twoRuns);
    expect(hands[0].board).toHaveLength(4);
    expect(hands[0].actions.some(a=>a.street==='river')).toBe(false);
    expect(hands[0].warnings).toHaveLength(2);
    expect(hands[1].warnings).toHaveLength(0);
  });
  test('handles absence of recognized headers and rejects excessive input', () => {
    expect(parseHistory('Full Tilt Poker Game #123').hands).toEqual([]);
    expect(parseHistory('').warnings).toHaveLength(1);
    expect(parseHistory('x'.repeat(1_000_001)).hands).toEqual([]);
    expect(parseHistory(Array.from({length:40_001},()=>'').join('\n')).hands).toEqual([]);
    expect(parseHistory(Array.from({length:501},(_,i)=>`PokerStars Hand #${i}: Holdem No Limit (1/2)\nHero: posts big blind 2\n*** SUMMARY ***`).join('\n')).hands).toHaveLength(501);
    expect(()=>parseHistory('x'.repeat(10_000_001))).toThrow('单次最多导入 1000 万字符。');
    expect(()=>parseHistory(Array.from({length:400_001},()=>'').join('\n'))).toThrow('单次最多导入 40 万行。');
    expect(()=>parseHistory(Array.from({length:5_001},(_,i)=>`PokerStars Hand #${i}: Holdem No Limit (1/2)`).join('\n'))).toThrow('单次最多导入 5000 手牌。');
  });
});

test('source dates require a valid explicit PokerStars header date and never synthesize a zone',()=>{
  const suffix=[
    ' - 2024/02/29 08:09:10 ET',
    ' - 2025/02/28 10:00:00 CET [2025/02/28 04:00:00 ET]',
    ' - 2025/02/28 10:00:00',
    ' - 2025/02/28',
    ' - 2025/02/28 10:00:00+08:00',
    ' - 2025/02/29 08:09:10 ET',
    ' - 2025/02/28 24:00:00 UTC',
    ' - 2025/02/28 10:00:00 +14:01',
    '',
  ];
  const {hands}=parseHistory(suffix.map((x,i)=>`PokerStars Hand #${i+1}: Holdem No Limit ($1/$2)${x}\nB: posts big blind $2\n*** SUMMARY ***`).join('\n'));
  expect(hands.map(h=>h.recordedAt)).toEqual([
    {date:'2024/02/29',time:'08:09:10',zone:'ET'},
    {date:'2025/02/28',time:'10:00:00',zone:'CET'},
    {date:'2025/02/28',time:'10:00:00',zone:null},
    {date:'2025/02/28',time:null,zone:null},
    {date:'2025/02/28',time:'10:00:00',zone:'+08:00'},
    undefined,undefined,undefined,undefined,
  ]);
});


test('header-only stubs cannot replace a real replay or shadow a later usable record with the same id',()=>{
  const stub = `PokerStars Hand #123:  Hold'em No Limit ($0.10/$0.25 USD)
Seat 1: Hero ($12 in chips)
*** SUMMARY ***
Total pot $0 | Rake $0
`;
  const only = parseHistory(stub);
  expect(only.hands).toEqual([]);
  expect(only.summary.nonReplayableCount).toBe(1);
  expect(only.warnings).toEqual(['跳过 1 手没有可回放动作或有效牌面的记录。']);
  const accepted=[];
  const mixed=parseHistory(stub+complete+complete+second,(...args)=>accepted.push(args));
  expect(mixed.hands.map(h=>h.id)).toEqual(['123','124']);
  expect(mixed.summary).toMatchObject({nonReplayableCount:1,duplicateCount:1});
  expect(accepted).toEqual([['123',5],['124',5+2*(complete.match(/\n/g)?.length??0)]]);
  const partial=parseHistory('PokerStars Hand #42: Holdem No Limit (1/2)\n*** FLOP *** [8h 9h 2c]');
  expect(partial.hands[0].board).toEqual(['8h','9h','2c']);
  expect(partial.hands[0].warnings).toHaveLength(2);
});

test('multi-format importer fixes per-street invested, GGPoker Player actions, block alignment, button positions, and M7 metrics', async () => {
  const { importMultiFormatHands } = await import('../../../app/data/hand-history-importer.ts');
  const mockGto = {
    getSpotSolution: () => ({
      spotKey: 'mock', gametype: 'Cash6mGeneral_6mNL50R50', depth: '100', street: 'flop',
      board: 'AsKd7c', preflopActions: '', flopActions: '', turnActions: '', riverActions: '',
      historySpot: 0, actorPos: 'BB', villainPos: 'BTN', potType: 'SRP', potBb: 6, stackBb: 97,
      exactPrecomputed: true, actions: [], heroRangeCount: 0, villainRangeCount: 0,
      avgEv: 0, avgEq: 0, avgEqr: 1,
      matrix: { AKo: { hand: 'AKo', combos: 12, reach: 0, ev: 0, eq: 0, eqr: 1, probs: {}, actionEvs: {} } },
      combos: [], breakdown: [], blockers: [], historyTrail: [],
    }),
  };

  // C3 + H12 + M7: preflop raise to $3 + dead-blind $1.50 + flop raise to $10 + refund $4 -> invested = 3 + 1.5 + 10 - 4 = 10.5
  const c3Hand = `PokerStars Hand #5001: Hold'em No Limit ($0.50/$1.00 USD) - 2026/11/22 10:00:00 ET
Table 'Six' 6-max Seat #3 is the button
Seat 1: Hero ($100 in chips)
Seat 2: Villain ($100 in chips)
Seat 3: SeatBtn ($100 in chips)
Seat 4: SeatSb ($100 in chips)
Seat 5: SeatBb ($100 in chips)
Seat 6: SeatUtg ($100 in chips)
SeatSb: posts small blind $0.50
SeatBb: posts big blind $1.00
Hero: posts small & big blinds $1.50
*** HOLE CARDS ***
Dealt to Hero [As Kd]
SeatUtg: folds
Hero: raises $2.00 to $3.00
Villain: calls $3.00
SeatBtn: folds
SeatSb: folds
SeatBb: folds
*** FLOP *** [2c 7d 9h]
Hero: bets $2.00
Villain: raises $2.00 to $4.00
Hero: raises $6.00 to $10.00
Villain: folds
Uncalled bet ($4.00) returned to Hero
Hero collected $14.00 from pot
*** SUMMARY ***
Total pot $14.50 | Rake $0.50
Board [2c 7d 9h]
`;
  const c3Res = importMultiFormatHands(c3Hand, mockGto);
  expect(c3Res.hands).toHaveLength(1);
  // Hero is Seat 1 with Seat 3 button -> offset 4 in 6-max = HJ; CO is Villain (offset 5) -> OOP
  expect(c3Res.hands[0].heroPos).toBe('HJ');
  expect(c3Res.hands[0].villainPos).toBe('CO');
  expect(c3Res.hands[0].relPos).toBe('OOP');
  // invested = 1.50 (dead-blind: 0.50 dead + 1.00 live BB) + 2.00 (raise to 3.00 delta) + 10.00 (flop raise) - 4.00 (refund) = 9.50; collected = 14.00 -> +4.50 BB
  expect(c3Res.hands[0].winLossBb).toBe(4.5);
  expect(c3Res.hands[0].heroPreflopAction).toBe('made_rfi');
  // Empty probs/actionEvs spot must honestly report unsolved rather than NaN or fabricated score
  expect(Number.isFinite(c3Res.hands[0].gtoScore)).toBe(true);
  expect(c3Res.hands[0].status).toBe('unsolved');

  // H11 + H12 + M7: GGPoker Player N action lines + skipped duplicate alignment + HU BTN=IP + fold before showdown + checked BB + missing hole cards
  const ggText = `Poker Hand #TM7001: Tournament #10, Hold'em No Limit (100/200) - 2026/11/22 10:00:00
Table 'HU' 2-max Seat #1 is the button
Seat 1: Hero (5000 in chips)
Seat 2: Player 1 (5000 in chips)
Hero: posts small blind 100
Player 1: posts big blind 200
*** HOLE CARDS ***
Dealt to Hero [Qh Js]
Hero: raises 300 to 500
Player 1: raises 1000 to 1500
Hero: folds
Uncalled bet (1000) returned to Player 1
Player 1 collected 1000 from pot
*** SUMMARY ***
Total pot 1000 | Rake 0

Poker Hand #TM7001: Tournament #10, Hold'em No Limit (100/200) - 2026/11/22 10:00:00
Table 'HU' 2-max Seat #1 is the button
Seat 1: Hero (5000 in chips)
Seat 2: Player 1 (5000 in chips)
Hero: posts small blind 100
Player 1: posts big blind 200
*** HOLE CARDS ***
Dealt to Hero [Qh Js]
Hero: folds
*** SUMMARY ***
Total pot 9999 | Rake 0

Poker Hand #TM7002: Tournament #10, Hold'em No Limit (100/200) - 2026/11/22 10:05:00
Table 'HU' 2-max Seat #1 is the button
Seat 1: Player 1 (5000 in chips)
Seat 2: Hero (5000 in chips)
Player 1: posts small blind 100
Hero: posts big blind 200
*** HOLE CARDS ***
Player 1: calls 100
Hero: checks
*** FLOP *** [2s 5d 9c]
Hero: checks
Player 1: checks
*** SHOW DOWN ***
Player 1: shows [Ac Kc]
Hero: mucks
Player 1 collected 400 from pot
*** SUMMARY ***
Total pot 400 | Rake 0
`;
  const ggRes = importMultiFormatHands(ggText, mockGto);
  expect(ggRes.hands).toHaveLength(2);
  expect(ggRes.hands[0].heroPos).toBe('BTN');
  expect(ggRes.hands[0].relPos).toBe('IP');
  expect(ggRes.hands[0].heroPreflopAction).toBe('made_rfi');
  expect(ggRes.hands[0].wonWithSdBb).toBe(0);
  expect(ggRes.hands[0].wonWithoutSdBb).toBe(-2.5);
  expect(ggRes.hands[0].rawText).toContain('Total pot 1000');
  // Second admitted hand must align with #TM7002 (pot 400 = 2 BB), NOT the skipped duplicate #TM7001 (pot 9999)!
  expect(ggRes.hands[1].potBb).toBe(2);
  expect(ggRes.hands[1].heroPos).toBe('BB');
  expect(ggRes.hands[1].relPos).toBe('OOP');
  expect(ggRes.hands[1].heroPreflopAction).toBe('checked_bb');
  expect(ggRes.hands[1].handClass).toBe('');
  expect(ggRes.hands[1].wonWithSdBb).toBe(-1);

  // H11: RiverBench multi-hand split
  const arenaText = `RiverBench Hand #801: Hold'em No Limit ($0.50/$1.00) - 2026/11/22 11:00:00
Table 'Arena' 2-max Seat #1 is the button
Seat 1: Hero ($100 in chips)
Seat 2: Villain ($100 in chips)
Hero: posts small blind $0.50
Villain: posts big blind $1.00
*** HOLE CARDS ***
Dealt to Hero [As Ad]
Hero: raises $1.50 to $2.50
Villain: folds
Uncalled bet ($1.50) returned to Hero
Hero collected $2.00 from pot
*** SUMMARY ***
Total pot $2.00 | Rake $0

RiverBench Hand #802: Hold'em No Limit ($0.50/$1.00) - 2026/11/22 11:01:00
Table 'Arena' 2-max Seat #1 is the button
Seat 1: Villain ($100 in chips)
Seat 2: Hero ($100 in chips)
Villain: posts small blind $0.50
Hero: posts big blind $1.00
*** HOLE CARDS ***
Dealt to Hero [Ks Kd]
Villain: folds
Uncalled bet ($0.50) returned to Hero
Hero collected $1.00 from pot
*** SUMMARY ***
Total pot $1.00 | Rake $0
`;
  const arenaRes = importMultiFormatHands(arenaText, mockGto);
  expect(arenaRes.hands).toHaveLength(2);
  expect(arenaRes.hands[0].rawText).toContain('#801');
  expect(arenaRes.hands[1].rawText).toContain('#802');
});
