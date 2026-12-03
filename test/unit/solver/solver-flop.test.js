import {test,expect} from 'bun:test';
import {cards,parseRange,cardText} from '../../../app/data/public/poker.js';
import {solveFlop} from '../../../app/data/reference/flop.js';
import {solveTurn} from '../../../app/data/reference/turn.js';

const base={board:'2c 7d Jc',oop:'AsAh',ip:'KsKh',pot:10,stack:25,iterations:40};
const combo=h=>cardText(h.a)+cardText(h.b);
const byId=r=>new Map(r.nodes.map(n=>[n.id,n]));
const child=(by,n,k)=>by.get(n.actions.find(a=>a.key===k).child);

test('full deck forced checkdown agrees with closed-form equity and there are no spurious actions',()=>{
  const r=solveFlop(base),by=byId(r);
  const known=907/990; // independent enumeration in flop-chance.test.js
  expect(r.legalRunoutsPerMatchup).toEqual({min:1980,max:1980});
  expect(r.oopValue).toBeCloseTo((2*known-1)*base.pot/2,12);
  expect(r.nashConv).toBeCloseTo(0,12);
  const turn=child(by,child(by,by.get(r.root),'check'),'check');
  expect(turn.actions).toHaveLength(49);
  expect(turn.actions.filter(a=>a.frequency>0)).toHaveLength(45);
  const a=child(by,turn,'deal:3c');
  const river=child(by,child(by,a,'check'),'check');
  expect(river.actions).toHaveLength(48);
  expect(river.actions.filter(a=>a.frequency>0)).toHaveLength(44);
  expect(r.nodes.filter(n=>n.kind==='terminal').reduce((v,n)=>v+n.reach,0)).toBeCloseTo(1,12);
});

test('independent exhaustive best response on a weighted private subgame matches three-street CFR report',()=>{
  // On this fixture only the flop has betting. No runout changes the
  // showdown ordering: pair of aces always wins; pair of threes always loses
  // to either opponent hand. Qs and Kd block different matchups in the two public chance draws.
  const cfg={...base,oop:'AsAh:0.3 3s3h',ip:'KdKh QsQh:0.65',flopBets:[5],iterations:1200};
  const deal=['Qs','Kd','4c','5d'];
  const r=solveFlop(cfg,{runoutDeck:cards(deal.join(' '))}),by=byId(r);
  const ranges=[parseRange(cfg.oop),parseRange(cfg.ip)], pairs=[];
  for(const a of ranges[0])for(const b of ranges[1])pairs.push([a,b,a.w*b.w]);
  const z=pairs.reduce((v,p)=>v+p[2],0);
  function value(node,a,b,side,pure){
    if(node.kind==='terminal'){
      return node.terminal==='showdown'?(combo(a)==='AsAh'?1:-1)*(5+node.invested[0]):
        (node.winner===0?1:-1)*(5+node.invested[1-node.winner]);
    }
    if(node.kind==='chance'){
      const blockers=[a.a,a.b,b.a,b.b].map(cardText);
      const valid=node.actions.filter(x=>!blockers.includes(x.card));
      return valid.reduce((v,x)=>v+value(by.get(x.child),a,b,side,pure)/valid.length,0);
    }
    if(node.actor===side&&pure.has(node.id))return value(by.get(node.actions[pure.get(node.id)].child),a,b,side,pure);
    const row=node.hands.find(h=>h.combo===combo(node.actor===0?a:b));
    return node.actions.reduce((v,x,i)=>v+row.frequencies[i]*value(by.get(x.child),a,b,side,pure),0);
  }
  let reference=0;
  for(const [a,b,w] of pairs)reference+=w*value(by.get(r.root),a,b,-1,new Map())/z;
  const br=[0,1].map(side=>ranges[side].reduce((sum,h)=>{
    const decision=r.nodes.filter(n=>n.actor===side&&n.actions.length>1),p=new Map(),sign=side===0?1:-1;
    const run=k=>{
      if(k===decision.length)return pairs.filter(x=>x[side]===h).reduce((v,[a,b,w])=>
        v+w*sign*value(by.get(r.root),a,b,side,p)/z,0);
      const n=decision[k];
      return Math.max(...n.actions.map((_,i)=>{p.set(n.id,i);return run(k+1);}));
    };
    return sum+run(0);
  },0));
  expect(r.oopValue).toBeCloseTo(reference,11);
  expect(r.nashConv).toBeCloseTo(br[0]+br[1],11);
  expect(r.nashConv).toBeLessThan(0.025);
  expect(r.nodes.filter(n=>n.kind==='terminal').reduce((v,n)=>v+n.reach,0)).toBeCloseTo(1,11);
});

test('after forced flop actions the solved turn subtree matches a separate turn-only solve on the same input',()=>{
  const cfg={...base,turnBets:[4],riverBets:[5],iterations:180},riverDeck=cards('3c 4d 5h');
  const r=solveFlop(cfg,{runoutDeck:riverDeck}),by=byId(r);
  const n=['check','check','deal:3c'].reduce((n,k)=>child(by,n,k),by.get(r.root));
  const turn=solveTurn({...cfg,board:cfg.board+' 3c'},{riverDeck:riverDeck.slice(1)});
  const root=turn.nodes.find(x=>x.id===turn.root);
  for(let i=0;i<root.actions.length;i++){
    expect(n.actions[i].key).toBe(root.actions[i].key);
    expect(n.hands[0].frequencies[i]).toBeCloseTo(root.hands[0].frequencies[i],11);
    expect(n.hands[0].ev[i]).toBeCloseTo(root.hands[0].ev[i],11);
  }
});

