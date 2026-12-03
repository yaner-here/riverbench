import {test,expect} from 'bun:test';
import {cards} from '../../../app/data/public/poker.js';
import {buildTurnTree} from '../../../app/data/reference/turn-model.js';

const board=cards('As Kd 7c 4h');
const base={board,pot:20,stack:35,turnBets:[8,15],turnRaises:[24,33,35],riverBets:[8,15],riverRaises:[22,26,35],turnMaxRaises:1,riverMaxRaises:1};
const reduced={...base,riverDeck:cards('2s 2h')};
function indexes(tree){return new Map(tree.nodes.map(n=>[n.id,n]));}
function walk(tree,...keys){
  const by=indexes(tree);let n=by.get(tree.root);
  for(const k of keys){const a=n.actions.find(x=>x.key===k);expect(a).toBeDefined();n=by.get(a.child);}
  return n;
}

test('default chance is the 48 public-legal river cards, in stable unique preorder',()=>{
  const t=buildTurnTree({...base,turnBets:[],turnRaises:[],riverBets:[],riverRaises:[]});
  const chance=walk(t,'check','check');
  expect(chance.kind).toBe('chance');
  expect(chance.actions).toHaveLength(48);
  expect(chance.actions.every(x=>!board.includes(x.card))).toBe(true);
  expect(new Set(chance.actions.map(x=>x.card)).size).toBe(48);
  expect(t.nodes).toHaveLength(3+48*3);
  const pos=new Map(t.nodes.map((n,i)=>[n.id,i]));
  expect(pos.size).toBe(t.nodes.length);
  for(const n of t.nodes)for(const a of n.actions)expect(pos.get(a.child)).toBeGreaterThan(pos.get(n.id));
});
test('bet-call closes turn with accurate pot and remaining stack; river contributions and action amounts',()=>{
  const t=buildTurnTree(reduced);
  const c=walk(t,'bet:8','call');
  expect(c).toMatchObject({kind:'chance',actor:null,street:'turn',invested:[8,8],pot:36,stack:27});
  expect(c.actions.map(x=>x.key)).toEqual(['deal:2s','deal:2h']);
  const r=walk(t,'bet:8','call','deal:2s');
  expect(r).toMatchObject({kind:'decision',actor:0,street:'river',invested:[8,8],pot:36,stack:27,river:cards('2s')[0]});
  const raised=walk(t,'bet:8','call','deal:2s','bet:8','raise:26');
  expect(raised.invested).toEqual([16,34]);
  expect(raised.actions.find(x=>x.key==='call').amount).toBe(18);
  expect(walk(t,'bet:8','call','deal:2s','bet:8','raise:26','call')).toMatchObject({terminal:'showdown',invested:[34,34]});
  expect(walk(t,'bet:8','call','deal:2s','bet:8','raise:26','fold')).toMatchObject({terminal:'fold',winner:1,invested:[16,34]});
});
test('turn fold never deals; all-in call deals then settles with no river action',()=>{
  const t=buildTurnTree(reduced);
  expect(walk(t,'check','bet:8','fold')).toMatchObject({kind:'terminal',terminal:'fold',street:'turn',invested:[0,8],winner:1,actions:[]});
  const c=walk(t,'bet:8','raise:35','call');
  expect(c).toMatchObject({kind:'chance',invested:[35,35],pot:90,stack:0});
  expect(walk(t,'bet:8','raise:35','call','deal:2h')).toMatchObject({kind:'terminal',terminal:'showdown',street:'river',invested:[35,35],actions:[],pot:90,stack:0});
});
test('river sizes exceeding remaining stack are capped and deduplicated per completed turn branch',()=>{
  const t=buildTurnTree({...reduced,riverBets:[15,25,35]});
  const r=walk(t,'bet:8','raise:33','call','deal:2s');
  expect(r.actions.map(x=>x.key)).toEqual(['check','bet:2']);
  expect(r.actions[1].label).toBe('全下 2');
  expect(walk(t,'bet:8','raise:33','call','deal:2s','bet:2','call').invested).toEqual([35,35]);
});
test('valid input can close a pot above 100000 BB; original limit still validated',()=>{
  const t=buildTurnTree({...reduced,pot:100000,stack:100000,turnBets:[35000]});
  expect(walk(t,'bet:35000','call','deal:2s')).toMatchObject({pot:170000,stack:65000});
  expect(()=>buildTurnTree({...reduced,pot:100001})).toThrow();
});
test('invalid board, deck, configuration and oversized topology are rejected',()=>{
  for(const bad of [
    {board:[0,0,1,2]}, {board:Array(4)}, {riverDeck:Array(1)}, {riverDeck:[]}, {riverDeck:[board[0]]}, {riverDeck:['As']}, {riverDeck:[51,51]},
    {riverMaxRaises:4}, {riverBets:[40]},
  ])expect(()=>buildTurnTree({...reduced,...bad})).toThrow();
  expect(()=>buildTurnTree({...base,turnBets:[2,4,8,12,16],riverBets:[2,4,8,12,16],riverMaxRaises:3})).toThrow();
});
