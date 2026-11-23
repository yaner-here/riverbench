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
  focus(){}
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
    press(root,/^Show History/);
    expect(root.textContent).toContain('未结算');
    press(root,/^返回$/);
    press(root,/^Continue Session/);
    expect(ui.hasActive()).toBe(true);
    expect(root.textContent).toContain('河牌 · 底池 12.00 BB');
    press(root,/^过牌$/);
    expect(root.textContent).toContain('河牌 · 底池 18.00 BB');
    press(root,/^弃牌$/);
    expect(ui.hasActive()).toBe(false);
    expect(root.textContent).toContain('弃牌 · 相对初始半底池的结果 -6.00 BB');
    expect(root.textContent).not.toContain('A♥');
    press(root,/^Stop Session/);
    press(root,/^End Session/);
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
    press(root,/^Stop Session/);
    const snapshot=JSON.parse(mem.get('rw-v05-turn-sessions'))[0];
    expect(snapshot.hands).toHaveLength(2);
    expect(snapshot.hands.map(x=>x.heroCards.join(''))).toEqual(['AsKd','9s8s']);
  }finally{
    globalThis.document=oldDoc;globalThis.localStorage=oldStorage;
  }
});
