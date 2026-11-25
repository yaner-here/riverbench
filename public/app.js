import {guides,isGuideGroup} from '/assets/app/client/guide-content.ts';
import {grid,parseRange,cards,cardText,handClass,score} from '/poker.js';
import {parseHistory} from '/history.js';
import {analysisGroupHands,analysisFilterDefaults,analysisActionLineFields,analysisActionLineChoices,renderAnalysisActionLineOptions,analysisHandsAvailability,analysisScoredReplaySteps,analysisReplayCoverage,analysisRiverRequestSnapshot,analysisStudyHandoff,analysisManualRiverParameters,describeAnalysisFilters,createAnalysisReviewQueue,createAnalysisStats,matchAnalysisHands,renderAnalysisCsvExport,renderAnalysisReviewSummary,renderAnalysisReviewToggle,summarizeAnalysisStats,analysisStatsMetrics,summarizeAnalysisGtoReport,analysisUnsupportedReason,createAnalysisReportDecisionList,renderAnalysisReportControls,selectAnalysisReportControl,summarizeAnalysisResults,analysisActualResultRows,analysisActualResultSeries,analysisResultCoverage,analysisResultPage,analysisResultsAvailability,analysisImportDestination,readSharedAnalysisFilters,sharedAnalysisFilters,nextAnalysisHandSort,sortAnalysisHands,handSortKeys,formatAnalysisHandTime,createAnalysisHandsDensity,analysisHandColumns,createAnalysisHandColumns} from '/assets/app/client/analyze/analysis-stats.js';
import {createAnalysisReviewNotes,renderAnalysisReviewNotes} from '/assets/app/client/analyze/review-notes.js';
import {analysisUploadStatuses,analysisRescorePairs,fingerprintAnalysisInput,createAnalysisRequestGate,createAnalysisUploads,mountAnalysisImport} from '/assets/app/client/analyze/analysis-uploads.ts';
import {handsCursor,createHandsColumnScroll,handsPage,renderHandsPagination,renderHandsNavigation,renderRecordedReplay,renderReplayMode,replayBoard,recordedShowdownReveals} from '/assets/app/client/analyze/hand-replay.ts';
import {captureJointStudyOrigin,mountPractice,resolveJointStudyNode,resolveRiverStudyNode} from '/assets/app/client/practice/practice.js';
import {bindStudyViewKeys,classicStudyView,classicComboActions,enableMatrixKeyboard,localReportGroups,localReportGroupsCsv,localReportRows,localReportTextures,mountTreeStudy,replaceStudyRail,bindStudyActionRailKeys,syncStudyActionRailTabStop} from '/assets/app/client/study/tree-study.ts';
import {mountStudyBoardPicker} from '/assets/app/client/study/board-picker.ts';
import {classicStudyConfigChanges} from '/assets/app/client/study/classic-config.ts';
import {compareClassicComboEV,formatClassicDelta} from '/assets/app/client/study/compare-ev.ts';
import {classicRangeExport,copyClassicRange} from '/assets/app/client/study/range-export.ts';
import {createSavedStudyConfigs,resolveSavedStudyConfig} from '/assets/app/client/study/saved-config.ts';
import {classicTableState} from '/assets/app/client/study/study-table.js';
import {mountTurnStudy} from '/assets/app/client/study/turn-study.js';
import {sampledSessionPosterior} from '/turn-session-engine.js';
import {mountFlopStudy} from '/assets/app/client/study/flop-study.ts';
import {mountTurnSession} from '/turn-session-ui.js';
import {mountNavigation} from '/nav-ui.js'; // Legacy preview only; Remix owns the mounted navbar.

const $=s=>document.querySelector(s), $$=s=>[...document.querySelectorAll(s)];
const e=(tag,val,klass)=>{const x=document.createElement(tag);if(val!=null)x.textContent=val;if(klass)x.className=klass;return x;};
const btn=(text,click,cls)=>{const x=e('button',text,cls);x.type='button';x.onclick=click;return x;};
const replace=(s,...nodes)=>$(s).replaceChildren(...nodes);
const pct=x=>Number.isFinite(x)?(x*100).toFixed(1)+'%':'—';
const bb=x=>Number.isFinite(x)?x.toFixed(3)+' BB':'—';
const get=(key)=>{try{const x=JSON.parse(localStorage.getItem(key));return Array.isArray(x)?x:[];}catch{return [];}};
const set=(key,data)=>{try{localStorage.setItem(key,JSON.stringify(data));}catch{}};
const flex=(cls,...children)=>{const el=e('div',null,cls);el.append(...children);return el;};
const tone=(el,c)=>{el.style.setProperty('--action-color',c);return el;};
const aria=(el,v)=>el.setAttribute('aria-pressed',String(v));
const streets=[['preflop','翻前',0],['flop','翻牌',3],['turn','转牌',4],['river','河牌',5]];
const streetLabel=Object.fromEntries(streets.map(([a,b])=>[a,b]));
const actionColor={弃牌:'#32628f',过牌:'#338164',跟注:'#2f8057',下注:'#ac4b47',加注:'#ba504b'};
const actionWord={fold:'弃牌',check:'过牌',call:'跟注',bet:'下注',raise:'加注',ante:'前注',refund:'退回筹码','big-blind':'大盲','small-blind':'小盲',show:'亮牌',muck:'盖牌',collect:'收取底池'};
const cardRow=(xs)=>{
  const suitChar={s:'♠',h:'♥',d:'♦',c:'♣'};
  return flex('cards',...xs.map(x=>{const face=e('span',x[0]+(suitChar[x[1]]??x[1]),'card');face.setAttribute('data-suit',x[1]);return face;}));
};
const fromCards=(text)=>cards(text).map(cardText);
const safeCards=text=>{try{return fromCards(text);}catch{return [];}};
function table(headers,rows,selected=-1){
  const box=e('div',null,'scroll'), t=e('table',null,'data-table'), h=e('thead'), tbody=e('tbody');
  const row=(cols,tag)=>{
    const tr=e('tr');
    for(const x of cols){const cell=e(tag);if(x instanceof Node)cell.append(x);else cell.textContent=x??'—';tr.append(cell);}
    return tr;
  };
  h.append(row(headers,'th'));rows.forEach((cols,i)=>{const tr=row(cols,'td');if(i===selected)tr.className='selected';tbody.append(tr);});
  if(!rows.length)return e('p','没有符合条件的数据。','muted');
  t.append(h,tbody);box.append(t);return box;
}
function status(s,text,bad=false){$(s).textContent=text;$(s).classList.toggle('bad',bad);}
async function api(route,params){
  const response=await fetch('/api/'+route,params===undefined?undefined:{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(params)});
  const data=await response.json();
  if(!response.ok)throw Error(data.error||'处理失败。');return data;
}
const solver=$('#solver');
const defaults=Object.fromEntries(new FormData(solver));
const study={street:'preflop',nodeId:'oop',result:null,config:null,tab:'strategy',detail:'overview',subset:'hands',chosen:null,search:'',suits:{high:'',low:''},madeHand:'',drawHand:'',selectedActions:null,mode:'cash',busy:false,paint:'none',weight:1,route:{},terminal:'',mounted:false};
const matrixCursor={index:0};
const samplePostflop={flop:{pot:5.5,bet:2.25},turn:{pot:10,bet:5.5},river:{pot:20,bet:15}};
const cache=new Map(), stored=get('rw-v2-reports');
function getNode(){return study.result?.nodes.find(a=>a.id===study.nodeId)??null;}
const getStudy=()=>({result:study.result,config:study.config,street:study.street,node:getNode(),mode:study.mode,terminal:study.terminal});
const practiceSub={play:'play',drill:'trainer',range:'range',sessions:'sessions',stats:'stats',presets:'drills',hands:'hands'};
const practice=mountPractice($('#classicPractice'),{api,getStudy,hrefFor:mode=>(document.body.hasAttribute('data-initial-page')?'/practice/':'#practice/')+(practiceSub[mode]??mode),onNavigate:mode=>page('practice',practiceSub[mode]),onRestoreStudy:restoreStudyOrigin,onOpenStudy:()=>{page('study','study');$('#preset').focus();}});
const live=mountTurnSession($('#livePractice'),{onExit:()=>page('practice','trainer')});
const treeStudy=mountTreeStudy($('#treeStudy'),{api,poker:{cards,cardText,grid},getConfig:()=>study.config??config(),onPractice:payload=>{page('practice','trainer');practice.fromTree(payload);},onPracticeRange:payload=>{page('practice','range');practice.fromTreeRange(payload);}});
const turnStudy=mountTurnStudy($('#turnStudy'),{api,poker:{cards,cardText,grid},sampledSessionPosterior,captureOrigin:captureJointStudyOrigin,onPracticeDecision:payload=>{page('practice','trainer');practice.fromJointNode(payload);},getConfig:()=>study.config??config(),onPractice:async payload=>{
  await live.open(payload);page('practice','connected');
}});
const flopStudy=mountFlopStudy($('#flopStudy'),{api});
const composedStudyModes=new Set(['tree','turnTree','flopSample']);
let studyRoute='study', navApp=null, navEpoch=0;
const modern=document.body.hasAttribute('data-initial-page');
const viewTitles={home:'对局大厅',study:'策略研究',practice:'学习与训练',analyze:'牌谱分析',tools:'权益与 ICM'};
function pathParts(){
  const [view,sub]=location.pathname.split('/').filter(Boolean);
  if(view==='play')return ['home'];
  return view?[view,sub]:['study'];
}
function showGuide(group){
  let guideRoot=$('#workbenchGuides');
  if(!guideRoot&&group){
    // The standalone preview shares content but has no server-rendered document component.
    guideRoot=e('div');guideRoot.id='workbenchGuides';$('main').append(guideRoot);
    const link=([label,href])=>{
      const anchor=e('a',label);anchor.href='#'+href.slice(1);anchor.setAttribute('data-guide-route','');
      return anchor;
    };
    for(const [key,guide] of Object.entries(guides)){
      const article=e('article',null,'panel rw-guide'), title=e('h1',guide.title), back=link(guide.returnLink);
      article.dataset.guideGroup=key;title.id='guide-title-'+key;title.tabIndex=-1;
      article.setAttribute('aria-labelledby',title.id);back.className='rw-guide-back';
      article.append(e('p',key.toUpperCase()+' / GUIDE','eyebrow'),title,e('p',guide.intro),back,flex('rw-guide-sections',...guide.sections.map(group=>{
        const section=e('section'),links=e('nav'),steps=e('ol');
        links.setAttribute('aria-label',group.title+'相关页面');
        links.append(...group.links.map(link));steps.append(...group.steps.map(step=>e('li',step)));
        section.append(e('h2',group.title),steps,links);return section;
      })));
      guideRoot.append(article);
    }
  }
  if(guideRoot){guideRoot.hidden=!group;for(const article of guideRoot.children)article.hidden=article.dataset.guideGroup!==group;}
}
function page(view,sub,source='interaction'){
  navEpoch++;
  stopOpeningSavedStudy();treeStudy.cancelPending();
  if(!Object.hasOwn(viewTitles,view)){view='study';sub=undefined;}
  const coachingRestore=coachingVisit.enter(view,sub,source);
  $('#coachingReturn')?.parentElement?.remove();
  captureAnalysisColumnScroll();
  analysisColumnScroll.restore(null,analysis.data);
  if(!(view==='analyze'&&sub==='hands'&&source==='stats-drilldown'))leaveAnalysisStatsGroup();
  const guide=sub==='guide'&&isGuideGroup(view)?view:null;
  if(view!=='practice'||guide)practice.releaseTreeRange?.();
  $$('[data-view]').forEach(el=>el.hidden=!!guide||el.dataset.view!==view);
  showGuide(guide);
  $$('.nav button[data-page]').forEach(x=>x.setAttribute('aria-current',x.dataset.page===view?'page':'false'));
  if(!guide&&view==='study'){
    const wasReports=studyRoute==='reports';
    studyRoute=sub??'study';
    if(!study.mounted){study.mounted=true;loadStudy();}
    if((wasReports||studyRoute==='reports')&&!composedStudyModes.has(study.mode))renderStudy();
    syncStudySection(coachingRestore);
  }
  if(!guide&&view==='practice'){
    practice.sync?.();if(sub!=='play'&&!study.mounted){study.mounted=true;loadStudy();}
    const liveMode=sub==='connected'||sub==='tree-history';
    $('#livePractice').hidden=!liveMode;
    $('#classicPractice').hidden=liveMode;
    const canReturn=live.hasSession()&&sub!=='connected';
    $('#practiceTools').hidden=sub==='play'&&!canReturn;
    $('#returnLiveButton').hidden=!canReturn;
    $('#liveHistoryButton').hidden=sub==='tree-history'||sub==='play';
    if(sub==='tree-history')live.showHistory?.();
    const lane={play:'play',trainer:'drill',range:'range',sessions:'sessions',stats:'stats',drills:'presets',hands:'hands'}[sub];
    if(!liveMode)practice.open?.(lane??'drill');
  }
  if(analysisRequests.cancel())analysisNotice(analysisIdleNote);
  analysisImport.close({restoreFocus:false});
  if(!guide&&view==='analyze'){
    analysis.tab=['hands','results','stats','reports','uploads'].includes(sub)?sub:'hands';
    if(modern&&analysis.tab==='stats'&&['initial','popstate'].includes(source))loadAnalysisLink();
    if(analysis.tab!=='hands'||source!=='report-drilldown')analysis.reportJump=null;
    if(analysis.tab==='hands'&&source==='popstate'){
      const entry=analysisResultReplayHistory.get(history.state?.analysisResultReplay);
      const hand=entry&&entry.batch===analysis.data&&entry.filterKey===JSON.stringify(readAnalysisFilters())
        ? analysis.data.hands.find(h=>h.id===entry.handId):null;
      analysis.resultJump=hand?entry:null;
      if(hand){
        analysis.active=hand.id;analysis.replayCollapsed=false;
        if(entry.exact)analysisReplaySteps.set(hand,entry.step);
      }
    }else if(analysis.tab!=='hands'||source!=='result-drilldown')analysis.resultJump=null;
    if(analysis.tab!=='hands'||source!=='upload-drilldown')analysis.uploadJump=null;
    renderAnalysis();
  }
  navApp?.sync?.(view,sub);

  if(modern){
    const route=(view==='home'?'/play':'/'+view)+(sub?'/'+encodeURIComponent(sub):'');
    if(source==='legacy-hash')history.replaceState(null,'',route);
    else if(source==='coaching-return')history.replaceState(null,'',route);
    else if(['interaction','report-drilldown','result-drilldown','upload-drilldown','stats-drilldown','coaching-open'].includes(source)&&location.pathname!==route){
      const marker=source==='result-drilldown'?analysis.resultJump?.historyMarker:null;
      history.pushState(marker?{analysisResultReplay:marker}:null,'',route);
    }
    document.title=(guide?guides[guide].title:(viewTitles[view]??'扑克研究台'))+' · River Workbench';
    window.dispatchEvent(new CustomEvent('workbench:route',{detail:{page:view,sub}}));
  }else{
    const route='#'+view+(sub?'/'+sub:'');
    if(location.hash!==route)history.replaceState(null,'',route);
  }
  if(source==='coaching-open'&&coachingVisit.isActive()){
    const back=btn('返回原复盘指引',()=>{
      // Restore within this document: a native traversal may reload the
      // original shell and lose the in-memory guide selection.
      page('study','coaching','coaching-return');
    },'coaching-return-button');
    back.id='coachingReturn';
    $('#'+view).prepend(flex('coaching-return-row',back));
    back.focus();
  }
  if(coachingRestore)($('#study-coach-workflow-'+coachingRestore.id)??$('#study-coach-filter-'+coachingRestore.filter))?.focus();
  if(guide&&source==='interaction')$('#guide-title-'+guide)?.focus();
}
addEventListener('click',ev=>{
  const link=ev.target instanceof Element?ev.target.closest('#workbenchGuides [data-guide-route]'):null;
  if(!link||ev.defaultPrevented||ev.button!==0||ev.metaKey||ev.ctrlKey||ev.shiftKey||ev.altKey)return;
  const [view,sub]=link.getAttribute('href').slice(1).split('/');
  if(!Object.hasOwn(viewTitles,view))return;
  ev.preventDefault();page(view,sub);
  const workspace=document.getElementById(view);
  const heading=workspace?.querySelector('h1,h2')??workspace;
  if(heading){heading.tabIndex=-1;heading.focus();}
});
$$('[data-page]').forEach(x=>x.onclick=()=>page(x.dataset.page,x.dataset.subpage));
$('#liveHistoryButton').onclick=()=>page('practice','tree-history');
$('#returnLiveButton').onclick=()=>page('practice','connected');
addEventListener('hashchange',()=>{
  const [view,sub]=location.hash.slice(1).split('/');
  if(Object.hasOwn(viewTitles,view))page(view,sub,modern?'legacy-hash':'interaction');
});
if(modern){
  addEventListener('popstate',()=>{const [view,sub]=pathParts();page(view,sub,'popstate');});
  addEventListener('workbench:navigate',ev=>{
    const {page:view,sub}=ev.detail??{};
    if(!Object.hasOwn(viewTitles,view))return;
    ev.preventDefault();page(view,sub);
  });
}
if(!modern)$$('[data-game]').forEach(x=>x.onclick=()=>{
  if(x.dataset.game==='plo'){status('#globalNote','PLO 尚未实现；当前只提供德州扑克。',true);return;}
  status('#globalNote','');page('study');
});
function config(){
  const raw=Object.fromEntries(new FormData(solver)), [,,n]=streets.find(([x])=>x===study.street);
  const decoded=fromCards(raw.board);
  if(decoded.length<n)throw Error('此街道需要 '+n+' 张公共牌。请打开局面设置并补全。');
  const preset=study.mode==='cash';
  const base={street:study.street,board:decoded.slice(0,n).join(' '),pot:preset?(study.street==='preflop'?1.5:samplePostflop[study.street].pot):Number(raw.pot),stack:Number(raw.stack),bet:preset?(study.street==='preflop'?2.5:samplePostflop[study.street].bet):Number(raw.bet),iterations:Number(raw.iterations),position:raw.position,
    oop:preset&&study.street!=='river'?'*':raw.oop,ip:preset&&study.street!=='river'?'*':raw.ip};
  if(study.street==='river')return {...base,lock:!preset&&raw.lock?{node:raw.lock,freq:Number(raw.lockFreq)/100}:null};
  return {...base,samples:48};
}
function syncClassicConfigNotice(){
  const changed=classicStudyConfigChanges(study.mode,study.config,config);
  const note=$('#studyDraftNotice'), train=$('#practiceFromStudy');
  note.hidden=!changed.length;
  const blocked=!!changed.length||(study.mode==='custom'&&(study.busy||!study.config));
  train.disabled=blocked;
  if(changed.length)train.setAttribute('aria-describedby',note.id);
  else train.removeAttribute('aria-describedby');
  const message=changed.length?'待应用：'+changed.join('、')+'。当前显示上次已计算的局面（底池 '+study.config.pot+' BB，下注 '+study.config.bet+' BB）；应用并计算后再练此节点。':'';
  if(note.textContent!==message)note.textContent=message;
  syncSavedStudy(blocked);
  return blocked;
}
function appendReport(cfg,result,mode){
  const key=JSON.stringify(cfg);
  const prev=stored.findIndex(r=>r.key===key);if(prev>=0)stored.splice(prev,1);
  stored.push({key,mode,street:cfg.street,board:cfg.board,pot:Number(cfg.pot),bet:Number(cfg.bet),nashConv:result.nashConv,locked:!!cfg.lock,nodes:result.nodes.map(n=>({id:n.id,title:n.title,frequency:n.frequency}))});
  if(stored.length>128)stored.splice(0,stored.length-128);
  set('rw-v2-reports',stored);
}
const savedStudy=createSavedStudyConfigs(()=>localStorage);
const savedStudyPanel=e('details',null,'settings'), savedStudyNotice=e('p','', 'muted');
const savedStudyName=e('input'), savedStudyList=e('select');
savedStudyName.maxLength=60;
savedStudyName.placeholder='例如：按钮位 45 BB';
savedStudyName.setAttribute('aria-label','局面名称');
savedStudyList.setAttribute('aria-label','选择已保存局面');
savedStudyNotice.setAttribute('role','status');
const saveStudyButton=btn('保存已应用局面',saveClassicStudy);
const loadStudyButton=btn('载入并计算',openClassicStudy);
const removeStudyButton=btn('删除所选',()=>{
  if(!savedStudyList.value)return;
  removingStudy=savedStudyList.value;syncSavedStudy();
  confirmStudyRemoval.focus();
});
const confirmStudyRemoval=btn('确认删除',()=>{
  try{
    stopOpeningSavedStudy();
    if(!savedStudy.remove(removingStudy))throw Error('此预设已不在列表中。');
    savedStudyNotice.textContent='已删除局面预设；当前策略及报告未改变。';
    removingStudy='';refreshSavedStudy();savedStudyList.focus();
  }catch(err){savedStudyNotice.textContent='未删除局面：'+err.message;}
});
const cancelStudyRemoval=btn('取消删除',()=>{removingStudy='';syncSavedStudy();removeStudyButton.focus();});
const removeStudyLabel=e('span');
const removeStudyConfirm=flex('toolbar',removeStudyLabel,confirmStudyRemoval,cancelStudyRemoval);
let savedStudyRevision=0,openStudySequence=0,pendingStudyRequest=0,removingStudy='';
function canUseSavedStudy(){
  return study.mode==='custom'&&studyRoute==='study'&&!!study.config&&!study.busy&&!classicStudyConfigChanges(study.mode,study.config,config).length;
}
function stopOpeningSavedStudy(message=''){
  if(!pendingStudyRequest)return;
  pendingStudyRequest=0;openStudySequence++;
  savedStudyNotice.textContent=message;
}
function syncSavedStudy(blocked=!canUseSavedStudy()){
  savedStudyPanel.hidden=solver.hidden||study.mode!=='custom'||studyRoute!=='study';
  saveStudyButton.disabled=blocked||!study.config||study.mode!=='custom';
  loadStudyButton.disabled=saveStudyButton.disabled||!savedStudyList.value;
  removeStudyButton.disabled=!savedStudyList.value;
  removeStudyConfirm.hidden=!removingStudy;
  removeStudyLabel.textContent=removingStudy?'删除此浏览器中的「'+removingStudy+'」？':'';
}
function refreshSavedStudy(name=savedStudyList.value){
  try{
    const options=savedStudy.names();
    savedStudyList.replaceChildren(e('option','选择已保存局面'),...options.map(title=>e('option',title)));
    savedStudyList.options[0].value='';
    savedStudyList.value=options.includes(name)?name:'';
  }catch(err){
    savedStudyList.replaceChildren();
    savedStudyNotice.textContent='无法访问浏览器中的局面预设。';
  }
  syncSavedStudy();
}
function saveClassicStudy(){
  if(!canUseSavedStudy())return;
  const cfg=study.config;
  try{
    const name=savedStudy.save(savedStudyName.value,{config:JSON.stringify(cfg),...cfg,locked:!!cfg.lock});
    savedStudyName.value='';refreshSavedStudy(name);
    savedStudyNotice.textContent='已在此浏览器保存「'+name+'」的已应用参数。';
    savedStudyList.focus();
  }catch(err){savedStudyNotice.textContent='未保存局面：'+err.message;}
}
async function openClassicStudy(){
  if(!canUseSavedStudy()||!savedStudyList.value)return;
  const name=savedStudyList.value, nav=navEpoch, oldRun=run, revision=savedStudyRevision, request=++openStudySequence;
  const current=()=>navEpoch===nav&&run===oldRun&&studyRoute==='study'&&study.mode==='custom'&&
    savedStudyRevision===revision&&openStudySequence===request;
  pendingStudyRequest=request;
  savedStudyNotice.textContent='正在计算「'+name+'」；仍显示当前局面…';
  try{
    const origin=savedStudy.load(name);
    if(!origin)throw Error('此预设已不在列表中。');
    const {cfg,key}=origin;
    const applied=await resolveSavedStudyConfig(async()=>cache.get(key)??api(cfg.street==='river'?'solve':'study',cfg),current,solution=>{
      if(!solution?.nodes?.some(n=>n.id===origin.nodeId))throw Error('当前求解版本没有起始决策节点。');
      pendingStudyRequest=0;
      applyArchivedStudy(origin,solution);
    });
    if(applied&&navEpoch===nav&&run===oldRun+1){
      savedStudyNotice.textContent='已应用「'+name+'」并打开起始决策。';
      $('#actionRail [aria-pressed="true"]')?.focus();
    }
  }catch(err){
    if(current())savedStudyNotice.textContent='无法载入局面：'+err.message+'。当前局面未更改。';
  }finally{if(pendingStudyRequest===request)pendingStudyRequest=0;}
}
savedStudyList.onchange=()=>{
  removingStudy='';stopOpeningSavedStudy();
  savedStudyNotice.textContent='';
  syncSavedStudy();
};
savedStudyPanel.append(e('summary','已保存的局面'),
  e('p','只保存当前已应用的自定义参数，不存策略结果。修改参数后请先应用；重新载入从保存街道的起始决策打开。','muted'),
  flex('toolbar',savedStudyName,saveStudyButton),
  flex('toolbar',savedStudyList,loadStudyButton,removeStudyButton),
  removeStudyConfirm,savedStudyNotice);
