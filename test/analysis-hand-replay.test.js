import {expect,test} from 'bun:test';
import {parseHistory} from '../app/data/public/history.js';
import {applyReplayArrowKeys,replayArrowKeysTarget} from '../app/ui/public/settings-hotkeys.ts';
import {handsCursor,handsPage,renderHandsPagination,renderHandsNavigation,renderRecordedReplay,renderReplayMode,replayBoard,recordedShowdownReveals} from '../app/actions/analyze/public/hand-replay.ts';
import {analysisGroupHands,matchAnalysisHands,analysisFilterDefaults,summarizeAnalysisStats,sortAnalysisHands} from '../app/actions/analyze/public/analysis-stats.js';

class Control {
  constructor(tag){this.tag=tag;this.children=[];this.attrs={};this.disabled=false;this.listeners={};}
  append(...children){this.children.push(...children);}
  setAttribute(key,value){this.attrs[key]=value;}
  removeAttribute(key){delete this.attrs[key];}
  addEventListener(type,handler){(this.listeners[type]??=[]).push(handler);}
  dispatchEvent(event){for(const listener of this.listeners[event.type]??[])listener(event);}
  click(){if(!this.disabled)this.onclick?.();}
  focus(){this.focused=true;}
}

function withDOM(fn){
  const prior=Object.getOwnPropertyDescriptor(globalThis,'document');
  Object.defineProperty(globalThis,'document',{configurable:true,value:{createElement:tag=>new Control(tag)}});
  try{fn();}
  finally{
    if(prior)Object.defineProperty(globalThis,'document',prior);
    else delete globalThis.document;
  }
}

test('Hands buttons follow the selected filter and exact Stats group, never the unfiltered batch',()=>withDOM(()=>{
  const hand=(id,position,action)=>({id,analysis:{position,potType:'SRP',streetActions:{river:[action]}}});
  const all=[hand('one','IP','call'),hand('two','OOP','call'),hand('three','IP','fold'),hand('four','IP','call')];
  const filters={...analysisFilterDefaults,analysisAction:'call'};
  const matched=matchAnalysisHands(all,filters,()=>[]);
  const key=summarizeAnalysisStats(matched).groups.find(group=>group.name==='IP / SRP').key;
  const group=analysisGroupHands(matched,key);
  let active='missing';
  let cursor=handsCursor(group,active);
  expect(cursor).toEqual({current:'one',previous:null,next:'four',index:0});
  expect(handsCursor([],active)).toEqual({current:null,previous:null,next:null,index:-1});
  const select=id=>{active=id;};
  const [prev,count,next]=renderHandsNavigation(cursor,group.length,select).children;
  expect(prev.disabled).toBe(true);
  expect(count.textContent).toBe('第 1 / 2 手（当前筛选）');
  next.click();
  expect(active).toBe('four');
  cursor=handsCursor(group,active);
  const controls=renderHandsNavigation(cursor,group.length,select).children;
  expect(controls[2].disabled).toBe(true);
  controls[0].click();
  expect(active).toBe('one');
  expect(filters.analysisAction).toBe('call');
}));

