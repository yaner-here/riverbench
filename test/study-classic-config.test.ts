import {expect,test} from 'bun:test';
import {classicStudyConfigChanges as changes} from '../app/client/study/classic-config.ts';

const applied={street:'river',board:'As Kd 7c 4h 2s',pot:20,stack:100,bet:15,iterations:1600,position:'BTN',oop:'AA',ip:'QQ',lock:null};
test('draft changes are measured against the request that actually produced the retained result',()=>{
  let draft={...applied,bet:10,oop:'KK'};
  expect(changes('custom',applied,()=>draft)).toEqual(['下注尺寸','OOP 范围']);
  const submitted={...draft};
  draft={...draft,bet:12};
  expect(changes('custom',submitted,()=>draft)).toEqual(['下注尺寸']);
  draft={...submitted,oop:' KK '};
  expect(changes('custom',submitted,()=>draft)).toEqual([]);
});
test('invalid input is pending while an applied result exists; presets and absent results need no warning',()=>{
  const invalid=()=>{throw Error('duplicated card');};
  expect(changes('custom',applied,invalid)).toEqual(['参数尚未完整或格式不正确']);
  expect(changes('cash',applied,invalid)).toEqual([]);
  expect(changes('custom',null,invalid)).toEqual([]);
});
test('only river requests use the CFR count and node lock',()=>{
  const flop={...applied,street:'flop',board:'As Kd 7c'};
  expect(changes('custom',flop,()=>({...flop,iterations:2000,lock:{node:'oop',freq:.6}}))).toEqual([]);
  expect(changes('custom',applied,()=>({...applied,iterations:2000,lock:{node:'oop',freq:.6}}))).toEqual(['CFR 迭代','河牌节点锁']);
});
test('classic form updates the warning without redrawing the inputs and range matrix uses applied range',async()=>{
  const js=await Bun.file(new URL('../public/app.js',import.meta.url)).text();
  expect(js).toContain("solver.addEventListener('input',syncClassicConfigNotice)");
  expect(js).toContain("if(syncClassicConfigNotice())return");
  expect(js).toContain("const activeRange=variant==='ranges'?rangeStats(study.config[source],study.config.board):null");
});
