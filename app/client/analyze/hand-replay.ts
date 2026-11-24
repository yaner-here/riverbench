type HandId = {id:string};
type Action = {street:string; player:string; type:string; allIn?:boolean; amount?:number|null; to?:number|null};
type ReplayOptions = {
  actions:readonly Action[];
  streetName:(street:string)=>string;
  actionName:(type:string)=>string;
  initialStep?:number;
  hero?:string|null;
  onStep?:(step:number,action:Action|null)=>void;
};

export function handsCursor(hands:readonly HandId[], selected:string|null){
  const found=hands.findIndex(hand=>hand.id===selected);
  const index=found<0&&hands.length?0:found;
  return {
    index,
    current:hands[index]?.id??null,
    previous:index>0?hands[index-1].id:null,
    next:index>=0?hands[index+1]?.id??null:null,
  };
}

export function recordedStep(actions:readonly Action[], requested:number){
  const index=Number.isInteger(requested)?Math.max(0,Math.min(requested,actions.length-1)):0;
  return {index,action:actions[index]??null,count:actions.length};
}

/** Reveal only the recorded board prefix for the current action. */
export function replayBoard(cards:readonly string[],street?:string){
  const count=street==='flop'?3:street==='turn'?4:street==='river'||street==='showdown'?5:0;
  return cards.slice(0,count);
}

export function renderReplayMode(initial:'compact'|'full',apply:(mode:'compact'|'full')=>void){
  const group=el('div');
  group.className='analysis-replay-mode';
  group.setAttribute('role','group');
  group.setAttribute('aria-label','回放显示');
  const compact=button('紧凑回放',()=>select('compact'));
  const full=button('完整回放',()=>select('full'));
  function select(mode:'compact'|'full'){
    compact.setAttribute('aria-pressed',String(mode==='compact'));
    full.setAttribute('aria-pressed',String(mode==='full'));
    apply(mode);
  }
  group.append(compact,full);
  select(initial);
  return group;
}

function el<K extends keyof HTMLElementTagNameMap>(tag:K,text?:string){
  const result=document.createElement(tag);
  if(text!=null)result.textContent=text;
  return result;
}

function button(text:string,activate:()=>void){
  const result=el('button',text);
  result.type='button';
  result.onclick=activate;
  return result;
}

export function renderHandsNavigation(cursor:ReturnType<typeof handsCursor>,count:number,select:(id:string,direction:'previous'|'next')=>void,returnToList?:()=>void){
  const nav=el('div');
  nav.className='toolbar';
  nav.setAttribute('role','group');
  nav.setAttribute('aria-label','当前筛选手牌浏览');
  const move=(label:string,id:string|null,direction:'previous'|'next')=>{
    const control=button(label,()=>{if(id!==null)select(id,direction);});
    control.id='analysisHandMove-'+direction;
    control.disabled=id===null;
    return control;
  };
  nav.append(move('上一手',cursor.previous,'previous'),el('span',`第 ${cursor.index+1} / ${count} 手（当前筛选）`),move('下一手',cursor.next,'next'));
  if(returnToList)nav.append(button('返回手牌结果',returnToList));
  return nav;
}

