import {expect,test} from 'bun:test';
import {summarizeRiverChance} from '../app/client/study/turn-study.js';
import {solveTurn} from '../src/solver-turn.js';

const cards=['As','9s','Kc','Qc'];
const stake={pot:20,stack:40};
const chance={...stake,kind:'chance',street:'turn',id:'chance',reach:.2,actions:cards.map((card,i)=>({card,frequency:[1,3,2,0][i]/6,child:'river-'+card}))};
function children(){
  return new Map(cards.slice(0,3).map((river,i)=>{
    const bet=[1,0,.5][i], id='river-'+river;
    return [id,{...stake,id,river,kind:'decision',street:'river',actor:0,reach:chance.reach*chance.actions[i].frequency,
      actions:[{key:'check',frequency:1-bet},{key:'bet:8',amount:8,frequency:bet}]}];
  }));
}
test('weights one chance path, preserving equal-board baseline, blocked boards and missing mass',()=>{
  const nodes=children();
  const first=summarizeRiverChance(chance,nodes);
  expect(first.actions[1].weighted).toBeCloseTo(1/3,12);
  expect(first.actions[1].plain).toBeCloseTo(.5,12);
  expect(first).toMatchObject({actor:0,covered:3,coveredMass:1,reachable:3,blocked:1,missing:0,terminal:0});
  nodes.delete('river-9s');
  const second=summarizeRiverChance(chance,nodes);
  expect(second).toMatchObject({covered:2,reachable:3,missing:1,blocked:1,terminal:0});
  expect(second.coveredMass).toBeCloseTo(.5,12);
  expect(second.actions[1].weighted).toBeCloseTo(2/3,12);
  const third=nodes.get('river-Kc');
  third.kind='terminal';
  const last=summarizeRiverChance(chance,nodes);
  expect(last).toMatchObject({covered:1,reachable:3,missing:1,blocked:1,terminal:1});
  expect(last.coveredMass).toBeCloseTo(1/6,12);
});
test('refuses fake probability distributions, duplicate boards or incompatible first decisions',()=>{
  const nodes=children();
  const edges=chance.actions.map(a=>({...a}));
  edges[0].frequency=0;
  expect(summarizeRiverChance({...chance,actions:edges},nodes)).toBeNull();
  edges[0].frequency=chance.actions[0].frequency;edges[1].card=edges[0].card;
  expect(summarizeRiverChance({...chance,actions:edges},nodes)).toBeNull();
  nodes.get('river-9s').actor=1;
  expect(summarizeRiverChance(chance,nodes)).toBeNull();
  nodes.get('river-9s').actor=0;nodes.get('river-9s').reach=9;
  expect(summarizeRiverChance(chance,nodes)).toMatchObject({missing:1,covered:2});
});
test('an actual joint CFR tree yields a different probability-weighted and equal-board summary',()=>{
  const result=solveTurn({board:'2s 7h Jd Qc',pot:18,stack:40,oop:'AsKd:0.35 9s8s',ip:'AcKh 9dTd:0.55',turnBets:[],riverBets:[8],iterations:20});
  const byId=new Map(result.nodes.map(n=>[n.id,n]));
  const parent=result.nodes.find(n=>n.kind==='chance');
  const report=summarizeRiverChance(parent,byId);
  expect(report.covered).toBe(48);
  expect(report.coveredMass).toBeCloseTo(1,12);
  expect(report.actions[1]).toMatchObject({label:'下注 8'});
  expect(report.actions[1].weighted).toBeCloseTo(.2775072418,8);
  expect(report.actions[1].plain).toBeCloseTo(.2994808323,8);
});