solver.after(savedStudyPanel);
refreshSavedStudy();
let run=0;
async function loadStudy(preloaded=null,{keepApplied=false}={}){
  const token=++run;
  const retained=keepApplied&&study.mode==='custom'&&study.config?.street===study.street&&!!study.result;
  study.busy=true;
  stopOpeningSavedStudy();
  if(!retained){study.result=null;study.config=null;}
  status('#studyStatus','本机计算中…');
  renderStudy();
  try{
    const cfg=config(), mode=study.mode, k=JSON.stringify(cfg), route=cfg.street==='river'?'solve':'study';
    let result=preloaded??cache.get(k), hit=preloaded?!!preloaded.cacheHit:!!result;
    if(!result)result=await api(route,cfg);
    if(token!==run)return;
    if(!hit){if(cache.size>=12)cache.delete(cache.keys().next().value);cache.set(k,result);}
    study.result=result;study.config=cfg;
    appendReport(cfg,result,mode);
    status('#studyStatus',cfg.street==='river'?`河牌 CFR · ${result.iterations} 次迭代 · ${result.matchups.toLocaleString()} 合法发牌 · ${hit||result.cacheHit?'命中缓存':'本次计算'}`:`${result.provenance} · 权益抽样不是均衡解；街道之间不会传递行动后范围。`);
    practice.sync?.();
  }catch(err){if(token===run)status('#studyStatus',retained?'计算未完成：'+err.message+'。仍显示上次结果，可检查参数后重试。':err.message,true);}
  finally{if(token===run){study.busy=false;renderStudy();
    if(studyRoute==='reports'&&composedStudyModes.has(study.mode)&&document.activeElement?.closest('#studyAux')===null)syncStudySection();
  }}
}
function defaultNode(){return 'oop';}
function setStreet(s){
  if(study.street===s&&study.result)return;
  study.street=s;study.nodeId=defaultNode();study.terminal='';study.chosen=null;
  renderStudy();loadStudy();
}
$('#preset').onchange=(ev)=>{
  if(ev.target.value!=='tree')treeStudy.cancelPending();
  study.mode=ev.target.value;$('#solver').hidden=study.mode!=='custom';study.paint='none';study.route={};study.terminal='';
  if(studyRoute!=='study')page('study','study');
  else syncStudySection();
  if(study.mode==='tree'){treeStudy.open?.();return;}
  if(study.mode==='turnTree'){turnStudy.open?.();return;}
  if(study.mode==='flopSample'){flopStudy.open();return;}
  if(study.mode==='custom'&&study.config){
    solver.elements.pot.value=study.config.pot;solver.elements.bet.value=study.config.bet;
    solver.elements.oop.value=study.config.oop;solver.elements.ip.value=study.config.ip;
  }else if(study.mode==='cash'){for(const [k,v] of Object.entries(defaults))solver.elements[k].value=v;}
  loadStudy();
};
$('#practiceFromStudy').onclick=()=>{
  if(syncClassicConfigNotice())return;
  const customRiver=study.mode==='custom'&&study.street==='river';
  if(customRiver&&(study.busy||!study.config||study.terminal||!getNode())){
    status('#studyStatus','请先选中已计算的河牌决策节点，终局不能直接训练。',true);return;
  }
  page('practice','trainer');practice.fromStudy?.({start:true,exact:customRiver&&study.config.lock===null});
};
async function restoreStudyOrigin(origin,isCurrent){
  if(origin.kind==='custom-turn-river-v1'){
    const blocker=turnStudy.restoreBlocker();
    if(blocker)throw Error(blocker);
    const nav=navEpoch, revision=turnStudy.revision();
    const solution=await api('solve-turn',origin.config);
    if(!isCurrent()||navEpoch!==nav||turnStudy.revision()!==revision)throw Error('页面或研究局面已切换，本次恢复已取消。');
    if(!resolveJointStudyNode(origin,solution)||!turnStudy.restore(solution,origin.nodeId))throw Error('求解版本或公开行动路径已不匹配，无法恢复原 Study 节点。');
    study.mode='turnTree';$('#preset').value='turnTree';
    page('study','study');
    return;
  }
  const nav=navEpoch, token=run, treeRev=treeStudy.revision();
  const tree=origin.kind==='custom-river-tree-v1';
  const classicEditRevision=savedStudyRevision;
  if(!tree&&study.mode==='custom'){
    if(study.busy)throw Error('Study 正在计算自定义局面。请等计算完成后再回到原节点。');
    const draft=classicStudyConfigChanges(study.mode,study.config,config);
    if(!study.config||draft.length)throw Error('Study 有未应用的自定义参数'+(draft.length?'（'+draft.join('、')+'）':'')+'。请先回到 Study 处理草稿，再重试；当前草稿没有被覆盖。');
  }
  const solution=await api(tree?'solve-tree':'solve',origin.config);
  if(!resolveRiverStudyNode(origin,solution))throw Error('求解版本或局面已不匹配，无法恢复原 Study 节点。');
  if(!isCurrent()||navEpoch!==nav||(tree?treeStudy.revision()!==treeRev:run!==token||savedStudyRevision!==classicEditRevision))throw Error('页面或研究局面已切换，本次恢复已取消。');
  if(tree){
    if(!treeStudy.restore(solution,origin.nodeId))throw Error('无法恢复原多尺寸河牌节点。');
    study.mode='tree';$('#preset').value='tree';
    page('study','study');
    return;
  }
  const cfg=origin.config, nodeId=origin.nodeId;
  for(const key of ['board','pot','stack','bet','iterations','position','oop','ip'])solver.elements[key].value=cfg[key];
  solver.elements.lock.value='';$('#preset').value='custom';solver.hidden=false;
  const path={
    oop:{},ipAfterCheck:{oop:0},ipFacingBet:{oop:1},oopFacingBet:{oop:0,ipAfterCheck:1},
  }[nodeId];
  Object.assign(study,{mode:'custom',street:'river',nodeId,route:{river:path},chosen:null,tab:'strategy',detail:'overview',subset:'hands',search:'',terminal:'',paint:'none'});
  page('study','study');
  await loadStudy(solution);
}
$('#settingsBtn').onclick=()=>{
  if(study.mode==='tree'){$('#treeStudy').querySelector('input')?.focus();return;}
  if(study.mode==='turnTree'){$('#turnStudy').querySelector('input')?.focus();return;}
  if(study.mode!=='custom'){
    $('#preset').value='custom';$('#preset').dispatchEvent(new Event('change'));
  }else {solver.hidden=!solver.hidden;syncSavedStudy();}
};
const studyInputChanged=()=>{
  savedStudyRevision++;
  stopOpeningSavedStudy('参数已改动，取消载入保存的局面。');
  syncClassicConfigNotice();
};
solver.addEventListener('input',studyInputChanged);
solver.addEventListener('change',studyInputChanged);
mountStudyBoardPicker(solver.elements.board,fromCards,()=>{
  const [,name,minimum]=streets.find(([id])=>id===study.street);return {name,minimum};
});
solver.onsubmit=ev=>{ev.preventDefault();study.route={};study.terminal='';loadStudy(null,{keepApplied:true});};
$('#resetScenario').onclick=()=>{for(const [k,v] of Object.entries(defaults))solver.elements[k].value=v;study.route={};study.chosen=null;study.terminal='';loadStudy();};
$$('[data-study]').forEach(x=>x.onclick=()=>{
  const tab=x.dataset.study;
  if(tab==='reports'){page('study','reports');return;}
  if(studyRoute==='reports')page('study','study');
  study.tab=tab;renderStudy();
});
$$('[data-detail]').forEach(x=>x.onclick=()=>{study.detail=x.dataset.detail;renderStudy();});
bindStudyViewKeys($('#studyTabs'),'button[data-study]');
bindStudyViewKeys($('#detailTabs'),'button[data-detail]');
bindStudyActionRailKeys($('#actionRail'));
const roles={oop:'BB · OOP',ipAfterCheck:'BTN · IP',ipFacingBet:'BTN · IP',oopFacingBet:'BB · OOP'};
// Both preflop openers are independent; postflop nodes have a single path from OOP.
function classicNodePath(street,id){
  if(id==='ipFacingBet')return {oop:1};
  if(street==='preflop')return id==='oopFacingBet'?{ipAfterCheck:1}:{};
  if(id==='ipAfterCheck')return {oop:0};
  return id==='oopFacingBet'?{oop:0,ipAfterCheck:1}:{};
}
function classicRailPath(){
  return study.terminal?study.route[study.street]??{}:classicNodePath(study.street,study.nodeId);
}
function nextRail(node,index){
  stopOpeningSavedStudy();
  const action=node.actions[index], id=node.id, street=study.street;
  study.nodeId=id;
  if(street==='preflop'){
    if(index===0){study.terminal='弃牌结束';}
    else if(action==='加注'){study.nodeId=id==='oop'?'ipFacingBet':'oopFacingBet';study.terminal='';}
    else study.terminal='跟注 · 可进入翻牌';
  }else{
    const next=id==='oop'?(index?'ipFacingBet':'ipAfterCheck'):id==='ipAfterCheck'&&index?'oopFacingBet':null;
    if(next){study.nodeId=next;study.terminal='';}
    else study.terminal=index===0&&id.endsWith('FacingBet')?'弃牌结束':street==='river'?'摊牌':'此街结束 · 可浏览下一街';
  }
  study.chosen=null;
  study.route[street]={...classicNodePath(street,id),[id]:index};
  renderStudy();
}
function renderRail(){
  replaceStudyRail($('#streetRail'),'streets',...streets.map(([id,label])=>{
    const b=btn(label,()=>setStreet(id));b.dataset.railKey=id;aria(b,id===study.street);return b;
  }));
  const sequence=study.street==='preflop'?['oop','ipFacingBet','ipAfterCheck','oopFacingBet']:['oop','ipAfterCheck','oopFacingBet','ipFacingBet'];
  const nodes=sequence.map(s=>study.result?.nodes.find(n=>n.id===s)).filter(Boolean);
  if(!nodes.length){replaceStudyRail($('#actionRail'),study.street,e('span',study.busy?'计算动作…':'应用一组有效的局面参数以查看动作。','rail-tip'));}
  else {
    const path=classicRailPath();
    const rail=nodes.map(n=>{
      const role=study.street==='preflop'?n.title:roles[n.id];
      const show=btn(role,()=>{stopOpeningSavedStudy();study.nodeId=n.id;study.chosen=null;study.terminal='';renderStudy();});
      show.title=n.title;show.dataset.railKey=n.id;aria(show,n.id===study.nodeId);
      const col=flex('action-chunk'+(n.id===study.nodeId?' selected':''),show,...n.actions.map((a,i)=>{
        const size=i&&(a==='下注'||a==='加注')?' '+study.config.bet:'';
        const b=tone(btn(a+size,()=>nextRail(n,i),'action-tag'+(path[n.id]===i?' picked':'')),actionColor[a]??'#40564a');
        b.title=n.title+'：'+a;b.dataset.railKey=n.id+':'+i;b.setAttribute('aria-label',b.title);
        aria(b,path[n.id]===i);return b;
      }));return col;
    });
    replaceStudyRail($('#actionRail'),study.street,...rail,...(study.terminal?[e('span',study.terminal,'rail-tip')]:[]));
  }
  syncStudyActionRailTabStop($('#actionRail'),study.nodeId);
  const prepared=study.config?.board??safeCards(solver.elements.board.value).slice(0,streets.find(([id])=>id===study.street)[2]).join(' ');
  replace('#board',prepared?cardRow(prepared.split(' ')):e('span','尚无公共牌'));
  const c=study.config;
  $('#railInfo').textContent=c?`${streetLabel[study.street]} · 底池 ${c.pot} BB · 有效 ${c.stack} BB`:'–';
}
function freqBar(p,colors){
  const a=e('i'), b=e('i');
  a.style.width=(Number.isFinite(p)?(1-p)*100:0)+'%';b.style.width=(Number.isFinite(p)?p*100:0)+'%';
  a.style.background=colors[0];b.style.background=colors[1];
  return flex('freq-bar',a,b);
}
function groups(hands){
  const map=new Map();
  for(const h of hands){
    const r=map.get(h.hand)??{n:0,weight:0,pos:0,eq:0,eqWeight:0,hands:[]};
    r.n++;r.weight+=h.reach;r.pos+=h.reach*h.p;r.hands.push(h);
    if(Number.isFinite(h.equity)){r.eq+=h.equity*h.reach;r.eqWeight+=h.reach;}
    map.set(h.hand,r);
  }
  return map;
}
function colored(p,colors){const cut=(1-p)*100;return `linear-gradient(90deg,${colors[0]} ${cut}%,${colors[1]} ${cut}%)`;}
function rangeStats(input,board){try{
  const map=new Map();
  for(const row of parseRange(input,safeCards(board).map(c=>cards(c)[0]))){
    const id=handClass(row.a,row.b), count=map.get(id)??{n:0,w:0};
    ++count.n;count.w+=row.w;map.set(id,count);
  }
  return map;
}catch{return new Map();}}
function studyMatrix(n,variant){
  const box=e('div',null,'matrix'), by=groups(variant==='strategy'?studyActionHands(n):n.hands), color=n.actions.map(a=>actionColor[a]??'#3b6b54');
  const paint=variant==='ranges'&&study.mode==='custom'&&study.paint!=='none'?study.paint:null;
  const source=paint??((n.id==='oop'||n.id==='oopFacingBet')?'oop':'ip');
  const input=paint?rangeStats(solver.elements[source].value,study.config.board):null;
  const activeRange=variant==='ranges'?rangeStats(study.config[source],study.config.board):null;
  box.setAttribute('aria-label','169 格范围与策略矩阵');
  box.setAttribute('data-classic-matrix',variant);
  const choose=hand=>{
    if(paint){
      const field=solver.elements[paint];
      field.value+=(field.value.trim()?', ':'')+hand+':'+study.weight;
      studyInputChanged();
    }
    study.chosen=study.chosen===hand?null:hand;renderStudy();
  };
  const cells=[];
  for(const hand of grid){
    const b=by.get(hand), f=b?.weight?b.pos/b.weight:null, r=activeRange?.get(hand);
    const x=btn(hand,()=>choose(hand),'cell'+((variant==='ranges'?!r:f==null)?' empty':''));
    x.dataset.paint=String(!!input?.has(hand));
    aria(x,study.chosen===hand);x.title=variant==='ranges'?hand+' · '+(r?.n??0)+' 组':hand+' · '+pct(f);
    if(variant==='ranges'&&r)x.style.background=`linear-gradient(90deg,#3e8b69 ${r.w/r.n*100}%,#29342e ${r.w/r.n*100}%)`;
    else if(f!=null&&variant==='strategy')x.style.background=colored(f,color);
    if(r||b?.weight)x.append(e('small',variant==='ranges'?(r?.n??''):(f==null?'':Math.round(f*100))));
    if(variant==='strategy'){x.setAttribute('aria-controls','detailBody');x.dataset.studyHand=hand;}
    cells.push(x);
    box.append(x);
  }
  if(variant==='strategy'){
    box.setAttribute('role','group');
    box.setAttribute('aria-description','方向键移动，Enter 或空格选择底牌并更新详情。');
    box.setAttribute('data-keyboard-matrix','');
    enableMatrixKeyboard(cells,13,matrixCursor,index=>choose(grid[index]));
    return box;
  }
  const chooser=e('select');
  for(const [x,label] of [['none','查看：当前行动玩家'],['oop','编辑：OOP'],['ip','编辑：IP']]){
    const o=e('option',label);o.value=x;o.selected=x===study.paint;chooser.append(o);
  }
  chooser.setAttribute('aria-label','范围编辑目标');
  chooser.onchange=()=>{
    study.paint=chooser.value;
    if(study.paint!=='none'&&study.mode==='cash'){
      $('#preset').value='custom';$('#preset').dispatchEvent(new Event('change'));study.paint=chooser.value;
    }
    renderStudy();};
  const weight=e('select');for(const i of [0,0.25,0.5,0.75,1]){const o=e('option',String(i*100)+'%');o.value=i;o.selected=i===study.weight;weight.append(o);}
  weight.onchange=()=>study.weight=Number(weight.value);weight.setAttribute('aria-label','写入范围权重');
  const openRangeExport=btn('导出行动方范围',()=>{
    study.detail='overview';study.subset='summary';study.rangeExportOpen=true;renderStudy();
    $('#detailBody .study-range-export > summary')?.focus();
  });
  return flex('',flex('matrix-controls',e('span','范围编辑 · 数字和颜色为已应用范围；编辑时边框提示草稿包含的手牌'),flex('toolbar',chooser,weight,openRangeExport)),box);
}
const reportFilters={board:'',bet:null,pot:null,configuration:null,texture:null,display:'table'};
const reportConfigLabels={locked:'节点锁',unlocked:'未锁',unverified:'原配置未核实'};
let reopenSequence=0, reopeningButton=null;
function applyArchivedStudy({cfg,mode,nodeId},solution){
  for(const k of ['board','pot','stack','bet','iterations','position','oop','ip'])solver.elements[k].value=cfg[k];
  // Preflop records contain no public cards; retain a starter board only as a
  // future draft, never as part of the restored preflop strategy.
  if(cfg.street==='preflop')solver.elements.board.value=defaults.board;
  solver.elements.lock.value=cfg.lock?.node??'';
  solver.elements.lockFreq.value=cfg.lock?100*cfg.lock.freq:defaults.lockFreq;
  $('#preset').value=mode;solver.hidden=mode!=='custom';
  Object.assign(study,{mode,street:cfg.street,nodeId,route:{},chosen:null,tab:'strategy',detail:'overview',subset:'hands',search:'',suits:{high:'',low:''},madeHand:'',drawHand:'',selectedActions:null,terminal:'',paint:'none'});
  syncStudySection();
  return loadStudy(solution);
}
async function reopenReport(origin,button,notice){
  if(study.mode==='custom'){
    if(study.busy){notice.textContent='Study 正在计算自定义局面。请等计算完成后再打开原局面。';return;}
    const draft=classicStudyConfigChanges(study.mode,study.config,config);
    if(!study.config||draft.length){
      notice.textContent='Study 有未应用的自定义参数'+(draft.length?'（'+draft.join('、')+'）':'')+'。请先返回研究处理草稿，再打开原局面。';
      return;
    }
  }
  const nav=navEpoch, token=run, revision=savedStudyRevision, seq=++reopenSequence, {cfg,nodeId,key}=origin;
  const stillHere=()=>seq===reopenSequence&&navEpoch===nav&&studyRoute==='reports'&&button.isConnected;
  const same=()=>stillHere()&&run===token&&savedStudyRevision===revision;
  reopeningButton?.removeAttribute('aria-disabled');
  reopeningButton=button;
  button.setAttribute('aria-disabled','true');
  notice.textContent='正在恢复原局面…';
  try{
    const solution=cache.get(key)??await api(cfg.street==='river'?'solve':'study',cfg);
    if(!same()){
      if(stillHere())notice.textContent='研究状态已变化，本次恢复已取消；草稿未被覆盖。';
      return;
    }
    if(!solution?.nodes?.some(n=>n.id===nodeId))throw Error('当前求解版本没有原决策节点。');
    page('study','study');
    await applyArchivedStudy(origin,solution);
    if(navEpoch!==nav+1||run!==token+1||studyRoute!=='study')return;
    const current=$('#actionRail [aria-pressed="true"]')??$('#studyTabs [aria-pressed="true"]');
    current?.focus();
  }catch(err){
    if(same()){
      button.removeAttribute('aria-disabled');
      notice.textContent='无法恢复原局面：'+err.message;
      button.focus();
    }else if(stillHere())notice.textContent='研究状态已变化，本次恢复已取消；草稿未被覆盖。';
  }finally{if(reopeningButton===button){button.removeAttribute('aria-disabled');reopeningButton=null;}}
}

