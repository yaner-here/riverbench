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

test('segmented report radios keep state in both controls and choose a genuine street view',async()=>{
  const {renderAnalysisReportControls,selectAnalysisReportControl}=await import('../app/client/analyze/analysis-stats.js');
  const old=globalThis.document;
  const calls=[];
  try{
    globalThis.document={createElement(tag){
      return {tag,children:[],append(...xs){this.children.push(...xs);}};
    }};
    const initial={layout:'general',street:'preflop'};
    const controls=renderAnalysisReportControls(initial,(...args)=>calls.push(args));
    const [views,streets]=controls.children;
    expect(views.children[0].textContent).toBe('视图');
    expect(streets.children[0].textContent).toBe('街道');
    const radios=group=>group.children[1].children.map(label=>label.children[0]);
    expect(radios(views).map(x=>[x.type,x.name,x.checked])).toEqual(Array.from({length:3},(_,i)=>['radio','analysis-report-layout',i===0]));
    expect(radios(streets).map(x=>x.checked)).toEqual([true,false,false,false]);
    const river=radios(streets).at(-1);
    river.checked=true;river.onchange();
    expect(calls).toEqual([['street','river','analysis-report-street-river']]);
    const next=selectAnalysisReportControl(initial,...calls[0]);
    expect(next).toEqual({layout:'overview',street:'river'});
    expect(selectAnalysisReportControl(next,'layout','detail')).toEqual({layout:'detail',street:'river'});
    expect(selectAnalysisReportControl(next,'deviation','higher')).toBe(next);
  }finally{
    if(old===undefined)delete globalThis.document;
    else globalThis.document=old;
  }
});

test('positive report decisions retain the exact recorded occurrence, even after sorting by loss',()=>{
  const hand={id:'r',hero:'Hero',actions:[
    {street:'preflop',player:'Hero',type:'raise'},
    {street:'turn',player:'Other',type:'bet'},
    {street:'turn',player:'Hero',type:'call'},
    {street:'river',player:'Other',type:'check'},
    {street:'river',player:'Hero',type:'call'},
    {street:'river',player:'Hero',type:'show'},
    {street:'river',player:'Hero',type:'call'},
  ],analysis:{status:'graded',decisions:[
    {street:'turn',action:'call',loss:.5},
    {street:'river',action:'call',loss:.2},
    {street:'river',action:'call',loss:.8},
  ]}};
  expect(summarizeAnalysisGtoReport([hand]).mistakes.map(x=>x.step)).toEqual([6,2,4]);
  const ambiguous={...hand,analysis:{...hand.analysis,decisions:hand.analysis.decisions.slice(0,2)}};
  expect(summarizeAnalysisGtoReport([ambiguous]).mistakes.map(x=>x.step)).toEqual([2,undefined]);
});

test('synthetic bad call drills into the recorded hero call, not the preceding bet or the showdown',async()=>{
  const {analyzeHistory,analyzerSample}=await import('../src/analyzer.js');
  const text=analyzerSample.text.replaceAll('As Kd','Qs Js').replace('Hero collected $12','Villain collected $12')
    .replace('showed [Qs Js] and won ($12)','showed [Qs Js] and lost').replace('showed [Ah Qc] and lost','showed [Ah Qc] and won ($12)');
  const [hand]=analyzeHistory({...analyzerSample,text,oop:'AhQc',ip:'QsJs',iterations:80}).hands;
  const [loss]=summarizeAnalysisGtoReport([hand]).mistakes;
  expect(loss).toMatchObject({action:'call',street:'river',loss:3,step:9});
  expect(hand.actions[loss.step]).toMatchObject({player:'Hero',street:'river',type:'call'});
  const {createAnalysisReviewQueue}=await import('../app/client/analyze/analysis-stats.js');
  const queue=createAnalysisReviewQueue();queue.setOnly(true);
  expect(queue.select([hand],false)).toMatchObject({hands:[hand],only:false});
  expect(queue.select([hand])).toMatchObject({hands:[],only:true});
});