test('pagination and replay share the full filtered, grouped and sorted hand order',()=>withDOM(()=>{
  const all=Array.from({length:2400},(_,i)=>({id:String(i),analysis:{position:i%2?'IP':'OOP',potType:'SRP',resultBB:i,streetActions:{river:['call']}}}));
  const matching=matchAnalysisHands(all,{...analysisFilterDefaults,analysisAction:'call'},()=>[]);
  const key=summarizeAnalysisStats(matching).groups.find(group=>group.name==='IP / SRP').key;
  const cohort=sortAnalysisHands(analysisGroupHands(matching,key),{key:'resultBB',direction:'descending'});
  let selected=cohort[49].id;
  let cursor=handsCursor(cohort,selected);
  let page=handsPage(cohort,cursor);
  expect(page.rows.map(h=>h.id)).toEqual(cohort.slice(0,50).map(h=>h.id));
  expect(page.pages).toBe(24);
  const select=id=>{selected=id;};
  renderHandsNavigation(cursor,cohort.length,select).children[2].click();
  cursor=handsCursor(cohort,selected);
  page=handsPage(cohort,cursor);
  expect(cursor.index).toBe(50);
  expect(page.rows[0].id).toBe(selected);
  expect(page.page).toBe(2);
  renderHandsNavigation(cursor,cohort.length,select).children[0].click();
  expect(handsPage(cohort,handsCursor(cohort,selected)).page).toBe(1);
  const [firstPrev,status,firstNext]=renderHandsPagination(handsPage(cohort,handsCursor(cohort,selected)),select).children;
  expect(firstPrev.disabled).toBe(true);
  expect(status.textContent).toBe('第 1 / 24 页 · 第 1–50 手，共 1200 手');
  firstNext.click();expect(selected).toBe(cohort[50].id);
  selected=cohort[1105].id;
  page=handsPage(cohort,handsCursor(cohort,selected));
  expect(page.page).toBe(23);
  expect(page.rows.find(h=>h.id===selected)).toBe(cohort[1105]);
  expect(handsPage(cohort.slice(0,40),handsCursor(cohort.slice(0,40),selected)).page).toBe(1);
  expect(handsPage(cohort,handsCursor(cohort,selected)).page).toBe(23);
  expect(renderHandsPagination(handsPage([],handsCursor([],selected)),select)).toBeNull();
  expect(renderHandsPagination(handsPage(cohort.slice(0,40),handsCursor(cohort.slice(0,40),selected)),select)).toBeNull();
}));

test('the Analyze view pages only the table while preserving CSV, review cohort and return-to-list wiring',async()=>{
  const view=await Bun.file(new URL('../app/actions/public/workbench.js',import.meta.url)).text();
  expect(view).toContain('const resultsPage=handsPage(filtered,cursor);');
  expect(view).toContain('shown.map(h=>');
  expect(view).toContain('renderAnalysisCsvExport(filtered)');
  expect(view).toContain('analysisReview.bulk(cohort,value)');
  expect(view).toContain('renderHandsNavigation(cursor,filtered.length');
  expect(view).toContain('button.dataset.analysisHandId===hand.id');
});

test('the replay close control delegates to the list without advancing the hand',()=>withDOM(()=>{
  const cohort=[{id:'one'},{id:'two'}];
  let advances=0,closes=0;
  const nav=renderHandsNavigation(handsCursor(cohort,'two'),2,()=>{advances++;},()=>{closes++;});
  const close=nav.children.at(-1);
  expect(close.textContent).toBe('关闭回放，返回手牌结果');
  close.click();
  expect(closes).toBe(1);
  expect(advances).toBe(0);
}));

test('closing the replay leaves the selected list cursor and restores the actual full-width grid',async()=>{
  const view=await Bun.file(new URL('../app/actions/public/workbench.js',import.meta.url)).text();
  expect(view).toContain("analysis.active=hand.id;analysis.replayCollapsed=true;\n    renderAnalysis();");
  expect(view).toContain("if(!hand||analysis.replayCollapsed){\n    replace('#analysisDetail');analysisColumnScroll.restore(analysisScrollGrid(),analysis.data);return;");
  expect(view).toContain("opener.setAttribute('aria-expanded',String(!analysis.replayCollapsed&&h.id===cursor.current));");
  expect(view).toContain("analysis.active=h.id;analysis.replayCollapsed=false;");
  expect(view).toContain("initialStep:analysisReplaySteps.get(hand)");
  expect(view).toContain("analysis.active=row.id;analysis.replayCollapsed=false;"); // Results chart and table
  expect(view).toContain("analysis.active=x.id;analysis.replayCollapsed=false;"); // GTO Reports
  expect(view).toContain("analysis.replayCollapsed=resultJump.previousReplayCollapsed;");
  const css=await Bun.file(new URL('../app/ui/public/styles/base.css',import.meta.url)).text();
  expect(css).toContain('.analysis-main:has(.analysis-replay-sidecar){display:grid;grid-template-columns:');
  expect(css).toContain('td[data-column="board"]>.cards{display:inline-flex;inline-size:max-content;flex-wrap:nowrap');
});

