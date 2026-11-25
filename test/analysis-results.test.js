import {expect,test} from 'bun:test';
import {matchAnalysisHands,summarizeAnalysisResults,analysisResultsAvailability,analysisActualResultRows,analysisActualResultSeries,analysisResultCoverage,analysisResultPage,analysisImportDestination} from '../app/actions/analyze/public/analysis-stats.js';
import {analyzeHistory,analyzerSample} from '../app/data/analyzer.js';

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

test('coverage is per hand and per decision, not inflated by two decisions from one hand',()=>{
  const summary=summarizeAnalysisResults(matchAnalysisHands(hands,{analysisPosition:'IP'}));
  expect(analysisResultCoverage(summary)).toEqual({matched:4,settledHands:3,scoredHands:2,scoredDecisions:3});
});

test('real parsed hands retain source order and the verified subtotal skips an unknown settlement',()=>{
  const sample=analyzerSample.text;
  const unknown=sample.replace('#876543210','#876543211').replace('Total pot $12','Total pot $13');
  const loss=sample.replace('#876543210','#876543212').replaceAll('As Kd','Qs Js')
    .replace('Hero collected $12','Villain collected $12')
    .replace('showed [Qs Js] and won ($12)','showed [Qs Js] and lost')
    .replace('showed [Ah Qc] and lost','showed [Ah Qc] and won ($12)')
    .replace('2025/02/08','2025/01/01');
  const {hands:parsed}=analyzeHistory({...analyzerSample,text:[sample,unknown,loss].join('\n'),oop:'AhQc',ip:'AsKd,QsJs'});
  const actual=analysisActualResultRows(parsed);
  expect(actual.map(r=>[String(r.id),r.value,r.verifiedSubtotal])).toEqual([
    ['876543210',6,6],['876543211',null,null],['876543212',-6,0],
  ]);
  expect(actual.map(r=>r.recordedAt.date)).toEqual(['2025/02/08','2025/02/08','2025/01/01']);
  expect(summarizeAnalysisResults(parsed).netBB).toBe(0);
  expect(analysisResultCoverage(summarizeAnalysisResults(parsed))).toEqual({matched:3,settledHands:2,scoredHands:2,scoredDecisions:2});
  expect(analysisActualResultRows(matchAnalysisHands(parsed,{analysisSearch:'#876543212'})))
    .toMatchObject([{index:1,verifiedSubtotal:-6}]);
});

test('no arbitrary cap, and the second page keeps the subtotal from the entire selected prefix',()=>{
  const parsed=Array.from({length:1050},(_,i)=>({id:i,analysis:{resultBB:i===24?null:1}}));
  const page=analysisResultPage(parsed.length,2);
  expect(page).toEqual({page:2,pages:42,start:25,end:50});
  expect(analysisActualResultRows(parsed).slice(page.start,page.end)[0]).toMatchObject({index:26,verifiedSubtotal:25});
  expect(analysisResultPage(parsed.length,1000)).toEqual({page:42,pages:42,start:1025,end:1050});
  expect(analysisResultPage(0,2)).toEqual({page:1,pages:1,start:0,end:0});
});


test('actual chart keeps import indices and breaks at unknown values, independent of grading status',()=>{
  const rows=analysisActualResultRows(hands);
  const {points,plot}=analysisActualResultSeries(rows);
  expect(points).toEqual([{index:1,subtotal:5},{index:2,subtotal:5},{index:5,subtotal:0}]);
  expect(plot).toEqual({low:0,high:5,zeroY:150,segments:[[[80,42],[220,42]],[[640,150]]]});
  expect(analysisActualResultSeries(analysisActualResultRows([hands[2],hands[1]]))).toEqual({
    points:[{index:2,subtotal:0}],plot:null,
  });
});

test('chart has a stable zero baseline for flat, negative, and mixed signed totals',()=>{
  const graph=values=>analysisActualResultSeries(analysisActualResultRows(values.map(resultBB=>({analysis:{resultBB}})))).plot;
  expect(graph([0,0]).segments).toEqual([[[80,96],[640,96]]]);
  expect(graph([-1,-2])).toMatchObject({low:-3,high:0,zeroY:42});
  expect(graph([2,-4])).toMatchObject({low:-2,high:2,zeroY:96});
});

test('only Analyze actual mode mounts the chart linked to the explanation and existing table',async()=>{
  const js=await Bun.file(new URL('../app/actions/public/workbench.js',import.meta.url)).text();
  expect(js).toContain("...(actual&&samples?[renderActualResultChart(actualRows,row=>openResultHand(row,'analysisActualPointReplay'))]:[]),details");
  expect(js).toContain("'aria-describedby':'analysisActualChartNote analysisActualChartTotal'");
  expect(js).toContain("details.setAttribute('aria-describedby','analysisActualChartNote')");
  expect(js).toContain('至少需要 2 手已核实结算');
});

