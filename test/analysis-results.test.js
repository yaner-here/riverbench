import {expect,test} from 'bun:test';
import {matchAnalysisHands,summarizeAnalysisResults,analysisResultsAvailability} from '../app/client/analyze/analysis-stats.js';

const hands=[
  {id:'actual-only',analysis:{position:'IP',status:'unsupported',resultBB:5,decisions:[{loss:99}]}},
  {id:'zero-both',analysis:{position:'IP',status:'graded',resultBB:0,decisions:[{street:'river',action:'check',loss:0}]}},
  {id:'na',analysis:{position:'OOP',status:'ungraded',resultBB:null}},
  {id:'models-only',analysis:{position:'IP',status:'graded',decisions:[{street:'turn',loss:1},{loss:.5},{loss:undefined}]}},
  {id:'down',analysis:{position:'IP',status:'graded',resultBB:-5}},
];

test('results totals and denominator distinguish realized hand values from decision model values',()=>{
  const r=summarizeAnalysisResults(matchAnalysisHands(hands,{analysisPosition:'IP'}));
  expect(r.net.map(x=>[x.id,x.value])).toEqual([['actual-only',5],['zero-both',0],['down',-5]]);
  expect(r.netBB).toBe(0);
  expect(r.decisions.map(x=>[x.id,x.street,x.loss])).toEqual([['models-only','turn',1],['models-only','river',.5],['zero-both','river',0]]);
  expect(r.lossBB).toBe(1.5);
  expect(r.count).toBe(4);
  expect(summarizeAnalysisResults([hands[2]])).toEqual({count:1,net:[],netBB:null,decisions:[],lossBB:null});
});
test('distinguishes no import, no matches, and matched but unavailable from genuine zero',()=>{
  for(const [f,samples,expected] of [[null,0,'no-import'],['#absent',0,'no-match'],['#na',0,'not-covered'],['#zero-both',1,'available']]){
    const dataset=f?hands:[], r=summarizeAnalysisResults(matchAnalysisHands(dataset,{analysisSearch:f}));
    expect(r.net.length).toBe(samples);
    expect(analysisResultsAvailability(dataset.length,r.count,r.net.length)).toBe(expected);
  }
});