test('replay steps use parsed source actions, native amounts including all-in and refund, no inferred actions',()=>withDOM(()=>{
  const {hands:[hand]}=parseHistory(`PokerStars Hand #731: Holdem No Limit (1/2)
Alice: posts big blind 2
Dealt to Alice [As Kh]
Alice: raises 8 to 10 and is all-in
Uncalled bet (8) returned to Alice
*** SUMMARY ***`);
  const replay=renderRecordedReplay({actions:hand.actions,streetName:street=>street,actionName:type=>type});
  const [title,help,status,knobs]=replay.children;
  const [first,previous,next]=knobs.children;
  expect(knobs.className).toBe('toolbar analysis-replay-steps');
  expect(knobs.attrs['aria-label']).toBe('实录回放步进');
  expect(title.textContent).toBe('实录动作回放');
  expect(help.textContent).toContain('不采用求解器');
  expect(status.attrs['aria-live']).toBe('polite');
  expect(status.textContent).toContain('big-blind · 实录金额 2');
  expect(previous.disabled).toBe(true);
  next.click();
  expect(status.textContent).toContain('raise（全下） · 实录金额 8 → 10');
  next.click();
  expect(status.textContent).toContain('refund · 实录金额 8');
  expect(next.disabled).toBe(true);
  expect(previous.focused).toBe(true);
  first.click();
  expect(next.focused).toBe(true);
  expect(status.textContent).toContain('第 1 / 3 步');
  const empty=renderRecordedReplay({actions:[],streetName:s=>s,actionName:a=>a});
  expect(empty.children).toHaveLength(3);
  expect(empty.children[2].textContent).toContain('没有可回放');
}));

test('street shortcuts use first recorded action, keep original sequence, and restore the selected step after redraw',()=>withDOM(()=>{
  const {hands:[hand]}=parseHistory(`PokerStars Hand #732: Holdem No Limit (1/2)
Alice: posts big blind 2
Dealt to Alice [As Kh]
Alice: calls 2
*** FLOP *** [2c 4d 7h]
Alice: checks
*** TURN *** [2c 4d 7h] [9s]
*** RIVER *** [2c 4d 7h 9s] [Th]
Alice: bets 5 and is all-in
Uncalled bet (5) returned to Alice
*** SUMMARY ***`);
  let cursor=0;
  const draw=()=>renderRecordedReplay({actions:hand.actions,streetName:s=>s,actionName:a=>a,initialStep:cursor,onStep:i=>{cursor=i;}});
  const [, ,status,knobs,jumps]=draw().children;
  const [, ,next,last]=knobs.children;
  expect(jumps.attrs['aria-label']).toBe('跳到已记录街道');
  expect(jumps.children.map(x=>x.textContent)).toEqual(['preflop','flop','river']);
  const [,flop,river]=jumps.children;
  flop.click();
  expect(flop.attrs['aria-pressed']).toBe('true');
  expect(status.textContent).toContain('flop · Alice · check');
  river.click();
  expect(river.attrs['aria-pressed']).toBe('true');
  expect(status.textContent).toContain('river · Alice · bet（全下） · 实录金额 5');
  next.click();
  expect(status.textContent).toContain('refund · 实录金额 5');
  expect(last.disabled).toBe(true);
  expect(draw().children[2].textContent).toEqual(status.textContent);
}));


