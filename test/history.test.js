import {describe, expect, test} from 'bun:test';
import {parseHistory} from '../app/data/public/history.js';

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
    expect(()=>parseHistory('x'.repeat(1_000_001))).toThrow(RangeError);
    expect(()=>parseHistory(Array.from({length:501},(_,i)=>`PokerStars Hand #${i}: Holdem No Limit (1/2)`).join('\n'))).toThrow(RangeError);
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
