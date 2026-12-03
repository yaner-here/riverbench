import {test,expect} from 'bun:test';
import {solveTree} from '../../../app/data/reference/river.js';
import {cards,parseRange,score,cardText} from '../../../app/data/public/poker.js';

const cfg={board:'As Kd 7c 4h 2s',pot:20,stack:35,betSizes:[8,15],raiseSizes:[24,35],maxRaises:1,oop:'AhKh:0.4 QsJs',ip:'AdKc 4s4d:0.3',iterations:1800};
const label=h=>cardText(h.a)+cardText(h.b);
function exhaustive(out){
  const {cfg,nodes,root}=out, board=cards(cfg.board), by=new Map(nodes.map(n=>[n.id,n]));
  const A=parseRange(cfg.oop,board), B=parseRange(cfg.ip,board), ranges=[A,B];
  const d=(a,b)=>Math.sign(score([...board,a.a,a.b])-score([...board,b.a,b.b]));
  const valid=(a,b)=>![a.a,a.b].some(x=>x===b.a||x===b.b);
  const nodesFor=who=>nodes.filter(n=>n.actor===who);
  let denom=0,v=0;
  function play(id,h,q,pure=null,who=null){
    const n=by.get(id);
    if(n.terminal==='fold')return (n.winner===0?1:-1)*(cfg.pot/2+n.invested[1-n.winner]);
    if(n.terminal==='showdown')return d(h,q)*(cfg.pot/2+n.invested[0]);
    const row=n.hands.find(x=>x.combo===label(n.actor===0?h:q));
    if(n.actor===who&&pure?.[id]!=null)return play(n.actions[pure[id]].child,h,q,pure,who);
    const p=row?.frequencies??n.actions.map(()=>1/n.actions.length);
    return n.actions.reduce((x,a,i)=>x+p[i]*play(a.child,h,q,pure,who),0);
  }
  for(const h of A)for(const q of B)if(valid(h,q)){const w=h.w*q.w;denom+=w;v+=w*play(root,h,q);}
  function br(who){
    let best=0;const ns=nodesFor(who);
    for(const h of ranges[who]){
      const oppose=ranges[1-who].filter(q=>valid(h,q));
      let cur=-Infinity, choices={};
      function dfs(i){
        if(i===ns.length){cur=Math.max(cur,oppose.reduce((val,q)=>val+h.w*q.w*(who===0?play(root,h,q,choices,0):-play(root,q,h,choices,1)),0));return;}
        for(let a=0;a<ns[i].actions.length;a++){choices[ns[i].id]=a;dfs(i+1);}
      }
      dfs(0);best+=cur;
    }
    return best/denom;
  }
  return {v:v/denom,br0:br(0),br1:br(1)};
}
test('real multi-size and multi-raise equilibrium has normalized flows',()=>{
  const r=solveTree({...cfg,maxRaises:2,raiseSizes:[16,24,35]});
  expect(r.nodes.length).toBeGreaterThan(20);expect(r.matchups).toBe(4);
  expect(r.nodes.find(x=>x.id==='r').actions.map(a=>a.key)).toEqual(['check','bet:8','bet:15']);
  expect(r.nodes.some(x=>x.actor!=null&&x.invested[0]===8&&x.invested[1]===16&&x.actions.some(a=>a.key==='raise:24'))).toBe(true);
  expect(r.nashConv).toBeLessThan(0.25);
  for(const n of r.nodes){
    if(n.actor==null)continue;
    expect(n.hands.every(x=>Math.abs(x.frequencies.reduce((a,b)=>a+b,0)-1)<1e-9&&x.ev.every(Number.isFinite))).toBe(true);
    if(n.reach>0){expect(n.actions.reduce((a,b)=>a+b.frequency,0)).toBeCloseTo(1,9);}
  }
});
test('best response is exact over all legal complete pure policies, also with mixed lock',()=>{
  // Tiny range/chips and small tree allow an independent complete enumeration per hero combo.
  const r=solveTree({...cfg, betSizes:[8,15],raiseSizes:[],maxRaises:0,locks:[{node:'r',combo:'KhAh',frequencies:[0.25,0.25,0.5]}]});
  const q=exhaustive(r);
  expect(r.oopValue).toBeCloseTo(q.v,9);
  expect(r.nashConv).toBeCloseTo(q.br0+q.br1,9);
  expect(r.nashConv).toBeGreaterThan(r.constrainedNashConv);
  expect(r.nodes[0].hands.find(h=>h.combo==='AhKh').frequencies).toEqual([.25,.25,.5]);
  expect(r.nodes[0].hands.find(h=>h.combo==='QsJs').locked).toBe(false);
});
test('later node locks override earlier locks for their targeted hands', () => {
  const model = { ...cfg, betSizes: [8], raiseSizes: [], maxRaises: 0, iterations: 20 };
  const unlocked = solveTree(model);
  const result = solveTree({ ...model, locks: [
    { node: 'r', combo: '*', frequencies: [1, 0] },
    { node: 'r', combo: 'KhAh', frequencies: [0.25, 0.75] },
    { node: 'r.1', combo: 'AdKc', frequencies: [1, 0] },
    { node: 'r.1', combo: '*', frequencies: [0, 1] },
  ] });
  expect(result.nodes[0].hands).toEqual([
    expect.objectContaining({ combo: 'AhKh', locked: true, frequencies: [0.25, 0.75] }),
    expect.objectContaining({ combo: 'QsJs', locked: true, frequencies: [1, 0] }),
  ]);
  expect(result.nodes.find(node => node.id === 'r.1').hands).toEqual([
    expect.objectContaining({ combo: 'AdKc', locked: true, frequencies: [0, 1] }),
    expect.objectContaining({ combo: '4s4d', locked: true, frequencies: [0, 1] }),
  ]);
  expect(solveTree(model)).toEqual(unlocked);
});

test('reject bad node locks and work caps without emitting data',()=>{
  expect(()=>solveTree({...cfg,locks:[{node:'r.100',combo:'*',frequencies:[0.5,0.5]}]})).toThrow();
  expect(()=>solveTree({...cfg,locks:[{node:'r',combo:'AsAd',frequencies:[1,0,0]}]})).toThrow();
  expect(()=>solveTree({...cfg,locks:[{node:'r',combo:'*',frequencies:[1,1,1]}]})).toThrow();
  expect(()=>solveTree({...cfg,oop:'*',ip:'*'})).toThrow();
});