test('arrow navigation stays in actual replay, preserves step through view toggle, and reveals no future board prefix',()=>withDOM(()=>{
  const {hands:[hand]}=parseHistory(`PokerStars Hand #733: Holdem No Limit (1/2)
Alice: posts big blind 2
Dealt to Alice [As Kh]
*** FLOP *** [2c 4d 7h]
Alice: checks
*** TURN *** [2c 4d 7h] [9s]
Alice: checks
*** RIVER *** [2c 4d 7h 9s] [Th]
Alice: bets 5
*** SUMMARY ***`);
  let step=-1,board=[],mode;
  const replay=renderRecordedReplay({actions:hand.actions,streetName:s=>s,actionName:a=>a,
    onStep:(i,action)=>{step=i;board=replayBoard(hand.board,action?.street);}});
  const [compact,full]=renderReplayMode('full',value=>{mode=value;}).children;
  const arrow=(key,flags={})=>{
    let prevented=false;
    replay.onkeydown({key,target:replay,preventDefault:()=>{prevented=true;},...flags});
    return prevented;
  };
  expect(replay.attrs['aria-keyshortcuts']).toBe('ArrowLeft ArrowRight');
  expect(replay.tabIndex).toBe(0);
  expect(board).toEqual([]);
  expect(arrow('ArrowRight',{target:new Control('input')})).toBe(false);
  expect(arrow('ArrowRight',{shiftKey:true})).toBe(false);
  expect(arrow('ArrowRight',{defaultPrevented:true})).toBe(false);
  expect(arrow('ArrowRight',{isComposing:true})).toBe(false);
  expect(arrow('ArrowDown')).toBe(false);
  expect(step).toBe(0);
  expect(arrow('ArrowRight')).toBe(true);
  expect(board).toEqual(hand.board.slice(0,3));
  compact.click();
  expect(compact.attrs['aria-pressed']).toBe('true');
  expect(mode).toBe('compact');
  expect(step).toBe(1);
  full.click();
  expect(full.attrs['aria-pressed']).toBe('true');
  expect(mode).toBe('full');
  expect(replay.children[2].textContent).toContain('第 2 / 4 步');
  expect(arrow('ArrowRight')).toBe(true);
  expect(board).toEqual(hand.board.slice(0,4));
  expect(arrow('ArrowRight')).toBe(true);
  expect(board).toEqual(hand.board);
  expect(arrow('ArrowLeft')).toBe(true);
  expect(board).toEqual(hand.board.slice(0,4));
}));

test('sort, group and an empty intervening search keep the manually selected replay and navigation context',()=>withDOM(()=>{
  const {hands}=parseHistory([910,911,912,913].map(id=>`PokerStars Hand #${id}: Holdem No Limit (1/2)
Alice: posts big blind 2
Dealt to Alice [As Kh]
Alice: checks
*** SUMMARY ***`).join('\n'));
  for(const [i,hand] of hands.entries())hand.analysis={position:i===2?'OOP':'IP',potType:'SRP',finalPotBB:[10,14,99,12][i]};
  const key=summarizeAnalysisStats(hands).groups.find(x=>x.name==='IP / SRP').key;
  const cohort=(search='')=>sortAnalysisHands(analysisGroupHands(matchAnalysisHands(hands,{
    ...analysisFilterDefaults,analysisSearch:search
  },()=>[]),key),{key:'finalPotBB',direction:'descending'});
  const steps=new WeakMap([[hands[3],1]]);
  let selected=hands[3].id, direction,returned;
  const nav=(subset)=>renderHandsNavigation(handsCursor(subset,selected),subset.length,(id,move)=>{
    selected=id;direction=move;
  },()=>{returned=handsCursor(subset,selected).current;});
  expect(cohort().map(x=>x.id)).toEqual(['911','913','910']);
  expect(handsCursor(cohort('#9999'),selected).current).toBeNull();
  expect(handsCursor(cohort('#910'),selected).current).toBe('910');
  expect(handsCursor(cohort(),selected).current).toBe('913');
  expect(steps.get(cohort()[handsCursor(cohort(),selected).index])).toBe(1);
  const [prev,count,next,back]=nav(cohort()).children;
  expect(count.textContent).toContain('第 2 / 3');
  expect(next.id).toBe('analysisHandMove-next');
  back.click();
  expect(returned).toBe('913');
  next.click();
  expect([selected,direction]).toEqual(['910','next']);
  expect(nav(cohort()).children[2].disabled).toBe(true);
  nav(cohort()).children[0].click();
  expect([selected,direction]).toEqual(['913','previous']);
}));

test('Hands redraw derives fallback selection and returns to an exact mounted row or count',async()=>{
  const js=await Bun.file(new URL('../app/actions/public/workbench.js',import.meta.url)).text();
  expect(js).not.toMatch(/analysis\.active\s*=\s*cursor\.current/);
  expect(js).toMatch(/if\(!hand\|\|analysis\.replayCollapsed\)\{\s*replace\('#analysisDetail'\);[^{}]*return;\s*\}/);
  expect(js).toContain('shown.findIndex(h=>h.id===cursor.current)');
  expect(js).toContain("button.dataset.analysisHandId===hand.id");
  expect(js).toContain("else $('#analysisHandsCount')?.focus();");
});

