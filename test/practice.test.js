import {test,expect} from 'bun:test';
import {cards} from '../src/poker.js';
import {solveTree} from '../src/solver-tree.js';
import {pathToFileURL} from 'node:url';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
const source=(await Bun.file(new URL('../public/practice.js',import.meta.url)).text())
  .replace("'/poker.js'",JSON.stringify(pathToFileURL(import.meta.dir+'/../src/poker.js').href));
const temp=await mkdtemp(join(tmpdir(),'river-workbench-practice-'));
let makePracticeBoard,rangeComparison,summarizePractice,groupPracticeHands,normalizePracticeTree,gradePracticeChoice;
try {
  const moduleFile=join(temp,'practice.mjs');
  await Bun.write(moduleFile,source);
  ({makePracticeBoard,rangeComparison,summarizePractice,groupPracticeHands,normalizePracticeTree,gradePracticeChoice}=await import(moduleFile));
} finally {
  await rm(temp,{force:true,recursive:true});
}
test('an advancing drill preserves the three flop cards and never reuses either hero card',()=>{
  const turn=makePracticeBoard('As Kd 7c','turn','Ah Ks',()=>0);
  const river=makePracticeBoard(turn,'river','Ah Ks',()=>0);
  expect(cards(turn)).toHaveLength(4);
  expect(cards(river).slice(0,4)).toEqual(cards(turn));
  expect(cards(river)).toHaveLength(5);
  expect(cards(river).filter(x=>cards('Ah Ks').includes(x))).toEqual([]);
  expect(()=>makePracticeBoard('As Kd 7c','turn','As Ks')).toThrow('冲突');
});
test('range comparison weights each hand class by effective combo reach and ignores unedited cards',()=>{
  const rows=[{hand:'AKs',reach:0.3,p:0},{hand:'AKs',reach:0.1,p:1},{hand:'JJ',reach:0.6,p:1},{hand:'22',reach:0,p:1}];
  const out=rangeComparison(rows,{AKs:0.5,'22':1});
  expect(out.classes.get('AKs').freq).toBeCloseTo(0.25);
  expect(out.classes.get('JJ').user).toBeUndefined();
  expect(out.mean).toBeCloseTo(0.25);
  expect(out.coverage).toBeCloseTo(0.4);
  expect(out.n).toBe(1);
  expect(rangeComparison(rows,{}).mean).toBeNull();
});
test('statistics do not blend modeled river loss, earlier approximations, or unscored decisions',()=>{
  const result=summarizePractice([
    {street:'river',action:'过牌',loss:0.4,model:'河牌 CFR'},
    {street:'river',action:'过牌',loss:0.2,model:'河牌 CFR'},
    {street:'river',action:'过牌',loss:null,model:'河牌 CFR'},
    {street:'flop',action:'过牌',loss:1.2,model:'摊牌权益启发式'},
  ]);
  expect(result.map(g=>[g.street,g.count,g.solverCount,g.approxCount])).toEqual([['flop',1,0,1],['river',3,2,0]]);
  expect(result[0].approxLoss).toBe(1.2);
  expect(result[1].solverLoss/result[1].solverCount).toBeCloseTo(0.3);
});
test('filtering hand runs returns every decision from a matched run in street order',()=>{
  const rows=[
    {run:'a',combo:'AsKd',street:'river',board:'Ts 8c 2d 3s 4h',action:'跟注'},
    {run:'b',combo:'AsKd',street:'turn',board:'6s 8c 2d Th',action:'下注'},
    {run:'a',combo:'AsKd',street:'flop',board:'Ts 8c 2d',action:'过牌'},
  ];
  const result=groupPracticeHands(rows,'askd 跟注');
  expect(result).toHaveLength(1);
  expect(result[0].key).toBe('a');
  expect(result[0].decisions.map(r=>r.street)).toEqual(['flop','river']);
  expect(groupPracticeHands(rows,'askd')).toHaveLength(2);
});

test('tree drill consumes real multi-action nodes and grades against the best of every legal action',()=>{
  const solution=solveTree({board:'As Kd 7c 4h 2s',pot:20,stack:35,betSizes:[8,15],raiseSizes:[24,35],maxRaises:1,oop:'AhKh:0.4 QsJs',ip:'AdKc 4s4d:0.3',iterations:120});
  const original=solution.nodes.find(n=>n.id===solution.root);
  const node=normalizePracticeTree(original), hand=node.hands[0];
  expect(node.actions).toEqual(['过牌','下注 8','下注 15']);
  expect(node.actionKeys).toEqual(original.actions.map(a=>a.key));
  expect(hand.reach).toBeGreaterThan(0);
  const grade=gradePracticeChoice(node,hand,2);
  expect(grade.options.map(a=>a.frequency)).toEqual(hand.frequencies);
  expect(grade.selected.value).toBe(hand.ev[2]);
  expect(grade.loss).toBeCloseTo(Math.max(...hand.ev)-hand.ev[2]);
  expect(normalizePracticeTree(solution.nodes.find(n=>n.terminal))).toBeNull();
});
