import {expect,test} from 'bun:test';
import {buildRiverTree} from '../../../app/data/reference/river-model.js';
const build=(params={})=>buildRiverTree({pot:20,stack:40,betSizes:[5,10],raiseSizes:[10,15,20,30,40],maxRaises:2,...params});
const byID=t=>new Map(t.nodes.map(n=>[n.id,n]));
const findAction=(index,node,key)=>index.get(node.actions.find(a=>a.key===key)?.child);

test('normalizes candidate order, builds pre-order and accounts for contributions',()=>{
  const t=build({betSizes:[10,5,5,10]}), index=byID(t), r=index.get(t.root);
  expect(t.root).toBe('r');
  expect(r.actor).toBe(0);
  expect(r.actions.map(a=>a.key)).toEqual(['check','bet:5','bet:10']);
  const ip=findAction(index,r,'check');
  expect(ip.actor).toBe(1);
  expect(findAction(index,ip,'check')).toMatchObject({terminal:'showdown',actor:null,invested:[0,0],winner:null,actions:[]});
  const lead=findAction(index,r,'bet:10');
  expect(lead.invested).toEqual([10,0]);
  const raise=findAction(index,lead,'raise:20');
  expect(raise.invested).toEqual([10,20]);
  expect(raise.actions.find(a=>a.key==='raise:30').amount).toBe(20);
  expect(findAction(index,raise,'fold')).toMatchObject({terminal:'fold',invested:[10,20],winner:1});
  expect(findAction(index,raise,'call')).toMatchObject({terminal:'showdown',invested:[20,20],winner:null});
  const seen=new Set(), IDs=new Set();
  for(const n of t.nodes){
    if(n.id!=='r')expect(IDs.has(n.id)).toBe(true);
    expect(seen.has(n.id)).toBe(false);
    seen.add(n.id);
    for(const a of n.actions)IDs.add(a.child);
  }
});

test('excludes under-minimum raises except short all-in, clamps action after all-in',()=>{
  const t=build({stack:18,betSizes:[10,18],raiseSizes:[15,18]}), index=byID(t), r=index.get(t.root);
  const facing=findAction(index,r,'bet:10');
  expect(facing.actions.map(a=>a.key)).toEqual(['fold','call','raise:18']);
  const jam=findAction(index,facing,'raise:18');
  expect(jam.actions).toMatchObject([{key:'fold',amount:0},{key:'call',amount:8}]);
  expect(findAction(index,jam,'call').invested).toEqual([18,18]);
  expect(findAction(index,r,'bet:18').actions.map(a=>a.key)).toEqual(['fold','call']);
});
test('minimum raise uses increment from previous raise, and raise cap counts no opening bets',()=>{
  const t=build({stack:70,betSizes:[10],raiseSizes:[25,35,40,70]}), index=byID(t), r=index.get('r');
  const facing=findAction(index,r,'bet:10'), again=findAction(index,facing,'raise:25');
  expect(again.actions.map(a=>a.key)).toEqual(['fold','call','raise:40','raise:70']);
  expect(findAction(index,again,'raise:40').actions.map(a=>a.key)).toEqual(['fold','call']);
  const noRaise=build({maxRaises:0});
  expect(noRaise.nodes.find(n=>n.id==='r.1').actions.map(a=>a.key)).toEqual(['fold','call']);
});
test('decimal exact-threshold raises allowed; check-only configs supported',()=>{
  const t=build({stack:1,betSizes:[0.1],raiseSizes:[0.2,0.3],maxRaises:2}), i=byID(t);
  expect(findAction(i,findAction(i,i.get('r'),'bet:0.1'),'raise:0.2').actions.map(a=>a.key)).toEqual(['fold','call','raise:0.3']);
  expect(build({betSizes:[]}).nodes.map(x=>x.id)).toEqual(['r','r.0','r.0.0']);
});
test('invalid inputs reject rather than silently changing a configured abstraction',()=>{
  for(const opts of [{stack:0},{pot:Infinity},{betSizes:'10'},{betSizes:[41]},{raiseSizes:[null]},{raiseSizes:[] ,maxRaises:3.5},{maxRaises:4},{betSizes:Array(17).fill(1)}]){
    expect(()=>build(opts)).toThrow();
  }
});
test('public tree work is bounded even when each size list passes validation',()=>{
  const many=Array.from({length:16},(_,i)=>2**i);
  expect(()=>build({stack:many.at(-1),betSizes:many,raiseSizes:many,maxRaises:3})).toThrow('下注树过大');
});