test('hero hops follow recorded decisions, skip forced and settlement events, and retain street board and focus',()=>withDOM(()=>{
  const {hands:[hand]}=parseHistory(`PokerStars Hand #734: Holdem No Limit (1/2)
Alice: posts big blind 2
Dealt to Alice [As Kh]
Bob: calls 2
Alice: checks
*** FLOP *** [2c 4d 7h]
Bob: checks
Alice: checks
*** TURN *** [2c 4d 7h] [9s]
Bob: checks
*** RIVER *** [2c 4d 7h 9s] [Th]
Bob: checks
Alice: bets 5
Bob: folds
Uncalled bet (5) returned to Alice
Alice collected 4 from pot
*** SUMMARY ***`);
  let snapshot;
  const draw=(hero=hand.hero,initialStep=0)=>renderRecordedReplay({
    actions:hand.actions,hero,initialStep,streetName:s=>s,actionName:a=>a,
    onStep:(i,a)=>{snapshot={i,a,board:replayBoard(hand.board,a?.street)};},
  });
  const replay=draw();
  const [back,forward]=replay.children.at(-1).children;
  expect(replay.children.at(-1).attrs['aria-label']).toBe('英雄实录决策');
  expect(snapshot.a.type).toBe('big-blind');
  expect(back.disabled).toBe(true);
  forward.click();
  expect([snapshot.a.type,snapshot.a.street]).toEqual(['check','preflop']);
  expect(snapshot.board).toEqual([]);
  forward.click();
  expect([snapshot.a.type,snapshot.a.street]).toEqual(['check','flop']);
  expect(snapshot.board).toEqual(hand.board.slice(0,3));
  forward.click();
  expect([snapshot.a.type,snapshot.a.street]).toEqual(['bet','river']);
  expect(snapshot.board).toEqual(hand.board);
  expect(forward.disabled).toBe(true);
  expect(back.focused).toBe(true);
  const [backAtEnd,nextAtEnd]=draw(hand.hero,hand.actions.length-1).children.at(-1).children;
  expect(nextAtEnd.disabled).toBe(true);
  backAtEnd.click();
  expect(snapshot.a.type).toBe('bet');
  expect(draw('Unknown').children.at(-1).attrs['aria-label']).toBe('跳到已记录街道');
  expect(draw(null).children.at(-1).attrs['aria-label']).toBe('跳到已记录街道');
}));

test('Hands wires only the hand’s parsed hero into recorded replay',async()=>{
  const js=await Bun.file(new URL('../app/actions/public/workbench.js',import.meta.url)).text();
  expect(js).toContain('renderRecordedReplay({actions:hand.actions,hero:hand.hero,');
});

