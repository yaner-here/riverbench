import {test,expect} from 'bun:test';
import {solveTurn} from '../../../app/data/reference/turn.js';
import {cards,cardText,parseRange,score,deck,equity} from '../../../app/data/public/poker.js';
const cfg={board:'2s 7h Jd Qc',pot:18,stack:40,oop:'AsKd:0.35 9s8s',ip:'AcKh 9dTd:0.55',turnBets:[],riverBets:[8],iterations:700};
const combo=x=>cardText(x.a)+cardText(x.b);
function exhaustiveSolverResult(game,candidates){
  const cfg=game.cfg,board=cards(cfg.board),map=new Map(game.nodes.map(n=>[n.id,n]));
  const rs=[parseRange(cfg.oop,board),parseRange(cfg.ip,board)];
  const legal=(a,b)=>![a.a,a.b].some(c=>c===b.a||c===b.b);
  const scoreFor=(a,r)=>score([...board,...cards(r),a.a,a.b]);
  function value(id,a,b,side,policy){
    const n=map.get(id), pot=cfg.pot/2;
    if(n.kind==='terminal'){
      if(n.terminal==='fold')return (n.winner===0?1:-1)*(pot+n.invested[1-n.winner]);
      return Math.sign(scoreFor(a,n.river)-scoreFor(b,n.river))*(pot+n.invested[0]);
    }
    if(n.kind==='chance'){
      const blockers=[a.a,a.b,b.a,b.b].map(cardText), legal=candidates.filter(c=>!blockers.includes(c));
      return legal.reduce((x,c)=>x+value(n.actions.find(y=>y.card===c).child,a,b,side,policy)/legal.length,0);
    }
    const row=n.hands.find(h=>h.combo===combo(n.actor===0?a:b));
    if(n.actor===side&&policy.has(n.id))return value(n.actions[policy.get(n.id)].child,a,b,side,policy);
    const p=row?.frequencies??n.actions.map(()=>1/n.actions.length);
    return n.actions.reduce((x,j,i)=>x+p[i]*value(j.child,a,b,side,policy),0);
  }
  let norm=0,ev=0;
  for(const a of rs[0])for(const b of rs[1])if(legal(a,b)){norm+=a.w*b.w;ev+=a.w*b.w*value(game.root,a,b,null,new Map());}
  function br(side){
    const bests=rs[side].map(h=>{
      // Full legal policies are selected by own hand and public line, not by the actual opponent holding.
      const nodes=game.nodes.filter(n=>n.actor===side&&n.actions.length>1&&(!n.river||![h.a,h.b].map(cardText).includes(n.river)));
      const states=rs[1-side].filter(q=>legal(q,h));
      let max=-Infinity;const choices=new Map();
      function enumerate(k){
        if(k===nodes.length){
          const d=states.reduce((x,f)=>x+h.w*f.w*(side===0?value(game.root,h,f,0,choices):-value(game.root,f,h,1,choices)),0);
          max=Math.max(max,d);return;
        }
        const n=nodes[k];
        for(let i=0;i<n.actions.length;i++){choices.set(n.id,i);enumerate(k+1);}
      }
      enumerate(0);return max;
    });
    return bests.reduce((s,x)=>s+x,0)/norm;
  }
  return {ev:ev/norm,nash:br(0)+br(1)};
}

test('two-street exact best response checks off-path choices and private blockers in independent enumeration',()=>{
  const candidates=['As','Qd','3c'];
  const r=solveTurn(cfg,{riverDeck:candidates.map(c=>cards(c)[0])});
  const q=exhaustiveSolverResult(r,candidates);
  expect(r.oopValue).toBeCloseTo(q.ev,10);
  expect(r.nashConv).toBeCloseTo(q.nash,10);
  expect(r.legalRiversPerMatchup).toEqual({min:2,max:3});
  const chance=r.nodes.find(n=>n.kind==='chance');
  const asp=chance.actions.find(a=>a.card==='As');
  const next=r.nodes.find(n=>n.id===asp.child);
  expect(next.hands.some(h=>h.combo==='AsKd')).toBe(false);
  // As is possible only when the OOP combo is 9s8s, in which case there are 3 legal rivers.
  expect(asp.frequency).toBeCloseTo(1/(1.35*3),10);
  expect(chance.actions.reduce((s,a)=>s+a.frequency,0)).toBeCloseTo(1,11);
});
test('forced check-down on a real deck matches independently counted exact equity and deals 44 rivers',()=>{
  const r=solveTurn({...cfg,oop:'AsKd',ip:'AcKh',turnBets:[],riverBets:[],iterations:20});
  const ref=equity({hero:'AsKd',villain:'AcKh',board:cfg.board});
  expect(ref.total).toBe(44);expect(ref.exact).toBe(true);
  expect(r.oopValue).toBeCloseTo((ref.equity*2-1)*cfg.pot/2,12);
  const chance=r.nodes.find(n=>n.kind==='chance');
  expect(chance.actions.length).toBe(48);
  expect(r.legalRiversPerMatchup).toEqual({min:44,max:44});
  expect(chance.actions.filter(a=>a.frequency===0).map(a=>a.card).sort()).toEqual(['Ac','As','Kd','Kh']);
  expect(chance.actions.filter(a=>a.frequency>0).every(a=>Math.abs(a.frequency-1/44)<1e-12)).toBe(true);
  expect(r.nashConv).toBeCloseTo(0,11);
});
test('turn call retains commitments and doubles contribution into actual river pot; terminal mass sums to one',()=>{
  const r=solveTurn({...cfg,turnBets:[6],riverBets:[8],iterations:100});
  const chance=r.nodes.find(n=>n.kind==='chance'&&n.invested[0]===6);
  expect(chance.pot).toBe(30);expect(chance.stack).toBe(34);
  const child=r.nodes.find(n=>n.id===chance.actions[0].child);
  expect(child.street).toBe('river');expect(child.pot).toBe(30);expect(child.stack).toBe(34);
  expect(child.invested).toEqual([6,6]);
  expect(r.nodes.filter(x=>x.kind==='terminal').reduce((s,x)=>s+x.reach,0)).toBeCloseTo(1,10);
  expect(r.nodes.filter(x=>x.kind==='decision'&&x.reach>0).every(x=>Math.abs(x.actions.reduce((s,a)=>s+a.frequency,0)-1)<1e-9)).toBe(true);
});
test('resource bounds and physically impossible chance conditions are rejected before user-facing scores',()=>{
  expect(()=>solveTurn({...cfg,oop:'*',ip:'*',iterations:10000})).toThrow(/上限|过大/);
  expect(()=>solveTurn(cfg,{riverDeck:[cards('As')[0]]})).toThrow(/没有任何合法河牌/);
  expect(()=>solveTurn({...cfg,board:'As As 6d 7c'})).toThrow();
  expect(()=>solveTurn({...cfg,turnBets:[cfg.stack+1]})).toThrow();
});
