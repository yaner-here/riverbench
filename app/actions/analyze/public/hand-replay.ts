import {currentReplayArrowKeys,replayArrowKeysChange} from '../../../ui/public/settings-hotkeys.ts';

type HandId = {id:string};
type Action = {street:string; player:string; type:string; allIn?:boolean; amount?:number|null; to?:number|null; shownCards?:readonly string[]};
const boardStreets=['flop','turn','river'] as const;
type BoardStreet=typeof boardStreets[number];
export type ReplayPosition=number|BoardStreet;
type ReplayOptions = {
  actions:readonly Action[];
  board?:readonly string[];
  streetName:(street:string)=>string;
  actionName:(type:string)=>string;
  initialStep?:ReplayPosition;
  hero?:string|null;
  onStep?:(position:ReplayPosition,action:Action|null)=>void;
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

type HandsScrollBox=Pick<HTMLElement,'clientWidth'|'scrollLeft'>;

/** Keep the user's column position while Hands rerenders the current batch. */
export function createHandsColumnScroll(){
  let entry:{batch:object; left:number; grid:HandsScrollBox|null}|null=null;
  return {
    capture(grid:HandsScrollBox|null,batch:object|null){
      // A detached/hidden grid can report zero after leaving Hands. A grid from
      // the previous batch must not overwrite the new batch's starting offset.
      if(grid&&entry&&entry.batch===batch&&entry.grid===grid&&grid.clientWidth>0)entry.left=grid.scrollLeft;
    },
    restore(grid:HandsScrollBox|null,batch:object|null){
      if(!batch){entry=null;return;}
      if(entry?.batch!==batch)entry={batch,left:0,grid:null};
      entry.grid=grid;
      if(grid)grid.scrollLeft=entry.left;
    },
  };
}

export const handsPageSize=50;

export function handsPage<T extends HandId>(hands:readonly T[], cursor:Pick<ReturnType<typeof handsCursor>,'index'>){
  const total=hands.length, pages=Math.ceil(total/handsPageSize);
  const page=total===0?0:Math.floor(Math.max(0,Math.min(cursor.index,total-1))/handsPageSize)+1;
  const start=page?(page-1)*handsPageSize:0;
  const end=Math.min(start+handsPageSize,total);
  return {page,pages,total,start,end,rows:hands.slice(start,end),
    previous:page>1?hands[start-handsPageSize].id:null,
    next:page<pages?hands[end].id:null};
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

/** Only explicit showdown reveals at or before the current source action. */
export function recordedShowdownReveals(actions:readonly Action[],position:ReplayPosition){
  if(typeof position!=='number'||!Number.isInteger(position)||position<0)return [];
  return actions.slice(0,position+1).flatMap(action=>
    action.street==='showdown'&&action.type==='show'&&action.shownCards?.length===2
      ?[{player:action.player,cards:action.shownCards}]:[]);
}

/** Insert display-only milestones for known public cards on streets with no actions. */
function replayTimeline(actions:readonly Action[],board:readonly string[]){
  const order=['preflop',...boardStreets,'showdown','summary'];
  const occupied=new Set(actions.map(action=>action.street));
  const missing=boardStreets.filter((street,i)=>board.length>=i+3&&!occupied.has(street));
  const entries:{position:ReplayPosition; action:Action}[]=[];
  let cursor=0;
  function revealBefore(rank:number){
    while(cursor<missing.length&&order.indexOf(missing[cursor])<rank){
      const street=missing[cursor++];
      entries.push({position:street,action:{street,player:'',type:'board-reveal'}});
    }
  }
  for(const [i,action] of actions.entries()){
    revealBefore(order.indexOf(action.street));
    entries.push({position:i,action});
  }
  revealBefore(order.length);
  return entries;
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

export function renderHandsPagination(page:ReturnType<typeof handsPage>,select:(id:string,direction:'previous'|'next')=>void){
  if(page.pages<2)return null;
  const nav=el('nav');
  nav.className='toolbar analysis-hands-pages';
  nav.setAttribute('aria-label','手牌结果分页');
  const move=(label:string,id:string|null,direction:'previous'|'next')=>{
    const control=button(label,()=>{if(id!==null)select(id,direction);});
    control.id='analysisHandsPage-'+direction;
    control.disabled=id===null;
    return control;
  };
  const location=el('span',`第 ${page.page} / ${page.pages} 页 · 第 ${page.start+1}–${page.end} 手，共 ${page.total} 手`);
  location.setAttribute('role','status');
  nav.append(move('上一页',page.previous,'previous'),location,move('下一页',page.next,'next'));
  return nav;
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
  if(returnToList)nav.append(button('关闭回放，返回手牌结果',returnToList));
  return nav;
}

const bettingStreets=new Set(['preflop','flop','turn','river']);
const decisions=new Set(['fold','check','call','bet','raise']);
export function renderRecordedReplay({actions:source,board=[],streetName,actionName,initialStep=0,hero,onStep}:ReplayOptions){
  const timeline=replayTimeline(source,board);
  const actions=timeline.map(entry=>entry.action);
  const panel=el('section');
  panel.className='analysis-recorded-replay';
  panel.setAttribute('aria-label','实录动作回放');
  panel.tabIndex=0;
  panel.setAttribute('data-analyze-replay-arrow-keys','');
  const status=el('p');
  status.setAttribute('aria-live','polite');
  const help=el('p','按导入顺序回放实录动作、金额和公共牌。只有公共牌、没有动作的街道照常展示，不补模拟动作，也不采用求解器结果。');
  help.className='muted';
  const baseHelp=help.textContent??'';
  let arrowKeysEnabled=currentReplayArrowKeys();
  function syncArrowKeys(enabled:boolean){
    arrowKeysEnabled=enabled;
    if(enabled)panel.setAttribute('aria-keyshortcuts','ArrowLeft ArrowRight');
    else panel.removeAttribute('aria-keyshortcuts');
    help.textContent=baseHelp+(enabled?'聚焦此回放后，可使用 ←／→ 切换步骤。':'方向键步进已关闭，可继续使用回放按钮。');
  }
  syncArrowKeys(arrowKeysEnabled);
  panel.addEventListener(replayArrowKeysChange,event=>{
    const enabled=(event as CustomEvent<unknown>).detail;
    if(typeof enabled==='boolean')syncArrowKeys(enabled);
  });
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
    onStep?.(timeline[cursor]?.position??0,a);
    if(!a){
      status.textContent='本手没有可回放的实录动作。';
      return;
    }
    for(const [street,control] of streetControls)control.setAttribute('aria-pressed',String(street===a.street));
    const amount=a.to!=null?`${a.amount??'—'} → ${a.to}`:a.amount;
    status.textContent=(a.type==='board-reveal'?[
      `第 ${cursor+1} / ${step.count} 步`,streetName(a.street),'已记录公共牌，本街无实录动作',
    ]:[
      `第 ${cursor+1} / ${step.count} 步`,streetName(a.street),a.player,
      actionName(a.type)+(a.allIn?'（全下）':''),...(amount!=null?[`实录金额 ${amount}`]:[]),
    ]).join(' · ');
    if(active?.disabled){
      if(active===backHero&&!forwardHero.disabled)forwardHero.focus();
      else if(active===forwardHero&&!backHero.disabled)backHero.focus();
      else if(!next.disabled)next.focus();
      else if(!previous.disabled)previous.focus();
    }
  }
  panel.onkeydown=event=>{
    if(!arrowKeysEnabled||event.defaultPrevented||event.isComposing||event.keyCode===229||event.altKey||event.ctrlKey||event.metaKey||event.shiftKey)return;
    // Native inputs and surrounding row/modal controls keep their shortcuts.
    const target=event.target;
    if(target!==panel&&target!==first&&target!==previous&&target!==next&&target!==last&&
       target!==backHero&&target!==forwardHero&&![...streetControls.values()].some(control=>control===target))return;
    const delta=event.key==='ArrowLeft'?-1:event.key==='ArrowRight'?1:0;
    if(!delta||actions.length<2)return;
    event.preventDefault();
    update(cursor+delta,target===panel?undefined:target as HTMLButtonElement);
  };
  const savedIndex=timeline.findIndex(entry=>entry.position===initialStep);
  update(savedIndex>=0?savedIndex:typeof initialStep==='number'&&Number.isInteger(initialStep)?(initialStep<0?0:actions.length-1):0);
  panel.append(el('h3','实录动作回放'),help,status,...(actions.length>1?[knobs]:[]),...(streetControls.size>1?[jumps]:[]),...(heroSteps.length?[heroControls]:[]));
  return Object.assign(panel,{
    goToSourceStep(position:number){
      if(!Number.isInteger(position))return false;
      const index=timeline.findIndex(entry=>entry.position===position);
      if(index<0)return false;
      update(index);
      return true;
    },
  });
}
