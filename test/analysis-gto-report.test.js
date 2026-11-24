import {expect,test} from 'bun:test';
import {summarizeAnalysisGtoReport} from '../app/client/analyze/analysis-stats.js';

test('GTO report does not treat imported or unsupported decisions as covered or mask real zero',()=>{
  const data=[
    {id:'x',analysis:{status:'graded',resultBB:0,loss:0,streetActions:{preflop:['raise'],river:['check']},decisions:[{street:'river',action:'check',loss:0}]}},
    {id:'y',analysis:{status:'unsupported',reason:'无对应线路',streetActions:{river:['raise']},decisions:[{action:'raise',loss:0.4}]}},
    {id:'z',analysis:{status:'ungraded',streetActions:{flop:['check']}}},
    {id:'w',analysis:{status:'graded',resultBB:-5,streetActions:{turn:['bet'],river:['fold']},decisions:[{street:'turn',action:'bet',loss:1},{action:'fold',loss:.2},{street:'river',loss:null}]}},
  ];
  const r=summarizeAnalysisGtoReport(data);
  expect(r).toMatchObject({count:4,graded:2,unsupported:1,ungraded:1,netCount:2,netBB:-5,lossCount:1,lossBB:0});
  expect(r.reasons).toEqual([['无对应线路',1]]);
  expect(r.streets).toEqual([
    {street:'preflop',observed:1,scored:0,lossBB:null},
    {street:'flop',observed:1,scored:0,lossBB:null},
    {street:'turn',observed:1,scored:1,lossBB:1},
    {street:'river',observed:3,scored:2,lossBB:.2},
  ]);
  expect(r.mistakes).toEqual([{id:'w',street:'turn',action:'bet',loss:1},{id:'w',street:'river',action:'fold',loss:.2}]);
  expect(summarizeAnalysisGtoReport([])).toMatchObject({netBB:null,lossBB:null,count:0,mistakes:[]});
});
