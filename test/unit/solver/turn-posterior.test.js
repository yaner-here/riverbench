import {test,expect} from 'bun:test';
import {turnPosterior} from '../../../app/data/reference/turn-posterior.js';
import {solveTurn} from '../../../app/data/reference/turn.js';

const leaf=id=>({id,kind:'terminal',actor:null,actions:[],hands:[]});
const fixture={
  root:'r',cfg:{board:'Qs Jh 7c 4d',oop:'AsKd:0.5 KhKc',ip:'AhAd:0.5 QdJc'},
  nodes:[
    {id:'r',kind:'decision',actor:0,actions:[{key:'check',label:'Check',child:'a'},{key:'bet',label:'Bet',child:'f'}],
      hands:[{combo:'AsKd',frequencies:[.25,.75]},{combo:'KhKc',frequencies:[.75,.25]}]},
    {id:'a',kind:'decision',actor:1,actions:[{key:'bet',label:'Bet',child:'b'},{key:'check',label:'Check',child:'g'}],
      hands:[{combo:'AhAd',frequencies:[.5,.5]},{combo:'QdJc',frequencies:[.2,.8]}]},
    {id:'b',kind:'chance',actor:null,actions:[
      {key:'deal:As',label:'As',card:'As',child:'as'},
      {key:'deal:2h',label:'2h',card:'2h',child:'2h'},
      {key:'deal:Kh',label:'Kh',card:'Kh',child:'kh'},
      {key:'deal:Kd',label:'Kd',card:'Kd',child:'kd'}]},
    leaf('f'),leaf('g'),leaf('as'),leaf('2h'),leaf('kh'),leaf('kd'),
  ],
};

test('normalize all legal weighted pairs and retain action and card likelihoods',()=>{
  const r=turnPosterior(fixture,'as',{pair:{oop:'Kc Kh',ip:'AdAh'}});
  expect(r.compatiblePairs).toBe(4);expect(r.pairsTotal).toBe(2);
  // As possible for KhKc only. For that holding, 3 of 4 candidate cards are legal.
  // Weight per pair: for AhAd multiply 1*.5*.75*.5/3; for QdJc 1*1*.75*.2/3.
  expect(r.reach).toBeCloseTo(0.05,12);
  expect(r.rows[0].posterior).toBeCloseTo(5/9,12);
  expect(r.rows[0].prior).toBeCloseTo(2/9,12);
  expect(r.rows[0].actionOOP).toBe(.75);expect(r.rows[0].actionIP).toBe(.5);
  expect(r.rows[0].chance).toBeCloseTo(1/3,12);
  expect(r.path[0].conditional).toBeCloseTo(7/12,12);
  expect(r.path[1].toReach).toBeCloseTo(7/40,12);
  expect(r.path[2].toReach).toBeCloseTo(r.reach,12);
  expect(r.traced.steps.map(s=>s.factor)).toEqual([.75,.5,1/3]);
  expect(r.traced.steps.at(-1).priorWeightedReach).toBeCloseTo(1/36,12);
  expect(r.traced.posterior).toBeCloseTo(5/9,12);
  const dead=turnPosterior(fixture,'as',{pair:{oop:'AsKd',ip:'AhAd'}});
  expect(dead.traced.steps.at(-1).reason).toBe('blocked-card');
  expect(dead.traced.steps.at(-1).legalCards).toBe(2);
  expect(dead.traced.posterior).toBe(0);
});

test('blocker coupling means exact joint differs from product of two normalized marginals',()=>{
  const model={...fixture,cfg:{...fixture.cfg,ip:'AhAd:0.5 AsQd'}};
  const r=turnPosterior(model,'r',{pair:{oop:'AsKd',ip:'AsQd'}});
  expect(r.reach).toBe(1);
  expect(r.compatiblePairs).toBe(3);
  const a=r.rows.find(x=>x.oop==='AsKd'&&x.ip==='AhAd');
  expect(a.posterior).toBeCloseTo(1/7,12);
  expect(a.marginalProduct).toBeCloseTo(3/49,12);
  expect(r.marginals.oop.reduce((s,x)=>s+x.probability,0)).toBeCloseTo(1,12);
  expect(r.marginals.ip.reduce((s,x)=>s+x.probability,0)).toBeCloseTo(1,12);
  expect(r.traced.compatible).toBe(false);
  expect(r.traced.posterior).toBe(0);
});