function returnToClassicStudy(){
  page('study','study');
  $('#studyTabs [aria-pressed="true"]')?.focus();
}
function reportPane(n,{title='局面报告',onReturn=returnToClassicStudy}={}){
  const initial=localReportRows(stored,study.street,n.id);
  const textureAvailable=study.street==='flop'||study.street==='turn';
  if(!textureAvailable&&reportFilters.display==='texture')reportFilters.display='table';
  if(reportFilters.texture?.street!==study.street)reportFilters.texture=null;
  if(!initial.sizes.includes(reportFilters.bet)){reportFilters.bet=null;reportFilters.pot=null;reportFilters.configuration=null;}
  const board=e('input');board.type='search';board.value=reportFilters.board;board.placeholder='如 As Kd';board.setAttribute('aria-label','报告牌面筛选');
  const bet=e('select');bet.setAttribute('aria-label','报告下注尺寸');
  for(const value of ['',...initial.sizes]){
    const option=e('option',value===''?'全部下注尺寸':value+' BB');
    option.value=String(value);bet.append(option);
  }
  bet.value=String(reportFilters.bet??'');
  const shown=flex('study-report-result');
  const summary=e('p',null,'study-report-count');summary.setAttribute('role','status');
  const reopenStatus=e('p',null,'muted');reopenStatus.setAttribute('role','status');
  function reopenButton(row){
    if(!row.origin)return e('span','旧记录：未保存重开信息','muted');
    const b=btn('打开原局面',()=>{if(!b.hasAttribute('aria-disabled'))reopenReport(row.origin,b,reopenStatus);});
    b.setAttribute('aria-label','打开原局面 '+(row.board||'翻前')+' · '+row.bet+' BB');
    return b;
  }
  const modes=flex('study-report-mode');
  modes.setAttribute('role','group');modes.setAttribute('aria-label','报告显示方式');
  const displays=[['table','表格'],['chart','图表'],['groups','分组']];
  if(textureAvailable)displays.push(['texture','牌面纹理']);
  const options=displays.map(([mode,label])=>btn(label,()=>{reportFilters.display=mode;refresh();}));
  modes.append(...options);
  const clearGroup=()=>{reportFilters.pot=null;reportFilters.configuration=null;};
  const clearOnlyGroup=btn('移除分组筛选',()=>{clearGroup();refresh();bet.focus();});
  const groupFilter=e('p',null,'study-report-group-filter');
  const groupFilterRow=flex('study-report-controls',groupFilter,clearOnlyGroup);
  const textureFilter=e('p',null,'study-report-group-filter');
  const clearTexture=btn('移除纹理筛选',()=>{reportFilters.texture=null;refresh();options.at(-1)?.focus();});
  const textureFilterRow=flex('study-report-controls',textureFilter,clearTexture);
  const reset=btn('清除筛选',()=>{reportFilters.board='';reportFilters.bet=null;reportFilters.texture=null;clearGroup();board.value='';bet.value='';refresh();board.focus();});
  let groupedCsv='';
  const exportGroups=btn('导出当前分组 CSV',()=>{
    if(!groupedCsv)return;
    const url=URL.createObjectURL(new Blob([groupedCsv],{type:'text/csv;charset=utf-8'}));
    const link=e('a');link.href=url;link.download='river-workbench-study-groups.csv';
    document.body.append(link);
    try{link.click();}finally{link.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);}
  });
  board.oninput=()=>{reportFilters.board=board.value;refresh();};
  bet.onchange=()=>{reportFilters.bet=bet.value===''?null:Number(bet.value);clearGroup();refresh();};
  function refresh(){
    for(const [i,control] of options.entries())aria(control,reportFilters.display===displays[i][0]);
    groupFilterRow.hidden=reportFilters.configuration===null;
    groupFilter.textContent=groupFilterRow.hidden?'':'当前分组：底池 '+reportFilters.pot+' BB · '+reportConfigLabels[reportFilters.configuration];
    textureFilterRow.hidden=!reportFilters.texture;
    textureFilter.textContent=reportFilters.texture?'当前纹理：'+reportFilters.texture.label:'';
    const {rows,mean,count}=localReportRows(stored,study.street,n.id,{...reportFilters,texture:reportFilters.texture?.key??null});
    summary.textContent=rows.length+' / '+count+' 条 · 等权平均 '+pct(mean);
    reset.disabled=!reportFilters.board&&reportFilters.bet===null&&!reportFilters.texture&&reportFilters.configuration===null;
    groupedCsv='';
    exportGroups.hidden=reportFilters.display!=='groups';
    exportGroups.disabled=true;
    shown.replaceChildren();
    if(!rows.length){
      shown.append(e('p',count?'没有符合当前筛选的本地记录。可清除筛选后查看全部。':'当前街道和动作节点尚无可统计的本地记录。先回到策略界面打开局面。','study-report-empty'));
      return;
    }
    if(reportFilters.display==='texture'){
      const textures=localReportTextures(rows,study.street);
      const textureRows=textures.groups.map(g=>{
        const open=btn('查看记录',()=>{
          reportFilters.texture={key:g.key,label:g.label,street:study.street};reportFilters.display='table';
          refresh();(shown.querySelector('button')??clearTexture).focus();
        });
        open.setAttribute('aria-label','查看纹理记录：'+g.label);
        return [g.label,g.count,pct(g.mean),open];
      });
      shown.append(e('p','只按当前街已记录的公共牌分类。等权平均用于描述本地样本，不比较纹理的因果效果。'
        +(textures.unclassified?' 另有 '+textures.unclassified+' 条牌面无法分类。':''),'muted'));
      if(textureRows.length)shown.append(table(['公共牌纹理','记录数',n.actions[1]+'等权平均','打开'],textureRows));
      return;
    }
    if(reportFilters.display==='groups'){
      const groups=localReportGroups(rows,study.street);
      groupedCsv=localReportGroupsCsv(groups,study.street,n.id,rows.length,count);
      exportGroups.disabled=false;
      const grouped=groups.map(g=>{
        const open=btn('查看记录',()=>{
          Object.assign(reportFilters,{bet:g.bet,pot:g.pot,configuration:g.configuration,display:'table'});
          bet.value=String(g.bet);refresh();
          (shown.querySelector('button')??clearOnlyGroup).focus();
        });
        open.setAttribute('aria-label','查看记录：底池 '+g.pot+' BB，下注 '+g.bet+' BB，'+reportConfigLabels[g.configuration]);
        return [g.pot,g.bet,reportConfigLabels[g.configuration],g.count,study.street==='preflop'?'—':g.boardCount,pct(g.mean),open];
      });
      shown.append(e('p','按起始底池、配置的下注尺寸及锁定状态分组。样本数和不同公共牌路径分别计数；不保证组内范围相同，不能用各组均值判断下注尺寸的因果效果。CSV 使用 0–1 频率，并分别记录分组、当前筛选、当前节点的样本数。','muted'),
        table(['底池 (BB)','下注 (BB)','原配置','记录','不同牌面路径',n.actions[1]+'等权平均','打开'],grouped));
      return;
    }
    if(reportFilters.display==='table'){
      shown.append(table(['牌面','底池 / 下注 BB',n.actions[1],'NashConv','配置','打开'],rows.map(r=>[r.board||'翻前',r.pot+' / '+r.bet,pct(r.frequency),bb(r.nashConv),reportConfigLabels[r.origin?(r.locked?'locked':'unlocked'):'unverified'],reopenButton(r)])));
      return;
    }
    const chart=e('ol',null,'study-report-chart');
    chart.setAttribute('aria-label',n.actions[1]+'频率');
    for(const row of rows){
      const marker=e('i');marker.style.width=(row.frequency*100)+'%';
      const bar=flex('study-report-bar',marker);bar.setAttribute('aria-hidden','true');
      const item=e('li');item.append(e('span',(row.board||'翻前')+' · '+row.bet+' BB'),bar,e('span',pct(row.frequency)),reopenButton(row));chart.append(item);
    }
    shown.append(chart);
  }
  refresh();
  return flex('study-report',
    flex('study-report-head',flex('',e('p','STUDY / REPORTS','eyebrow'),e('h2',title),e('p',streetLabel[study.street]+' · '+n.title,'muted')),
      flex('study-report-controls',modes,btn('返回原研究视图',onReturn))),
    flex('study-report-controls',board,bet,reset,exportGroups),groupFilterRow,textureFilterRow,summary,reopenStatus,shown,
    e('p','只统计当前浏览器访问过的同一街道、同一节点，按记录等权平均；不是全牌面或发牌概率加权报告。','muted'));
}
function breakdown(n){
  const buckets=groups(n.hands), rows=[];
  for(const [key,test] of [['对子',h=>h.length===2],['同花',h=>h.endsWith('s')],['非同花',h=>h.endsWith('o')]]){
    const pool=[...buckets].filter(([k])=>test(k)).map(([,v])=>v);
    const w=pool.reduce((s,o)=>s+o.weight,0), f=w?pool.reduce((s,o)=>s+o.pos,0)/w:null;
    rows.push([key,pool.reduce((s,o)=>s+o.n,0),pct(w/n.reach),pct(f),freqBar(f,n.actions.map(a=>actionColor[a]))]);
  }
  return flex('',table(['底牌类别','组合','到达权重',n.actions[1],'策略拆分'],rows),e('p','按底牌是否为对子、同花或非同花分解，不分析所有牌型纹理。','muted'));
}
function filterStudyCombos(hands,value){
  const query=value.trim().toLowerCase();
  return query?hands.filter(h=>h.combo.toLowerCase().includes(query)||h.hand.toLowerCase().includes(query)):hands;
}
const studySuitLabels={s:'黑桃 ♠',h:'红桃 ♥',d:'方块 ♦',c:'梅花 ♣'};
function studySuitHands(hands,{high='',low=''}={}){
  if(!high&&!low)return hands;
  const rank='23456789TJQKA';
  return hands.filter(({combo})=>{
    const m=/^([2-9TJQKA])([shdc])\s*([2-9TJQKA])([shdc])$/i.exec(combo);
    if(!m)return false;
    const a=m[2].toLowerCase(),b=m[4].toLowerCase();
    const r=rank.indexOf(m[1].toUpperCase())-rank.indexOf(m[3].toUpperCase());
    const match=(x,y)=>(!high||x===high)&&(!low||y===low);
    // Equal ranks have no natural high card: either orientation may satisfy the filters.
    return r>0?match(a,b):r<0?match(b,a):match(a,b)||match(b,a);
  });
}
const studyMadeNames=['高牌','一对','两对','三条','顺子','同花','葫芦','四条','同花顺'];
const studyDrawNames={flush:'同花听牌',straight:'顺子听牌'};
// Highest straight first; the wheel uses ace as the low card.
const studyStraightMasks=[...Array.from({length:9},(_,i)=>0b11111<<(8-i)),0b1000000001111];
function studyRankMask(list){
  return list.reduce((mask,card)=>mask|1<<(12-(card>>2)),0);
}
function studyImmediateDraw(board,hole,kind){
  if((board.length!==3&&board.length!==4)||!Object.hasOwn(studyDrawNames,kind))return false;
  if(kind==='flush'){
    const count=[0,0,0,0];
    for(const card of [...board,...hole])count[card%4]++;
    // Exactly four cards of that suit and at least one from the player's hand.
    return hole.some(card=>count[card%4]===4);
  }
  const publicRanks=studyRankMask(board), allRanks=publicRanks|studyRankMask(hole);
  if(studyStraightMasks.some(window=>(allRanks&window)===window))return false;
  return studyStraightMasks.some((window,index)=>{
    const missing=window&~allRanks;
    if(!missing||(missing&(missing-1))!==0)return false;
    // Reject a straight the updated board can supply at this height or higher.
    const nextPublic=publicRanks|missing;
    const publicBest=studyStraightMasks.findIndex(line=>(nextPublic&line)===line);
    return publicBest===-1||publicBest>index;
  });
}
function studyMadeBoard(street,board){
  const size={flop:3,turn:4,river:5}[street];
  if(!Number.isInteger(size))return null;
  try {
    // Limit classification to the public cards for this street.
    const visible=cards(board).slice(0,size);
    return visible.length===size?visible:null;
  } catch{return null;}
}
function studyMadeHands(hands,category,board,draw=''){
  const filterMade=category!=null&&category!=='';
  if(!filterMade&&!draw)return hands;
  if(!board||filterMade&&!Object.hasOwn(studyMadeNames,category))return [];
  return hands.filter(({combo,reach})=>{
    if(!Number.isFinite(reach)||reach<=0)return false;
    try {
      const hole=cards(combo);
      if(hole.length!==2||hole.some(c=>board.includes(c)))return false;
      // The existing evaluator packs category before five base-15 tiebreak digits.
      return (!draw||studyImmediateDraw(board,hole,draw))&&
        (!filterMade||Math.floor(score([...board,...hole])/15**5)===Number(category));
    }catch{return false;}
  });
}
function studyBeforeActionHands(n,suits,category,board,draw){
  return studyMadeHands(studySuitHands(n.hands,suits),category,board,draw);
}
function studySuitFrequency(n,suits,category='',board=null,draw=''){
  if(!suits?.high&&!suits?.low&&category===''&&!draw)return n.frequency;
  let weight=0,sum=0;
  for(const h of studyBeforeActionHands(n,suits,category,board,draw)){
    if(!Number.isFinite(h.reach)||h.reach<=0||!Number.isFinite(h.p))continue;
    weight+=h.reach;sum+=h.reach*h.p;
  }
  return weight?sum/weight:null;
}
// The classic model has exactly two ordered actions: passive first, active second.
function studyActionSelection(n){
  const selected=study.selectedActions;
  return !study.terminal&&selected?.node===n&&n.actions.length===2?selected.ids:[];
}
function studyActionHands(n){
  const matching=studyBeforeActionHands(n,study.suits,study.madeHand,studyMadeBoard(study.street,study.config?.board),study.drawHand), ids=studyActionSelection(n);
  if(!ids.length)return matching;
  return matching.flatMap(h=>{
    if(!Number.isFinite(h.reach)||h.reach<=0||!Number.isFinite(h.p)||h.p<0||h.p>1)return [];
    const probability=ids.reduce((sum,id)=>sum+(id===0?1-h.p:h.p),0);
    return probability>0?[{...h,reach:h.reach*probability}]:[];
  });
}
function toggleStudyAction(n,id){
  if(study.terminal||n.actions.length!==2||!(id===0||id===1))return;
  const previous=studyActionSelection(n);
  study.selectedActions={node:n,ids:previous.includes(id)?previous.filter(x=>x!==id):[...previous,id]};
  renderStudy();
}
function studyHasEquity(h){
  return Number.isFinite(h.equity)&&Number.isFinite(h.reach)&&h.reach>0;
}
function charts(hands){
  const bins=Array.from({length:10},()=>({n:0,mass:0}));
  for(const h of hands)if(studyHasEquity(h)){const b=bins[Math.min(9,Math.max(0,Math.floor(10*h.equity)))];b.mass+=h.reach;b.n++;}
  const total=bins.reduce((s,x)=>s+x.mass,0), max=Math.max(...bins.map(x=>x.mass),1e-9);
  if(!total)return e('p','所选范围没有可用的摊牌权益数据。','muted');
  return flex('',e('p','摊牌权益区间 · 长度按到达权重缩放。权益按未行动范围计算，并非行动后条件权益。','muted'),
    flex('tick-list',...bins.map((b,i)=>{const bar=e('i');bar.style.width=(b.mass/max*100)+'%';
      return flex('tick',e('span',i*10+'–'+(i+1)*10+'%'),flex('',bar),e('span',total?pct(b.mass/total):'—'));
    })));
}
function studyActionBreakdown(n){
  const color=n.actions.map(a=>actionColor[a]??'#386d52');
  const freq=studySuitFrequency(n,study.suits,study.madeHand,studyMadeBoard(study.street,study.config?.board),study.drawHand);
  const selected=studyActionSelection(n);
  const boxes=flex('split-actions',...n.actions.map((label,i)=>{
    const box=tone(btn('',()=>toggleStudyAction(n,i),'freq-panel study-action-filter'),color[i]);
    box.append(e('strong',label),e('span',pct(freq==null?null:i?freq:1-freq)));
    box.setAttribute('aria-label','筛选动作：'+label);
    box.setAttribute('aria-controls','studyBody detailBody');
    box.dataset.studyAction=String(i);
    aria(box,selected.includes(i));
    box.disabled=!!study.terminal||n.actions.length!==2||freq==null&&!selected.includes(i);
    return box;
  }));
  boxes.setAttribute('role','group');boxes.setAttribute('aria-label','按动作筛选（频率为筛选动作前）');
  const reset=selected.length?btn('清除动作筛选',()=>{
    study.selectedActions=null;renderStudy();
    const key=String(selected[0]);
    ([...$$('#studyClassic [data-study-action]')].find(x=>x.dataset.studyAction===key&&x.getClientRects().length))?.focus({preventScroll:true});
  },'study-action-clear'):null;
  return [boxes,freqBar(freq,color),...(reset?[reset]:[])];
}
function studyNodeContext(n){
  const cfg=study.config, ids=studyActionSelection(n);
  return flex('summary-strip',e('b',n.title),e('span',cfg.stack+' BB 有效'),e('span',cfg.pot+' BB 底池'),e('span',study.chosen??'全部手牌'),
    ...(ids.length?[e('span','动作后：'+ids.map(id=>n.actions[id]).join(' / ')+'；组合按动作概率加权')]:[]),
    ...(study.madeHand&&studyMadeNames[study.madeHand]?[e('span','已成牌：'+studyMadeNames[study.madeHand])]:[]),
    ...(study.drawHand&&studyDrawNames[study.drawHand]?[e('span','听牌：'+studyDrawNames[study.drawHand])]:[]),
    ...(study.suits?.high||study.suits?.low?[e('span','花色：大牌 '+(studySuitLabels[study.suits.high]??'不限')+' / 小牌 '+(studySuitLabels[study.suits.low]??'不限'))]:[]));
}
const studyWideLayout=window.matchMedia('(min-width: 1100px)');
function syncStudySidebar(){
  const compact=studyWideLayout.matches&&$('#studyClassic').hasAttribute('data-compact-matrix');
  const context=$('#studyDesktopContext'), note=$('#studyStatus'), grid=$('#studyClassic > .study-grid');
  context.hidden=!compact;
  if(compact&&note.parentNode!==context)context.append(note);
  if(!compact&&note.parentNode===context)grid.before(note);
}
studyWideLayout.addEventListener('change',syncStudySidebar);
function showStudyTable(n){
  const cfg=study.config;
  const model=classicTableState({street:study.street,cfg,id:n.id,board:safeCards(cfg.board),terminal:study.terminal});
  const panel=e('section',null,'study-table-view');
  panel.setAttribute('aria-label','当前研究牌桌');
  const seats=model.seats.map(seat=>{
    const view=flex('study-table-seat',e('strong',seat.label));
    if(seat.active){view.classList.add('active');view.append(e('span','行动中','study-table-actor'));}
    view.append(e('span','本街已投入：'+bb(seat.committed)),e('span','模型剩余筹码：'+bb(seat.remaining)));
    return view;
  });
  const board=flex('study-table-board',e('strong',streetLabel[study.street]),
    model.board.length?cardRow(model.board):e('span',model.preflop?'尚未发公共牌':'公共牌未提供','muted'));
  const metrics=e('dl',null,'study-table-metrics');
  function metric(label,value){const item=flex('study-table-metric',e('dt',label),e('dd',value));metrics.append(item);}
  metric('局面起始底池',bb(model.openingPot));
  metric('当前模型底池',bb(model.currentPot));
  metric('局面起始有效筹码',bb(model.effective));
  if(model.call!==null){metric('跟注额',bb(model.call));metric('底池赔率',pct(model.potOdds));}
  const notice=model.terminal?'当前行动线已结束；该示例不提供终局筹码。':model.preflop
    ?'翻前是两个教学范围；盲注未分配到各位置，不推算逐座筹码或底池赔率。'
    :study.street==='river'?'筹码与底池以此河牌双人模型为准。':'只显示此街教学模型中的投入；未建模两方实际剩余筹码。';
  panel.append(board,flex('study-table-seats',...seats),metrics,e('p',notice,'muted'));
  return panel;
}
function showClassicEVCompare(n,chosen,metric,summary,actionNote){
  const back=btn('返回组合表',()=>{
    study.detail='table';renderStudy();($('#detailBody [data-study-compare-entry]')??$('#detailTabs [data-detail=table]'))?.focus();
  });
  const heading=e('h3','对比 EV · 单个组合');
  const shell=flex('study-combo-compare',heading,
    e('p',metric==='EV'?'当前河牌 CFR 模型，同一底牌、同一决策点。':'当前街道的教学代理 EV，同一底牌、同一决策点；不是 GTO 求解结果。','muted'));
  if(!study.chosen||!chosen.length||study.terminal){
    study.evCombo='';
    shell.append(e('p',study.terminal?'当前行动线已结束，不能比较决策。':
      !study.chosen?'请先在策略矩阵选择一个牌型。':'当前牌型在此节点和筛选条件下没有到达组合。','muted'),back);
    return [summary,shell];
  }
  const combo=e('select');
  combo.setAttribute('aria-label','选择对比 EV 的精确组合');
  const placeholder=e('option','选择精确组合');placeholder.value='';
  combo.append(placeholder);
  for(const value of chosen){
    const option=e('option',value.combo);
    option.value=value.combo;combo.append(option);
  }
  combo.value=chosen.some(h=>h.combo===study.evCombo)?study.evCombo:'';
  const result=flex('study-combo-compare-result');
  result.setAttribute('aria-live','polite');
  const draw=()=>{
    const selected=chosen.find(h=>h.combo===combo.value);
    study.evCombo=selected?.combo??'';
    if(!selected){
      result.replaceChildren(e('p','请选择带具体花色的两张底牌；这里不把同类牌的均值当作组合 EV。','muted'));
      return;
    }
    const {left,right,delta}=compareClassicComboEV(selected);
    const rows=e('dl');
    for(const [label,value] of [[n.actions[0],bb(left)],[n.actions[1],bb(right)],[n.actions[1]+' − '+n.actions[0],formatClassicDelta(delta)]]){
      rows.append(flex('study-combo-compare-row',e('dt',label),e('dd',value)));
    }
    result.replaceChildren(cardRow(safeCards(selected.combo)),rows,
      e('p',delta===null?'至少一个动作没有可用数值，不能计算差值。':'正值表示第二个动作的'+metric+'较高，负值表示第一个较高。保留三位小数，不是策略频率或跨街实际盈亏。','muted'));
  };
  combo.onchange=draw;
  const label=e('label','精确组合');label.append(combo);
  shell.append(label,result,back);draw();
  return [summary,...(actionNote?[actionNote]:[]),shell];
}
function showStudyRangeExport(n,chosen,actionNote){
  const panel=e('details',null,'study-range-export');
  panel.open=!!study.rangeExportOpen;
  panel.ontoggle=()=>{if(panel.isConnected)study.rangeExportOpen=panel.open;};
  panel.append(e('summary','导出范围'));
  const {text,count}=study.terminal?{text:'',count:0}:classicRangeExport(chosen,study.config.board,{cards,cardText});
  if(!count){
    panel.append(e('p',study.terminal?'当前行动线已结束，没有可导出的决策范围。':'当前节点与筛选条件没有可导出的已知组合。','muted'));
    return panel;
  }
  const labels=studyActionSelection(n).map(id=>n.actions[id]);
  const format=actionNote?'动作后的组合权重＝动作前到达权重 × 所选动作频率之和。':'未选择动作：导出动作前到达权重。';
  const help=e('p',format+' 保留原权重，不重新归一化；不等于组合的动作频率。采用「精确组合:权重」格式。','muted');
  const output=e('textarea');output.rows=4;output.readOnly=true;output.spellcheck=false;
  output.value=text;output.setAttribute('aria-label','Study 精确组合范围文本');output.style.width='100%';output.style.minWidth='0';
  const status=e('p',null,'muted');status.setAttribute('role','status');
  const copy=btn('复制范围',async()=>{
    let clipboard;
    try{clipboard=globalThis.navigator?.clipboard;}catch{}
    const copied=await copyClassicRange(output.value,clipboard);
    if(!panel.isConnected)return;
    if(copied){status.textContent='已复制 '+count+' 个精确组合。';return;}
    status.textContent='无法直接写入剪贴板，已选中文本，可按 Ctrl+C 或 Command+C 复制。';
    output.focus();output.select();
  });
  const scope=(study.chosen?'牌型 '+study.chosen:'全部牌型')+(labels.length?' · '+labels.join(' / '):'');
  panel.append(e('p','上次已计算的局面 · '+scope+' · '+count+' 个精确组合。沿用牌型、花色、已成牌、听牌和动作筛选；不使用文字搜索。','muted'),help,output,copy,status);
  return panel;
}
function showDetail(n,view=study.tab){
  const cfg=study.config, chosen=studyActionHands(n).filter(x=>!study.chosen||x.hand===study.chosen);
  const color=n.actions.map(a=>actionColor[a]??'#386d52');
  const summary=studyNodeContext(n);
  const metric=study.street==='river'?'EV':'代理 EV';
  const actionNote=studyActionSelection(n).length?e('p','本方组合权重 = 动作前到达权重 × 所选动作频率之和。个体策略、EV 和摊牌权益仍采用原节点值，未重新求解。','muted'):null;
  if(study.detail==='compare')return showClassicEVCompare(n,chosen,metric,summary,actionNote);
  if(study.detail==='equity')return [summary,...(actionNote?[actionNote]:[]),charts(chosen)];
  if(study.detail==='felt')return [showStudyTable(n)];
  if(study.detail==='table'){
    const back=view==='strategy'&&study.chosen?btn('返回 '+study.chosen+' 牌型',()=>{
      const cell=$('#studyBody [data-study-hand="'+study.chosen+'"]');
      cell?.focus();
    },'study-combo-return'):null;
    if(!chosen.length)return [summary,e('p','这个节点或牌型没有到达组合。','muted'),...(back?[back]:[])];
    const compare=study.chosen&&!study.terminal?btn('对比 EV',()=>{
      study.detail='compare';renderStudy();$('#detailBody select')?.focus();
    }):null;
    if(compare)compare.setAttribute('data-study-compare-entry','');
    const combos=flex('study-combo-table');
    combos.tabIndex=0;
    combos.setAttribute('role','region');
    combos.setAttribute('aria-label','组合表，可横向滚动');
    const pageSize=30, lastPage=Math.ceil(chosen.length/pageSize)-1;
    let pageIndex=0;
    const count=e('span',null,'muted');
    count.setAttribute('role','status');
    const previous=btn('上一页',()=>go(-1,previous,next));
    const next=btn('下一页',()=>go(1,next,previous));
    const paging=flex('study-combo-pagination',previous,count,next);
    paging.setAttribute('role','group');
    paging.setAttribute('aria-label','组合表分页');
    function redraw(){
      const start=pageIndex*pageSize, end=Math.min(start+pageSize,chosen.length);
      combos.replaceChildren(table(['组合',n.actions[0],n.actions[1],n.actions[0]+' '+metric,n.actions[1]+' '+metric,'权益'],
        chosen.slice(start,end).map(h=>[h.combo,pct(1-h.p),pct(h.p),bb(h.ev?.[0]),bb(h.ev?.[1]),pct(h.equity)])));
      count.textContent='第 '+(start+1)+'–'+end+' 个，共 '+chosen.length+' 个组合';
      previous.disabled=pageIndex===0;next.disabled=pageIndex===lastPage;
    }
    function go(delta,used,fallback){
      const target=pageIndex+delta;
      if(target<0||target>lastPage)return;
      pageIndex=target;redraw();
      (used.disabled?fallback:used).focus({preventScroll:true});
    }
    redraw();
    return [summary,...(actionNote?[actionNote]:[]),...(compare?[compare]:[]),combos,...(lastPage?[paging]:[]),...(back?[back]:[])];
  }
  const detailSection=(id,label)=>{
    const x=btn(label,()=>{study.subset=id;renderStudy();});
    x.dataset.studyReview=id;aria(x,study.subset===id);return x;
  };
  const controls=flex('study-review-nav',
    flex('study-review-segments',detailSection('hands','手牌'),detailSection('summary','摘要'),detailSection('filters','筛选')),
    detailSection('blockers','阻断牌'));
  controls.setAttribute('role','group');controls.setAttribute('aria-label','研究详情');
  const content=[];
  if(study.subset==='summary'){
    const mass=chosen.reduce((s,h)=>s+h.reach,0);
    const avg=mass?chosen.reduce((s,h)=>s+h.p*h.reach,0)/mass:null;
    content.push(flex('facts',e('span','组合 '+chosen.length),e('span',actionNote?'匹配权重 '+pct(n.reach>0?mass/n.reach:null):'到达 '+pct(n.reach)),e('span','所选主动 '+pct(avg)),e('span','NashConv '+bb(study.result.nashConv)),e('span',study.result.cfg?.lock?'节点锁定':'未锁定')),e('p',study.result.note??(cfg.lock?'NashConv 相对于未锁定原游戏。':'双方最佳反应改进量之和，仅针对当前简化河牌树。'),'muted'));
    content.push(showStudyRangeExport(n,chosen,actionNote));
  }else if(study.subset==='blockers'){
    const blocked=safeCards(cfg.board);
    const side=n.id==='oop'||n.id==='oopFacingBet'?'oop':'ip', before=rangeStats(cfg[side],'');
    const after=rangeStats(cfg[side],cfg.board);
    const blockedRows=grid.flatMap(k=>(before.get(k)?.n??0)>(after.get(k)?.n??0)?[[k,before.get(k).n,after.get(k)?.n??0,before.get(k).n-(after.get(k)?.n??0)]]:[]);
    content.push(cardRow(blocked),table(['牌类','牌面前组合','合法组合','公共牌阻断'],blockedRows),e('p','这里只列公共牌排除的组合；双方底牌冲突也已在求解中排除。','muted'));
  }else {
    const results=flex('study-combo-results');
    const count=e('p',null,'muted study-combo-results-count');
    count.setAttribute('role','status');
    const refresh=()=>{
      const visible=study.subset==='filters'?filterStudyCombos(chosen,study.search):chosen;
      const list=visible.slice().sort((a,b)=>b.reach-a.reach).slice(0,study.chosen?16:18);
      results.replaceChildren(list.length?flex('combo-grid',...list.map(h=>{
        const parts=safeCards(h.combo);
        return flex('combo-card',cardRow(parts),e('span',h.hand),freqBar(h.p,color),classicComboActions(n.actions,h,metric,color));
      })):e('p','这个节点或筛选下没有到达组合。','muted'));
      count.textContent=visible.length
        ? `显示到达权重最高的 ${list.length} / ${visible.length} 个组合。`
        : '0 个匹配组合。';
    };
    if(study.subset==='filters'){
      const find=e('input');find.type='search';find.placeholder='如 As、AKs';find.value=study.search;find.setAttribute('aria-label','找组合或牌型');
      const clear=btn('清除筛选',()=>{find.value='';update();find.focus();});
      const update=()=>{study.search=find.value;clear.disabled=!study.search;refresh();};
      clear.disabled=!study.search;
      find.oninput=update;
      content.push(flex('study-review-search',find,clear));
      const suitControl=(field,label)=>{
        const select=e('select');select.dataset.studySuit=field;select.setAttribute('aria-label',label);
        for(const [key,text] of [['','不限'],...Object.entries(studySuitLabels)]){
          const o=e('option',text);o.value=key;o.selected=(study.suits?.[field]??'')===key;select.append(o);
        }
        select.onchange=()=>{study.suits[field]=select.value;renderStudy();};
        const wrap=e('label',label);wrap.append(select);return wrap;
      };
      const reset=btn('清除花色',()=>{
        study.suits={high:'',low:''};renderStudy();
        $('#detailBody [data-study-suit=high]')?.focus({preventScroll:true});
      });
      reset.disabled=!study.suits?.high&&!study.suits?.low;
      content.push(flex('study-suit-filters',suitControl('high','大牌花色'),suitControl('low','小牌花色'),reset),
        e('p','花色联动策略矩阵及动作频率，按匹配组合的到达权重计算；对子可按任一顺序匹配。文字仅筛选组合列表。','muted'));
      const board=studyMadeBoard(study.street,cfg.board);
      if(board){
        const made=e('select');made.setAttribute('data-study-made','');made.setAttribute('aria-label','已成牌类别');
        for(const [id,label] of [['','不限'],...studyMadeNames.map((name,i)=>[String(i),name])]){
          const o=e('option',label);o.value=id;o.selected=(study.madeHand??'')===id;made.append(o);
        }
        made.onchange=()=>{study.madeHand=made.value;study.chosen=null;renderStudy();};
        const wrap=e('label','已成牌类别');wrap.append(made);
        const resetMade=btn('清除牌型类别',()=>{
          study.madeHand='';renderStudy();$('#detailBody [data-study-made]')?.focus({preventScroll:true});
        });
        resetMade.disabled=!study.madeHand;
        content.push(flex('study-made-filter',wrap,resetMade),
          e('p','按当前街道的公共牌和两张底牌判定最佳五张牌型。可与花色及动作叠加。','muted'));
        if(board.length<5){
          const draw=e('select');draw.setAttribute('data-study-draw','');draw.setAttribute('aria-label','听牌类别');
          for(const [id,label] of [['','不限'],...Object.entries(studyDrawNames)]){
            const o=e('option',label);o.value=id;o.selected=(study.drawHand??'')===id;draw.append(o);
          }
          draw.onchange=()=>{study.drawHand=draw.value;study.chosen=null;renderStudy();};
          const drawWrap=e('label','听牌类别');drawWrap.append(draw);
          const resetDraw=btn('清除听牌筛选',()=>{
            study.drawHand='';renderStudy();$('#detailBody [data-study-draw]')?.focus({preventScroll:true});
          });
          resetDraw.disabled=!study.drawHand;
          content.push(flex('study-made-filter study-draw-filter',drawWrap,resetDraw),
            e('p','仅匹配下一张公共牌可直接完成、且用到至少一张底牌的顺子或同花。排除已完成的同类牌和纯公共牌成牌。不含后门听牌，也不表示一定获胜。','muted'));
        }
      }else {
        if(study.street!=='preflop')content.push(e('p','当前街道缺少合法公共牌，无法筛选已成牌。','muted'));
      }
    }
    refresh();
    content.push(count,results);

  }
  return [flex('study-review-overview',summary,flex('study-inline-actions',...studyActionBreakdown(n)),controls,flex('study-review-content',...(actionNote?[actionNote]:[]),...content))];
}
async function retryMissingStudy(){
  if(study.busy||getNode())return;
  const nav=navEpoch, attempt=run+1;
  const progress=$('#studyStatus');
  progress.tabIndex=-1;progress.focus({preventScroll:true});
  await loadStudy();
  if(nav!==navEpoch||attempt!==run||document.activeElement!==progress)return;
  if(!getNode())$('#studyBody [data-study-retry]')?.focus({preventScroll:true});
  else $('#studyTabs [aria-pressed="true"]')?.focus({preventScroll:true});
}
function missingStudy(view){
  const isReport=view==='reports';
  const shell=flex(isReport?'study-report':'study-empty');
  if(isReport)shell.append(e('h2','局面报告'));
  shell.append(e('p',study.busy?(isReport?'正在读取当前局面…':'正在计算策略…')
    :(isReport?'当前局面无可报告的决策节点。':'当前局面暂无策略。'),isReport?'study-report-empty':'muted'));
  if(!study.busy){
    const retry=btn('重试计算当前局面',retryMissingStudy);
    retry.setAttribute('data-study-retry','');
    shell.append(retry);
  }
  if(isReport)shell.append(btn('返回原研究视图',returnToClassicStudy));
  return shell;
}
function renderStudy(){
  syncClassicConfigNotice();
  const view=classicStudyView(study.tab,studyRoute);
  const oldMatrix=$('#studyBody [data-classic-matrix]');
  const scrollByView=study.matrixScrollByView??(study.matrixScrollByView=new Map());
  if(oldMatrix)scrollByView.set(oldMatrix.dataset.classicMatrix,oldMatrix.scrollLeft);
  const matrixScroll=scrollByView.get(view)??0;
  const hadMatrixFocus=!!$('#studyBody [data-keyboard-matrix] .cell:focus');
  const suitFocus=$('#detailBody [data-study-suit]:focus')?.dataset.studySuit;
  const madeFocus=!!$('#detailBody [data-study-made]:focus');
  const drawFocus=!!$('#detailBody [data-study-draw]:focus');
  const reviewFocus=$('#detailBody [data-study-review]:focus')?.dataset.studyReview;
  const actionFocus=$('#studyClassic [data-study-action]:focus')?.dataset.studyAction;
  const compact=study.mode==='cash'&&study.street==='preflop'&&view==='strategy';
  $('#studyClassic').toggleAttribute('data-compact-matrix',compact);
  syncStudySidebar();
  renderRail();
  $$('[data-study]').forEach(x=>aria(x,x.dataset.study===view));
  $$('[data-detail]').forEach(x=>aria(x,x.dataset.detail===(study.detail==='compare'?'table':study.detail)));
  const node=getNode(), mode=study.street==='river'?'河牌 CFR':'启发式 · 非 GTO';
  if(study.evNode!==node){study.evNode=node;study.evCombo='';}
  if(study.selectedActions&&(study.selectedActions.node!==node||study.terminal))study.selectedActions=null;
  const classificationBoard=(study.madeHand||study.drawHand)&&node?studyMadeBoard(study.street,study.config?.board):null;
  if(study.madeHand&&node&&!classificationBoard)study.madeHand='';
  if(study.drawHand&&node&&(!classificationBoard||classificationBoard.length===5))study.drawHand='';
  $('#provBadge').textContent=mode;
  const desktopContext=$('#studyDesktopContext');
  desktopContext.querySelector('.summary-strip')?.remove();
  if(compact&&node)desktopContext.prepend(studyNodeContext(node));
  $('#studyDesktopActions').hidden=!compact||!node;
  replace('#studyDesktopActions',...(compact&&node?[e('h2','动作'),...studyActionBreakdown(node)]:[]));
  if(!node){
    replace('#studyBody',missingStudy(view));replace('#detailBody',e('p','完成计算后显示当前节点的动作频率和组合同类数据。','muted'));return;
  }
  const body=view==='strategy'||view==='ranges'?studyMatrix(node,view):view==='breakdown'?breakdown(node):reportPane(node);
  const jump=view==='strategy'&&study.chosen?btn('查看 '+study.chosen+' 组合',()=>{
    if(study.detail!=='table'){study.detail='table';renderStudy();}
    const detail=$('#detailBody'), topBar=$('header.top');
    if(topBar)detail.style.setProperty('--study-top-bar-height',Math.ceil(topBar.getBoundingClientRect().height)+'px');
    detail.tabIndex=-1;detail.focus({preventScroll:true});detail.scrollIntoView({block:'start'});
  },'study-mobile-combo-jump'):null;
  replace('#studyBody',body,...(jump?[jump]:[]));
  const newMatrix=$('#studyBody [data-classic-matrix]');
  if(newMatrix)newMatrix.scrollLeft=matrixScroll;
  replace('#detailBody',...showDetail(node,view));
  if(hadMatrixFocus)$('#studyBody [data-keyboard-matrix] .cell[tabindex="0"]')?.focus({preventScroll:true});
  if(suitFocus)$('#detailBody [data-study-suit='+suitFocus+']')?.focus({preventScroll:true});
  if(madeFocus)$('#detailBody [data-study-made]')?.focus({preventScroll:true});
  if(drawFocus)$('#detailBody [data-study-draw]')?.focus({preventScroll:true});
  if(reviewFocus)$('#detailBody [data-study-review='+reviewFocus+']')?.focus({preventScroll:true});
  if(actionFocus!==undefined)$(`#${compact?'studyDesktopActions':'detailBody'} [data-study-action="${actionFocus}"]`)?.focus({preventScroll:true});
}