test('Results model decisions map to a real occurrence before loss sorting, and omit unverifiable steps',()=>{
  const h={id:'ordered',hero:'Hero',
    actions:[{player:'Hero',street:'river',type:'check'},{player:'Other',street:'river',type:'bet'},
      {player:'Hero',street:'river',type:'call'}],
    analysis:{status:'graded',decisions:[{street:'river',action:'check',loss:0},{street:'river',action:'call',loss:3}]}};
  const ambiguous={...h,id:'ambiguous',analysis:{status:'graded',decisions:[{street:'river',action:'call',loss:2}]}};
  const rows=summarizeAnalysisResults([h,ambiguous]).decisions;
  expect(rows.map(r=>[r.id,r.action,r.step])).toEqual([
    ['ordered','call',2],['ambiguous','call',undefined],['ordered','check',0],
  ]);
  expect(rows[1]).not.toHaveProperty('step');
  const real=analyzeHistory({...analyzerSample,oop:'AhQc',ip:'AsKd'});
  expect(summarizeAnalysisResults(real.hands).decisions[0]).toMatchObject({action:'call',step:9});
});

test('Results review scopes to the selected hand and returns to the original row only within the same filter and batch',async()=>{
  const js=await Bun.file(new URL('../app/actions/public/workbench.js',import.meta.url)).text();
  expect(js).toContain("singleHandJump?matched.filter(h=>h.id===singleHandJump.handId)");
  expect(js).toContain("analysis.resultJump?.batch===analysis.data");
  expect(js).toContain("leaveAnalysisStatsGroup();analysis.data=data;analysis.resultJump=null;");
  expect(js).toContain("const rowId='analysisResultRow-'+resultMode+'-'+index");
  expect(js).toContain("if(exact)analysisReplaySteps.set(source,row.step)");
  expect(js).toContain("if(sameScope)resultPages[resultMode]=resultJump.page");
  expect(js).toContain("((sameScope?$('#'+resultJump.rowId):null)??$('#analysisResultMode-'+resultMode))?.focus()");
});


test('direct Analyze summary entries keep their screen after a successful import',async()=>{
  for(const tab of ['results','reports','stats'])expect(analysisImportDestination(tab)).toEqual({tab,focus:'#analyzeTitle'});
  for(const tab of ['uploads','hands',undefined])expect(analysisImportDestination(tab)).toEqual({tab:'hands',focus:'#analysisHandsCount'});
  const js=await Bun.file(new URL('../app/actions/public/workbench.js',import.meta.url)).text();
  expect(js).toContain('const destination=analysisImportDestination(analysis.tab);');
  expect(js).toContain("page('analyze',destination.tab);");
  expect(js).toContain("if(wasOpen||destination.tab!=='hands')$(destination.focus)?.focus();");
  expect(js).toContain("if(destination.tab!=='results')resultMode='actual';");
});

test('Results replay aligns browser history with the actual view and does not store hand data in browser history',async()=>{
  const js=await Bun.file(new URL('../app/actions/public/workbench.js',import.meta.url)).text();
  const block=js.slice(js.indexOf("  if(source==='legacy-hash')history.replaceState"),js.indexOf('  document.title='));
  const restoreStart=js.indexOf("    if(analysis.tab==='hands'&&source==='popstate')");
  const restore=js.slice(restoreStart,js.indexOf("    if(analysis.tab!=='hands'||source!=='upload-drilldown')",restoreStart));
  const runRoute=Function('source','route','history','location','analysis',block);
  const runRestore=Function('source','history','analysis','analysisResultReplayHistory','analysisReplaySteps','readAnalysisFilters',restore);
  const hand={id:'synthetic'},batch={hands:[hand]},entry={handId:hand.id,batch,filterKey:'{}',step:9,exact:true,historyMarker:'opaque'};
  const analysis={tab:'hands',data:batch,resultJump:entry};
  const history={pushState(state,title,route){this.state=state;this.route=route;}};
  runRoute('result-drilldown','/analyze/hands',history,{pathname:'/analyze/results'},analysis);
  expect(history).toMatchObject({route:'/analyze/hands',state:{analysisResultReplay:'opaque'}});
  expect(Object.keys(history.state)).toEqual(['analysisResultReplay']);
  const replaySteps=new WeakMap(),entries=new Map([['opaque',entry]]);
  analysis.resultJump=null;
  runRestore('popstate',history,analysis,entries,replaySteps,()=>({}));
  expect(analysis.resultJump).toBe(entry);
  expect(analysis.active).toBe(hand.id);
  expect(replaySteps.get(hand)).toBe(9);
  runRestore('popstate',history,analysis,entries,replaySteps,()=>({changed:true}));
  expect(analysis.resultJump).toBeNull();
  analysis.data={hands:[{id:hand.id}]};
  runRestore('popstate',history,analysis,entries,replaySteps,()=>({}));
  expect(analysis.resultJump).toBeNull();
});

