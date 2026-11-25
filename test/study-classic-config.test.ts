import {expect,test} from 'bun:test';
import {classicStudyConfigChanges as changes} from '../app/actions/study/public/classic-config.ts';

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
  const js=await Bun.file(new URL('../app/actions/public/workbench.js',import.meta.url)).text();
  expect(js).toMatch(/const studyInputChanged=\(\)=>\{[\s\S]*?syncClassicConfigNotice\(\);[\s\S]*?solver\.addEventListener\('input',studyInputChanged\)/);
  expect(js).toContain("if(syncClassicConfigNotice())return");
  expect(js).toContain("const activeRange=variant==='ranges'?rangeStats(study.config[source],study.config.board):null");
});

async function classicHarness(){
  const js=await Bun.file(new URL('../app/actions/public/workbench.js',import.meta.url)).text();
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

test('return from a recorded Classic decision never overwrites unapplied edits or a newer request',async()=>{
  const js=await Bun.file(new URL('../app/actions/public/workbench.js',import.meta.url)).text();
  const src=js.slice(js.indexOf('async function restoreStudyOrigin('),js.indexOf("$('#settingsBtn').onclick="));
  const build=new Function('study','classicStudyConfigChanges','config','api','solver','page','loadStudy',`
    let navEpoch=0,run=0,savedStudyRevision=0;
    const treeStudy={revision:()=>0}, resolveRiverStudyNode=()=>true;
    const preset={}; const $=()=>preset;
    ${src}
    return {restoreStudyOrigin,newerEdit:()=>++savedStudyRevision};
  `);
  const archived={kind:'classic-custom-river-v1',config:{...applied,pot:18},nodeId:'ipFacingBet'};
  let draft={...applied,pot:24},readInvalid=false;
  const study={mode:'custom',config:applied,busy:false,street:'river'};
  const reads:string[]=[], pages:string[]=[];
  const solver={elements:Object.fromEntries([...Object.keys(applied),'lock'].map(k=>[k,{value:k==='pot'?24:null}]))};
  let finish!:(value:object)=>void;
  const {restoreStudyOrigin,newerEdit}=build(study,changes,()=>{if(readInvalid)throw Error('重复牌');return draft;},
    (path:string)=>{reads.push(path);return new Promise(resolve=>finish=resolve)},
    solver,(view:string,sub:string)=>pages.push(view+':'+sub),()=>{});
  await expect(restoreStudyOrigin(archived,()=>true)).rejects.toThrow('未应用的自定义参数（底池）');
  expect(reads).toEqual([]);
  expect(solver.elements.pot.value).toBe(24);
  expect(study.config.pot).toBe(20);
  expect(pages).toEqual([]);
  readInvalid=true;
  await expect(restoreStudyOrigin(archived,()=>true)).rejects.toThrow('格式不正确');
  readInvalid=false;
  study.busy=true;
  await expect(restoreStudyOrigin(archived,()=>true)).rejects.toThrow('正在计算自定义局面');
  expect(reads).toEqual([]);
  study.busy=false;draft={...applied};
  const pending=restoreStudyOrigin(archived,()=>true);
  expect(reads).toEqual(['solve']);
  newerEdit();draft={...applied,pot:26};solver.elements.pot.value=26;
  finish({});
  await expect(pending).rejects.toThrow('本次恢复已取消');
  expect(solver.elements.pot.value).toBe(26);
  expect(pages).toEqual([]);
  draft={...applied};
  const restore=restoreStudyOrigin(archived,()=>true);finish({});await restore;
  expect(solver.elements.pot.value).toBe(18);
  expect(study).toMatchObject({nodeId:'ipFacingBet',route:{river:{oop:1}}});
  expect(pages).toEqual(['study:study']);
});

test('Classic Strategy selects hands without writing the armed Ranges draft',async()=>{
  const js=await Bun.file(new URL('../app/actions/public/workbench.js',import.meta.url)).text();
  const matrix=js.slice(js.indexOf('function studyMatrix('),js.indexOf('const reportFilters='));
  const form={elements:{oop:{value:'AA'},ip:{value:'QQ'}}};
  const study={paint:'oop',mode:'custom',config:applied,chosen:null as string|null,weight:0.25};
  let revisions=0;
  const create=new Function('study','solver','onInput',`
    const grid=['AA','KK'], actionColor={}, matrixCursor={}, groups=()=>new Map();
    const colored=()=>'',pct=()=>'—',rangeStats=()=>new Map([['AA',{n:1,w:1}]]);
    const e=(tag,label,kind)=>({tag,label,kind,dataset:{},style:{},children:[],append(...els){this.children.push(...els);},setAttribute(){}});
    const btn=(label,onclick,kind)=>Object.assign(e('button',label,kind),{onclick});
    const aria=(el,pressed)=>el.pressed=pressed;
    const flex=(kind,...children)=>{const el=e('div',null,kind);el.append(...children);return el;};
    const renderStudy=()=>{}, studyInputChanged=onInput, studyActionHands=()=>[];
    let select;
    const enableMatrixKeyboard=(_cells,_columns,_cursor,action)=>select=action;
    ${matrix}
    return {studyMatrix, keyboard:i=>select(i)};
  `);
  const {studyMatrix,keyboard}=create(study,form,()=>++revisions);
  const strategy=studyMatrix({id:'oop',actions:[],hands:[]},'strategy');
  expect(strategy.children[0].dataset.paint).toBe('false');
  strategy.children[0].onclick();
  expect(study.chosen).toBe('AA');
  keyboard(1);
  expect(study.chosen).toBe('KK');
  expect(form.elements.oop.value).toBe('AA');
  expect(revisions).toBe(0);
  const ranges=studyMatrix({id:'oop',actions:[],hands:[]},'ranges').children[1];
  expect(ranges.children[0].dataset.paint).toBe('true');
  ranges.children[1].onclick();
  expect(form.elements.oop.value).toBe('AA, KK:0.25');
  expect(form.elements.ip.value).toBe('QQ');
  expect(revisions).toBe(1);
});