test('display filters and limiting do not renormalize and cannot bias a full-distribution sample',()=>{
  const all=turnPosterior(fixture,'as');
  const r=turnPosterior(fixture,'as',{ip:'Ad Ah',limit:1,sample:.9});
  expect(r.matchingPairs).toBe(1);
  expect(r.rows).toEqual([all.rows[0]]);
  expect(r.marginals).toEqual(all.marginals);
  expect(r.path).toEqual(all.path);
  expect(r.sampled).toEqual({oop:'KhKc',ip:'QdJc',posterior:all.rows[1].posterior});
  expect(turnPosterior(fixture,'as',{limit:0,sample:0}).sampled.ip).toBe('AhAd');
  expect(turnPosterior(fixture,'as',{limit:0}).rows).toHaveLength(0);
  expect(()=>turnPosterior(fixture,'as',{sample:1})).toThrow();
});

test('zero likelihood or missing needed policy cannot produce a fabricated distribution',()=>{
  const model={...fixture,cfg:{...fixture.cfg,oop:'AsKd'}};
  const r=turnPosterior(model,'as',{pair:{oop:'AsKd',ip:'AhAd'},sample:.6});
  expect(r.zeroReach).toBe(true);expect(r.reach).toBe(0);
  expect(r.pairsTotal).toBe(0);
  expect(r.rows).toEqual([]);expect(r.marginals).toEqual({oop:[],ip:[]});
  expect(r.path.at(-1).conditional).toBe(0);
  expect(r.traced.posterior).toBeNull();expect(r.sampled).toBeNull();
  const missing={...fixture,nodes:[{...fixture.nodes[0],hands:[]},...fixture.nodes.slice(1)]};
  expect(()=>turnPosterior(missing,'as')).toThrow(/缺少可达组合/);
});

test('reconstruct actual reach at every decision and deal along a solved 52-card branch',()=>{
  const solution=solveTurn({board:'Qs Jh 7c 4d',pot:8,stack:12,oop:'AsKd:0.5 KhKc',ip:'AhAd:0.5 QdJc',turnBets:[3],riverBets:[5],iterations:40});
  const by=new Map(solution.nodes.map(n=>[n.id,n]));
  const chance=solution.nodes.find(n=>n.kind==='chance'&&n.reach>0);
  const possible=chance.actions.find(a=>a.frequency>0);
  const dst=by.get(possible.child);
  const r=turnPosterior(solution,dst.id,{pair:{oop:'AsKd',ip:'AhAd'}});
  expect(r.reach).toBeCloseTo(dst.reach,12);
  expect(r.path.at(-1).conditional).toBeCloseTo(possible.frequency,12);
  expect(r.rows.reduce((s,row)=>s+row.posterior,0)).toBeCloseTo(1,12);
  expect(r.traced.steps.at(-1).legalCards).toBe(44);
});