test('work guard refuses unsupported text ranges, oversized combination work and impossible candidate pairs',()=>{
  expect(()=>solveFlop({...base,oop:'AA'})).toThrow(/明确底牌/);
  expect(()=>solveFlop({...base,oop:'AsAh AcAd',ip:'KsKh KcKd',iterations:2000})).toThrow(/工作量上限/);
  expect(()=>solveFlop(base,{runoutDeck:cards('As Ks 4d')})).toThrow(/不足两张/);
  expect(()=>solveFlop({...base,ip:'AsKh'})).toThrow(/同时发出/);
});

test('opt-in full deck solves both later betting streets with exact branch accounting',()=>{
  const cfg={...base,oop:'AsAh 3s3h',ip:'KsKh QsQh',iterations:35,turnBets:[4],riverBets:[5]};
  // This topology needs more than the default budget. A field in the raw
  // request must not silently opt into the larger allocation.
  expect(()=>solveFlop({...cfg,expandedTree:true})).toThrow(/节点上限/);
  const r=solveFlop(cfg,{expandedTree:true}),by=byId(r);
  expect(r.nodes).toHaveLength(63948);
  expect(r).toMatchObject({runoutCandidates:49,matchups:4,legalRunoutsPerMatchup:{min:1980,max:1980}});
  expect(r.work).toBeLessThan(35e6);
  const edges=r.nodes.reduce((s,n)=>s+n.actions.length,0);
  const handActions=r.nodes.reduce((s,n)=>s+(n.kind==='decision'?2*n.actions.length:0),0);
  const work=(iterations)=>(r.nodes.length+edges+handActions)*4*iterations+4*49*49;
  expect(r.work).toBe(work(35));
  expect(work(36)).toBeLessThan(35e6);
  try {
    solveFlop({...cfg,iterations:37},{expandedTree:true});
    throw Error('expected CFR budget refusal');
  } catch(error){
    expect(error.code).toBe('FLOP_CFR_BUDGET');
    expect(error.details).toMatchObject({
      nodes:r.nodes.length, edges, pairBound:4, pairNodes:r.nodes.length*4, handActions,
      work:work(37), maxWork:35e6, maxPairNodes:400000, maxHandActions:250000,
      runoutCandidates:49,iterations:37,
    });
    expect(error.details.work).toBeGreaterThan(error.details.maxWork);
  }
  expect(r.nashConv).toBeGreaterThan(0);
  expect(r.nashConv).toBeLessThan(0.8);

  const turn=child(by,child(by,by.get(r.root),'check'),'check');
  const t=child(by,turn,'deal:3c');
  expect(turn.actions.find(a=>a.key==='deal:3c').frequency).toBeCloseTo(1/45,12);
  const facing=child(by,t,'bet:4');
  expect(child(by,facing,'fold')).toMatchObject({terminal:'fold',street:'turn',invested:[4,0]});
  const deal=child(by,facing,'call');
  expect(deal).toMatchObject({kind:'chance',nextStreet:'river',pot:18,stack:21,invested:[4,4]});
  expect(deal.actions).toHaveLength(48);
  const river=child(by,deal,'deal:Qd');
  const response=child(by,river,'bet:5');
  expect(response).toMatchObject({street:'river',pot:18,stack:21,invested:[9,4]});
  expect(child(by,response,'call')).toMatchObject({terminal:'showdown',invested:[9,9]});
  // IP folds for -9; QQ wins with a set and KK loses to both stronger hands.
  expect(response.hands.map(h=>[h.combo,...h.ev])).toEqual([['KsKh',-9,-14],['QsQh',-9,14]]);

  // A turn with no private blockers preserves the pair prior. With only
  // forced flop checks its policies and EV must match the standalone solver.
  const turnOnly=solveTurn({...cfg,board:cfg.board+' 3c'});
  const ref=turnOnly.nodes.find(n=>n.id===turnOnly.root);
  for(const [i,h] of t.hands.entries()){
    expect(h.combo).toBe(ref.hands[i].combo);
    for(const [j,a] of t.actions.entries()){
      expect(a.key).toBe(ref.actions[j].key);
      expect(h.ev[j]).toBeCloseTo(ref.hands[i].ev[j],11);
      expect(h.frequencies[j]).toBeCloseTo(ref.hands[i].frequencies[j],11);
    }
  }
  expect(r.nodes.filter(n=>n.kind==='terminal').reduce((v,n)=>v+n.reach,0)).toBeCloseTo(1,11);
  expect(()=>solveFlop({...cfg,iterations:2000},{expandedTree:true})).toThrow(/工作量上限/);
  expect(()=>solveFlop({...cfg,flopBets:[4]},{expandedTree:true})).toThrow(/节点上限/);
});
