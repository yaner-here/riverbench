import {test,expect} from 'bun:test';
import {solveTurn} from '../src/solver-turn.js';
import {pathToFileURL} from 'node:url';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

const dir=await mkdtemp(join(tmpdir(),'rw-turn-session-ui-'));
let mountTurnSession;
try{
  for(const name of ['turn-session-engine.js','turn-session-ui.js']){
    const path=join(dir,name);
    const source=await Bun.file(new URL('../public/'+name,import.meta.url)).text();
    await Bun.write(path,source.replace("'/poker.js'",JSON.stringify(pathToFileURL(import.meta.dir+'/../src/poker.js').href)).replace("'/turn-session-engine.js'","'./turn-session-engine.js'"));
  }
  ({mountTurnSession}=await import(join(dir,'turn-session-ui.js')));
}finally{await rm(dir,{force:true,recursive:true});}

class FakeNode{
  constructor(tag){this.tag=tag;this.children=[];this.attrs={};this.dataset={};this.text='';}
  append(...nodes){this.children.push(...nodes);}
  replaceChildren(...nodes){this.children=[...nodes];}
  set textContent(text){this.text=text;this.children=[];}
  get textContent(){return this.text+this.children.map(x=>x.textContent).join('');}
  setAttribute(k,v){this.attrs[k]=v;}
  focus(){this.focused=true;}
}
const find=(root,fn)=>fn(root)?root:root.children.reduce((node,child)=>node??find(child,fn),null);
const press=(root,reg)=>{const b=find(root,n=>n.tag==='button'&&reg.test(n.textContent));expect(b).not.toBeNull();b.onclick();};
test('UI keeps one hand from turn through pause/history and river fold, and persists one session across stop/end',()=>{
  const oldDoc=globalThis.document, oldStorage=globalThis.localStorage;
  const head=new FakeNode('head'), records=new Map();
  globalThis.document={head,createElement:t=>new FakeNode(t),querySelector:s=>find(head,n=>'#'+n.id===s)};
  globalThis.localStorage={getItem:k=>records.get(k),setItem:(k,v)=>records.set(k,v)};
  try{
    const root=new FakeNode('main');
    const solution=solveTurn({board:'2s 7h Jd Qc',pot:12,stack:30,oop:'AsKd',ip:'AhQd',turnBets:[],riverBets:[6],iterations:20});
    const by=id=>solution.nodes.find(n=>n.id===id);
    const ipRiver=solution.nodes.find(n=>n.street==='river'&&n.river==='Ad'&&n.kind==='decision'&&n.actor===0&&n.invested[0]===0);
    by(ipRiver.actions.find(a=>a.key==='check').child).hands[0].frequencies=[0,1];
    const roles=[];
    const ui=mountTurnSession(root,{onExit:v=>roles.push(v),random:()=>0});
    ui.open({solution,hero:0});
    expect(root.textContent).toContain('转牌 · 底池 12.00 BB');
    expect(root.textContent).not.toContain('A♥');
    press(root,/^All Settings/);
    press(root,/^Display$/);
    expect(root.textContent).toContain('反馈方式');
    press(root,/^关闭$/);
    press(root,/^过牌$/);
    expect(root.textContent).toContain('河牌 · 底池 12.00 BB');
    expect(root.textContent).toContain('A♦');
    press(root,/^Stop Session/);
    expect(find(root,n=>n.attrs['aria-label']==='停止会话')).toMatchObject({focused:true,className:'rws-modal rws-stop-dialog'});
    press(root,/^Show History/);
    expect(root.textContent).toContain('未结算');
    const history=find(root,n=>n.attrs['aria-label']==='训练记录');
    expect(history.textContent).toContain('A♦'); // The current hand is already on the river.
    press(history,/^复盘第 1 个决策：转牌 过牌$/);
    const rewind=find(history,n=>n.attrs['aria-label']==='当时决策快照');
    expect(rewind).not.toBeNull();
    expect(find(rewind,n=>n.tag==='h4')?.focused).toBe(true);
    expect(rewind.textContent).toContain('当时底池 12.00 BB');
    expect(rewind.textContent).toContain('2♠7♥J♦Q♣');
    expect(rewind.textContent).not.toContain('A♦');
    expect(rewind.textContent).not.toContain('A♥');
    expect(rewind.textContent).toContain('参考频率 100.0%');
    const before=records.get('rw-v05-turn-sessions');
    press(history,/^返回本手总览$/);
    expect(find(history,n=>n.tag==='button'&&n.textContent==='复盘第 1 个决策：转牌 过牌')?.focused).toBe(true);
    expect(history.textContent).toContain('A♦');
    expect(records.get('rw-v05-turn-sessions')).toBe(before);
    press(root,/^返回$/);
    expect(find(root,n=>n.attrs['aria-label']==='停止会话')?.focused).toBe(true);
    press(root,/^Continue Session/);
    expect(find(root,n=>n.tag==='button'&&n.textContent==='过牌')?.focused).toBe(true);
    expect(ui.hasActive()).toBe(true);
    expect(root.textContent).toContain('河牌 · 底池 12.00 BB');
    press(root,/^过牌$/);
    expect(root.textContent).toContain('河牌 · 底池 18.00 BB');
    press(root,/^弃牌$/);
    expect(ui.hasActive()).toBe(false);
    expect(ui.hasSession()).toBe(true);
    expect(root.textContent).toContain('弃牌 · 相对初始半底池的结果 -6.00 BB');
    expect(find(root,n=>n.className==='rws-settlement')?.attrs.role).toBe('status');
    expect(find(root,n=>n.tag==='button'&&n.textContent==='下一手')?.focused).toBe(true);
    expect(root.textContent).not.toContain('A♥');
    press(root,/^Stop Session/);
    press(root,/^End Session/);
    expect(ui.hasSession()).toBe(false);
    expect(roles).toEqual(['ended']);
    const saved=JSON.parse(records.get('rw-v05-turn-sessions'));
    expect(saved).toHaveLength(1);
    expect(saved[0]).toMatchObject({status:'ended',complete:1,decisions:3,realized:-6});
    expect(saved[0].hands[0].opponentCards).toEqual([]);
    expect(saved[0].hands[0].events.map(h=>h.key)).toEqual(['check','check','deal:Ad','check','bet:6','fold']);
  }finally{
    globalThis.document=oldDoc;globalThis.localStorage=oldStorage;
  }
});