test('all 48 public river siblings conserve called-turn mass using an independent compatible-deal table',()=>{
  const board='Qs Jh 7c 4d';
  const solution=solveTurn({board,pot:8,stack:22,oop:'AsKd:0.5 KhKc 9s8s:0.75',ip:'AhAd:0.5 AsQd:0.8 KcJc:0.6',turnBets:[3],riverBets:[5],iterations:40});
  const nodes=new Map(solution.nodes.map(n=>[n.id,n]));
  const root=nodes.get(solution.root);
  const edge=(n,key)=>n.actions.find(a=>a.key===key);
  const probability=(n,key,combo)=>n.hands.find(h=>h.combo===combo).frequencies[n.actions.indexOf(edge(n,key))];
  const bet=nodes.get(edge(root,'bet:3').child);
  const chance=nodes.get(edge(bet,'call').child);
  // Manually listed compatible private deals and their original weight products.
  // AsKd–AsQd shares As; KhKc–KcJc shares Kc. Neither enters the prior.
  const deals=[
    ['AsKd','AhAd',.25],['AsKd','KcJc',.30],
    ['KhKc','AhAd',.50],['KhKc','AsQd',.80],
    ['9s8s','AhAd',.375],['9s8s','AsQd',.60],['9s8s','KcJc',.45],
  ];
  const weight=3.275;
  const atCall=deals.map(([oop,ip,prior])=>({
    oop,ip,prior:prior/weight,
    mass:(prior/weight)*probability(root,'bet:3',oop)*probability(bet,'call',ip),
    blocked:new Set((oop+ip).match(/../g)),
  }));
  const expectedCall=atCall.reduce((sum,row)=>sum+row.mass,0);
  expect(chance.reach).toBeCloseTo(expectedCall,12);
  const deck=[...'23456789TJQKA'].flatMap(rank=>[...'cdhs'].map(suit=>rank+suit)).filter(card=>!board.split(' ').includes(card));
  expect(chance.actions.map(a=>a.card).sort()).toEqual(deck.slice().sort());
  const cumulativePairMass=new Map();
  let childMass=0, chanceProbability=0;
  for(const card of deck){
    const a=edge(chance,'deal:'+card), n=nodes.get(a.child);
    const expectedRows=atCall.filter(row=>!row.blocked.has(card))
      .map(row=>({...row,mass:row.mass/44}));
    const mass=expectedRows.reduce((sum,row)=>sum+row.mass,0);
    const posterior=turnPosterior(solution,n.id,{limit:10});
    expect(posterior.compatiblePairs).toBe(7);
    expect(posterior.pairsTotal).toBe(expectedRows.length);
    expect(posterior.reach).toBeCloseTo(mass,12);
    expect(n.reach).toBeCloseTo(mass,12);
    expect(a.frequency).toBeCloseTo(mass/expectedCall,12);
    expect(posterior.path.at(-1).conditional).toBeCloseTo(mass/expectedCall,12);
    for(const row of expectedRows){
      const actual=posterior.rows.find(x=>x.oop===row.oop&&x.ip===row.ip);
      expect(actual.chance).toBeCloseTo(1/44,12);
      expect(actual.posterior).toBeCloseTo(row.mass/mass,12);
      const key=row.oop+'/'+row.ip;
      cumulativePairMass.set(key,(cumulativePairMass.get(key)??0)+actual.posterior*posterior.reach);
    }
    childMass+=posterior.reach;
    chanceProbability+=a.frequency;
  }
  expect(chanceProbability).toBeCloseTo(1,12);
  expect(childMass).toBeCloseTo(expectedCall,12);
  for(const row of atCall)
    expect(cumulativePairMass.get(row.oop+'/'+row.ip)).toBeCloseTo(row.mass,12);

  // As blocks either side; a further OOP river bet must reweight the compatible
  // rows by the river policy, not merely reuse the river-deal posterior.
  const river=nodes.get(edge(chance,'deal:As').child);
  const facing=nodes.get(edge(river,'bet:5').child);
  const r=turnPosterior(solution,facing.id,{limit:10,ip:'AdAh'});
  const allowed=atCall.filter(row=>!row.blocked.has('As')).map(row=>({
    ...row,mass:row.mass/44*probability(river,'bet:5',row.oop),
  }));
  const toReach=allowed.reduce((sum,row)=>sum+row.mass,0);
  expect(r.path.map(step=>step.key)).toEqual(['bet:3','call','deal:As','bet:5']);
  expect(r.reach).toBeCloseTo(toReach,12);
  expect(facing.reach).toBeCloseTo(toReach,12);
  expect(r.pairsTotal).toBe(3);
  expect(r.matchingPairs).toBe(2);
  expect(r.rows.map(row=>row.ip)).toEqual(['AhAd','AhAd']);
  for(const hand of facing.hands){
    const handMass=allowed.filter(row=>row.ip===hand.combo).reduce((sum,row)=>sum+row.mass,0);
    expect(hand.reach).toBeCloseTo(handMass,12);
    expect(r.marginals.ip.find(row=>row.combo===hand.combo).probability).toBeCloseTo(handMass/toReach,12);
  }
  for(const row of r.rows){
    const match=allowed.find(x=>x.oop===row.oop&&x.ip===row.ip);
    expect(row.posterior).toBeCloseTo(match.mass/toReach,12);
  }
});
