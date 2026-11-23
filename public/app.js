import {grid,parseRange,cards,cardText,handClass} from '/poker.js';
import {parseHistory} from '/history.js';
const $=s=>document.querySelector(s), $$=s=>[...document.querySelectorAll(s)];
const ele=(tag,val,klass)=>{const el=document.createElement(tag);if(val!=null)el.textContent=val;if(klass)el.className=klass;return el;};
const replace=(s,...els)=>$(s).replaceChildren(...els), status=(s,bad=false)=>{$('#status').textContent=s;$('#status').classList.toggle('bad',bad);};
const pct=(p)=>p==null?'—':(p*100).toFixed(1)+'%', bb=(x)=>x.toFixed(3)+' BB';
const options=(el,data)=>el.replaceChildren(...data.map(([id,title])=>{const o=ele('option',title);o.value=id;return o;}));
function read(key){try{const x=JSON.parse(localStorage.getItem(key));return Array.isArray(x)?x:[];}catch{return [];}}
function write(key,arr){try{localStorage.setItem(key,JSON.stringify(arr));}catch{status('浏览器存储不可用，本次记录只保留在当前页面。',true);}}
let solution=null, chosen=null, question=null, results=read('rw-v1-reports'), attempts=read('rw-v1-attempts');
const defaults=Object.fromEntries(new FormData($('#solver')));
const nodeTitles=[['oop','OOP 首次行动'],['ipAfterCheck','IP 面对过牌'],['ipFacingBet','IP 面对下注'],['oopFacingBet','OOP 过牌后面对下注']];
for(const id of ['#nodes','#reportNode','#trainNode'])options($(id),nodeTitles);
function tabs(tab){
  $$('[data-tab]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.tab===tab)));
  $$('[data-view]').forEach(p=>p.hidden=p.dataset.view!==tab);
}
$$('[data-tab]').forEach(b=>b.onclick=()=>tabs(b.dataset.tab));
function showCards(list){
  const div=ele('div',null,'board');
  for(const c of list){
    const suit=c[1], label=c[0]+({s:'♠',h:'♥',d:'♦',c:'♣'}[suit]??suit);
    div.append(ele('span',label,'card'+('hd'.includes(suit)?' red':'')));
  }
  return div;
}
function table(headers,rows){
  if(!rows.length)return ele('p','没有可显示的记录。','hint');
  const box=ele('div',null,'scroll'), t=ele('table'), head=ele('thead'), body=ele('tbody');
  function line(cols,tag){const row=ele('tr');cols.forEach(x=>row.append(ele(tag,x)));return row;}
  head.append(line(headers,'th'));rows.forEach(r=>body.append(line(r,'td')));t.append(head,body);box.append(t);return box;
}
async function api(route,params){
  const res=await fetch('/api/'+route,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(params)});
  const data=await res.json();if(!res.ok)throw Error(data.error||'请求未完成。');return data;
}
function selectedNode(id='#nodes'){return solution?.nodes.find(n=>n.id===$(id).value);}
function matrix(){
  const node=selectedNode(), groups=new Map(), paint=$('#paintTarget').value, form=$('#solver').elements;
  const painted=new Set();
  if(paint!=='none'){
    try{for(const h of parseRange(form[paint].value))painted.add(handClass(h.a,h.b));}catch{}
  }
  for(const h of node?.hands??[]){const cell=groups.get(h.hand)??{reach:0,chosen:0,list:[]};cell.reach+=h.reach;cell.chosen+=h.reach*h.p;cell.list.push(h);groups.set(h.hand,cell);}
  $('#passive').textContent=node?.actions[0]??'过牌';
  $('#active').textContent=node?.actions[1]??'下注';
  replace('#matrix',...grid.map(hand=>{
    const bucket=groups.get(hand), f=bucket?.reach?bucket.chosen/bucket.reach:null;
    const btn=ele('button',hand,'cell'+(f==null?' empty':''));
    btn.type='button';btn.dataset.paint=String(painted.has(hand));
    btn.setAttribute('aria-pressed',String(chosen===hand));
    btn.setAttribute('aria-label',hand+(f==null?'，无有效结果':'，'+node.actions[1]+' '+pct(f)));
    if(f!=null){const stop=(1-f)*100;btn.style.background=`linear-gradient(90deg,#365943 ${stop}%,#a95842 ${stop}%)`;}
    btn.onclick=()=>{
      if(paint!=='none'){
        const weight=$('#paintWeight').valueAsNumber;
        if(!Number.isFinite(weight)||weight<0||weight>1)return status('绘制权重必须介于 0 和 1。',true);
        form[paint].value=(form[paint].value.trim()?form[paint].value.trim()+', ':'')+hand+':'+weight;
        status('已修改范围，重新求解后更新策略。');
      }
      chosen=hand;matrix();
    };
    return btn;
  }));
  if(!node){replace('#comboDetail',ele('p','先求解一个局面，然后点击矩阵中的牌型。','hint'));return;}
  const stats=[node.actions[1]+' '+pct(node.frequency),'有效发牌 '+solution.matchups.toLocaleString(),'NashConv '+bb(solution.nashConv),solution.cacheHit?'来自本机缓存':'本次新算'];
  replace('#studyStats',...stats.map(x=>ele('span',x)));
  const bucket=groups.get(chosen);
  replace('#comboDetail',chosen?ele('strong',chosen+' 组合明细'):ele('p','点选一种牌型查看每个具体组合。','hint'),...(chosen?[table(['组合',node.actions[1]+' 频率',node.actions[0]+' EV',node.actions[1]+' EV'],(bucket?.list??[]).map(h=>[h.combo,pct(h.p),bb(h.ev[0]),bb(h.ev[1])]))]:[]),
  ...(solution.cfg.lock?[ele('p','节点锁适用于该节点所有组合。NashConv 对未施加锁的原始游戏计算，不是受限问题的误差。','note')]:[]));
}
function report(){
  const id=$('#reportNode').value, filtered=results.flatMap(x=>x.byNode[id]?.frequency==null?[]:[x]);
  const avg=filtered.length?filtered.reduce((s,x)=>s+x.byNode[id].frequency,0)/filtered.length:null;
  replace('#reportTable',ele('p',filtered.length+' 个局面 · 跨局等权主动动作频率 '+pct(avg),'big'),table(['牌面','底池 / 下注','主动频率','NashConv','节点锁'],filtered.slice().reverse().map(x=>[x.board,`${x.pot} / ${x.bet} BB`,pct(x.byNode[id].frequency),bb(x.nashConv),x.lock?`${x.lock.node} · ${pct(x.lock.freq)}`:'无'])));
}
$('#reportNode').onchange=report;
let solveSeq=0;
const form=$('#solver');
form.onsubmit=async e=>{
  e.preventDefault();
  const f=Object.fromEntries(new FormData(form)), {lock,lockFreq,...cfg}=f;
  cfg.lock=lock?{node:lock,freq:Number(lockFreq)/100}:null;
  const my=++solveSeq;
  $('#solveBtn').disabled=true;status('正在本机求解…');
  try{
    const result=await api('solve',cfg);if(my!==solveSeq)return;
    const original=selectedNode()?.id;
    solution=result;question=null;chosen=null;$('#nodes').disabled=false;
    if(original)$('#nodes').value=original;
    replace('#board',showCards(solution.cfg.board.split(' ')));
    const key=JSON.stringify(solution.cfg), {board,pot,bet,lock}=solution.cfg;
    results=results.filter(x=>x.key!==key);
    results.push({key,board,pot,bet,lock,nashConv:solution.nashConv,byNode:Object.fromEntries(solution.nodes.map(n=>[n.id,{frequency:n.frequency}]))});
    results=results.slice(-128);
    status(`已完成 · ${solution.iterations} 次迭代 · ${solution.cacheHit?'SQLite 命中':'SQLite 已保存'}`);
    write('rw-v1-reports',results);
    matrix();report();renderDrill();
  }catch(err){if(my===solveSeq)status(err.message,true);}finally{if(my===solveSeq)$('#solveBtn').disabled=false;}
};
form.addEventListener('input',()=>{if(solution)status('输入已改变；当前显示上一次求解结果。');});
$('#runDemo').onclick=()=>{for(const [key,val] of Object.entries(defaults))form.elements[key].value=val;form.requestSubmit();};
$('#nodes').onchange=()=>{chosen=null;matrix();};$('#paintTarget').onchange=matrix;
function renderDrill(){
  const box=$('#drill');box.replaceChildren();
  if(!question){box.append(ele('p',solution?'点击「抽一题」开始。':'请先在策略研究中求解河牌局面。','hint'));return;}
  const {hand,node,cfg,selected}=question;
  box.append(showCards(cfg.board.split(' ')),ele('div','手牌 '+hand.combo+' · 底池 '+cfg.pot+' BB · 下注 '+cfg.bet+' BB','big'));
  node.actions.forEach((label,i)=>{
    const b=ele('button',label,'secondary');b.type='button';b.disabled=selected!=null;
    b.onclick=()=>{
      if(question?.selected!=null)return;
      question.selected=i;
      const loss=Math.max(0,Math.max(...hand.ev)-hand.ev[i]);
      attempts.unshift({at:new Date().toISOString(),board:cfg.board,combo:hand.combo,node:node.title,action:label,loss,ev:hand.ev[i],frequency:i?hand.p:1-hand.p});
      attempts=attempts.slice(0,1000);write('rw-v1-attempts',attempts);renderDrill();renderAttempts();
    };box.append(b,' ');
  });
  if(selected!=null){
    const loss=Math.max(0,Math.max(...hand.ev)-hand.ev[selected]);
    box.append(ele('p',`你的动作：${node.actions[selected]} · EV 损失 ${bb(loss)}；`+node.actions.map((a,i)=>`${a} ${pct(i?hand.p:1-hand.p)} / ${bb(hand.ev[i])}`).join('；')));
  }
}
$('#newDrill').onclick=()=>{
  const node=selectedNode('#trainNode');
  if(!node)return status('先完成一次求解。',true);
  if(!(node.reach>1e-12))return status('此节点几乎从不到达，请选择其他节点。',true);
  let roll=Math.random()*node.reach, hand=node.hands.find(h=>(roll-=h.reach)<0)??node.hands.at(-1);
  question={node,cfg:solution.cfg,hand,selected:null};status('已抽题。');renderDrill();
};
$('#trainNode').onchange=()=>{question=null;renderDrill();};
function renderAttempts(){
  const mode=$('#attemptFilter').value;
  const rows=attempts.filter(a=>mode==='all'||(mode==='loss'?a.loss>0.05:a.loss<=0.05));
  replace('#attempts',ele('p',rows.length+' 条符合条件 · 最近 50 条','hint'),table(['时间','牌面 / 手牌','节点','动作','EV 损失'],rows.slice(0,50).map(a=>[new Date(a.at).toLocaleString(),a.board+' / '+a.combo,a.node,a.action,bb(a.loss)])));
}
$('#attemptFilter').onchange=renderAttempts;
$('#exportAttempts').onclick=()=>{
  const link=ele('a');const url=URL.createObjectURL(new Blob([JSON.stringify(attempts,null,2)],{type:'application/json'}));
  link.href=url;link.download='river-workbench-attempts.json';link.click();setTimeout(()=>URL.revokeObjectURL(url),500);
};
const example=`PokerStars Hand #876543210: Hold'em No Limit ($0.50/$1.00 USD) - 2025/02/08 19:01:00 ET
Table 'Example' 2-max Seat #1 is the button
Seat 1: Hero ($100 in chips)
Seat 2: Villain ($100 in chips)
Hero: posts small blind $0.50
Villain: posts big blind $1
*** HOLE CARDS ***
Dealt to Hero [As Kd]
Hero: raises $2 to $3
Villain: calls $2
*** FLOP *** [7c 4h 2s]
Villain: checks
Hero: checks
*** TURN *** [7c 4h 2s] [Jd]
Villain: checks
Hero: checks
*** RIVER *** [7c 4h 2s Jd] [Ac]
Villain: bets $3
Hero: calls $3
*** SHOW DOWN ***
Villain: shows [Ah Qc]
Hero: shows [As Kd]
Hero collected $12 from pot
*** SUMMARY ***
Total pot $12 | Rake $0`;
function renderParsed(){
  const box=$('#parsed');box.replaceChildren();
  try{
    const {hands,warnings,summary}=parseHistory($('#historyInput').value);
    box.append(ele('p',summary.handCount+' 手牌谱 · '+summary.actionCount+' 条动作记录 · '+summary.heroActionCount+' 条英雄记录','hint'));
    warnings.forEach(w=>box.append(ele('p',w,'note')));
    const street={preflop:'翻前',flop:'翻牌',turn:'转牌',river:'河牌',showdown:'摊牌'};
    hands.slice(0,100).forEach((h,i)=>{
      const el=ele('details'), stakes=h.stakes?` · ${h.stakes.smallBlind}/${h.stakes.bigBlind} ${h.stakes.currency??''}`:'';
      el.open=i===0;
      el.append(ele('summary','#'+h.id+stakes+' · '+(h.hero??'未识别英雄')),showCards(h.board),ele('p','英雄底牌：'+(h.hole.join(' ')||'未知'),'hint'));
      el.append(table(['阶段','玩家','动作','金额'],h.actions.map(a=>[street[a.street]??a.street,a.player,a.type+(a.allIn?' · 全下':''),a.to!=null?`${a.amount} → ${a.to}`:a.amount??'—'])));
      for(const w of h.warnings)el.append(ele('p',w,'note'));
      box.append(el);
    });if(hands.length>100)box.append(ele('p','为保证页面性能，仅展开前 100 条牌谱。','hint'));
  }catch(e){box.append(ele('p',e.message,'note'));}
}
$('#sampleHistory').onclick=()=>{$('#historyInput').value=example;renderParsed();};
$('#parseHistory').onclick=renderParsed;
$('#file').onchange=async()=>{const f=$('#file').files[0];if(!f)return;if(f.size>1_000_000)return status('文件过大，请拆分为不超过 1 MB 的 TXT。',true);try{$('#historyInput').value=await f.text();renderParsed();}catch(e){status(e.message,true);}};
for(const kind of ['equity','icm'])$('#'+kind).onsubmit=async e=>{
  e.preventDefault();const f=Object.fromEntries(new FormData(e.currentTarget)),output='#'+kind+'Result';
  const numList=w=>w.trim().split(/[\s,，]+/).filter(Boolean).map(Number);
  try{
    const data=await api(kind,kind==='equity'?f:{stacks:numList(f.stacks),payouts:numList(f.payouts)});
    if(kind==='equity')replace(output,ele('p',pct(data.equity)+' 权益','big'),ele('p',`${data.exact?'精确枚举':'近似模拟'} · ${data.total} 局 · 胜 ${data.wins} · 平 ${data.ties} · 负 ${data.losses}`,'hint'));
    else replace(output,table(['玩家','期望奖金'],data.awards.map((x,i)=>['玩家 '+(i+1),x.toFixed(2)])));
  }catch(e){replace(output,ele('p',e.message,'note'));}
};
matrix();report();renderDrill();renderAttempts();form.requestSubmit();
