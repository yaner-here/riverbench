import {expect,test} from 'bun:test';
import {analysisFilterDefaults,analysisGroupHands,createAnalysisReviewQueue,matchAnalysisHands,renderAnalysisReviewToggle,summarizeAnalysisStats} from '../app/client/analyze/analysis-stats.js';

test('marked Hands refine the current cohort, preserve other markers, and never survive a replacement',()=>{
  const hands=[['overlap','IP','call'],['group-excluded','OOP','call'],['filter-excluded','IP','fold'],['not-marked','IP','call']]
    .map(([id,position,action])=>({id,analysis:{position,potType:'SRP',streetActions:{river:[action]}}}));
  const matched=matchAnalysisHands(hands,{...analysisFilterDefaults,analysisAction:'call'},()=>[]);
  const key=summarizeAnalysisStats(matched).groups.find(x=>x.name==='IP / SRP').key;
  const cohort=analysisGroupHands(matched,key);
  const review=createAnalysisReviewQueue();
  for(const hand of hands.slice(0,3))review.toggle(hand.id);
  expect(review.filter(cohort)).toEqual([hands[0],hands[3]]);
  review.setOnly(true);
  expect(review.filter(cohort)).toEqual([hands[0]]);
  expect(review.filter(matched)).toEqual([hands[0],hands[1]]);
  expect(review.has('filter-excluded')).toBe(true);
  review.toggle('overlap');
  expect(review.filter(cohort)).toEqual([]);
  review.reset();
  expect(review.only()).toBe(false);
  expect(review.has('group-excluded')).toBe(false);
  expect(review.filter([hands[1]])).toEqual([hands[1]]);
});

test('review controls expose toggle state and keep normal button semantics',()=>{
  const prior=Object.getOwnPropertyDescriptor(globalThis,'document');
  const attrs={};
  let events=0;
  Object.defineProperty(globalThis,'document',{configurable:true,value:{createElement:tag=>({tag,setAttribute:(k,v)=>attrs[k]=v})}});
  try{
    const control=renderAnalysisReviewToggle('仅看待复盘',true,()=>events++);
    expect(control.tag).toBe('button');
    expect(control.type).toBe('button');
    expect(control.textContent).toBe('仅看待复盘');
    expect(attrs['aria-pressed']).toBe('true');
    control.onclick();
    expect(events).toBe(1);
  }finally{
    if(prior)Object.defineProperty(globalThis,'document',prior);
    else delete globalThis.document;
  }
});
