import {expect,test} from 'bun:test';
import {createAnalysisHandsDensity,nextAnalysisHandSort,sortAnalysisHands} from '../app/client/analyze/analysis-stats.js';
import {handsCursor} from '../app/client/analyze/hand-replay.ts';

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
