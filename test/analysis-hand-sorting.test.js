import {expect,test} from 'bun:test';
import {createAnalysisHandsDensity,formatAnalysisHandTime,nextAnalysisHandSort,sortAnalysisHands} from '../app/actions/analyze/public/analysis-stats.js';
import {parseHistory} from '../app/data/public/history.js';
import {handsCursor} from '../app/actions/analyze/public/hand-replay.ts';

const hand=(id,analysis)=>({id,analysis});

test('Analyze numeric sorting handles zero, negatives, stable ties and unknowns in both directions',()=>{
  const hands=[hand('none'),hand('loss',{resultBB:-41,finalPotBB:2,loss:5}),hand('zero',{resultBB:0,loss:0}),
    hand('gain',{resultBB:9,finalPotBB:70}),hand('invalid',{resultBB:NaN,loss:Infinity}),
    hand('tie',{resultBB:0,finalPotBB:2,loss:2}),hand('string',{resultBB:'200',finalPotBB:null,loss:null})];
  const ids=xs=>xs.map(x=>x.id);
  const descending=nextAnalysisHandSort(null,'resultBB');
  expect(descending).toEqual({key:'resultBB',direction:'descending'});
  expect(ids(sortAnalysisHands(hands,descending))).toEqual(['gain','zero','tie','loss','none','invalid','string']);
  const ascending=nextAnalysisHandSort(descending,'resultBB');
  expect(ids(sortAnalysisHands(hands,ascending))).toEqual(['loss','zero','tie','gain','none','invalid','string']);
  expect(ids(sortAnalysisHands(hands,nextAnalysisHandSort(ascending,'finalPotBB')))).toEqual(['gain','loss','tie','none','zero','invalid','string']);
  expect(ids(sortAnalysisHands(hands,nextAnalysisHandSort(ascending,'loss')))).toEqual(['loss','tie','zero','none','gain','invalid','string']);
  expect(nextAnalysisHandSort(ascending,'unknown')).toBe(ascending);
  expect(sortAnalysisHands(hands,{key:'unknown'})).toBe(hands);
  expect(ids(hands)).toEqual(['none','loss','zero','gain','invalid','tie','string']);
});

test('Analyze applies sorting before preview truncation and retains cursor identity',()=>{
  const previous=Array.from({length:1001},(_,i)=>hand(String(i),{loss:i}));
  const current=previous[1000];
  const sorted=sortAnalysisHands(previous,nextAnalysisHandSort(null,'loss'));
  expect(sorted.slice(0,1000)[0]).toBe(current);
  expect(handsCursor(previous,current.id).index).toBe(1000);
  expect(handsCursor(sorted,current.id)).toMatchObject({index:0,current:current.id});
  expect(sorted[handsCursor(sorted,current.id).index]).toBe(current);
});

test('Analyze hand density selects an explicit value and only stores the S/M/L preference, tolerating blocked storage',()=>{
  const map=new Map();
  const newDensity=()=>createAnalysisHandsDensity(()=>({getItem:key=>map.get(key),setItem:(key,value)=>map.set(key,value)}));
  const original=newDensity();
  expect(original.get()).toBe('M');
  expect(original.set('L')).toBe('L');
  expect(newDensity().get()).toBe('L');
  expect(original.set('S')).toBe('S');
  expect(original.set('M')).toBe('M');
  expect([...map.values()]).toEqual(['M']);
  const denied=createAnalysisHandsDensity(()=>{throw Error('blocked');});
  expect(denied.get()).toBe('M');
  expect(denied.set('L')).toBe('L');
  expect(denied.set('invalid value')).toBe('L');
});

test('parsed timestamp sorting uses recorded wall time, is stable, and sends missing values last',()=>{
  const input=[
    ['1',''],
    ['2',' - 2025/05/02'],
    ['3',' - 2025/05/02 23:00:00 +08:00'],
    ['4',' - 2025/05/02 08:00:00 ET'],
    ['5',' - 2025/05/02 08:00:00 CET'],
    ['6',' - 2025/05/01'],
    ['7',' - 2025/05/35 01:00:00 UTC'],
  ];
  const {hands}=parseHistory(input.map(([id,stamp])=>`PokerStars Hand #${id}: Holdem No Limit (1/2)${stamp}\nHero: posts big blind 2\n*** SUMMARY ***`).join('\n'));
  const desc=nextAnalysisHandSort(null,'recordedAt');
  expect(sortAnalysisHands(hands,desc).map(h=>h.id)).toEqual(['3','4','5','2','6','1','7']);
  expect(sortAnalysisHands(hands,nextAnalysisHandSort(desc,'recordedAt')).map(h=>h.id)).toEqual(['6','4','5','3','2','1','7']);
  expect(hands.map(h=>formatAnalysisHandTime(h.recordedAt))).toEqual([
    '—','2025/05/02','2025/05/02 23:00:00 +08:00','2025/05/02 08:00:00 ET',
    '2025/05/02 08:00:00 CET','2025/05/01','—',
  ]);
});