test('a connected workout saves each answered decision before settlement without retaining a resumable hidden state',async()=>{
  const oldDoc=globalThis.document,oldStorage=globalThis.localStorage,head=new FakeNode('head');
  globalThis.document={head,createElement:t=>new FakeNode(t),querySelector:s=>find(head,n=>'#'+n.id===s)};
  const key='rw-v05-turn-sessions',writes=[],root=new FakeNode('main');
  globalThis.localStorage={getItem:k=>k===key?writes.at(-1):null,setItem:(k,v)=>{expect(k).toBe(key);writes.push(v);}};
  try{
    const solution=solveTurn({board:'2s 7h Jd Qc',pot:12,stack:30,oop:'AsKd',ip:'AhQd',turnBets:[],riverBets:[],iterations:20});
    const ui=mountTurnSession(root,{random:()=>0});
    ui.open({solution,hero:0});
    expect(writes).toHaveLength(0);
    press(root,/^过牌$/);
    expect(writes).toHaveLength(1);
    const [first]=JSON.parse(writes[0]),[hand]=first.hands;
    expect(first).toMatchObject({status:'in-progress',decisions:1,complete:0});
    expect(hand).toMatchObject({done:false,heroCards:['As','Kd'],opponentCards:[]});
    expect(writes[0]).not.toMatch(/Ah|Qd|posterior|dealSeed/);
    const reload=new FakeNode('main'),review=mountTurnSession(reload);
    expect(review.hasSession()).toBe(false);
    review.showHistory();
    expect(reload.textContent).toContain('未结算 · 仅可复盘');
    press(reload,/^复盘第 1 个决策：转牌 过牌$/);
    const rewind=find(reload,n=>n.attrs['aria-label']==='当时决策快照');
    expect(rewind.textContent).toContain('2♠7♥J♦Q♣');
    expect(rewind.textContent).not.toMatch(/A♦|A♥/);
    expect(writes).toHaveLength(1);
    press(root,/^过牌$/);
    expect(writes).toHaveLength(2);
    expect(JSON.parse(writes[1])).toMatchObject([{id:first.id,status:'completed',complete:1,decisions:2}]);
    expect(ui.hasSession()).toBe(true);
    expect(root.textContent).toContain('下一手');
    // Remix/legacy bootstrap routes share the same resumed-session predicate,
    // including the Play landing, rather than requiring a pending decision.
    const bootstrap=await Bun.file(new URL('../public/app.js',import.meta.url)).text();
    expect(bootstrap).toContain("const canReturn=live.hasSession()&&sub!=='connected'");
    expect(bootstrap).toContain("$('#practiceTools').hidden=sub==='play'&&!canReturn");
  }finally{globalThis.document=oldDoc;globalThis.localStorage=oldStorage;}
});

