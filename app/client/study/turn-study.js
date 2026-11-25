import {aggregateClasses,mixGradient,showMatrixActionEV,matrixEVLegend,matrixEVStyle} from './tree-study.ts';

const defaults={board:'As Kd 7c 4h',pot:12,stack:30,oop:'AhKh, QsJs, 7h7d',ip:'AdKc, QhJh, 4s4d',turnBets:'6',turnRaises:'',turnMaxRaises:0,riverBets:'8',riverRaises:'',riverMaxRaises:0,iterations:320};

const stylesheet=`
${matrixEVStyle}
.rw-turn-form{padding:11px}.rw-turn-form h3,.rw-turn-rail h3{margin:4px 0}.rw-turn-fields{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:6px}.rw-turn-fields.three{grid-template-columns:repeat(3,minmax(0,1fr))}.rw-turn-top,.rw-turn-crumb,.rw-turn-actions{display:flex;align-items:center;flex-wrap:wrap;gap:5px}.rw-turn-top{justify-content:space-between}.rw-turn-actions button{border-top:3px solid var(--rw-turn-color);text-align:left;font-size:12px}.rw-turn-actions button small{display:block;color:var(--muted)}.rw-turn-crumb button{padding:3px 7px;font-size:11px}.rw-turn-rail{margin:8px 0;padding:8px}.rw-turn-body .panel{padding:7px}.rw-turn-status{min-height:1.2em;margin:5px 0}.rw-turn-picks{display:grid;grid-template-columns:repeat(13,minmax(0,1fr));gap:4px;margin:8px 0}.rw-turn-picks button{display:flex;flex-direction:column;align-items:center;justify-content:center;min-width:0;font-size:13px;padding:3px}.rw-turn-picks button small{font-size:10px;white-space:nowrap}.rw-turn-picks button.red{color:#f5ac9c}.rw-turn-picks button:disabled{opacity:.5}.rw-turn-empty{padding:12px;margin:8px 0}.rw-turn-chance-report{margin:8px 0}.rw-turn-chance-report summary{min-height:44px;align-content:center;cursor:pointer}.rw-turn-chance-report table{width:100%}.rw-turn-draft{padding:6px 8px;border-inline-start:3px solid #ddad58;background:#372b1b;color:#ffe5ba;overflow-wrap:anywhere}
@media(max-width:690px){.rw-turn-fields,.rw-turn-fields.three{grid-template-columns:repeat(2,minmax(0,1fr))}.rw-turn-picks{grid-template-columns:repeat(7,minmax(0,1fr))}}
`;
const tag=(name,text,cls)=>{const n=document.createElement(name);if(text!=null)n.textContent=text;if(cls)n.className=cls;return n;};
function div(cls,...children){const n=tag('div',null,cls);n.append(...children);return n;}
function button(text,callback,cls){const b=tag('button',text,cls);b.type='button';b.onclick=callback;return b;}
const factor=x=>Number.isFinite(x)?(x>0&&x<0.0001?(100*x).toExponential(2):(100*x).toFixed(2))+'%':'—';
const chip=x=>Number.isFinite(x)?x.toFixed(3)+' BB':'—';
const street=s=>s==='river'?'河牌':'转牌';
const palette=['#ad514d','#914676','#824fa1','#8b613d','#ae4655','#605a80'];
const tint=(a,i)=>({check:'#368367',fold:'#365e84',call:'#318c61'}[a.key]??palette[i%palette.length]);
const suit={s:'♠',h:'♥',d:'♦',c:'♣'};
function cardDisplay(c){return c?.[1]&&suit[c[1]]?c[0]+suit[c[1]]:String(c??'');}
function cardrow(list){return div('cards',...list.map(c=>{const face=tag('span',cardDisplay(c),'card');face.setAttribute('data-suit',c[1]);return face;}));}
function formatAction(a){
  let label=a.label??a.key;
  if(typeof label!=='string')label=String(label);
  return label;
}
// Summarize only immediate river decisions under this one exact chance node.
export function summarizeRiverChance(chance,byId){
  const edges=chance.actions;
  const prob=x=>Number.isFinite(x)&&x>=0&&x<=1;
  if(chance.kind!=='chance'||chance.street!=='turn'||!(chance.reach>0)||!Number.isFinite(chance.reach)||
    !Array.isArray(edges)||!edges.length||edges.some(a=>!prob(a.frequency)||!(/^[2-9TJQKA][shdc]$/).test(a.card)||typeof a.child!=='string')||
    new Set(edges.map(a=>a.card)).size!==edges.length||new Set(edges.map(a=>a.child)).size!==edges.length||
    Math.abs(edges.reduce((sum,a)=>sum+a.frequency,0)-1)>1e-8)return null;
  let covered=0, coveredMass=0, blocked=0, missing=0, terminal=0;
  let signature, actor, actions;
  for(const edge of edges){
    const p=edge.frequency;
    if(p===0){blocked++;continue;}
    const child=byId.get(edge.child);
    if(!child||child.street!=='river'||child.river!==edge.card||
      !Number.isFinite(child.reach)||Math.abs(child.reach/chance.reach-p)>Math.max(1e-12,p*1e-8)||
      child.pot!==chance.pot||child.stack!==chance.stack){missing++;continue;}
    if(child.kind==='terminal'){terminal++;continue;}
    if(child.kind!=='decision'||![0,1].includes(child.actor)||!child.actions?.length||
      child.actions.some(a=>typeof a.key!=='string'||!prob(a.frequency))||
      Math.abs(child.actions.reduce((sum,a)=>sum+a.frequency,0)-1)>1e-8){missing++;continue;}
    const key=JSON.stringify([child.actor,child.actions.map(a=>[a.key,a.amount])]);
    if(signature!==undefined&&key!==signature)return null;
    if(signature===undefined){
      signature=key;actor=child.actor;
      actions=child.actions.map(a=>({label:formatAction(a),weighted:0,plain:0}));
    }
    for(const [i,action] of child.actions.entries()){
      actions[i].weighted+=p*action.frequency;
      actions[i].plain+=action.frequency;
    }
    covered++;coveredMass+=p;
  }
  return {actor,covered,coveredMass,blocked,missing,terminal,reachable:edges.length-blocked,
    actions:covered?actions.map(a=>({label:a.label,weighted:a.weighted/coveredMass,plain:a.plain/covered})):[]};
}
function num(form,k,min,max){
  const raw=String(form.get(k)??'').trim(), x=Number(raw);
  if(!raw||!Number.isFinite(x)||x<min||x>max)throw Error('请检查参数范围。');
  return x;
}
function sizes(form,k){
  const raw=String(form.get(k)??'').trim();
  if(!raw)return [];
  const xs=raw.split(/[\s,，;；]+/).map(Number);
  if(xs.length>4||xs.some(x=>!Number.isFinite(x)||x<=0))throw Error('尺寸填写 0–4 个正数；空白表示不用该动作。');
  return xs;
}
function configOf(form,{cards,cardText}){
  const f=new FormData(form), d=cards(String(f.get('board')));
  if(d.length!==4)throw Error('请输入四张不重复的转牌公共牌。');
  const oop=String(f.get('oop')).trim(),ip=String(f.get('ip')).trim();
  if(!oop||!ip)throw Error('请给双方设置范围。');
  const stack=num(f,'stack',0.001,1e5),pot=num(f,'pot',0.001,1e5),iterations=num(f,'iterations',20,10000);
  if(!Number.isInteger(iterations))throw Error('迭代次数必须为整数。');
  const cfg={board:d.map(cardText).join(' '),pot,stack,oop,ip,iterations};
  for(const s of ['turn','river']){
    for(const suffix of ['Bets','Raises']){
      const list=sizes(f,s+suffix);
      if(list.some(z=>z>stack))throw Error('尺寸不得超过起始有效筹码。');
      cfg[s+suffix]=list;
    }
    const k=s+'MaxRaises',r=num(f,k,0,3);
    if(!Number.isInteger(r))throw Error('加注上限须为 0–3 的整数。');
    cfg[k]=r;
  }
  return cfg;
}
function input(label,k,options={}){
  const {number,min,max,rows}=options, shell=tag('label',label),field=tag(rows?'textarea':'input');
  field.name=k;field.value=defaults[k];
  if(rows)field.rows=rows;
  if(number){field.type='number';field.step='any';field.min=min??0;if(max!=null)field.max=max;}
  shell.append(field);return shell;
}
function tbody(headers,rows){
  const wrapper=tag('div',null,'scroll'),t=tag('table',null,'data-table'),thead=tag('thead'),body=tag('tbody');
  const row=(r,cell)=>{const tr=tag('tr');for(const value of r)tr.append(tag(cell,value??'—'));return tr;};
  thead.append(row(headers,'th'));for(const r of rows)body.append(row(r,'td'));
  t.append(thead,body);wrapper.append(t);return wrapper;
}
function publicBoard(cfg,node,{cards,cardText}){
  const raw=typeof cfg?.board==='string'?cfg.board:defaults.board;
  let board;try{board=cards(raw).map(cardText);}catch{board=[];}
  const r=typeof node?.river==='number'?cardText(node.river):node?.river;
  if(r&&!board.includes(r))board.push(r);
  return board;
}

