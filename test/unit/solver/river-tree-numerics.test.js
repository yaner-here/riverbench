import {test,expect} from 'bun:test';
import {solveTree} from '../../../app/data/reference/river.js';

// Hand-write the public histories of a 20 BB pot with 6/9 BB bets and a
// 15 BB all-in raise (full over 6, short over 9). These payoffs and action
// histories deliberately don't depend on buildRiverTree or score.
const showdown=bb=>({bb});
const fold=bb=>({fold:bb});
const decide=(actor,actions)=>({actor,actions});
const finish=(bettor,bet)=>decide(bettor,{
  fold:fold((bettor===0?-1:1)*(10+bet)),
  call:showdown(25),
});
const facing=(actor,bet)=>decide(actor,{
  fold:fold(actor===0?-10:10),
  call:showdown(10+bet),
  'raise:15':finish(1-actor,bet),
});
const tree=decide(0,{
  check:decide(1,{check:showdown(10),'bet:6':facing(0,6),'bet:9':facing(0,9)}),
  'bet:6':facing(1,6),
  'bet:9':facing(1,9),
});

// [OOP, IP, joint range weight, showdown sign for OOP] for As Kd 7c 4h 2s.
// AhKh/AhKc is blocked. A two-pair hand beats high card, while 4s4d
// beats both with trips. QsJs beats Tc8c at showdown.
const deals=[
  ['AhKh','4s4d',.4*.3,-1],
  ['AhKh','Tc8c',.4*.2,1],
  ['QsJs','AhKc',.7*.8,-1],
  ['QsJs','4s4d',.7*.3,-1],
  ['QsJs','Tc8c',.7*.2,1],
];
const totalWeight=deals.reduce((sum,d)=>sum+d[2],0);

test('multi-size river reach, EV and deviations agree with a hand-written all-in fixture',()=>{
  const epsilon=.000001;
  const result=solveTree({
    board:'As Kd 7c 4h 2s',pot:20,stack:15,betSizes:[6,9],raiseSizes:[15],maxRaises:2,
    oop:'AhKh:0.4 QsJs:0.7',ip:'AhKc:0.8 4s4d:0.3 Tc8c:0.2',iterations:150,
    locks:[
      {node:'r',combo:'AhKh',frequencies:[0,1,0]},
      {node:'r',combo:'QsJs',frequencies:[.2,.3,.5]},
      {node:'r.2',combo:'*',frequencies:[.45,.55-epsilon,epsilon]},
    ],
  });
  expect(result.matchups).toBe(deals.length);
  const byId=new Map(result.nodes.map(n=>[n.id,n]));
  const mapped=new Map();
  function bind(model,id){
    const node=byId.get(id);
    mapped.set(model,node);
    if(!model.actions){
      expect(node.terminal).toBe(model.fold===undefined?'showdown':'fold');
      return;
    }
    expect(node.actor).toBe(model.actor);
    expect(node.actions.map(a=>a.key)).toEqual(Object.keys(model.actions));
    for(const a of node.actions)bind(model.actions[a.key],a.child);
  }
  bind(tree,result.root);
  expect(mapped.size).toBe(result.nodes.length);

  const row=(model,combo)=>mapped.get(model).hands.find(x=>x.combo===combo);
  const freq=(model,deal,k)=>row(model,deal[model.actor])?.frequencies[k]??1/Object.keys(model.actions).length;
  function play(model,deal,choices){
    if(!model.actions)return model.fold??model.bb*deal[3];
    const children=Object.values(model.actions);
    if(choices?.has(model))return play(children[choices.get(model)],deal,choices);
    return children.reduce((v,c,k)=>v+freq(model,deal,k)*play(c,deal,choices),0);
  }
  const oopEV=deals.reduce((v,d)=>v+d[2]*play(tree,d),0)/totalWeight;
  expect(result.oopValue).toBeCloseTo(oopEV,10);

  // Compare reaches and action EV using conditional deal weights for each
  // full history. Counterfactual EV omits all of the acting player's own
  // earlier actions even when those actions made their actual reach zero.
  function verify(model,history=[]){
    if(!model.actions)return;
    const node=mapped.get(model), children=Object.values(model.actions);
    let nodeReach=0;
    const actionMass=children.map(()=>0);
    for(const combo of new Set(deals.map(d=>d[model.actor]))){
      const compatible=deals.filter(d=>d[model.actor]===combo);
      const weights=(skipOwn)=>compatible.map(d=>history.reduce(
        (w,[p,k])=>skipOwn&&p.actor===model.actor?w:w*freq(p,d,k),d[2]/totalWeight));
      const actual=weights(false).reduce((a,b)=>a+b,0);
      const cf=weights(true), cfMass=cf.reduce((a,b)=>a+b,0);
      const rr=row(model,combo);
      nodeReach+=actual;
      if(cfMass===0){expect(rr).toBeUndefined();continue;}
      expect(rr.reach).toBeCloseTo(actual,12);
      for(const [k,child] of children.entries()){
        const ev=compatible.reduce((v,d,i)=>v+cf[i]*play(child,d),0)/cfMass;
        expect(rr.ev[k]).toBeCloseTo((model.actor===0?1:-1)*ev,10);
        actionMass[k]+=actual*rr.frequencies[k];
      }
    }
    expect(node.reach).toBeCloseTo(nodeReach,12);
    children.forEach((child,k)=>{
      if(nodeReach>0)expect(node.actions[k].frequency).toBeCloseTo(actionMass[k]/nodeReach,10);
      else expect(node.actions[k].frequency).toBeNull();
      verify(child,[...history,[model,k]]);
    });
  }
  verify(tree);
  const rare=tree.actions['bet:9'].actions['raise:15'];
  expect(mapped.get(rare).reach).toBeGreaterThan(0);
  expect(mapped.get(rare).reach).toBeLessThan(epsilon);
  expect(row(rare,'AhKh').reach).toBe(0);
  expect(row(rare,'AhKh').ev[0]).toBeCloseTo(-19,10);
  expect(row(rare,'AhKh').ev[1]).toBeCloseTo(-5,10);

  // Enumerate complete pure action assignments per private hand.
  // Maximize only after expectation across compatible opponent hands.
  // For constrained BR, locked nodes retain their specified mixtures.
  function best(target,constrained){
    const sign=target===0?1:-1;
    return [...new Set(deals.map(d=>d[target]))].reduce((v,combo)=>{
      const compatible=deals.filter(d=>d[target]===combo);
      const decisions=[...mapped.keys()].filter(m=>m.actor===target&&
        !(constrained&&(m===tree||m===tree.actions['bet:9'])));
      const choices=new Map();
      function all(i){
        if(i===decisions.length)return compatible.reduce((s,d)=>s+d[2]*sign*play(tree,d,choices),0);
        const model=decisions[i];
        return Math.max(...Object.keys(model.actions).map((_,k)=>{
          choices.set(model,k);
          return all(i+1);
        }));
      }
      return v+all(0);
    },0)/totalWeight;
  }
  expect(result.nashConv).toBeCloseTo(best(0,false)+best(1,false),10);
  expect(result.constrainedNashConv).toBeCloseTo(best(0,true)+best(1,true),10);
  expect(result.nashConv).toBeGreaterThan(result.constrainedNashConv);
});