test('next hand uses a fresh exact draw and stopping cancels pending UI updates',async()=>{
  const oldDoc=globalThis.document, oldStorage=globalThis.localStorage;
  const head=new FakeNode('head'), mem=new Map();
  globalThis.document={head,createElement:t=>new FakeNode(t),querySelector:s=>find(head,n=>'#'+n.id===s)};
  globalThis.localStorage={getItem:k=>mem.get(k),setItem:(k,v)=>mem.set(k,v)};
  try{
    const root=new FakeNode('main');
    const solution=solveTurn({board:'2s 7h Jd Qc',pot:12,stack:30,oop:'AsKd 9s8s',ip:'AhQd',turnBets:[],riverBets:[],iterations:20});
    const initial={nodeId:'r',rows:[{oop:'AsKd',ip:'AhQd',posterior:1}]};
    const fresh={nodeId:'r',rows:[{oop:'9s8s',ip:'AhQd',posterior:1}]};
    let calls=0, finish;
    const drawPosterior=()=>{
      ++calls;return new Promise(resolve=>finish=resolve);
    };
    const ui=mountTurnSession(root,{random:()=>0});
    ui.open({solution,hero:0,posterior:initial,drawPosterior});
    press(root,/^过牌$/);
    press(root,/^过牌$/);
    const next=find(root,n=>n.tag==='button'&&n.textContent==='下一手');
    const pending=next.onclick();next.onclick();
    expect(calls).toBe(1);
    expect(root.textContent).toContain('正在抽取下一手');
    press(root,/^Stop Session/);finish(fresh);await pending;
    expect(root.textContent).toContain('Session stopped');
    press(root,/^Continue Session/);
    expect(root.textContent).toContain('下一手');
    const retry=find(root,n=>n.tag==='button'&&n.textContent==='下一手').onclick();
    expect(calls).toBe(2);finish(fresh);await retry;
    expect(ui.hasActive()).toBe(true);
    expect(root.textContent).toContain('9♠8♠');
    expect(find(root,n=>n.className==='rws-settlement')).toBeNull();
    expect(find(root,n=>n.tag==='button'&&n.textContent==='过牌')?.focused).toBe(true);
    press(root,/^Stop Session/);
    const snapshot=JSON.parse(mem.get('rw-v05-turn-sessions'))[0];
    expect(snapshot.hands).toHaveLength(2);
    expect(snapshot.hands.map(x=>x.heroCards.join(''))).toEqual(['AsKd','9s8s']);
  }finally{
    globalThis.document=oldDoc;globalThis.localStorage=oldStorage;
  }
});

