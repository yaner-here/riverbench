import {cards,deck,grid,parseRange} from '/poker.js';
export const PRACTICE_CSS=`
.rw-p-layout{display:grid;grid-template-columns:210px minmax(0,1fr);gap:14px}.rw-p-sidebar,.rw-p-body{background:var(--panel,#1c2426);border:1px solid var(--edge,#354344);border-radius:12px;padding:18px;min-width:0}.rw-p-sidebar{display:grid;gap:8px;align-content:start}.rw-p-sidebar button,.rw-p-row button{white-space:nowrap}.rw-p-sidebar button{text-align:left}.rw-p-sidebar button[aria-pressed=true],.rw-p-row button.active{outline:1px solid #87cda4;background:#274237;color:#cef0d9}.rw-p-kicker{color:#9cd0b6;font-size:11px;font-weight:700;letter-spacing:.12em}.rw-p-body h2{margin:6px 0 10px}.rw-p-note{font-size:13px;color:var(--mute,#abbdbc)}.rw-p-row{display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin:10px 0}.rw-p-row label{font-size:12px}.rw-p-row label select{margin:0;display:block}.rw-p-warning{color:#ffd495}.rw-p-table{display:grid;place-items:center;gap:12px;min-height:255px;max-width:760px;margin:12px auto;background:radial-gradient(ellipse,#335c48,#18392f);border:7px solid #243a37;border-radius:30% / 24%;padding:22px 12px;text-align:center;box-shadow:inset 0 0 0 2px #6c948346}.rw-p-board{display:flex;justify-content:center;gap:6px;flex-wrap:wrap}.rw-p-card{padding:4px;display:inline-grid;place-items:center;background:#f3efe5;color:#26312d;font-weight:800;font-size:16px;border-radius:5px;min-width:34px;min-height:42px}.rw-p-card.red{color:#a62647}.rw-p-card.back{color:#b1cabc;background:#3a5b50}.rw-p-player{font-size:13px;font-weight:700;color:#e2f5e6}.rw-p-fact{font-size:12px;border-radius:6px;padding:4px 7px;background:#263735;color:#cbe4cf}.rw-p-summary{font-size:14px;border:1px solid #405d53;border-radius:8px;padding:9px 11px;margin:12px 0}.rw-p-grid{display:grid;grid-template-columns:repeat(13,minmax(0,1fr));gap:2px}.rw-p-grid button{padding:0;min-height:24px;aspect-ratio:1.4;font:700 clamp(8px,1vw,12px)/1 system-ui;border-radius:4px;text-align:center}.rw-p-grid button.rw-edited{box-shadow:inset 0 0 0 1px #deeaac}.rw-p-data{overflow:auto;max-height:420px}.rw-p-data table{width:100%;border-collapse:collapse;font-size:12px}.rw-p-data td,.rw-p-data th{border-bottom:1px solid var(--edge,#334544);padding:7px;text-align:left;white-space:nowrap}.rw-p-body button.rw-cta{background:#b0e88d;color:#17342a;font-weight:800}.rw-p-panel{border-top:1px solid var(--edge,#334544);padding-top:9px;margin-top:10px}@media(max-width:820px){.rw-p-layout{grid-template-columns:minmax(0,1fr)}.rw-p-sidebar{display:flex;flex-wrap:wrap}.rw-p-sidebar>.rw-p-kicker{flex-basis:100%}.rw-p-body{padding:10px}}
`;
const order=['preflop','flop','turn','river'];
const streetName={preflop:'翻前',flop:'翻牌',turn:'转牌',river:'河牌'};
const nCards={preflop:0,flop:3,turn:4,river:5};
const nodeTitles={oop:'OOP 首次行动',ipAfterCheck:'IP 首次行动',ipFacingBet:'IP 面对下注',oopFacingBet:'OOP 面对下注'};
const activeMode={drill:'街道训练',presets:'已存训练',sessions:'训练记录',range:'范围构建器'};
const fixedRange={oop:'AKs, AKo, AQs, AJs, 77, 44, 22, QQ, JJ, QJs',ip:'AKs, AKo, AQo, ATs, 77, 44, KK, KQs, QQ, JTs, QJs'};
const btn=(label,cb,cl='')=>{const b=e('button',label,cl);b.type='button';b.onclick=cb;return b;};
const e=(tag,text=null,cl='')=>{const n=document.createElement(tag);if(text!==null)n.textContent=text;if(cl)n.className=cl;return n;};
const pct=x=>Number.isFinite(x)?(100*x).toFixed(1)+'%':'—';
const ev=x=>Number.isFinite(x)?x.toFixed(3)+' BB':'—';
const showStreet=s=>streetName[s]??s;
const getNum=(k,v)=>Number.isFinite(Number(k))?Number(k):v;
function load(key){
  try{const x=JSON.parse(localStorage.getItem(key));return Array.isArray(x)?x:[];}
  catch{return [];}
}
function store(key,value){
  try{localStorage.setItem(key,JSON.stringify(value));return true;}
  catch{return false;}
}
function boxCards(list,backs=0){
  const box=e('div',null,'rw-p-board');
  for(const c of list){
    const s=c[1];
    box.append(e('span',c[0]+({s:'♠',h:'♥',d:'♦',c:'♣'}[s]??''),'rw-p-card'+(/[hd]/.test(s)?' red':'')));
  }
  for(let i=0;i<backs;i++)box.append(e('span','?', 'rw-p-card back'));
  return box;
}
function option(items,value,onchange,name){
  const s=e('select');s.setAttribute('aria-label',name);
  for(const [id,label] of items){const el=e('option',label);el.value=id;s.append(el);}
  if(value!=null)s.value=value;s.onchange=()=>onchange(s.value);return s;
}
function wrap(label,control){const l=e('label',label);l.append(control);return l;}
function dataTable(headers,data){
  const box=e('div',null,'rw-p-data');
  if(!data.length){box.append(e('p','暂无符合条件的记录。','rw-p-note'));return box;}
  const t=e('table'),th=e('thead'),tb=e('tbody'),head=e('tr');
  for(const title of headers)head.append(e('th',title));
  th.append(head);
  for(const values of data){const row=e('tr');for(const value of values){const cell=e('td');if(typeof value==='string'||typeof value==='number')cell.textContent=value;else if(value)cell.append(value);row.append(cell);}tb.append(row);}
  t.append(th,tb);box.append(t);return box;
}
function comboMatch(a,b){const x=cards(a).sort((v,w)=>v-w),y=cards(b).sort((v,w)=>v-w);return x.length===2&&y.length===2&&x[0]===y[0]&&x[1]===y[1];}
export function makePracticeBoard(board,targetStreet,combo='',rand=Math.random){
  const known=cards(board),hole=cards(combo),n=nCards[targetStreet];
  if(n===undefined)throw Error('未知街道。');
  const kept=known.slice(0,n);
  if(hole.some(x=>kept.includes(x)))throw Error('公共牌与手牌冲突，无法继续。');
  const banned=new Set([...kept,...hole]);
  const pool=deck.map((_,i)=>i).filter(i=>!banned.has(i));
  while(kept.length<n){
    const at=Math.min(pool.length-1,Math.floor(rand()*pool.length));
    kept.push(pool.splice(at,1)[0]);
  }
  return kept.map(i=>deck[i]).join(' ');
}
export function rangeComparison(rows,edits){
  const classes=new Map();
  for(const h of rows){
    if(!Number.isFinite(h.reach)||h.reach<=0||!Number.isFinite(h.p))continue;
    const g=classes.get(h.hand)??{reach:0,mix:0};
    g.reach+=h.reach;g.mix+=h.p*h.reach;classes.set(h.hand,g);
  }
  let reach=0,loss=0,n=0;
  for(const [k,g] of classes){
    g.freq=g.mix/g.reach;
    if(Object.hasOwn(edits,k)){g.user=edits[k];g.delta=g.user-g.freq;reach+=g.reach;loss+=g.reach*Math.abs(g.delta);n++;}
  }
  const total=[...classes.values()].reduce((sum,g)=>sum+g.reach,0);
  return {classes,n,mean:reach?loss/reach:null,coverage:total?reach/total:0};
}
const weighted=rows=>{
  const hands=rows.filter(h=>h.reach>0);
  if(!hands.length)return null;
  let v=Math.random()*hands.reduce((s,h)=>s+h.reach,0);
  return hands.find(h=>(v-=h.reach)<0)??hands.at(-1);
};
function modelLabel(street){return street==='river'?'河牌 CFR':street==='preflop'?'翻前启发式':'摊牌权益启发式';}
function actionKey(node,i){
  const direct=node.actionKeys?.[i];if(direct)return String(direct).toLowerCase();
  const a=node.actions[i]?.toLowerCase()??'';
  if(/弃牌|fold/.test(a))return 'fold';if(/过牌|check/.test(a))return 'check';if(/跟注|call/.test(a))return 'call';if(/加注|raise/.test(a))return 'raise';if(/下注|bet/.test(a))return 'bet';return '';
}
function configFor(config,target,combo,forceNewRunout){
  let cfg={...config};
  const oldBoard=cards(cfg.board??'');
  cfg.board=makePracticeBoard(forceNewRunout?'':oldBoard.map(i=>deck[i]).join(' '),target,combo);
  if(target==='river'){
    const as=parseRange(cfg.oop,cards(cfg.board)).length;
    const bs=parseRange(cfg.ip,cards(cfg.board)).length;
    if(!as||!bs)throw Error('此牌面阻断了一个范围，请重新抽题。');
    cfg.iterations=Math.max(20,Math.min(getNum(cfg.iterations,1600),Math.floor(50e6/(as*bs))));
  }
  return cfg;
}
const presetKey='rw-v02-drill-presets',historyKey='rw-v02-drill-history';
export function mountPractice(root,{api,getStudy}){
  if(!document.querySelector('#rw-practice-style')){const style=e('style',PRACTICE_CSS);style.id='rw-practice-style';document.head.append(style);}
  let mode='drill', street='preflop', nodeID='oop', feedback='instant', question=null, busy=false,error='', epoch=0, preset=null, sessions=load(historyKey), presets=load(presetKey);
  let run=null,streetPreference=false;
  let sessionStreet='all',ratedOnly=false,edited=Object.create(null), paint=50,rangeContext=null,presetName='';
  const shell=e('div',null,'rw-p-layout'),sidebar=e('aside',null,'rw-p-sidebar'),body=e('section',null,'rw-p-body');
  shell.append(sidebar,body);root.replaceChildren(shell);
  function open(next){if(!Object.hasOwn(activeMode,next))return;mode=next;render();}
  const pickNode=(result,id)=>result?.nodes.find(n=>n.id===id);
  function currentOptions(){
    const st=getStudy?.()??{};
    const studyResult=st.result, sid=typeof st.node==='string'?st.node:st.node?.id;
    const base={...fixedRange,board:'As Kd 7c 4h 2s',pot:20,stack:35,bet:15,iterations:1600,position:'BTN',...studyResult?.cfg,...st.config};
    return {st,studyResult,sid,base};
  }
  async function draw({advance=false}={}){
    if(busy)return;
    const target=advance?order[order.indexOf(question?.street)+1]:street;
    if(!target)return;
    const prior=question;
    const base=advance?prior.config:preset?.config??currentOptions().base;
    const sameStudy=currentOptions().st.street===target;
    const targetNode=advance?(prior.node.id.startsWith('ip')?'ipAfterCheck':'oop'):nodeID;
    ++epoch;const token=epoch;busy=true;error='';render();
    try{
      const cfg=configFor(base,target,advance?prior.hand.combo:'',!advance&&!sameStudy&&!preset);
      const source=await api(target==='river'?'solve':'study',target==='river'?cfg:{...cfg,street:target});
      if(token!==epoch)return;
      const node=pickNode(source,targetNode);
      if(!node)throw Error('该决策节点不受这个模型支持。');
      const hand=advance?node.hands.find(h=>h.reach>0&&comboMatch(h.combo,prior.hand.combo)):weighted(node.hands);
      if(!hand)throw Error(advance?'该手牌没有出现在下一街此节点的有效范围中。':'该节点没有正权重的可训练组合。');
      if(!advance)run=globalThis.crypto?.randomUUID?.()??String(Date.now());
      question={street:target,config:{...cfg,...source.cfg},node,hand,data:source,choice:null,revealed:false};
      if(advance){street=target;nodeID=targetNode;}
    }catch(err){if(token===epoch)error=err.message;}
    finally{if(token===epoch){busy=false;render();}}
  }
  function answer(i){
    if(!question||question.choice!==null||busy)return;
    const {hand,node,data}=question;
    const vals=Array.isArray(hand.ev)&&hand.ev.length===2&&hand.ev.every(Number.isFinite)?hand.ev:null;
    const loss=vals?Math.max(...vals)-vals[i]:null;
    question.choice={i,key:actionKey(node,i),loss,frequency:i?hand.p:1-hand.p};
    question.revealed=feedback==='instant';
    sessions.unshift({run,at:new Date().toISOString(),street:question.street,board:question.config.board,combo:hand.combo,node:node.title,action:node.actions[i],loss,frequency:question.choice.frequency,nashConv:data.nashConv,model:modelLabel(question.street)});
    sessions=sessions.slice(0,1000);
    if(!store(historyKey,sessions))error='浏览器存储不可用，记录仅保留在本页。';
    render();
  }
  function clearQuestion(){++epoch;busy=false;question=null;error='';}
  function setStreet(value){streetPreference=true;street=value;clearQuestion();render();}
  function setNode(value){nodeID=value;clearQuestion();render();}
  function renderDrill(){
    const title=e('h2','决策训练');
    body.append(title,e('p','同一手牌可进入下一街的独立训练节点；不模拟对手行动、牌局线路、底池或筹码变化。','rw-p-note'));
    const row=e('div',null,'rw-p-row');
    const q=question;
    const fmt=[[ 'instant','作答后立即看'],['manual','手动揭示']];
    const inputs=[
      wrap('起始街道',option(order.map(s=>[s,showStreet(s)]),street,setStreet,'起始街道')),
      wrap('决策节点',option(Object.entries(nodeTitles),nodeID,setNode,'决策节点')),
      wrap('反馈',option(fmt,feedback,val=>{feedback=val;render();},'反馈方式')),
    ];
    for(const v of inputs){v.querySelector('select').disabled=busy;row.append(v);}
    body.append(row);
    if(preset)body.append(e('p','已加载训练预设：'+preset.name,'rw-p-note'));
    const table=e('div',null,'rw-p-table');
    table.append(e('div','对手 · 底牌隐藏','rw-p-player'),boxCards([],2));
    const b=q?cards(q.config.board).map(i=>deck[i]):[];
    table.append(boxCards(b,q?0:3),e('span',q?'底池 '+q.config.pot+' BB · 有效筹码 '+q.config.stack+' BB':'点击开始出题','rw-p-fact'));
    table.append(q?boxCards(cards(q.hand.combo).map(i=>deck[i])):boxCards([],2),e('div',q?'你的手牌 · '+q.node.title:'你的手牌','rw-p-player'));
    body.append(table);
    if(q){
      const active=e('div',null,'rw-p-row');
      active.append(e('span',showStreet(q.street),'rw-p-fact'),e('span',modelLabel(q.street),'rw-p-fact'));
      if(q.street==='river')active.append(e('span','NashConv '+ev(q.data.nashConv)+' · '+q.data.iterations+' 次','rw-p-fact'));
      if(q.street!=='river')active.append(e('span','频率与 EV 是启发式参考，不代表均衡','rw-p-warning'));
      body.append(active);
      const acts=e('div',null,'rw-p-row');
      q.node.actions.forEach((label,i)=>{
        const choice=btn(label,()=>answer(i),q.choice?.i===i?'active':'');
        choice.disabled=q.choice!==null||busy;acts.append(choice);
      });
      body.append(acts);
      if(q.choice&&!q.revealed)body.append(btn('显示参考答案',()=>{question.revealed=true;render();}));
      if(q.choice&&q.revealed){
        const result=e('div',null,'rw-p-summary');result.setAttribute('role','status');
        const dif=q.choice.loss===null?'此模型没有可比 EV。':(q.street==='river'?'模型 EV 损失：':'近似 EV 差：')+ev(q.choice.loss);
        result.append(e('strong','已选 '+q.node.actions[q.choice.i]+' · '+dif));
        result.append(e('p',q.node.actions.map((label,i)=>label+' '+pct(i?q.hand.p:1-q.hand.p)+' · EV '+ev(q.hand.ev?.[i])).join(' ｜ '),'rw-p-note'));
        body.append(result);
      }
    }
    const actions=e('div',null,'rw-p-row');
    const start=btn(busy?'求解中…':q?'重新抽题':'抽一题',()=>draw(),'rw-cta');start.disabled=busy;
    actions.append(start);
    if(q?.choice&&q.choice.key!=='fold'&&q.street!=='river'){
      const next=btn('下一街：'+showStreet(order[order.indexOf(q.street)+1]),()=>draw({advance:true}));
      next.disabled=busy;actions.append(next);
    }
    if(q?.choice?.key==='fold')actions.append(e('span','弃牌后本练习结束。','rw-p-note'));
    actions.append(btn('保存当前训练设置',()=>open('presets')));
    body.append(actions);
  }
  function renderPresets(){
    body.append(e('h2','已存训练'),e('p','预设保存起始街道、决策节点、反馈模式与当前局面参数。','rw-p-note'));
    const label=e('input');label.type='text';label.maxLength=48;label.placeholder='例如 BTN 100BB / 翻牌';label.value=presetName;label.oninput=()=>{presetName=label.value;};
    const row=e('div',null,'rw-p-row');
    row.append(wrap('预设名称',label),btn('保存设置',()=>{
      const name=label.value.trim();if(!name){error='请为预设填写名称。';render();return;}
      const config=question?.config??preset?.config??currentOptions().base;
      presets=[...presets.filter(p=>p.name!==name),{name,street,nodeID,feedback,config}].slice(-24);
      error=store(presetKey,presets)?'':'浏览器存储不可用，预设仅保留在本页。';presetName='';render();
    },'rw-cta'));
    body.append(row,dataTable(['预设','街道','节点','反馈','操作'],presets.map(p=>{
      const cell=e('div',null,'rw-p-row');
      cell.append(btn('使用',()=>{preset=p;street=p.street;nodeID=p.nodeID;feedback=p.feedback;clearQuestion();open('drill');}),btn('删除',()=>{presets=presets.filter(x=>x.name!==p.name);if(preset?.name===p.name)preset=null;error=store(presetKey,presets)?'':'浏览器存储不可用。';render();}));
      return [p.name,showStreet(p.street),nodeTitles[p.nodeID]??p.nodeID,p.feedback==='manual'?'手动揭示':'立即反馈',cell];
    })));
    if(preset)body.append(btn('不使用预设，跟随研究局面',()=>{preset=null;streetPreference=false;clearQuestion();const context=currentOptions();if(context.st.street){street=context.st.street;nodeID=context.sid??'oop';}open('drill');}));
  }
  function renderSessions(){
    body.append(e('h2','训练记录'));
    const row=e('div',null,'rw-p-row');
    row.append(wrap('街道',option([['all','所有街道'],...order.map(s=>[s,showStreet(s)])],sessionStreet,val=>{sessionStreet=val;render();},'训练记录街道')),
      btn(ratedOnly?'显示所有结果':'只看 EV 差 > 0.05 BB',()=>{ratedOnly=!ratedOnly;render();}),
      btn('导出 JSON',()=>{
        const a=e('a'),url=URL.createObjectURL(new Blob([JSON.stringify(sessions,null,2)],{type:'application/json'}));a.href=url;a.download='river-workbench-drills.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),500);
      }));
    const rows=sessions.filter(s=>(sessionStreet==='all'||s.street===sessionStreet)&&(!ratedOnly||s.loss>0.05));
    const runs=new Set(rows.map(r=>r.run)).size;
    body.append(row,e('p',`筛选后 ${runs} 轮 · ${rows.length} 个动作 · 最多显示最近 100 条。启发式 EV 差仅供参考。`,'rw-p-note'),
      dataTable(['训练时间','街道','手牌','牌面','节点','动作','参考频率','EV 差','模型'],rows.slice(0,100).map(r=>[new Date(r.at).toLocaleString(),showStreet(r.street),r.combo,r.board||'—',r.node,r.action,pct(r.frequency),ev(r.loss),r.model])));
  }
  function renderRange(){
    const {st,studyResult,sid}=currentOptions(), node=pickNode(studyResult,sid??'oop');
    body.append(e('h2','范围构建器'));
    if(!node){body.append(e('p','在策略研究选择并载入一个节点，就可在此提交自己估计的混合频率。','rw-p-note'));return;}
    const key=JSON.stringify([st.street,studyResult.cfg,node.id]);
    if(key!==rangeContext){edited=Object.create(null);rangeContext=key;}
    const cmp=rangeComparison(node.hands,edited);
    body.append(e('p',showStreet(st.street)+' / '+node.title+' / '+modelLabel(st.street)+
    '。先设定主动动作频率，再点击网格填入；只对已经填入的有效范围按组合到达权重比较。','rw-p-note'));
    const line=e('div',null,'rw-p-row');
    const input=e('input');input.type='number';input.min='0';input.max='100';input.step='1';input.value=String(paint);input.onchange=()=>{paint=Math.max(0,Math.min(100,getNum(input.value,50)));};
    line.append(wrap(node.actions[1]+'频率 (%)',input),btn('清除本轮填写',()=>{edited=Object.create(null);render();}),e('span',`${cmp.n}/${cmp.classes.size} 类 · 覆盖 ${pct(cmp.coverage)} · 加权绝对差 ${cmp.mean===null?'—':(cmp.mean*100).toFixed(2)+' 个百分点'}`,'rw-p-fact'));
    body.append(line);
    const rangeGrid=e('div',null,'rw-p-grid');
    for(const hand of grid){
      const g=cmp.classes.get(hand);
      const b=btn(hand,()=>{paint=Math.max(0,Math.min(100,getNum(input.value,50)));edited[hand]=paint/100;render();},g?.user!=null?'rw-edited':'');
      b.disabled=!g;if(g?.user!=null)b.style.background=`linear-gradient(90deg,#893f35 ${100*g.user}%,#355745 ${100*g.user}%)`;
      b.setAttribute('aria-label',hand+(g?.user!=null?' 已填 '+pct(g.user):''));rangeGrid.append(b);
    }
    body.append(rangeGrid,dataTable(['牌型','你的频率','参考频率','差异'],[...cmp.classes].filter(([,g])=>g.user!=null).sort((a,b)=>Math.abs(b[1].delta)-Math.abs(a[1].delta)).map(([h,g])=>[h,pct(g.user),pct(g.freq),(g.delta*100).toFixed(2)+' 个百分点'])));
  }
  function render(){
    sidebar.replaceChildren(e('span','PRACTICE / 训练','rw-p-kicker'));
    for(const [id,title] of Object.entries(activeMode)){const b=btn(title,()=>{error='';open(id);});b.setAttribute('aria-pressed',String(mode===id));sidebar.append(b);}
    body.replaceChildren(e('div','RIVER WORKBENCH / TRAINING','rw-p-kicker'));
    if(error){const warning=e('p',error,'rw-p-warning');warning.setAttribute('role','alert');body.append(warning);}
    if(mode==='drill')renderDrill();else if(mode==='presets')renderPresets();else if(mode==='sessions')renderSessions();else renderRange();
  }
  render();
  return {
    sync(){const c=currentOptions();if(!question&&!preset&&!busy&&!streetPreference&&c.st.street){street=c.st.street;nodeID=c.sid??'oop';}render();},
    fromStudy({start=false}={}){const c=currentOptions();preset=null;streetPreference=false;clearQuestion();if(c.st.street){street=c.st.street;nodeID=c.sid??'oop';}open('drill');if(start)return draw();},
    open,
  };
}
