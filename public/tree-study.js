import {cards,cardText,grid} from '/poker.js';

const base={board:'As Kd 7c 4h 2s',pot:20,stack:35,betSizes:'6.6,15',raiseSizes:'18,35',maxRaises:1,
  oop:'AKs, AKo, AQs, AJs, 77, 44, 22, QQ, JJ, QJs',
  ip:'AKs, AKo, AQo, ATs, 77, 44, KK, KQs, QQ, JTs, QJs',iterations:200};
export const matrixEVStyle=`.matrix .cell .rwt-cell-ev{inset:auto 0 2px;display:flex;pointer-events:none;opacity:1}
.matrix .cell .rwt-cell-ev span{flex:none;min-width:0;container-type:inline-size;text-align:center;overflow:hidden}
.matrix .cell .rwt-cell-ev b{display:none;font-size:clamp(7px,.75vw,11px);color:#fff;text-shadow:0 1px 2px #000;white-space:nowrap;font-weight:700}
@container (min-width: 17px){.matrix .cell .rwt-cell-ev b{display:block}}
.matrix .cell .rwt-cell-ev b{max-width:100%;text-overflow:ellipsis;overflow:hidden}
.matrix .cell .rwt-cell-ev-missing{inset:auto 2px 2px;color:#fff;opacity:1}`;
const css=`
.rwt-config,.rwt-pad{padding:9px}.rwt-inputs{display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:6px}
.rwt-toolbar,.rwt-crumbs,.rwt-actions{display:flex;gap:4px;align-items:center;flex-wrap:wrap}.rwt-toolbar{justify-content:space-between}
.rwt-crumbs{margin-bottom:5px}.rwt-crumbs button,.rwt-actions button{font-size:11px}.rwt-selected{border-color:var(--mint);color:var(--mint)}
.rwt-actions button{color:#fff;border-top:3px solid var(--rwt-color);text-align:left;background:#222b27}
.rwt-actions strong{display:block;font-size:13px}.rwt-budget{font:11px ui-monospace,monospace;color:var(--muted);margin:4px 0}
.rwt-locks{margin:7px 0;padding:6px 8px;background:#202823;border:1px solid var(--edge)}
.rwt-locks summary{cursor:pointer}.rwt-lock-grid{display:grid;grid-template-columns:1fr 1fr 2fr;gap:6px}
.rwt-card{background:#222a26;border:1px solid var(--edge);padding:5px;border-radius:4px;min-width:0}
.rwt-card small{display:block;overflow:hidden;text-overflow:ellipsis;font-size:10px;color:var(--muted)}
.rwt-solution{margin-top:8px}.rwt-scroll{max-height:480px;overflow:auto}.rwt-node-tab{margin:2px 0}
.rwt-empty{padding:18px 9px;color:var(--muted)}.rwt-legend{font-size:11px;margin:5px 0;color:var(--muted)}
.rwt-main .cell{aspect-ratio:1.29}${matrixEVStyle}.rwt-color{color:var(--rwt-color);font-weight:700}
@media(max-width:890px){.rwt-inputs{grid-template-columns:repeat(3,minmax(0,1fr))}}
@media(max-width:520px){.rwt-inputs,.rwt-lock-grid{grid-template-columns:repeat(2,minmax(0,1fr))}}
`;
const e=(type,text,cls)=>{const el=document.createElement(type);if(text!==undefined&&text!==null)el.textContent=text;if(cls)el.className=cls;return el;};
const flex=(cls,...children)=>{const box=e('div',null,cls);box.append(...children);return box;};
const btn=(name,click,cls)=>{const el=e('button',name,cls);el.type='button';el.onclick=click;return el;};
const pct=x=>Number.isFinite(x)?(100*x).toFixed(1)+'%':'—';
const bb=x=>Number.isFinite(x)?x.toFixed(3)+' BB':'—';
const asNumber=x=>Number.isFinite(x)?Number(x):null;
const money=x=>Number.isFinite(x)?String(Number(x.toFixed(4))):'—';
const role=x=>['OOP','IP'][x]??'终局';
const isPlaying=n=>n?.actor===0||n?.actor===1;
const actionColors=['#bd504c','#973d68','#8752a0','#b47438','#ab3d48','#8d536f'];
const actionName=a=>a.label??({fold:'弃牌',check:'过牌',call:'跟注'}[a.key]??((a.key.startsWith('raise')?'加注到 ':'下注 ')+money(a.amount)+' BB'));
const actionColor=(a,i)=>({fold:'#356794',check:'#328064',call:'#358e60'}[a.key]??actionColors[i%actionColors.length]);
function bar(values,palette){
  const row=e('div',null,'freq-bar');
  values.forEach((x,i)=>{const z=e('i');z.style.width=Math.max(0,(asNumber(x)??0)*100)+'%';z.style.background=palette[i];row.append(z);});
  return row;
}
export function mixGradient(probabilities,palette){
  if(!probabilities.length)return '';
  const positive=probabilities.map(v=>Math.max(0,Number(v)||0));
  const sum=positive.reduce((a,b)=>a+b,0);
  if(!sum)return '';
  let at=0;
  const stops=positive.flatMap((n,i)=>{if(!n)return [];const start=at;at+=n/sum*100;return [palette[i]+' '+start.toFixed(4)+'%',palette[i]+' '+Math.min(100,at).toFixed(4)+'%'];});
  return 'linear-gradient(90deg,'+stops.join(',')+')';
}
export function aggregateClasses(hands,actionCount){
  const groups=new Map();
  for(const h of hands){
    const c=groups.get(h.hand)??{reach:0,n:0,freq:new Float64Array(actionCount),ev:new Float64Array(actionCount),evReach:new Float64Array(actionCount),mixedValue:0,missingMixedValue:false,combos:[]};
    c.n++;c.combos.push(h);
    if(h.reach>0){
      c.reach+=h.reach;
      let mixed=0, mass=0;
      for(let i=0;i<actionCount;i++){
        const f=h.frequencies?.[i], v=h.ev?.[i];
        if(!Number.isFinite(f)||f<0)c.missingMixedValue=true;
        else {
          mass+=f;
          c.freq[i]+=h.reach*f;
          if(f>0){
            if(Number.isFinite(v))mixed+=f*v;
            else c.missingMixedValue=true;
          }
        }
        if(Number.isFinite(v)){c.ev[i]+=h.reach*v;c.evReach[i]+=h.reach;}
      }
      if(Math.abs(mass-1)>1e-6)c.missingMixedValue=true;
      c.mixedValue+=h.reach*mixed;
    }
    groups.set(h.hand,c);
  }
  return groups;
}
// The policy and EV must be multiplied inside each combo, before reach weighting.
export function matrixPolicyEV(group){
  if(!(group?.reach>0)||group.missingMixedValue)return null;
  const value=group.mixedValue/group.reach;
  return Number.isFinite(value)?value:null;
}
const matrixNumber=new Intl.NumberFormat('en-US',{useGrouping:false,maximumFractionDigits:2});
// Conditional on arriving with the class, then choosing the action as a
// counterfactual: weight finite action values by combo reach, not action use.
export function matrixActionEV(group,i){
  const weight=group?.evReach[i];
  if(!(weight>0))return null;
  const value=group.ev[i]/weight;
  return Number.isFinite(value)?value:null;
}
export function showMatrixActionEV(cell,label,group,actionLabels,frequencies){
  const mixed=matrixPolicyEV(group);
  const parts=actionLabels.map((action,i)=>({action,value:matrixActionEV(group,i)}));
  const details=parts.map(({action,value})=>action+' EV '+bb(value)).join(' / ');
  cell.title=(cell.title||label)+' · '+details+' · 策略 EV '+bb(mixed);
  cell.setAttribute('aria-label',label+'，'+details+'，策略 EV '+bb(mixed));
  if(!(group?.reach>0)){
    const missing=e('small','—','rwt-cell-ev-missing');
    missing.setAttribute('aria-hidden','true');cell.append(missing);return;
  }
  const row=e('small',null,'rwt-cell-ev');
  row.setAttribute('aria-hidden','true');
  const weights=frequencies.map(v=>Math.max(0,Number(v)||0));
  const sum=weights.reduce((a,b)=>a+b,0);
  for(const [i,{value}] of parts.entries()){
    if(!(sum>0&&weights[i]>0))continue;
    const segment=e('span');segment.style.width=weights[i]/sum*100+'%';
    segment.append(e('b',value===null?'—':matrixNumber.format(value)));
    row.append(segment);
  }
  cell.append(row);
}
export const matrixEVLegend='色带宽度：动作频率；色带内数字：各动作的到达权重平均 EV（BB）。窄色带与零频率动作的 EV 可见于格子提示；— 表示无可定义值。';
function table(headers,rows){
  if(!rows.length)return e('p','当前没有可显示的数据。','muted');
  const el=e('table',null,'data-table'), head=e('thead'), body=e('tbody');
  const row=(values,kind)=>{const tr=e('tr');for(const x of values){const cell=e(kind);if(x instanceof Node)cell.append(x);else cell.textContent=x??'—';tr.append(cell);}return tr;};
  head.append(row(headers,'th'));body.append(...rows.map(x=>row(x,'td')));el.append(head,body);return flex('rwt-scroll',el);
}
function cardRow(board){
  const suits={s:'♠',h:'♥',d:'♦',c:'♣'};
  let cs=[];try{cs=cards(board).map(cardText);}catch{}
  return flex('cards',...cs.map(c=>e('span',c[0]+suits[c[1]],'card'+('hd'.includes(c[1])?' red':''))));
}
const input=(label,key,value,kind='text')=>{
  const shell=e('label',label), f=e(kind==='textarea'?'textarea':'input');f.name=key;f.value=value;
  if(kind==='textarea')f.rows=2;else {f.type=kind;if(kind==='number')f.step='any';}
  shell.append(f);return shell;
};
function scalar(data,key,{low=0,high=100000,integer=false,allowZero=false}={}){
  const raw=String(data.get(key)??'').trim(), v=Number(raw);
  if(!raw||!Number.isFinite(v)||v<low||v>high||(!allowZero&&v===0)||(integer&&!Number.isInteger(v)))throw Error('请检查 '+key+' 的数值范围。');
  return v;
}
function list(str,allowEmpty=false,allowZero=false){
  const s=String(str??'').trim();if(!s&&allowEmpty)return [];
  if(!s)throw Error('请至少填一个尺寸。');
  const parts=s.split(/[ ,，;；\s]+/).map(x=>Number(x));
  if(parts.some(v=>!Number.isFinite(v)||(allowZero?v<0:v<=0)))throw Error('尺寸和频率必须是有效数字。');
  return parts;
}
function configOf(form){
  const data=new FormData(form);
  const board=cards(String(data.get('board'))).map(cardText);
  if(board.length!==5)throw Error('河牌树需要五张不重复的公共牌。');
  const rawSize=String(data.get('betSizes')), rawRaise=String(data.get('raiseSizes'));
  const cfg={board:board.join(' '),pot:scalar(data,'pot'),stack:scalar(data,'stack'),
    betSizes:list(rawSize),raiseSizes:list(rawRaise,true),maxRaises:scalar(data,'maxRaises',{low:0,high:3,integer:true,allowZero:true}),
    oop:String(data.get('oop')).trim(),ip:String(data.get('ip')).trim(),
    iterations:scalar(data,'iterations',{low:20,high:10000,integer:true}),locks:[]};
  if(!cfg.oop||!cfg.ip)throw Error('请给双方输入范围。');
  const node=String(data.get('lockNode')).trim(), comboInput=String(data.get('lockCombo')).trim(), lockMix=String(data.get('lockMix')).trim();
  if(node||comboInput||lockMix){
    if(!/^r(?:\.\d+)*$/.test(node)||!lockMix)throw Error('节点锁需要一个有效节点 ID（例如 r）和按动作顺序给出的频率。');
    const combo=cards(comboInput);
    if(combo.length!==2)throw Error('节点锁需要两张确定底牌，例如 AhKd。');
    const weights=list(lockMix,false,true), total=weights.reduce((a,b)=>a+b,0);
    if(Math.abs(total-100)>1e-7)throw Error('锁定频率用百分数，合计必须为 100。');
    cfg.locks.push({node,combo:combo.sort((a,b)=>a-b).map(cardText).join(''),frequencies:weights.map(x=>x/100)});
  }
  return cfg;
}
function decisionSummary(node,cfg){
  return flex('summary-strip',e('b',node.title??role(node.actor)),e('span',node.id),e('span','当前底池 '+money(cfg.pot+(node.invested??[]).reduce((a,b)=>a+b,0))+' BB'),
    e('span','到达 '+pct(node.reach)),e('span','OOP / IP 投入 '+(node.invested??[]).map(money).join(' / ')+' BB'));
}
export function mountTreeStudy(root,{api,getConfig,onPractice}={}){
  if(!document.querySelector('#rw-tree-style')){const tag=e('style',css);tag.id='rw-tree-style';document.head.append(tag);}
  const form=e('form',null,'panel rwt-config'), risk=e('p','双人无抽水、同起始有效筹码的有限河牌树。投入与加注到尺寸均为 BB；固定动作之后仍会自行重算其余策略。','muted');
  const fields=flex('rwt-inputs',input('五张公共牌','board',base.board),input('底池 BB','pot',base.pot,'number'),input('有效筹码 BB','stack',base.stack,'number'),
    input('开下注 BB','betSizes',base.betSizes),input('加注到 BB','raiseSizes',base.raiseSizes),input('最多加注次数','maxRaises',base.maxRaises,'number'));
  const size=input('CFR 迭代次数','iterations',base.iterations,'number');
  const lockBox=e('details',null,'rwt-locks');
  lockBox.append(e('summary','可选 · 单节点单组合锁定'),flex('rwt-lock-grid',input('节点 ID，例如 r.0','lockNode',''),input('具体底牌，例如 AhKd','lockCombo',''),
    input('动作百分比（合计 100）','lockMix','')),e('p','可先求解，然后在组合表点「锁定」带入节点及动作顺序，再改频率重算。锁定变化后，NashConv 仍按原来未加锁的同一棵树衡量。','muted'));
  const submit=e('button','求解河牌树','primary');submit.id='rwt-solve';
  const reset=btn('重置示例',()=>{seedForm(true);clear();});
  const importCfg=btn('带入当前 Study 局面',()=>{seedForm(false);clear();});
  form.append(flex('rwt-toolbar',e('strong','自定义多尺寸河牌树'),flex('rwt-toolbar',reset,importCfg)),
    fields,flex('range-fields',input('OOP 初始手牌范围','oop',base.oop,'textarea'),input('IP 初始手牌范围','ip',base.ip,'textarea')),
    size,lockBox,submit,risk);
  const status=e('p',null,'status');status.setAttribute('role','status');
  const rail=e('div',null,'panel rwt-pad rwt-solution'), main=e('div',null,'rwt-main study-grid rwt-solution');
  root.replaceChildren(form,status,rail,main);
  let sequence=0, solution=null, selected='r', tab='strategy', hand=null, search='', pulled=false, dirty=false;
  function note(s,bad=false){status.textContent=s;status.classList.toggle('bad',bad);}
  function seedForm(defaults){
    const existing=defaults?{}:getConfig?.()??{}, cfg={...base};
    for(const k of ['board','pot','stack','oop','ip'])if(existing[k]!==null&&existing[k]!==undefined&&existing[k]!=='')cfg[k]=existing[k];
    try{if(cards(cfg.board).length!==5)cfg.board=base.board;}catch{cfg.board=base.board;}
    if(cfg.oop==='*'&&cfg.ip==='*'){cfg.oop=base.oop;cfg.ip=base.ip;}
    if(!defaults&&Number(existing.bet)>0&&Number(existing.bet)<=Number(cfg.stack)){
      cfg.betSizes=[Math.min(Number(cfg.stack),Number(existing.bet)*0.5),Math.min(Number(cfg.stack),Number(existing.bet))].map(x=>Number(x.toFixed(4))).filter((x,i,a)=>x&&a.indexOf(x)===i).join(',')||base.betSizes;
      cfg.raiseSizes=[Math.min(Number(cfg.stack),Number(existing.bet)*2),Number(cfg.stack)].map(x=>Number(x.toFixed(4))).filter((x,i,a)=>x&&a.indexOf(x)===i).join(',');
    }
    for(const [k,v] of Object.entries(cfg))form.elements[k].value=v;
    for(const k of ['lockNode','lockCombo','lockMix'])form.elements[k].value='';
  }
  function clear(){
    ++sequence;solution=null;selected='r';hand=null;search='';dirty=false;submit.disabled=false;note('配置尺寸、范围和牌面，再求解。');render();
  }
  form.oninput=()=>{dirty=true;if(solution)note('配置已修改；当前仍显示上一次已求解结果。');};
  form.onsubmit=async ev=>{
    ev.preventDefault();const id=++sequence;
    try{
      const cfg=configOf(form);submit.disabled=true;dirty=false;note('本机计算对策中…');
      const data=await api('solve-tree',cfg);
      if(id!==sequence)return;
      if(!Array.isArray(data?.nodes)||!data.nodes.some(n=>n.id==='r'))throw Error('求解结果缺少根节点。');
      solution={...data,cfg:{...cfg,...data.cfg}};selected='r';hand=null;search='';
      note('求解完成 · '+data.nodes.length+' 个动作树节点 · '+(data.cacheHit?'SQLite 命中':'本地结果')+(dirty?' · 当前显示提交时的配置':''));
      render();
    }catch(err){if(id===sequence){note(err.message??'求解失败。',true);}}
    finally{if(id===sequence)submit.disabled=false;}
  };
  function select(id){
    if(!solution?.nodes.some(x=>x.id===id))return;
    selected=id;hand=null;search='';render();
  }
  function applyLock(node,h){
    form.elements.lockNode.value=node.id;form.elements.lockCombo.value=h.combo;
    const units=(h.frequencies??[]).map(x=>Math.round(x*100000));
    if(units.length){const top=units.indexOf(Math.max(...units));units[top]+=100000-units.reduce((a,b)=>a+b,0);}
    form.elements.lockMix.value=units.map(x=>(x/1000).toFixed(3)).join(', ');
    lockBox.open=true;lockBox.scrollIntoView({block:'nearest'});form.elements.lockMix.focus();
    dirty=true;note('已填入锁定字段；编辑百分比后再次求解。');
  }
  function render(){
    if(!solution){rail.replaceChildren(e('p','选择独立的本地河牌方案；尚未生成下注树。','rwt-empty'));main.replaceChildren();return;}
    const nodes=new Map(solution.nodes.map(x=>[x.id,x])), node=nodes.get(selected)??nodes.get('r');
    const parent=new Map();for(const n of solution.nodes)for(const a of n.actions??[])parent.set(a.child,{node:n.id,action:a});
    const path=[];for(let x=node.id;x!==undefined;){path.unshift({id:x,label:parent.has(x)?actionName(parent.get(x).action):'根节点'});x=parent.get(x)?.node;}
    const trail=flex('rwt-crumbs',...path.map(({id,label})=>btn(label,()=>select(id),id===node.id?'rwt-selected':'')));
    const actions=node.actions??[], palette=actions.map(actionColor);
    const links=flex('rwt-actions',...actions.map((a,i)=>{
      const b=btn('',()=>select(a.child));b.title='进入 '+a.child;b.style.setProperty('--rwt-color',palette[i]);
      b.append(e('strong',actionName(a)),e('span',pct(a.frequency)));return b;}));
    rail.replaceChildren(flex('rwt-toolbar',trail,cardRow(solution.cfg.board)),decisionSummary(node,solution.cfg),links);
    if(!isPlaying(node)){
      const label=node.terminal==='fold'?(node.winner==null?'弃牌终局':role(node.winner)+' 赢得底池'):'摊牌终局';
      main.replaceChildren(flex('panel rwt-pad',e('strong',label),e('p','终局没有可选动作。可用上方路径返回决策节点。','muted')));
      return;
    }
    const left=e('article',null,'panel'), right=e('aside',null,'panel');
    const tabs=flex('inline-tabs',...['strategy','strategy-ev','ranges','report'].map((id,i)=>{
      const b=btn(['策略','策略 + EV','范围','树报告'][i],()=>{tab=id;render();});b.setAttribute('aria-pressed',String(tab===id));return b;}));
    left.append(flex('panel-top',tabs,e('span','本地 CFR · 河牌','badge')));
    const hands=node.hands??[], grouped=aggregateClasses(hands,actions.length);
    if(tab==='report'){
      const report=e('div',null,'rwt-pad');
      report.append(flex('facts',e('span','OOP EV '+bb(solution.oopValue)),e('span','NashConv '+bb(solution.nashConv)),
        ...(solution.cfg.locks?.length?[e('span','锁定约束内 NashConv '+bb(solution.constrainedNashConv))]:[]),
        e('span','迭代 '+(solution.iterations??solution.cfg.iterations)),e('span','合法发牌 '+(solution.matchups??'—'))),
        table(['节点','位置','动作数','到达权重','动作频率'],solution.nodes.filter(isPlaying).map(n=>{
          return [btn(n.id,()=>select(n.id)),role(n.actor),n.actions.length,pct(n.reach),
            n.actions.map(a=>actionName(a)+' '+pct(a.frequency)).join(' / ')];})),
        e('p','NashConv 衡量这个有限树中双方单边最佳反应的改进量之和，不是任意尺寸扑克的可利用度。频率由当前范围和锁定设置决定。','muted'));
      left.append(report);
    }else {
      const matrix=e('div',null,'matrix');matrix.setAttribute('aria-label','多尺寸河牌手牌矩阵');
      const showEV=tab==='strategy-ev', names=actions.map(actionName);
      const max=Math.max(...[...grouped.values()].map(x=>x.reach),1e-12);
      for(const label of grid){
        const hit=grouped.get(label), x=btn(label,()=>{hand=hand===label?null:label;search='';render();},'cell'+(hit?.reach?'':' empty'));
        x.setAttribute('aria-pressed',String(hand===label));
        const f=hit?.reach?Array.from(hit.freq,a=>a/hit.reach):[];
        if(hit?.reach&&tab!=='ranges'){
          x.style.background=mixGradient(f,palette);
          x.title=label+' · '+names.map((name,i)=>name+' '+pct(f[i])).join(' / ');
        }else if(hit?.reach){
          const span=100*hit.reach/max;x.style.background='linear-gradient(90deg,#3f8d67 '+span+'%,#26382f '+span+'%)';x.title=label+' · 到达 '+pct(hit.reach);
        }
        if(showEV)showMatrixActionEV(x,label,hit,names,f);
        else if(hit?.reach)x.append(e('small',tab==='ranges'?hit.n:(f.length>1?Math.round(f.slice(1).reduce((a,b)=>a+b,0)*100):'')));
        matrix.append(x);
      }
      const legend=flex('rwt-legend',...actions.map((a,i)=>{const t=e('span',actionName(a)+'　','rwt-color');t.style.setProperty('--rwt-color',palette[i]);return t;}));
      left.append(flex('rwt-pad',legend,...(showEV?[e('p',matrixEVLegend,'rwt-legend')]:[]),matrix));
    }
    right.append(flex('panel-top',e('strong',hand?hand+' · 组合详情':'组合详情'),e('span','各动作 EV','badge')));
    const rows=hands.filter(x=>(!hand||x.hand===hand)&&(!search||x.combo.toLowerCase().includes(search)||x.hand.toLowerCase().includes(search)));
    const slice=rows.slice(0,100);
    const edit=e('input');edit.placeholder='筛选牌型 / 组合';edit.value=search;
    edit.oninput=()=>{search=edit.value.toLowerCase();render();const f=right.parentElement?.querySelector('input.rwt-search')??main.querySelector('input.rwt-search');f?.focus();f?.setSelectionRange(f.value.length,f.value.length);};
    edit.className='rwt-search';edit.setAttribute('aria-label','筛选多尺寸组合');
    right.append(flex('rwt-pad',flex('rwt-toolbar',edit,e('span',slice.length+' / '+rows.length+' 个组合','muted')),
      table(['组合','到达',...actions.map(actionName),'操作'],slice.map(h=>[h.combo,pct(h.reach),...h.frequencies.map((p,i)=>pct(p)+' / '+bb(h.ev?.[i])),
        btn(h.locked?'已锁定 · 编辑':'锁定',()=>applyLock(node,h))])),
      e('p','每个动作格显示频率 / 条件 EV。未到达组合不用于频率矩阵；显示“—”表示模型没有可定义的条件值。','muted')));
    if(onPractice&&node.reach>0)right.append(flex('rwt-pad',btn('练习当前节点',()=>onPractice({node,solution}))));
    main.replaceChildren(left,right);
  }
  seedForm(true);clear();
  return {open(){if(!pulled&&!solution&&!dirty){pulled=true;seedForm(false);}render();}};
}