const planKey='rw-v3-study-plans', analysisLedgerKey='rw-v3-import-log';
const plans=get(planKey);
let planFilter='all';
const spotProgressKey='rw-v1-spot-progress';
function writeStudyProgress(key,value){
  try{localStorage.setItem(key,JSON.stringify(value));return true;}catch{return false;}
}
const planDestinations=new Map([
  ['study',['策略研究','study','study']],
  ['spot',['本周局面','study','spot']],
  ['trainer',['决策训练','practice','trainer']],
  ['range',['范围构建','practice','range']],
]);
function planDestinationPicker(value='',label='计划打开的页面'){
  const picker=e('select');picker.setAttribute('aria-label',label);
  const none=e('option','不关联页面');none.value='';picker.append(none);
  for(const [id,[title]] of planDestinations){
    const option=e('option',title);option.value=id;picker.append(option);
  }
  picker.value=planDestinations.has(value)?value:'';
  return picker;
}
function planDestinationLink(item){
  const target=planDestinations.get(item.destination);
  if(!target)return null;
  const [title,view,sub]=target, link=e('a','打开'+title,'study-plan-link');
  link.href=(modern?'/':'#')+view+'/'+sub;
  link.onclick=event=>{
    if(event.defaultPrevented||event.button!==0||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey)return;
    event.preventDefault();page(view,sub);
  };
  return link;
}
function renderLocalPlans(pane){
  const catalog=e('section',null,'study-course-catalog');
  catalog.append(e('h3','课程分类'),flex('study-course-grid',...['Cash','MTT','PKO','Spin & Go'].map((category,i)=>{
    const card=e('article',null,'study-course-card');
    card.append(e('h4',category),e('p',i===0?'打开本地现金局策略，或在下方按自己的安排添加任务。':'此分类暂无本地课程。','muted'));
    if(i===0)card.append(btn('打开现金局策略',()=>{
      study.mode='cash';study.street='preflop';study.tab='strategy';study.route={};study.nodeId=defaultNode();study.chosen=null;study.terminal='';
      $('#preset').value='cash';solver.hidden=true;page('study','study');loadStudy();
    }));
    return card;
  })));
  const own=e('section',null,'study-own-plan');
  own.append(e('h3','我的研究计划'),e('p','自建项目与完成状态保存在此浏览器，包含本地指引。','muted'));
  const meter=e('progress');meter.setAttribute('aria-label','研究计划完成进度');
  const count=e('span');count.setAttribute('role','status');
  own.append(flex('study-plan-progress',meter,count));
  const form=e('form'),input=e('input'),submit=e('button','添加','primary');
  input.required=true;input.maxLength=100;input.placeholder='例如：比较不同下注尺寸';input.setAttribute('aria-label','计划项目');
  const destination=planDestinationPicker();
  submit.type='submit';form.append(flex('study-plan-form',input,destination,submit));own.append(form);
  const note=e('p',null,'study-plan-notice');note.setAttribute('role','alert');
  const tabs=flex('study-plan-filters');tabs.setAttribute('role','group');tabs.setAttribute('aria-label','计划状态');
  const filterButtons=['all','pending','complete'].map((filter,i)=>btn(['全部','待完成','已完成'][i],()=>{planFilter=filter;redraw();}));
  tabs.append(...filterButtons);
  const list=e('ul',null,'study-aux-list study-plan-list'),empty=e('p',null,'study-plan-empty muted');
  own.append(note,tabs,list,empty);pane.append(catalog,own);
  function persist(next){
    if(!writeStudyProgress(planKey,next)){note.textContent='无法保存计划。请检查浏览器的本地存储权限。';return false;}
    plans.splice(0,plans.length,...next);note.textContent='';return true;
  }
  function redraw(focusIndex=-1,focusControl='checkbox'){
    const rows=plans.map((item,index)=>({item,index})).filter(({item})=>item&&typeof item.text==='string');
    const done=rows.filter(({item})=>item.done===true).length;
    meter.max=rows.length||1;meter.value=done;count.textContent=done+' / '+rows.length+' 项已完成';
    const visible=rows.filter(({item})=>planFilter==='all'||(planFilter==='complete')===(item.done===true));
    ['all','pending','complete'].forEach((id,i)=>aria(filterButtons[i],id===planFilter));
    list.replaceChildren(...visible.map(({item,index})=>{
      const row=e('li'),cb=e('input');cb.type='checkbox';cb.checked=item.done===true;cb.dataset.planIndex=String(index);
      const lbl=e('label',null,cb.checked?'done':'');lbl.append(cb,e('span',item.text));
      cb.onchange=()=>{
        const next=plans.map((p,i)=>i===index?{...item,done:cb.checked}:p);
        if(persist(next))redraw(index);else cb.checked=item.done===true;
      };
      const remove=btn('删除',()=>{if(persist(plans.filter((_,i)=>i!==index)))redraw(index);});
      remove.setAttribute('aria-label','删除 '+item.text);
      const edit=btn('编辑',()=>{
        if(list.querySelector('.study-plan-editor')){
          redraw(index,'edit');
          list.querySelector('[data-plan-edit-index="'+index+'"]')?.click();
          return;
        }
        const editor=e('form',null,'study-plan-editor'),title=e('input'),save=e('button','保存','primary');
        const discard=()=>{note.textContent='';redraw(index,'edit');};
        const cancel=btn('取消',discard);
        title.required=true;title.maxLength=100;title.value=item.text;
        title.setAttribute('aria-label','编辑计划项目');
        save.type='submit';cancel.type='button';
        const target=planDestinationPicker(item.destination,'编辑计划打开的页面');
        editor.append(title,target,flex('study-plan-controls',save,cancel));
        editor.onkeydown=event=>{
          if(event.key!=='Escape'||event.isComposing)return;
          event.preventDefault();event.stopPropagation();discard();
        };
        editor.onsubmit=event=>{
          event.preventDefault();
          const text=title.value.trim();
          if(!text){note.textContent='计划项目不能为空。';title.focus();return;}
          const destination=planDestinations.has(target.value)?target.value:'';
          if(text===item.text&&destination===(planDestinations.has(item.destination)?item.destination:'')){discard();return;}
          const updated={...item,text};
          if(destination)updated.destination=destination;else delete updated.destination;
          const next=plans.map((p,i)=>i===index?updated:p);
          if(persist(next)){redraw(index,'edit');note.textContent='计划项目已保存。';}
          else title.focus();
        };
        note.textContent='';
        row.replaceChildren(editor);title.focus();title.select();
      });
      edit.setAttribute('aria-label','编辑 '+item.text);edit.dataset.planEditIndex=String(index);
      const link=planDestinationLink(item);
      row.append(lbl,flex('study-plan-controls',...(link?[link]:[]),edit,remove));return row;
    }));
    empty.hidden=visible.length>0;
    empty.textContent=rows.length?'当前筛选没有研究项目。':'尚未添加研究项目。可先添加一项自己的练习。';
    if(focusIndex>=0){
      const attr=focusControl==='edit'?'data-plan-edit-index':'data-plan-index';
      const target=list.querySelector('['+attr+'="'+focusIndex+'"]')??list.querySelector('input')??filterButtons[['all','pending','complete'].indexOf(planFilter)];
      target.focus();
    }
  }
  form.onsubmit=event=>{
    event.preventDefault();
    const text=input.value.trim();
    if(!text)return;
    if(plans.length>=100){note.textContent='研究计划已达 100 项，删除一项后再添加。';return;}
    const item={text,done:false};if(planDestinations.has(destination.value))item.destination=destination.value;
    if(persist([item,...plans])){
      if(planFilter==='complete')planFilter='all';input.value='';destination.value='';redraw();input.focus();
    }
  };
  redraw();
}
const spotAnswerKey='rw-v1-spot-answer';
const spotWeekMillis=604800000;
const spotHistoryWeeks=52;
const spotSamples=[['As Kd 7c 4h 2s','AhJh'],['Ac Kh 7d 5s 3c','7s7h'],['Ad Qs 7h 4d 2c','QhQc']];
const spotPromptId=(week,board,combo)=>['v1',week,board,combo].join('|');
const spotWeekAnswerKey=week=>spotAnswerKey+':'+week;
function readLocalSpotChoice(week,board,combo){
  const prompt=spotPromptId(week,board,combo);
  for(const key of [spotWeekAnswerKey(week),spotAnswerKey]){
    try{
      const saved=JSON.parse(localStorage.getItem(key));
      if(saved?.prompt===prompt&&(saved.choice===0||saved.choice===1))return saved.choice;
    }catch{}
  }
  return null;
}

function appendLocalSpotHistory(card,week){
  const history=e('details',null,'study-week-details study-week-history'),list=e('ul');
  let count=0;
  for(let offset=1;offset<=spotHistoryWeeks&&offset<=week;offset++){
    const past=week-offset,[board,combo]=spotSamples[past%spotSamples.length];
    const choice=readLocalSpotChoice(past,board,combo);
    if(choice===null)continue;
    const date=e('time',new Date(past*spotWeekMillis).toISOString().slice(0,10));
    date.setAttribute('datetime',date.textContent);
    const row=e('li');
    row.append(date,flex('study-week-holding',e('span','公共牌'),cardRow(board.split(' '))),
      flex('study-week-holding',e('span','底牌'),cardRow([combo.slice(0,2),combo.slice(2)])),
      e('span',choice===0?'已选：过牌':'已选：下注 15 BB'));
    list.append(row);count++;
  }
  history.append(e('summary','往期作答 · '+count+' 条'),
    e('p','仅显示本浏览器过去 52 周实际提交的选择，按题目开始日期（UTC）排序。未提交的周不列出。','muted'),
    count?list:e('p','没有往期作答。','muted'));
  card.append(history);
}

