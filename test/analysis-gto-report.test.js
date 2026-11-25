import {expect,test} from 'bun:test';
import {createAnalysisReportDecisionList,summarizeAnalysisGtoReport} from '../app/client/analyze/analysis-stats.js';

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


test('loss decisions after the old cap remain accessible with stable occurrence IDs in either order',()=>{
  const errors=Array.from({length:126},(_,i)=>({id:'hand-'+Math.floor(i/2),step:i%2,loss:126-i}));
  errors[1].loss=errors[0].loss;
  const batch={}, list=createAnalysisReportDecisionList();
  const scope=list.sync(batch,'all','river');
  let view=list.view(errors);
  expect(view).toMatchObject({total:126,pages:6,page:1,start:0,end:25,order:'descending',scope});
  expect(view.rows.slice(0,2).map(x=>x.index)).toEqual([0,1]);
  list.go(6);
  view=list.view(errors);
  expect(view.rows).toEqual([{decision:errors[125],index:125}]);
  expect(list.sync(batch,'all','river')).toBe(scope);
  expect(list.view(errors).page).toBe(6);
  list.sort('ascending');
  expect(list.view(errors).rows[0]).toEqual({decision:errors[125],index:125});
  list.go(6);
  expect(list.view(errors).rows).toEqual([{decision:errors[1],index:1}]);
  expect(list.view(errors.slice(0,1)).page).toBe(1);
  expect(errors[125].loss).toBe(1);
});

test('report page scope resets only for a changed filter, street, or imported batch',()=>{
  const list=createAnalysisReportDecisionList(), batch={}, errors=Array.from({length:52},(_,i)=>({loss:i+1}));
  const start=list.sync(batch,'default','river');
  list.go(3);
  expect(list.view(errors).page).toBe(3);
  expect(list.sync(batch,'default','river')).toBe(start);
  expect(list.view(errors).page).toBe(3);
  const filter=list.sync(batch,'only raises','river');
  expect(filter).not.toBe(start);
  expect(list.view(errors).page).toBe(1);
  list.go(2);
  const street=list.sync(batch,'only raises','turn');
  expect(street).not.toBe(filter);
  expect(list.view(errors).page).toBe(1);
  list.go(2);
  expect(list.sync({},'only raises','turn')).not.toBe(street);
  expect(list.view([])).toMatchObject({rows:[],page:1,pages:0,total:0});
});

test('the report view uses original decision row identity and exact replay scope',async()=>{
  const view=await Bun.file(new URL('../public/app.js',import.meta.url)).text();
  expect(view).toContain('reportDecisions.view(errors)');
  expect(view).not.toContain('errors.slice(0,100)');
  expect(view).toContain('rowId,scope:list.scope');
  expect(view).toContain('analysisReplaySteps.set(source,x.step)');
  expect(view).toContain("sameScope?$('#'+reportJump.rowId):null");
});


test('eligibility distinguishes a verified score match from a reconstructable Study origin',async()=>{
  const {analysisStudyHandoff}=await import('../app/client/analyze/analysis-stats.js');
  const {analyzeHistory,analyzerSample}=await import('../src/analyzer.js');
  const [h]=analyzeHistory({...analyzerSample,oop:'AhQc',ip:'AsKd'}).hands;
  expect(analysisStudyHandoff(h,9,h.actions[9])).toMatchObject({kind:'no-model-snapshot'});
  expect(analysisStudyHandoff(h,8,h.actions[8])).toMatchObject({kind:'not-hero'});
  const heroFlop=h.actions.findIndex(x=>x.player===h.hero&&x.street==='flop');
  expect(analysisStudyHandoff(h,heroFlop,h.actions[heroFlop])).toMatchObject({kind:'no-exact-step'});
  expect(analysisStudyHandoff({...h,analysis:{status:'ungraded'}},9,h.actions[9])).toMatchObject({kind:'ungraded'});
  expect(analysisStudyHandoff({...h,analysis:{...h.analysis,model:'turn-river'}},9,h.actions[9])).toMatchObject({kind:'joint'});
  const js=await Bun.file('public/app.js').text();
  expect(js).toContain('analysisStudyHandoff(hand,step,action,scoredSteps,currentAnalysisRiverSnapshot)');
  expect(js).toContain("handoffStatus.setAttribute('role','status')");
});


