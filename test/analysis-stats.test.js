import {expect,test} from 'bun:test';
import {analyzeHistory,analyzerSample} from '../app/data/analyzer.js';
import {cards,cardText} from '../app/data/public/poker.js';
import {analysisGroupHands,analysisStatsMetrics,createAnalysisStats,matchAnalysisHands,summarizeAnalysisStats} from '../app/actions/analyze/public/analysis-stats.js';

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
  const source=await Bun.file(new URL('../app/actions/public/workbench.js',import.meta.url)).text();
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
  expect(clickPath).toMatch(/enterAnalysisStatsGroup\(v.key,v.name\)[\s\S]*page\('analyze','hands','stats-drilldown'\)[\s\S]*analysisGroupLabel/);
  expect(clickPath).not.toContain('analysisReview.setOnly');
  expect(clickPath).toContain('openGroup.dataset.analysisGroupKey=v.key');
});

test('choosing a saved Stats preset fills the exact name for updates without applying yet',async()=>{
  const source=await Bun.file(new URL('../app/actions/public/workbench.js',import.meta.url)).text();
  const start=source.indexOf("$('#analysisSavedFilter').onchange=");
  const end=source.indexOf("$('#analysisSaveFilter').onclick=",start);
  const fields={'#analysisSavedFilter':{value:'  exact 内部名 '},'#analysisFilterName':{value:'other'},
    '#analysisApplyFilter':{disabled:true},'#analysisRenameFilter':{disabled:true},'#analysisDeleteFilter':{disabled:true}};
  const helpers=source.slice(source.indexOf('function updateSavedAnalysisSelection'),source.indexOf('function closeSavedAnalysisEdit'));
  new Function('$','let analysisSavedEdit=null;'+helpers+source.slice(start,end))(selector=>fields[selector]);
  fields['#analysisSavedFilter'].onchange();
  expect(fields['#analysisFilterName'].value).toBe('  exact 内部名 ');
  expect(fields['#analysisApplyFilter'].disabled).toBe(false);
  expect(fields['#analysisRenameFilter'].disabled).toBe(false);
  expect(fields['#analysisDeleteFilter'].disabled).toBe(false);
  fields['#analysisSavedFilter'].value='';
  fields['#analysisSavedFilter'].onchange();
  expect(fields['#analysisFilterName'].value).toBe('  exact 内部名 ');
  expect(fields['#analysisApplyFilter'].disabled).toBe(true);
});

test('saved filters can be renamed without replacing conditions or overwriting other presets',()=>{
  const browser=storage(), state=createAnalysisStats(()=>browser);
  state.save('Older',{analysisAction:'call',analysisPosition:'IP'});
  state.save('Active',{analysisAction:'raise',analysisPosition:'OOP'});
  expect(()=>state.rename('Older',' Active ')).toThrow(/同名/);
  expect(state.rename('Older','Renamed older')).toBe('Renamed older');
  expect(state.activeName()).toBe('Active');
  expect(state.rename('Active',' Current ')).toBe('Current');
  expect(state.names()).toEqual(['Renamed older','Current']);
  const reopened=createAnalysisStats(()=>browser);
  expect(reopened.activeName()).toBe('Current');
  expect(reopened.active()).toMatchObject({analysisAction:'raise',analysisPosition:'OOP'});
  expect(reopened.apply('Renamed older')).toMatchObject({analysisAction:'call',analysisPosition:'IP'});
  expect(()=>reopened.apply('Older')).toThrow();
});

test('removing only the named preset frees capacity and clearing an active preset affects refresh, not live filters',()=>{
  const browser=storage(), state=createAnalysisStats(()=>browser);
  for(let i=0;i<30;i++)state.save('Preset '+i,{analysisPosition:'IP'});
  expect(()=>state.save('Extra',{})).toThrow(/30/);
  state.remove('Preset 0');
  expect(createAnalysisStats(()=>browser).activeName()).toBe('Preset 29');
  const runningFilters=state.apply('Preset 29');
  state.remove('Preset 29');
  expect(runningFilters.analysisPosition).toBe('IP');
  expect(createAnalysisStats(()=>browser).active()).toBeNull();
  expect(state.save('Extra',{})).toBe('Extra');
  expect(createAnalysisStats(()=>browser).names()).toHaveLength(29);
});

test('failed storage writes do not lose a preset or change the persisted active selection',()=>{
  const browser=storage();let blocked=false;
  const state=createAnalysisStats(()=>({
    getItem:browser.getItem,
    setItem(...args){if(blocked)throw Error('blocked');browser.setItem(...args);},
  }));
  state.save('Keep',{analysisAction:'bet'});blocked=true;
  expect(()=>state.rename('Keep','New')).toThrow('blocked');
  expect(()=>state.remove('Keep')).toThrow('blocked');
  expect(state.names()).toEqual(['Keep']);
  expect(state.activeName()).toBe('Keep');
  expect(createAnalysisStats(()=>browser).active()).toMatchObject({analysisAction:'bet'});
});