test('two-hand target settles both hands once and shows the finalized session after reload',async()=>{
  const oldDoc=globalThis.document, oldStorage=globalThis.localStorage;
  const head=new FakeNode('head'), mem=new Map();
  globalThis.document={head,createElement:t=>new FakeNode(t),querySelector:s=>find(head,n=>'#'+n.id===s)};
  globalThis.localStorage={getItem:k=>mem.get(k),setItem:(k,v)=>mem.set(k,v)};
  try{
    const root=new FakeNode('main'), exits=[];
    const solution=solveTurn({board:'2s 7h Jd Qc',pot:12,stack:30,oop:'AsKd 9s8s',ip:'AhQd',turnBets:[],riverBets:[6],iterations:20});
    const initial={nodeId:'r',rows:[{oop:'AsKd',ip:'AhQd',posterior:1}]};
    const second={nodeId:'r',rows:[{oop:'9s8s',ip:'AhQd',posterior:1}]};
    const ui=mountTurnSession(root,{onExit:x=>exits.push(x),random:()=>0});
    ui.open({solution,hero:0,posterior:initial,drawPosterior:async()=>second});
    press(root,/^All Settings/);
    press(root,/^Modes$/);
    const select=find(root,n=>n.tag==='select');
    select.value='2';select.onchange();
    press(root,/^关闭$/);
    expect(root.textContent).toContain('会话进度：0 / 2 手');
    const stale=find(root,n=>n.tag==='button'&&n.textContent==='过牌').onclick;
    press(root,/^过牌$/);
    press(root,/^下注 6$/);
    expect(root.textContent).toContain('会话进度：1 / 2 手');
    const next=find(root,n=>n.tag==='button'&&n.textContent==='下一手').onclick;
    await next();
    expect(root.textContent).toContain('9♠8♠');
    expect(find(root,n=>n.className==='rws-settlement')).toBeNull();
    expect(find(root,n=>n.tag==='button'&&n.textContent==='过牌')?.focused).toBe(true);
    stale();
    expect(root.textContent).toContain('转牌 · 底池 12.00 BB');
    press(root,/^过牌$/);
    press(root,/^下注 6$/);
    expect(root.textContent).toContain('会话进度：2 / 2 手');
    expect(root.textContent).toContain('已达成 2 手目标');
    expect(find(root,n=>n.tag==='button'&&n.textContent==='下一手')).toBeNull();
    await next();
    const end=find(root,n=>n.tag==='button'&&/^End Session/.test(n.textContent)).onclick;
    end();end();
    expect(exits).toEqual(['ended']);
    const records=JSON.parse(mem.get('rw-v05-turn-sessions'));
    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({status:'ended',target:2,complete:2,decisions:4,rated:4});
    expect(records[0].hands.map(h=>h.heroCards.join(''))).toEqual(['AsKd','9s8s']);
    expect(records[0].evLoss).toBeCloseTo(records[0].hands.flatMap(h=>h.events).filter(e=>e.hero).reduce((sum,e)=>sum+e.loss,0),10);
    const reload=new FakeNode('main');
    mountTurnSession(reload).showHistory();
    expect(reload.textContent).toContain('已结束');
    expect(reload.textContent).toContain('结束手牌2 / 2');
    expect(reload.textContent).toContain('第 1 手');
    expect(reload.textContent).toContain('第 2 手');
    expect(reload.textContent).toContain('总 EV 损失'+records[0].evLoss.toFixed(3)+' BB');
    ui.open({solution,hero:0,posterior:initial});end();
    expect(ui.hasActive()).toBe(true);
    expect(exits).toEqual(['ended']);
    expect(JSON.parse(mem.get('rw-v05-turn-sessions'))).toEqual(records);
  }finally{
    globalThis.document=oldDoc;globalThis.localStorage=oldStorage;
  }
});