function appendLocalSpotQuiz(card,week,recipe,combo){
  const promptId=spotPromptId(week,recipe.board,combo);
  const choices=['过牌','下注 '+recipe.bet+' BB'];
  const readChoice=()=>readLocalSpotChoice(week,recipe.board,combo);
  let submitted=readChoice(),selected=submitted,pending=false,revealed=false;
  const quiz=e('section',null,'study-week-quiz'), title=e('h4','本周作答');
  title.id='study-week-quiz-title';quiz.setAttribute('aria-labelledby',title.id);
  const actions=flex('study-week-actions');actions.setAttribute('role','group');
  actions.setAttribute('aria-label','选择本周行动');
  const buttons=choices.map((action,i)=>btn(action,()=>{
    if(submitted!==null)return;
    selected=i;note.textContent='';redraw();
  }));
  actions.append(...buttons);
  const note=e('p',null,'study-week-status');note.setAttribute('role','status');
  const result=e('div',null,'study-week-result');result.hidden=true;
  const commit=btn('提交本周选择',()=>{
    if(submitted!==null||selected===null)return;
    const earlier=readChoice();
    if(earlier!==null){
      submitted=selected=earlier;note.textContent='已保留此前在本机提交的选择。';redraw();reveal.focus();return;
    }
    if(!writeStudyProgress(spotWeekAnswerKey(week),{prompt:promptId,choice:selected})){
      note.textContent='无法保存本周选择。请检查浏览器的本地存储权限。';return;
    }
    submitted=selected;note.textContent='选择已在本机保存。';redraw();reveal.focus();
  },'primary');
  const reveal=btn('揭晓模型结果',async()=>{
    if(submitted===null||pending||revealed)return;
    pending=true;redraw();note.textContent='正在计算固定局面的本机河牌模型…';
    try{
      const solution=cache.get(JSON.stringify(recipe))??await api('solve',recipe);
      if(!reveal.isConnected)return;
      const root=solution?.nodes?.find(n=>n.id==='oop');
      const hand=root?.hands?.find(h=>h.combo===combo);
      if(root?.actions?.length!==2||root.actions[0]!=='过牌'||root.actions[1]!=='下注'||
        !hand||!(hand.reach>0)||!Number.isFinite(hand.p)||hand.p<0||hand.p>1||
        hand.ev?.length!==2||!Number.isFinite(hand.ev[0])||!Number.isFinite(hand.ev[1]))
        throw Error('当前组合没有可核实的动作结果');
      const details=choices.map((action,i)=>e('p',action+'：频率 '+pct(i===1?hand.p:1-hand.p)+' · EV '+bb(hand.ev[i])));
      const loss=Math.max(...hand.ev)-hand.ev[submitted];
      const heading=e('h4','模型揭晓');heading.tabIndex=-1;
      result.replaceChildren(heading,...details,e('p','你的选择：'+choices[submitted]+' · 与模型最高动作 EV 相差 '+bb(loss)+'。'),
        e('p','本机双人简化河牌 CFR · '+recipe.iterations+' 次迭代。频率可混合，不按单一正确答案或排名计分。','muted'));
      result.hidden=false;revealed=true;note.textContent='';redraw();heading.focus();
    }catch(err){if(reveal.isConnected)note.textContent='暂时无法揭晓：'+err.message+'。已提交选择仍保留，可以重试。';}
    finally{pending=false;redraw();}
  });
  function redraw(){
    buttons.forEach((button,i)=>{aria(button,i===selected);button.disabled=submitted!==null;});
    commit.hidden=submitted!==null;commit.disabled=selected===null;
    reveal.hidden=submitted===null||revealed;
    if(pending)reveal.setAttribute('aria-disabled','true');else reveal.removeAttribute('aria-disabled');
    actions.hidden=submitted!==null;
    answer.hidden=submitted===null;answer.textContent=submitted===null?'':'已提交：'+choices[submitted];
  }
  const answer=e('p',null,'study-week-answer');
  quiz.append(title,flex('study-week-holding',e('span','你的底牌 · OOP'),cardRow([combo.slice(0,2),combo.slice(2)])),
    actions,answer,flex('study-week-actions',commit,reveal),note,result);
  redraw();card.append(quiz);
}
function renderLocalSpot(pane){
  const week=Math.floor(Date.now()/spotWeekMillis);
  const [board,combo]=spotSamples[week%spotSamples.length];
  const recipe={street:'river',board,pot:20,stack:100,bet:15,iterations:1600,position:'BTN',
    oop:'AKs, AKo, AQs, AJs, 77, 44, 22, QQ, JJ, QJs',ip:'AKs, AKo, AQo, ATs, 77, 44, KK, KQs, QQ, JTs, QJs',lock:null};
  const card=e('article',null,'study-week-card');
  card.append(e('h3','单挑河牌：过牌还是下注？'),e('p','本地原创练习，每周轮换牌面。为本地练习题。','muted'),cardRow(board.split(' ')));
  const more=e('details',null,'study-week-details'),summary=e('summary');
  summary.append(e('span','展开说明','study-week-more'),e('span','收起说明','study-week-less'));
  more.append(summary,e('p','河牌 · OOP 首次行动 · 底池 '+recipe.pot+' BB · 有效筹码 '+recipe.stack+' BB · 下注 '+recipe.bet+' BB · 无节点锁。','muted'),
    e('p','OOP 范围：'+recipe.oop+'；IP 范围：'+recipe.ip+'。','muted'),e('p','先选矩阵中的一个有到达权重的组合，比较过牌和下注的频率与 EV。再在保持公共牌不变的情况下调整范围，观察结论是否变化。','muted'));
  card.append(more);
  appendLocalSpotQuiz(card,week,recipe,combo);
  const launchStatus=e('p',null,'study-week-status');launchStatus.setAttribute('role','status');
  let pending=false;
  const open=btn('在研究中打开',async()=>{
    if(pending)return;
    if(study.mode==='custom'){
      if(study.busy){launchStatus.textContent='Study 正在计算自定义局面。请等计算完成后再打开本周局面。';return;}
      if(!study.config||classicStudyConfigChanges(study.mode,study.config,config).length){
        launchStatus.textContent='Study 有未应用的自定义参数。请先回到策略研究处理草稿，再打开本周局面。';return;
      }
    }
    const nav=navEpoch, token=run, revision=savedStudyRevision;
    const stillHere=()=>navEpoch===nav&&studyRoute==='spot'&&open.isConnected;
    pending=true;open.setAttribute('aria-disabled','true');
    launchStatus.textContent='正在计算本周局面；当前研究局面未更改。';
    try{
      const solution=cache.get(JSON.stringify(recipe))??await api('solve',recipe);
      if(!stillHere())return;
      if(run!==token||savedStudyRevision!==revision){
        launchStatus.textContent='研究状态已变化，本次打开已取消；可以重试。';return;
      }
      if(!solution?.nodes?.some(n=>n.id==='oop'))throw Error('求解结果没有起始决策节点');
      page('study','study');
      study.weight=1;
      await applyArchivedStudy({cfg:recipe,mode:'custom',nodeId:'oop'},solution);
      if(navEpoch===nav+1&&studyRoute==='study'&&run===token+1)
        ($('#actionRail [aria-pressed="true"]')??$('#studyTabs [aria-pressed="true"]'))?.focus();
    }catch(err){if(stillHere())launchStatus.textContent='无法打开本周局面：'+err.message+'。当前研究未更改，可以重试。';}
    finally{pending=false;open.removeAttribute('aria-disabled');}
  },'primary');
  let completed=false;
  try{completed=JSON.parse(localStorage.getItem(spotProgressKey))===week;}catch{}
  const status=e('p',null,'study-week-status');status.setAttribute('role','status');
  const mark=btn('',()=>{
    if(!writeStudyProgress(spotProgressKey,completed?null:week)){status.textContent='无法保存本周进度。';return;}
    completed=!completed;redraw();
  });
  function redraw(){
    aria(mark,completed);mark.textContent=completed?'取消复盘标记':'标为已复盘';
    status.textContent=completed?'本周已标为复盘。':'本周尚未标为复盘。';
  }
  redraw();card.append(flex('study-week-actions',open,mark),launchStatus,status);
  appendLocalSpotHistory(card,week);pane.append(card);
}
const coachingKey='rw-v1-coaching-progress';
const localCoaching=[
  {id:'study',topic:'策略研究',title:'先对齐局面，再比较动作',
    detail:'固定公共牌、双方范围和下注树，选择同一个决策节点。频率表示模型如何混合动作；EV 表示给定模型下的期望损益。比较时不要混用不同节点或范围。',route:['study','study'],action:'打开策略研究'},
  {id:'practice',topic:'训练统计',title:'分开看 CFR 与近似评分',
    detail:'先按日期、街道缩小样本，再查看各指标的有效评分数。单看损失均值容易忽略覆盖率；CFR 与近似结果来自不同模型，不宜直接混算。',route:['practice','stats'],action:'打开训练统计'},
  {id:'analyze',topic:'牌谱复盘',title:'区分实际盈亏与决策损失',
    detail:'导入本人牌谱后，分别查看实际净额与已评分决策的 EV 损失。点入单手核对真实动作和对应模型节点；未覆盖的手牌不计为零损失。',route:['analyze','results'],action:'查看牌谱结果'},
];

function createCoachingVisit(){
  let pending=null, active=null;
  return {
    begin(route,state){pending={route,state};active=null;},
    enter(view,sub,source){
      const fromGuide=source==='coaching-open'&&pending?.route[0]===view&&pending.route[1]===sub;
      const restore=view==='study'&&sub==='coaching'&&['coaching-return','popstate'].includes(source)?active?.state:null;
      active=fromGuide?pending:null;pending=null;
      return restore??null;
    },
    isActive(){return active!==null;},
  };
}
const coachingVisit=createCoachingVisit();
function openCoachingWorkflow(route, state){
  coachingVisit.begin(route,state);
  page(...route,'coaching-open');
}

function renderLocalCoaching(pane,restore=null){
  let saved;
  try{saved=JSON.parse(localStorage.getItem(coachingKey));}catch{}
  let progress=Object.fromEntries(localCoaching.map(({id})=>[id,{
    read:saved?.[id]?.read===true, favorite:saved?.[id]?.favorite===true,
  }]));
  let active=restore?.filter??'all', mode='library';
  const reading=new Set(restore?.opened??[]);
  let displayedDetails=new Map();
  function rememberOpened(){
    for(const [id,details] of displayedDetails){
      if(details.open)reading.add(id);else reading.delete(id);
    }
  }
  const status=e('p',null,'study-coaching-status');status.setAttribute('role','status');
  const filters=flex('study-coaching-filters');filters.setAttribute('role','group');filters.setAttribute('aria-label','复盘指导状态');
  const filterButtons=Object.fromEntries([['all','全部'],['unread','未读'],['read','已读'],['favorite','已收藏']].map(([key,label])=>
    [key,btn(label,()=>{active=key;draw();})]
  ));
  for(const [key,button] of Object.entries(filterButtons))button.id='study-coach-filter-'+key;
  filters.append(...Object.values(filterButtons));
  const catalog=e('div',null,'study-coaching-grid');
  const modes=Object.fromEntries([['library','本地指引'],['upcoming','即将开展']].map(([key,label])=>[key,btn(label,()=>{mode=key;draw();})]));
  const nav=flex('study-coaching-modes',...Object.values(modes));nav.setAttribute('role','group');nav.setAttribute('aria-label','复盘指导栏目');
  const search=e('input');search.type='search';search.placeholder='搜索本地指引';search.setAttribute('aria-label','搜索本地指引');
  search.value=restore?.search??'';
  search.oninput=()=>draw();
  const toolbar=flex('study-coaching-toolbar',filters,search);
  pane.append(e('p','原创本地复盘指引。没有真人教练、直播、课程视频或预约；阅读和收藏只保存在当前浏览器。','muted'),nav,toolbar,status,catalog);

  function draw(change){
    rememberOpened();
    displayedDetails=new Map();
    const query=search.value.trim().toLowerCase();
    for(const [key,button] of Object.entries(modes))aria(button,key===mode);
    toolbar.hidden=mode!=='library';
    if(mode==='upcoming'){
      status.textContent='暂无本地排期。';
      catalog.replaceChildren();return;
    }
    for(const [key,button] of Object.entries(filterButtons))aria(button,key===active);
    const visible=localCoaching.filter(({id,topic,title,detail})=>
      (active==='all'||(active==='unread'?!progress[id].read:progress[id][active]))&&
      (topic+' '+title+' '+detail).toLowerCase().includes(query));
    status.textContent='当前显示 '+visible.length+' / '+localCoaching.length+' 篇本地指引。';
    const newControls=new Map();
    catalog.replaceChildren(...visible.map(item=>{
      const {id}=item, state=progress[id];
      const slug='study-coach-'+id;
      const article=e('article',null,'study-coaching-card');article.setAttribute('aria-labelledby',slug);
      const title=e('h3',item.title);title.id=slug;
      const details=e('details');details.append(e('summary','阅读指引'),e('p',item.detail));
      details.open=reading.has(id);displayedDetails.set(id,details);
      const controls=flex('study-coaching-actions');
      for(const [field,label] of [['read','已读'],['favorite','收藏']]){
        const button=btn(label,()=>{
          const next={...progress,[id]:{...state,[field]:!state[field]}};
          if(!writeStudyProgress(coachingKey,next)){
            status.textContent='无法保存本地阅读状态，原状态未更改。';return;
          }
          progress=next;draw({id,field});
        });
        button.setAttribute('aria-label',label+'：'+item.title);
        aria(button,state[field]);controls.append(button);newControls.set(id+'-'+field,button);
      }
      const workflow=btn(item.action,()=>{
        rememberOpened();
        openCoachingWorkflow(item.route,{id,filter:active,search:search.value,opened:[...reading]});
      });
      workflow.id='study-coach-workflow-'+id;
      controls.append(workflow);
      article.append(e('p',item.topic,'eyebrow'),title,details,controls);
      return article;
    }));
    if(!visible.length)catalog.append(e('p','此筛选下暂无本地指引。','muted'),btn('显示全部',()=>{active='all';search.value='';draw();filterButtons.all.focus();}));
    if(change)(newControls.get(change.id+'-'+change.field)??filterButtons[active]).focus();
  }
  draw();
}
function composedStudyReport(){
  const restoreFocus={tree:'#treeStudy .rwt-crumbs .rwt-selected',turnTree:'#turnStudy .rw-turn-crumb [aria-current="step"]',flopSample:'#flopStudy input[type="checkbox"]'}[study.mode];
  const onReturn=()=>{
    page('study','study');
    ($(restoreFocus)??$('#preset'))?.focus();
  };
  const pane=e('section',null,'panel empty-section');
  pane.append(e('p','此处按上次查看的经典街道和决策节点筛选本机记录。当前所选求解方案、节点和草稿保留，不计入这份报告。打开某条原局面会切到该经典方案；直接返回则不切换。','muted'));
  const node=study.config&&getNode();
  if(node)pane.append(reportPane(node,{title:'经典局面报告',onReturn}));
  else pane.append(e('h2','经典局面报告'),e('p','尚无可查看的经典决策节点。','study-report-empty'),btn('返回原研究视图',onReturn));
  return pane;
}
function syncStudySection(coachingRestore=null){
  syncClassicConfigNotice();
  const isolatedReport=studyRoute==='reports'&&composedStudyModes.has(study.mode);
  const isAux=['plans','coaching','spot'].includes(studyRoute);
  const hidden=isAux||isolatedReport;
  $('#studyClassic').hidden=hidden||composedStudyModes.has(study.mode);
  $('#treeStudy').hidden=hidden||study.mode!=='tree';
  $('#turnStudy').hidden=hidden||study.mode!=='turnTree';
  $('#flopStudy').hidden=hidden||study.mode!=='flopSample';
  $('#settingsBtn').hidden=isolatedReport||study.mode==='flopSample';
  $('#practiceFromStudy').hidden=isolatedReport||study.mode==='flopSample'||study.mode==='tree';
  $('#studyAux').hidden=!hidden;
  if(isolatedReport)replace('#studyAux',composedStudyReport());
  else if(isAux)renderAux(coachingRestore);
}
function renderAux(coachingRestore){
  const pane=e('section',null,'panel empty-section'), caption={plans:'研究计划',coaching:'复盘指导',spot:'本周局面'};
  pane.append(e('p','STUDY / '+studyRoute.toUpperCase(),'eyebrow'),e('h2',caption[studyRoute]));
  if(studyRoute==='plans'){
    renderLocalPlans(pane);
  }else if(studyRoute==='spot'){
    renderLocalSpot(pane);
  }else if(studyRoute==='coaching'){
    renderLocalCoaching(pane,coachingRestore);
  }
  replace('#studyAux',pane);
}

let analysis={data:null,active:null,replayCollapsed:false,tab:'hands',group:null,reportJump:null,resultJump:null,uploadJump:null};
const analysisReplaySteps=new WeakMap();
const analysisColumnScroll=createHandsColumnScroll();
const analysisScrollGrid=()=>$('#analysisRows .analysis-hands-table');
function captureAnalysisColumnScroll(){
  analysisColumnScroll.capture(analysisScrollGrid(),analysis.data);
}
// History entries carry only an opaque token; replay data stays in this import's tab memory.
const analysisResultReplayHistory=new Map();
let analysisReplayMode='full';
const analysisHandsDensity=createAnalysisHandsDensity(()=>localStorage);
const analysisColumns=createAnalysisHandColumns(()=>localStorage);
let analysisHandsSort=null;
const importForm=$('#importForm');
const filterFields=Object.keys(analysisFilterDefaults);
const analysisSaved=createAnalysisStats(()=>localStorage);
let analysisSavedEdit=null;
const analysisReview=createAnalysisReviewQueue();
const analysisNotes=createAnalysisReviewNotes();
let actionLineBatch=null,actionLineChoices={};
function syncAnalysisActionLines(hands){
  if(actionLineBatch===hands)return;
  actionLineBatch=hands;actionLineChoices=analysisActionLineChoices(hands??[]);
  for(const [field,street] of Object.entries(analysisActionLineFields)){
    const select=$('#'+field);
    renderAnalysisActionLineOptions(select,actionLineChoices[street],select.value);
  }
}
function writeAnalysisFilters(values=analysisFilterDefaults){
  syncAnalysisActionLines(analysis.data?.hands??null);
  for(const field of filterFields){
    const select=$('#'+field);
    if(Object.hasOwn(analysisActionLineFields,field))
      renderAnalysisActionLineOptions(select,actionLineChoices[analysisActionLineFields[field]],values[field]??'');
    else select.value=values[field];
  }
}
function readAnalysisFilters(){return Object.fromEntries(filterFields.map(field=>[field,$('#'+field).value]));}
function updateSavedAnalysisOptions(selected=''){
  const select=$('#analysisSavedFilter');
  select.replaceChildren(e('option','选择已保存的筛选'),...analysisSaved.names().map(name=>e('option',name)));
  select.firstChild.value='';
  select.value=selected;updateSavedAnalysisSelection();
}
function updateSavedAnalysisSelection(){
  const selected=$('#analysisSavedFilter').value;
  for(const id of ['analysisApplyFilter','analysisRenameFilter','analysisDeleteFilter'])$('#'+id).disabled=!selected;
  if(analysisSavedEdit&&analysisSavedEdit.name!==selected)closeSavedAnalysisEdit();
}
function closeSavedAnalysisEdit(restoreFocus=false){
  const editing=analysisSavedEdit;
  analysisSavedEdit=null;$('#analysisManageFilter').hidden=true;
  if(editing&&restoreFocus){
    const trigger=$(editing.kind==='rename'?'#analysisRenameFilter':'#analysisDeleteFilter');
    (trigger.disabled?$('#analysisSavedFilter'):trigger).focus();
  }
}
function openSavedAnalysisEdit(kind){
  const name=$('#analysisSavedFilter').value;
  if(!name)return;
  analysisSavedEdit={kind,name};
  const rename=kind==='rename';
  $('#analysisManageFilterPrompt').textContent=rename?'重命名筛选「'+name+'」':'确认删除「'+name+'」？这不会更改当前筛选条件或删除牌谱。';
  $('#analysisRenameFilterField').hidden=!rename;
  const input=$('#analysisRenameFilterName'),confirm=$('#analysisConfirmFilter');
  input.value=rename?name:'';confirm.textContent=rename?'保存名称':'确认删除';
  $('#analysisManageFilter').hidden=false;status('#analysisSavedNote','');
  // Focus the safe action for deletion so one repeated Enter cannot delete.
  (rename?input:$('#analysisCancelFilter')).focus();
  if(rename)input.select();
}
function confirmSavedAnalysisEdit(){
  const editing=analysisSavedEdit;
  if(!editing||editing.name!==$('#analysisSavedFilter').value)return;
  try{
    if(editing.kind==='rename'){
      const name=analysisSaved.rename(editing.name,$('#analysisRenameFilterName').value);
      closeSavedAnalysisEdit();updateSavedAnalysisOptions(name);$('#analysisFilterName').value=name;
      status('#analysisSavedNote','筛选已重命名，原筛选条件不变。');
    }else{
      analysisSaved.remove(editing.name);closeSavedAnalysisEdit();updateSavedAnalysisOptions(analysisSaved.activeName());
      if($('#analysisFilterName').value===editing.name)$('#analysisFilterName').value=analysisSaved.activeName();
      status('#analysisSavedNote','本地筛选已删除。当前筛选条件和牌谱不变。');
    }
    $('#analysisSavedFilter').focus();
  }catch(err){status('#analysisSavedNote',err.message||'无法更新已保存的筛选。',true);}
}
function invalidateSavedAnalysis(){
  leaveAnalysisStatsGroup();clearAnalysisLink();
  try{analysisSaved.clearActive();updateSavedAnalysisOptions();status('#analysisSavedNote','');}
  catch{status('#analysisSavedNote','无法在此浏览器更新筛选配置。',true);}
}
function resetShareCopy(){
  $('#analysisShareLink').value='';
  $('#analysisShareFallback').hidden=true;
}
function loadAnalysisLink(){
  const filters=readSharedAnalysisFilters(location.search);
  if(!filters)return;
  leaveAnalysisStatsGroup();resetShareCopy();
  writeAnalysisFilters(filters);updateSavedAnalysisOptions();
  status('#analysisSavedNote','链接筛选已应用；不会更改此浏览器已保存的筛选。');
}
function clearAnalysisLink(){
  resetShareCopy();
  if(modern&&location.pathname==='/analyze/stats'&&readSharedAnalysisFilters(location.search))
    history.replaceState(history.state,'',location.pathname+location.hash);
}
const shareField=$('#analysisShareLink');
$('#analysisCopyFilter').hidden=!modern;
$('#analysisCopyFilter').onclick=async()=>{
  // Never copy the current URL, which could hold unknown or private parameters.
  const url=new URL('/analyze/stats',location.origin);
  url.search=sharedAnalysisFilters(readAnalysisFilters()).toString();
  shareField.value=url.href;
  $('#analysisShareFallback').hidden=false;
  try{
    await navigator.clipboard.writeText(url.href);
    if(shareField.value===url.href&&!$('#analysisSavedPanel').hidden)status('#analysisSavedNote','通用筛选链接已复制。链接不含牌号、底牌或牌谱。');
  }catch{
    if(shareField.value===url.href&&!$('#analysisSavedPanel').hidden){
      shareField.focus();shareField.select();status('#analysisSavedNote','自动复制不可用，请复制已选中的链接。');
    }
  }
};
const uploads=createAnalysisUploads({read:()=>get(analysisLedgerKey),write:rows=>set(analysisLedgerKey,rows)});
const isNarrowAnalyze=()=>window.matchMedia('(max-width: 600px)').matches;
function setAnalysisFiltersOpen(open,restoreFocus=false){
  const trigger=$('#toggleAnalysisFilters');
  $('#analysisFilters').hidden=!open;
  trigger.setAttribute('aria-expanded',String(open));
  if(restoreFocus){
    trigger.focus({preventScroll:true});
    trigger.scrollIntoView({block:'nearest'});
  }
}
$('#toggleAnalysisFilters').onclick=()=>setAnalysisFiltersOpen($('#analysisFilters').hidden);
$('#analysisFilterClose').onclick=()=>setAnalysisFiltersOpen(false,true);
$('#analysisFilters').addEventListener('keydown',event=>{
  if(event.key==='Escape'&&isNarrowAnalyze()&&!event.defaultPrevented){
    event.preventDefault();setAnalysisFiltersOpen(false,true);
  }
});
function showAnalysisModel(){
  const joint=$('#analysisModel').value==='turn-river';
  const name=joint?'转牌':'河牌';
  $('#analysisOopLabel').textContent='入'+name+' OOP 范围';
  $('#analysisIpLabel').textContent='入'+name+' IP 范围';
  $('#analysisTurnBetField').hidden=!joint;
  $('#analysisTurnBet').disabled=!joint;
  $('#analysisBetLabel').textContent=joint?'河牌模型下注尺寸 BB':'无下注记录时的模型尺寸 BB';
  $('#analysisBet').placeholder=joint?'默认半个转牌底池':'可选';
  $('#analysisModelHelp').textContent=joint
    ?'双人、等有效剩余筹码、每街一档下注。请设置入转牌范围及两街尺寸，尺寸留空时均用半个转牌底池。超出树的动作不评分。'
    :'只有能可靠重建的双人河牌，且实际尺寸匹配简化树、英雄底牌在输入范围内时才评分。';
}
$('#analysisModel').onchange=showAnalysisModel;
function analysisStart(){
  writeAnalysisFilters(analysisSaved.active()??analysisFilterDefaults);
  updateSavedAnalysisOptions(analysisSaved.activeName());
  $('#analysisOop').value=defaults.oop;$('#analysisIp').value=defaults.ip;
  $('#analysisBet').value='';$('#analysisTurnBet').value='';showAnalysisModel();
}
analysisStart();
filterFields.forEach(field=>$('#'+field).oninput=()=>{invalidateSavedAnalysis();renderAnalysis();});
function resetAnalysisFilters(){invalidateSavedAnalysis();writeAnalysisFilters();renderAnalysis();}
$('#clearFilters').onclick=resetAnalysisFilters;
$('#analysisHandsSearch').oninput=()=>{
  $('#analysisSearch').value=$('#analysisHandsSearch').value;
  invalidateSavedAnalysis();renderAnalysis();
};
$('#analysisSavedFilter').onchange=()=>{
  const selected=$('#analysisSavedFilter').value;
  updateSavedAnalysisSelection();
  if(selected)$('#analysisFilterName').value=selected;
};
$('#analysisSaveFilter').onclick=()=>{
  try{
    const name=analysisSaved.save($('#analysisFilterName').value,readAnalysisFilters());
    closeSavedAnalysisEdit();clearAnalysisLink();updateSavedAnalysisOptions(name);status('#analysisSavedNote','筛选已保存；本浏览器不保存导入的牌谱。');renderAnalysis();
  }catch(err){status('#analysisSavedNote',err.message||'无法保存到此浏览器。',true);}
};
$('#analysisApplyFilter').onclick=()=>{
  try{
    const values=analysisSaved.apply($('#analysisSavedFilter').value);
    closeSavedAnalysisEdit();leaveAnalysisStatsGroup();clearAnalysisLink();writeAnalysisFilters(values);status('#analysisSavedNote',analysis.data?'已用当前导入重新统计。':'筛选已选用；待导入后统计。');renderAnalysis();
  }catch(err){status('#analysisSavedNote',err.message||'无法应用已保存的筛选。',true);}
};
$('#analysisRenameFilter').onclick=()=>openSavedAnalysisEdit('rename');
$('#analysisDeleteFilter').onclick=()=>openSavedAnalysisEdit('delete');
$('#analysisConfirmFilter').onclick=confirmSavedAnalysisEdit;
$('#analysisCancelFilter').onclick=()=>{closeSavedAnalysisEdit(true);status('#analysisSavedNote','');};
$('#analysisManageFilter').onkeydown=event=>{
  if(event.isComposing)return;
  if(event.key==='Escape'){
    event.preventDefault();closeSavedAnalysisEdit(true);status('#analysisSavedNote','');
  }else if(event.key==='Enter'&&event.target===$('#analysisRenameFilterName')){
    event.preventDefault();confirmSavedAnalysisEdit();
  }
};
function analysisNotice(text,bad=false){
  status('#analysisNote',text,bad);status('#analysisImportNote',text,bad);
}
let analysisIdleNote=$('#analysisNote').textContent;
const analysisRequests=createAnalysisRequestGate(busy=>{
  $('#analyzeRun').disabled=busy;
  $('#sampleHistory').disabled=busy;
  if(['reports','results','stats'].includes(analysis.tab))renderAnalysis();
});
function cancelAnalysisDraft(kind){
  const cancelled=analysisRequests.cancel();
  if(cancelled)analysisNotice(kind==='edit'?'输入已更改，请重新解析或评估。':analysisIdleNote);
  return cancelled;
}
for(const selector of ['#analysisOop','#analysisIp','#analysisBet','#analysisTurnBet','#analysisModel']){
  $(selector).addEventListener('input',()=>cancelAnalysisDraft('edit'));
  $(selector).addEventListener('change',()=>cancelAnalysisDraft('edit'));
}
const analysisImport=mountAnalysisImport({
  dialog:$('#analysisImportDrawer'),trigger:$('#showImport'),closeButton:$('#analysisImportClose'),
  drop:$('#analysisDrop'),file:$('#file'),input:$('#historyInput'),notice:analysisNotice,onDraftChange:cancelAnalysisDraft,fallback:()=>$('#analysisUploadOpen')??$('#showImport'),
});
let uploadView='uploads',reportFocus='preflop',reportLayout='general',resultMode='actual';
const reportDecisions=createAnalysisReportDecisionList();
let resultPages={actual:1,model:1},resultBatch=null,resultFilterKey=null,resultActualPoint=null;
$$('[data-analysis]').forEach(x=>x.onclick=()=>page('analyze',x.dataset.analysis));
function annotateParse(raw){
  return {...raw,hands:raw.hands.map(h=>({...h,analysis:{status:'ungraded',streetActions:Object.fromEntries(streets.map(([key])=>[key,h.actions.filter(a=>a.street===key&&a.player===h.hero&&['raise','check','call','bet','fold'].includes(a.type)).map(x=>x.type)]))}}))};
}
let currentAnalysisRiverSnapshot=null,currentAnalysisFingerprint=null;
function installAnalysis(data,riverSnapshot=null,fingerprint=null,preserveReview=false){
  uploads.record(data,Number.isFinite(data.summary.graded)?'求解评估':'仅解析');
  if(!data.hands.length){
    const reason=data.summary.nonReplayableCount>0?'本次没有可回放的牌谱；识别到的标题没有有效动作或牌面。':data.warnings?.[0]??'未识别到可导入的牌谱。';
    analysisNotice(reason+(analysis.data?' 已保留当前批次和复盘进度。':''),true);
    renderAnalysis();return;
  }
  const destination=analysisImportDestination(analysis.tab);
  const pairs=preserveReview?analysisRescorePairs(analysis.data?.hands??[],data.hands,currentAnalysisFingerprint,fingerprint):null;
  if(pairs){
    for(const [before,after] of pairs){
      analysisNotes.transfer(before,after);
      if(analysisReplaySteps.has(before))analysisReplaySteps.set(after,analysisReplaySteps.get(before));
    }
  }else{
    analysisReview.reset();analysisNotes.reset();
  }
  currentAnalysisRiverSnapshot=riverSnapshot;currentAnalysisFingerprint=fingerprint;
  leaveAnalysisStatsGroup();analysis.data=data;analysis.resultJump=null;analysisResultReplayHistory.clear();
  if(!pairs){analysis.active=data.hands[0]?.id??null;analysis.replayCollapsed=false;}
  if(destination.tab!=='results')resultMode='actual';
  const note=[`${data.hands.length} 手牌谱`,Number.isFinite(data.summary.graded)?`${data.summary.graded} 手可评分 · ${data.summary.unsupported} 手不支持`:'仅解析 · 无 EV'];
  if(pairs)note.push((Number.isFinite(data.summary.graded)?'同一牌谱重新评分':'同一牌谱仅重新解析')+'，保留已保存备注、复盘标记及当前步骤');
  if(data.warnings?.length)note.push(data.warnings.slice(0,2).join('；'));
  analysisIdleNote=note.join(' · ');analysisNotice(analysisIdleNote);const wasOpen=$('#analysisImportDrawer').open;
  page('analyze',destination.tab);
  if(pairs&&destination.tab==='hands')($('#analysisDetailTitle')??$(destination.focus))?.focus();
  else if(wasOpen||destination.tab!=='hands')$(destination.focus)?.focus();
}
async function requestAnalysis(text,example=false){
  const bet=$('#analysisBet').value,model=$('#analysisModel').value,turnBet=$('#analysisTurnBet').value;
  const payload={text,oop:$('#analysisOop').value,ip:$('#analysisIp').value,
    model,...(model==='river'?{iterations:1200}:{}),...(bet?{bet:Number(bet)}:{}),...(model==='turn-river'&&turnBet?{turnBet:Number(turnBet)}:{})};
  const riverSnapshot=analysisRiverRequestSnapshot({...payload,example});
  const [data,fingerprint]=await Promise.all([api('analyze',payload),fingerprintAnalysisInput(text)]);
  return {data,riverSnapshot,fingerprint,preserveReview:!example};
}
function installAnalysisResponse({data,riverSnapshot,fingerprint,preserveReview}){installAnalysis(data,riverSnapshot,fingerprint,preserveReview);}
const rejectAnalysis=err=>analysisNotice(err?.message||'无法完成牌谱评估。',true);
function grade(){
  const input=analysisImport.currentInput();
  if(input.error){analysisRequests.cancel();analysisNotice(input.error,true);return;}
  analysisNotice('本机重建牌谱并对支持的局面求解…');
  return analysisRequests.run(()=>requestAnalysis(input.text),installAnalysisResponse,rejectAnalysis);
}
$('#sampleHistory').onclick=()=>{
  analysisNotice('正在读取本机示例…');
  return analysisRequests.run(async active=>{
    const sample=await api('analyze-sample');
    if(!active())return;
    const example=$('#analysisModel').value==='turn-river'?sample.joint:sample;
    analysisImport.replaceText(sample.text);$('#analysisOop').value=example.oop;$('#analysisIp').value=example.ip;$('#analysisBet').value=example.bet;
    $('#analysisTurnBet').value=example.turnBet??'';
    return requestAnalysis(sample.text,true);
  },installAnalysisResponse,rejectAnalysis);
};
$('#parseOnly').onclick=()=>{
  analysisRequests.cancel();
  const input=analysisImport.currentInput();
  if(input.error){analysisNotice(input.error,true);return;}
  return analysisRequests.run(async()=>({data:annotateParse(parseHistory(input.text)),fingerprint:await fingerprintAnalysisInput(input.text),preserveReview:true}),
    installAnalysisResponse,rejectAnalysis);
};
importForm.onsubmit=ev=>{ev.preventDefault();grade();}
function enterAnalysisStatsGroup(key,name){
  const previous=analysis.group?analysis.group.previous:analysis.active;
  analysis.group={key,name,previous};analysis.active=null;
}
function leaveAnalysisStatsGroup(){
  if(!analysis.group)return;
  analysis.active=analysis.group.previous;analysis.group=null;
}
function returnToAnalysisStats(key){
  page('analyze','stats');
  const target=$$('#analysisRows [data-analysis-group-key]').find(button=>button.dataset.analysisGroupKey===key)??$('#analyzeTitle');
  target.focus();
}
function renderActualResultChart(rows,openHand){
  const {points,plot}=analysisActualResultSeries(rows);
  const chart=flex('analysis-actual-chart',e('h3','累计实际净额（BB）'));
  if(!plot){
    chart.append(e('p','至少需要 2 手已核实结算才能绘制曲线；当前 '+points.length+' 手。','muted'));
    return chart;
  }
  const note=e('p',`按牌谱导入顺序累计 ${points.length} / ${rows.length} 手已核实结算；横轴是筛选后手牌的导入序号，不是日期。遇结算未知会断线，不当作零。可选择已核实的点回看原手牌。`,'muted');
  note.id='analysisActualChartNote';
  const status=e('p',`首手累计 ${bb(points[0].subtotal)} · 最终累计 ${bb(points.at(-1).subtotal)}`,'analysis-actual-chart-total');
  status.id='analysisActualChartTotal';
  const svgEl=(tag,attrs={},label)=>{
    const node=document.createElementNS('http://www.w3.org/2000/svg',tag);
    for(const [key,value] of Object.entries(attrs))node.setAttribute(key,String(value));
    if(label!==undefined)node.textContent=label;
    return node;
  };
  const svg=svgEl('svg',{viewBox:'0 0 660 188',role:'img','aria-label':'已核实结算累计实际净额曲线',
    'aria-describedby':'analysisActualChartNote analysisActualChartTotal'});
  const x1=80,x2=640, {low,high,zeroY,segments}=plot;
  const axisFormat=new Intl.NumberFormat('zh-CN',{notation:'compact',maximumSignificantDigits:4});
  svg.append(
    svgEl('line',{x1,x2,y1:zeroY,y2:zeroY,class:'analysis-actual-zero'}),
    svgEl('line',{x1,x2,y1:157,y2:157,class:'analysis-actual-axis'}),
    svgEl('text',{x:70,y:zeroY+4,'text-anchor':'end'},'0'),
    ...(high!==0?[svgEl('text',{x:70,y:46,'text-anchor':'end'},axisFormat.format(high))]:[]),
    ...(low!==0?[svgEl('text',{x:70,y:154,'text-anchor':'end'},axisFormat.format(low))]:[]),
    svgEl('text',{x:x1,y:179,'text-anchor':'middle'},'1'),
    svgEl('text',{x:x2,y:179,'text-anchor':'end'},rows.length),
  );
  for(const segment of segments){
    if(segment.length>1)svg.append(svgEl('polyline',{
      points:segment.map(([x,y])=>x.toFixed(2)+','+y.toFixed(2)).join(' '),class:'analysis-actual-line',
    }));
    for(const [cx,cy] of segment.length>1?[segment[0],segment.at(-1)]:segment){
      svg.append(svgEl('circle',{cx,cy,r:4,class:'analysis-actual-point'}));
    }
  }
  const coordinates=segments.flat();
  const label=e('label','查看已核实的结算点');
  const picker=e('select');
  picker.id='analysisActualPoint';
  label.htmlFor=picker.id;
  const selected=e('p',null,'analysis-actual-point-detail');
  selected.setAttribute('aria-live','polite');
  const highlight=svgEl('circle',{r:6,class:'analysis-actual-selected-point'});
  svg.append(highlight);
  const options=points.map(({index},i)=>{
    const row=rows[index-1], option=e('option',`第 ${index} 手 · #${row.id}`);
    option.value=String(i);return option;
  });
  picker.append(...options);
  const open=btn('回放所选手牌',()=>{
    const point=points[Number(picker.value)];
    if(point)openHand(rows[point.index-1]);
  });
  open.id='analysisActualPointReplay';
  function updatePoint(){
    const i=Number(picker.value), point=points[i], row=rows[point.index-1], [cx,cy]=coordinates[i];
    resultActualPoint=point.index;
    highlight.setAttribute('cx',String(cx));highlight.setAttribute('cy',String(cy));
    selected.textContent=`第 ${point.index} 手 · 本手 ${bb(row.value)} · 累计 ${bb(point.subtotal)}`;
  }
  let current=points.findIndex(x=>x.index===resultActualPoint);
  if(current<0)current=points.length-1;
  picker.value=String(current);picker.onchange=updatePoint;updatePoint();
  chart.append(note,status,svg,flex('analysis-actual-point-control',label,picker,open),selected);
  return chart;
}

