import {expect,test} from 'bun:test';
import {analysisFilterDefaults,analysisHandsAvailability,describeAnalysisFilters,matchAnalysisHands} from '../app/actions/analyze/public/analysis-stats.js';

test('the visible filter chips use the same semantics as the matching hand cohort',()=>{
  const one={id:'123',analysis:{position:'IP',status:'graded',loss:0,resultBB:0,streetActions:{river:['raise']}}};
  const two={id:'321',analysis:{position:'OOP',status:'ungraded',streetActions:{river:['check']}}};
  const all=[one,two];
  const defaults={analysisSearch:' # ',analysisMin:'-10',analysisStatus:'unexpected'};
  expect(describeAnalysisFilters(defaults)).toEqual([]);
  expect(matchAnalysisHands(all,defaults)).toEqual(all);

  const values={analysisSearch:' #12 ',analysisMin:' 0.00 ',analysisAction:'raise'};
  expect(describeAnalysisFilters(values)).toEqual([
    {field:'analysisMin',label:'最低模型损失：0 BB'},
    {field:'analysisSearch',label:'牌号：#12'},
    {field:'analysisAction',label:'英雄河牌：加注'},
  ]);
  expect(matchAnalysisHands(all,values)).toEqual([one]);
  values.analysisSearch='321';
  expect(matchAnalysisHands(all,values)).toEqual([]);
  values.analysisSearch=analysisFilterDefaults.analysisSearch;
  values.analysisMin=analysisFilterDefaults.analysisMin;
  expect(describeAnalysisFilters(values)).toEqual([{field:'analysisAction',label:'英雄河牌：加注'}]);
  expect(matchAnalysisHands(all,values)).toEqual([one]);
});

test('blank Analyze and empty result cohorts have different reachable states',()=>{
  expect(analysisHandsAvailability(0,0,false)).toBe('empty-import');
  expect(analysisHandsAvailability(9,0,false)).toBe('empty-filter');
  expect(analysisHandsAvailability(9,0,true)).toBe('empty-review');
  expect(analysisHandsAvailability(9,1,true)).toBe('populated');
});

test('Analyze Hands workspace mirrors River Workbench format tabs, table headers, and replay drawer',async()=>{
  const {router}=await import('../app/router.ts');
  const html=await (await router.fetch(new Request('http://127.0.0.1/analyze/hands'))).text();
  for(const text of ['Cash','MTT','RiverBench','聚合报告','上传手牌历史','总 EV 损失','Workbench','EV损失']){
    expect(html).toContain(text);
  }
  expect(html).toContain('aria-label="手牌实录回放"');
});
