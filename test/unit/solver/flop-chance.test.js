import {test,expect} from 'bun:test';
import {cards} from '../../../app/data/public/poker.js';
import {buildFlopTree} from '../../../app/data/reference/flop-model.js';
import {flopCheckdownEquity,prepareFlopChance} from '../../../app/data/reference/flop-chance.js';

const board=cards('2c 7d Jc'),oop=cards('As Ah'),ip=cards('Ks Kh');
test('real public topology gives exact 45 × 44 ordered pair-conditioned runouts with unit mass',()=>{
  const config={board,pot:10,stack:30};
  const chance=prepareFlopChance(config,oop,ip);
  const tree=buildFlopTree(config),by=new Map(tree.nodes.map(n=>[n.id,n]));
  const check=n=>by.get(n.actions.find(a=>a.key==='check').child);
  const turn=check(check(by.get(tree.root)));
  const blocked=new Set([...oop,...ip]),outcomes=new Set();
  let total=0,turnMass=0;
  for(const t of turn.actions){
    const p=chance.turnProbability(t.card);
    expect(p).toBe(blocked.has(t.card)?0:1/45);
    turnMass+=p;
    const r=check(check(by.get(t.child)));
    let conditional=0,legalCount=0;
    for(const a of r.actions){
      const q=chance.riverProbability(t.card,a.card);
      if(q===0)continue;
      if(t.card===a.card||blocked.has(a.card)||blocked.has(t.card)||board.includes(a.card)||q!==1/44){
        throw Error('Incorrect river weight or public/private card collision');
      }
      legalCount++;
      conditional+=q;
      total+=p*q;
      outcomes.add(t.card+':'+a.card);
    }
    expect(legalCount).toBe(p===0?0:44);
    expect(conditional).toBeCloseTo(p===0?0:1,12);
  }
  expect(chance.cards).toHaveLength(45);
  expect(outcomes.size).toBe(45*44);
  expect(turnMass).toBeCloseTo(1,12);
  expect(total).toBeCloseTo(1,12);
});

test('exact checkdown equity agrees with closed-form rank enumeration independent of the evaluator',()=>{
  // 2c 7d Jc with neither player holding clubs/diamonds cannot make a
  // straight or flush in two cards. KK wins iff the runout contains a K
  // and no A. Of the 43 non-aces, 41 are also non-kings. No tie is possible.
  const choose2=n=>n*(n-1)/2;
  const lose=2*(choose2(43)-choose2(41)),n=45*44;
  const a=flopCheckdownEquity({board},oop,ip);
  expect(a).toEqual({wins:n-lose,losses:lose,ties:0,runouts:n,equity:(n-lose)/n});
  const b=flopCheckdownEquity({board},ip,oop);
  expect(b).toEqual({wins:lose,losses:n-lose,ties:0,runouts:n,equity:lose/n});
  const chop=flopCheckdownEquity({board},cards('As Kh'),cards('Ah Ks'));
  expect(chop).toEqual({wins:0,losses:0,ties:n,runouts:n,equity:0.5});
});

test('reduced candidate deck renormalizes at both streets and rejects incompatible pairs',()=>{
  const config={board,runoutDeck:cards('As Ks 3c 4c 5c')};
  const chance=prepareFlopChance(config,oop,ip);
  const [a,b,c]=cards('3c 4c 5c'),blocked=cards('As')[0];
  expect(chance.cards).toEqual([a,b,c]);
  expect(chance.turnProbability(blocked)).toBe(0);
  expect(chance.turnProbability(a)).toBe(1/3);
  expect(chance.riverProbability(a,b)).toBe(1/2);
  expect(chance.riverProbability(a,a)).toBe(0);
  expect(chance.riverProbability(a,blocked)).toBe(0);
  expect(chance.riverProbability(blocked,b)).toBe(0);
  expect(chance.riverProbability(a,cards('Tc')[0])).toBe(0);
  expect(()=>prepareFlopChance({...config,runoutDeck:cards('As Ks 3c')},oop,ip)).toThrow(/不足两张/);
  expect(()=>prepareFlopChance(config,oop,cards('As Kh'))).toThrow(/冲突/);
  expect(()=>prepareFlopChance(config,oop,cards('2c Kh'))).toThrow(/冲突/);
  expect(()=>prepareFlopChance(config,Array(2),ip)).toThrow();
});