test('flop all-in keeps later public-card reveals separate from genuine hero decisions',()=>withDOM(()=>{
  const {hands:[hand]}=parseHistory(`PokerStars Hand #735: Hold'em No Limit ($0.50/$1)
Villain: posts small blind $0.50
Hero: posts big blind $1
Dealt to Hero [As Kd]
Villain: raises $2 to $3
Hero: calls $2
*** FLOP *** [2c 4d 7h]
Hero: checks
Villain: bets $7 and is all-in
Hero: calls $7 and is all-in
*** TURN *** [2c 4d 7h] [9s]
*** RIVER *** [2c 4d 7h 9s] [Th]
*** SHOW DOWN ***
Villain: shows [Qs Js]
Hero: shows [As Kd]
Hero collected $20 from pot
*** SUMMARY ***`);
  let state;
  const render=initialStep=>renderRecordedReplay({
    actions:hand.actions,hero:hand.hero,board:hand.board,initialStep,
    streetName:s=>s,actionName:a=>a,
    onStep:(position,a)=>{state={position,a,board:replayBoard(hand.board,a?.street)};},
  });
  const replay=render();
  const [,,status,steps,streets,hero]=replay.children;
  const [back,next]=hero.children;
  next.click(); next.click(); next.click();
  expect(state.a).toMatchObject({street:'flop',type:'call',allIn:true});
  expect(state.board).toEqual(hand.board.slice(0,3));
  expect(next.disabled).toBe(true);
  const sourceIndex=state.position;
  expect(hand.actions[sourceIndex]).toBe(state.a);
  steps.children[2].click();
  expect(state).toMatchObject({position:'turn',board:hand.board.slice(0,4)});
  expect(status.textContent).toContain('本街无实录动作');
  back.click();
  expect(state.position).toBe(sourceIndex);
  streets.children.find(button=>button.textContent==='river').click();
  expect(state).toMatchObject({position:'river',board:hand.board});
  render('river');
  expect(state.position).toBe('river');
  back.click();
  expect(state).toMatchObject({position:sourceIndex,board:hand.board.slice(0,3)});
  const collect=hand.actions.findIndex(a=>a.type==='collect');
  expect(collect).toBeGreaterThan(sourceIndex);
  render(collect);
  expect(state.a).toBe(hand.actions[collect]);
  expect(hand.actions.some(a=>a.type==='board-reveal')).toBe(false);
}));

test('a blind walk offers ordinary replay without any hero decision or unknown board reveal',()=>withDOM(()=>{
  const {hands:[hand]}=parseHistory(`PokerStars Hand #736: Hold'em No Limit ($0.50/$1)
Villain: posts small blind $0.50
Hero: posts big blind $1
Dealt to Hero [As Kd]
Villain: folds
Uncalled bet ($0.50) returned to Hero
Hero collected $1 from pot
*** SUMMARY ***`);
  let action;
  const replay=renderRecordedReplay({
    actions:hand.actions,hero:hand.hero,board:hand.board,streetName:s=>s,actionName:a=>a,
    onStep:(_,a)=>{action=a;},
  });
  expect(replay.children.some(child=>child.attrs['aria-label']==='英雄实录决策')).toBe(false);
  expect(hand.board).toEqual([]);
  replay.children[3].children[3].click();
  expect(action).toMatchObject({player:'Hero',type:'collect'});
}));

test('optional replay arrows update in place, keeping native button steps and exact hand position',()=>withDOM(()=>{
  let step=-1;
  const options={
    actions:[
      {street:'preflop',player:'Hero',type:'call'},
      {street:'flop',player:'Hero',type:'check'},
    ],streetName:s=>s,actionName:a=>a,onStep:i=>{step=i;},
  };
  const replay=renderRecordedReplay(options);
  document.querySelectorAll=selector=>selector===replayArrowKeysTarget?[replay]:[];
  const arrow=(key)=>{
    let prevented=false;
    replay.onkeydown({key,target:replay,preventDefault:()=>{prevented=true;}});
    return prevented;
  };
  try {
    // The browser can deny persistence; the toggle still works in this page.
    expect(applyReplayArrowKeys(false)).toBe(false);
    expect(replay.attrs['aria-keyshortcuts']).toBeUndefined();
    expect(replay.children[1].textContent).toContain('方向键步进已关闭');
    expect(arrow('ArrowRight')).toBe(false);
    expect(step).toBe(0);
    const [,,next]=replay.children[3].children;
    expect(next.disabled).toBe(false);
    next.click();
    expect(step).toBe(1);
    expect(renderRecordedReplay({...options,initialStep:1}).attrs['aria-keyshortcuts']).toBeUndefined();
    applyReplayArrowKeys(true,{persist:false});
    expect(replay.attrs['aria-keyshortcuts']).toBe('ArrowLeft ArrowRight');
    expect(arrow('ArrowLeft')).toBe(true);
    expect(step).toBe(0);
  } finally {
    applyReplayArrowKeys(true,{persist:false});
  }
}));

