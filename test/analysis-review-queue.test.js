import {expect,test} from 'bun:test';
import {analysisFilterDefaults,analysisGroupHands,createAnalysisReviewQueue,matchAnalysisHands,renderAnalysisReviewSummary,renderAnalysisReviewToggle,summarizeAnalysisStats} from '../app/actions/analyze/public/analysis-stats.js';

test('marked Hands refine the current cohort, preserve other markers, and never survive a replacement',()=>{
  const hands=[['overlap','IP','call'],['group-excluded','OOP','call'],['filter-excluded','IP','fold'],['not-marked','IP','call']]
    .map(([id,position,action])=>({id,analysis:{position,potType:'SRP',streetActions:{river:[action]}}}));
  const matched=matchAnalysisHands(hands,{...analysisFilterDefaults,analysisAction:'call'},()=>[]);
  const key=summarizeAnalysisStats(matched).groups.find(x=>x.name==='IP / SRP').key;
  const cohort=analysisGroupHands(matched,key);
  const review=createAnalysisReviewQueue();
  for(const hand of hands.slice(0,3))review.toggle(hand.id);
  expect(review.select(cohort)).toEqual({hands:[hands[0],hands[3]],pending:1,total:3,only:false});
  review.setOnly(true);
  expect(review.select(cohort)).toEqual({hands:[hands[0]],pending:1,total:3,only:true});
  expect(review.select(matched)).toEqual({hands:[hands[0],hands[1]],pending:2,total:3,only:true});
  expect(review.has('filter-excluded')).toBe(true);
  review.toggle('overlap');
  expect(review.select(cohort)).toEqual({hands:[],pending:0,total:2,only:true});
  review.reset();
  expect(review.only()).toBe(false);
  expect(review.has('group-excluded')).toBe(false);
  expect(review.select([hands[1]])).toEqual({hands:[hands[1]],pending:0,total:0,only:false});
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

test('queue count uses all filtered hands and differentiates excluded markers from an unmarked import',()=>{
  const hands=Array.from({length:1002},(_,id)=>({id}));
  const review=createAnalysisReviewQueue();
  review.toggle(1000);
  review.toggle(1001);
  const prior=Object.getOwnPropertyDescriptor(globalThis,'document');
  Object.defineProperty(globalThis,'document',{configurable:true,value:{createElement:tag=>({tag,attrs:{},setAttribute(k,v){this.attrs[k]=v;}})}});
  try{
    const summary=renderAnalysisReviewSummary(review.select(hands.slice(0,1001)));
    expect(summary.attrs).toEqual({role:'status','aria-atomic':'true'});
    expect(summary.textContent).toBe('待复盘：当前筛选及分组 1 手 / 当前导入 2 手');
    review.setOnly(true);
    expect(renderAnalysisReviewSummary(review.select(hands.slice(0,1000))).textContent)
      .toContain('有待复盘手牌被当前筛选或分组排除');
    review.reset();
    review.setOnly(true);
    expect(renderAnalysisReviewSummary(review.select(hands)).textContent)
      .toContain('当前导入尚未标记待复盘手牌');
  }finally{
    if(prior)Object.defineProperty(globalThis,'document',prior);
    else delete globalThis.document;
  }
});

test('bulk updates include matches past the table cap, preserve out-of-scope marks, and undo only the delta',()=>{
  const batch=Array.from({length:1004},(_,id)=>({id}));
  const queue=createAnalysisReviewQueue();
  queue.toggle(0);queue.toggle(1003);
  const cohort=batch.slice(0,1002);
  expect(queue.bulk(cohort,true)).toBe(1001);
  expect(queue.has(1001)).toBe(true);
  expect(queue.has(1002)).toBe(false);
  expect(queue.has(1003)).toBe(true);
  expect(queue.bulk(cohort,true)).toBe(0);
  expect(queue.undoBulk()).toEqual({count:1001,value:true});
  expect(queue.select(batch).total).toBe(2);
  expect(queue.has(0)).toBe(true);
  expect(queue.has(1003)).toBe(true);
});

test('removing a filtered review queue remains reversible even when its visible view becomes empty',()=>{
  const batch=['outside','inside','unmarked'].map(id=>({id}));
  const queue=createAnalysisReviewQueue();
  queue.toggle('outside');queue.toggle('inside');queue.setOnly(true);
  const cohort=batch.slice(1);
  expect(queue.bulk(cohort,false)).toBe(1);
  expect(queue.select(cohort)).toEqual({hands:[],pending:0,total:1,only:true});
  expect(queue.lastBulk()).toEqual({count:1,value:false});
  expect(queue.undoBulk()).toEqual({count:1,value:false});
  expect(queue.select(cohort).hands).toEqual([batch[1]]);
  queue.bulk(cohort,false);queue.toggle('unmarked');
  expect(queue.undoBulk()).toBeNull();
  queue.bulk(batch,false);queue.reset();
  expect(queue.lastBulk()).toBeNull();
  expect(queue.select(batch).total).toBe(0);
});