test('trainer settings uses a dedicated dialog, preserves the active category and returns focus',()=>{
  const oldDoc=globalThis.document, oldStorage=globalThis.localStorage;
  const head=new FakeNode('head'), mem=new Map();
  globalThis.document={head,createElement:t=>new FakeNode(t),querySelector:s=>find(head,n=>'#'+n.id===s)};
  globalThis.localStorage={getItem:k=>mem.get(k),setItem:(k,v)=>mem.set(k,v)};
  try{
    const root=new FakeNode('main');
    mountTurnSession(root);
    const dialog=()=>find(root,n=>n.attrs.role==='dialog');
    press(root,/^All Settings/);
    expect(dialog().className).toBe('rws-modal rws-settings-dialog');
    expect(dialog().attrs['aria-modal']).toBe('true');
    expect(dialog().children.map(x=>x.className)).toEqual(['rws-settings-header','rws-settings-nav','rws-settings-body','rws-settings-footer']);
    const nav=()=>dialog().children[1];
    expect(nav().children.map(x=>x.textContent)).toEqual(['Game','Board','Hands','Modes','Display']);
    expect(nav().children[0].attrs['aria-pressed']).toBe('true');
    press(root,/^Hands$/);
    expect(nav().children[2]).toMatchObject({focused:true,attrs:{'aria-pressed':'true'}});
    expect(dialog().children[2].textContent).toContain('百分位、训练中重设范围尚未支持');
    expect(find(dialog(),n=>n.tag==='select')).toBeNull();
    press(root,/^Display$/);
    const feedback=find(dialog(),n=>n.tag==='select');
    feedback.value='manual';feedback.onchange();
    expect(mem.get('rw-v05-turn-feedback')).toBe('manual');
    expect(nav().children[4].attrs['aria-pressed']).toBe('true');
    let prevented=false;
    dialog().onkeydown({key:'Escape',preventDefault:()=>{prevented=true;}});
    expect(prevented).toBe(true);
    expect(dialog()).toBeNull();
    expect(find(root,n=>n.tag==='button'&&/^All Settings/.test(n.textContent)).focused).toBe(true);
    press(root,/^All Settings/);
    expect(find(dialog(),n=>n.tag==='select').value).toBe('manual');
    press(root,/^关闭$/);
    press(root,/^Sessions · 训练记录$/);
    expect(dialog().className).toBe('rws-modal');
  }finally{
    globalThis.document=oldDoc;globalThis.localStorage=oldStorage;
  }
});

test('Connected felt renders only public cards in play and exposes a real showdown after settlement',()=>{
  const oldDoc=globalThis.document, oldStorage=globalThis.localStorage;
  const head=new FakeNode('head'), mem=new Map();
  globalThis.document={head,createElement:t=>new FakeNode(t),querySelector:s=>find(head,n=>'#'+n.id===s)};
  globalThis.localStorage={getItem:k=>mem.get(k),setItem:(k,v)=>mem.set(k,v)};
  try{
    const root=new FakeNode('main');
    const solution=solveTurn({board:'2s 7h Jd Qc',pot:12,stack:30,oop:'AsKd',ip:'AhQd',turnBets:[],riverBets:[],iterations:20});
    const ui=mountTurnSession(root,{random:()=>0});
    const table=()=>find(root,n=>n.attrs['aria-label']==='连贯训练牌桌');
    const decision=()=>find(root,n=>n.attrs['aria-label']==='决策选项');
    const seat=role=>table().children.find(n=>n.dataset.seat===role);
    expect(table()).toBeNull(); // Do not invent positions or amounts before a hand exists.
    ui.open({solution,hero:0});
    expect(table().children.filter(n=>n.dataset.seat).map(n=>n.dataset.seat)).toEqual(['opponent','hero']);
    expect(seat('hero').className).toContain(' active');
    expect(seat('hero').textContent).toContain('OOP你的手牌剩余 30.00 BB');
    expect(seat('opponent').textContent).toContain('IP对手 · 底牌隐藏');
    expect(seat('opponent').children[0].children.map(n=>[n.className,n.dataset.suit])).toEqual([['rws-card back',undefined],['rws-card back',undefined]]);
    const center=table().children[1];
    expect(center.children[0].textContent).toBe('转牌 · 底池 12.00 BB');
    expect(center.children[1].children.map(n=>n.dataset.suit)).toEqual(['s','h','d','c',undefined]);
    const pane=find(root,n=>n.className==='rws-pane');
    expect(pane.children.indexOf(decision())).toBe(pane.children.indexOf(table())+1);
    expect(decision().children.map(n=>[n.tag,n.dataset.action])).toEqual([['button','check']]);
    press(root,/^过牌$/);
    expect(seat('opponent').textContent).toContain('底牌隐藏');
    press(root,/^过牌$/);
    expect(ui.hasActive()).toBe(false);
    expect(decision()).toBeNull();
    expect(seat('hero').className).toBe('rws-seat');
    expect(seat('opponent').children[0].children.map(n=>n.dataset.suit)).toEqual(['h','d']);
    expect(seat('opponent').textContent).toContain('对手 · 摊牌');
  }finally{globalThis.document=oldDoc;globalThis.localStorage=oldStorage;}
});

