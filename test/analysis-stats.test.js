import {expect,test} from 'bun:test';
import {analyzeHistory,analyzerSample} from '../src/analyzer.js';
import {cards,cardText} from '../src/poker.js';
import {createAnalysisStats,matchAnalysisHands,summarizeAnalysisStats} from '../public/analysis-stats.js';

function storage(){
  const store=new Map();
  return {getItem:key=>store.get(key)??null,setItem:(key,value)=>store.set(key,value),values:()=>[...store.values()]};
}
const parseCards=text=>{try{return cards(text).map(cardText);}catch{return [];}};
const simulate=(raw,overrides)=>analyzeHistory({...raw,...overrides});
const find=(hands,config)=>matchAnalysisHands(hands,config,parseCards);

test('a saved stats filter reopens after refresh and recalculates against the new synthetic import',()=>{
  const browser=storage(), saved=createAnalysisStats(()=>browser);
  const first=simulate(analyzerSample);
  expect(first.hands).toHaveLength(1);
  const firstResult=find(first.hands,{analysisPosition:'IP',analysisAction:'call',analysisCards:'AsKd'});
  expect(firstResult).toHaveLength(1);
  saved.save(' IP calls ',{analysisPosition:'IP',analysisAction:'call',analysisCards:'AsKd',hands:first.hands});
  expect(browser.values()[0]).not.toContain('876543210');
  expect(browser.values()[0]).not.toContain('Workbench Demo');
  const reopened=createAnalysisStats(()=>browser);
  expect(reopened.names()).toEqual(['IP calls']);
  expect(reopened.activeName()).toBe('IP calls');
  expect(summarizeAnalysisStats(find([],reopened.active()))).toEqual({matched:0,netCount:0,scoredCount:0,groups:[]});

  const second=analyzerSample.text.replace('#876543210:','#876543211:');
  const ignored=analyzerSample.text.replace('#876543210:','#876543212:').replaceAll('As Kd','As Qd');
  const renewed=simulate(analyzerSample,{text:[analyzerSample.text,second,ignored].join('\n')});
  expect(renewed.hands).toHaveLength(3);
  const run=find(renewed.hands,reopened.apply('IP calls'));
  expect(run.map(h=>h.id)).toEqual(['876543210','876543211']);
  expect(summarizeAnalysisStats(run)).toMatchObject({
    matched:2,netCount:2,scoredCount:2,groups:[{name:'IP / SRP',hands:2,netCount:2,netBB:12,scoredCount:2}],
  });
  reopened.clearActive();
  expect(createAnalysisStats(()=>browser).active()).toBeNull();
  expect(createAnalysisStats(()=>browser).names()).toEqual(['IP calls']);
});

test('net and EV denominators differ and ungraded results do not contribute fake zero losses',()=>{
  const hands=[
    {id:1,analysis:{position:'IP',status:'graded',resultBB:0,loss:2}},
    {id:2,analysis:{position:'IP',status:'unsupported',resultBB:-4,loss:0}},
    {id:3,analysis:{position:'IP',status:'graded',loss:4}},
    {id:4,analysis:{position:'IP',status:'ungraded'}},
  ];
  const stats=summarizeAnalysisStats(hands);
  expect(stats).toEqual({matched:4,netCount:2,scoredCount:2,groups:[
    {name:'IP / 未知',hands:4,netCount:2,netBB:-4,scoredCount:2,lossBB:6},
  ]});
  expect(find(hands,{analysisResult:'zero'}).map(h=>h.id)).toEqual([1]);
  expect(find(hands,{analysisMin:'0'}).map(h=>h.id)).toEqual([1,3]);
  expect(find(hands,{analysisCards:'invalid'})).toEqual([]);
});

test('named profiles handle bad storage, overwrite by exact name and clear active without deleting',()=>{
  const browser=storage(), store=()=>browser, state=createAnalysisStats(store);
  expect(()=>state.save('  ',{})).toThrow();
  state.save('test',{analysisSearch:'#1'});
  state.save('test',{analysisAction:'fold',analysisMin:'1.00',analysisPosition:'INVALID'});
  expect(state.names()).toEqual(['test']);
  expect(createAnalysisStats(store).active()).toMatchObject({analysisAction:'fold',analysisMin:'1',analysisPosition:'all',analysisSearch:''});
  const blocked=createAnalysisStats(()=>({getItem:()=>null,setItem(){throw Error('blocked');}}));
  expect(()=>blocked.save('not written',{})).toThrow('blocked');
  expect(blocked.names()).toEqual([]);
});