test('exact river replay exposes only its accepted request inputs and actual solved size',async()=>{
  const {analysisStudyHandoff,analysisRiverRequestSnapshot}=await import('../app/client/analyze/analysis-stats.js');
  const {analyzeHistory,analyzerSample}=await import('../src/analyzer.js');
  const request={...analyzerSample,model:'river',oop:' AhQc ',ip:'AsKd',iterations:1200,bet:6,example:true};
  const snapshot=analysisRiverRequestSnapshot(request);
  const [hand]=analyzeHistory(request).hands;
  request.oop='22';
  expect(snapshot).toEqual({oop:'AhQc',ip:'AsKd',iterations:1200,example:true});
  expect(Object.isFrozen(snapshot)).toBe(true);
  expect(analysisStudyHandoff(hand,9,hand.actions[9],undefined,snapshot)).toMatchObject({
    kind:'river-basis',basis:{oop:'AhQc',ip:'AsKd',bet:3,betSource:'recorded',pot:6,stack:97,
      board:hand.board.join(' '),node:'ipFacingBet',iterations:1200,example:true}
  });
  for(const index of [8,10])expect(analysisStudyHandoff(hand,index,hand.actions[index],undefined,snapshot).basis).toBeUndefined();
  expect(analysisRiverRequestSnapshot({...request,model:'turn-river'})).toBeNull();
  expect(analysisRiverRequestSnapshot({...request,iterations:undefined})).toBeNull();
  expect(analysisStudyHandoff({...hand,analysis:{...hand.analysis,model:'turn-river'}},9,hand.actions[9],undefined,snapshot).basis).toBeUndefined();
  const js=await Bun.file('public/app.js').text();
  expect(js).toContain('requestAnalysis(sample.text,true)');
  expect(js).toContain('analysisRequests.run(()=>requestAnalysis(input.text),installAnalysisResponse');
  expect(js).toContain('data:annotateParse(parseHistory(input.text)),fingerprint:await fingerprintAnalysisInput(input.text)');
  expect(js).toContain('basisPanel.hidden=true;basisPanel.open=false;basisPanel.replaceChildren()');
});


test('single-combo study uses the exact scored hero step without consulting shown opponent cards or old batches',async()=>{
  const {analysisStudyHandoff,analysisRiverRequestSnapshot}=await import('../app/client/analyze/analysis-stats.js');
  const {analyzeHistory,analyzerSample}=await import('../src/analyzer.js');
  const base=analyzerSample.text.replace('876543210','995800001')
    .replaceAll('7c 4h 2s Jd Ac','2h 7h Kc 9s Td')
    .replaceAll('7c 4h 2s Jd','2h 7h Kc 9s').replaceAll('7c 4h 2s','2h 7h Kc')
    .replace('[Jd]','[9s]').replace('[Ac]','[Td]')
    .replaceAll('As Kd','Ah Qh').replaceAll('Ah Qc','Kd Jc')
    .replace('Hero collected','Villain collected').replace('and won ($12)','and lost').replace('[Kd Jc] and lost','[Kd Jc] and won ($12)');
  const make=(text,oop)=>{const request={text,model:'river',oop,ip:'AhQh',iterations:1200};
    const [h]=analyzeHistory(request).hands;
    const resolve=(index)=>analysisStudyHandoff(h,index,h.actions[index],undefined,analysisRiverRequestSnapshot(request));
    expect(resolve(8).comboStudy).toBeUndefined();
    expect(resolve(10).comboStudy).toBeUndefined();
    return resolve(9);
  };
  const a=make(base,'KdJc');
  // Reveal different cards in the transcript without changing the declared solver range.
  const b=base.replaceAll('Kd Jc','8c 5d').replace('Villain collected','Hero collected')
    .replace('[Ah Qh] and lost','[Ah Qh] and won ($12)').replace('[8c 5d] and won ($12)','[8c 5d] and lost');
  expect(make(b,'KdJc')).toEqual(a);
  expect(a).toMatchObject({basis:{oop:'KdJc',bet:3},comboStudy:{step:10,hole:['Ah','Qh'],action:'call',ev:-6,bestEv:-3,loss:3}});
  expect(make(b,'8c5d')).toMatchObject({basis:{oop:'8c5d',bet:3},comboStudy:{ev:6,bestEv:6,loss:0}});
  const c=base.replace('bets $3','bets $6').replace('Hero: calls $3','Hero: calls $6').replaceAll('$12','$18');
  expect(make(c,'KdJc')).toMatchObject({basis:{oop:'KdJc',bet:6},comboStudy:{ev:-9,bestEv:-3,loss:6}});
  const js=await Bun.file('public/app.js').text();
  expect(js).toContain('analysis.data!==batch');
  expect(js).toContain('activeStudyStep!==step');
  expect(js).toContain('if(comboOpener?.isConnected)comboOpener.focus({preventScroll:true})');
});