test('a joint model row targets its exact real action and preserves the known board prefix',async()=>{
  const {analysisScoredReplaySteps}=await import('../app/actions/analyze/public/analysis-stats.js');
  const {analyzeHistory,analyzerSample}=await import('../app/data/analyzer.js');
  const [hand]=analyzeHistory({...analyzerSample,...analyzerSample.joint,model:'turn-river',iterations:80}).hands;
  const map=analysisScoredReplaySteps(hand);
  expect([...map]).toEqual([[0,7],[1,9]]);
  withDOM(()=>{
    let current;
    const replay=renderRecordedReplay({actions:hand.actions,hero:hand.hero,board:hand.board,streetName:s=>s,actionName:a=>a,
      onStep:(step,action)=>{current={step,street:action?.street,type:action?.type,board:replayBoard(hand.board,action?.street)};}});
    expect(replay.goToSourceStep(map.get(0))).toBe(true);
    expect(current).toEqual({step:7,street:'turn',type:'check',board:hand.board.slice(0,4)});
    expect(replay.goToSourceStep(99)).toBe(false);
    expect(current.step).toBe(7);
    expect(replay.goToSourceStep(map.get(1))).toBe(true);
    expect(current).toEqual({step:9,street:'river',type:'call',board:hand.board});
  });
  const altered={...hand,analysis:{...hand.analysis,decisions:hand.analysis.decisions.map((d,i)=>i===0?{...d,action:'call'}:d)}};
  expect([...analysisScoredReplaySteps(altered)]).toEqual([[1,9]]);
});

test('a source-index jump crosses display-only public-card milestones without confusing them with actions',()=>withDOM(()=>{
  const board=['2h','3h','4c','5s','6d'];
  let current;
  const actions=[{street:'preflop',player:'Hero',type:'raise'},{street:'river',player:'Hero',type:'call'}];
  const replay=renderRecordedReplay({actions,hero:'Hero',board,streetName:s=>s,actionName:a=>a,
    onStep:(step,action)=>{current=[step,action.street];}});
  expect(replay.goToSourceStep(1)).toBe(true);
  expect(current).toEqual([1,'river']);
  expect(replay.children[2].textContent).toContain('第 4 / 4 步');
  expect(replay.goToSourceStep('turn')).toBe(false);
  expect(current).toEqual([1,'river']);
}));


test('the explicit opponent showdown is available only at its recorded step and afterwards',()=>withDOM(()=>{
  const {hands:[hand]}=parseHistory(`PokerStars Hand #450: Hold'em No Limit ($0.50/$1.00 USD)
Dealt to Hero [As Kd]
*** FLOP *** [7c 4h 2s]
*** TURN *** [7c 4h 2s] [Jd]
*** RIVER *** [7c 4h 2s Jd] [Ac]
Villain: bets $3
Hero: calls $3
*** SHOW DOWN ***
Mucked: mucks [2c 3s]
Villain: shows [Ah Qc] (a pair of Aces)
Duplicate: shows [Ah Kh]
Hero: shows [As Kd]
BoardConflict: shows [Ac Kc]
Invalid: shows [2d 2d]
Villain collected $12 from pot
*** SUMMARY ***
Board [7c 4h 2s Jd Ac]
Seat 3: Unseen showed [6c 8c] and lost
`);
  const reveal=hand.actions.findIndex(x=>x.player==='Villain'&&x.type==='show');
  const visible=[{player:'Villain',cards:['Ah','Qc']}];
  expect(reveal).toBe(3);
  expect(hand.actions.map(x=>x.shownCards).filter(Boolean)).toEqual([['Ah','Qc']]);
  expect(recordedShowdownReveals(hand.actions,'turn')).toEqual([]);
  expect(recordedShowdownReveals(hand.actions,reveal-1)).toEqual([]);
  expect(recordedShowdownReveals(hand.actions,reveal)).toEqual(visible);
  expect(recordedShowdownReveals(hand.actions,hand.actions.length-1)).toEqual(visible);
  const observed=[];
  const replay=renderRecordedReplay({actions:hand.actions,board:hand.board,initialStep:'turn',streetName:x=>x,actionName:x=>x,
    onStep:step=>observed.push(recordedShowdownReveals(hand.actions,step))});
  replay.goToSourceStep(reveal);replay.goToSourceStep(reveal-1);
  expect(observed).toEqual([[],visible,[]]);
}));
