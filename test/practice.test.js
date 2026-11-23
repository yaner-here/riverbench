import {test,expect} from 'bun:test';
import {cards} from '../src/poker.js';
import {pathToFileURL} from 'node:url';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
const source=(await Bun.file(new URL('../public/practice.js',import.meta.url)).text())
  .replace("'/poker.js'",JSON.stringify(pathToFileURL(import.meta.dir+'/../src/poker.js').href));
const temp=await mkdtemp(join(tmpdir(),'river-workbench-practice-'));
let makePracticeBoard,rangeComparison;
try {
  const moduleFile=join(temp,'practice.mjs');
  await Bun.write(moduleFile,source);
  ({makePracticeBoard,rangeComparison}=await import(moduleFile));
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