function renderAnalysis(){
  captureAnalysisColumnScroll();
  $$('[data-analysis]').forEach(x=>aria(x,x.dataset.analysis===analysis.tab));
  const all=analysis.data?.hands??[];
  syncAnalysisActionLines(analysis.data?.hands??null);
  const onUploads=analysis.tab==='uploads';
  $('#analyze').toggleAttribute('data-uploads-view',onUploads);
  $('#analyze').toggleAttribute('data-hands-view',analysis.tab==='hands');
  $('#analyze').toggleAttribute('data-reports-view',analysis.tab==='reports');
  $('#analyze').toggleAttribute('data-results-view',analysis.tab==='results');
  $('#analyze').toggleAttribute('data-stats-view',analysis.tab==='stats');
  $('#analyzeTitle').textContent=analysis.tab==='hands'?'手牌':analysis.tab==='reports'?'GTO 报告':analysis.tab==='results'?'结果':analysis.tab==='stats'?'统计':'牌谱分析';
  if($('#analysisHandsSearch').value!==$('#analysisSearch').value)$('#analysisHandsSearch').value=$('#analysisSearch').value;
  const uploadJump=analysis.tab==='hands'&&analysis.uploadJump&&uploads.canOpen(analysis.uploadJump.row)?analysis.uploadJump:null;
  const uploadStatus=uploadJump?.status??null;
  const uploadScoped=!!(uploadStatus||uploadJump?.warnings);
  $('#toggleAnalysisFilters').hidden=onUploads||uploadScoped;
  $('.analysis-hands-search').hidden=uploadScoped;
  $('.analysis-hands-filter-label').hidden=uploadScoped;
  if(onUploads||uploadScoped)setAnalysisFiltersOpen(false);
  $('#analysisSavedPanel').hidden=analysis.tab!=='stats';
  if(analysis.tab!=='stats'&&analysisSavedEdit)closeSavedAnalysisEdit();
  const analysisFilters=readAnalysisFilters();
  const activeFilters=describeAnalysisFilters(analysisFilters);
  $('#toggleAnalysisFilters').textContent=activeFilters.length?`▧ 筛选（${activeFilters.length}）`:'▧ 筛选';
  const matched=matchAnalysisHands(all,analysisFilters,safeCards);
  const activeGroup=analysis.tab==='hands'?analysis.group:null;
  const reportJump=analysis.tab==='hands'&&(!analysis.reportJump?.batch||analysis.reportJump.batch===analysis.data)?analysis.reportJump:null;
  const resultJump=analysis.tab==='hands'&&analysis.resultJump?.batch===analysis.data?analysis.resultJump:null;
  const reasonJump=reportJump?.reason?reportJump:null;
  const singleHandJump=(reasonJump?null:reportJump)??resultJump;
  const scopedHands=!!(uploadScoped||singleHandJump||reasonJump);
  const cohort=uploadJump?.warnings?uploads.warnedHands(uploadJump.row):uploadStatus?uploads.hands(uploadJump.row,uploadStatus):reasonJump?matched.filter(hand=>analysisUnsupportedReason(hand)===reasonJump.reason):singleHandJump?matched.filter(h=>h.id===singleHandJump.handId):activeGroup?analysisGroupHands(matched,activeGroup.key):matched;
  const review=analysis.tab==='hands'?analysisReview.select(cohort,!scopedHands&&!activeGroup):null;
  const filtered=review?sortAnalysisHands(review.hands,analysisHandsSort):cohort;
  const cursor=handsCursor(filtered,analysis.active);
  // Derived cursor may temporarily point elsewhere (or nowhere). Only an explicit
  // user navigation changes the selected hand; removing a filter restores it.
  const hand=filtered[cursor.index];
  const labels={graded:'已评分',unsupported:'不支持',ungraded:'未评估'};
  if(analysis.tab==='uploads'){
    const source=uploads.list();
    const rowCount=source.length;
    const activeCount=source.filter(({state})=>state==='current').length;
    const visible=uploadView==='analyses'?source.filter(({row})=>Number.isFinite(row.graded)):source;
    const tabs=flex('analysis-upload-tabs',...[
      ['uploads','导入批次'],['analyses','已分析批次'],
    ].map(([key,label])=>{
      const tab=btn(label,()=>{uploadView=key;renderAnalysis();$('#analysisUpload-'+key).focus();});
      tab.id='analysisUpload-'+key;aria(tab,uploadView===key);return tab;
    }));
    tabs.setAttribute('role','group');tabs.setAttribute('aria-label','导入记录视图');
    const open=btn('导入牌谱',()=>analysisImport.open(open),'primary');open.id='analysisUploadOpen';open.setAttribute('aria-haspopup','dialog');open.setAttribute('aria-controls','analysisImportDrawer');
    const diagnostics=e('dialog',null,'panel');
    diagnostics.setAttribute('aria-labelledby','analysisUploadDiagnosticsTitle');
    Object.assign(diagnostics.style,{width:'min(36rem, calc(100% - 24px))',maxHeight:'calc(100% - 24px)',overflow:'auto',margin:'auto',padding:'16px',
      background:'var(--panel, #172027)',color:'var(--text, #eef2f4)'});
    let diagnosticsOpener=null;
    diagnostics.addEventListener('close',()=>{
      diagnostics.replaceChildren();
      if(diagnosticsOpener?.isConnected)diagnosticsOpener.focus({preventScroll:true});
      diagnosticsOpener=null;
    });
    function explainImport(row,opener){
      const d=uploads.diagnostics(row);
      if(!d||!opener.isConnected||diagnostics.open)return;
      const heading=e('h3','本批导入诊断');heading.id='analysisUploadDiagnosticsTitle';heading.tabIndex=-1;
      const close=btn('返回导入记录',()=>diagnostics.close());
      close.style.minHeight='44px';
      const facts=e('ul');
      const text=[`识别并保留 ${d.recognized} 手`,`批内重复编号已跳过 ${d.duplicates} 手`,
        ...(d.skippedHeaders===null?[]:[`未识别标题已跳过 ${d.skippedHeaders} 手`]),
        ...(d.nonReplayable===null?[]:[`有标题但无可回放动作或有效牌面，已跳过 ${d.nonReplayable} 手`]),
        `保留手牌中含解析警告 ${d.warnedHands} 手`,
        `已评分 ${d.grade.graded} 手 · 不支持评分 ${d.grade.unsupported} 手 · 未评估 ${d.grade.ungraded} 手`];
      facts.append(...text.map(line=>e('li',line)));
      const reasons=e('ul');reasons.append(...d.reasonGroups.map(([reason,count])=>e('li',`${count} 手：${reason}`)));
      const correction=btn('编辑当前导入草稿',()=>{
        diagnosticsOpener=null;
        diagnostics.close();
        analysisImport.open(opener);
      });
      correction.style.minHeight='44px';correction.setAttribute('aria-haspopup','dialog');correction.setAttribute('aria-controls','analysisImportDrawer');
      const warned=uploads.warnedHands(row).length;
      const openWarned=warned?btn(`查看带解析警告的 ${warned} 手牌`,()=>{
        if(!uploads.canOpen(row))return;
        diagnosticsOpener=null;
        diagnostics.close();
        analysis.uploadJump={row,view:uploadView,previous:analysis.active,warnings:true,focus:opener.id};
        page('analyze','hands','upload-drilldown');
        $('#analysisHandsCount')?.focus();
      }):null;
      if(openWarned){openWarned.id='analysisUploadWarned';openWarned.style.minHeight='44px';}
      diagnostics.replaceChildren(heading,close,facts,...(openWarned?[openWarned]:[]),
        ...(d.notices.length?[e('h4','解析器提示'),...d.notices.map(line=>e('p',line,'muted'))]:[]),
        ...(d.reasonGroups.length?[e('h4','不支持评分的原因'),reasons,...(d.additionalReasons?[e('p',`另有 ${d.additionalReasons} 种原因，未在此展开。`,'muted')]:[])]:[]),
        e('p','批内重复保留首份可回放的记录。带警告的手牌可能仍可回看；不支持评分不等于未导入。','muted'),
        e('p','诊断仅在当前标签页保留。编辑按钮打开的是当前草稿，不会自动恢复旧输入或替换已导入的手牌。','muted'),correction);
      diagnosticsOpener=opener;
      diagnostics.showModal();heading.focus();
    }
    const rows=visible.map(({row:x,state})=>{
      const time=new Date(x.at).toLocaleString();
      let control=state==='empty'?'无有效手牌':'需重新导入';
      if(state==='current'){
        const drill=(id,label,status=null)=>{
          const button=btn(label,()=>{
            if(!uploads.canOpen(x))return;
            analysis.uploadJump={row:x,view:uploadView,previous:analysis.active,status,focus:id};
            page('analyze','hands','upload-drilldown');
            $('#analysisHandsCount')?.focus();
          });
          button.id=id;return button;
        };
        const counts=uploads.counts(x);
        const byStatus=flex('analysis-upload-statuses',
          ...Object.entries(analysisUploadStatuses).map(([value,label])=>{
            const button=drill('analysisUploadStatus-'+value,label+' '+counts[value]+' 手',value);
            button.disabled=!counts[value];
            return button;
          }));
        byStatus.setAttribute('role','group');
        byStatus.setAttribute('aria-label','按当前批次的评估状态查看');
        control=flex('analysis-upload-links',drill('analysisCurrentUpload','查看当前手牌'),byStatus);
      }
      const inspect=uploads.diagnostics(x)?btn('查看导入诊断',()=>explainImport(x,inspect)):null;
      if(inspect){if(state==='current')inspect.id='analysisCurrentUploadDiagnostics';inspect.style.minHeight='44px';inspect.setAttribute('aria-haspopup','dialog');}
      return [time,x.mode,x.count,x.graded??'—',x.duplicates??'—',x.warnings,inspect?flex('analysis-upload-links',control,inspect):control];
    });
    const emptyImport=btn('导入牌谱',()=>analysisImport.open(emptyImport));
    emptyImport.setAttribute('aria-haspopup','dialog');emptyImport.setAttribute('aria-controls','analysisImportDrawer');
    const empty=flex('analysis-upload-empty',
      e('h3',uploadView==='analyses'?'尚无已分析批次':'尚未导入牌谱'),
      e('p',uploadView==='analyses'?'选择「解析并评估」后，相应批次会显示在此处。':'导入本地 .txt 文件，或粘贴 PokerStars 英文牌谱。','muted'),
      emptyImport);
    replace('#analysisRows',
      flex('analysis-upload-head',flex('analysis-upload-title',e('h2','导入记录'),tabs),open),
      flex('facts',e('span','来源：本机文件或文本'),e('span','记录批次 '+rowCount),e('span','当前可查看 '+activeCount)),
      e('p','只保存时间和计数；替换当前导入或刷新页面后，旧记录不能打开。查看当前手牌时沿用筛选；按评估状态查看整个批次，不改已选条件。','muted'),
      rows.length?table(['本机时间','方式','手数','已评估','批内重复','批次级警告','查看手牌与诊断'],rows):empty,diagnostics);
    replace('#analysisDetail');return;
  }
  if(analysis.tab==='results'){
    const filterKey=JSON.stringify(analysisFilters);
    if(resultBatch!==analysis.data||resultFilterKey!==filterKey){
      resultPages={actual:1,model:1};resultBatch=analysis.data;resultFilterKey=filterKey;resultActualPoint=null;
    }
    const summary=summarizeAnalysisResults(filtered),actual=resultMode==='actual';
    const coverage=analysisResultCoverage(summary);
    const tabs=flex('analysis-results-tabs',...[['actual','实际净额'],['model','模型 EV 损失']].map(([key,label])=>{
      const b=btn(label,()=>{resultMode=key;renderAnalysis();$('#analysisResultMode-'+key).focus();});
      b.id='analysisResultMode-'+key;aria(b,resultMode===key);return b;
    }));
    tabs.setAttribute('role','group');tabs.setAttribute('aria-label','结果指标');
    const samples=actual?coverage.settledHands:coverage.scoredDecisions;
    const view=flex('analysis-results-view');
    const scope=e('p',`本机导入 · 当前筛选 ${summary.count} / ${all.length} 手牌。`,'muted analysis-report-scope');
    const focusTabs=()=>$('#analysisResultMode-'+resultMode).focus();
    const metrics=flex('analysis-results-totals',
      flex('panel',e('span','可核实实际净额'),e('strong',bb(summary.netBB)),
        e('small',`结算已核实 ${coverage.settledHands} / ${coverage.matched} 手`)),
      flex('panel',e('span','已评分模型 EV 总损失'),e('strong',bb(summary.lossBB)),
        e('small',`评分覆盖 ${coverage.scoredHands} / ${coverage.matched} 手 · ${coverage.scoredDecisions} 次决策`)));
    metrics.setAttribute('role','group');metrics.setAttribute('aria-label','两种指标的覆盖范围');
    const state=analysisResultsAvailability(all.length,summary.count,samples);
    const unknown=coverage.matched-coverage.settledHands;
    const unknownOnly=analysisFilters.analysisResult==='unknown';
    const settlementFilter=actual&&(unknownOnly||(unknown>0&&analysisFilters.analysisResult==='all'))
      ?btn(unknownOnly?'恢复全部结算状态':'只看结算未知 · '+unknown+' 手',()=>{
        $('#analysisResult').value=unknownOnly?'all':'unknown';
        invalidateSavedAnalysis();renderAnalysis();
        ($('#analysisSettlementFilter')??$('#analysisResultMode-actual'))?.focus();
      }):null;
    if(settlementFilter){
      settlementFilter.id='analysisSettlementFilter';
      settlementFilter.style.minHeight='44px';
    }
    if($('#analyzeRun').disabled){
      view.setAttribute('aria-busy','true');
      view.append(e('h3','正在评估新导入的牌谱'));
    }else if(state==='no-import'){
      const open=btn('导入牌谱',()=>analysisImport.open(open),'primary');
      open.setAttribute('aria-haspopup','dialog');open.setAttribute('aria-controls','analysisImportDrawer');
      view.append(e('h3','暂无可显示的结果'),e('p','导入本地牌谱后才会计算可核验的结果。','muted'),open);
    }else if(state==='no-match'){
      view.append(e('h3','当前筛选无符合条件的手牌'),
        btn('清除结果筛选',()=>{resetAnalysisFilters();focusTabs();}));
    }else if(state==='not-covered'&&!actual){
      view.append(e('h3','没有已评分的模型决策'),
        e('p','仅解析或模型未覆盖的局面不会被计入损失。','muted'));
    }else{
      const count=actual?coverage.matched:samples;
      const actualRows=actual?analysisActualResultRows(filtered):[];
      const {page:current,pages,start,end}=analysisResultPage(count,resultPages[resultMode]);
      const openResultHand=(row,rowId)=>{
        const exact=!actual&&Number.isInteger(row.step);
        const source=filtered.find(h=>h.id===row.id);
        if(!source)return;
        const marker=modern?crypto.randomUUID():null;
        analysis.resultJump={handId:row.id,rowId,mode:resultMode,page:current,batch:analysis.data,filterKey,
          previous:analysis.active,previousReplayCollapsed:analysis.replayCollapsed,
          exact,step:exact?row.step:null,historyMarker:marker};
        if(marker){
          analysisResultReplayHistory.set(marker,analysis.resultJump);
          if(analysisResultReplayHistory.size>50)analysisResultReplayHistory.delete(analysisResultReplayHistory.keys().next().value);
        }
        analysis.active=row.id;analysis.replayCollapsed=false;
        if(exact)analysisReplaySteps.set(source,row.step);
        page('analyze','hands','result-drilldown');
        ($('#analysisDetailTitle')??$('#analysisReturnToResults'))?.focus();
      };
      const openHand=(row,index)=>{
        const rowId='analysisResultRow-'+resultMode+'-'+index;
        const exact=!actual&&Number.isInteger(row.step);
        const button=btn('#'+row.id,()=>openResultHand(row,rowId));
        button.id=rowId;
        button.setAttribute('aria-label',exact
          ?'回放决策：#'+row.id+' · '+(streetLabel[row.street]??'')+' · '+(actionWord[row.action]??row.action??'')
          :'打开手牌：#'+row.id);
        return button;
      };
      const details=actual?table(['序号','手牌','记录日期','位置','底池类型','实际净额','已核实累计净额'],
        actualRows.slice(start,end).map((x,i)=>[
          x.index,openHand(x,start+i),formatAnalysisHandTime(x.recordedAt),x.position??'—',x.potType??'—',
          x.value===null?'未知':bb(x.value),bb(x.verifiedSubtotal),
        ])):table(['手牌','街道','模型节点','动作','参考频率','最佳 EV','实选 EV','模型损失'],summary.decisions.slice(start,end).map((d,i)=>[
        openHand(d,start+i),streetLabel[d.street]??'—',d.node??'—',actionWord[d.action]??d.action??'—',pct(d.frequency),bb(d.bestEv),bb(d.ev),bb(d.loss),
      ]));
      details.tabIndex=0;details.setAttribute('role','region');details.setAttribute('aria-label','结果明细表，可横向滚动');
      if(actual&&samples>=2)details.setAttribute('aria-describedby','analysisActualChartNote');
      const changePage=(next,control)=>{
        resultPages[resultMode]=next;renderAnalysis();
        const button=$('#'+control);
        (button&&!button.disabled?button:$('#analysisResultPageLabel'))?.focus();
      };
      const previous=btn('上一页',()=>changePage(current-1,'analysisResultPrevious'));
      previous.id='analysisResultPrevious';previous.disabled=current===1;
      const next=btn('下一页',()=>changePage(current+1,'analysisResultNext'));
      next.id='analysisResultNext';next.disabled=current===pages;
      const pageLabel=e('span',`第 ${current} / ${pages} 页 · ${start+1}–${end} / ${count} ${actual?'手':'次决策'}`);
      pageLabel.id='analysisResultPageLabel';pageLabel.tabIndex=-1;pageLabel.setAttribute('aria-live','polite');
      const pagination=flex('analysis-results-pagination',previous,pageLabel,next);
      pagination.setAttribute('role','group');pagination.setAttribute('aria-label','结果分页');
      if(actual&&!samples)view.append(e('h3','没有可核实的净额样本'),
        e('p','以下手牌仍可打开核对牌谱；未知不记为 0 BB。仅解析不会核实结算。','muted'));
      view.append(
        e('p',actual?'按当前筛选后的牌谱原顺序排列，不按日期推断。累计只加可核实净额；未知留空，未做全下权益调整。':'按命中手牌的全部已评分决策计算，损失从高到低排列。与实际盈亏无关，同一手可含多次决策。','muted'),
        ...(actual&&samples?[renderActualResultChart(actualRows,row=>openResultHand(row,'analysisActualPointReplay'))]:[]),details,...(pages>1?[pagination]:[]));
    }
    if(!$('#analyzeRun').disabled){
      if(settlementFilter)view.prepend(flex('analysis-results-pagination',settlementFilter));
      if(summary.count)view.prepend(metrics);
    }
    replace('#analysisRows',tabs,scope,view);replace('#analysisDetail');return;
  }
  if(analysis.tab==='stats'){
    const stats=summarizeAnalysisStats(filtered,analysisFilters.analysisAction);
    const scope=e('p',`筛选命中 ${stats.matched} / ${all.length} 手`,'muted analysis-stats-scope');
    scope.setAttribute('role','status');
    const cards=flex('analysis-stats-metrics',...analysisStatsMetrics(stats,all.length,bb)
      .map(([label,value,count])=>flex('panel',e('span',label),e('strong',value),e('small',count))));
    const detail=stats.riverDecision;
    const decisionLabel=actionWord[analysisFilters.analysisAction];
    const decision=detail?flex('analysis-stats-section',
      e('h3',`英雄河牌：${decisionLabel}`),
      e('p',`${detail.count} 次已评分匹配决策 · 总损失 ${detail.count?bb(detail.lossBB):'—'} · 平均损失 ${detail.count?bb(detail.lossBB/detail.count):'—'}。`,'muted')):null;
    const chips=flex('analysis-active-filters');
    chips.setAttribute('role','group');chips.setAttribute('aria-label','当前统计筛选');
    for(const {field,label} of activeFilters){
      const chip=btn(label+' ×',()=>{
        $('#'+field).value=analysisFilterDefaults[field];
        invalidateSavedAnalysis();renderAnalysis();
        ($('#analysisRows .analysis-active-filters button')??$('#toggleAnalysisFilters')).focus();
      });
      chip.setAttribute('aria-label','移除筛选：'+label);chips.append(chip);
    }
    const groupRows=stats.matched?table(['位置 / 底池','手数','净额样本','可核实净额','整手 EV 样本','整手平均模型损失'],
      stats.groups.map(v=>{
        const openGroup=btn(v.name,()=>{
          // The Stats row counts the whole group, not a previously queued subset.
          enterAnalysisStatsGroup(v.key,v.name);page('analyze','hands','stats-drilldown');
          $('#analysisGroupLabel').focus();
        });
        openGroup.dataset.analysisGroupKey=v.key;
        return [openGroup,v.hands,v.netCount,v.netCount?bb(v.netBB):'—',v.scoredCount,v.scoredCount?bb(v.lossBB/v.scoredCount):'—'];
      })):null;
    if(groupRows){groupRows.classList.add('analysis-stats-table');groupRows.tabIndex=0;
      groupRows.setAttribute('role','region');groupRows.setAttribute('aria-label','位置与底池统计表，可横向滚动');}
    const content=groupRows?flex('analysis-stats-section',e('h3','按位置及底池类型'),groupRows):
      flex('analysis-stats-section analysis-stats-empty',
        e('h3',$('#analyzeRun').disabled?'正在分析牌谱':all.length?'当前筛选没有匹配的手牌':'尚未导入牌谱'),
        e('p',all.length?'可调整筛选后查看同一批手牌。':'已保存的筛选仍可选择；此浏览器不保存导入的牌谱。','muted'),
        all.length?btn('清除筛选',()=>{resetAnalysisFilters();$('#toggleAnalysisFilters').focus();}):
          btn('导入牌谱',()=>analysisImport.open($('#analysisStatsImport'))));
    if(!all.length&&!groupRows){const open=content.querySelector('button');open.id='analysisStatsImport';
      open.setAttribute('aria-haspopup','dialog');open.setAttribute('aria-controls','analysisImportDrawer');}
    replace('#analysisRows',...(activeFilters.length?[chips]:[]),scope,...(stats.matched?[cards]:[]),...(stats.matched&&decision?[decision]:[]),content);
    replace('#analysisDetail');return;
  }
  if(analysis.tab==='reports'){
    reportDecisions.sync(analysis.data,JSON.stringify(activeFilters),reportFocus);
    const r=summarizeAnalysisGtoReport(filtered);
    const openImport=btn('导入牌谱',()=>analysisImport.open(openImport),'primary');
    openImport.setAttribute('aria-haspopup','dialog');openImport.setAttribute('aria-controls','analysisImportDrawer');
    const group=renderAnalysisReportControls({layout:reportLayout,street:reportFocus},(control,value,id)=>{
      ({layout:reportLayout,street:reportFocus}=selectAnalysisReportControl({layout:reportLayout,street:reportFocus},control,value));
      renderAnalysis();$('#'+id)?.focus();
    });
    const loading=$('#analyzeRun').disabled;
    const scope=e('p',`本机导入 · 当前筛选 ${r.count} / ${all.length} 手牌；使用本地模型。`,'muted analysis-report-scope');
    const view=flex('analysis-report-board');
    if(loading){
      view.setAttribute('aria-busy','true');
      view.append(e('h3','正在评估新导入的牌谱'),e('p','净额和模型评分将在分析结束后更新。','muted'));
    }else if(!r.count){
      view.append(e('h3',all.length?'当前筛选无符合条件的手牌':'暂无可报告的手牌'),
        e('p',all.length?'清除筛选可重新查看当前批次。':'导入支持的本地牌谱后可查看分析覆盖率。','muted'),
        all.length?btn('清除报告筛选',()=>{resetAnalysisFilters();$('#analysis-report-layout-'+reportLayout)?.focus();}):openImport);
    }else if(reportLayout==='general'){
      const cards=[['已评分手牌',`${r.graded} / ${r.count}`],['不支持评分',r.unsupported],['仅解析 / 未评估',r.ungraded],
        ['整手模型 EV 损失',r.lossCount?bb(r.lossBB):'—'],['可核实净额',r.netCount?bb(r.netBB):'—']];
      view.append(flex('analysis-report-metrics',...cards.map(([label,value])=>flex('panel',e('span',label),e('strong',value)))),
        e('p',`整手 EV 有效样本：${r.lossCount} 手；可核实净额样本：${r.netCount} 手。实际盈亏与模型 EV 损失不是同一个指标。`,'muted'),
        e('h3','各街评分覆盖'),
        table(['街道','识别的英雄动作','已评分英雄决策','决策 EV 损失'],r.streets.map(x=>[streetLabel[x.street],x.observed,x.scored,x.scored?bb(x.lossBB):'未覆盖'])));
      if(r.reasons.length)view.append(e('h3','未评分原因'),table(['原因','手数'],r.reasons.map(([reason,count],index)=>{
        const rowId='analysisReportReason-'+index;
        const openReason=btn(reason,()=>{
          const first=filtered.find(hand=>analysisUnsupportedReason(hand)===reason);
          if(!first)return;
          analysis.reportJump={reason,rowId,batch:analysis.data,filterKey:JSON.stringify(readAnalysisFilters()),
            previous:analysis.active,previousReplayCollapsed:analysis.replayCollapsed};
          analysis.active=first.id;analysis.replayCollapsed=true;
          page('analyze','hands','report-drilldown');$('#analysisReportReasonHeading')?.focus();
        },'analysis-report-reason');
        openReason.id=rowId;openReason.setAttribute('aria-label','查看未评分手牌：'+reason+' · '+count+' 手');
        return [openReason,count];
      })));
    }else{
      const street=r.streets.find(x=>x.street===reportFocus), errors=r.mistakes.filter(x=>x.street===reportFocus);
      view.append(e('h3',`${streetLabel[reportFocus]}决策报告`),
        e('p',`识别的英雄动作：${street.observed}；有模型 EV 的决策：${street.scored}。`,'muted'));
      if(!street.scored)view.append(e('p',street.observed?'当前模型未覆盖此街已识别的决策，不显示不存在的频率或零损失。':'当前筛选未记录此街英雄动作。','note'));
      else{
        view.append(e('p',`模型 EV 总损失 ${bb(street.lossBB)} · 平均 ${bb(street.lossBB/street.scored)}（分母：${street.scored} 次已评分决策）。`,'muted'));
        if(reportLayout==='overview')view.append(btn('查看损失明细',()=>{reportLayout='detail';renderAnalysis();$('#analysis-report-layout-'+reportLayout)?.focus();}));
        else if(!errors.length)view.append(e('p','本筛选的已评分决策未观察到正的模型 EV 损失。','muted'));
        else{
          const list=reportDecisions.view(errors);
          const sort=e('select');
          sort.id='analysisReportDecisionSort';sort.setAttribute('aria-label','损失决策排序');
          for(const [key,label] of [['descending','损失从高到低'],['ascending','损失从低到高']]){
            const item=e('option',label);item.value=key;sort.append(item);
          }
          sort.value=list.order;
          sort.onchange=()=>{reportDecisions.sort(sort.value);renderAnalysis();$('#analysisReportDecisionSort')?.focus();};
          const summary=e('p',`正损失决策 ${list.total} 次 · 当前第 ${list.start+1}–${list.end} 次`,'muted');
          summary.setAttribute('role','status');
          view.append(flex('toolbar',summary,sort));
          if(list.pages>1){
            const pager=e('nav',null,'toolbar analysis-report-pagination');
            pager.setAttribute('aria-label','损失决策分页');
            const makeMove=(direction,label,delta,disabled)=>{
              const control=btn(label,()=>{
                reportDecisions.go(list.page+delta);renderAnalysis();
                const same=$('#analysisReportDecisionPage-'+direction);
                const other=$('#analysisReportDecisionPage-'+(direction==='next'?'previous':'next'));
                (same&&!same.disabled?same:other&&!other.disabled?other:$('#analysisReportDecisionSort'))?.focus();
              });
              control.id='analysisReportDecisionPage-'+direction;control.disabled=disabled;return control;
            };
            pager.append(makeMove('previous','上一页',-1,list.page===1),e('span',`第 ${list.page} / ${list.pages} 页`),
              makeMove('next','下一页',1,list.page===list.pages));
            view.append(pager);
          }
          view.append(table(['手牌','英雄动作','模型 EV 损失'],list.rows.map(({decision:x,index})=>{
            const rowId='analysisReportDecision-'+index;
            const jump=btn('#'+x.id,()=>{
              const source=filtered.find(h=>h.id===x.id);
              if(!source)return;
              analysis.reportJump={handId:x.id,rowId,scope:list.scope,previous:analysis.active,
                previousReplayCollapsed:analysis.replayCollapsed,exact:Number.isInteger(x.step)};
              analysis.active=x.id;analysis.replayCollapsed=false;
              if(Number.isInteger(x.step))analysisReplaySteps.set(source,x.step);
              page('analyze','hands','report-drilldown');$('#analysisDetailTitle')?.focus();
            });
            jump.id=rowId;
            jump.setAttribute('aria-label',(Number.isInteger(x.step)?'回放决策：':'打开手牌：')+'#'+x.id+' · '+(actionWord[x.action]??x.action));
            return [jump,actionWord[x.action]??x.action,bb(x.loss)];
          })));
        }
      }
    }
    replace('#analysisRows',group,scope,view);replace('#analysisDetail');return;
  }
  const act=a=>a?.map(x=>actionWord[x]??x).join(' → ')||'—';
  const resultsPage=handsPage(filtered,cursor);
  const shown=resultsPage.rows;
  const pageControls=renderHandsPagination(resultsPage,(id,direction)=>{
    analysis.active=id;renderAnalysis();
    const same=$('#analysisHandsPage-'+direction);
    const opposite=$('#analysisHandsPage-'+(direction==='next'?'previous':'next'));
    (same&&!same.disabled?same:opposite&&!opposite.disabled?opposite:$('#analysisHandsCount'))?.focus();
  });
  const groupLabel=activeGroup?e('span','统计分组：'+activeGroup.name):null;
  if(groupLabel){groupLabel.id='analysisGroupLabel';groupLabel.tabIndex=-1;}
  const groupNotice=groupLabel?flex('toolbar',groupLabel,e('span','显示此分组全部匹配手牌；不会更改手牌列表的待复盘筛选。','muted'),
    btn('清除分组',()=>{
      leaveAnalysisStatsGroup();renderAnalysis();$('#analysisHandsCount').focus();
    }),btn('返回统计',()=>returnToAnalysisStats(activeGroup.key))):null;
  const resultsCount=e('p',resultsPage.pages>1?`筛选命中 ${resultsPage.total} 手 · 本页 ${shown.length} 手`:`${shown.length} / ${filtered.length} 筛选结果`,'muted');
  resultsCount.id='analysisHandsCount';resultsCount.tabIndex=-1;
  const onlyMarked=renderAnalysisReviewToggle('仅看待复盘',review.only,()=>{
    analysisReview.setOnly(!analysisReview.only());renderAnalysis();$('#analysisOnlyMarked').focus();
  });
  onlyMarked.id='analysisOnlyMarked';onlyMarked.disabled=!all.length||scopedHands||!!activeGroup;onlyMarked.hidden=scopedHands||!!activeGroup;
  let bulkControls=null;
  if(all.length&&!scopedHands){
    const unmarked=cohort.length-review.pending,lastBulk=analysisReview.lastBulk();
    function redrawReview(target,message){
      renderAnalysis();
      ($('#'+target)??$(activeGroup?'#analysisGroupLabel':'#analysisOnlyMarked'))?.focus();
      const status=$('#analysisBulkReviewStatus');if(status)status.textContent=message;
    }
    function changeMarked(value){
      const count=analysisReview.bulk(cohort,value);
      if(count)redrawReview('analysisUndoBulkReview',value?`已标记 ${count} 手待复盘。`:`已移除 ${count} 手待复盘。`);
    }
    const add=btn(`标记 ${unmarked} 手待复盘`,()=>changeMarked(true));
    add.id='analysisBulkAdd';add.hidden=review.only||!unmarked;
    const remove=btn(`移除 ${review.pending} 手待复盘`,()=>changeMarked(false));
    remove.id='analysisBulkRemove';remove.hidden=!review.pending;
    const undo=btn('撤销上次批量操作',()=>{
      const undone=analysisReview.undoBulk();
      if(undone){
        const after=analysisReview.select(cohort,!activeGroup);
        const fallback=activeGroup?'analysisGroupLabel':'analysisOnlyMarked';
        const target=undone.value?(!after.only&&cohort.length>after.pending?'analysisBulkAdd':fallback):
          (after.pending?'analysisBulkRemove':fallback);
        redrawReview(target,`已撤销：还原 ${undone.count} 手的待复盘状态。`);
      }
    });
    undo.id='analysisUndoBulkReview';undo.hidden=!lastBulk;
    const status=e('span',lastBulk?`上次批量${lastBulk.value?'标记':'移除'} ${lastBulk.count} 手，可撤销。`:'','muted');
    status.id='analysisBulkReviewStatus';status.setAttribute('role','status');status.setAttribute('aria-atomic','true');
    const actions=flex('toolbar analysis-bulk-review',add,remove,undo);
    actions.setAttribute('role','group');actions.setAttribute('aria-label','批量待复盘');
    bulkControls=flex('analysis-bulk-review-panel',e('p',`批量范围：当前筛选及分组的 ${cohort.length} 手，不限当前页展示。标记只保留在当前导入。`,'muted'),actions,status);
  }
  const filterBar=flex('analysis-active-filters');
  filterBar.setAttribute('role','group');filterBar.setAttribute('aria-label','当前手牌筛选');
  for(const {field,label} of activeFilters){
    const clear=btn(label+' ×',()=>{
      $('#'+field).value=analysisFilterDefaults[field];
      invalidateSavedAnalysis();renderAnalysis();
      $('#analysisActive-'+field)?.focus();
      if(!$('#analysisActive-'+field))$('#toggleAnalysisFilters').focus();
    });
    clear.id='analysisActive-'+field;clear.setAttribute('aria-label','移除筛选：'+label);filterBar.append(clear);
  }
  const displayStatus=analysisHandsAvailability(all.length,filtered.length,review.only);
  let view;
  if(displayStatus==='populated'){
    const densityName={S:'紧凑',M:'标准',L:'宽松'};
    const sortable=new Set(handSortKeys);
    const options=e('dialog',null,'analysis-column-menu');
    options.id='analysisColumnMenu';
    options.setAttribute('aria-labelledby','analysisColumnMenuTitle');
    let columnOpener=null,grid;
    const focusOpener=()=>columnOpener?.isConnected&&columnOpener.focus({preventScroll:true});
    options.addEventListener('close',focusOpener);
    const applySort=(key,direction)=>{
      const previousTop=grid.scrollTop,showTimeline=$('#analysisDetail details')?.open;
      if(options.open)options.close();
      analysisHandsSort=direction?{key,direction}:nextAnalysisHandSort(analysisHandsSort,key);
      renderAnalysis();
      const newGrid=$('#analysisRows .analysis-hands-table');
      if(newGrid)newGrid.scrollTop=previousTop;
      if(showTimeline&&$('#analysisDetail details'))$('#analysisDetail details').open=true;
      $('#analysisSort-'+key)?.focus({preventScroll:true});
    };
    const refreshGrid=(key)=>{
      const top=grid.scrollTop,next=buildGrid();
      captureAnalysisColumnScroll();
      grid.replaceWith(next);grid=next;
      analysisColumnScroll.restore(grid,analysis.data);grid.scrollTop=top;
      document.getElementById('analysisColumn-'+key)?.focus({preventScroll:true});
    };
    const openColumn=(key,trigger)=>{
      const label=analysisHandColumns[key],side=analysisColumns.side(key);
      columnOpener=trigger;
      const title=e('strong',label+'列选项');title.id='analysisColumnMenuTitle';
      const edit=fn=>{options.close();fn();refreshGrid(key);};
      const moveLeft=btn('左移',()=>edit(()=>analysisColumns.move(key,-1)));
      const moveRight=btn('右移',()=>edit(()=>analysisColumns.move(key,1)));
      moveLeft.disabled=!analysisColumns.canMove(key,-1);moveRight.disabled=!analysisColumns.canMove(key,1);
      options.replaceChildren(title,
        ...(key==='recordedAt'?[e('p','按牌谱所记的当地钟表时间排序，不转换时区；同日只有日期的记录排在精确时间之后。','muted')]:[]),
        ...(sortable.has(key)?[btn('升序排列',()=>applySort(key,'ascending')),btn('降序排列',()=>applySort(key,'descending'))]:[]),
        btn('固定到左侧',()=>edit(()=>analysisColumns.pin(key,'left'))),
        btn('固定到右侧',()=>edit(()=>analysisColumns.pin(key,'right'))),
        ...(side?[btn('取消固定',()=>edit(()=>analysisColumns.pin(key,null)))]:[]),
        moveLeft,moveRight,btn('关闭列选项',()=>options.close()));
      options.showModal();
    };
    function buildGrid(){
      const keys=analysisColumns.columns();
      const headers=keys.map(key=>{
        const label=analysisHandColumns[key];
        const direction=analysisHandsSort?.key===key?analysisHandsSort.direction:null;
        const text=sortable.has(key)?btn(label+(direction==='ascending'?' ↑':direction==='descending'?' ↓':''),()=>applySort(key),'analysis-hands-sort'):e('span',label);
        if(sortable.has(key)){text.id='analysisSort-'+key;text.setAttribute('aria-label','按'+label+'排序');}
        if(key==='recordedAt')text.title='按牌谱所记日期和当地钟表时间排序，不转换时区；同日仅有日期的手牌排在精确时间之后。';
        const menu=btn('⋮',()=>openColumn(key,menu),'analysis-column-trigger');
        menu.id='analysisColumn-'+key;
        menu.setAttribute('aria-label',label+'列选项');menu.setAttribute('aria-haspopup','dialog');menu.setAttribute('aria-controls',options.id);
        return flex('analysis-column-heading',text,menu);
      });
      const box=table(headers,shown.map(h=>{
        const a=h.analysis??{};
        const opener=btn('#'+h.id+(analysisReview.has(h.id)?' · 待复盘':''),()=>{
          analysis.active=h.id;analysis.replayCollapsed=false;
          renderAnalysis();$('#analysisDetailTitle')?.focus();
        });
        opener.dataset.analysisHandId=h.id;
        opener.setAttribute('aria-controls','analysisDetail');
        opener.setAttribute('aria-expanded',String(!analysis.replayCollapsed&&h.id===cursor.current));
        const cols={
          hand:opener,recordedAt:formatAnalysisHandTime(h.recordedAt),
          position:a.position??'—',board:cardRow(h.board),potType:a.potType??'—',
          ...Object.fromEntries(streets.map(([k])=>[k,act(a.streetActions?.[k])])),
          finalPotBB:Number.isFinite(a.finalPotBB)?a.finalPotBB.toFixed(2):'—',
          resultBB:Number.isFinite(a.resultBB)?(a.resultBB>0?'+':'')+a.resultBB.toFixed(2):'—',
          loss:bb(a.loss),status:labels[a.status]??'未评估',
        };
        return keys.map(key=>cols[key]);
      }),shown.findIndex(h=>h.id===cursor.current));
      box.classList.add('analysis-hands-table');box.tabIndex=0;box.setAttribute('role','region');box.setAttribute('aria-label','手牌结果表，可横向滚动');
      box.dataset.density=analysisHandsDensity.get();
      for(const row of box.querySelectorAll('tr'))[...row.cells].forEach((cell,i)=>{
        const key=keys[i],side=analysisColumns.side(key);
        cell.dataset.column=key;
        if(side)cell.dataset.pinned=side;
        if(cell.tagName==='TH'){cell.scope='col';if(key===analysisHandsSort?.key)cell.setAttribute('aria-sort',analysisHandsSort.direction);}
      });
      return box;
    }
    grid=buildGrid();
    const density=e('select',null,'analysis-hands-density');
    density.id='analysisHandsDensity';
    for(const [value,name] of Object.entries(densityName)){
      const option=e('option',name);option.value=value;density.append(option);
    }
    density.value=grid.dataset.density=analysisHandsDensity.get();
    density.onchange=()=>{grid.dataset.density=analysisHandsDensity.set(density.value);};
    const densityLabel=e('label','行高');
    densityLabel.htmlFor=density.id;
    densityLabel.append(density);
    const settings=e('details',null,'analysis-hands-options');
    const settingsTrigger=e('summary','视图设置');
    const columns=e('details',null,'analysis-columns-choices');
    const columnsTrigger=e('summary','列显示');
    const visibility=[];
    for(const [key,label] of Object.entries(analysisHandColumns)){
      const check=e('input');check.type='checkbox';check.id='analysisVisible-'+key;
      check.checked=analysisColumns.visible(key);check.disabled=key==='hand';
      check.onchange=()=>{analysisColumns.show(key,check.checked);refreshGrid();};
      const row=e('label');row.htmlFor=check.id;row.append(check,e('span',label));
      columns.append(row);visibility.push([key,check]);
    }
    columns.prepend(columnsTrigger);
    columns.append(btn('恢复默认列布局',()=>{
      analysisColumns.reset();for(const [key,input] of visibility)input.checked=analysisColumns.visible(key);refreshGrid();
    }));
    settings.append(settingsTrigger,densityLabel,columns);
    settings.addEventListener('keydown',ev=>{
      if(ev.key==='Escape'&&settings.open&&!ev.defaultPrevented){
        settings.open=false;settingsTrigger.focus();ev.preventDefault();
      }
    });
    const pinNotice=e('p','表格较窄，已固定的列仍保留在两端，但会随表格滚动。扩大表格后自动恢复固定。','analysis-pin-width-note muted');
    view=flex('analysis-hands-grid',settings,pinNotice,grid,options);
  }else if(displayStatus==='empty-import'){
    const open=btn('导入牌谱',()=>analysisImport.open(open),'primary');
    open.setAttribute('aria-haspopup','dialog');open.setAttribute('aria-controls','analysisImportDrawer');
    view=flex('analysis-hands-empty',e('h3','没有手牌'),e('p','导入本地牌谱后，手牌与逐街回放会显示在此处。','muted'),open);
  }else if(displayStatus==='empty-review'){
    view=flex('analysis-hands-empty',e('h3','没有匹配的待复盘手牌'),e('p','可退出待复盘视图继续查看当前筛选结果。','muted'),
      btn('显示全部筛选结果',()=>{analysisReview.setOnly(false);renderAnalysis();$('#analysisOnlyMarked').focus();}));
  }else{
    view=flex('analysis-hands-empty',e('h3','没有符合条件的手牌'),e('p','清空筛选可返回当前导入批次。','muted'),
      btn('清除手牌筛选',()=>{resetAnalysisFilters();$('#analysisHandsCount').focus();}));
  }
  const reportOrigin=reasonJump
    ? e('strong','未评分原因：'+reasonJump.reason+' · '+filtered.length+' 手')
    : e('span',reportJump?.exact?'从 GTO 报告打开对应实录决策。':'从 GTO 报告打开手牌；无法核对确切实录步骤。');
  if(reasonJump){reportOrigin.id='analysisReportReasonHeading';reportOrigin.tabIndex=-1;}
  const reportNotice=reportJump?flex('toolbar',reportOrigin,btn('返回 GTO 报告',()=>{
    analysis.active=reportJump.previous;analysis.replayCollapsed=reportJump.previousReplayCollapsed;
    page('analyze','reports');
    const sameScope=reasonJump
      ? reasonJump.filterKey===JSON.stringify(readAnalysisFilters())
      : reportJump.scope===reportDecisions.sync(analysis.data,JSON.stringify(describeAnalysisFilters(readAnalysisFilters())),reportFocus);
    ((sameScope?$('#'+reportJump.rowId):null)??$('#analysis-report-layout-'+reportLayout))?.focus();
  })):null;
  let resultNotice=null;
  if(resultJump){
    const back=btn('返回结果',()=>{
      if(resultJump.batch!==analysis.data)return;
      analysis.active=resultJump.previous;analysis.replayCollapsed=resultJump.previousReplayCollapsed;
      resultMode=resultJump.mode;
      const sameScope=resultJump.filterKey===JSON.stringify(readAnalysisFilters());
      if(sameScope)resultPages[resultMode]=resultJump.page;
      page('analyze','results');
      ((sameScope?$('#'+resultJump.rowId):null)??$('#analysisResultMode-'+resultMode))?.focus();
    });
    back.id='analysisReturnToResults';
    resultNotice=flex('toolbar',e('span',resultJump.exact?'从模型 EV 损失打开对应实录决策。'
      :resultJump.mode==='model'?'从模型 EV 损失打开手牌；无法核对确切实录步骤。':'从实际净额结果打开对应手牌。'),back);
  }
  const uploadNotice=uploadJump?flex('toolbar',
    e('span','当前导入：'+uploadJump.row.mode+' · '+uploadJump.row.count+' 手 · '+new Date(uploadJump.row.at).toLocaleString()),
    ...(uploadScoped?[e('span',(uploadJump.warnings?'解析警告':analysisUploadStatuses[uploadStatus])+' · '+cohort.length+' 手；按当前批次查看，暂不应用手牌筛选。')]:[]),
    btn('返回导入记录',()=>{
      if(!uploads.canOpen(uploadJump.row))return;
      analysis.active=uploadJump.previous;
      uploadView=uploadJump.view;
      page('analyze','uploads');
      const returnControl=$('#'+uploadJump.focus);
      if(uploadJump.warnings&&returnControl){
        returnControl.click();
        ($('#analysisUploadWarned')??returnControl).focus();
      }else (returnControl??$('#analysisCurrentUpload')??$('#analysisUpload-'+uploadView))?.focus();
    })):null;
  replace('#analysisRows',...(reportNotice?[reportNotice]:[]),...(resultNotice?[resultNotice]:[]),...(uploadNotice?[uploadNotice]:[]),...(groupNotice?[groupNotice]:[]),...(!uploadScoped&&activeFilters.length?[filterBar]:[]),
    flex('analysis-hands-summary',resultsCount,flex('toolbar',onlyMarked,renderAnalysisCsvExport(filtered))),
    all.length?renderAnalysisReviewSummary(review):e('span'),...(bulkControls?[bulkControls]:[]),...(pageControls?[pageControls]:[]),
    ...(all.length?[e('p','CSV 包含全部筛选命中手牌的衍生统计，不含牌号、玩家名、卡牌或原始动作。','muted')]:[]),view);
  if(!hand||analysis.replayCollapsed){
    replace('#analysisDetail');analysisColumnScroll.restore(analysisScrollGrid(),analysis.data);return;
  }
  const a=hand.analysis??{}, rows=[];
  const batch=analysis.data, scoredSteps=analysisScoredReplaySteps(hand);
  let modelRowOpener=null;
  const returnToModelRow=btn('返回原模型评估行',()=>{
    if(!modelRowOpener?.isConnected)return;
    const opener=modelRowOpener;
    modelRowOpener=null;
    returnToModelRow.hidden=true;
    opener.focus();
  });
  returnToModelRow.hidden=true;
  returnToModelRow.style.minHeight='44px';
  if(a.status==='graded'){
    const joint=a.model==='turn-river';
    rows.push(e('h3',joint?'模型评估：转牌 → 河牌联合决策':'模型评估：河牌决策'),flex('facts',
      ...(joint?[e('span','转牌初始底池 '+bb(a.turnPot)),e('span','转牌有效筹码 '+bb(a.turnStack)),e('span','转牌模型下注 '+bb(a.turnBet))]:[]),
      e('span','河牌初始底池 '+bb(a.pot)),e('span','河牌有效筹码 '+bb(a.stack)),e('span','河牌模型下注 '+bb(a.bet)),e('span','NashConv '+bb(a.nashConv))),
      table(['街道','实录回放','决策节点','动作','模型频率','动作 EV','最佳 EV','EV 损失'],a.decisions.map((d,i)=>{
        const step=scoredSteps.get(i);
        let target='无法精确匹配';
        if(step!==undefined){
          const jump=btn('查看实录',()=>{
            if(!jump.isConnected||analysis.data!==batch||analysis.tab!=='hands'||!replay.goToSourceStep(step))return;
            modelRowOpener=jump;
            returnToModelRow.textContent='返回原模型评估行';
            returnToModelRow.hidden=false;
            replay.focus();
          });
          jump.setAttribute('aria-label','查看实录：'+streetLabel[d.street??'river']+' · '+(actionWord[d.action]??d.action)+'（第 '+(i+1)+' 条评分）');
          jump.style.minHeight='44px';
          target=jump;
        }
        return [streetLabel[d.street??'river'],target,d.node,actionWord[d.action]??d.action,pct(d.frequency),bb(d.ev),bb(d.bestEv),bb(d.loss)];
      })),e('p',a.provenance,'muted'));
  }else if(a.reason)rows.push(e('p','未评分：'+a.reason,'note'));
  const scroll=table(['街道','玩家','动作','实录金额'],hand.actions.map(x=>[streetLabel[x.street]??'摊牌',x.player,(actionWord[x.type]??x.type)+(x.allIn?' · 全下':''),x.to!=null?`${x.amount} → ${x.to}`:(x.amount??'—')]));
  const timeline=e('details');timeline.append(e('summary','查看原始动作时间线'),scroll);
  const detailTitle=e('h3','#'+hand.id+' · '+(hand.hero??'未识别英雄'));
  detailTitle.id='analysisDetailTitle';detailTitle.tabIndex=-1;detailTitle.dataset.analysisActiveHand=hand.id;
  const navigation=renderHandsNavigation(cursor,filtered.length,(id,direction)=>{
    analysis.active=id;renderAnalysis();
    const same=$('#analysisHandMove-'+direction);
    const opposite=$('#analysisHandMove-'+(direction==='next'?'previous':'next'));
    (same&&!same.disabled?same:opposite&&!opposite.disabled?opposite:$('#analysisDetailTitle'))?.focus();
  },()=>{
    analysis.active=hand.id;analysis.replayCollapsed=true;
    renderAnalysis();
    const row=$$('#analysisRows [data-analysis-hand-id]').find(button=>button.dataset.analysisHandId===hand.id);
    if(row){row.scrollIntoView({block:'nearest',inline:'nearest'});row.focus();}
    else $('#analysisHandsCount')?.focus();
  });
  const currentBoard=flex('analysis-replay-board');
  const shownCards=flex('analysis-replay-showdown');
  shownCards.hidden=true;
  shownCards.setAttribute('role','region');
  shownCards.setAttribute('aria-label','实录摊牌底牌');
  const handoffStatus=e('p',null,'muted');handoffStatus.setAttribute('role','status');
  const handoff=flex('analysis-study-handoff',e('strong','研究节点恢复'),handoffStatus);
  const basisPanel=e('details');
  basisPanel.hidden=true;handoff.append(basisPanel);
  let lastBasisStep=null,activeStudyStep=null;
  const comboDialog=e('dialog',null,'panel');
  comboDialog.setAttribute('aria-labelledby','analysisComboStudyTitle');
  Object.assign(comboDialog.style,{width:'min(38rem, calc(100% - 24px))',maxHeight:'calc(100% - 24px)',overflow:'auto',margin:'auto',padding:'16px',
    background:'var(--panel, #172027)',color:'var(--text, #eef2f4)'});
  handoff.append(comboDialog);
  let comboOpener=null;
  comboDialog.addEventListener('close',()=>{
    comboDialog.replaceChildren();
    if(comboOpener?.isConnected)comboOpener.focus({preventScroll:true});
    comboOpener=null;
  });
  function openComboStudy(opener,step,action){
    if(!opener.isConnected||analysis.data!==batch||analysis.tab!=='hands'||$('#analysisDetailTitle')!==detailTitle||
      activeStudyStep!==step||hand.actions[step]!==action||comboDialog.open)return;
    const {basis,comboStudy}=analysisStudyHandoff(hand,step,action,scoredSteps,currentAnalysisRiverSnapshot);
    if(!basis||!comboStudy)return;
    const title=e('h2','河牌单组合研究');
    title.id='analysisComboStudyTitle';title.tabIndex=-1;
    const returns=btn('返回原实录动作',()=>comboDialog.close());
    returns.style.minHeight='44px';
    const pricing={recorded:'实录下注',configured:'评估时指定',illustrative:'评估时示例尺寸'}[basis.betSource];
    const facts=[
      '原评分节点：'+basis.node,
      '起始底池 '+bb(basis.pot)+' · 有效筹码 '+bb(basis.stack),
      '模型下注 '+bb(basis.bet)+(pricing?'（'+pricing+'）':'')+' · '+basis.iterations+' 次迭代',
      'OOP 原始范围：'+basis.oop,'IP 原始范围：'+basis.ip,
    ].map(text=>{const p=e('p',text);p.style.overflowWrap='anywhere';return p;});
    comboDialog.replaceChildren(title,returns,e('p','实录第 '+comboStudy.step+' 步 · '+(actionWord[comboStudy.action]??comboStudy.action)),
      flex('analysis-replay-cards',
        flex('analysis-replay-card-group',e('strong','英雄底牌'),cardRow(comboStudy.hole)),
        flex('analysis-replay-card-group',e('strong','当前公共牌'),cardRow(hand.board))),
      table(['原模型频率','原模型动作 EV','同节点最佳 EV','相对最佳的 EV 损失'],
        [[pct(comboStudy.frequency),bb(comboStudy.ev),bb(comboStudy.bestEv),bb(comboStudy.loss)]]),
      ...facts,e('p','仅展示原评分中此组合的已计算结果，不是全范围策略；不重新求解、不修改 Study、不保存。','muted'));
    comboOpener=opener;
    comboDialog.showModal();title.focus();
  }
  const replay=renderRecordedReplay({actions:hand.actions,hero:hand.hero,board:hand.board,streetName:key=>streetLabel[key]??'摊牌',actionName:key=>actionWord[key]??key,
    initialStep:analysisReplaySteps.get(hand),onStep:(step,action)=>{
      if(action)analysisReplaySteps.set(hand,step);
      activeStudyStep=step;
      const studyHandoff=analysisStudyHandoff(hand,step,action,scoredSteps,currentAnalysisRiverSnapshot);
      const {message,basis,comboStudy}=studyHandoff;
      if(!basis){
        basisPanel.hidden=true;basisPanel.open=false;basisPanel.replaceChildren();lastBasisStep=null;
      }else if(step!==lastBasisStep){
        lastBasisStep=step;
        const origin={recorded:'实录下注',configured:'评估时指定',illustrative:'评估时示例尺寸'}[basis.betSource];
        const strings=[
          '公共牌：'+basis.board,'节点：'+basis.node,'初始底池：'+basis.pot+' BB','有效筹码：'+basis.stack+' BB',
          '模型下注：'+basis.bet+' BB'+(origin?'（'+origin+'）':''),
          '迭代次数：'+basis.iterations,'OOP 原始范围：'+basis.oop,'IP 原始范围：'+basis.ip,
        ];
        basisPanel.replaceChildren(e('summary','查看本次评分的研究参数'),
          e('p',(basis.example?'本机内置示例。':'当前导入批次。')+' 可复制参数到 Study 的单尺寸河牌模式；仅保留在当前导入批次内，刷新后清除，不会恢复或修改 Study。','muted'),
          ...strings.map(text=>{const p=e('p',text);p.style.overflowWrap='anywhere';return p;}));
        if(comboStudy){
          const open=btn('查看河牌单组合研究',()=>openComboStudy(open,step,action));
          open.style.minHeight='44px';basisPanel.append(open);
        }
        const recipe=analysisManualRiverParameters(studyHandoff);
        if(recipe){
          const fallback=e('textarea');fallback.value=recipe;fallback.readOnly=true;fallback.hidden=true;fallback.rows=6;
          fallback.setAttribute('aria-label','本次河牌评分参数 JSON');fallback.style.width='100%';
          const copyStatus=e('p',null,'muted');copyStatus.setAttribute('role','status');
          const copy=btn('复制本次河牌评分参数',async()=>{
            const current=()=>copy.isConnected&&analysis.data===batch&&analysis.tab==='hands'&&
              $('#analysisDetailTitle')===detailTitle&&activeStudyStep===step&&hand.actions[step]===action;
            if(!current())return;
            // The clipboard getter may not be present outside a secure context.
            let copied=false;
            try{copied=await copyClassicRange(recipe,navigator.clipboard);}catch{}
            if(!current())return;
            if(copied){fallback.hidden=true;copyStatus.textContent='已复制当前评分参数 JSON。未切换 Study，也未重新求解。';}
            else {fallback.hidden=false;fallback.focus();fallback.select();copyStatus.textContent='自动复制不可用，请手动复制已选中的参数。';}
          });
          copy.style.minHeight='44px';
          basisPanel.append(e('p','复制内容包含当前公共牌、双方输入范围、模型尺寸和节点编号，不含牌号、玩家名、英雄底牌、实录动作或评分数值。','muted'),copy,fallback,copyStatus);
        }
        basisPanel.hidden=false;
      }
      if(handoffStatus.textContent!==message)handoffStatus.textContent=message;
      const cards=replayBoard(hand.board??[],action?.street);
      currentBoard.replaceChildren(cards.length?cardRow(cards):e('span','当前步骤无已发公共牌','muted'));
      const reveals=recordedShowdownReveals(hand.actions,step);
      shownCards.hidden=!reveals.length;
      shownCards.replaceChildren(...(reveals.length?[e('h3','实录摊牌底牌'),
        flex('analysis-replay-cards',...reveals.map(({player,cards})=>
          flex('analysis-replay-card-group',e('strong',player),cardRow(cards))))]:[]));
    }});
  const coverage=analysisReplayCoverage(hand,scoredSteps);
  const coveragePanel=e('details',null,'analysis-replay-coverage');
  coveragePanel.append(e('summary',`核对评分覆盖 · ${coverage.matched}/${coverage.total} 个英雄决策`),
    e('p',coverage.total?'仅计与该街完整实录动作序列一一对应的评分；未匹配不按 0 损失计算。':'没有可识别的英雄实录决策。','muted'));
  if(coverage.total){
    const coverageRows=e('ul');
    for(const {street,recorded,matched,firstUnmatched} of coverage.rows){
      const row=e('li');
      row.append(e('strong',streetLabel[street]),e('span',recorded?`${matched} / ${recorded} 个已核对`:'无英雄决策'));
      if(firstUnmatched!==null){
        const jump=btn('查看首个未匹配动作',()=>{
          if(!jump.isConnected||analysis.data!==batch||analysis.tab!=='hands'||!replay.goToSourceStep(firstUnmatched))return;
          modelRowOpener=jump;returnToModelRow.textContent='返回评分覆盖';returnToModelRow.hidden=false;
          replay.focus();
        });
        jump.setAttribute('aria-label','查看'+streetLabel[street]+'首个未匹配动作 · 第 '+(firstUnmatched+1)+' 步');
        row.append(jump);
      }
      coverageRows.append(row);
    }
    coveragePanel.append(coverageRows);
  }
  replay.append(returnToModelRow);
  const mark=renderAnalysisReviewToggle('标记待复盘',analysisReview.has(hand.id),()=>{
    analysisReview.toggle(hand.id);renderAnalysis();
    if($('#analysisDetailTitle')?.dataset.analysisActiveHand===hand.id)$('#analysisReviewMark')?.focus();
    else ($('#analysisDetailTitle')??$('#analysisOnlyMarked')).focus();
  });
  mark.id='analysisReviewMark';
  const expanded=flex('analysis-replay-expanded',timeline,
    ...(a.status==='graded'&&rows.length?[flex('analysis-replay-model',...rows)]:[]));
  const mode=renderReplayMode(analysisReplayMode,value=>{
    analysisReplayMode=value;
    expanded.hidden=value==='compact';
    if(expanded.hidden&&expanded.contains(modelRowOpener)){modelRowOpener=null;returnToModelRow.hidden=true;}
  });
  const detail=flex('analysis-replay-sidecar',
    flex('analysis-replay-heading',detailTitle,navigation,mark,mode),
    flex('analysis-replay-cards',
      flex('analysis-replay-card-group',e('strong','英雄底牌'),hand.hole?.length?cardRow(hand.hole):e('span','未记录','muted')),
      flex('analysis-replay-card-group',e('strong','当前步骤公共牌'),currentBoard)),
    replay,coveragePanel,shownCards,renderAnalysisReviewNotes(analysisNotes,hand),expanded,handoff,
    ...(a.status!=='graded'?rows:[]),
    ...hand.warnings.map(x=>e('p',x,'note')));
  detail.setAttribute('role','region');detail.setAttribute('aria-labelledby',detailTitle.id);
  replace('#analysisDetail',detail);
  // On desktop the sidecar determines the table's available width. Restore
  // after both are mounted so the wider, intermediate grid cannot clamp it.
  analysisColumnScroll.restore(analysisScrollGrid(),analysis.data);
}
for(const kind of ['equity','icm'])$('#'+kind).onsubmit=async ev=>{
  ev.preventDefault();const payload=Object.fromEntries(new FormData(ev.currentTarget)),out='#'+kind+'Result';
  const list=x=>x.trim().split(/[\s,，]+/).filter(Boolean).map(Number);
  try{
    const result=await api(kind,kind==='equity'?payload:{stacks:list(payload.stacks),payouts:list(payload.payouts)});
    if(kind==='equity')replace(out,e('h3','权益 '+pct(result.equity)),e('p',`${result.exact?'精确枚举':'抽样近似'} · ${result.total} 局 · 胜 ${result.wins} · 平 ${result.ties} · 负 ${result.losses}`,'muted'));
    else replace(out,table(['玩家','奖金权益'],result.awards.map((z,i)=>['玩家 '+(i+1),z.toFixed(2)])));
  }catch(err){replace(out,e('p',err.message,'note'));}
};
const mode=mode=>{if(mode==='plo'){status('#globalNote','PLO 还未实现。',true);return;}status('#globalNote','');page('study');};
if(modern){
  addEventListener('workbench:mode',ev=>mode(ev.detail?.mode));
  if(location.hash){
    const [view,sub]=location.hash.slice(1).split('/');
    page(Object.hasOwn(viewTitles,view)?view:document.body.dataset.initialPage,sub,'legacy-hash');
  }else page(document.body.dataset.initialPage,document.body.dataset.initialSubpage||undefined,'initial');
}else{
  navApp=mountNavigation({root:$('.top'),home:$('#home'),onNavigate:page,onMode:mode,getMode:()=> 'holdem'});
  page(...(location.hash.slice(1)||'study').split('/'));
}
