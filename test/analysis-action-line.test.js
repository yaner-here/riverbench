import {expect,test} from 'bun:test';
import {parseHistory} from '../src/history.js';
import {analyzerSample} from '../src/analyzer.js';
import {
  analysisActionLineChoices,describeAnalysisFilters,matchAnalysisHands,
  createAnalysisStats,readSharedAnalysisFilters,sharedAnalysisFilters,renderAnalysisActionLineOptions,
} from '../app/client/analyze/analysis-stats.js';

const ids=hands=>hands.map(h=>h.id);
const match=(hands,filters)=>ids(matchAnalysisHands(hands,filters,()=>[]));
const source=analyzerSample.text;
const both=source.replace('Hero: checks\n*** TURN','Hero: checks\nVillain: bets $1\nHero: calls $1\n*** TURN');
const other=both.replace('#876543210','#876543211')
  .replace('*** TURN *** [7c 4h 2s] [Jd]\nVillain: checks\nHero: checks','*** TURN *** [7c 4h 2s] [Jd]\nVillain: bets $1\nHero: calls $1');
const plain=source.replace('#876543210','#876543212');
const variants=()=>parseHistory([both,other,plain].join('\n')).hands;

test('parsed hero actions match complete ordered street sequences and combine across streets',()=>{
  const hands=variants();
  expect(ids(hands)).toEqual(['876543210','876543211','876543212']);
  expect(analysisActionLineChoices(hands)).toEqual({
    preflop:[['raise',3]],flop:[['check.call',2],['check',1]],turn:[['check',2],['call',1]],river:[['call',3]],
  });
  expect(match(hands,{analysisFlopLine:'check.call',analysisTurnLine:'check'})).toEqual(['876543210']);
  expect(match(hands,{analysisFlopLine:'call.check'})).toEqual([]);
  expect(match(hands,{analysisFlopLine:'check'})).toEqual(['876543212']);
  expect(match(hands,{analysisFlopLine:'bet'})).toEqual([]); // opponent only
  expect(match(hands,{analysisPreflopLine:'raise',analysisRiverLine:'call'})).toHaveLength(3);
  // Model metadata cannot masquerade as an action line; absent hero excludes the record.
  expect(match([{...hands[0],hero:null,analysis:{streetActions:{flop:['check','call']}}}],{analysisFlopLine:'check.call'})).toEqual([]);
  expect(describeAnalysisFilters({analysisFlopLine:'check.call',analysisTurnLine:'check'})).toEqual([
    {field:'analysisFlopLine',label:'翻牌英雄行动线：过牌 → 跟注'},
    {field:'analysisTurnLine',label:'转牌英雄行动线：过牌'},
  ]);
});

test('saved and shared exact action lines stay canonical and keep an empty cohort in a new batch',()=>{
  let data;
  const storage=()=>({getItem:()=>data,setItem:(_key,value)=>data=value});
  const input={analysisFlopLine:'check.call',analysisTurnLine:'check',analysisSearch:'876543210',analysisCards:'AsKd'};
  createAnalysisStats(storage).save('Exact line',input);
  const saved=createAnalysisStats(storage).active();
  const shared=sharedAnalysisFilters(saved);
  expect(shared.toString()).toBe('filters=1&flopLine=check.call&turnLine=check');
  expect(readSharedAnalysisFilters('?'+shared)).toMatchObject({...input,analysisCards:'',analysisSearch:''});
  expect(readSharedAnalysisFilters('filters=1&flopLine=check.Alice&turnLine=check..call&riverLine=constructor'))
    .toMatchObject({analysisFlopLine:'',analysisTurnLine:'',analysisRiverLine:''});
  expect(match([variants()[2]],saved)).toEqual([]);

  const previous=Object.getOwnPropertyDescriptor(globalThis,'document');
  Object.defineProperty(globalThis,'document',{configurable:true,value:{createElement:()=>({})}});
  try{
    const select={replaceChildren(...items){this.items=items;}};
    renderAnalysisActionLineOptions(select,[['check',1]],saved.analysisFlopLine);
    expect(select.value).toBe('check.call');
    expect(select.items).toEqual([
      {value:'',textContent:'不限制'},
      {value:'check.call',textContent:'过牌 → 跟注（本批无记录）'},
      {value:'check',textContent:'过牌（1 手）'},
    ]);
  }finally{
    if(previous)Object.defineProperty(globalThis,'document',previous);
    else delete globalThis.document;
  }
});

test('Hands workspace and legacy document both expose one labeled exact sequence selector per street',async()=>{
  const {router}=await import('../app/router.ts');
  const res=await router.fetch(new Request('http://127.0.0.1/analyze/hands'));
  expect(res.status).toBe(200);
  for(const html of [await res.text(),await Bun.file(new URL('../public/index.html',import.meta.url)).text()]){
    expect(html).toContain('英雄行动线（精确）');
    for(const id of ['analysisPreflopLine','analysisFlopLine','analysisTurnLine','analysisRiverLine']){
      expect(html.match(new RegExp('id="'+id+'"','g'))).toHaveLength(1);
      expect(html).toMatch(new RegExp('id="'+id+'"[^>]+aria-describedby="analysisActionLineHelp"'));
    }
  }
});