test('hand coverage audits complete recorded hero sequences, not a hand-wide grading flag',async()=>{
  const {analysisReplayCoverage}=await import('../app/client/analyze/analysis-stats.js');
  const {analyzeHistory,analyzerSample}=await import('../src/analyzer.js');
  const [h]=analyzeHistory({...analyzerSample,oop:'AhQc',ip:'AsKd'}).hands;
  expect(analysisReplayCoverage(h)).toEqual({total:4,matched:1,rows:[
    {street:'preflop',recorded:1,matched:0,firstUnmatched:2},
    {street:'flop',recorded:1,matched:0,firstUnmatched:5},
    {street:'turn',recorded:1,matched:0,firstUnmatched:7},
    {street:'river',recorded:1,matched:1,firstUnmatched:null},
  ]});
  const mixed={...h,analysis:{...h.analysis,decisions:[...h.analysis.decisions,{street:'river',action:'call',loss:0}]}};
  expect(analysisReplayCoverage(mixed)).toMatchObject({total:4,matched:0});
  expect(analysisReplayCoverage({...h,analysis:{...h.analysis,status:'ungraded'}})).toMatchObject({total:4,matched:0});
  expect(analysisReplayCoverage({...h,analysis:{...h.analysis,status:'unsupported'}}).rows[3]).toMatchObject({firstUnmatched:9});
  expect(analysisReplayCoverage({...h,hero:null})).toMatchObject({total:0,matched:0});
  const js=await Bun.file('public/app.js').text();
  expect(js).toContain('replay.goToSourceStep(firstUnmatched)');
  expect(js).toContain("returnToModelRow.textContent='返回评分覆盖'");
});

test('report reason cohort matches only unsupported hands and preserves report focus',async()=>{
  const {analysisUnsupportedReason}=await import('../app/client/analyze/analysis-stats.js');
  const {analyzeHistory,analyzerSample}=await import('../src/analyzer.js');
  const [unsupported]=analyzeHistory({...analyzerSample,oop:'AhQc',ip:'QsJs'}).hands;
  expect(unsupported.analysis.status).toBe('unsupported');
  const reason=analysisUnsupportedReason(unsupported);
  expect(reason).toMatch(/范围/);
  const other={id:'another',analysis:{status:'unsupported',reason}};
  const missing={id:'missing',analysis:{status:'unsupported'}};
  const graded={id:'graded',analysis:{status:'graded',reason}};
  const ungraded={id:'ungraded',analysis:{status:'ungraded',reason}};
  const hands=[unsupported,other,missing,graded,ungraded];
  expect(summarizeAnalysisGtoReport(hands).reasons).toEqual([[reason,2],['未提供原因',1]]);
  expect(hands.filter(hand=>analysisUnsupportedReason(hand)===reason).map(hand=>hand.id)).toEqual([unsupported.id,other.id]);
  const js=await Bun.file('public/app.js').text();
  expect(js).toContain('reasonJump?matched.filter(hand=>analysisUnsupportedReason(hand)===reasonJump.reason)');
  expect(js).toContain("page('analyze','hands','report-drilldown');$('#analysisReportReasonHeading')?.focus()");
  expect(js).toContain('reasonJump.filterKey===JSON.stringify(readAnalysisFilters())');
});

test('manual river comparison serializes only accepted parameters and does not imply exact Study restoration',async()=>{
  const {analysisStudyHandoff,analysisRiverRequestSnapshot,analysisManualRiverParameters}=await import('../app/client/analyze/analysis-stats.js');
  const {analyzeHistory,analyzerSample}=await import('../src/analyzer.js');
  const request={...analyzerSample,model:'river',oop:'AhQc',ip:'AsKd',iterations:1200,bet:6,example:true};
  const snapshot=analysisRiverRequestSnapshot(request);
  const [h]=analyzeHistory(request).hands;
  const exact=analysisStudyHandoff(h,9,h.actions[9],undefined,snapshot);
  expect(exact.restoreBlocker).toBe('missing-model-version');
  const text=analysisManualRiverParameters(exact);
  expect(JSON.parse(text)).toEqual({
    model:'river',board:h.board.join(' '),node:'ipFacingBet',pot:6,stack:97,
    bet:3,betSource:'recorded',iterations:1200,oop:request.oop,ip:request.ip,
  });
  expect(text).not.toContain(h.id);
  for(const key of ['hole','hero','frequency','ev','loss','position','version','actions','example'])
    expect(Object.hasOwn(JSON.parse(text),key)).toBe(false);
  for(const state of [
    analysisStudyHandoff(h,8,h.actions[8],undefined,snapshot),
    analysisStudyHandoff(h,9,h.actions[9]),
    analysisStudyHandoff({...h,analysis:{...h.analysis,model:'turn-river'}},9,h.actions[9],undefined,snapshot),
  ])expect(analysisManualRiverParameters(state)).toBe('');
  const js=await Bun.file('public/app.js').text();
  expect(js).toContain('analysisManualRiverParameters(studyHandoff)');
  const copy=js.slice(js.indexOf("const copy=btn('复制本次河牌评分参数'"),js.indexOf("copy.style.minHeight='44px'"));
  expect(copy.split('if(!current())return;')).toHaveLength(3);
  expect(copy).toContain('fallback.select()');
  expect(copy).not.toContain('restoreStudyOrigin(');
});
