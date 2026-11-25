import {test,expect} from 'bun:test';
import {solve} from '../app/data/solver.js';
import {cards,parseRange,score,cardText} from '../app/data/public/poker.js';
const base={board:'As Kd 7c 4h 2s',pot:20,stack:35,bet:15,oop:'AhKh:0.5 7s7d QsJs',ip:'AdKc 4s4d:0.2 QsTs',iterations:1600};
test('finite CFR produces four conditional policies and normalized reach',()=>{
  const result=solve(base), nodes=result.nodes;
  expect(result.matchups).toBe(8);
  expect(nodes).toHaveLength(4);
  expect(nodes[0].reach).toBeCloseTo(1);
  expect(nodes[1].reach+nodes[2].reach).toBeCloseTo(1);
  expect(nodes[3].reach).toBeCloseTo(nodes[1].reach*nodes[1].frequency);
  expect(result.nashConv).toBeLessThan(0.2);
  for(const n of nodes)for(const h of n.hands)expect(h.p>=0&&h.p<=1&&h.ev.every(Number.isFinite)).toBe(true);
});
test('locked policy respects every combo and NashConv uses the original game',()=>{
  const result=solve({...base,lock:{node:'oop',freq:0.72}});
  expect(result.nodes[0].frequency).toBeCloseTo(0.72);
  expect(result.nodes[0].hands.every(h=>h.p===0.72)).toBe(true);
  expect(result.nashConv).toBeGreaterThan(0.5);
});
test('board blockers, duplicate deal and invalid configuration do not silently compute',()=>{
  expect(solve({...base,oop:'AsJh AhKh',ip:'AdKc'}).matchups).toBe(1);
  expect(()=>solve({...base,board:'As As 7c 4h 2s'})).toThrow();
  expect(()=>solve({...base,oop:'AhKh',ip:'AhJc'})).toThrow();
  expect(()=>solve({...base,bet:base.stack+1})).toThrow();
  expect(()=>solve({...base,oop:'*',ip:'*'})).toThrow();
});
test('EV and exact best responses agree with exhaustive pure strategy search',()=>{
  const cfg={...base,lock:{node:'ipFacingBet',freq:0.37}}, res=solve(cfg);
  const board=cards(cfg.board), H=cfg.pot/2,T=H+cfg.bet;
  const A=parseRange(cfg.oop,board),B=parseRange(cfg.ip,board);
  const key=h=>cardText(h.a)+cardText(h.b);
  const pairs=[];
  for(const [i,h] of A.entries())for(const [j,g] of B.entries()){
    if([h.a,h.b].includes(g.a)||[h.a,h.b].includes(g.b))continue;
    pairs.push([i,j,Math.sign(score([...board,h.a,h.b])-score([...board,g.a,g.b])),h.w*g.w]);
  }
  const z=pairs.reduce((x,p)=>x+p[3],0);
  const pol=(n,range)=>range.map(h=>res.nodes[n].hands.find(x=>x.combo===key(h))?.p??0.5);
  const left=[pol(0,A),pol(3,A)],right=[pol(1,B),pol(2,B)];
  const value=([b0,c0],[b1,c1])=>pairs.reduce((sum,[i,j,s,p])=>sum+p/z*(b0[i]*(c1[j]*s*T+(1-c1[j])*H)+(1-b0[i])*((1-b1[j])*s*H+b1[j]*(c0[i]*s*T-(1-c0[i])*H))),0);
  const strategies=n=>Array.from({length:1<<(2*n)},(_,k)=>[0,1].map(half=>Array.from({length:n},(_,i)=>(k>>(half*n+i))&1)));
  const bv0=Math.max(...strategies(A.length).map(p=>value(p,right)));
  const bv1=Math.min(...strategies(B.length).map(p=>value(left,p)));
  expect(res.oopValue).toBeCloseTo(value(left,right),9);
  expect(res.nashConv).toBeCloseTo(bv0-bv1,9);
});
