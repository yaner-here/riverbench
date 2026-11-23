import {test,expect} from 'bun:test';
import {cards,cardText} from '../src/poker.js';
import {solveTurn} from '../src/solver-turn.js';
import {turnPosterior} from '../src/turn-posterior.js';
import {pathToFileURL} from 'node:url';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

const dir=await mkdtemp(join(tmpdir(),'rw-turn-session-'));
let startSession,playSession,sessionView,sampledSessionPosterior;
try {
  const path=join(dir,'engine.mjs');
  const src=await Bun.file(new URL('../public/turn-session-engine.js',import.meta.url)).text();
  await Bun.write(path,src.replace("'/poker.js'",JSON.stringify(pathToFileURL(import.meta.dir+'/../src/poker.js').href)));
  ({startSession,playSession,sessionView,sampledSessionPosterior}=await import(path));
}finally{await rm(dir,{force:true,recursive:true});}
const cfg={board:'2s 7h Jd Qc',pot:12,stack:30,oop:'AsKd',ip:'AhQd',turnBets:[6],riverBets:[],iterations:20};
const source=()=>solveTurn(cfg);
const at=(s,id)=>s.nodes.find(n=>n.id===id);
function choose(s,session,key,random=()=>0){
  return playSession({solution:s,session,action:{nodeId:session.nodeId,key},random});
}
test('actual solver tree: fixed private pair, opponent calls, legal draw ignores misleading public aggregate, then true showdown',()=>{
  const s=source(), root=at(s,s.root);
  const bet=at(s,root.actions.find(a=>a.key==='bet:6').child);
  const call=at(s,bet.actions.find(a=>a.key==='call').child);
  // Make the action and chance sequence deliberate: first chance action is a blocked
  // ace with aggregate frequency 1; commitment to the paired combo must still exclude it.
  bet.hands[0].frequencies=[0,1];
  call.actions.forEach((a,i)=>a.frequency=Number(i===0));
  expect(call.actions[0].card).toBe('As');
  const init=startSession({solution:s,hero:0,random:()=>0});
  const initial=sessionView({solution:s,session:init});
  expect(initial.opponentCards).toBeNull();
  expect(initial.heroCards).toEqual(['As','Kd']);
  expect(initial.pot).toBe(12);
  const r=choose(s,init,'bet:6');
  const during=sessionView({solution:s,session:r});
  expect(init.history).toEqual([]);
  expect(during.history.map(x=>x.key)).toEqual(['bet:6','call','deal:Ad']);
  expect(during.history[0].ev).toBe(root.hands[0].ev[1]);
  expect(during.history[0].bestEV).toBe(Math.max(...root.hands[0].ev));
  expect(during.history[0].loss).toBe(during.history[0].bestEV-during.history[0].ev);
  expect(during.history[1].afterPot).toBe(24);
  expect(during.history[1].afterStacks).toEqual([24,24]);
  expect(during.history[2].afterBoard).toEqual(['2s','7h','Jd','Qc','Ad']);
  expect(during.history[2].chanceProbability).toBe(1/44);
  during.history[2].afterBoard.push('3s');
  expect(r.history[2].afterBoard).toHaveLength(5);
  expect(during.opponentCards).toBeNull();
  expect(during.heroCards).toEqual(initial.heroCards);
  expect(during.pot).toBe(24);
  expect(during.stacks).toEqual([24,24]);
  const end=choose(s,r,'check');
  const view=sessionView({solution:s,session:end});
  expect(view.opponentCards).toEqual(['Ah','Qd']);
  expect(view.result).toMatchObject({winner:1,reason:'showdown',netFromStart:-6,payoff:-12,finalPot:24,afterStacks:[24,48]});
  expect(view.actions).toEqual([]);
});
test('a fold refunds unmatched bets and loss uses symmetric total solver payoff',()=>{
  const s=source(),root=at(s,s.root);
  at(s,root.actions.find(a=>a.key==='bet:6').child).hands[0].frequencies=[1,0];
  const a=startSession({solution:s,hero:0,random:()=>0}), end=choose(s,a,'bet:6');
  const v=sessionView({solution:s,session:end});
  expect(v.history.map(h=>h.key)).toEqual(['bet:6','fold']);
  expect(v.opponentCards).toBeNull();
  expect(v.result).toMatchObject({winner:0,reason:'fold',netFromStart:12,payoff:6,finalPot:12,refund:[6,0],afterStacks:[42,30]});
});
test('posterior starts at a real river node and requires complete, legal, node-matching weights',()=>{
  const s=source(),chance=s.nodes.find(x=>x.kind==='chance'&&x.reach>0);
  const selected=chance.actions.find(a=>a.frequency>0);
  const n=at(s,selected.child),nodeId=n.id;
  const rows=[{oop:'AsKd',ip:'AhQd',posterior:1}];
  const start=opts=>startSession({solution:s,hero:0,nodeId,random:()=>0,...opts});
  expect(()=>start({})).toThrow(/完整联合后验/);
  expect(()=>start({posterior:{nodeId:'r',rows}})).toThrow(/不属于/);
  expect(()=>start({posterior:{nodeId,rows:[{...rows[0],posterior:0.5}]}})).toThrow(/部分配对/);
  expect(()=>start({posterior:{nodeId,rows:[{oop:'AsKd',ip:'AsQd',posterior:1}]}})).toThrow(/不合法/);
  const r=start({posterior:{nodeId,rows}});
  expect(r.startNodeId).toBe(nodeId);
  expect(sessionView({solution:s,session:r}).board.at(-1)).toBe(selected.card);
});
test('checking after automated opponent advances for IP hero and stale actions cannot move a resumed session',()=>{
  let s=source();at(s,s.root).hands[0].frequencies=[1,0];
  const state=startSession({solution:s,hero:1,random:()=>0});
  const serialized=JSON.parse(JSON.stringify(state));
  const v=sessionView({solution:s,session:serialized});
  expect(v.history.map(h=>h.key)).toEqual(['check']);
  expect(v.heroCards).toEqual(cards('AhQd').map(cardText));
  expect(()=>playSession({solution:s,session:serialized,action:{nodeId:s.root,key:'check'}})).toThrow(/上一节点/);
  expect(()=>playSession({solution:s,session:serialized,action:{nodeId:serialized.nodeId,key:'raise:100'}})).toThrow(/合法动作/);
  expect(serialized.history).toHaveLength(1);
  expect(()=>sessionView({solution:{...s,cfg:{...s.cfg,pot:20}},session:serialized})).toThrow(/不同/);
  const r=choose(s,serialized,'check');
  expect(r.history.slice(0,3).map(h=>h.key)).toEqual(['check','check','deal:Ad']);
});
test('off-path EV null is not coerced into zero EV or zero loss',()=>{
  const s=source(), root=at(s,s.root);
  root.hands[0].ev=root.actions.map(()=>null);
  const st=startSession({solution:s,hero:0,random:()=>0});
  const step=choose(s,st,'check').history[0];
  expect(step).toMatchObject({ev:null,loss:null,bestEV:null});
});