test('connected history retains older than 48 sessions and pages all results',()=>{
  const oldDoc=globalThis.document, oldStorage=globalThis.localStorage;
  const head=new FakeNode('head'), key='rw-v05-turn-sessions', root=new FakeNode('main');
  const prior=Array.from({length:49},(_,i)=>({id:'old'+i,at:new Date(2024,0,i+1).toISOString(),
    updatedAt:new Date(2024,0,i+1).toISOString(),position:i===0?'OLDEST':'OOP',status:'ended',hands:[],complete:0,rated:0,decisions:0,evLoss:0,realized:0}));
  const storage=new Map([[key,JSON.stringify(prior)]]);
  globalThis.document={head,createElement:t=>new FakeNode(t),querySelector:s=>find(head,n=>'#'+n.id===s)};
  globalThis.localStorage={getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v)};
  try{
    const ui=mountTurnSession(root,{random:()=>0});
    const solution=solveTurn({board:'2s 7h Jd Qc',pot:12,stack:30,oop:'AsKd',ip:'AhQd',turnBets:[],riverBets:[6],iterations:20});
    ui.open({solution,hero:0});
    press(root,/^Stop Session/);press(root,/^End Session/);
    expect(JSON.parse(storage.get(key)).map(x=>x.id)).toContain('old0');
    expect(JSON.parse(storage.get(key))).toHaveLength(50);
    ui.showHistory();
    expect(root.textContent).toContain('第 1–10 个会话，共 50 个');
    for(let i=0;i<4;i++)press(root,/^下一页$/);
    expect(root.textContent).toContain('第 41–50 个会话，共 50 个');
    expect(root.textContent).toContain('OLDEST');
    expect(find(root,n=>n.tag==='button'&&n.textContent==='下一页').disabled).toBe(true);
    expect(find(root,n=>n.tag==='button'&&n.textContent==='查看记录').focused).toBe(true);
  }finally{globalThis.document=oldDoc;globalThis.localStorage=oldStorage;}
});

test('connected history quota failure retains the durable snapshot and offers the pending update in JSON',async()=>{
  const oldDoc=globalThis.document,oldStorage=globalThis.localStorage,oldCreate=URL.createObjectURL,oldRevoke=URL.revokeObjectURL;
  const head=new FakeNode('head'),root=new FakeNode('main'),key='rw-v05-turn-sessions';
  const durable=JSON.stringify([{id:'existing',at:'2024-02-02T00:00:00Z',updatedAt:'2024-02-02T00:00:00Z',position:'OOP',status:'ended',hands:[],complete:0,rated:0,decisions:0,evLoss:0,realized:0}]);
  const storage=new Map([[key,durable]]);let blob=null, download='';
  globalThis.document={head,createElement:t=>{const n=new FakeNode(t);if(t==='a')n.click=()=>download=n.download;return n;},querySelector:s=>find(head,n=>'#'+n.id===s)};
  globalThis.localStorage={getItem:k=>storage.get(k),setItem:()=>{throw Error('synthetic quota');}};
  URL.createObjectURL=b=>{blob=b;return 'blob:synthetic';};URL.revokeObjectURL=()=>{};
  try{
    const ui=mountTurnSession(root,{random:()=>0});
    const solution=solveTurn({board:'2s 7h Jd Qc',pot:12,stack:30,oop:'AsKd',ip:'AhQd',turnBets:[],riverBets:[6],iterations:20});
    ui.open({solution,hero:0});press(root,/^Stop Session/);press(root,/^End Session/);
    expect(storage.get(key)).toBe(durable);
    ui.showHistory();
    expect(root.textContent).toContain('1 个会话的更新仅保留在本页');
    press(root,/^导出会话 JSON$/);
    expect(download).toBe('river-workbench-connected-sessions.json');
    const exported=JSON.parse(await blob.text());
    expect(exported).toHaveLength(2);
    expect(exported.map(x=>x.status)).toEqual(['ended','ended']);
    expect(exported[1].id).toBe('existing');
  }finally{globalThis.document=oldDoc;globalThis.localStorage=oldStorage;URL.createObjectURL=oldCreate;URL.revokeObjectURL=oldRevoke;}
});

