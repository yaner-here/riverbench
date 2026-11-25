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
  expect(js).toMatch(/const studyInputChanged=\(\)=>\{[\s\S]*?syncClassicConfigNotice\(\);[\s\S]*?solver\.addEventListener\('input',studyInputChanged\)/);
  expect(js).toContain("if(syncClassicConfigNotice())return");
  expect(js).toContain("const activeRange=variant==='ranges'?rangeStats(study.config[source],study.config.board):null");
});

async function classicHarness(){
  const js=await Bun.file(new URL('../public/app.js',import.meta.url)).text();
  const slice=(start:string,end:string)=>js.slice(js.indexOf(start),js.indexOf(end));
  const state={mode:'custom',street:'river',config:applied,result:{tag:20},busy:false,route:{},terminal:''};
  let draft={...applied}, message='', started=0;
  const note={id:'studyDraftNotice',hidden:true,textContent:''};
  const button={disabled:false,onclick:()=>{},setAttribute(){},removeAttribute(){}};
  const solver={onsubmit:(_event:{preventDefault():void})=>{}};
  const requests=new Map<number,{resolve:(v:object)=>void,reject:(err:Error)=>void}>();
  const api=(_route:string,cfg:typeof applied)=>new Promise((resolve,reject)=>requests.set(cfg.pot,{resolve,reject}));
  const make=new Function('$','study','classicStudyConfigChanges','config','status','cache','api','practice','appendReport','page','getNode','solver',
    "const studyRoute='study';"+
    slice('function syncClassicConfigNotice()', 'function appendReport(')+
    slice('let run=0;','function defaultNode(')+
    slice("$('#practiceFromStudy').onclick=",'async function restoreStudyOrigin(')+
    slice('solver.onsubmit=','$(\'#resetScenario\').onclick=')+
    ';function syncSavedStudy(){} function stopOpeningSavedStudy(){} function renderStudy(){syncClassicConfigNotice();}return {syncClassicConfigNotice};');
  const {syncClassicConfigNotice}=make((s:string)=>s==='#studyDraftNotice'?note:button,state,changes,()=>({...draft}),
    (_:string,msg:string)=>{message=msg;},new Map(),api,{fromStudy(){started++;}},()=>{},()=>{},()=>({id:'oop'}),solver);
  const resolve=(pot:number)=>requests.get(pot)!.resolve({tag:pot,iterations:1600,matchups:2});
  return {state,note,button,edit(pot:number){draft={...draft,pot};syncClassicConfigNotice();},submit(){solver.onsubmit({preventDefault(){}});},resolve,
    fail(pot:number){requests.get(pot)!.reject(Error('连接失败'));},message:()=>message,draftPot:()=>draft.pot,started:()=>started};
}

test('submit retains and labels the old result, then commits the submitted snapshot rather than in-flight edits',async()=>{
  const h=await classicHarness();
  h.edit(24);h.submit();h.edit(20);
  expect(h.note.hidden).toBe(true);
  expect(h.button.disabled).toBe(true);
  h.edit(30);
  expect(h.state.result.tag).toBe(20);
  expect(h.note.textContent).toContain('底池 20 BB');
  h.button.onclick();expect(h.started()).toBe(0);
  h.resolve(24);await Promise.resolve();
  expect(h.draftPot()).toBe(30);
  expect(h.state.result.tag).toBe(24);
  expect(h.state.config.pot).toBe(24);
  expect(h.note.textContent).toContain('底池 24 BB');
  expect(h.button.disabled).toBe(true);
});

test('newer accepted request wins; a failed recompute retains its last valid snapshot and can be retried',async()=>{
  const h=await classicHarness();
  h.edit(24);h.submit();h.edit(30);h.submit();
  h.resolve(30);await Promise.resolve();
  h.resolve(24);await Promise.resolve();
  expect(h.state.result.tag).toBe(30);
  expect(h.state.config.pot).toBe(30);
  expect(h.button.disabled).toBe(false);
  h.button.onclick();expect(h.started()).toBe(1);
  h.edit(40);h.submit();
  h.fail(40);await Promise.resolve();
  expect(h.state.config.pot).toBe(30);
  expect(h.draftPot()).toBe(40);
  expect(h.message()).toContain('可检查参数后重试');
  expect(h.note.textContent).toContain('底池 30 BB');
  expect(h.button.disabled).toBe(true);
  h.submit();h.resolve(40);await Promise.resolve();
  expect(h.state.config.pot).toBe(40);
  expect(h.button.disabled).toBe(false);
});