test('default Study sampler bridges single draw from complete posterior without accepting preview rows',()=>{
  const s=solveTurn({board:'As Kd 7c 4h',pot:12,stack:30,oop:'AhKh, QsJs, 7h7d',ip:'AdKc, QhJh, 4s4d',turnBets:[6],turnRaises:[],turnMaxRaises:0,riverBets:[8],riverRaises:[],riverMaxRaises:0,iterations:320});
  const q=turnPosterior(s,s.root,{sample:0.97,limit:0});
  expect(s.matchups).toBe(9);
  expect(q.sampled.posterior).toBeCloseTo(1/9,12);
  expect(q.rows).toEqual([]);
  const p=sampledSessionPosterior(s.root,q);
  expect(p.sampled.posterior).toEqual(q.sampled.posterior);
  const initial=startSession({solution:s,posterior:p,random:()=>{throw Error('initial pair should already be sampled');}});
  const v=sessionView({solution:s,session:initial});
  expect(v.heroCards).toEqual(cards(q.sampled.oop).map(cardText));
  expect(v.opponentCards).toBeNull();
  expect(v.actions.map(x=>x.key)).toEqual(['check','bet:6']);
  expect(()=>startSession({solution:s,posterior:{nodeId:s.root,rows:[q.sampled]}})).toThrow(/部分配对/);
  expect(()=>startSession({solution:s,posterior:{nodeId:s.root,sampled:{...q.sampled,ip:q.sampled.oop}}})).toThrow(/不合法/);
  expect(()=>sampledSessionPosterior('r.0',{...q,nodeId:s.root})).toThrow();
});