test('a legacy connected history decision without a public snapshot never shows its final board as the turn',()=>{
  const oldDoc=globalThis.document,oldStorage=globalThis.localStorage,head=new FakeNode('head'),root=new FakeNode('main');
  const history=JSON.stringify([{id:'synthetic-legacy',status:'ended',hands:[{
    done:true,settlement:'摊牌',heroCards:['As','Kd'],opponentCards:['Ah','Qd'],board:['2s','7h','Jd','Qc','Ad'],
    events:[{hero:true,actor:0,street:'turn',key:'check',label:'过牌',ev:1,bestEv:2,loss:1,frequency:0.75}],
  }]}]);
  globalThis.document={head,createElement:t=>new FakeNode(t),querySelector:s=>find(head,n=>'#'+n.id===s)};
  globalThis.localStorage={getItem:()=>history,setItem:()=>{throw Error('Review must not write');}};
  try{
    const ui=mountTurnSession(root);ui.showHistory();
    press(root,/^复盘第 1 个决策：转牌 过牌$/);
    const rewind=find(root,n=>n.attrs['aria-label']==='当时决策快照');
    expect(rewind.textContent).toContain('不使用最终牌面替代');
    expect(rewind.textContent).toContain('参考频率 75.0%');
    expect(rewind.textContent).toContain('EV 损失 1.000 BB');
    expect(rewind.textContent).not.toMatch(/A♦|A♥/);
  }finally{globalThis.document=oldDoc;globalThis.localStorage=oldStorage;}
});

test('manual Connected feedback can be revealed and continued using focus after either street',()=>{
  const oldDoc=globalThis.document,oldStorage=globalThis.localStorage;
  const head=new FakeNode('head'),records=new Map([['rw-v05-turn-feedback','manual']]);
  globalThis.document={head,createElement:t=>new FakeNode(t),querySelector:s=>find(head,n=>'#'+n.id===s)};
  globalThis.localStorage={getItem:k=>records.get(k),setItem:(k,v)=>records.set(k,v)};
  try{
    const root=new FakeNode('main');
    const solution=solveTurn({board:'2s 7h Jd Qc',pot:12,stack:30,oop:'AsKd',ip:'AhQd',turnBets:[],riverBets:[],iterations:20});
    mountTurnSession(root,{random:()=>0}).open({solution,hero:0});
    for(const [label,next] of [['转到当前决策','过牌'],['转到会话操作','下一手']]){
      press(root,/^过牌$/);
      const reveal=find(root,n=>n.textContent==='查看上一步反馈'&&n.tag==='button');
      expect(reveal?.focused).toBe(true);
      expect(find(root,n=>n.className==='rws-feedback')).toBeNull();
      reveal.onclick();
      const feedback=find(root,n=>n.className==='rws-feedback');
      expect(find(feedback,n=>n.tag==='h4')).toMatchObject({focused:true,tabIndex:-1});
      expect(feedback.textContent).toContain('EV 损失');
      press(root,new RegExp('^'+label+'$'));
      expect(find(root,n=>n.tag==='button'&&n.textContent===next)?.focused).toBe(true);
    }
  }finally{globalThis.document=oldDoc;globalThis.localStorage=oldStorage;}
});