export function mountTurnStudy(root,{api,getConfig,onPractice,onPracticeDecision,captureOrigin,poker,sampledSessionPosterior}){
  const {cards,cardText,grid}=poker;
  if(!document.querySelector('#rw-turn-style')){
    const s=tag('style',stylesheet);s.id='rw-turn-style';document.head.append(s);
  }
  const form=tag('form',null,'panel rw-turn-form');
  const submit=tag('button','求解转牌 → 河牌','primary');submit.type='submit';
  const reset=button('使用小范围示例',()=>{
    for(const [k,v] of Object.entries(defaults))form.elements[k].value=v;
    invalidate();setStatus('已填入 3 × 3 个明确底牌组合。可直接求解。');
  });
  const importBoard=button('带入当前研究牌面',()=>{
    try{
      const cfg=getConfig?.(), b=cards(cfg?.board??'');
      if(b.length<4)throw Error('当前研究牌面未到转牌；请手动输入或用小范围示例。');
      form.elements.board.value=b.slice(0,4).map(cardText).join(' ');
      invalidate();setStatus('已带入前四张公共牌。双方范围和尺寸保持原样，以免工作量过大。');
    }catch(err){setStatus(err.message,true);}
  });
  const message=tag('p',null,'status rw-turn-status');message.setAttribute('role','status');
  const draftNotice=tag('p',null,'rw-turn-draft');draftNotice.setAttribute('role','status');draftNotice.hidden=true;
  const surface=tag('div');
  function showDraft(){
    draftNotice.hidden=!ready||!dirty;
    const text=draftNotice.hidden?'':'设置尚未应用。下方仍显示上一次求解（起始底池 '+chip(ready.cfg.pot)+' · 有效筹码 '+chip(ready.cfg.stack)+'）；重新求解后才能启动训练。';
    if(draftNotice.textContent!==text)draftNotice.textContent=text;
  }
  function setStatus(s,bad=false){message.textContent=s;message.classList.toggle('bad',bad);}
  form.append(div('rw-turn-top',div('',tag('p','STUDY / TWO-STREET CFR','eyebrow'),tag('h3','自定义转牌 → 河牌')),div('toolbar',importBoard,reset)),
    div('rw-turn-fields',input('四张公共牌','board'),input('起始底池 BB','pot',{number:true,min:0.001}),input('有效筹码 BB','stack',{number:true,min:0.001}),input('CFR 迭代','iterations',{number:true,min:20,max:10000})),
    div('range-fields',input('OOP 范围','oop',{rows:2}),input('IP 范围','ip',{rows:2})),
    div('rw-turn-fields three',input('转牌下注 BB','turnBets'),input('转牌加注到 BB','turnRaises'),input('转牌最多加注次数','turnMaxRaises',{number:true,max:3})),
    div('rw-turn-fields three',input('河牌下注 BB','riverBets'),input('河牌加注到 BB','riverRaises'),input('河牌最多加注次数','riverMaxRaises',{number:true,max:3})),
    tag('p','尺寸表示本街承诺总额。空白表示无候选尺寸，河牌深度随转牌动作变化。双人、无抽水、限制尺寸，使用真实牌堆机会节点。宽范围计算量很大，建议先用小范围示例。','muted'),
    submit,message,draftNotice);
  root.replaceChildren(form,surface);
  let ready=null, byId=new Map(), path=[], selected=null, token=0, revision=0, dirty=true, postVisible=false, hero=0, showEV=false;
  const fieldKeys=Object.keys(defaults);
  const formValues=()=>fieldKeys.map(key=>String(form.elements[key].value));
  let appliedFields=formValues();
  let pinnedPair=null;
  function restoreBlocker(){
    if(submit.disabled)return 'Study 正在计算转河联合局面。请等计算完成后再回到原节点。';
    if(formValues().some((value,i)=>value!==appliedFields[i]))
      return 'Study 有未应用的转河联合参数。请先回到「自定义 · 转河联合求解」处理草稿，再重试；当前草稿没有被覆盖。';
    return null;
  }
  function invalidate(){
    ++token;++revision;dirty=true;submit.disabled=false;
    setStatus('设置已更改，可提交新的联合求解。');render();
  }
  form.oninput=invalidate;
  function applySolution(out,targetId=out.root){
    const index=new Map(out.nodes.map(n=>[n.id,n]));
    const rootNode={id:out.root,label:'转牌起点'};
    const trail=[rootNode];
    for(const k of targetId.split('.').slice(1)){
      const source=index.get(trail.at(-1).id), a=source?.actions?.[Number(k)];
      if(a?.child!==source?.id+'.'+k||!index.has(a.child))return false;
      trail.push({id:a.child,label:source.kind==='chance'?'发出 '+cardDisplay(a.card):formatAction(a)});
    }
    if(!index.has(out.root)||trail.at(-1).id!==targetId)return false;
    ready=out;byId=index;path=trail;selected=null;pinnedPair=null;dirty=false;++revision;
    return true;
  }
  form.onsubmit=async(ev)=>{
    ev.preventDefault();const request=++token;++revision;dirty=true;render();
    const old=ready;
    try{
      const cfg=configOf(form,poker);
      submit.disabled=true;setStatus('本机联合求解中…');
      const out=await api('solve-turn',cfg);
      if(request!==token)return;
      if(!out?.nodes?.length||typeof out.root!=='string')throw Error('求解结果不完整。');
      if(!applySolution(out))throw Error('未找到求解树根节点。');
      appliedFields=formValues();
      setStatus('已计算 '+ready.nodes.length+' 个公共节点 · '+(ready.matchups??'—')+' 个可相容底牌配对'+(ready.cacheHit?' · 命中本机缓存':'')+'。');
      render();
    }catch(err){
      if(request!==token)return;
      setStatus(err.message+(old?' 仍显示上一次成功求解结果。':''),true);
    }finally{if(request===token)submit.disabled=false;}
  };
  function visit(a,label=formatAction(a)){
    if(!byId.has(a.child)){setStatus('该分支没有返回节点。',true);return;}
    path.push({id:a.child,label});++revision;selected=null;render();
  }
  function matrix(n,colors){
    const table=div('matrix');table.setAttribute('aria-label',street(n.street)+'策略矩阵');
    const ag=aggregateClasses(n.hands??[],n.actions.length), names=n.actions.map(formatAction);
    for(const key of grid){
      const klass=ag.get(key), w=klass?.reach??0;
      const b=button(key,()=>{selected=selected===key?null:key;render();},'cell'+(w>0?'':' empty'));
      b.setAttribute('aria-pressed',String(selected===key));
      const f=w>0?Array.from(klass.freq,x=>x/w):[];
      if(w>0)b.style.background=mixGradient(f,colors);
      b.title=w>0?key+' · '+names.map((name,i)=>name+' '+factor(f[i])).join(' / '):key+' · 无到达权重';
      if(showEV)showMatrixActionEV(b,key,klass,names,f);
      table.append(b);
    }
    return table;
  }
  function decision(n){
    const colors=n.actions.map(tint);
    const tabs=div('rw-turn-actions',...n.actions.map((a,i)=>{
      const b=button(formatAction(a),()=>visit(a));b.style.setProperty('--rw-turn-color',colors[i]);b.append(tag('small','动作频率 '+factor(a.frequency)));return b;
    }));
    const key=selected, rows=(n.hands??[]).filter(h=>!key||h.hand===key)
      .slice().sort((a,b)=>b.reach-a.reach);
    const left=tag('article',null,'panel'),right=tag('aside',null,'panel');
    const modes=div('inline-tabs',...[false,true].map(ev=>{
      const b=button(ev?'策略 + EV':'策略',()=>{showEV=ev;render();});
      b.setAttribute('aria-pressed',String(showEV===ev));return b;
    }));
    left.append(tag('h3',street(n.street)+'策略矩阵'),modes,tabs,...(showEV?[tag('p',matrixEVLegend,'rwt-legend')]:[]),matrix(n,colors));
    right.append(tag('h3',key?key+' 的具体组合':'具体组合'),tag('p','动作单元格：策略频率 / 条件 EV。到达权重是从本次求解根节点计算。','muted'),
      rows.length?tbody(['组合','到达',...n.actions.map(formatAction)],rows.slice(0,120).map(h=>[h.combo,factor(h.reach),...n.actions.map((_,i)=>factor(h.frequencies?.[i])+' / '+chip(h.ev?.[i]))])):tag('p','此节点或选中牌型没有可显示组合。','muted'));
    if(rows.length>120)right.append(tag('p','显示到达权重最高的 120 个组合；可在矩阵中选牌型。','muted'));
    return div('study-grid rw-turn-body',left,right);
  }
  function chance(n){
    const pane=tag('article',null,'panel rw-turn-empty');
    const shown=div('rw-turn-picks');
    let legal=0;
    for(const a of n.actions){
      const c=typeof a.card==='number'?cardText(a.card):String(a.card??a.key?.split(':')?.[1]??'');
      const prob=a.frequency, possible=Number.isFinite(prob)&&prob>0;
      if(possible)legal++;
      const b=button(cardDisplay(c),()=>visit(a,'发出 '+cardDisplay(c)),'suit-option');
      if(/^[shdc]$/.test(c[1]))b.setAttribute('data-suit',c[1]);
      b.append(tag('small',factor(prob)));
      b.disabled=!possible;
      b.setAttribute('aria-label','发出 '+cardDisplay(c)+'，概率 '+factor(prob));
      shown.append(b);
    }
    const summary=tag('details',null,'rw-turn-chance-report');
    summary.append(tag('summary','按发牌概率汇总河牌首个决策'));
    const report=summarizeRiverChance(n,byId);
    if(!report)summary.append(tag('p','无法核对完整的发牌概率或同一河牌动作集合，不计算加权。','muted'));
    else{
      summary.append(tag('p','已应用的转牌路径 · '+report.covered+' / '+report.reachable+' 张可到达牌面有可比较决策 · 发牌概率覆盖 '+factor(report.coveredMass)
        +' · 零概率 '+report.blocked+' 张 · 缺少可靠决策 '+report.missing+' 张 · 直接结算 '+report.terminal+' 张。','muted'));
      if(report.covered){
        summary.append(tag('p',(report.actor===0?'OOP':'IP')+' 的河牌首个决策。分母只包含有可比较决策的发牌概率，不把缺失或结算当作零频率。','muted'),
          tbody(['动作','发牌概率加权','可比较牌面等权'],report.actions.map(a=>[a.label,factor(a.weighted),factor(a.plain)])));
      }else summary.append(tag('p','本路径没有可比较的河牌决策。','muted'));
    }
    pane.append(tag('h3','选择发出的河牌'),tag('p','公开候选 '+n.actions.length+' 张，当前路径下 '+legal+' 张可到达。概率已结合双方底牌阻断和本路径的策略权重；这不是对所有公开候选均匀抽牌。','muted'),summary,shown);
    return pane;
  }
  function render(){
    showDraft();
    if(!ready){surface.replaceChildren(tag('p','求解后可沿行动路径查看转牌策略、选择公开河牌并在同一棵树继续。','panel rw-turn-empty'));return;}
    const n=byId.get(path.at(-1)?.id);
    if(!n)return;
    const rail=tag('section',null,'panel rw-turn-rail');
    const nav=div('rw-turn-crumb',...path.map((p,i)=>{
      const k=button(p.label,()=>{path.splice(i+1);++revision;selected=null;render();});k.setAttribute('aria-current',i===path.length-1?'step':'false');return k;
    }));
    const legal=ready.legalRiversPerMatchup;
    rail.append(div('rw-turn-top',nav,div('toolbar',...(legal?[tag('span','固定双方底牌时河牌 '+(legal.min===legal.max?legal.min:legal.min+'–'+legal.max)+' 张','badge')]:[]),tag('span','根节点 NashConv '+chip(ready.nashConv),'badge'))),
      div('summary-strip',tag('b',n.title??street(n.street)),cardrow(publicBoard(ready.cfg,n,poker)),tag('span','底池 '+chip(n.pot)),
        tag('span','剩余有效筹码 '+chip(n.stack)),tag('span','OOP / IP 已投入 '+(n.invested??[]).map(chip).join(' / '))));
    const toggle=button(postVisible?'收起联合范围':'联合范围与概率追踪',()=>{postVisible=!postVisible;render();});
    toggle.setAttribute('aria-expanded',String(postVisible));
    const toolbar=div('toolbar',toggle);
    const origin=!dirty&&onPracticeDecision?captureOrigin?.(n,ready):null;
    if(origin){
      const active=ready, rev=revision;
      toolbar.append(button('练习当前联合节点',()=>{
        if(!dirty&&active===ready&&revision===rev)onPracticeDecision({node:n,solution:active,origin});
      },'primary'));
    }
    if(!dirty&&onPractice&&n.kind!=='terminal'&&n.reach>0){
      const role=tag('select');role.setAttribute('aria-label','连贯训练位置');
      for(const [i,txt] of [[0,'练习 OOP'],[1,'练习 IP']]){
        const o=tag('option',txt);o.value=i;o.selected=i===hero;role.append(o);
      }
      role.onchange=()=>hero=Number(role.value);
      const start=button('从此处开始连贯训练',async()=>{
        start.disabled=true;const active=ready, id=n.id, seat=hero, rev=revision;
        const stillCurrent=()=>!dirty&&ready===active&&revision===rev&&path.at(-1)?.id===id;
        try{
          const drawPosterior=async()=>{
            const post=await api('turn-posterior',{config:active.cfg,nodeId:id,sample:Math.random(),limit:0});
            return sampledSessionPosterior(id,post);
          };
          const posterior=await drawPosterior();
          if(!stillCurrent())return;
          await onPractice({solution:active,posterior,drawPosterior,hero:seat,nodeId:id});
        }catch(err){if(stillCurrent())setStatus(err.message,true);}finally{start.disabled=false;}
      },'primary');
      toolbar.append(role,start);
    }
    rail.append(toolbar);
    if(n.kind==='chance'||n.actions?.some(a=>a.key?.startsWith('deal:')))surface.replaceChildren(rail,chance(n));
    else if(n.kind==='terminal'||n.terminal)surface.replaceChildren(rail,tag('p',n.terminal==='fold'?'弃牌结算 · '+(n.winner===1?'IP':'OOP')+' 获胜。':'摊牌结算。该分支不再有下注动作。','panel rw-turn-empty'));
    else surface.replaceChildren(rail,decision(n));
    if(postVisible)surface.append(posteriorPanel(n));
  }
  function posteriorPanel(n){
    const panel=tag('article',null,'panel rw-turn-empty');
    const controls=tag('form');controls.className='toolbar';
    const searchOOP=tag('input'),searchIP=tag('input');
    searchOOP.placeholder='如 AsKd';searchIP.placeholder='如 7h7d';searchOOP.setAttribute('aria-label','筛选 OOP 组合');searchIP.setAttribute('aria-label','筛选 IP 组合');
    const apply=tag('button','应用组合筛选');apply.type='submit';
    const trace=button('查看指定配对',()=>pin({oop:searchOOP.value.trim(),ip:searchIP.value.trim()}));
    const clear=button('取消固定配对',()=>{
      pinnedPair=null;++pairEpoch;traced.replaceChildren();syncPin();trace.focus();
    });
    const pinStatus=tag('p',null,'muted');pinStatus.setAttribute('role','status');
    controls.append(searchOOP,searchIP,apply,trace,clear);
    const display=tag('div'), traced=tag('div');
    function syncPin(){
      clear.hidden=!pinnedPair;
      pinStatus.textContent=pinnedPair?'已固定 '+pinnedPair.oop+' × '+pinnedPair.ip+'；沿当前求解的行动和已发公共牌更新。':'';
    }
    function pin(pair){
      try{
        const exact=raw=>{const d=cards(raw);if(!/^[2-9TJQKA][shdc]\s*[2-9TJQKA][shdc]$/i.test(raw)||d.length!==2)throw Error('双方各填两张确切底牌，例如 AhKh 和 QhJh。');return d.map(cardText).join('');};
        pinnedPair={oop:exact(pair.oop),ip:exact(pair.ip)};
        syncPin();return fetchRows(pinnedPair);
      }catch(err){pinStatus.textContent=err.message;}
    }
    panel.append(tag('h3','行动线下的双方联合范围'),tag('p','配对后验 = 相容发牌先验 × 双方动作概率 × 合法公共牌概率，再对仍在路径上的所有配对归一化。筛选仅影响显示，不改变分母。','muted'),controls,pinStatus,traced,display);
    const active=ready;
    let listEpoch=0,pairEpoch=0;
    async function fetchRows(pair){
      const my=pair?++pairEpoch:++listEpoch, target=pair?traced:display;
      const current=()=>my===(pair?pairEpoch:listEpoch)&&ready===active&&path.at(-1)?.id===n.id;
      target.replaceChildren(tag('p','正在计算概率追踪…','muted'));
      try{
        const payload={config:active.cfg,nodeId:n.id,limit:32,
          ...(pair?{pair,limit:0}:{...(searchOOP.value.trim()?{oop:searchOOP.value.trim()}:{}),...(searchIP.value.trim()?{ip:searchIP.value.trim()}:{})})};
        const data=await api('turn-posterior',payload);
        if(!current())return;
        if(pair){
          const t=data.traced,steps=t?.steps??[], explain={'blocked-card':'河牌被任一方底牌阻断','zero-action':'此组合不会选择该动作','unavailable-off-path-policy':'零质量后缺少决策'};
          traced.replaceChildren(tag('h4',(t?.oop??pair.oop)+' × '+(t?.ip??pair.ip)+' · 发牌与行动因子'),
            t?.compatible===false?tag('p','该配对不在相容发牌先验中，可能因底牌冲突、公共牌阻断或不在输入范围中。','muted'):
            steps.length?tbody(['公共节点','动作','该配对的概率因子','先验×路径','说明'],steps.map(x=>[x.nodeId,x.label??x.key,factor(x.factor),factor(x.priorWeightedReach),explain[x.reason]??'—'])):tag('p','此处为求解根节点，尚未经过行动或公开发牌。','muted'));
          return;
        }
        const totals=div('facts',tag('span','总到达 '+factor(data.reach)),tag('span','正后验配对 '+data.pairsTotal),tag('span','筛选匹配 '+(data.matchingPairs??data.rows.length)));
        const steps=data.path??[];
        display.replaceChildren(totals);
        if(steps.length)display.append(tbody(['节点','动作','条件概率','动作后到达'],steps.map(x=>[x.nodeId,x.label??x.key,factor(x.conditional),factor(x.toReach)])));
        if(data.zeroReach)display.append(tag('p','这条线在整个策略和发牌分布下概率为零，没有可归一化的后验。','muted'));
        else if(!data.rows.length)display.append(tag('p','筛选条件下没有正后验配对。','muted'));
        else {
          const headers=['OOP','IP','发牌先验','联合后验','边缘概率乘积','OOP 路径','IP 路径','公开牌路径','细节'];
          const rows=data.rows.map(p=>[p.oop,p.ip,factor(p.prior),factor(p.posterior),factor(p.marginalProduct),factor(p.actionOOP),factor(p.actionIP),factor(p.chance),'']);
          const matches=tbody(headers,rows);
          data.rows.forEach((p,i)=>matches.querySelectorAll('tbody tr')[i]?.lastElementChild?.append(button('查看因子',()=>pin({oop:p.oop,ip:p.ip}))));
          display.append(matches);
          const marginal=(title,x)=>div('',tag('strong',title),tbody(['组合','概率'],x.slice(0,24).map(m=>[m.combo,factor(m.probability)])));
          display.append(div('range-fields',marginal('OOP 边缘',data.marginals.oop),marginal('IP 边缘',data.marginals.ip)));
        }
      }catch(err){if(current())target.replaceChildren(tag('p',err.message,'note'));}
    }
    controls.onsubmit=ev=>{ev.preventDefault();fetchRows();};
    fetchRows();syncPin();if(pinnedPair)fetchRows(pinnedPair);
    return panel;
  }
  render();
  return {
    open(){return root;},revision(){return revision;},restoreBlocker,
    restore(solution,nodeId){
      if(restoreBlocker()||!applySolution(solution,nodeId))return false;
      ++token;submit.disabled=false;
      for(const key of fieldKeys){
        const value=solution.cfg[key];
        form.elements[key].value=Array.isArray(value)?value.join(','):String(value);
      }
      appliedFields=formValues();
      postVisible=false;
      setStatus('已恢复当时求解的联合节点 · '+nodeId);
      render();
      return true;
    },
  };
}
