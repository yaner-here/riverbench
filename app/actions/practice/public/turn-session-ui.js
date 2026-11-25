import {cards,cardText} from '../../../data/public/poker.js';
import {startSession,playSession,sessionView} from './turn-session-engine.js';

const HISTORY_KEY='rw-v05-turn-sessions';
const historyPageSize=10;
const FEEDBACK_KEY='rw-v05-turn-feedback';
const sessionTargets=[0,2,5,10,20];
const style=`
.rws-shell{width:min(1190px,100%);margin:auto;color:#f0f3f0}
.rws-head{display:flex;align-items:center;justify-content:space-between;gap:10px;margin:6px 0 11px;padding:10px 14px;border:1px solid #333b39;border-radius:6px;background:#1d2221}
.rws-head h2,.rws-main h3{margin:0;font-size:17px}.rws-kicker{margin:0 0 2px;color:#a5b3ab;font:600 10px/1.3 ui-monospace,monospace;letter-spacing:.12em}
.rws-toolbar,.rws-actions,.rws-cards{display:flex;align-items:center;gap:6px;flex-wrap:wrap}.rws-toolbar{justify-content:flex-end}.rws-toolbar .rws-stop{border-color:#5b3c3c;background:#432a2a}
.rws-main{display:grid;grid-template-columns:minmax(0,1fr) 292px;align-items:start;gap:10px}
.rws-pane,.rws-side{padding:12px;background:#1d2221;border:1px solid #333b39;border-radius:6px;min-width:0}
.rws-pane:has(.rws-table){background:#121212;border-color:#303030}
.rws-table{margin:33px auto 39px;position:relative;display:grid;place-items:center;text-align:center;box-sizing:border-box;width:100%;height:279px;border:1px solid #3a3a3a;border-radius:999px;background:#121212}
.rws-seat{position:absolute;left:50%;display:grid;grid-template-columns:76px 60px 76px;align-items:center;gap:6px;width:max-content;max-width:100%;transform:translate(-50%,-50%);font-size:11px;text-align:left;color:#bbb}
.rws-seat[data-seat=opponent]{top:0}.rws-seat[data-seat=hero]{top:100%}
.rws-seat .rws-cards{justify-self:end}
.rws-seat .rws-card{width:28px;height:37px;font-size:13px}
.rws-seat strong{display:grid;place-items:center;box-sizing:border-box;width:60px;height:60px;border:1px solid #444;border-radius:50%;background:#202020;color:#eee;font-size:14px}
.rws-seat.active strong{border-color:#a6e184;box-shadow:0 0 0 2px #a6e1842a;color:#e5f6d7}
@media(min-width:1001px){.rws-seat[data-seat=opponent]{left:30%;top:4%}.rws-seat[data-seat=hero]{left:70%;top:96%}}
.rws-seat-detail{display:grid;gap:2px;line-height:1.25;overflow-wrap:anywhere}
.rws-table-center{display:grid;justify-items:center;gap:6px;font-variant-numeric:tabular-nums}
.rws-cards{justify-content:center;gap:4px}.rws-card{display:grid;place-items:center;box-sizing:border-box;width:34px;height:43px;background:#eee;color:#18231e;border-radius:4px;font-size:17px;font-weight:800;box-shadow:0 1px 3px #121a19}.rws-card.red{color:#a52e42}
.rws-table .rws-cards{flex-wrap:nowrap}.rws-table-center .rws-card{height:52px}
.rws-card[data-suit=s]{background:var(--spade-face,#f3ca52);color:var(--spade-ink,#241b09)}.rws-card[data-suit=h]{background:var(--heart-face,#9c333c);color:#fff}.rws-card[data-suit=d]{background:var(--diamond-face,#286692);color:#fff}.rws-card[data-suit=c]{background:var(--club-face,#326346);color:#fff}
.rws-card.back,.rws-card.empty{background:#222;color:#aaa;border:1px solid #414141;box-shadow:none}
.rws-card.empty{border-style:dashed}
.rws-fact{font-size:13px;color:#eee}
.rws-actions{justify-content:center;min-height:44px}
.rws-actions button{font-size:13px;font-weight:700;min-height:44px;padding:7px 11px;white-space:normal;overflow-wrap:anywhere}
.rws-actions[data-phase=decision]{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,120px),1fr));gap:6px}
.rws-actions[data-phase=decision] button{width:100%;min-width:0;border:1px solid transparent;background:#4a4a4a;color:#fff}
.rws-actions button[data-action=fold]{background:#2d659b}.rws-actions button[data-action=call],.rws-actions button[data-action=check]{background:#286943}.rws-actions button[data-action=raise],.rws-actions button[data-action=bet]{background:#9a393d}
.rws-actions button:focus-visible{outline:2px solid #fff;outline-offset:2px}
.rws-settlement{display:flex;align-items:baseline;justify-content:space-between;flex-wrap:wrap;gap:5px 12px;margin:0 0 9px;padding:10px 12px;border:1px solid #383838;border-radius:6px;background:#1a1a1a}
.rws-settlement strong{color:#ededed}.rws-settlement span{font-size:12px;color:#ccc;font-variant-numeric:tabular-nums}
.rws-actions[data-phase=session] button:not(.primary){border-color:#474747}
.rws-meta,.rws-small{font-size:12px;color:#a9b7ae}.rws-alert{font-size:13px;color:#ffcbab;margin:7px 0}.rws-counts{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px;margin:8px 0}.rws-counts>div{background:#26322d;border-radius:5px;padding:6px}.rws-counts strong{display:block;font-size:15px;color:#bef0cc}
.rws-feedback h4{font:inherit;font-weight:700;margin:0}.rws-feedback button{margin-top:6px}.rws-feedback,.rws-last{margin:8px 0;padding:8px;background:#253630;border-radius:4px}.rws-timeline{display:grid;gap:5px;align-content:start;max-height:390px;overflow:auto}.rws-event{display:flex;justify-content:space-between;gap:8px;padding:5px 6px;border-bottom:1px solid #404b45;font-size:12px}.rws-event b{font-weight:650;color:#d3e8d9}
.rws-modal-back{position:fixed;z-index:30;inset:0;display:grid;place-items:center;padding:12px;background:#090d0cc2;backdrop-filter:blur(3px)}
.rws-modal{width:min(680px,100%);max-height:90vh;overflow:auto;padding:17px;border:1px solid #4a5952;background:#222925;border-radius:9px;box-shadow:0 12px 56px #000b}.rws-modal h2{font-size:20px;margin:0 0 4px}.rws-modal .rws-toolbar{margin-top:9px}.rws-settings-nav{display:flex;gap:4px;flex-wrap:wrap;margin:11px 0}.rws-settings-nav button[aria-pressed=true]{color:#beeccf;border-color:#81b497}
.rws-history-row{display:grid;grid-template-columns:1fr auto auto auto;align-items:center;gap:8px;padding:6px;border-bottom:1px solid #404b45;font-size:12px}.rws-history-row[aria-current=true]{background:#32463b}.rws-history-list{min-height:105px;max-height:190px;overflow:auto}.rws-history-detail{margin-top:10px}.rws-history-detail details{margin:5px 0;padding:7px;border:1px solid #404b45;border-radius:4px}.rws-history-detail summary{cursor:pointer}.rws-setting-pairs{display:grid;grid-template-columns:minmax(120px,1fr) minmax(180px,2fr);gap:4px;font-size:13px}.rws-setting-pairs>*{padding:5px 3px;border-bottom:1px solid #404b45}.rws-off{color:#b9a594}
.rws-history-actions{display:flex;flex-wrap:wrap;gap:6px;margin:7px 0}.rws-history-actions button,.rws-history-snapshot button{min-height:44px;white-space:normal;overflow-wrap:anywhere}
.rws-history-snapshot{min-width:0;padding:8px;border:1px solid #404b45;border-radius:5px}.rws-history-snapshot h4{margin:0 0 6px}
.rws-history-snapshot .rws-event{flex-wrap:wrap}.rws-history-snapshot .rws-cards{justify-content:flex-start}
@media(max-width:760px){.rws-main{grid-template-columns:minmax(0,1fr)}.rws-table{height:190px}.rws-seat{grid-template-columns:64px 52px 64px;gap:4px}.rws-seat strong{width:52px;height:52px}.rws-head{flex-wrap:wrap;align-items:flex-start}.rws-toolbar{justify-content:flex-start}.rws-history-row{grid-template-columns:1fr auto}.rws-setting-pairs{grid-template-columns:minmax(85px,1fr) minmax(140px,2fr)}}

/* The pause dialog keeps its controls reachable at low viewport heights. */
.rws-modal.rws-stop-dialog{box-sizing:border-box;width:min(644px,100%);max-height:calc(100dvh - 24px);background:#1a1a1a;border-color:#3d3d3d;padding:0;overscroll-behavior:contain}
.rws-stop-summary{display:grid;gap:8px;padding:17px}
.rws-stop-summary p,.rws-stop-summary .rws-counts{margin:0}
.rws-stop-summary .rws-counts>div{min-width:0;background:#252525;overflow-wrap:anywhere}
.rws-stop-dialog>.rws-stop-actions{display:flex;justify-content:flex-end;gap:8px;flex-wrap:wrap;border-top:1px solid #393939;padding:12px 17px}
.rws-stop-actions button{min-height:44px;white-space:normal;overflow-wrap:anywhere}
@media(max-width:600px){
  .rws-stop-summary,.rws-stop-dialog>.rws-stop-actions{padding:10px}
  .rws-stop-dialog>.rws-stop-actions{display:grid;grid-template-columns:minmax(0,1fr)}
}
/* Narrow settings layouts use scrollable horizontal tabs. */
.rws-modal-back.rws-settings-back{padding:12px;backdrop-filter:none}
.rws-settings-dialog{box-sizing:border-box;width:min(644px,100%);height:min(630px,calc(100dvh - 24px));max-height:none;display:grid;grid-template-columns:119px minmax(0,1fr);grid-template-rows:auto minmax(0,1fr) auto;overflow:hidden;border:0;padding:0;background:#222925}
.rws-settings-header{grid-area:1/2}.rws-settings-body{grid-area:2/2}.rws-settings-footer{grid-area:3/2}
.rws-settings-header,.rws-settings-footer{padding:14px 16px}.rws-settings-header{border-bottom:1px solid #404b45}.rws-settings-header p{margin:4px 0 0}
.rws-settings-dialog .rws-settings-nav{grid-area:1/1/4/2;display:flex;flex-direction:column;gap:0;margin:0;overflow:auto;flex-wrap:nowrap;border-right:1px solid #404b45;background:#1c2220}.rws-settings-nav>button{white-space:nowrap;min-height:46px;flex-shrink:0;text-align:left;border-radius:0;padding:8px 12px}
.rws-settings-body{overflow:auto;min-width:0;padding:10px 16px;overscroll-behavior:contain}.rws-settings-body h3{margin:0 0 10px;font-size:16px}.rws-settings-body .rws-setting-pairs{overflow-wrap:anywhere}.rws-settings-body>label{margin-top:14px;display:block}
.rws-settings-footer{border-top:1px solid #404b45}.rws-settings-dialog .rws-settings-footer .rws-toolbar{margin:0}
@media(min-width:700px) and (min-height:688px){.rws-settings-dialog{transform:translateY(16px)}}
@media(max-width:600px){.rws-settings-dialog{grid-template-columns:minmax(0,1fr);grid-template-rows:auto auto minmax(0,1fr) auto}.rws-settings-header{grid-area:1/1}.rws-settings-body{grid-area:3/1}.rws-settings-footer{grid-area:4/1}.rws-settings-dialog .rws-settings-nav{grid-area:2/1;flex-direction:row;border-right:0;border-bottom:1px solid #404b45}.rws-settings-header,.rws-settings-body,.rws-settings-footer{padding-inline:10px}.rws-settings-body .rws-setting-pairs{grid-template-columns:minmax(0,1fr) minmax(0,2fr)}}

`;
const el=(t,v,c)=>{const x=document.createElement(t);if(v!=null)x.textContent=String(v);if(c)x.className=c;return x;};
const div=(c,...xs)=>{const x=el('div',null,c);x.append(...xs);return x;};
const button=(v,fn,c)=>{const b=el('button',v,c);b.type='button';b.onclick=fn;return b;};
const pct=x=>Number.isFinite(x)?(100*x).toFixed(1)+'%':'—';
const money=(x,n=2)=>Number.isFinite(x)?x.toFixed(n)+' BB':'—';
const suite={s:'♠',h:'♥',d:'♦',c:'♣'};
const actor=x=>x===0?'OOP':x===1?'IP':'公共发牌';
const stage=x=>x==='river'?'河牌':'转牌';
const opts=['Game','Board','Hands','Modes','Display'];
function cardList(value){
  try{return cards(Array.isArray(value)?value.join(' '):String(value??'')).map(cardText);}catch{return [];}
}
function drawCards(list,fill=0,type='empty'){
  const faces=list.map(c=>{
    const face=el('span',c[0]+suite[c[1]],'rws-card');
    if(/^[shdc]$/.test(c[1]))face.dataset.suit=c[1];
    return face;
  });
  const slots=Array.from({length:fill},()=>{
    const slot=el('span',type==='back'?'?':'','rws-card '+type);
    slot.setAttribute('aria-hidden','true');return slot;
  });
  return div('rws-cards',...faces,...slots);
}
function readRecords(){
  try{
    const raw=localStorage.getItem(HISTORY_KEY);
    const rows=raw==null?[]:JSON.parse(raw);
    return Array.isArray(rows)&&rows.every(x=>x&&typeof x.id==='string'&&Array.isArray(x.hands))?rows:null;
  }catch{return null;}
}
function saveRecords(records){
  try{localStorage.setItem(HISTORY_KEY,JSON.stringify(records));return true;}catch{return false;}
}
function startMode(){
  try{return localStorage.getItem(FEEDBACK_KEY)==='manual'?'manual':'instant';}catch{return 'instant';}
}
export function summarizeTurnSessions(hands){
  let decisions=0,rated=0,evLoss=0,complete=0,realized=0;
  for(const hand of hands){
    if(hand.done){complete++;if(Number.isFinite(hand.payoff))realized+=hand.payoff;}
    for(const ev of hand.events??[]){
      if(!ev.hero)continue;
      decisions++;
      if(Number.isFinite(ev.loss)){rated++;evLoss+=Math.max(0,ev.loss);}
    }
  }
  return {decisions,rated,evLoss,complete,realized};
}
export function mountTurnSession(root,{onExit,random=Math.random}={}){
  if(!document.querySelector('#rws-turn-style')){
    const node=el('style',style);node.id='rws-turn-style';document.head.append(node);
  }
  let context=null,state=null,meta=null,hands=[],overlay=null,feedback=startMode(),revealed=false,tab='Game',historyId=null,returnOverlay=null,error='',drawing=false,drawEpoch=0;
  let records=[],historyPage=0, historyIssue='',focusHistoryRow=null, focusHistoryNav=null;
  const pendingRecords=new Map();
  let focusSettingsTab=null, focusSettingsTrigger=null, focusHistoryTrigger=null, focusSessionAction=null, focusReveal=null, focusRevealedFeedback=null;
  const done=s=>!!s?.result;
  const completed=()=>hands.length+Number(done(state));
  const targetReached=()=>!!meta?.target&&completed()>=meta.target;
  let handEpoch=0;
  function setTarget(target){
    if(!meta||!sessionTargets.includes(target)||(target!==0&&target<completed()+Number(!!state&&!done(state))))return;
    meta={...meta,target};
    render(true);
  }
  function viewOf(s){
    const v=sessionView({solution:context.solution,session:s});
    const settlement=v.result?(v.result.reason==='fold'?'弃牌':v.result.winner==null?'摊牌平局':'摊牌'):'未结算';
    return {...v,villainCards:v.opponentCards??[],stacks:v.result?.afterStacks??v.stacks,pot:v.result?.finalPot??v.pot,
      settlement,payoff:v.result?.payoff,node:{street:v.street,actions:v.actions}};
  }
  function events(s){
    const v=viewOf(s), combo=cards(v.heroCards.join(' ')).sort((a,b)=>a-b).map(cardText).join('');
    return v.history.map(x=>{
      const hero=x.actor===v.hero, card=x.actor===null?x.key.replace(/^deal:/,''):null;
      const n=hero?context.solution.nodes.find(n=>n.id===x.nodeId):null;
      const hand=n?.hands.find(h=>h.combo===combo);
      const choices=hand?n.actions.map((a,i)=>({label:a.label,frequency:hand.frequencies[i],ev:hand.ev?.[i]})):[];
      return {...x,hero,card,bestEv:x.bestEV,choices};
    });
  }
  function extract(s){
    const v=viewOf(s);
    return {heroCards:v.heroCards,board:v.board,opponentCards:v.villainCards,events:events(s),done:done(s),settlement:v.settlement,payoff:v.payoff};
  }
  function snapshot(status){
    if(!meta)return null;
    const list=[...hands,...(state?[extract(state)]:[])];
    return {...meta,status,updatedAt:new Date().toISOString(),hands:list,...summarizeTurnSessions(list)};
  }
  function refreshRecords({write=false}={}){
    const saved=readRecords();
    // Preserve the last snapshot read and this page's pending records if storage
    // is unreadable. Never replace an unknown stored value with a partial list.
    const merged=new Map((saved??records).map(x=>[x.id,x]));
    for(const [id,item] of pendingRecords)merged.set(id,item);
    records=[...merged.values()].sort((a,b)=>String(b.updatedAt).localeCompare(String(a.updatedAt)));
    if(saved===null){historyIssue='read';return false;}
    if(!write||!pendingRecords.size){if(!pendingRecords.size)historyIssue='';return true;}
    if(!saveRecords(records)){historyIssue='write';return false;}
    pendingRecords.clear();historyIssue='';return true;
  }
  function persist(status){
    const item=snapshot(status);if(!item)return;
    pendingRecords.set(item.id,item);refreshRecords({write:true});
  }
  function historyNotice(){
    if(!historyIssue)return null;
    const message=historyIssue==='read'?'无法读取浏览器中的连贯训练记录，本页不会覆盖已有记录。':'无法保存连贯训练记录到浏览器。';
    const suffix=pendingRecords.size?' '+pendingRecords.size+' 个会话的更新仅保留在本页，请在关闭或刷新前导出。':'';
    const warning=el('p',message+suffix,'rws-alert');warning.setAttribute('role','alert');return warning;
  }
  function exportSessionHistory(){
    const url=URL.createObjectURL(new Blob([JSON.stringify(records,null,2)],{type:'application/json'}));
    const link=el('a');link.href=url;link.download='river-workbench-connected-sessions.json';link.click();
    setTimeout(()=>URL.revokeObjectURL(url),500);
  }
  function createHand(){
    try{
      state=startSession({...context,random});handEpoch++;
      revealed=false;error='';
      if(done(state))persist('completed');
    }catch(e){state=null;error=e.message;}
  }
  function open(payload){
    if(meta&&state&&!done(state))persist('paused');
    drawEpoch++;drawing=false;
    const hero=payload.hero===1||payload.hero==='IP'?1:0;
    context={...payload,hero};
    const position=hero===1?'IP':'OOP';
    const id=globalThis.crypto?.randomUUID?.()??String(Date.now())+':'+Math.random();
    meta={id,target:0,at:new Date().toISOString(),nodeId:payload.nodeId??payload.posterior?.nodeId??payload.solution?.root,position,version:payload.solution?.version,board:payload.solution?.cfg?.board??''};
    hands=[];overlay=null;historyId=null;returnOverlay=null;
    createHand();render();
  }
  function openHistory(){
    refreshRecords();historyPage=0;
    returnOverlay=overlay;overlay='history';
    historyId=meta?.id??records[0]?.id??null;render(true);
  }
  function changeOverlay(name){
    overlay=name;render(!!name);
  }
  function closeOverlay(){
    if(overlay==='history'){const back=returnOverlay;returnOverlay=null;changeOverlay(back);if(!back)focusHistoryTrigger?.focus();}
    else if(overlay==='settings'){changeOverlay(null);focusSettingsTrigger?.focus();}
    else{changeOverlay(null);(focusSessionAction??focusSettingsTrigger)?.focus();}
  }
  async function next(){
    if(drawing||!context||overlay||targetReached()||(state&&!done(state)))return;
    const token=++drawEpoch;
    drawing=true;error='';render();
    try{
      const posterior=context.drawPosterior?await context.drawPosterior():context.posterior;
      if(token!==drawEpoch||targetReached())return;
      const refreshed={...context,posterior};
      const fresh=startSession({...refreshed,random});
      if(state)hands.push(extract(state));
      context=refreshed;state=fresh;handEpoch++;revealed=false;
      if(done(state))persist('completed');
    }catch(e){if(token===drawEpoch)error=e.message;}
    finally{if(token===drawEpoch){drawing=false;render();if(!overlay)focusSessionAction?.focus();}}
  }
  function act(key,nodeId,hand){
    if(!state||done(state)||overlay||nodeId!==state.nodeId||hand!==handEpoch)return;
    let accepted=false;
    try{
      state=playSession({solution:context.solution,session:state,action:{nodeId,key},random});
      error='';revealed=false;accepted=true;
      // Keep a replayable record even when this decision does not finish the hand.
      // This is the public history snapshot, not a resumable solver state.
      persist(done(state)?'completed':'in-progress');
    }catch(e){error=e.message;}
    render();(accepted?(focusReveal??focusSessionAction):focusSessionAction)?.focus();
  }
  function stop(){
    if(!state)return;
    drawEpoch++;drawing=false;
    persist(done(state)?'completed':'paused');changeOverlay('stop');
  }
  function end(id){
    if(!meta||meta.id!==id)return;
    drawEpoch++;drawing=false;
    persist('ended');overlay=null;state=null;meta=null;context=null;hands=[];
    render();
    if(onExit)onExit('ended');
  }
  function endButton(){
    const id=meta.id;
    return button('End Session · 结束会话',()=>end(id),'rws-stop');
  }
  function changeFeedback(x){
    feedback=x;
    try{localStorage.setItem(FEEDBACK_KEY,x);}catch{}
    render();
  }
  function counters(stats){
    return div('rws-counts',...[
      ['结束手牌',stats.target?stats.complete+' / '+stats.target:stats.complete],
      ['可评分决策',stats.rated+' / '+stats.decisions],
      ['总 EV 损失',stats.rated?money(stats.evLoss,3):'—'],
    ].map(([name,v])=>div('',el('span',name,'rws-small'),el('strong',v))));
  }
  function eventsList(values,withScores=false){
    return div('rws-timeline',...values.map(v=>div('rws-event',
      el('span',(v.card?'':stage(v.street)+' / ')+(v.hero?'你':actor(v.actor))),
      el('b',v.label??v.card??'—'),
      ...(withScores&&v.hero?[el('span',Number.isFinite(v.loss)?'−'+money(v.loss,3):'未评分')]:[]))));
  }
  function reviewFeedback(active){
    const list=events(active), last=[...list].reverse().find(x=>x.hero);
    if(!last)return el('p','作答后显示动作频率和模型 EV。','rws-meta');
    if(feedback==='manual'&&!revealed){
      focusReveal=button('查看上一步反馈',()=>{revealed=true;render();focusRevealedFeedback?.focus();});
      return focusReveal;
    }
    const title=el(feedback==='manual'?'h4':'strong',last.label+' · '+(Number.isFinite(last.loss)?'EV 损失 '+money(last.loss,3):'当前节点无可用模型 EV'));
    const p=div('rws-feedback',title);
    if(last.choices?.length)p.append(...last.choices.map(x=>div('rws-event',el('span',x.label),el('b',pct(x.frequency)),el('span',money(x.ev,3)))));
    else if(Number.isFinite(last.ev))p.append(el('span','动作 EV '+money(last.ev,3)+' / 最佳 '+money(last.bestEv,3),'rws-meta'));
    if(feedback==='manual'){
      title.tabIndex=-1;focusRevealedFeedback=title;
      p.append(button(done(active)?'转到会话操作':'转到当前决策',()=>focusSessionAction?.focus()));
    }
    return p;
  }
  function playView(active){
    const h=viewOf(active),n=h.node;
    const hand=drawCards(h.heroCards);
    const opponent=drawCards(h.villainCards,h.villainCards.length?0:2,'back');
    const hasDecision=!done(active)&&n.actions.length>0;
    const title=stage(n.street);
    function seat(which,position,hand,label){
      const node=div('rws-seat'+(which==='hero'&&hasDecision?' active':''),
        hand,el('strong',actor(position)),div('rws-seat-detail',el('span',label),el('span','剩余 '+money(h.stacks[position]))));
      node.dataset.seat=which;return node;
    }
    const board=drawCards(h.board,Math.max(0,5-h.board.length),'empty');
    const table=div('rws-table',
      seat('opponent',1-h.hero,opponent,h.villainCards.length?'对手 · 摊牌':'对手 · 底牌隐藏'),
      div('rws-table-center',el('strong',title+' · 底池 '+money(h.pot),'rws-fact'),board),
      seat('hero',h.hero,hand,'你的手牌'));
    table.setAttribute('role','group');table.setAttribute('aria-label','连贯训练牌桌');
    const actions=div('rws-actions');actions.dataset.phase=hasDecision?'decision':'session';
    actions.setAttribute('role','group');actions.setAttribute('aria-label',hasDecision?'决策选项':'会话操作');
    if(!done(active)){
      for(const a of n?.actions??[]){
        const hand=handEpoch;
        const b=button(a.label??a.key,()=>act(a.key,h.nodeId,hand));b.dataset.action=a.key.split(':')[0];actions.append(b);focusSessionAction??=b;
      }
    }else{
      const draw=button(drawing?'正在抽取下一手…':'下一手',next,'primary');draw.disabled=drawing;
      if(targetReached()){
        const notice=el('span','已达成 '+meta.target+' 手目标','rws-meta');notice.setAttribute('role','status');
        const end=endButton();actions.append(notice,end);focusSessionAction=end;
      }else{const pause=button('停止会话',stop);actions.append(draw,pause);focusSessionAction=drawing?pause:draw;}
    }
    const summary=done(active)?div('rws-settlement',el('strong','本手结束：'+h.settlement+' · '),el('span','相对初始半底池的结果 '+money(h.payoff))):null;
    summary?.setAttribute('role','status');
    return div('rws-main',div('rws-pane',el('p','双人局 · 自建转河 CFR', 'rws-kicker'),table,...(summary?[summary]:[]),actions),
      div('rws-side',el('h3','本次反馈'),reviewFeedback(active),el('h3','行动记录'),eventsList(events(active))));
  }
  function stopView(){
    const summary=snapshot(done(state)?'completed':'paused');
    const warning=historyNotice();
    return [div('rws-stop-summary',el('h2','Session stopped · 会话已暂停'),el('p','继续会话会保留现在这手牌、对手与公共牌。','rws-meta'),counters(summary)),
      ...(warning?[warning]:[]),
      div('rws-stop-actions',button('Show History · 查看历史',openHistory),button('Continue Session · 继续会话',closeOverlay,'primary'),endButton())];
  }
  function handHistory(hand,index,count){
    const panel=el('details');panel.open=index===count-1;
    const summary=el('summary','第 '+(index+1)+' 手 · '+(hand.done?hand.settlement:'未结算')+' · '+(hand.done?money(hand.payoff):'—'));
    const detail=div('rws-history-hand');
    const all=Array.isArray(hand.events)?hand.events:[];
    const decisions=all.filter(event=>event?.hero);
    const paintOverview=(focusIndex=null)=>{
      const actions=div('rws-history-actions');
      let target=null;
      decisions.forEach((event,i)=>{
        const b=button('复盘第 '+(i+1)+' 个决策：'+stage(event.street)+' '+event.label,()=>paintDecision(event,i));
        if(i===focusIndex)target=b;
        actions.append(b);
      });
      detail.replaceChildren(drawCards(cardList(hand.heroCards)),drawCards(cardList(hand.board)),
        ...(hand.opponentCards?.length?[el('p','摊牌对手底牌','rws-small'),drawCards(cardList(hand.opponentCards))]:[]),
        ...(decisions.length?[actions]:[]),eventsList(all,true));
      target?.focus();
    };
    const paintDecision=(event,i)=>{
      const street=event.street, board=cardList(event.board);
      const expected=street==='turn'?4:street==='river'?5:0;
      const heroCards=cardList(hand.heroCards);
      const haveBoard=expected!==0&&board.length===expected&&heroCards.length===2&&!heroCards.some(card=>board.includes(card));
      const title=el('h4','第 '+(i+1)+' 个决策 · '+stage(street)+' · '+event.label);title.tabIndex=-1;
      const prices=div('rws-event',el('span','当时底池 '+money(event.pot)),
        el('span','OOP 剩余 '+money(event.stacks?.[0])),el('span','IP 剩余 '+money(event.stacks?.[1])));
      const chosen=div('rws-event',el('span','参考频率 '+pct(event.frequency)),
        el('span','所选 EV '+money(event.ev,3)),el('span','最佳 EV '+money(event.bestEv,3)),el('b','EV 损失 '+money(event.loss,3)));
      const alternatives=Array.isArray(event.choices)?event.choices.map(x=>div('rws-event',el('span',x?.label),el('b',pct(x?.frequency)),el('span',money(x?.ev,3)))):[];
      const replay=div('rws-history-snapshot',title,
        ...(haveBoard?[el('p','当时公共牌','rws-small'),drawCards(board),el('p','你的手牌','rws-small'),drawCards(heroCards)]:[el('p','未保存可核实的当时牌面，不使用最终牌面替代。','rws-meta')]),
        prices,chosen,...(alternatives.length?[div('rws-event',el('b','动作'),el('b','参考频率'),el('b','模型 EV')),...alternatives]:[]),button('返回本手总览',()=>paintOverview(i)));
      replay.setAttribute('role','region');replay.setAttribute('aria-label','当时决策快照');
      detail.replaceChildren(replay);title.focus();
    };
    paintOverview();panel.append(summary,detail);
    return panel;
  }
  function historyView(){
    const now=snapshot(done(state)?'completed':returnOverlay==='stop'?'paused':'in-progress');
    const list=now?[now,...records.filter(x=>x.id!==now.id)]:records;
    const pages=Math.ceil(list.length/historyPageSize);
    historyPage=Math.max(0,Math.min(historyPage,pages-1));
    const start=historyPage*historyPageSize, visible=list.slice(start,start+historyPageSize);
    const selected=visible.find(x=>x.id===historyId)??visible[0], selectedId=selected?.id??null;
    const rows=visible.map(x=>{
      const view=button('查看记录',()=>{historyId=x.id;render(true);focusHistoryRow?.focus();});
      if(x.id===selectedId)focusHistoryRow=view;
      const row=div('rws-history-row',el('span',new Date(x.at).toLocaleString()+' · '+x.position),el('span',x.complete+' 手'),el('span',x.rated?money(x.evLoss,3):'—'),view);
      row.setAttribute('aria-current',String(x.id===selectedId));return row;
    });
    const pageNav=()=>{
      function move(delta){
        historyPage+=delta;historyId=null;render(true);
        (focusHistoryNav?.[delta]&&!focusHistoryNav[delta].disabled?focusHistoryNav[delta]:focusHistoryRow)?.focus();
      }
      const prev=button('上一页',()=>move(-1)), next=button('下一页',()=>move(1));
      prev.disabled=historyPage===0;next.disabled=historyPage>=pages-1;
      focusHistoryNav={[-1]:prev,[1]:next};
      const status=el('span','第 '+(start+1)+'–'+(start+visible.length)+' 个会话，共 '+list.length+' 个');status.setAttribute('role','status');
      const nav=div('rws-toolbar',prev,status,next);nav.setAttribute('role','navigation');nav.setAttribute('aria-label','连贯训练历史分页');return nav;
    };
    const stageLabel={completed:'最近一手已结束',paused:'已暂停',ended:'已结束',
      'in-progress':selected?.id===meta?.id&&state?'当前会话 · 未结算':'未结算 · 仅可复盘'};
    const descriptions=selected?selected.hands.map((h,i)=>handHistory(h,i,selected.hands.length)):[];
    const warning=historyNotice();
    return [el('h2','Sessions · 本地训练记录'),el('p','本浏览器保存已作答的行动和结果。刷新前的未结算记录可以复盘，但不会恢复原来的牌局。导出包含本页已读取及待保存的会话更新，不限当前页。','rws-meta'),
      ...(warning?[warning]:[]),...(pages>1?[pageNav()]:[]),
      div('rws-history-list',...(rows.length?rows:[el('p','还没有训练记录。','rws-meta')])),
      ...(selected?[div('rws-history-detail',el('h3',stageLabel[selected.status]??'训练记录'),counters(selected),...descriptions)]:[]),
      div('rws-toolbar',...(records.length?[button('导出会话 JSON',exportSessionHistory)]:[]),button('返回',closeOverlay,'primary'))];
  }
  function settingsView(){
    const cfg=context?.solution?.cfg;
    const data={
      Game:[['游戏','德州 · 双人转河联合树'],['起点',meta?.nodeId??'先从研究打开一个求解节点'],['座位',meta?.position??'—'],['其他','六人 / 多人、指定翻前线路尚未支持']],
      Board:[['转牌牌面',cfg?.board??'—'],['河牌','固定底牌后从物理合法牌随机抽取'],['过滤','花色纹理与点数筛选尚未支持']],
      Hands:[['OOP 范围',cfg?.oop??'—'],['IP 范围',cfg?.ip??'—'],['抽牌','使用当前节点的联合后验，不独立抽两个边缘范围'],['预设','百分位、训练中重设范围尚未支持']],
      Modes:[['模式','一桌 · 完整转河局 · 动作作答'],['交互','停/继续在当前页面；手动进入下一手'],['高级','多桌、单点/单街、RNG 评分、时限与学习模式尚未支持']],
      Display:[['反馈','即时或手动查看'],['牌面','公共牌、英雄手牌、双方余额、行动与模型 EV'],['对手底牌','仅在可揭示的摊牌时显示']],
    };
    const pairs=div('rws-setting-pairs',...data[tab].flatMap(([k,v])=>[el('b',k),el('span',v,v.includes('尚未支持')?'rws-off':'')]));
    const controls=div('rws-settings-nav',...opts.map(id=>{
      const b=button(id,()=>{tab=id;render();focusSettingsTab?.focus();});
      if(id===tab)focusSettingsTab=b;
      b.setAttribute('aria-pressed',String(id===tab));return b;
    }));
    controls.setAttribute('role','group');controls.setAttribute('aria-label','训练设置分类');
    const select=el('select');
    for(const [k,v] of [['instant','动作后立即显示'],['manual','手动揭示']]){const x=el('option',v);x.value=k;select.append(x);}
    select.value=feedback;select.onchange=()=>changeFeedback(select.value);
    const setting=el('label','反馈方式');setting.append(select);
    const targetSelect=el('select');
    for(const n of sessionTargets){
      const x=el('option',n?n+' 手':'不限手数');x.value=String(n);
      x.disabled=n!==0&&n<completed()+Number(!!state&&!done(state));targetSelect.append(x);
    }
    targetSelect.value=String(meta?.target??0);targetSelect.onchange=()=>setTarget(Number(targetSelect.value));
    const targetSetting=el('label','会话目标手数 ');targetSetting.append(targetSelect);
    const content=div('rws-settings-body',el('h3',tab),pairs,...(tab==='Display'?[setting]:tab==='Modes'&&meta?[targetSetting]:[]));
    return [div('rws-settings-header',el('h2','All Settings · 训练设置'),el('p','未支持的设置仅作说明，不能更改。','rws-meta')),controls,content,
      div('rws-settings-footer',div('rws-toolbar',button('关闭',closeOverlay,'primary')))];
  }
  function render(focus=false){
    focusSessionAction=focusReveal=focusRevealedFeedback=null;
    focusHistoryTrigger=button('Sessions · 训练记录',openHistory);
    focusSettingsTrigger=button('All Settings · 全部设置',()=>changeOverlay('settings'));
    const header=div('rws-head',div('',el('p','PRACTICE / ACTION TRAINER','rws-kicker'),el('h2','转河连续训练'),
      ...(meta?[el('p','会话进度：'+completed()+(meta.target?' / '+meta.target:'')+' 手','rws-meta')]:[])),
      div('rws-toolbar',focusSettingsTrigger,focusHistoryTrigger,...(state?[button('Stop Session · 停止会话',stop,'rws-stop')]:[]),...(onExit?[button('返回',()=>{if(state)stop();else onExit('back');})]:[])));
    focusHistoryRow=focusHistoryNav=null;
    const storageWarning=overlay?null:historyNotice();
    const shell=div('rws-shell',header,...(storageWarning?[storageWarning]:[]),...(error?[el('p',error,'rws-alert')]:[]),...(state?[playView(state)]:[div('rws-pane',el('p','从研究中的「转河联合求解」选择一个节点，即可开始连续训练。','rws-meta'))]));
    if(overlay){
      for(const child of shell.children)child.inert=true;
      const settings=overlay==='settings';
      const dialog=div(settings?'rws-modal rws-settings-dialog':overlay==='stop'?'rws-modal rws-stop-dialog':'rws-modal',...(overlay==='stop'?stopView():settings?settingsView():historyView()));
      dialog.setAttribute('role','dialog');dialog.setAttribute('aria-modal','true');dialog.setAttribute('aria-label',overlay==='stop'?'停止会话':overlay==='settings'?'全部设置':'训练记录');
      dialog.tabIndex=-1;
      dialog.onkeydown=ev=>{
        if(ev.key==='Escape'){ev.preventDefault();closeOverlay();return;}
        if(ev.key!=='Tab')return;
        const stops=[...dialog.querySelectorAll('button:not(:disabled),select:not(:disabled),summary')].filter(n=>n.getClientRects().length);
        const first=stops[0],last=stops.at(-1),active=document.activeElement;
        if(!first){ev.preventDefault();return;}
        if(active===dialog||(ev.shiftKey?active===first:active===last)){
          ev.preventDefault();(ev.shiftKey?last:first).focus();
        }
      };
      shell.append(div(settings?'rws-modal-back rws-settings-back':'rws-modal-back',dialog));root.replaceChildren(shell);
      if(focus)dialog.focus();
      return;
    }
    root.replaceChildren(shell);
  }
  render();
  return {open,showHistory:openHistory,hasActive:()=>!!state&&!done(state),hasSession:()=>!!state&&!!meta};
}
