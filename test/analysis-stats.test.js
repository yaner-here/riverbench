import {expect,test} from 'bun:test';
import {analyzeHistory,analyzerSample} from '../src/analyzer.js';
import {cards,cardText} from '../src/poker.js';
import {analysisGroupHands,analysisStatsMetrics,createAnalysisStats,matchAnalysisHands,summarizeAnalysisStats} from '../app/client/analyze/analysis-stats.js';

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
  expect(firstResult[0].analysis.decisions).toMatchObject([{street:'river',action:'call',loss:0}]);
  expect(summarizeAnalysisStats(firstResult,'call').riverDecision).toEqual({count:1,lossBB:0});
  saved.save(' IP calls ',{analysisPosition:'IP',analysisAction:'call',analysisCards:'AsKd',hands:first.hands});
  expect(browser.values()[0]).not.toContain('876543210');
  expect(browser.values()[0]).not.toContain('Workbench Demo');
  const reopened=createAnalysisStats(()=>browser);
  expect(reopened.names()).toEqual(['IP calls']);
  expect(reopened.activeName()).toBe('IP calls');
  expect(summarizeAnalysisStats(find([],reopened.active()))).toEqual({matched:0,netCount:0,netBB:0,scoredCount:0,wholeLossBB:0,riverDecision:null,groups:[]});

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
  expect(stats).toEqual({matched:4,netCount:2,netBB:-4,scoredCount:2,wholeLossBB:6,riverDecision:null,groups:[
    {key:JSON.stringify(['IP',null]),name:'IP / 未知',hands:4,netCount:2,netBB:-4,scoredCount:2,lossBB:6},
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

test('saved river action keeps its hand cohort but reports only scored matching hero river decisions',()=>{
  const heroCall=['call'];
  const hands=[
    {id:'A',analysis:{status:'graded',resultBB:12,loss:4,streetActions:{river:heroCall},
      decisions:[{street:'turn',action:'call',loss:4},{street:'river',action:'call',loss:0}]}},
    {id:'B',analysis:{status:'graded',resultBB:-4,loss:2,streetActions:{river:['check','call','call']},
      decisions:[{street:'river',action:'check',loss:0},{street:'river',action:'call',loss:2},{street:'river',action:'call'}]}},
    {id:'C',analysis:{status:'ungraded',streetActions:{river:heroCall}}},
    {id:'D',actions:[{street:'river',type:'call',player:'Villain'}],hero:'Hero',
      analysis:{status:'graded',resultBB:99,loss:19,streetActions:{river:['bet']},decisions:[{street:'river',action:'bet',loss:19}]}},
  ];
  const browser=storage();
  createAnalysisStats(()=>browser).save('River calls',{analysisAction:'call'});
  const reopened=createAnalysisStats(()=>browser);
  const run=filters=>summarizeAnalysisStats(find(hands,filters),filters?.analysisAction);
  const active=reopened.active();
  expect(find(hands,active).map(h=>h.id)).toEqual(['A','B','C']);
  expect(run(active)).toMatchObject({matched:3,netCount:2,netBB:8,scoredCount:2,wholeLossBB:6,
    riverDecision:{count:2,lossBB:2}});
  expect(run({...active,analysisMin:'3'})).toMatchObject({matched:1,wholeLossBB:4,riverDecision:{count:1,lossBB:0}});
  expect(run({...active,analysisStatus:'ungraded'})).toMatchObject({matched:1,scoredCount:0,riverDecision:{count:0,lossBB:0}});
  reopened.clearActive();
  expect(run(reopened.active())).toMatchObject({matched:4,riverDecision:null});
  expect(run(reopened.apply('River calls'))).toEqual(run(active));
});

test('Stats drilldown uses an exact bucket only within the saved Hands cohort',()=>{
  const h=(id,position,potType,action='call')=>({id,analysis:{position,potType,streetActions:{river:[action]}}});
  const hands=[
    h('both-known','IP','SRP'),h('pot-missing','IP',undefined),h('pot-null','IP',null),
    h('pos-missing',null,'SRP'),h('both-missing',undefined,null),
    h('different-pos','OOP',undefined),h('filtered-out','IP',undefined,'fold'),
  ];
  const browser=storage(), saved=createAnalysisStats(()=>browser);
  saved.save('River callers',{analysisAction:'call'});
  const persisted=browser.values()[0];
  const match=find(hands,saved.active());
  const stats=summarizeAnalysisStats(match,'call');
  expect(stats.matched).toBe(6);
  const drill=(name,ids)=>{
    const group=stats.groups.find(g=>g.name===name);
    expect(group.hands).toBe(ids.length);
    expect(analysisGroupHands(match,group.key).map(h=>h.id)).toEqual(ids);
  };
  drill('IP / SRP',['both-known']);
  drill('IP / 未知',['pot-missing','pot-null']);
  drill('未知 / SRP',['pos-missing']);
  drill('未知 / 未知',['both-missing']);
  drill('OOP / 未知',['different-pos']);
  expect(browser.values()[0]).toBe(persisted);
  expect(saved.activeName()).toBe('River callers');
  expect(find(hands,saved.active())).toEqual(match);
});

test('Stats cards preserve actual zero and missing model output after filtering',()=>{
  const data=[
    {id:'empty-net',analysis:{status:'graded',position:'IP',loss:2}},
    {id:'zero-net',analysis:{status:'ungraded',position:'OOP',resultBB:0}},
  ];
  const filtered=find(data,{analysisPosition:'OOP'});
  expect(analysisStatsMetrics(summarizeAnalysisStats(filtered),data.length,v=>v.toFixed(3)+' BB')).toEqual([
    ['已匹配手牌','1','当前批次共 2 手'],
    ['可核实实际净额','0.000 BB','1 手可核实结算'],
    ['整手模型 EV 总损失','—','0 手有整手评分'],
  ]);
});

test('explicit Stats drill-down return restores the exact bucket button; missing bucket focuses heading',async()=>{
  const source=await Bun.file(new URL('../public/app.js',import.meta.url)).text();
  const slice=source.slice(source.indexOf('function returnToAnalysisStats('),source.indexOf('function renderAnalysis()'));
  const names=['heading','similar','unknown','exact'];
  const focused=[],routes=[];
  const make=(n,k)=>({dataset:{analysisGroupKey:k},focus:()=>focused.push(n)});
  const keys=[JSON.stringify(['IP','SRP 3']),JSON.stringify(['IP',null]),JSON.stringify(['IP','SRP'])];
  const [similar,unknown,exact]=keys.map((key,i)=>make(names[i+1],key));
  let buttons=[];
  const heading=make(names[0],null);
  const page=(section,tab)=>{routes.push([section,tab]);buttons=[similar,unknown,exact];};
  const back=new Function('page','$$','$',slice+'return returnToAnalysisStats;')(page,()=>buttons,()=>heading);
  back(keys[2]);back(keys[1]);back(JSON.stringify([null,null]));
  expect(routes).toEqual(Array(3).fill(['analyze','stats']));
  expect(focused).toEqual(['exact','unknown','heading']);
  const clickPath=source.slice(source.indexOf('const openGroup=btn(v.name'),source.indexOf('return [openGroup,v.hands'));
  expect(clickPath).toMatch(/analysisReview\.setOnly\(false\)[\s\S]*page\('analyze','hands'\)[\s\S]*analysisGroupLabel/);
  expect(clickPath).toContain('openGroup.dataset.analysisGroupKey=v.key');
});

test('choosing a saved Stats preset fills the exact name for updates without applying yet',async()=>{
  const source=await Bun.file(new URL('../public/app.js',import.meta.url)).text();
  const start=source.indexOf("$('#analysisSavedFilter').onchange=");
  const end=source.indexOf("$('#analysisSaveFilter').onclick=",start);
  const fields={'#analysisSavedFilter':{value:'  exact 内部名 '},'#analysisFilterName':{value:'other'},'#analysisApplyFilter':{disabled:true}};
  new Function('$',source.slice(start,end))(selector=>fields[selector]);
  fields['#analysisSavedFilter'].onchange();
  expect(fields['#analysisFilterName'].value).toBe('  exact 内部名 ');
  expect(fields['#analysisApplyFilter'].disabled).toBe(false);
  fields['#analysisSavedFilter'].value='';
  fields['#analysisSavedFilter'].onchange();
  expect(fields['#analysisFilterName'].value).toBe('  exact 内部名 ');
  expect(fields['#analysisApplyFilter'].disabled).toBe(true);
});
