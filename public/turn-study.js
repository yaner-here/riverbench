import {cards,cardText,grid} from '/poker.js';
import {aggregateClasses,mixGradient} from '/tree-study.js';

const defaults={board:'As Kd 7c 4h',pot:12,stack:30,oop:'AhKh, QsJs, 7h7d',ip:'AdKc, QhJh, 4s4d',turnBets:'6',turnRaises:'',turnMaxRaises:0,riverBets:'8',riverRaises:'',riverMaxRaises:0,iterations:320};

const stylesheet=`
.rw-turn-form{padding:11px}.rw-turn-form h3,.rw-turn-rail h3{margin:4px 0}.rw-turn-fields{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:6px}.rw-turn-fields.three{grid-template-columns:repeat(3,minmax(0,1fr))}.rw-turn-top,.rw-turn-crumb,.rw-turn-actions{display:flex;align-items:center;flex-wrap:wrap;gap:5px}.rw-turn-top{justify-content:space-between}.rw-turn-actions button{border-top:3px solid var(--rw-turn-color);text-align:left;font-size:12px}.rw-turn-actions button small{display:block;color:var(--muted)}.rw-turn-crumb button{padding:3px 7px;font-size:11px}.rw-turn-rail{margin:8px 0;padding:8px}.rw-turn-body .panel{padding:7px}.rw-turn-status{min-height:1.2em;margin:5px 0}.rw-turn-picks{display:grid;grid-template-columns:repeat(13,minmax(0,1fr));gap:4px;margin:8px 0}.rw-turn-picks button{display:flex;flex-direction:column;align-items:center;justify-content:center;min-width:0;font-size:13px;padding:3px}.rw-turn-picks button small{font-size:10px;white-space:nowrap}.rw-turn-picks button.red{color:#f5ac9c}.rw-turn-picks button:disabled{opacity:.5}.rw-turn-empty{padding:12px;margin:8px 0}
@media(max-width:690px){.rw-turn-fields,.rw-turn-fields.three{grid-template-columns:repeat(2,minmax(0,1fr))}.rw-turn-picks{grid-template-columns:repeat(7,minmax(0,1fr))}}
`;
const tag=(name,text,cls)=>{const n=document.createElement(name);if(text!=null)n.textContent=text;if(cls)n.className=cls;return n;};
function div(cls,...children){const n=tag('div',null,cls);n.append(...children);return n;}
function button(text,callback,cls){const b=tag('button',text,cls);b.type='button';b.onclick=callback;return b;}
const factor=x=>Number.isFinite(x)?(100*x).toFixed(2)+'%':'—';
const chip=x=>Number.isFinite(x)?x.toFixed(3)+' BB':'—';
const street=s=>s==='river'?'河牌':'转牌';
const palette=['#ad514d','#914676','#824fa1','#8b613d','#ae4655','#605a80'];
const tint=(a,i)=>({check:'#368367',fold:'#365e84',call:'#318c61'}[a.key]??palette[i%palette.length]);
const suit={s:'♠',h:'♥',d:'♦',c:'♣'};
function cardDisplay(c){return c?.[1]&&suit[c[1]]?c[0]+suit[c[1]]:String(c??'');}
function cardrow(list){return div('cards',...list.map(c=>tag('span',cardDisplay(c),'card'+(/[hd]$/.test(c)?' red':''))));}
function formatAction(a){
  let label=a.label??a.key;
  if(typeof label!=='string')label=String(label);
  return label;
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
  if(xs.length>5||xs.some(x=>!Number.isFinite(x)||x<=0))throw Error('尺寸填写 0–5 个正数；空白表示不用该动作。');
  return xs;
}
function configOf(form){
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
function publicBoard(cfg,node){
  const raw=typeof cfg?.board==='string'?cfg.board:defaults.board;
  let board;try{board=cards(raw).map(cardText);}catch{board=[];}
  const r=typeof node?.river==='number'?cardText(node.river):node?.river;
  if(r&&!board.includes(r))board.push(r);
  return board;
}

export function mountTurnStudy(root,{api,getConfig}={}){
  if(!document.querySelector('#rw-turn-style')){
    const s=tag('style',stylesheet);s.id='rw-turn-style';document.head.append(s);
  }
  const form=tag('form',null,'panel rw-turn-form');
  const submit=tag('button','求解转牌 → 河牌','primary');submit.type='submit';
  const reset=button('使用小范围示例',()=>{
    for(const [k,v] of Object.entries(defaults))form.elements[k].value=v;
    setStatus('已填入 3 × 3 个明确底牌组合。可直接求解。');
  });
  const importBoard=button('带入当前研究牌面',()=>{
    try{
      const cfg=getConfig?.(), b=cards(cfg?.board??'');
      if(b.length<4)throw Error('当前研究牌面未到转牌；请手动输入或用小范围示例。');
      form.elements.board.value=b.slice(0,4).map(cardText).join(' ');
      setStatus('已带入前四张公共牌。双方范围和尺寸保持原样，以免工作量过大。');
    }catch(err){setStatus(err.message,true);}
  });
  const message=tag('p',null,'status rw-turn-status');message.setAttribute('role','status');
  const surface=tag('div');
  function setStatus(s,bad=false){message.textContent=s;message.classList.toggle('bad',bad);}
  form.append(div('rw-turn-top',div('',tag('p','STUDY / TWO-STREET CFR','eyebrow'),tag('h3','自定义转牌 → 河牌')),div('toolbar',importBoard,reset)),
    div('rw-turn-fields',input('四张公共牌','board'),input('起始底池 BB','pot',{number:true,min:0.001}),input('有效筹码 BB','stack',{number:true,min:0.001}),input('CFR 迭代','iterations',{number:true,min:20,max:10000})),
    div('range-fields',input('OOP 范围','oop',{rows:2}),input('IP 范围','ip',{rows:2})),
    div('rw-turn-fields three',input('转牌下注 BB','turnBets'),input('转牌加注到 BB','turnRaises'),input('转牌最多加注次数','turnMaxRaises',{number:true,max:3})),
    div('rw-turn-fields three',input('河牌下注 BB','riverBets'),input('河牌加注到 BB','riverRaises'),input('河牌最多加注次数','riverMaxRaises',{number:true,max:3})),
    tag('p','尺寸表示本街承诺总额。空白表示无候选尺寸，河牌深度随转牌动作变化。双人、无抽水、限制尺寸，使用真实牌堆机会节点。宽范围计算量很大，建议先用小范围示例。','muted'),
    submit,message);
  root.replaceChildren(form,surface);
  let ready=null, byId=new Map(), path=[], selected=null, token=0;
  form.onsubmit=async(ev)=>{
    ev.preventDefault();const request=++token;
    const old=ready;
    try{
      const cfg=configOf(form);
      submit.disabled=true;setStatus('本机联合求解中…');
      const out=await api('solve-turn',cfg);
      if(request!==token)return;
      if(!out?.nodes?.length||typeof out.root!=='string')throw Error('求解结果不完整。');
      const index=new Map(out.nodes.map(n=>[n.id,n]));
      if(!index.has(out.root))throw Error('未找到求解树根节点。');
      ready={...out,cfg:{...cfg,...out.cfg}};byId=index;path=[{id:ready.root,label:'转牌起点'}];selected=null;
      setStatus('已计算 '+ready.nodes.length+' 个公共节点 · '+(ready.matchups??'—')+' 个可相容底牌配对'+(ready.cacheHit?' · 命中本机缓存':'')+'。');
      render();
    }catch(err){
      if(request!==token)return;
      setStatus(err.message+(old?' 仍显示上一次成功求解结果。':''),true);
    }finally{if(request===token)submit.disabled=false;}
  };
  function visit(a,label=formatAction(a)){
    if(!byId.has(a.child)){setStatus('该分支没有返回节点。',true);return;}
    path.push({id:a.child,label});selected=null;render();
  }
  function matrix(n,colors){
    const table=div('matrix');table.setAttribute('aria-label',street(n.street)+'策略矩阵');
    const ag=aggregateClasses(n.hands??[],n.actions.length);
    for(const key of grid){
      const klass=ag.get(key), w=klass?.reach??0;
      const b=button(key,()=>{selected=selected===key?null:key;render();},'cell'+(w>0?'':' empty'));
      b.setAttribute('aria-pressed',String(selected===key));
      if(w>0)b.style.background=mixGradient(Array.from(klass.freq,x=>x/w),colors);
      b.title=w>0?key+' · '+klass.n+' 个组合':key+' · 无到达权重';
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
    left.append(tag('h3',street(n.street)+'策略矩阵'),tabs,matrix(n,colors));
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
      const b=button(cardDisplay(c),()=>visit(a,'发出 '+cardDisplay(c)),/[hd]$/.test(c)?'red':'');
      b.append(tag('small',factor(prob)));
      b.disabled=!possible;
      b.setAttribute('aria-label','发出 '+cardDisplay(c)+'，概率 '+factor(prob));
      shown.append(b);
    }
    pane.append(tag('h3','选择发出的河牌'),tag('p','公开候选 '+n.actions.length+' 张，当前路径下 '+legal+' 张可到达。概率已结合双方底牌阻断和本路径的策略权重；这不是对所有公开候选均匀抽牌。','muted'),shown);
    return pane;
  }
  function render(){
    if(!ready){surface.replaceChildren(tag('p','求解后可沿行动路径查看转牌策略、选择公开河牌并在同一棵树继续。','panel rw-turn-empty'));return;}
    const n=byId.get(path.at(-1)?.id);
    if(!n)return;
    const rail=tag('section',null,'panel rw-turn-rail');
    const nav=div('rw-turn-crumb',...path.map((p,i)=>{
      const k=button(p.label,()=>{path.splice(i+1);selected=null;render();});k.setAttribute('aria-current',i===path.length-1?'step':'false');return k;
    }));
    const legal=ready.legalRiversPerMatchup;
    rail.append(div('rw-turn-top',nav,div('toolbar',...(legal?[tag('span','固定双方底牌时河牌 '+(legal.min===legal.max?legal.min:legal.min+'–'+legal.max)+' 张','badge')]:[]),tag('span','根节点 NashConv '+chip(ready.nashConv),'badge'))),
      div('summary-strip',tag('b',n.title??street(n.street)),cardrow(publicBoard(ready.cfg,n)),tag('span','底池 '+chip(n.pot)),
        tag('span','剩余有效筹码 '+chip(n.stack)),tag('span','OOP / IP 已投入 '+(n.invested??[]).map(chip).join(' / '))));
    if(n.kind==='chance'||n.actions?.some(a=>a.key?.startsWith('deal:')))surface.replaceChildren(rail,chance(n));
    else if(n.kind==='terminal'||n.terminal)surface.replaceChildren(rail,tag('p',n.terminal==='fold'?'弃牌结算 · '+(n.winner===1?'IP':'OOP')+' 获胜。':'摊牌结算。该分支不再有下注动作。','panel rw-turn-empty'));
    else surface.replaceChildren(rail,decision(n));
  }
  render();
  return {open(){return root;}};
}