test('Analyze management handlers protect the exact preset across selector changes and failed validation',async()=>{
  const source=await Bun.file(new URL('../app/actions/public/workbench.js',import.meta.url)).text();
  const browser=storage(), presets=createAnalysisStats(()=>browser);
  presets.save('Earlier',{analysisAction:'check'});presets.save('Selected',{analysisAction:'raise'});
  const fields=new Map();let focus='',note='';
  const $=selector=>{
    if(!fields.has(selector))fields.set(selector,{
      hidden:false,value:'',disabled:false,
      focus:()=>{focus=selector;},select(){},
      replaceChildren(...children){this.firstChild=children[0];},
    });
    return fields.get(selector);
  };
  $('#analysisSavedFilter').value='Selected';
  $('#analysisFilterName').value='Selected';
  const funcs=source.slice(source.indexOf('function updateSavedAnalysisOptions'),source.indexOf('function invalidateSavedAnalysis'));
  const selection=source.slice(source.indexOf("$('#analysisSavedFilter').onchange="),source.indexOf("$('#analysisSaveFilter').onclick="));
  const actions=source.slice(source.indexOf("$('#analysisRenameFilter').onclick="),source.indexOf('function analysisNotice'));
  new Function('$','e','analysisSaved','status','let analysisSavedEdit=null;'+funcs+selection+actions)(
    $,(_tag,text)=>({text}),presets,(_selector,text)=>{note=text;});
  $('#analysisDeleteFilter').onclick();
  expect(focus).toBe('#analysisCancelFilter');
  expect(presets.names()).toEqual(['Earlier','Selected']);
  $('#analysisSavedFilter').value='Earlier';
  $('#analysisSavedFilter').onchange();
  expect($('#analysisManageFilter').hidden).toBe(true);
  $('#analysisConfirmFilter').onclick();
  expect(presets.names()).toEqual(['Earlier','Selected']);
  $('#analysisRenameFilter').onclick();
  $('#analysisRenameFilterName').value='Selected';
  $('#analysisConfirmFilter').onclick();
  expect(note).toContain('同名');
  expect($('#analysisManageFilter').hidden).toBe(false);
  $('#analysisRenameFilterName').value='Renamed';
  $('#analysisConfirmFilter').onclick();
  expect(presets.names()).toEqual(['Renamed','Selected']);
  expect(focus).toBe('#analysisSavedFilter');
  $('#analysisDeleteFilter').onclick();
  $('#analysisCancelFilter').onclick();
  expect($('#analysisManageFilter').hidden).toBe(true);
  expect(focus).toBe('#analysisDeleteFilter');
  $('#analysisDeleteFilter').onclick();
  $('#analysisConfirmFilter').onclick();
  expect(presets.names()).toEqual(['Selected']);
  expect($('#analysisSavedFilter').value).toBe('Selected');
  expect(note).toContain('当前筛选条件和牌谱不变');
});

test('a Stats group temporarily uses its own cursor and shows all members without changing the Hands review queue',async()=>{
  const source=await Bun.file(new URL('../app/actions/public/workbench.js',import.meta.url)).text();
  const helpers=source.slice(source.indexOf('function enterAnalysisStatsGroup('),source.indexOf('function returnToAnalysisStats('));
  const analysis={active:'marked-hand',group:null};
  const {enterAnalysisStatsGroup,leaveAnalysisStatsGroup}=new Function('analysis',helpers+'return {enterAnalysisStatsGroup,leaveAnalysisStatsGroup};')(analysis);
  const {createAnalysisReviewQueue}=await import('../app/actions/analyze/public/analysis-stats.js');
  const review=createAnalysisReviewQueue(), hands=[{id:'marked-hand'},{id:'unmarked-hand'},{id:'another-hand'}];
  review.toggle(hands[0].id);review.setOnly(true);
  const listed=source.match(/const review=analysis.tab==='hands'\?([^;]+):null;/)[1];
  const select=new Function('analysisReview','cohort','scopedHands','activeGroup','return '+listed);
  expect(select(review,hands,false,null).hands).toEqual([hands[0]]);
  enterAnalysisStatsGroup('ip-srp','IP · SRP');
  expect(analysis.active).toBeNull();
  expect(select(review,hands.slice(0,2),false,analysis.group).hands).toEqual(hands.slice(0,2));
  expect(review.only()).toBe(true);
  analysis.active=hands[1].id;
  review.toggle(hands[1].id);
  leaveAnalysisStatsGroup();
  expect(analysis).toEqual({active:'marked-hand',group:null});
  expect(select(review,hands,false,null).hands).toEqual(hands.slice(0,2));
  expect(source).toContain("if(!(view==='analyze'&&sub==='hands'&&source==='stats-drilldown'))leaveAnalysisStatsGroup();");
});

test('unknown settlement can be saved and round-tripped in share links without private data', async()=>{
  const {sharedAnalysisFilters,readSharedAnalysisFilters,describeAnalysisFilters}=await import('../app/actions/analyze/public/analysis-stats.js');
  const browser=storage(),filter={analysisResult:'unknown',analysisSearch:'#876543210',analysisPosition:'OOP'};
  createAnalysisStats(()=>browser).save('Needs settlement review',filter);
  expect(createAnalysisStats(()=>browser).active()).toMatchObject(filter);
  const link=sharedAnalysisFilters(filter);
  expect(link.toString()).not.toContain('876543210');
  expect(readSharedAnalysisFilters(link)).toMatchObject({analysisSearch:'',analysisPosition:'OOP',analysisResult:'unknown'});
  expect(describeAnalysisFilters({analysisResult:'unknown'})).toEqual([{field:'analysisResult',label:'实际盈亏：结算未知'}]);
});