test('chart point replay is limited to verified indices and shares the exact Results return path',async()=>{
  const js=await Bun.file(new URL('../app/actions/public/workbench.js',import.meta.url)).text();
  expect(js).toContain('const coordinates=segments.flat()');
  expect(js).toContain('const options=points.map(({index},i)=>');
  expect(js).toContain('if(point)openHand(rows[point.index-1]);');
  expect(js).toContain('resultActualPoint=point.index');
  expect(js).toContain('points.findIndex(x=>x.index===resultActualPoint)');
  expect(js).toContain("resultFilterKey=filterKey;resultActualPoint=null");
  expect(js).toContain("row=>openResultHand(row,'analysisActualPointReplay')");
  expect(js).toContain("((sameScope?$('#'+resultJump.rowId):null)??$('#analysisResultMode-'+resultMode))?.focus()");
  const {points,plot}=analysisActualResultSeries(analysisActualResultRows(hands));
  expect(points.map(p=>p.index)).toEqual([1,2,5]);
  expect(plot.segments.flat()).toHaveLength(points.length);
});

test('selecting a verified chart point displays that hand and replay callback receives the exact source row',async()=>{
  const js=await Bun.file(new URL('../app/actions/public/workbench.js',import.meta.url)).text();
  const snip=js.slice(js.indexOf('function renderActualResultChart('),js.indexOf('function renderAnalysis(){'));
  const node=(tag,text='',cls)=>({tag,textContent:text,cls,children:[],attrs:{},append(...items){this.children.push(...items)},setAttribute(k,v){this.attrs[k]=v}});
  const flex=(cls,...items)=>{const view=node('div','',cls);view.append(...items);return view;};
  const btn=(label,onclick)=>({...node('button',label),onclick});
  const document={createElementNS:(_ns,tag)=>node(tag)};
  const render=Function('analysisActualResultSeries','document','e','flex','btn','bb',
    `let resultActualPoint=null; ${snip}; return renderActualResultChart`)(analysisActualResultSeries,document,node,flex,btn,n=>n+' BB');
  const rows=analysisActualResultRows(hands),replayed=[];
  const chart=render(rows,row=>replayed.push(row));
  const [label,select,open]=chart.children[4].children;
  expect(label.htmlFor).toBe(select.id);
  expect(select.children.map(x=>x.textContent)).toEqual(['第 1 手 · #actual-only','第 2 手 · #zero-both','第 5 手 · #down']);
  expect(chart.children[5].textContent).toBe('第 5 手 · 本手 -5 BB · 累计 0 BB');
  select.value='1';select.onchange();open.onclick();
  expect(chart.children[5].textContent).toBe('第 2 手 · 本手 0 BB · 累计 5 BB');
  expect(chart.children[3].children.at(-1).attrs.cx).toBe('220');
  expect(replayed).toEqual([rows[1]]);
  expect(render(rows,()=>{}).children[4].children[1].value).toBe('1');
});

test('unknown settlement is filterable, cannot turn into zero, and leaves each unknown hand reviewable',async()=>{
  const unknown=matchAnalysisHands([...hands,{id:'non-finite',analysis:{resultBB:Infinity}}],{analysisResult:'unknown'});
  expect(unknown.map(h=>h.id)).toEqual(['na','models-only','non-finite']);
  expect(matchAnalysisHands(hands,{analysisResult:'zero'}).map(h=>h.id)).toEqual(['zero-both']);
  const summary=summarizeAnalysisResults(unknown);
  expect(summary.netBB).toBeNull();
  expect(summary.decisions).toHaveLength(2);
  expect(analysisActualResultRows(unknown).map(row=>[row.id,row.value,row.verifiedSubtotal]))
    .toEqual([['na',null,null],['models-only',null,null],['non-finite',null,null]]);
  const source=await Bun.file(new URL('../app/actions/public/workbench.js',import.meta.url)).text();
  expect(source).toContain("state==='not-covered'&&!actual");
  expect(source).toContain("actual&&!samples)view.append(e('h3','没有可核实的净额样本')");
  expect(source).toContain("x.index,openHand(x,start+i)");
  expect(source).toContain("actual&&samples?[renderActualResultChart");
});
