import {expect,test} from 'bun:test';
import {parseHistory} from '../src/history.js';
import {handsCursor,renderHandsNavigation,renderRecordedReplay,renderReplayMode,replayBoard} from '../app/client/analyze/hand-replay.ts';
import {analysisGroupHands,matchAnalysisHands,analysisFilterDefaults,summarizeAnalysisStats} from '../app/client/analyze/analysis-stats.js';

class Control {
  constructor(tag){this.tag=tag;this.children=[];this.attrs={};this.disabled=false;}
  append(...children){this.children.push(...children);}
  setAttribute(key,value){this.attrs[key]=value;}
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
  first.click();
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