const bettingStreets=new Set(['preflop','flop','turn','river']);
const decisions=new Set(['fold','check','call','bet','raise']);
export function renderRecordedReplay({actions,streetName,actionName,initialStep=0,hero,onStep}:ReplayOptions){
  const panel=el('section');
  panel.className='analysis-recorded-replay';
  panel.setAttribute('aria-label','实录动作回放');
  panel.tabIndex=0;
  panel.setAttribute('aria-keyshortcuts','ArrowLeft ArrowRight');
  const status=el('p');
  status.setAttribute('aria-live','polite');
  const help=el('p','按导入顺序回放记录中可识别的动作和金额。这里不模拟未记录的事件，也不采用求解器的动作或下注尺寸。聚焦此回放后，可使用 ←／→ 切换步骤。');
  help.className='muted';
  let cursor=0;
  const first=button('第一步',()=>update(0,first));
  const previous=button('上一步',()=>update(cursor-1,previous));
  const next=button('下一步',()=>update(cursor+1,next));
  const last=button('最后一步',()=>update(actions.length-1,last));
  const jumps=el('div');
  jumps.className='analysis-replay-streets';
  jumps.setAttribute('role','group');
  jumps.setAttribute('aria-label','跳到已记录街道');
  const streetControls=new Map<string,HTMLButtonElement>();
  for(const [i,action] of actions.entries()){
    if(streetControls.has(action.street))continue;
    const control=button(streetName(action.street),()=>update(i));
    jumps.append(control);
    streetControls.set(action.street,control);
  }
  const knobs=el('div');
  knobs.className='toolbar analysis-replay-steps';
  knobs.setAttribute('role','group');
  knobs.setAttribute('aria-label','实录回放步进');
  knobs.append(first,previous,next,last);
  const heroSteps=hero?actions.flatMap((action,i)=>
    action.player===hero&&bettingStreets.has(action.street)&&decisions.has(action.type)?[i]:[]):[];
  const heroControls=el('div');
  heroControls.className='toolbar analysis-replay-hero';
  heroControls.setAttribute('role','group');
  heroControls.setAttribute('aria-label','英雄实录决策');
  let heroBack=-1,heroForward=-1;
  const backHero=button('上一英雄决策',()=>{if(heroBack>=0)update(heroBack,backHero);});
  const forwardHero=button('下一英雄决策',()=>{if(heroForward>=0)update(heroForward,forwardHero);});
  heroControls.append(backHero,forwardHero);
  function update(index:number,active?:HTMLButtonElement){
    const step=recordedStep(actions,index);
    cursor=step.index;
    first.disabled=previous.disabled=cursor===0;
    next.disabled=last.disabled=cursor>=step.count-1;
    heroBack=heroSteps.findLast(i=>i<cursor)??-1;
    heroForward=heroSteps.find(i=>i>cursor)??-1;
    backHero.disabled=heroBack<0;
    forwardHero.disabled=heroForward<0;
    const a=step.action;
    onStep?.(cursor,a);
    if(!a){
      status.textContent='本手没有可回放的实录动作。';
      return;
    }
    for(const [street,control] of streetControls)control.setAttribute('aria-pressed',String(street===a.street));
    const amount=a.to!=null?`${a.amount??'—'} → ${a.to}`:a.amount;
    status.textContent=[
      `第 ${cursor+1} / ${step.count} 步`,streetName(a.street),a.player,
      actionName(a.type)+(a.allIn?'（全下）':''),...(amount!=null?[`实录金额 ${amount}`]:[]),
    ].join(' · ');
    if(active?.disabled){
      if(active===backHero&&!forwardHero.disabled)forwardHero.focus();
      else if(active===forwardHero&&!backHero.disabled)backHero.focus();
      else if(!next.disabled)next.focus();
      else if(!previous.disabled)previous.focus();
    }
  }
  panel.onkeydown=event=>{
    if(event.defaultPrevented||event.isComposing||event.altKey||event.ctrlKey||event.metaKey||event.shiftKey)return;
    // Native inputs and surrounding row/modal controls keep their shortcuts.
    const target=event.target;
    if(target!==panel&&target!==first&&target!==previous&&target!==next&&target!==last&&
       target!==backHero&&target!==forwardHero&&![...streetControls.values()].some(control=>control===target))return;
    const delta=event.key==='ArrowLeft'?-1:event.key==='ArrowRight'?1:0;
    if(!delta||actions.length<2)return;
    event.preventDefault();
    update(cursor+delta,target===panel?undefined:target as HTMLButtonElement);
  };
  update(initialStep);
  panel.append(el('h3','实录动作回放'),help,status,...(actions.length>1?[knobs]:[]),...(streetControls.size>1?[jumps]:[]),...(heroSteps.length?[heroControls]:[]));
  return panel;
}
