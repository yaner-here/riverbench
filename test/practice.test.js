import {test,expect} from 'bun:test';
import {cards,parseRange} from '../src/poker.js';
import {solveTree} from '../src/solver-tree.js';
import {solve} from '../src/solver.js';
import {studyStreet} from '../src/street.js';
import {solveTurn} from '../src/solver-turn.js';
import {pathToFileURL} from 'node:url';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
const source=(await Bun.file(new URL('../app/client/practice/practice.js',import.meta.url)).text())
  .replace("'/poker.js'",JSON.stringify(pathToFileURL(import.meta.dir+'/../src/poker.js').href));
const temp=await mkdtemp(join(tmpdir(),'river-workbench-practice-'));
let practiceMultiRangeContext,multiRangeComparison,multiRangeDraftCsv,prepareTrainingHistoryImport,summarizeDrillPerformance,writeDrillPresets,prepareDrillImport,makePracticeBoard,rangeComparison,summarizePractice,practiceStatsCohort,groupPracticeHands,normalizePracticeTree,gradePracticeChoice,mountPractice,captureRiverTreeOrigin,readRiverStudyOrigin,resolveRiverStudyNode,captureJointStudyOrigin,resolveJointStudyNode;
try {
  const moduleFile=join(temp,'practice.mjs');
  await Bun.write(moduleFile,source);
  ({practiceMultiRangeContext,multiRangeComparison,multiRangeDraftCsv,prepareTrainingHistoryImport,summarizeDrillPerformance,writeDrillPresets,prepareDrillImport,makePracticeBoard,rangeComparison,summarizePractice,practiceStatsCohort,groupPracticeHands,normalizePracticeTree,gradePracticeChoice,mountPractice,captureRiverTreeOrigin,readRiverStudyOrigin,resolveRiverStudyNode,captureJointStudyOrigin,resolveJointStudyNode}=await import(moduleFile));
} finally {
  await rm(temp,{force:true,recursive:true});
}
function expectBackupRoundTrip(serialized){
  const rows=JSON.parse(serialized);
  expect(rows.length).toBeGreaterThan(0);
  expect(prepareTrainingHistoryImport(serialized,[])).toEqual({added:rows,duplicates:0,conflicts:0,invalid:0});
  expect(prepareTrainingHistoryImport(serialized,rows)).toEqual({added:[],duplicates:rows.length,conflicts:0,invalid:0});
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


class Node{
  constructor(tag){this.tag=tag;this.children=[];this.attrs={};this.style={};this.text='';}
  append(...children){this.children.push(...children);}
  prepend(...children){this.children.unshift(...children);}
  replaceChildren(...children){this.children=children;}
  set textContent(text){this.text=text;this.children=[];}
  get textContent(){return this.text+this.children.map(x=>x.textContent).join('');}
  setAttribute(k,v){this.attrs[k]=v;}
  querySelector(tag){
    const attr=tag.match(/^\[(aria-label|data-range-focus)="([^"]+)"\]$/);
    return find(this,n=>attr?n.attrs[attr[1]]===attr[2]:n.tag===tag);
  }
  focus(){this.focused=true;this.onfocus?.();}
}
const all=(root,match)=>[...(match(root)?[root]:[]),...root.children.flatMap(n=>all(n,match))];
const find=(root,match)=>all(root,match)[0];
const press=(root,label)=>{const b=find(root,n=>n.tag==='button'&&n.textContent===label);expect(b).toBeDefined();return b.onclick();};
const row=(root,name)=>find(root,n=>n.tag==='tr'&&n.children[0]?.textContent===name);
const input=(root,value)=>{const n=find(root,n=>n.tag==='input'&&n.maxLength===48&&n.placeholder===undefined);n.value=value;n.oninput();};
const set=(root,name,value)=>{const n=find(root,n=>n.attrs['aria-label']===name);n.value=value;n.onchange();};
const sessionRounds=root=>all(root,n=>n.tag==='details'&&n.className==='rw-p-session-round');
function expandSession(root,index=0){
  const n=sessionRounds(root)[index];expect(n.children[0].tag).toBe('summary');n.open=true;n.ontoggle();return n;
}

test('ordinary Trainer keeps its setup across Study navigation until explicitly adopting the new setup',async()=>{
  const oldDoc=globalThis.document,oldStorage=globalThis.localStorage;
  const head=new Node('head'),root=new Node('main'),mem=new Map(),requests=[];
  const a={board:'As Kd 7c 4h 2s',pot:20,stack:45,bet:8,iterations:20,oop:'AhAc',ip:'KhKc',position:'BTN'};
  const b={...a,pot:30,bet:12,oop:'QsQc'};
  let config=a,blockReplacement=false;
  globalThis.document={head,createElement:t=>new Node(t),querySelector:s=>find(head,n=>'#'+n.id===s)};
  globalThis.localStorage={getItem:k=>mem.get(k),setItem:(k,v)=>mem.set(k,v)};
  try{
    const ui=mountPractice(root,{getStudy:()=>({street:'river',node:'oop',config}),api:async(route,cfg)=>{
      expect(route).toBe('solve');requests.push(cfg);
      if(blockReplacement&&cfg.pot===30)throw Error('变更未成功');
      return solve(cfg);
    }});
    ui.sync();ui.open('drill');await press(root,'抽一题');press(root,'过牌');
    ui.open('play');config=b;ui.sync();ui.open('drill');
    await press(root,'下一题');
    expect(requests.map(({pot,bet,oop})=>[pot,bet,oop])).toEqual([[20,8,'AhAc'],[20,8,'AhAc']]);
    expect(root.textContent).toContain('底池 20 BB');
    press(root,'训练设置');blockReplacement=true;
    await press(root,'用当前 Study 参数重新抽题');
    expect(root.textContent).toContain('变更未成功');
    expect(root.textContent).toContain('底池 20 BB');
    expect(find(root,n=>n.textContent==='用当前 Study 参数重新抽题'&&n.tag==='button').focused).toBe(true);
    blockReplacement=false;await press(root,'用当前 Study 参数重新抽题');
    expect(requests.at(-1)).toMatchObject({pot:30,bet:12,oop:'QsQc'});
    expect(root.textContent).toContain('底池 30 BB');
    press(root,'过牌');await press(root,'下一题');
    expect(requests.at(-1)).toMatchObject({pot:30,bet:12,oop:'QsQc'});
    expect(JSON.parse(mem.get('rw-v02-drill-history')).map(r=>r.pot)).toEqual([30,20]);
  }finally{globalThis.document=oldDoc;globalThis.localStorage=oldStorage;}
});

test('deleting a loaded saved drill preserves the live hand, unrevealed feedback and repeat setup',async()=>{
  const oldDoc=globalThis.document,oldStorage=globalThis.localStorage;
  const presetKey='rw-v02-drill-presets',historyKey='rw-v02-drill-history',head=new Node('head'),root=new Node('main');
  const preset={id:'sole-preset',name:'删除测试',street:'river',nodeID:'oop',feedback:'manual',
    config:{board:'As Kd 7c 4h 2s',pot:12,stack:25,bet:6,iterations:20,oop:'AhAc',ip:'KhKc'}};
  const mem=new Map([[presetKey,JSON.stringify([preset])]]);
  const solves=[];
  globalThis.document={head,createElement:t=>new Node(t),querySelector:s=>find(head,n=>'#'+n.id===s)};
  globalThis.localStorage={getItem:k=>mem.get(k),setItem:(k,v)=>mem.set(k,v)};
  try{
    const ui=mountPractice(root,{api:async(route,cfg)=>{expect(route).toBe('solve');solves.push(cfg);return solve(cfg);}});
    ui.open('presets');press(row(root,preset.name),'使用');
    await press(root,'抽一题');press(root,'过牌');
    const history=mem.get(historyKey);
    expect(root.textContent).toContain('显示参考答案');
    ui.open('presets');press(row(root,preset.name),'删除');
    expect(root.textContent).toContain('不会中断 Trainer 中已加载的训练');
    press(row(root,preset.name),'确认删除');
    expect(JSON.parse(mem.get(presetKey))).toEqual([]);
    expect(mem.get(historyKey)).toBe(history);
    expect(find(root,n=>n.tag==='button'&&n.textContent==='继续决策训练').focused).toBe(true);
    press(root,'继续决策训练');
    expect(root.textContent).toContain('这个预设不在保存列表中');
    expect(root.textContent).toContain('显示参考答案');
    expect(solves).toHaveLength(1);
    press(root,'显示参考答案');
    await press(root,'下一题');expect(solves).toHaveLength(2);
    expect(solves[1]).toEqual(solves[0]);
    expect(mem.get(historyKey)).toBe(history);
    expect(JSON.parse(mem.get(presetKey))).toEqual([]);
    press(root,'退出预设，跟随研究局面');
    expect(root.textContent).not.toContain('已加载训练预设');
  }finally{globalThis.document=oldDoc;globalThis.localStorage=oldStorage;}
});

test('Drills copies and edits a preset independently and replay retains the configuration used',async()=>{
  const oldDoc=globalThis.document, oldStorage=globalThis.localStorage;
  const stored='rw-v02-drill-presets', history='rw-v02-drill-history', head=new Node('head');
  const original={name:'原预设',street:'river',nodeID:'oop',feedback:'instant',config:{board:'As Kd 7c 4h 2s',pot:12,stack:25,bet:6,iterations:20,oop:'AhAc',ip:'KhKc'}};
  const mem=new Map([[stored,JSON.stringify([original])]]);
  let failWrites=false;
  globalThis.document={head,createElement:t=>new Node(t),querySelector:s=>find(head,n=>'#'+n.id===s)};
  globalThis.localStorage={getItem:k=>mem.get(k),setItem:(k,v)=>{if(failWrites)throw Error('quota');mem.set(k,v);}};
  const json=k=>JSON.parse(mem.get(k));
  const boot=()=>{const root=new Node('main');const ui=mountPractice(root,{api:async(route,cfg)=>{expect(route).toBe('solve');return solve(cfg);}});return {root,ui};};
  try{
    let {root,ui}=boot();ui.open('presets');
    press(row(root,'原预设'),'复制');
    input(root,'原预设');press(root,'保存副本');
    expect(root.textContent).toContain('已有同名预设');
    expect(json(stored)).toEqual([original]);
    input(root,'我的副本');set(root,'预设反馈','manual');
    failWrites=true;press(root,'保存副本');
    expect(root.textContent).toContain('未保存更改');
    expect(json(stored)).toEqual([original]);
    failWrites=false;press(root,'保存副本');
    const copy={...original,name:'我的副本',feedback:'manual',id:json(stored)[1].id};
    expect(copy.id).toMatch(/^[a-f0-9-]{36}$/);
    expect(json(stored)).toEqual([original,copy]);
    press(row(root,copy.name),'使用');
    await press(root,'抽一题');press(root,'过牌');
    expect(root.textContent).toContain('显示参考答案');
    expect(json(history)[0].drill).toEqual(copy);
    expectBackupRoundTrip(mem.get(history));
    ui.open('presets');
    press(row(root,copy.name),'编辑');input(root,'后来改名');
    set(root,'预设起始街道','flop');set(root,'预设决策节点','ipFacingBet');set(root,'预设反馈','instant');
    press(root,'保存修改');
    expect(json(stored)).toEqual([original,{...copy,name:'后来改名',street:'flop',nodeID:'ipFacingBet',feedback:'instant'}]);
    ({root,ui}=boot());ui.open('presets');
    press(row(root,'原预设'),'统计');
    expect(root.textContent).toContain('这个预设还没有可归属');
    press(root,'关闭训练统计');
    expect(find(row(root,'原预设'),n=>n.attrs['aria-label']==='查看训练统计 原预设').focused).toBe(true);
    press(row(root,'后来改名'),'统计');
    expect(root.textContent).toContain('后来改名 · 训练统计');
    expect(root.textContent).toContain('1 轮 · 1 个决策');
    expect(root.textContent).toContain('CFR 模型损失1');
    expect(find(root,n=>n.id==='rw-drill-statistics-heading').focused).toBe(true);
    ui.open('hands');
    expect(root.textContent).toContain('当时的预设：我的副本 · 河牌 · 手动揭示');
    expect(root.textContent).not.toContain('后来改名');
    const source=find(root,n=>n.tag==='details'&&n.className==='rw-p-decision-source');
    expect(source.open).toBe(false);
    expect(source.textContent).toContain('模型版本river-cfr-2');
    expect(source.textContent).toContain('CFR 迭代20');
    expect(source.textContent).toContain('当时的预设起始设置');
    expect(source.textContent).toContain('底池／有效筹码12 BB ／ 25 BB');
    expect(source.textContent).toContain('OOP 范围AhAcIP 范围KhKc');
    expect(source.textContent).not.toContain('原 Study 求解输入');
    expect(json(history)[0].drill).toEqual(copy);
  }finally{globalThis.document=oldDoc;globalThis.localStorage=oldStorage;}
});


test('Drill statistics never join by name or inherited recipe, and never mix losses',()=>{
  const id=crypto.randomUUID(), rival=crypto.randomUUID(), current={name:'现在',id};
  const source={name:'旧名',id};
  const first={drill:source,street:'river',model:'河牌 CFR',loss:0,run:'combined'};
  const second={drill:source,street:'flop',model:'摊牌权益启发式',loss:1.5,run:'combined'};
  const third={drill:source,street:'river',model:'other',loss:99};
  const entries=[first,second,third,{...first,drill:{name:'现在',id:rival}},{...first,drill:{name:'现在'}},null];
  const report=summarizeDrillPerformance(entries,current);
  expect(report.rows).toEqual([first,second,third]);
  expect(report.rounds).toBe(2);
  expect(report.cfr).toEqual({count:1,total:0});
  expect(report.approx).toEqual({count:1,total:1.5});
  expect(report.unscored.count).toBe(1);
  expect(summarizeDrillPerformance(entries,{name:'现在'}).rows).toEqual([]);
});


test('Drills separates source and type empty states and never replaces or reorders unsaved entries',()=>{
  const oldDoc=globalThis.document,oldStorage=globalThis.localStorage;
  const head=new Node('head'),root=new Node('main'),key='rw-v02-drill-presets';
  const mem=new Map();let writable=true;
  globalThis.document={head,createElement:t=>new Node(t),querySelector:s=>find(head,n=>'#'+n.id===s)};
  globalThis.localStorage={getItem:k=>mem.get(k),setItem:(k,v)=>{if(!writable)throw Error('quota');mem.set(k,v);}};
  const saved=()=>JSON.parse(mem.get(key)??'[]');
  const names=()=>all(root,n=>n.tag==='tbody').flatMap(n=>n.children.map(r=>r.children[0].textContent));
  try{
    const ui=mountPractice(root,{api:()=>{throw Error('Preset management must not invoke a solver');}});
    ui.open('presets');
    expect(root.textContent).toContain('还没有保存的训练');
    expect(find(root,n=>n.tag==='button'&&n.textContent==='Import drill · 导入').disabled).toBeUndefined();
    expect(find(root,n=>n.tag==='button'&&n.textContent==='导出本地预设').disabled).toBe(true);
    press(root,'Create new Drill · 新建');input(root,'翻牌');set(root,'预设起始街道','flop');
    press(root,'保存训练');expect(names()).toEqual(['翻牌']);expect(saved()[0].street).toBe('flop');
    press(root,'Create new Drill · 新建');input(root,'翻牌');press(root,'保存训练');
    expect(root.textContent).toContain('已有同名预设');expect(saved()).toHaveLength(1);
    input(root,'转牌');set(root,'预设起始街道','turn');press(root,'保存训练');
    set(root,'训练预设类型','river');expect(root.textContent).toContain('当前类型没有训练。');
    expect(find(root,n=>n.tag==='button'&&n.textContent==='Rearrange · 排序').disabled).toBe(true);
    set(root,'训练预设类型','all');press(root,'Rearrange · 排序');
    writable=false;press(row(root,'转牌'),'上移');expect(names()).toEqual(['翻牌','转牌']);
    expect(root.textContent).toContain('未保存更改');
    writable=true;press(row(root,'转牌'),'上移');expect(names()).toEqual(['转牌','翻牌']);
    expect(saved().map(x=>x.name)).toEqual(names());
    press(root,'完成排序');press(row(root,'翻牌'),'删除');expect(saved()).toHaveLength(2);
    press(row(root,'翻牌'),'取消删除');expect(saved()).toHaveLength(2);
    press(row(root,'翻牌'),'删除');press(row(root,'翻牌'),'确认删除');
    expect(saved()).toHaveLength(1);expect(names()).toEqual(['转牌']);
  }finally{globalThis.document=oldDoc;globalThis.localStorage=oldStorage;}
});

test('Drills restores reorder focus across boundaries and persists one-step undo on retry',()=>{
  const oldDoc=globalThis.document,oldStorage=globalThis.localStorage;
  const head=new Node('head'),root=new Node('main'),key='rw-v02-drill-presets';
  const original=['A','B','C'].map(name=>({name,street:'river',nodeID:'oop',feedback:'instant',config:{}}));
  const mem=new Map([[key,JSON.stringify(original)]]);let writable=true;
  globalThis.document={head,createElement:t=>new Node(t),querySelector:s=>find(head,n=>'#'+n.id===s)};
  globalThis.localStorage={getItem:k=>mem.get(k),setItem:(k,v)=>{if(!writable)throw Error('quota');mem.set(k,v);}};
  const saved=()=>JSON.parse(mem.get(key)).map(p=>p.name);
  const visual=target=>all(target,n=>n.tag==='tbody').flatMap(n=>n.children.map(r=>r.children[0].textContent));
  const control=label=>find(root,n=>n.tag==='button'&&(n.attrs['aria-label']??n.textContent)===label);
  try{
    const options={api:()=>{throw Error('Preset order must not invoke a solver');}};
    mountPractice(root,options).open('presets');
    press(root,'Rearrange · 排序');expect(control('完成排序').focused).toBe(true);
    expect(control('撤销上次移动').disabled).toBe(true);
    press(row(root,'C'),'上移');
    expect(control('上移 C').focused).toBe(true);expect(saved()).toEqual(['A','C','B']);
    press(row(root,'C'),'上移');
    expect(control('上移 C').disabled).toBe(true);
    expect(control('下移 C').focused).toBe(true);expect(saved()).toEqual(['C','A','B']);
    expect(root.textContent).toContain('C 已移至第 1 / 3 位');
    writable=false;press(root,'撤销上次移动');
    expect(control('撤销上次移动').focused).toBe(true);
    expect(saved()).toEqual(['C','A','B']);expect(visual(root)).toEqual(saved());
    expect(root.textContent).toContain('未保存更改');
    writable=true;press(root,'撤销上次移动');
    expect(control('上移 C').focused).toBe(true);
    expect(control('撤销上次移动').disabled).toBe(true);
    expect(saved()).toEqual(['A','C','B']);expect(visual(root)).toEqual(saved());
    expect(root.textContent).toContain('C 回到第 2 / 3 位');
    press(root,'完成排序');expect(control('Rearrange · 排序').focused).toBe(true);
    const reloaded=new Node('main');mountPractice(reloaded,options).open('presets');
    expect(visual(reloaded)).toEqual(['A','C','B']);
  }finally{globalThis.document=oldDoc;globalThis.localStorage=oldStorage;}
});

test('Drills opens the current Trainer setup, cancels unsaved edits, and restores the precise control',()=>{
  const oldDoc=globalThis.document,oldStorage=globalThis.localStorage;
  const head=new Node('head'),root=new Node('main'),key='rw-v02-drill-presets';
  const setup={board:'As Kd 7c 4h 2s',pot:16};
  const origin={name:'原训练「A」',street:'river',nodeID:'oop',feedback:'instant',config:setup};
  const mem=new Map([[key,JSON.stringify([origin])]]);
  globalThis.document={head,createElement:t=>new Node(t),querySelector:s=>find(head,n=>'#'+n.id===s)};
  globalThis.localStorage={getItem:k=>mem.get(k),setItem:(k,v)=>mem.set(k,v)};
  const getByLabel=label=>find(root,n=>n.attrs['aria-label']===label);
  const nameInput=()=>find(root,n=>n.tag==='input'&&n.maxLength===48);
  const saved=()=>JSON.parse(mem.get(key));
  try{
    const ui=mountPractice(root,{api:()=>{throw Error('Opening and editing do not solve');}});
    press(root,'保存当前训练设置');
    expect(getByLabel('新建训练')).toBeDefined();
    expect(nameInput().focused).toBe(true);
    press(root,'取消');expect(getByLabel('Create new Drill · 新建').focused).toBe(true);
    expect(saved()).toEqual([origin]);
    press(row(root,origin.name),'编辑');
    input(root,'不应保存');
    let handled=0;
    getByLabel('编辑预设').onkeydown({key:'Escape',preventDefault(){handled++;},stopPropagation(){handled++;}});
    expect(handled).toBe(2);
    expect(getByLabel('编辑 '+origin.name).focused).toBe(true);
    expect(saved()).toEqual([origin]);
    press(row(root,origin.name),'复制');press(root,'保存副本');
    expect(getByLabel('打开训练 '+origin.name+'（副本）').focused).toBe(true);
    press(row(root,origin.name),'使用');
    expect(root.textContent).toContain('已加载训练预设：'+origin.name);
    ui.open('presets');
    press(row(root,origin.name),'编辑');input(root,'退出未提交');
    ui.open('stats');ui.open('presets');
    expect(getByLabel('编辑预设')).toBeUndefined();
    expect(saved().map(p=>p.name)).toEqual([origin.name,origin.name+'（副本）']);
    const list=getByLabel('本地训练列表');
    expect(all(list,n=>n.attrs.role==='table')).toHaveLength(1);
    expect(all(list,n=>n.attrs.role==='columnheader')).toHaveLength(5);
    expect(all(list,n=>n.attrs['aria-hidden']==='true')).toHaveLength(6);
    const css=find(head,n=>n.id==='rw-practice-style').textContent;
    expect(css).toMatch(/\.rw-p-presets-list tbody tr\{display:grid/);
    expect(css).toMatch(/\.rw-p-presets-actions button\{min-height:44px/);
  }finally{globalThis.document=oldDoc;globalThis.localStorage=oldStorage;}
});

const portableDrill=(name='训练',overrides={})=>({
  name,street:'river',nodeID:'oop',feedback:'instant',
  config:{board:'As Kd 7c 4h 2s',pot:12,stack:25,bet:6,iterations:20,oop:'AhAc',ip:'KhKc',...overrides}
});
test('Drills tags intersect with type, restore focus, and stay out of portable recipes and recorded decisions',async()=>{
  const oldDoc=globalThis.document,oldStorage=globalThis.localStorage;
  const head=new Node('head'),root=new Node('main'),key='rw-v02-drill-presets',history='rw-v02-drill-history';
  const a={...portableDrill('甲'),id:crypto.randomUUID(),tags:['3-bet','压力']};
  const b={...portableDrill('乙'),id:crypto.randomUUID(),tags:['3-BET']};
  const c={...portableDrill('丙'),street:'flop',tags:['压力']};
  const plain=portableDrill('无标签');
  const mem=new Map([[key,JSON.stringify([a,b,c,plain])]]);
  globalThis.document={head,createElement:t=>new Node(t),querySelector:s=>find(head,n=>'#'+n.id===s)};
  globalThis.localStorage={getItem:k=>mem.get(k),setItem:(k,v)=>mem.set(k,v)};
  const byLabel=label=>root.querySelector('[aria-label="'+label+'"]');
  const names=()=>all(root,n=>n.tag==='button'&&n.attrs['aria-label']?.startsWith('打开训练 ')).map(n=>n.attrs['aria-label'].slice(5));
  const pick=(tag,on)=>{
    const label='筛选标签 '+tag, box=byLabel(label);box.checked=on;box.onchange();
    expect(byLabel(label).focused).toBe(true);
  };
  const saved=()=>JSON.parse(mem.get(key));
  try{
    const ui=mountPractice(root,{api:async(route,cfg)=>{expect(route).toBe('solve');return solve(cfg);}});
    ui.open('presets');
    expect(names()).toEqual(['甲','乙','丙','无标签']);
    expect(byLabel('筛选标签 3-BET')).toBeUndefined();
    pick('3-bet',true);pick('压力',true);
    expect(names()).toEqual(['甲','乙','丙']);
    set(root,'训练标签匹配方式','all');
    expect(names()).toEqual(['甲']);
    expect(byLabel('训练标签匹配方式').focused).toBe(true);
    set(root,'训练预设类型','flop');
    expect(names()).toEqual([]);
    expect(root.textContent).toContain('没有符合标签和类型的训练');
    press(root,'清除标签筛选');
    expect(names()).toEqual(['丙']);
    set(root,'训练预设类型','all');
    byLabel('编辑 甲').onclick();
    let tags=byLabel('训练标签');
    tags.value='X'.repeat(25);tags.oninput();press(root,'保存修改');
    expect(root.textContent).toContain('每个标签须为 1 到 24 个字符');
    expect(byLabel('训练标签').focused).toBe(true);
    tags=byLabel('训练标签');
    tags.value='本机私密， LOCAL; local ';tags.oninput();
    input(root,'甲改名');press(root,'保存修改');
    expect(saved()[0]).toMatchObject({id:a.id,name:'甲改名',tags:['本机私密','LOCAL']});
    expect(writeDrillPresets(saved())).not.toMatch(/本机私密|LOCAL|"tags"/);
    byLabel('打开训练 甲改名').onclick();await press(root,'抽一题');press(root,'过牌');
    const recorded=JSON.parse(mem.get(history))[0].drill;
    expect(recorded.id).toBe(a.id);
    expect(recorded.tags).toBeUndefined();
  }finally{globalThis.document=oldDoc;globalThis.localStorage=oldStorage;}
});

test('Drills v1 exports only recipe fields and enforces JSON version, bytes and solver bounds on import',()=>{
  const drill=portableDrill('河牌课程',{privatePlayer:'HERO-SECRET',samples:32});
  const json=writeDrillPresets([{...drill,handID:'private-id',history:['private-history']}]);
  expect(json).not.toMatch(/HERO-SECRET|private-id|private-history/);
  const {added}=prepareDrillImport(json,[]);
  expect(added).toEqual([{...drill,config:{...portableDrill().config,samples:32,position:'BTN',lock:null}}]);
  expect(prepareDrillImport(json,[drill])).toEqual({added:[],duplicates:1,sameName:0,noRoom:0});
  const edit=JSON.parse(json);
  expect(()=>prepareDrillImport(JSON.stringify({...edit,version:2}),[])).toThrow('本地 v1');
  expect(()=>prepareDrillImport('字'.repeat(33000),[])).toThrow('96 KiB');
  for(const [key,value] of [['pot','12'],['pot',0],['stack',5],['bet',26],['iterations',10001],['samples',129],
    ['board','As As 7c'],['oop','AsKd'],['ip','AhAc'],['lock',{node:['oop'],freq:.5}],['state','rogue']]){
    const bad=structuredClone(edit);bad.presets[0].config[key]=value;
    expect(()=>prepareDrillImport(JSON.stringify(bad),[])).toThrow('第 1 个预设');
  }
  const attack=structuredClone(edit);attack.presets[0].nodeID=['oop'];
  expect(()=>prepareDrillImport(JSON.stringify(attack),[])).toThrow('节点');
  expect(()=>prepareDrillImport(JSON.stringify({...edit,presets:Array(25).fill(edit.presets[0])}),[])).toThrow('1–24');
});
test('Drills preview has separate duplicate, name collision, capacity and invalid-file results',()=>{
  const existing=portableDrill('原设置');
  const file=writeDrillPresets([portableDrill('改名的重复'),portableDrill('原设置',{pot:13}),portableDrill('附加',{pot:14})]);
  expect(prepareDrillImport(file,[existing])).toMatchObject({duplicates:1,sameName:1,noRoom:0,added:[{name:'附加'}]});
  const full=[existing,...Array.from({length:23},(_,i)=>portableDrill('预设'+i,{pot:25+i}))];
  expect(prepareDrillImport(file,full)).toEqual({duplicates:1,sameName:1,noRoom:1,added:[]});
  const invalid=JSON.parse(file);invalid.presets.at(-1).config.stack=0;
  expect(()=>prepareDrillImport(JSON.stringify(invalid),[existing])).toThrow('第 3 个预设');
});
test('Drills paste imports additively against latest storage, keeps prior history and ignores stale reads',async()=>{
  const oldDoc=globalThis.document,oldStorage=globalThis.localStorage;
  const head=new Node('head'),root=new Node('main'),key='rw-v02-drill-presets',history='rw-v02-drill-history';
  const keep=portableDrill('保留'), added=portableDrill('导入',{pot:14});
  const mem=new Map([[key,JSON.stringify([keep])],[history,'["fake-history"]']]);
  let writes=0, allowWrites=false;
  globalThis.document={head,createElement:t=>new Node(t),querySelector:s=>find(head,n=>'#'+n.id===s)};
  globalThis.localStorage={getItem:k=>mem.get(k),setItem:(k,v)=>{if(!allowWrites)throw Error('storage unavailable');writes++;mem.set(k,v);}};
  try{
    const ui=mountPractice(root,{api:()=>{throw Error('Preset I/O must not invoke a solver');}});ui.open('presets');
    press(root,'Import drill · 导入');
    const draft=find(root,n=>n.tag==='textarea');const file=find(root,n=>n.type==='file');
    expect(draft.focused).toBe(true);
    let resolve;
    file.files=[{size:13,text:()=>new Promise(done=>{resolve=done;})}];
    const pending=file.onchange();
    draft.value=writeDrillPresets([added]);draft.oninput();
    resolve('wrong old content');await pending;
    expect(draft.value).toContain('"name": "导入"');
    press(root,'添加训练预设');expect(root.textContent).toContain('未保存更改');expect(writes).toBe(0);
    const savedFromSecondTab=portableDrill('其他窗口保存',{pot:20});
    mem.set(key,JSON.stringify([keep,savedFromSecondTab]));
    allowWrites=true;
    press(root,'添加训练预设');expect(root.textContent).toContain('添加 1 个');
    expect(find(root,n=>n.attrs['aria-label']==='Import drill · 导入').focused).toBe(true);
    expect(JSON.parse(mem.get(key)).map(p=>p.name)).toEqual(['保留','其他窗口保存','导入']);
    expect(mem.get(history)).toBe('["fake-history"]');expect(writes).toBe(1);
    press(root,'Import drill · 导入');const invalid=find(root,n=>n.tag==='textarea');
    invalid.value='{"version":0}';invalid.oninput();press(root,'添加训练预设');
    expect(root.textContent).toContain('本地 v1');expect(writes).toBe(1);
    press(root,'取消导入');expect(find(root,n=>n.tag==='textarea')).toBeUndefined();
  }finally{globalThis.document=oldDoc;globalThis.localStorage=oldStorage;}
});

test('Practice Stats evaluates local date and street on the same true decision cohort',()=>{
  // Local calendars avoid assumptions about the test runner timezone.
  const now=new Date(2026,10,24,12).getTime();
  const date=(day,hour=0)=>new Date(2026,10,day,hour).toISOString();
  const cfr={street:'river',action:'跟注',model:'河牌 CFR',loss:2};
  const flop={street:'flop',action:'过牌',model:'摊牌权益启发式',loss:41};
  const entries=[{...cfr,run:'mixed',at:date(18)},{...flop,run:'mixed',at:date(18,23)},
    {...cfr,run:'mixed',at:date(24),loss:.4},{...cfr,at:date(17,23),loss:100},
    {...cfr,at:date(24,13),loss:99},{...cfr,at:'unknown',loss:null},
    {...cfr,at:date(24),model:'unclassified',loss:800}];
  const all=practiceStatsCohort(entries,{},now);
  expect(all.records).toHaveLength(7);expect(all.days.at(-1)).toEqual({date:'',rounds:1,decisions:1});
  const result=practiceStatsCohort(entries,{period:'7'},now);
  expect(result.records).toHaveLength(4);expect(result.rounds).toBe(2);expect(result.unscored).toBe(1);
  expect(result.summary).toEqual({cfr:{count:2,loss:2.4},approx:{count:1,loss:41}});
  expect(result.days).toEqual([{date:'2026-11-24',rounds:2,decisions:2},{date:'2026-11-18',rounds:1,decisions:2}]);
  const river=practiceStatsCohort(entries,{period:'7',street:'river'},now);
  expect(river.records).toHaveLength(3);expect(river.summary.approx).toEqual({count:0,loss:0});
  expect(river.summary.cfr.count).toBe(2);
});

test('custom Practice Stats uses inclusive browser dates, allows one boundary and rejects invalid intervals',()=>{
  const row=(day,hour,street='river')=>({run:'same',street,action:'跟注',model:'河牌 CFR',loss:1,at:new Date(2026,2,day,hour,59,59,999).toISOString()});
  const entries=[row(7,23),row(8,0),row(8,23),row(8,8,'flop'),row(9,0),{...row(8,0),at:'unknown'}];
  const dates={period:'custom',from:'2026-03-08',to:'2026-03-08',street:'river'};
  const same=practiceStatsCohort(entries,dates);
  expect(same.records).toEqual(entries.slice(1,3));
  expect(same.days).toEqual([{date:'2026-03-08',rounds:1,decisions:2}]);
  expect(same.rounds).toBe(1);
  expect(practiceStatsCohort(entries,{...dates,from:''}).records).toEqual(entries.slice(0,3));
  expect(practiceStatsCohort(entries,{...dates,to:''}).records).toEqual([...entries.slice(1,3),entries[4]]);
  for(const [from,to,error] of [['2026-03-09','2026-03-08','reversed'],['2026-02-29','','invalid'],['','','empty']]){
    const result=practiceStatsCohort(entries,{...dates,from,to});
    expect(result.dateError).toBe(error);expect(result.records).toEqual([]);
  }
});

test('Practice Stats shows separate no-data and filtered-empty states without writing records',()=>{
  const oldDoc=globalThis.document,oldStorage=globalThis.localStorage;
  const head=new Node('head');
  globalThis.document={head,createElement:t=>{const n=new Node(t);n.style={};return n;},querySelector:s=>find(head,n=>'#'+n.id===s)};
  const history='rw-v02-drill-history';
  const mem=new Map();
  globalThis.localStorage={getItem:k=>mem.get(k),setItem:()=>{throw Error('Stats must be read-only');}};
  const boot=()=>{const root=new Node('main');mountPractice(root,{api:()=>{throw Error('Stats must not solve');}}).open('stats');return root;};
  try{
    expect(boot().textContent).toContain('还没有本地决策训练记录');
    const records=[{run:'x',at:'2019-01-14T12:00:00Z',street:'river',action:'跟注',model:'河牌 CFR',loss:1},
      {run:'x',at:'2019-01-14T12:02:00Z',street:'flop',action:'过牌',model:'摊牌权益启发式',loss:9}];
    mem.set(history,JSON.stringify(records));
    const root=boot();
    expect(root.textContent).toContain('匹配 1 轮 · 2 个决策');
    expect(root.textContent).toContain('CFR 平均损失1.000 BB');
    expect(root.textContent).toContain('启发式平均差9.000 BB');
    set(root,'统计日期','7');expect(root.textContent).toContain('当前日期和街道没有匹配的决策');
    set(root,'统计日期','all');set(root,'统计街道','flop');
    expect(root.textContent).toContain('匹配 1 轮 · 1 个决策');
    expect(root.textContent).toContain('CFR 平均损失—');
    expect(root.textContent).toContain('启发式平均差9.000 BB');
    set(root,'统计日期','custom');
    expect(root.textContent).toContain('请选择开始或结束日期');
    expect(root.textContent).not.toContain('启发式平均差9.000 BB');
    const d=new Date(records[0].at), pad=n=>String(n).padStart(2,'0');
    const date=d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate());
    set(root,'开始日期',date);set(root,'结束日期','2018-12-31');
    expect(root.textContent).toContain('结束日期不能早于开始日期');
    expect(find(root,n=>n.attrs['aria-label']==='结束日期').attrs['aria-invalid']).toBe('true');
    set(root,'结束日期',date);
    expect(root.textContent).toContain('匹配 1 轮 · 1 个决策');
    expect(find(root,n=>n.attrs['aria-label']==='街道汇总数据').tabIndex).toBe(0);
    press(root,'重置统计筛选');
    expect(root.textContent).toContain('匹配 1 轮 · 2 个决策');
    expect(find(root,n=>n.attrs['aria-label']==='统计日期').focused).toBe(true);
    expect(find(root,n=>n.attrs['aria-label']==='开始日期').value).toBe('');
    expect(JSON.parse(mem.get(history))).toEqual(records);
  }finally{globalThis.document=oldDoc;globalThis.localStorage=oldStorage;}
});

test('Stats opens only its matching practice decisions and returns without disturbing either filter',()=>{
  const oldDoc=globalThis.document,oldStorage=globalThis.localStorage;
  const head=new Node('head'),key='rw-v02-drill-history',filterKey='rw-v02-drill-hands-filters';
  const common={combo:'As Kd',node:'OOP',action:'过牌',frequency:.5};
  const records=[
    {...common,run:'multi',at:'2026-11-24T12:00:00Z',street:'turn',board:'Qs Jd 3h 2c',loss:9,model:'摊牌权益启发式'},
    {...common,run:'multi',at:'2026-11-25T12:00:00Z',street:'river',board:'Qs Jd 3h 2c 4d',loss:.25,model:'河牌 CFR'},
    {...common,run:'excluded',combo:'Ah Kc',at:'2026-11-24T12:00:00Z',street:'river',board:'Qs Jd 3h 2c 4d',loss:1,model:'河牌 CFR'},
  ];
  const storedFilters=JSON.stringify({search:'Ah Kc',street:'river',sort:'recent',result:'all'});
  const memory=new Map([[key,JSON.stringify(records)],[filterKey,storedFilters]]);
  globalThis.localStorage={getItem:k=>memory.get(k),setItem:()=>{throw Error('review must not write');}};
  globalThis.document={head,createElement:t=>new Node(t),querySelector:s=>find(head,n=>'#'+n.id===s)};
  try{
    const root=new Node('main'),ui=mountPractice(root,{api:()=>{throw Error('review must not solve');}});
    ui.open('stats');set(root,'统计街道','river');set(root,'统计日期','custom');
    const date=new Date(records[1].at), pad=n=>String(n).padStart(2,'0');
    const local=date.getFullYear()+'-'+pad(date.getMonth()+1)+'-'+pad(date.getDate());
    set(root,'开始日期',local);set(root,'结束日期',local);
    expect(root.textContent).toContain('匹配 1 轮 · 1 个决策');
    press(root,'回看匹配决策');
    expect(root.textContent).toContain('1／2');
    expect(root.textContent).toContain('模型 EV 损失 0.250 BB');
    expect(root.textContent).not.toContain('Ah Kc');
    expect(find(root,n=>n.tag==='h3'&&n.textContent==='回看 · As Kd').focused).toBe(true);
    const timeline=find(root,n=>n.attrs['aria-label']==='本轮决策');
    expect(timeline.children.map(x=>x.attrs['aria-pressed'])).toEqual(['false','true']);
    press(root,'返回练习统计');
    expect(find(root,n=>n.textContent==='回看匹配决策').focused).toBe(true);
    expect(find(root,n=>n.attrs['aria-label']==='开始日期').value).toBe(local);
    expect(find(root,n=>n.attrs['aria-label']==='统计街道').value).toBe('river');
    press(root,'回看匹配决策');press(root,'恢复手牌筛选');
    expect(find(root,n=>n.attrs['aria-label']==='搜索练习手牌').value).toBe('Ah Kc');
    expect(root.textContent).toContain('回看 · Ah Kc');
    expect(memory.get(filterKey)).toBe(storedFilters);
  }finally{globalThis.document=oldDoc;globalThis.localStorage=oldStorage;}
});

test('Stats action-row review intersects date and exact action, preserves siblings, and restores row focus',()=>{
  const oldDoc=globalThis.document,oldStorage=globalThis.localStorage,head=new Node('head');
  const key='rw-v02-drill-history',filterKey='rw-v02-drill-hands-filters';
  const day=new Date(2026,10,25,12),otherDay=new Date(2026,10,24,12);
  const record={run:'main',combo:'As Kd',node:'OOP',at:day.toISOString(),action:'跟注',
    street:'river',board:'Qs Jd 3h 2c 4d',frequency:.5,loss:.25,model:'河牌 CFR'};
  const records=[
    {...record,street:'turn',board:'Qs Jd 3h 2c',loss:9,model:'摊牌权益启发式'},
    record,
    {...record,run:'same-date-fold',combo:'Ah Kc',action:'弃牌'},
    {...record,run:'other-date-call',combo:'Ac Kh',at:otherDay.toISOString()},
  ];
  const storedFilters=JSON.stringify({search:'Ah Kc',street:'river',sort:'recent',result:'all'});
  const mem=new Map([[key,JSON.stringify(records)],[filterKey,storedFilters]]);
  globalThis.localStorage={getItem:k=>mem.get(k),setItem:()=>{throw Error('review must not write');}};
  globalThis.document={head,createElement:t=>new Node(t),querySelector:s=>find(head,n=>'#'+n.id===s)};
  try{
    const root=new Node('main'),ui=mountPractice(root,{api:()=>{throw Error('review must not solve');}});
    const label='回看 河牌 · 跟注',button=()=>find(root,n=>n.attrs['aria-label']===label);
    ui.open('stats');set(root,'统计日期','custom');
    set(root,'开始日期','2026-11-25');set(root,'结束日期','2026-11-25');
    expect(root.textContent).toContain('匹配 2 轮 · 3 个决策');
    expect(button()).toBeDefined();
    button().onclick();
    expect(root.textContent).toContain('河牌 · 跟注，仅匹配该分组');
    expect(root.textContent).toContain('1／2');
    expect(root.textContent).not.toContain('Ah Kc');
    expect(root.textContent).not.toContain('Ac Kh');
    const timeline=find(root,n=>n.attrs['aria-label']==='本轮决策');
    expect(timeline.children.map(x=>x.attrs['aria-pressed'])).toEqual(['false','true']);
    timeline.children[0].onclick();
    expect(find(root,n=>n.attrs['aria-label']==='本轮决策').children.map(x=>x.attrs['aria-pressed'])).toEqual(['true','false']);
    const faces=()=>all(root,n=>n.className==='rw-p-card').map(n=>[n.textContent,n.attrs['data-suit']]);
    expect(faces()).toEqual([['Q♠','s'],['J♦','d'],['3♥','h'],['2♣','c'],['A♠','s'],['K♦','d']]);
    find(root,n=>n.attrs['aria-label']==='本轮决策').children[1].onclick();
    expect(faces()).toEqual([['Q♠','s'],['J♦','d'],['3♥','h'],['2♣','c'],['4♦','d'],['A♠','s'],['K♦','d']]);
    // The replay uses a different table than Trainer. Each face must pick up a
    // global Practice suit style, not one scoped to the Trainer felt.
    const style=find(head,n=>n.id==='rw-practice-style').textContent;
    for(const [s,color] of [['s','#f3ca52'],['d','#286692'],['h','#9c333c'],['c','#326346']]){
      const plainRule=style.match(new RegExp('(?:^|[}])\\s*\\.rw-p-card\\[data-suit='+s+'\\]\\{[^}]+\\}'))?.[0];
      expect(plainRule).toContain(color);
    }
    press(root,'返回练习统计');
    expect(button().focused).toBe(true);
    expect(find(root,n=>n.textContent==='回看匹配决策').focused).not.toBe(true);
    expect(find(root,n=>n.attrs['aria-label']==='开始日期').value).toBe('2026-11-25');
    expect(mem.get(filterKey)).toBe(storedFilters);
  }finally{globalThis.document=oldDoc;globalThis.localStorage=oldStorage;}
});

test('Hands persists scoped filters and opens real saved results without drawing a new hand',()=>{
  const oldDoc=globalThis.document, oldStorage=globalThis.localStorage, oldRandom=Math.random;
  const head=new Node('head'),key='rw-v02-drill-history';
  const recent='2026-11-24T12:00:00.000Z',earlier='2026-11-24T10:00:00.000Z';
  const common={at:earlier,combo:'As Kd',board:'Ts 8c 2d 3s 4h',node:'OOP',action:'跟注',pot:21,frequency:0.2};
  const rows=[
    {...common,run:'large-heuristic',combo:'Ac Ks',at:recent,street:'flop',model:'摊牌权益启发式',loss:8},
    {...common,run:'large-heuristic',combo:'Ac Ks',at:recent,street:'river',model:'河牌 CFR',loss:0.11},
    {...common,run:'largest-river',street:'river',model:'河牌 CFR',loss:0.37,actions:[{label:'弃牌',value:2.1,frequency:0.8}]},
    {...common,run:'largest-river',street:'flop',board:'Ts 8c 2d',model:'摊牌权益启发式',action:'过牌',loss:0.02},
    {...common,run:'boundary',combo:'Ad Kh',street:'river',model:'河牌 CFR',loss:0.05},
    {...common,combo:'Ah Kc',street:'river',model:'河牌 CFR',loss:null},
  ];
  const mem=new Map([[key,JSON.stringify(rows)]]);
  globalThis.document={head,createElement:t=>new Node(t),querySelector:s=>find(head,n=>'#'+n.id===s)};
  globalThis.localStorage={getItem:k=>mem.get(k),setItem:(k,v)=>mem.set(k,v)};
  Math.random=()=>{throw Error('Replay must not sample any cards');};
  const boot=()=>{
    const root=new Node('main');
    const ui=mountPractice(root,{api:()=>{throw Error('Replay must not invoke a solver');}});
    ui.open('hands');
    return root;
  };
  const combos=root=>all(root,n=>n.tag==='tr'&&n.children[0]?.tag==='td').filter(n=>n.children.length===7)
    .map(n=>n.children[1].text);
  const control=(root,name)=>find(root,n=>n.attrs['aria-label']===name);
  try{
    let root=boot();
    expect(combos(root)).toEqual(['Ac Ks','As Kd','Ad Kh','Ah Kc']);
    set(root,'手牌街道','river');
    set(root,'手牌结果','cfr');
    set(root,'手牌排序','cfr');
    expect(combos(root)).toEqual(['As Kd','Ac Ks']);
    expect(root.textContent).toContain('1／2');
    expect(root.textContent).toContain('模型 EV 损失 0.370 BB');
    expect(root.textContent).toContain('2.100 BB');
    press(root,'翻牌 · 过牌');
    expect(root.textContent).toContain('启发式 EV 差 0.020 BB');
    expect(root.textContent).not.toContain('2.100 BB');
    control(root,'回看 Ac Ks').onclick();
    expect(root.textContent).toContain('模型 EV 损失 0.110 BB');
    expect(root.textContent).not.toContain('8.000 BB');
    const table=control(root,'练习手牌表格');
    const selected=control(root,'回看 Ac Ks');
    expect(table.tabIndex).toBe(0);
    const semanticTable=find(table,n=>n.attrs.role==='table');
    expect(all(semanticTable,n=>n.attrs.role==='columnheader')).toHaveLength(7);
    const mobileLabels=all(semanticTable,n=>n.className==='rw-p-hands-column-label');
    expect(mobileLabels).toHaveLength(12);
    expect(mobileLabels.every(n=>n.attrs['aria-hidden']==='true')).toBe(true);
    expect(mobileLabels.slice(0,6).map(n=>n.textContent))
      .toEqual(['最近练习','手牌','匹配／总决策','覆盖街道','最大 CFR 损失','最大启发式差']);
    expect(selected.attrs['aria-pressed']).toBe('true');
    expect(find(root,n=>n.className==='rw-p-hands-details-title').focused).toBe(true);
    press(root,'翻牌 · 跟注');
    expect(control(root,'练习手牌表格')).toBe(table);
    expect(find(root,n=>n.textContent==='翻牌 · 跟注'&&n.tag==='button').focused).toBe(true);
    expect(root.textContent).toContain('启发式 EV 差 8.000 BB');
    press(root,'返回手牌列表');
    expect(control(root,'回看 Ac Ks')).toBe(selected);
    expect(selected.focused).toBe(true);
    const search=control(root,'搜索练习手牌');
    search.value='As Kd';search.oninput();
    root=boot();
    expect(control(root,'搜索练习手牌').value).toBe('As Kd');
    expect(['手牌街道','手牌结果','手牌排序'].map(n=>control(root,n).value)).toEqual(['river','cfr','cfr']);
    expect(combos(root)).toEqual(['As Kd']);
    expect(root.textContent).toContain('模型 EV 损失 0.370 BB');
    control(root,'搜索练习手牌').value='';control(root,'搜索练习手牌').oninput();
    set(root,'手牌结果','approx');
    expect(combos(root)).toEqual([]);
    expect(root.textContent).toContain('暂无符合条件的记录');
    set(root,'手牌街道','all');set(root,'手牌排序','approx');
    expect(combos(root)).toEqual(['Ac Ks']);
    expect(root.textContent).toContain('启发式 EV 差 8.000 BB');
    set(root,'手牌结果','unscored');
    expect(combos(root)).toEqual(['Ah Kc']);
    expect(root.textContent).toContain('这条记录未保存其他动作的 EV');
    expect(root.textContent).toContain('模型版本未记录');
    expect(root.textContent).toContain('这条记录未保存完整的求解输入。不会从当前 Study 或训练配置补齐。');
    control(root,'搜索练习手牌').value='not-a-real-hand';control(root,'搜索练习手牌').oninput();
    expect(control(root,'练习手牌回看').hidden).toBe(true);
    press(root,'清空手牌筛选');
    expect(control(root,'搜索练习手牌').focused).toBe(true);
    expect(combos(root)).toHaveLength(4);
    mem.delete(key);root=boot();
    expect(root.textContent).toContain('还没有已保存的练习手牌');
    expect(root.textContent).toContain('前往决策训练');
    mem.set(key,JSON.stringify(rows));
    expect(JSON.parse(mem.get(key))).toEqual(rows);
  }finally{globalThis.document=oldDoc;globalThis.localStorage=oldStorage;Math.random=oldRandom;}
});

test('Hands finds review-worthy decisions across recognized models without treating missing scores as small',()=>{
  const oldDoc=globalThis.document,oldStorage=globalThis.localStorage,head=new Node('head');
  const key='rw-v02-drill-history',filterKey='rw-v02-drill-hands-filters';
  const base={at:'2026-11-24T12:00:00.000Z',node:'OOP',action:'过牌',frequency:.5,board:'Qs Jd 3h 2c 4d'};
  const rows=[
    {...base,run:'mixed',combo:'As Kd',street:'flop',loss:0.08,model:'摊牌权益启发式'},
    {...base,run:'mixed',combo:'As Kd',street:'river',loss:0.25,model:'河牌 CFR'},
    {...base,run:'approx',combo:'Ac Ks',street:'flop',loss:0.12,model:'摊牌权益启发式'},
    {...base,run:'boundary',combo:'Ad Kh',street:'river',loss:0.05,model:'河牌 CFR'},
    {...base,run:'zero',combo:'Ah Kc',street:'flop',loss:0,model:'摊牌权益启发式'},
    {...base,run:'absent',combo:'2s 2d',street:'river',loss:null,model:'河牌 CFR'},
    {...base,run:'legacy',combo:'3s 2h',street:'river',loss:0,model:'旧模型'},
  ];
  const snapshot=JSON.stringify(rows),mem=new Map([[key,snapshot]]);
  globalThis.localStorage={getItem:k=>mem.get(k),setItem:(k,v)=>mem.set(k,v)};
  globalThis.document={head,createElement:t=>new Node(t),querySelector:s=>find(head,n=>'#'+n.id===s)};
  const boot=()=>{
    const root=new Node('main');
    mountPractice(root,{api:()=>{throw Error('Filtering must not invoke a solver');}}).open('hands');
    return root;
  };
  let root;
  const control=name=>find(root,n=>n.attrs['aria-label']===name);
  const combos=()=>all(control('练习手牌表格'),n=>n.tag==='button').map(n=>n.attrs['aria-label']);
  try{
    root=boot();
    set(root,'手牌结果','needs-review');
    expect(combos()).toEqual(['回看 As Kd','回看 Ac Ks']);
    control('回看 As Kd').onclick();
    press(root,'河牌 · 过牌');
    expect(root.textContent).toContain('模型 EV 损失 0.250 BB');
    const order=control('手牌排序');order.focus();
    set(root,'手牌排序','approx');
    expect(combos()).toEqual(['回看 Ac Ks','回看 As Kd']);
    expect(control('回看 As Kd').attrs['aria-pressed']).toBe('true');
    expect(root.textContent).toContain('模型 EV 损失 0.250 BB');
    expect(control('手牌排序')).toBe(order);
    expect(order.focused).toBe(true);
    set(root,'手牌街道','flop');
    expect(control('回看 As Kd').attrs['aria-pressed']).toBe('true');
    expect(root.textContent).toContain('启发式 EV 差 0.080 BB');
    press(root,'返回手牌列表');
    expect(control('回看 As Kd').focused).toBe(true);
    set(root,'手牌街道','all');
    set(root,'手牌结果','near');
    expect(combos()).toEqual(['回看 Ah Kc','回看 Ad Kh']);
    expect(root.textContent).toContain('启发式 EV 差 0.000 BB');
    root=boot();
    expect(control('手牌结果').value).toBe('near');
    expect(combos()).toEqual(['回看 Ah Kc','回看 Ad Kh']);
    set(root,'手牌结果','unscored');
    expect(combos()).toEqual(['回看 2s 2d','回看 3s 2h']);
    expect(root.textContent).toContain('没有 EV 评分');
    expect(mem.get(key)).toBe(snapshot);
    expect(JSON.parse(mem.get(filterKey)).result).toBe('unscored');
  }finally{globalThis.document=oldDoc;globalThis.localStorage=oldStorage;}
});

test('Sessions summarizes all matching saved decisions by street without blending model or legacy records',()=>{
  const oldDoc=globalThis.document,oldStorage=globalThis.localStorage;
  const head=new Node('head'),key='rw-v02-drill-history';
  const common={at:'2026-11-24T12:00:00.000Z',combo:'As Kd',node:'OOP',action:'过牌'};
  const rows=[
    ...Array.from({length:100},()=>({...common,run:'both',street:'river',loss:0,model:'河牌 CFR'})),
    {...common,run:'both',street:'river',loss:1.01,model:'河牌 CFR'},
    {...common,run:'both',street:'flop',loss:0.25,model:'摊牌权益启发式'},
    {...common,street:'flop',loss:0.75},
    {...common,street:'flop',loss:null,model:'摊牌权益启发式'},
  ];
  const snapshot=JSON.stringify(rows);
  globalThis.document={head,createElement:t=>new Node(t),querySelector:s=>find(head,n=>'#'+n.id===s)};
  globalThis.localStorage={getItem:k=>k===key?snapshot:null,setItem:()=>{throw Error('reading must not write');}};
  try{
    const root=new Node('main'),ui=mountPractice(root,{api:()=>{throw Error('reading must not solve');}});
    ui.open('sessions');
    const values=name=>row(root,name)?.children.map(x=>x.textContent);
    expect(root.textContent).toContain('筛选后 3 轮 · 104 个动作');
    expect(values('翻牌')).toEqual(['翻牌','3','3','0','—','1','0.250 BB','2']);
    expect(values('河牌')).toEqual(['河牌','1','101','101','0.010 BB','0','—','0']);
    expect(sessionRounds(root)).toHaveLength(3);
    expect(all(root,n=>n.tag==='tbody').map(n=>n.children.length)).toEqual([2]);
    const detail=expandSession(root);
    expect(all(root,n=>n.tag==='tbody').map(n=>n.children.length)).toEqual([102,2]);
    detail.open=false;detail.ontoggle();detail.open=true;detail.ontoggle();
    expect(all(detail,n=>n.tag==='tbody')).toHaveLength(1);
    set(root,'训练记录街道','flop');
    expect(values('河牌')).toBeUndefined();
    press(root,'已评分偏差 > 0.05 BB');
    expect(root.textContent).toContain('筛选后 1 轮 · 1 个动作');
    expect(values('翻牌')).toEqual(['翻牌','1','1','0','—','1','0.250 BB','0']);
    ui.open('stats');
    expect(root.textContent).toContain('启发式平均差0.250 BB仅 1 个已评分决策');
  }finally{globalThis.document=oldDoc;globalThis.localStorage=oldStorage;}
});

test('Sessions opens the exact saved decision, preserving the full round and ordinary Hands filters',()=>{
  const oldDoc=globalThis.document,oldStorage=globalThis.localStorage;
  const head=new Node('head'),history='rw-v02-drill-history',filters='rw-v02-drill-hands-filters';
  const common={at:'2026-11-24T12:00:00.000Z',combo:'As Kd',node:'OOP',action:'过牌'};
  const rows=[
    {...common,run:'first',street:'river',model:'河牌 CFR',loss:0.12},
    {...common,run:'second',street:'river',model:'河牌 CFR',loss:0.88},
    {...common,run:'first',street:'flop',model:'摊牌权益启发式',loss:0.42},
    {...common,combo:'Ac Ks',street:'river',model:'河牌 CFR',loss:0.2},
  ];
  const saved=new Map([[history,JSON.stringify(rows)],[filters,JSON.stringify({search:'Ac Ks',street:'river',result:'cfr',sort:'cfr'})]]);
  globalThis.document={head,createElement:t=>new Node(t),querySelector:s=>find(head,n=>'#'+n.id===s)};
  globalThis.localStorage={getItem:k=>saved.get(k),setItem:()=>{throw Error('Review should not change storage');}};
  try{
    const root=new Node('main');
    let ui;
    ui=mountPractice(root,{api:()=>{throw Error('Review should not solve');},onNavigate:page=>{ui.sync();ui.open(page);}});
    ui.open('sessions');
    set(root,'训练记录街道','river');
    press(expandSession(root),'回看此决策');
    expect(root.textContent).toContain('模型 EV 损失 0.120 BB');
    expect(root.textContent).not.toContain('0.880 BB');
    expect(find(root,n=>n.tag==='h3'&&n.textContent==='回看 · As Kd').focused).toBe(true);
    press(root,'返回训练记录');
    expect(find(root,n=>n.attrs['aria-label']==='训练记录街道').value).toBe('river');
    const reopened=sessionRounds(root);
    expect(reopened.map(n=>Boolean(n.open))).toEqual([true,false,false]);
    const exact=find(reopened[0],n=>n.tag==='button'&&n.textContent==='回看此决策');
    expect(exact.focused).toBe(true);
    expect(all(reopened[0],n=>n.attrs.role==='cell')).toHaveLength(10);
    exact.onclick();
    ui.sync();ui.open('sessions'); // The router also synchronizes before browser-history navigation.
    expect(find(sessionRounds(root)[0],n=>n.tag==='button'&&n.textContent==='回看此决策').focused).toBe(true);
    press(sessionRounds(root)[0],'回看此决策');
    press(root,'翻牌 · 过牌');
    expect(root.textContent).toContain('启发式 EV 差 0.420 BB');
    press(root,'恢复手牌筛选');
    expect(find(root,n=>n.attrs['aria-label']==='搜索练习手牌').value).toBe('Ac Ks');
    expect(root.textContent).toContain('模型 EV 损失 0.200 BB');
    expect(root.textContent).not.toContain('0.420 BB');
    ui.open('sessions');
    set(root,'训练记录排序','cfr');
    expect(sessionRounds(root)[0].textContent).toContain('0.880 BB');
    press(expandSession(root,1),'回看此决策');
    expect(root.textContent).toContain('回看 · Ac Ks');
    expect(root.textContent).not.toContain('翻牌 · 过牌');
  }finally{globalThis.document=oldDoc;globalThis.localStorage=oldStorage;}
});

test('Sessions keeps scoring cohorts separate and restores the filtered decision after full-round replay',()=>{
  const oldDoc=globalThis.document,oldStorage=globalThis.localStorage;
  const head=new Node('head'),history='rw-v02-drill-history';
  const common={at:'2026-11-24T12:00:00.000Z',combo:'As Kd',node:'OOP',action:'过牌'};
  const rows=[
    {...common,run:'combo',street:'river',model:'河牌 CFR',loss:0.75},
    {...common,run:'combo',street:'flop',model:'摊牌权益启发式',loss:0.25},
    {...common,run:'near',street:'flop',model:'摊牌权益启发式',loss:0.05},
    {...common,run:'legacy',street:'river',loss:3},
    {...common,run:'missing',street:'flop',model:'摊牌权益启发式',loss:null},
    {...common,run:'wrong-street',street:'flop',model:'河牌 CFR',loss:4},
  ];
  globalThis.document={head,createElement:t=>new Node(t),querySelector:s=>find(head,n=>'#'+n.id===s)};
  globalThis.localStorage={getItem:k=>k===history?JSON.stringify(rows):null,setItem:()=>{throw Error('Filtering and reviewing should not write');}};
  try{
    const root=new Node('main');
    let ui;
    ui=mountPractice(root,{api:()=>{throw Error('Filtering and reviewing should not solve');},onNavigate:page=>{ui.sync();ui.open(page);}});
    ui.open('sessions');
    const control=name=>find(root,n=>n.attrs['aria-label']===name);
    const score='训练记录评分来源',deviation='训练记录 EV 筛选';
    expect(root.textContent).toContain('筛选后 5 轮 · 6 个动作');
    set(root,score,'approx');
    expect(control(score).focused).toBe(true);
    expect(root.textContent).toContain('筛选后 2 轮 · 2 个动作');
    expect(row(root,'翻牌').children.map(x=>x.textContent)).toEqual(['翻牌','2','2','0','—','2','0.150 BB','0']);
    press(root,'已评分偏差 > 0.05 BB');
    expect(control(deviation).attrs['aria-pressed']).toBe('true');
    expect(root.textContent).toContain('筛选后 1 轮 · 1 个动作');
    set(root,'训练记录排序','decisions');
    press(expandSession(root),'回看此决策');
    expect(root.textContent).toContain('启发式 EV 差 0.250 BB');
    press(root,'河牌 · 过牌');
    expect(root.textContent).toContain('模型 EV 损失 0.750 BB');
    press(root,'返回训练记录');
    expect(control(score).value).toBe('approx');
    expect(control('训练记录排序').value).toBe('decisions');
    expect(control(deviation).attrs['aria-pressed']).toBe('true');
    expect(find(sessionRounds(root)[0],n=>n.tag==='button'&&n.textContent==='回看此决策').focused).toBe(true);
    set(root,score,'unscored');
    expect(root.textContent).toContain('筛选后 3 轮 · 3 个动作');
    expect(control(deviation).disabled).toBe(true);
    expect(control(deviation).attrs['aria-pressed']).toBe('false');
    set(root,score,'cfr');
    expect(root.textContent).toContain('筛选后 1 轮 · 1 个动作');
    expect(control(deviation).disabled).toBe(false);
    expect(row(root,'河牌').children.map(x=>x.textContent)).toEqual(['河牌','1','1','1','0.750 BB','0','—','0']);
  }finally{globalThis.document=oldDoc;globalThis.localStorage=oldStorage;}
});

test('custom river Study training reuses the exact solution and Hands restores only a compatible public recipe after reload',async()=>{
  const oldDoc=globalThis.document,oldStorage=globalThis.localStorage;
  const head=new Node('head'),history='rw-v02-drill-history',storage=new Map();
  globalThis.document={head,createElement:t=>new Node(t),querySelector:s=>find(head,n=>'#'+n.id===s)};
  globalThis.localStorage={getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v)};
  const config={street:'river',board:'9c 8s 7h 3d 2c',position:'CO',pot:12.5,stack:33,bet:6.25,iterations:37,oop:'AsAc QhQc:0.4',ip:'JsJc KhKc:0.8',lock:null};
  const source=solve(config),node=source.nodes.find(n=>n.id==='ipFacingBet');
  const other={...config,board:'Ts 8s 7h 3d 2c',pot:24,ip:'ThTc'};
  let study={street:'river',result:source,config:{...config,privateRunout:'Qc',opponentCards:'KsKc'},node};
  let restored=null,failVersion=true;
  const boot=()=>{
    const root=new Node('main');
    const ui=mountPractice(root,{getStudy:()=>study,api:async()=>{throw Error('study training and replay should not solve');},onRestoreStudy:async origin=>{
      const result=solve(origin.config);
      const current=resolveRiverStudyNode(origin,{...result,version:failVersion?'river-cfr-99':result.version});
      if(!current)throw Error('版本不匹配');
      restored={origin,current};
    }});
    return {root,ui};
  };
  try{
    let {root,ui}=boot();
    await ui.fromStudy({start:true,exact:true});
    expect(root.textContent).toContain('Study 自定义河牌');
    expect(root.textContent).toContain('你的手牌 · IP 面对下注');
    study={street:'river',config:other,result:solve(other),node:'oop'};
    await press(root,'重新抽题');
    press(root,'跟注');
    const record=JSON.parse(storage.get(history))[0];
    const origin={kind:'classic-custom-river-v1',version:source.version,nodeId:'ipFacingBet',config};
    expect(record.studyOrigin).toEqual(origin);
    expectBackupRoundTrip(storage.get(history));
    const savedHand=node.hands.find(h=>h.combo===record.combo);
    expect(savedHand).toBeDefined();
    expect(record.actions.map(a=>a.value)).toEqual(gradePracticeChoice(node,savedHand,1).options.map(a=>a.value));
    expect(storage.get(history)).not.toContain('privateRunout');
    expect(storage.get(history)).not.toContain('opponentCards');
    ({root,ui}=boot());ui.open('hands');
    const before=storage.get(history);
    await press(root,'回到原 Study 节点');
    expect(root.textContent).toContain('版本不匹配');
    expect(restored).toBeNull();
    failVersion=false;
    await press(root,'回到原 Study 节点');
    expect(restored.origin).toEqual(origin);
    expect(restored.current.id).toBe('ipFacingBet');
    expect(storage.get(history)).toBe(before);
    for(const invalid of [{...config,lock:{node:'oop',freq:0.3}},{...config,board:'9c 8s 7h 3d 9c'}]){
      expect(readRiverStudyOrigin({...origin,config:invalid})).toBeNull();
    }
    expect(resolveRiverStudyNode(origin,solve(other))).toBeNull();
    expect(resolveRiverStudyNode(origin,{...source,nodes:source.nodes.filter(n=>n.id!=='ipFacingBet')})).toBeNull();
    storage.set(history,JSON.stringify([{...record,studyOrigin:undefined}]));
    ({root,ui}=boot());ui.open('hands');
    expect(root.textContent).toContain('此记录未保存可恢复的原 Study 节点');
    expect(root.textContent).not.toContain('回到原 Study 节点');
  }finally{globalThis.document=oldDoc;globalThis.localStorage=oldStorage;}
});

test('multi-size river training persists the public recipe and exact paths/actions but not a locked solution',async()=>{
  const config={board:'9c 8s 7h 3d 2c',pot:12.5,stack:33,betSizes:[8,6.25],raiseSizes:[33,16,24],maxRaises:2,iterations:37,oop:'AsAc QhQc:0.4',ip:'JsJc KhKc:0.8'};
  const solution=solveTree(config),n=solution.nodes.find(n=>n.id==='r.1'),expected=captureRiverTreeOrigin(n,solution);
  expect(expected).toEqual({
    kind:'custom-river-tree-v1',version:solution.version,nodeId:'r.1',
    config:{...config,betSizes:[6.25,8],raiseSizes:[16,24,33],locks:[]},
    path:[{key:'bet:6.25',amount:6.25,child:'r.1'}],
    actions:[
      {key:'fold',amount:0,child:'r.1.0'},{key:'call',amount:6.25,child:'r.1.1'},
      {key:'raise:16',amount:16,child:'r.1.2'},{key:'raise:24',amount:24,child:'r.1.3'},
      {key:'raise:33',amount:33,child:'r.1.4'},
    ],
  });
  const deep=solution.nodes.find(n=>n.id==='r.1.2'),deepOrigin=captureRiverTreeOrigin(deep,solution);
  expect(deepOrigin.path).toEqual([expected.path[0],expected.actions[2]]);
  expect(deepOrigin.actions.find(a=>a.key==='raise:33').amount).toBe(26.75);
  const locked=solveTree({...config,locks:[{node:'r',frequencies:[0,1,0]}]});
  const lockedNode=locked.nodes.find(x=>x.id===n.id);
  expect(captureRiverTreeOrigin(lockedNode,locked)).toBeNull();
  expect(captureRiverTreeOrigin(solution.nodes.find(x=>x.terminal),solution)).toBeNull();
  expect(resolveRiverStudyNode(expected,locked)).toBeNull();
  expect(resolveRiverStudyNode(expected,{...solution,version:'river-tree-cfr-2'})).toBeNull();
  expect(resolveRiverStudyNode(expected,solveTree({...config,betSizes:[7,8]}))).toBeNull();
  expect(resolveRiverStudyNode(expected,solveTree({...config,raiseSizes:[17,24,33]}))).toBeNull();
  const spoof={...solution,nodes:solution.nodes.map(x=>x.id==='r'?{...x,actions:x.actions.map(a=>a.child==='r.1'?{...a,key:'bet:7',amount:7}:a)}:x)};
  expect(resolveRiverStudyNode(expected,spoof)).toBeNull();
  expect(resolveRiverStudyNode({...expected,actions:expected.actions.map((a,i)=>i===2?{...a,amount:17}:a)},solution)).toBeNull();

  const oldDoc=globalThis.document,oldStorage=globalThis.localStorage;
  const head=new Node('head'),history='rw-v02-drill-history',storage=new Map();
  globalThis.document={head,createElement:t=>new Node(t),querySelector:s=>find(head,n=>'#'+n.id===s)};
  globalThis.localStorage={getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v)};
  let returned=null;
  const boot=()=>{
    const root=new Node('main');
    const ui=mountPractice(root,{api:async()=>{throw Error('training must reuse source');},onRestoreStudy:async origin=>{
      returned=resolveRiverStudyNode(origin,solveTree(origin.config));
    }});
    return {root,ui};
  };
  try{
    let {root,ui}=boot();
    const withPrivateFields={...solution,cfg:{...solution.cfg,opponentCards:'2s2d'}};
    ui.fromTree({node:n,solution:withPrivateFields});
    expect(root.textContent).toContain('r.1');
    const context=find(root,n=>n.attrs['aria-label']==='当前决策');
    expect(context.children.map(n=>n.textContent)).toEqual(['河牌','OOP 下注 6.25 BB','当前节点：'+normalizePracticeTree(n).title]);
    await press(root,'重新抽题');
    press(root,'加注到 24');
    const saved=JSON.parse(storage.get(history))[0];
    expect(saved.studyOrigin).toEqual(expected);
    expect(saved.modelVersion).toBe(solution.version);
    expect(saved.modelIterations).toBe(37);
    expect(saved.actionKey).toBe('raise:24');
    expect(saved.actions.map(a=>[a.key,a.amount,a.child])).toEqual(expected.actions.map(a=>[a.key,a.amount,a.child]));
    expect(storage.get(history)).not.toContain('opponentCards');
    ({root,ui}=boot());ui.open('hands');
    expect(root.textContent).toContain('多尺寸河牌 CFR · 树根底池 12.5 BB · 下注档位 6.25/8 BB');
    const source=find(root,n=>n.tag==='details'&&n.className==='rw-p-decision-source');
    expect(source.textContent).toContain('原 Study 求解输入节点 IDr.1');
    expect(source.textContent).toContain('OOP 范围AsAc QhQc:0.4IP 范围JsJc KhKc:0.8');
    await press(root,'回到原 Study 节点');
    expect(returned.id).toBe(n.id);
    expect(returned.actions).toEqual(n.actions);
    ui.fromTree({node:lockedNode,solution:locked});
    press(root,'跟注');
    const all=JSON.parse(storage.get(history));
    expect(all[0].studyOrigin).toBeUndefined();
    expectBackupRoundTrip(storage.get(history));
    storage.set(history,JSON.stringify([all[0]]));
    ({root,ui}=boot());ui.open('hands');
    expect(root.textContent).not.toContain('回到原 Study 节点');
  }finally{globalThis.document=oldDoc;globalThis.localStorage=oldStorage;}
});

test('joint Study single-decision records and restores the exact public turn and river path',async()=>{
  const cfg={board:'As Kd 7c 4h',pot:12,stack:30,oop:'AhKh QsJs',ip:'AdKc 4s4d',iterations:37,
    turnBets:[6],turnRaises:[],turnMaxRaises:0,riverBets:[8,4],riverRaises:[],riverMaxRaises:0};
  const solution=solveTurn(cfg);
  const by=new Map(solution.nodes.map(n=>[n.id,n]));
  const rootNode=by.get('r'), facing=by.get(rootNode.actions.find(a=>a.key==='bet:6').child);
  const chance=by.get(facing.actions.find(a=>a.key==='call').child);
  const dealt=chance.actions.find(a=>a.key==='deal:2s');
  const river=by.get(dealt.child),target=by.get(river.actions.find(a=>a.key==='bet:8').child);
  const expected=captureJointStudyOrigin(target,solution);
  expect(expected).toMatchObject({kind:'custom-turn-river-v1',nodeId:target.id,street:'river',actor:1,river:'2s',invested:[14,6],config:{riverBets:[4,8]},
    path:[{key:'bet:6',amount:6},{key:'call',amount:6},{key:'deal:2s',amount:0,card:'2s'},{key:'bet:8',amount:8}]});
  expect(resolveJointStudyNode(expected,solveTurn(expected.config))).toEqual(target);
  expect(resolveJointStudyNode(expected,{...solution,version:'turn-river-joint-cfr-42'})).toBeNull();
  expect(resolveJointStudyNode(expected,solveTurn({...cfg,turnBets:[7]}))).toBeNull();
  expect(resolveJointStudyNode(expected,solveTurn({...cfg,riverBets:[4,9]}))).toBeNull();
  expect(resolveJointStudyNode({...expected,river:'3s'},solution)).toBeNull();
  expect(resolveJointStudyNode({...expected,invested:[15,6]},solution)).toBeNull();
  expect(resolveJointStudyNode({...expected,config:{...cfg,lock:null}},solution)).toBeNull();
  expect(captureJointStudyOrigin(chance,solution)).toBeNull();
  expect(captureJointStudyOrigin(target,{...solution,riverCandidates:2})).toBeNull();
  const zero={...target,reach:0};
  expect(captureJointStudyOrigin(zero,{...solution,nodes:solution.nodes.map(x=>x.id===target.id?zero:x)})).toBeNull();
  const changed={...chance,actions:chance.actions.map(a=>a.child===dealt.child?{...a,key:'deal:3s',card:'3s'}:a)};
  expect(resolveJointStudyNode(expected,{...solution,nodes:solution.nodes.map(x=>x.id===chance.id?changed:x)})).toBeNull();

  const oldDoc=globalThis.document,oldStorage=globalThis.localStorage;
  const head=new Node('head'),history='rw-v02-drill-history',storage=new Map();
  globalThis.document={head,createElement:t=>new Node(t),querySelector:s=>find(head,n=>'#'+n.id===s)};
  globalThis.localStorage={getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v)};
  let returned=null;
  const boot=()=>{
    const root=new Node('main');
    const ui=mountPractice(root,{api:async()=>{throw Error('training must reuse source');},onRestoreStudy:async origin=>{
      returned=resolveJointStudyNode(origin,solveTurn(origin.config));
    }});
    return {root,ui};
  };
  try{
    let {root,ui}=boot();
    const withPrivate={...solution,cfg:{...solution.cfg,sampledOpponent:'7s7d',futureRunout:'Qc'}};
    ui.fromJointNode({node:target,solution:withPrivate,origin:expected});
    expect(root.textContent).toContain('你的手牌 · 河牌 · IP');
    expect(root.textContent).toContain('底池 32 BB');
    const trail=find(root,n=>n.attrs['aria-label']==='原求解行动轨迹');
    expect(trail.children.find(n=>n.attrs['data-kind']==='deal')?.textContent).toBe('发河牌 2♠');
    expect(trail.children.every(n=>!n.textContent.includes('Qc')&&!n.textContent.includes('7s7d'))).toBe(true);
    await press(root,'重新抽题');
    press(root,'跟注');
    const saved=JSON.parse(storage.get(history))[0], hand=target.hands.find(h=>h.combo===saved.combo);
    expect(saved.studyOrigin).toEqual(expected);
    expect(saved.board).toBe('As Kd 7c 4h 2s');
    expect(saved.actionKey).toBe('call');
    expect(saved.actions.map(a=>a.frequency)).toEqual(hand.frequencies);
    expect(saved.actions.map(a=>a.value)).toEqual(hand.ev);
    expect(storage.get(history)).not.toMatch(/sampledOpponent|7s7d|futureRunout|Qc/);
    ({root,ui}=boot());ui.open('hands');
    await press(root,'回到原 Study 节点');
    expect(returned).toEqual(target);

    const turnOrigin=captureJointStudyOrigin(facing,solution);
    ui.fromJointNode({node:facing,solution,origin:turnOrigin});
    press(root,'跟注');
    expect(root.textContent).not.toContain('下一街');
    const tr=JSON.parse(storage.get(history))[0];
    expect(tr).toMatchObject({street:'turn',model:'转河联合 CFR',board:cfg.board});
    expect(summarizePractice([tr])[0].solverCount).toBe(1);
    expectBackupRoundTrip(storage.get(history));
  }finally{globalThis.document=oldDoc;globalThis.localStorage=oldStorage;}
});

test('trainer separates real setup controls from action stage without changing manual feedback or saved decisions',async()=>{
  const oldDoc=globalThis.document,oldStorage=globalThis.localStorage;
  const head=new Node('head'),memory=new Map();
  globalThis.document={head,createElement:t=>new Node(t),querySelector:s=>find(head,n=>'#'+n.id===s)};
  globalThis.localStorage={getItem:k=>memory.get(k)??null,setItem:(k,v)=>memory.set(k,v)};
  try{
    const root=new Node('main'),historyKey='rw-v02-drill-history';
    const cfg={board:'As Kd 7c 4h 2s',pot:18,stack:30,bet:8,oop:'AhKh QsJs',ip:'AdKc 4s4d',iterations:80};
    memory.set('rw-v02-drill-presets',JSON.stringify([{name:'真实本机预设',street:'river',nodeID:'oop',feedback:'manual',config:cfg}]));
    let solves=0,failDraw=false;
    const ui=mountPractice(root,{getStudy:()=>({street:'river',config:cfg,node:'oop'}),api:async(route,options)=>{
      expect(route).toBe('solve');solves++;
      if(failDraw)throw Error('测试重抽失败');
      return solve(options);
    }});
    ui.sync();
    const controls=()=>find(root,n=>n.className==='rw-p-config');
    const stage=()=>find(root,n=>n.attrs['aria-label']==='训练牌桌');
    const layout=()=>find(root,n=>n.className==='rw-p-layout');
    const arena=()=>find(root,n=>n.className==='rw-p-arena');
    expect(layout().children.map(n=>n.className)).toEqual(['rw-p-body','rw-p-sidebar']);
    expect(arena().attrs['data-trainer-state']).toBe('setup');
    expect(controls().textContent).toContain('起始街道');
    expect(stage().textContent).toContain('底牌隐藏');
    const felt=()=>find(stage(),n=>n.className==='rw-p-trainer-felt');
    const seat=(role)=>find(felt(),n=>n.attrs['data-seat']===role);
    const actionBar=()=>find(stage(),n=>n.attrs['aria-label']==='决策选项');
    expect(stage().children.indexOf(felt())).toBeLessThan(stage().children.indexOf(controls()));
    expect(felt().children.filter(n=>n.attrs['data-seat'])).toHaveLength(2);
    expect(actionBar()).toBeUndefined();
    expect(solves).toBe(0);
    const shelf=()=>find(root,n=>n.attrs['aria-label']==='训练预设');
    expect(shelf().textContent).toContain('真实本机预设');
    press(shelf(),'My Drills');
    press(shelf(),'真实本机预设');
    expect(controls().textContent).toContain('已加载训练预设：真实本机预设');
    expect(solves).toBe(0);
    const panel=find(stage(),n=>n.tag==='details');
    expect(panel.open).toBe(false);
    panel.open=true;panel.ontoggle();
    set(stage(),'反馈方式','manual');
    expect(find(stage(),n=>n.tag==='details').open).toBe(true);
    await press(root,'抽一题');
    expect(solves).toBe(1);
    expect(arena().attrs['data-trainer-state']).toBe('playing');
    const decisions=find(stage(),n=>n.attrs['aria-label']==='当前决策');
    expect(decisions.children.map(n=>n.textContent)).toEqual(['河牌','当前节点：OOP 首次行动']);
    const tools=find(arena(),n=>n.attrs['aria-label']==='当前决策工具');
    const settings=tools.children[1],activePanel=find(arena(),n=>n.id==='trainer-active-settings');
    expect(tools.children.map(n=>n.attrs['aria-label'])).toEqual(['重新抽题','训练设置']);
    expect(activePanel.hidden).toBe(true);
    expect(settings.attrs['aria-controls']).toBe(activePanel.id);
    press(tools,'训练设置');
    expect(activePanel.hidden).toBe(false);
    expect(settings.attrs['aria-expanded']).toBe('true');
    expect(activePanel.textContent).toContain('起始街道');
    const settingsTitle=find(activePanel,n=>n.id===activePanel.attrs['aria-labelledby']);
    expect(settingsTitle.focused).toBe(true);
    expect(settingsTitle.tabIndex).toBe(-1);
    let prevented=false;
    const escape=(target)=>activePanel.onkeydown({key:'Escape',target,preventDefault(){prevented=true;},stopPropagation(){}});
    escape({tagName:'SELECT'});
    expect(prevented).toBe(false);
    expect(activePanel.hidden).toBe(false);
    escape({tagName:'H3'});
    expect(prevented).toBe(true);
    expect(activePanel.hidden).toBe(true);
    expect(settings.attrs['aria-expanded']).toBe('false');
    expect(settings.focused).toBe(true);
    press(tools,'训练设置');
    settings.focused=false;
    press(activePanel,'关闭训练设置');
    expect(activePanel.hidden).toBe(true);
    expect(settings.focused).toBe(true);
    expect(solves).toBe(1);
    expect(stage().textContent).toContain('底池 18 BB');
    expect(seat('hero').attrs['data-turn']).toBe('true');
    expect(seat('hero').textContent).toContain('OOP');
    expect(all(seat('hero'),n=>n.className?.startsWith('rw-p-card')&&!n.className.endsWith(' back'))).toHaveLength(2);
    expect(seat('opponent').children[0].children.map(n=>n.className)).toEqual(['rw-p-card back','rw-p-card back']);
    expect(find(felt(),n=>n.className==='rw-p-trainer-center').children[1].children.map(n=>n.textContent))
      .toEqual(['A♠','K♦','7♣','4♥','2♠']);
    expect(stage().children.indexOf(actionBar())).toBe(stage().children.indexOf(felt())+1);
    expect(actionBar().children.map(n=>[n.tag,n.attrs['data-action-tone']])).toEqual([['button','passive'],['button','aggressive']]);
    expect(actionBar().children[0].focused).toBe(true);
    const [check,bet]=actionBar().children;
    const move=(key,target=check,flags={})=>{
      let consumed=false;
      actionBar().onkeydown?.({key,target,...flags,preventDefault(){consumed=true;}});
      return consumed;
    };
    expect(actionBar().attrs['aria-describedby']).toBe('trainer-decision-keyboard-help');
    expect(move('ArrowRight',{tagName:'INPUT'})).toBe(false);
    expect(move('ArrowRight',check,{ctrlKey:true})).toBe(false);
    expect(move('ArrowRight',check,{isComposing:true})).toBe(false);
    expect(move('Tab')).toBe(false);
    expect(move('Enter')).toBe(false);
    expect(move(' ')).toBe(false);
    expect(bet.focused).toBeUndefined();
    expect(move('End')).toBe(true);
    expect(bet.focused).toBe(true);
    expect(move('ArrowRight',bet)).toBe(true); // clamp, don't cycle to another action
    check.focused=false;
    expect(move('ArrowLeft',bet)).toBe(true);
    expect(check.focused).toBe(true);
    bet.focused=false;
    expect(move('ArrowRight')).toBe(true);
    expect(bet.focused).toBe(true);
    check.focused=false;
    expect(move('Home',bet)).toBe(true);
    expect(check.focused).toBe(true);
    const feedbackPanel=()=>find(stage(),n=>n.attrs['aria-label']==='本题反馈');
    const feedbackData=()=>find(stage(),n=>n.attrs['aria-label']==='动作频率与 EV');
    const feedbackButton=label=>find(feedbackPanel(),n=>n.tag==='button'&&n.textContent===label);
    expect(feedbackPanel()).toBeUndefined();
    expect(memory.has(historyKey)).toBe(false);
    press(stage(),'过牌');
    expect(stage().textContent).not.toContain('模型 EV 损失');
    expect(stage().children.indexOf(feedbackPanel())).toBe(stage().children.indexOf(actionBar())+1);
    expect(feedbackButton('显示参考答案').focused).toBe(true);
    expect(feedbackData()).toBeUndefined();
    expect(seat('hero').attrs['data-turn']).toBeUndefined();
    expect(actionBar().children.map(n=>[n.disabled,n.className==='active'])).toEqual([[true,true],[true,false]]);
    expect(actionBar().onkeydown).toBeUndefined();
    expect(JSON.parse(memory.get(historyKey))).toHaveLength(1);
    press(stage(),'显示参考答案');
    expect(stage().textContent).toContain('模型 EV 损失');
    const saved=memory.get(historyKey);
    const [record]=JSON.parse(saved);
    expect(record.action).toBe('过牌');
    expect(feedbackButton('下一题').focused).toBe(true);
    const rows=feedbackData().children[1].children;
    expect(rows.map(tr=>tr.children[0].textContent)).toEqual(record.actions.map((v,i)=>v.label+(i===0?'（已选）':'')));
    expect(rows[0].attrs['data-selected']).toBe('true');
    expect(rows[1].attrs['data-selected']).toBeUndefined();
    failDraw=true;
    await press(feedbackPanel(),'下一题');
    expect(root.textContent).toContain('测试重抽失败');
    expect(feedbackButton('下一题').focused).toBe(true);
    expect(feedbackData()).toBeDefined();
    expect(memory.get(historyKey)).toBe(saved);
    failDraw=false;
    await press(feedbackPanel(),'下一题');
    expect(solves).toBe(3);
    expect(feedbackPanel()).toBeUndefined();
    expect(actionBar().children[0].focused).toBe(true);
    expect(memory.get(historyKey)).toBe(saved);
    ui.open('hands');
    expect(layout().children.map(n=>n.className)).toEqual(['rw-p-body','rw-p-sidebar']);
    expect(arena()).toBeUndefined();
  }finally{
    globalThis.document=oldDoc;globalThis.localStorage=oldStorage;
  }
});


test('Sessions date filtering uses actual timestamps and distinguishes no history from no matches',()=>{
  const oldDoc=globalThis.document,oldStorage=globalThis.localStorage;
  const head=new Node('head'),memory=new Map();
  globalThis.document={head,createElement:t=>new Node(t),querySelector:s=>find(head,n=>'#'+n.id===s)};
  globalThis.localStorage={getItem:k=>memory.get(k)??null,setItem:()=>{throw Error('selecting a view must not write');}};
  try{
    const root=new Node('main');
    const mount=()=>mountPractice(root,{api:()=>{throw Error('Session lists must not call the solver');}});
    mount().open('sessions');
    expect(root.textContent).toContain('还没有保存的决策训练记录');
    expect(find(root,n=>n.textContent==='导出 JSON'&&n.tag==='button').disabled).toBe(true);
    const past=new Date(Date.now()-10*86400000).toISOString();
    const recent=new Date(Date.now()-86400000).toISOString();
    memory.set('rw-v02-drill-history',JSON.stringify([{at:past,combo:'As Kd',run:'past',street:'flop'},{
      at:recent,combo:'Ac Ks',run:'present',street:'river',model:'河牌 CFR',loss:0,
    }]));
    mount().open('sessions');
    set(root,'训练记录日期','7');
    expect(find(root,n=>n.attrs['aria-label']==='训练记录日期').focused).toBe(true);
    expect(sessionRounds(root)).toHaveLength(1);
    expect(sessionRounds(root)[0].textContent).toContain('Ac Ks');
    set(root,'训练记录街道','flop');
    expect(root.textContent).toContain('当前筛选没有训练记录');
    expect(sessionRounds(root)).toHaveLength(0);
  }finally{
    globalThis.document=oldDoc;globalThis.localStorage=oldStorage;
  }
});


test('Range Builder constrains mixed actions and isolates keyboard edits and reversible history to a solved node',()=>{
  const oldDoc=globalThis.document,oldStorage=globalThis.localStorage,head=new Node('head');
  globalThis.document={head,createElement:t=>new Node(t),querySelector:s=>find(head,n=>'#'+n.id===s)};
  globalThis.localStorage={getItem:()=>null,setItem:()=>{throw Error('unsaved exercise');}};
  try{
    const root=new Node('main');
    const node={id:'oop',title:'OOP 首次行动',actions:['过牌','下注'],hands:[{hand:'AA',reach:3,p:.25},{hand:'AQs',reach:1,p:.75}]};
    const solution={version:'1',cfg:{board:'As Kd 7c 4h 2s'},nodes:[node]};
    let st={street:'river',node:'oop',result:solution};
    const ui=mountPractice(root,{getStudy:()=>st,api:()=>{throw Error('Range Builder uses the loaded solution');}});
    ui.open('range');
    const control=id=>find(root,n=>n.attrs['data-range-focus']===id);
    const tools=()=>find(root,n=>n.attrs['aria-label']==='范围编辑工具');
    const input=()=>find(tools(),n=>n.tag==='input');
    expect(control('undo').disabled).toBe(true);
    expect(control('AA').tabIndex).toBe(0);
    expect(control('AKs').disabled).toBe(true);
    control('AA').onkeydown({key:'ArrowRight',preventDefault(){}});
    expect(control('AA').tabIndex).toBe(-1);expect(control('AQs').tabIndex).toBe(0);
    input().value='150';control('AQs').onclick();
    expect(control('AQs').attrs['aria-label']).toBe('AQs · 下注 100.0% / 过牌 0.0%');
    expect(control('AQs').focused).toBe(true);
    expect(root.textContent).toContain('覆盖 25.0%');
    input().value='-30';control('AA').onclick();
    expect(control('AA').attrs['aria-label']).toBe('AA · 下注 0.0% / 过牌 100.0%');
    expect(root.textContent).not.toContain('25.00 个百分点');
    press(root,'提交并对照');
    expect(root.textContent).toContain('25.00 个百分点');
    press(root,'Reset · 重置');expect(root.textContent).toContain('0/2 类');
    press(root,'Undo · 撤销');expect(root.textContent).toContain('2/2 类');
    press(root,'Redo · 重做');expect(root.textContent).toContain('0/2 类');
    press(root,'Undo · 撤销');expect(root.textContent).toContain('2/2 类');
    input().value='50';control('AA').onclick();expect(control('redo').disabled).toBe(true);
    press(root,'Summary · 摘要');
    expect(root.textContent).toContain('不把未填入的牌型算作错误');
    st={...st,result:{...solution,version:'2'}};ui.sync();
    expect(root.textContent).toContain('0/2 类');
    expect(control('undo').disabled).toBe(true);
    st={...st,result:{...solution,nodes:[{...node,actions:['过牌','下注','全下']}]}};
    ui.sync();
    expect(root.textContent).toContain('两个合法动作的决策节点');
    expect(control('AA')).toBeUndefined();
  }finally{globalThis.document=oldDoc;globalThis.localStorage=oldStorage;}
});

test('Practice Play exposes six actual shortcut targets and divides only saved decisions into result buckets',()=>{
  const oldDoc=globalThis.document,oldStorage=globalThis.localStorage;
  const key='rw-v02-drill-history',head=new Node('head');
  const rows=[
    {run:'x',street:'river',model:'河牌 CFR',loss:0.05},
    {run:'x',street:'river',model:'河牌 CFR',loss:0.06},
    {street:'flop',model:'摊牌权益启发式',loss:4},
    {street:'river',model:'未知历史模型',loss:0},
  ];
  const saved=JSON.stringify(rows),writes=[];
  globalThis.document={head,createElement:t=>new Node(t),querySelector:s=>find(head,n=>'#'+n.id===s)};
  globalThis.localStorage={getItem:k=>k===key?saved:null,setItem:(...args)=>writes.push(args)};
  try{
    const root=new Node('main'),nav=[];
    const ui=mountPractice(root,{onNavigate:m=>nav.push(m),api:()=>{throw Error('Landing page must not call solver');}});
    ui.open('play');
    const links=all(root,n=>n.tag==='a');
    expect(links.map(a=>a.attrs.href)).toEqual(['trainer','range','drills','hands','sessions','stats'].map(s=>'/practice/'+s));
    let blocked=0;
    links[0].onclick({button:0,ctrlKey:true,preventDefault:()=>blocked++});
    expect(nav).toEqual([]);expect(blocked).toBe(0);
    // Enter on a link produces an unmodified click, with detail zero.
    links[0].onclick({button:0,detail:0,preventDefault:()=>blocked++});
    expect(nav).toEqual(['drill']);expect(blocked).toBe(1);
    expect(all(root,n=>n.className==='rw-p-play-metric').map(n=>n.children[1].textContent)).toEqual(['3','4','1','1','1','1']);
    expect(all(root,n=>n.tag==='progress').map(n=>[n.value,n.max])).toEqual([[1,4],[1,4],[1,4],[1,4]]);
    expect(writes).toEqual([]);
    const legacy=new Node('main');
    mountPractice(legacy,{hrefFor:m=>'#practice/'+(m==='drill'?'trainer':m)}).open('play');
    expect(all(legacy,n=>n.tag==='a')[0].attrs.href).toBe('#practice/trainer');
    globalThis.localStorage.getItem=()=>null;
    mountPractice(root,{}).open('play');
    expect(root.textContent).toContain('还没有已保存的练习决策');
    expect(all(root,n=>n.tag==='progress')).toHaveLength(0);
  }finally{globalThis.document=oldDoc;globalThis.localStorage=oldStorage;}
});

test('Range reference tools show only the current loaded node and preserve edit history',()=>{
  const oldDoc=globalThis.document,oldStorage=globalThis.localStorage,head=new Node('head');
  globalThis.document={head,createElement:t=>new Node(t),querySelector:s=>find(head,n=>'#'+n.id===s)};
  globalThis.localStorage={getItem:()=>null,setItem:()=>{throw Error('reference tools must not write');}};
  try{
    const root=new Node('main');
    const node={id:'oop',title:'OOP 首次行动',actions:['过牌','下注'],hands:[{hand:'AA',reach:3,p:.2},{hand:'AA',reach:1,p:.8},{hand:'AQs',reach:1,p:.6}]};
    const result={version:'onetest',cfg:{board:'As Kd 7c 4h 2s',pot:10,stack:30},nodes:[node]};
    let st={street:'flop',node:'oop',result};
    const ui=mountPractice(root,{getStudy:()=>st,api:()=>{throw Error('reference tools must not solve');}});
    ui.open('range');
    const control=id=>find(root,n=>n.attrs['data-range-focus']===id);
    const panel=()=>find(root,n=>n.id==='rw-p-range-utility');
    expect(panel().hidden).toBe(true);
    press(root,'Hint · 提示');
    expect(panel().textContent).toContain('AA · 过牌 65.0% / 下注 35.0%');
    expect(panel().textContent).toContain('启发式参考');
    expect(control('hint').focused).toBe(true);
    control('AA').onkeydown({key:'ArrowRight',preventDefault(){}});
    expect(panel().textContent).toContain('AQs · 过牌 40.0% / 下注 60.0%');
    control('AQs').onclick();
    press(root,'Tools · 工具');
    expect(control('hint').attrs['aria-expanded']).toBe('false');
    press(root,'清除当前牌型');expect(root.textContent).toContain('0/2 类');
    press(root,'Undo · 撤销');expect(root.textContent).toContain('1/2 类');
    press(root,'Table · 牌桌');
    expect(panel().textContent).toContain('OOP · 位置外');
    expect(panel().textContent).toContain('30 BB');
    expect(panel().textContent).toContain('A♠K♦7♣');
    expect(panel().textContent).not.toContain('4♥');
    expect(root.textContent).not.toContain('4h');
    st={...st,street:'preflop',result:{...result,cfg:{board:'As Kd 7c 4h 2s',pot:null,stack:30}}};
    ui.sync();
    expect(panel().hidden).toBe(true);
    press(root,'Table · 牌桌');
    expect(panel().textContent).toContain('翻前未发公共牌。');
    expect(panel().textContent).toContain('起始底池未记录');
    expect(root.textContent).not.toContain('As Kd');
  }finally{globalThis.document=oldDoc;globalThis.localStorage=oldStorage;}
});

test('Range Builder pins suit combinations; unit weights, class fallback and undo remain coherent',()=>{
  const oldDoc=globalThis.document,oldStorage=globalThis.localStorage,head=new Node('head');
  globalThis.document={head,createElement:t=>new Node(t),querySelector:s=>find(head,n=>'#'+n.id===s)};
  globalThis.localStorage={getItem:()=>null,setItem:()=>{throw Error('range draft must stay local');}};
  try{
    const root=new Node('main');
    const hands=[
      {hand:'AA',combo:'As Ah',reach:3,p:0},
      {hand:'AA',combo:'AcAd',reach:1,p:1},
      {hand:'AA',combo:'AsAc',reach:0,p:1},
      {hand:'AQs',combo:'Ah Qh',reach:2,p:1},
      {hand:'22',combo:'2s2c',reach:9,p:1}, // board-blocked
    ];
    const node={id:'oop',title:'OOP',actions:['过牌','下注'],hands};
    const st={street:'river',node:'oop',result:{version:'combos',cfg:{board:'Ks Kd 7c 4h 2s'},nodes:[node]}};
    const ui=mountPractice(root,{getStudy:()=>st,api:()=>{throw Error('must not call solver');}});
    ui.open('range');
    const control=id=>find(root,n=>n.attrs['data-range-focus']===id);
    const paint=value=>{find(root,n=>n.tag==='input').value=value;};
    press(root,'固定当前牌型 AA');
    expect(control('AA').attrs['data-range-pinned']).toBe('true');
    expect(control('22').disabled).toBe(true);
    expect(control('combo:AsAc')).toBeUndefined();
    set(root,'筛选组合包含花色','d');
    expect(control('combo:AsAh')).toBeUndefined();
    expect(control('combo:AdAc')).toBeDefined();
    paint('100');control('combo:AdAc').onclick();
    expect(control('combo:AdAc').focused).toBe(true);
    expect(root.textContent).not.toContain('加权绝对差');
    press(root,'提交并对照');
    expect(root.textContent).toContain('1/3 组合 · 覆盖 16.7% · 加权绝对差 0.00 个百分点');
    expect(control('combo:AdAc').textContent).toContain('单独设置');
    // Class paint fills the other reachable combos but does not override the pinned edit.
    paint('50');control('AA').onclick();
    expect(root.textContent).toContain('1/3 组合 · 覆盖 16.7% · 加权绝对差 0.00 个百分点');
    press(root,'重新提交并对照');
    expect(root.textContent).toContain('2/3 组合 · 覆盖 66.7% · 加权绝对差 37.50 个百分点');
    expect(control('combo:AdAc').textContent).toContain('100.0% 单独设置');
    expect(row(root,'AA').textContent).toContain('62.5%25.0%37.50 个百分点');
    set(root,'筛选组合包含花色','all');
    expect(control('combo:AsAh').textContent).toContain('50.0% 继承整类');
    control('remove:AdAc').onclick();
    expect(root.textContent).toContain('加权绝对差 37.50 个百分点');
    press(root,'重新提交并对照');
    expect(root.textContent).toContain('加权绝对差 50.00 个百分点');
    press(root,'Undo · 撤销');
    expect(root.textContent).toContain('草稿已修改');
    press(root,'重新提交并对照');
    expect(root.textContent).toContain('加权绝对差 37.50 个百分点');
    press(root,'Redo · 重做');
    press(root,'重新提交并对照');
    expect(root.textContent).toContain('加权绝对差 50.00 个百分点');
    press(root,'Undo · 撤销');
    control('AA').onkeydown({key:'ArrowRight',preventDefault(){}}); // AKs is blocked/unavailable
    expect(control('AQs').tabIndex).toBe(0);
    expect(root.textContent).toContain('已固定 AA');
    expect(control('combo:AdAc').textContent).toContain('100.0% 单独设置');
    press(root,'Reset · 重置');
    expect(root.textContent).toContain('0/3 组合 · 覆盖 0.0%');
    press(root,'Undo · 撤销');
    expect(root.textContent).toContain('2/3 组合');
  }finally{globalThis.document=oldDoc;globalThis.localStorage=oldStorage;}
});

test('Range Builder exports exact edited frequencies, complements, and no missing combinations',()=>{
  const oldDoc=globalThis.document,oldStorage=globalThis.localStorage,head=new Node('head');
  globalThis.document={head,createElement:t=>new Node(t),querySelector:s=>find(head,n=>'#'+n.id===s)};
  globalThis.localStorage={getItem:()=>null,setItem:()=>{throw Error('text export must not affect storage');}};
  try{
    const root=new Node('main');
    const node={id:'oop',title:'OOP',actions:['过牌','下注'],hands:[
      {hand:'AA',combo:'As Ah',reach:3,p:0},{hand:'AA',combo:'AcAd',reach:1,p:1},
      {hand:'AA',combo:'AdAs',reach:0,p:1},{hand:'AA',reach:1,p:0.5},
      {hand:'QQ',combo:'QsQd',reach:2,p:0.2},{hand:'22',combo:'2s2c',reach:9,p:1},
    ]};
    const result={version:'export',cfg:{board:'Ks Kd 7c 4h 2s'},nodes:[node]};
    const ui=mountPractice(root,{getStudy:()=>({street:'river',node:'oop',result}),
      api:()=>{throw Error('text export must not call solver');}});
    ui.open('range');
    const control=id=>find(root,n=>n.attrs['data-range-focus']===id);
    const output=()=>find(root,n=>n.attrs['aria-label']==='加权组合范围文本');
    const paint=value=>{find(root,n=>n.tag==='input').value=value;};
    press(root,'Tools · 工具');press(root,'显示范围文本');
    expect(control('range-export-toggle').focused).toBe(true);
    expect(output().hidden).toBe(true);
    expect(root.textContent).toContain('没有已填写的具体组合');
    paint('75');control('AA').onclick();
    press(root,'固定当前牌型 AA');paint('0');control('combo:AdAc').onclick();
    expect(output().readOnly).toBe(true);expect(output().hidden).toBe(false);
    expect(output().value).toBe('AdAc:0, AsAh:0.75');
    expect(parseRange(output().value)).toEqual([{a:0,b:1,w:0.75}]);
    set(root,'导出动作','0');
    expect(output().value).toBe('AdAc:1, AsAh:0.25');
    press(root,'Undo · 撤销');expect(output().value).toBe('AdAc:0.25, AsAh:0.25');
    press(root,'Redo · 重做');expect(output().value).toBe('AdAc:1, AsAh:0.25');
    result.version='new node';ui.sync();
    expect(output()).toBeUndefined();
    press(root,'Tools · 工具');press(root,'显示范围文本');
    expect(output().hidden).toBe(true);
    expect(find(root,n=>n.attrs['aria-label']==='导出动作').value).toBe('1');
  }finally{globalThis.document=oldDoc;globalThis.localStorage=oldStorage;}
});

test('Range Builder can paint a reachable category in one reversible step without overwriting combo overrides',()=>{
  const oldDoc=globalThis.document,oldStorage=globalThis.localStorage,head=new Node('head');
  globalThis.document={head,createElement:t=>new Node(t),querySelector:s=>find(head,n=>'#'+n.id===s)};
  globalThis.localStorage={getItem:()=>null,setItem:()=>{throw Error('range edits must stay in this exercise');}};
  try{
    const root=new Node('main');
    const node={id:'oop',title:'OOP',actions:['过牌','下注'],hands:[
      {hand:'AA',combo:'As Ah',reach:3,p:0},{hand:'AA',combo:'AcAd',reach:1,p:1},
      {hand:'QQ',combo:'QsQd',reach:2,p:0.2},{hand:'AKs',combo:'AhKh',reach:1,p:0.8},
      {hand:'22',combo:'2s2c',reach:9,p:1}, // river blocker
    ]};
    mountPractice(root,{getStudy:()=>({street:'river',node:'oop',result:{version:'bulk',cfg:{board:'Ks Kd 7c 4h 2s'},nodes:[node]}}),
      api:()=>{throw Error('must not call solver');}}).open('range');
    const control=id=>find(root,n=>n.attrs['data-range-focus']===id);
    const paint=value=>{find(root,n=>n.tag==='input').value=value;};
    press(root,'固定当前牌型 AA');
    paint('100');control('combo:AdAc').onclick();
    press(root,'Tools · 工具');
    expect(root.textContent).toContain('当前节点 2 个可达牌型');
    set(root,'批量范围类别','offsuit');
    expect(control('bulk-apply').disabled).toBe(true);
    expect(root.textContent).toContain('当前节点没有此类别的可达牌型');
    set(root,'批量范围类别','pair');
    paint('50');press(root,'批量应用画笔');
    expect(control('bulk-apply').focused).toBe(true);
    expect(control('combo:AdAc').textContent).toContain('100.0% 单独设置');
    expect(control('combo:AsAh').textContent).toContain('50.0% 继承整类');
    expect(control('QQ').attrs['aria-label']).toContain('下注 50.0%');
    expect(control('AKs').attrs['aria-label']).toBe('AKs');
    expect(control('22').disabled).toBe(true);
    expect(root.textContent).toContain('3/4 组合');
    press(root,'批量应用画笔'); // identical stroke does not add an undo step
    press(root,'Undo · 撤销');
    expect(root.textContent).toContain('1/4 组合');
    expect(control('combo:AdAc').textContent).toContain('100.0% 单独设置');
    expect(control('QQ').attrs['aria-label']).toBe('QQ');
    press(root,'Redo · 重做');
    expect(root.textContent).toContain('3/4 组合');
  }finally{globalThis.document=oldDoc;globalThis.localStorage=oldStorage;}
});

test('optional Trainer RNG stays stable through display toggles and grading but rolls for a new decision',async()=>{
  const oldDoc=globalThis.document,oldStorage=globalThis.localStorage,head=new Node('head');
  const mem=new Map();
  globalThis.document={head,createElement:t=>new Node(t),querySelector:s=>find(head,n=>'#'+n.id===s)};
  globalThis.localStorage={getItem:k=>mem.get(k),setItem:(k,v)=>mem.set(k,v)};
  const cfg={board:'As Kd 7c 4h 2s',pot:12,stack:25,bet:6,iterations:20,oop:'AhAc',ip:'KhKc'};
  const solution=solve(cfg);
  const root=new Node('main');
  let rolls=0;
  const cb=()=>find(root,n=>n.tag==='input'&&n.type==='checkbox');
  const show=checked=>{const c=cb();c.checked=checked;c.onchange();};
  const chip=()=>find(root,n=>n.className==='rw-p-fact rw-p-rng-roll');
  try{
    const ui=mountPractice(root,{getStudy:()=>({street:'river',config:cfg}),api:async()=>solution,trainingRoll:()=>++rolls===1?1:100});
    ui.fromStudy();
    expect(cb().checked).toBe(false);
    await press(root,'抽一题');
    expect(chip().hidden).toBe(true);expect(rolls).toBe(0);
    show(true);expect(chip().hidden).toBe(false);expect(chip().textContent).toBe('随机数 1');
    show(false);expect(chip().hidden).toBe(true);
    show(true);expect(chip().textContent).toBe('随机数 1');expect(rolls).toBe(1);
    press(root,'过牌');
    const node=solution.nodes.find(n=>n.id==='oop');
    const expected=gradePracticeChoice(node,node.hands.find(h=>h.reach>0),0).loss;
    const [entry]=JSON.parse(mem.get('rw-v02-drill-history'));
    expect(entry.loss).toBe(expected);expect(entry).not.toHaveProperty('rngRoll');
    expect(chip().textContent).toBe('随机数 1');expect(rolls).toBe(1);
    await press(root,'重新抽题');
    expect(chip().textContent).toBe('随机数 100');expect(rolls).toBe(2);
    const restored=new Node('main');mountPractice(restored,{});
    expect(find(restored,n=>n.tag==='input'&&n.type==='checkbox').checked).toBe(true);
  }finally{globalThis.document=oldDoc;globalThis.localStorage=oldStorage;}
});

test('classic Trainer sends exactly the specified street board and preserves it on advancing only',async()=>{
  const previousDocument=globalThis.document,previousStorage=globalThis.localStorage,head=new Node('head');
  const mem=new Map(),root=new Node('main');
  globalThis.document={head,createElement:t=>new Node(t),querySelector:s=>find(head,n=>'#'+n.id===s)};
  globalThis.localStorage={getItem:k=>mem.get(k),setItem:(k,v)=>mem.set(k,v)};
  const config={board:'8c 7d 6s 5c 4h',pot:12,stack:25,bet:6,iterations:20,oop:'AhAc',ip:'KhKc'};
  const requests=[];
  const byLabel=label=>find(root,n=>n.attrs['aria-label']===label);
  const board=()=>byLabel('指定公共牌');
  const write=value=>{const field=board();field.value=value;field.oninput();};
  try{
    const ui=mountPractice(root,{getStudy:()=>({street:'flop',config}),
      api:async (mode,cfg)=>{
        requests.push({mode,cfg});
        return {cfg,nodes:[{id:'oop',title:'OOP 首次行动',actions:['过牌','下注'],hands:[{combo:'AhAc',reach:1,p:0.5,v:[0,0]}]}]};
      }});
    expect(board()).toBeUndefined();
    ui.fromStudy();expect(board()).toBeDefined();
    write('As Ad');await press(root,'抽一题');
    expect(root.textContent).toContain('恰好 3 张');expect(requests).toHaveLength(0);
    write('As As 5s');await press(root,'抽一题');
    expect(root.textContent).toContain('重复的牌');expect(requests).toHaveLength(0);
    write('as 10♦ 2s');await press(root,'抽一题');
    expect(requests[0]).toMatchObject({mode:'study',cfg:{street:'flop',board:'As Td 2s',oop:'AhAc',ip:'KhKc'}});
    expect(find(root,n=>n.tag==='button'&&n.textContent==='保存当前训练设置').disabled).toBe(true);
    press(root,'过牌');expect(JSON.parse(mem.get('rw-v02-drill-history'))[0].board).toBe('As Td 2s');
    const review=find(root,n=>n.attrs['aria-label']==='本题反馈');
    expect(find(review,n=>n.attrs['aria-label']==='动作频率与 EV')).toBeDefined();
    expect(find(review,n=>n.tag==='button'&&n.textContent==='下一题').focused).toBe(true);
    expect(find(review,n=>n.tag==='button'&&n.textContent==='显示参考答案')).toBeUndefined();
    await press(review,'下一街：转牌');
    expect(find(root,n=>n.attrs['aria-label']==='本题反馈')).toBeUndefined();
    expect(find(root,n=>n.attrs['aria-label']==='决策选项').children[0].focused).toBe(true);
    const next=cards(requests[1].cfg.board);
    expect(next.slice(0,3)).toEqual(cards('As Td 2s'));
    expect(next.slice(3)).toHaveLength(1);
    expect(next.some(c=>cards('AhAc').includes(c))).toBe(false);
    expect(board().value).toBe('');
    set(root,'起始街道','river');
    write('Ah Td 2s 3c 4c');await press(root,'抽一题');
    expect(root.textContent).toContain('阻断了一个范围');expect(requests).toHaveLength(2);
    set(root,'起始街道','preflop');expect(board()).toBeUndefined();
    ui.fromStudy();await press(root,'抽一题');
    expect(config.board).toBe('8c 7d 6s 5c 4h');
    expect(requests[2].cfg.board).toBe('8c 7d 6s');
  }finally{globalThis.document=previousDocument;globalThis.localStorage=previousStorage;}
});

test('classic Trainer selects only a reachable exact hero without changing the solver range or revealing the opponent',async()=>{
  const previousDocument=globalThis.document,previousStorage=globalThis.localStorage,head=new Node('head');
  const mem=new Map(),root=new Node('main');
  globalThis.document={head,createElement:t=>new Node(t),querySelector:s=>find(head,n=>'#'+n.id===s)};
  globalThis.localStorage={getItem:k=>mem.get(k),setItem:(k,v)=>mem.set(k,v)};
  const config={board:'8c 7d 6s 5c 4h',pot:12,stack:25,bet:6,iterations:20,oop:'AhAc KhKc',ip:'QhQc'};
  const requests=[];
  const write=(name,value)=>{const field=find(root,n=>n.attrs['aria-label']===name);field.value=value;field.oninput();};
  try{
    const ui=mountPractice(root,{getStudy:()=>({street:'flop',config}),api:async(mode,cfg)=>{
      requests.push({mode,cfg});
      return {cfg,nodes:[{id:'oop',title:'OOP 首次行动',actions:['过牌','下注'],hands:[
        {combo:'KhKc',reach:50,p:.9,ev:[4,3]},
        {combo:'AhAc',reach:1,p:.2,ev:[2,5]},
        {combo:'9h9c',reach:0,p:.8,ev:[1,4]},
      ]}]};
    }});
    ui.fromStudy();
    write('指定手牌','Ah Ah');await press(root,'抽一题');
    expect(root.textContent).toContain('重复');expect(requests).toHaveLength(0);
    expect(find(root,n=>n.attrs['aria-label']==='指定手牌').focused).toBe(true);
    write('指定手牌','Ah Ac');write('指定公共牌','Ah Td 2s');await press(root,'抽一题');
    expect(root.textContent).toContain('公共牌与手牌冲突');expect(requests).toHaveLength(0);
    expect(find(root,n=>n.attrs['aria-label']==='指定公共牌').focused).toBe(true);
    write('指定公共牌','As Td 2s');write('指定手牌','9c 9h');await press(root,'抽一题');
    expect(root.textContent).toContain('指定手牌不在此决策节点的有效范围中');expect(requests).toHaveLength(1);
    expect(find(root,n=>n.attrs['aria-label']==='指定手牌').focused).toBe(true);
    write('指定手牌','a♣ a♥');await press(root,'抽一题');
    expect(requests[1].cfg).toMatchObject({oop:config.oop,ip:config.ip,board:'As Td 2s'});
    expect(root.textContent).toContain('对手 · 底牌隐藏');
    expect(find(root,n=>n.tag==='button'&&n.textContent==='保存当前训练设置').disabled).toBe(true);
    press(root,'过牌');
    const [entry]=JSON.parse(mem.get('rw-v02-drill-history'));
    expect(entry).toMatchObject({combo:'AhAc',loss:3});expect(entry).not.toHaveProperty('trainerHero');
    await press(root,'下一街：转牌');
    expect(cards(requests[2].cfg.board).some(c=>cards('AhAc').includes(c))).toBe(false);
    press(root,'过牌');
    expect(JSON.parse(mem.get('rw-v02-drill-history'))[0].combo).toBe('AhAc');
  }finally{globalThis.document=previousDocument;globalThis.localStorage=previousStorage;}
});

test('Sessions reaches past the former cutoff and returns to the exact later-page decision',()=>{
  const oldDoc=globalThis.document,oldStorage=globalThis.localStorage;
  const head=new Node('head'),key='rw-v02-drill-history';
  const rows=Array.from({length:105},(_,index)=>({
    run:'session-'+index,at:new Date(Date.UTC(2026,10,24,12,0,59)-index*1000).toISOString(),
    combo:'As Kd',node:'OOP',action:'过牌',street:index===104?'flop':'river',
    loss:index===104?0.42:0,model:index===104?'摊牌权益启发式':'河牌 CFR',
    drill:{name:`Sample ${index}`}
  }));
  globalThis.document={head,createElement:t=>new Node(t),querySelector:s=>find(head,n=>'#'+n.id===s)};
  globalThis.localStorage={getItem:k=>k===key?JSON.stringify(rows):null,setItem:()=>{throw Error('Pagination must not write training data');}};
  try{
    const root=new Node('main');
    let ui;
    ui=mountPractice(root,{api:()=>{throw Error('Pagination must not solve');},onNavigate:page=>{ui.sync();ui.open(page);}});
    ui.open('sessions');
    expect(root.textContent).toContain('第 1–10 轮，共 105 轮');
    expect(row(root,'翻牌')?.children.map(n=>n.textContent)).toEqual(['翻牌','1','1','0','—','1','0.420 BB','0']);
    for(let i=0;i<10;i++)press(root,'下一页');
    expect(root.textContent).toContain('第 101–105 轮，共 105 轮');
    expect(sessionRounds(root)).toHaveLength(5);
    expect(find(root,n=>n.attrs['aria-label']==='上一页').focused).toBe(true);
    const last=sessionRounds(root).at(-1);last.open=true;last.ontoggle();
    press(last,'回看此决策');
    expect(root.textContent).toContain('启发式 EV 差 0.420 BB');
    press(root,'返回训练记录');
    expect(root.textContent).toContain('第 101–105 轮，共 105 轮');
    expect(find(sessionRounds(root).at(-1),n=>n.textContent==='回看此决策'&&n.tag==='button').focused).toBe(true);
    set(root,'训练记录街道','river');
    expect(root.textContent).toContain('第 1–10 轮，共 104 轮');
    set(root,'训练记录街道','flop');
    expect(sessionRounds(root)).toHaveLength(1);
    expect(find(root,n=>n.attrs['aria-label']==='训练轮次分页')).toBeFalsy();
  }finally{globalThis.document=oldDoc;globalThis.localStorage=oldStorage;}
});

test('Trainer keeps an active preset unchanged and a fresh draw restarts that preset after advancing',async()=>{
  const previousDocument=globalThis.document,previousStorage=globalThis.localStorage,head=new Node('head');
  const root=new Node('main'),hist='rw-v02-drill-history',keys='rw-v02-drill-presets';
  const config={board:'As Kd 7c 4h 2s',pot:12,stack:25,bet:6,iterations:20,oop:'AhAc',ip:'KhKc'};
  const preset={id:'00000000-0000-4000-8000-000000000025',name:'翻牌手动练习',street:'flop',nodeID:'oop',feedback:'manual',config};
  const mem=new Map([[keys,JSON.stringify([preset])]]),requests=[];
  globalThis.document={head,createElement:t=>new Node(t),querySelector:s=>find(head,n=>'#'+n.id===s)};
  globalThis.localStorage={getItem:k=>mem.get(k),setItem:(k,v)=>mem.set(k,v)};
  const byLabel=label=>find(root,n=>n.attrs['aria-label']===label);
  try{
    const ui=mountPractice(root,{getStudy:()=>({street:'river',node:'ipAfterCheck',config}),api:async (mode,cfg)=>{
      requests.push([mode,cfg]);
      return {cfg,nodes:[{id:'oop',title:'OOP 首次行动',actions:['过牌','下注'],hands:[{combo:'AhAc',reach:1,p:.5,v:[0,0]}]}]};
    }});
    ui.sync();
    press(root,preset.name);
    for(const label of ['起始街道','决策节点','反馈方式'])expect(byLabel(label).disabled).toBe(true);
    set(root,'起始街道','river');set(root,'决策节点','ipFacingBet');set(root,'反馈方式','instant');
    await press(root,'抽一题');press(root,'过牌');
    expect(root.textContent).toContain('显示参考答案');
    await press(root,'下一街：转牌');press(root,'过牌');
    await press(root,'下一题');
    expect(requests.map(([mode,cfg])=>[mode,cfg.street])).toEqual([['study','flop'],['study','turn'],['study','flop']]);
    expect(JSON.parse(mem.get(hist)).map(x=>[x.street,x.drill])).toEqual([['turn',preset],['flop',preset]]);
    press(root,'退出预设，跟随研究局面');
    expect(byLabel('起始街道').value).toBe('river');
    expect(byLabel('起始街道').focused).toBe(true);
    expect(byLabel('决策节点').disabled).toBe(false);
    expect(byLabel('反馈方式').value).toBe('instant');
    expect(byLabel('决策选项')).toBeUndefined();
    expect(JSON.parse(mem.get(hist))).toHaveLength(2);
    expect(JSON.parse(mem.get(keys))).toEqual([preset]);
  }finally{globalThis.document=previousDocument;globalThis.localStorage=previousStorage;}
});

test('Hands pages the complete ranked cohort and moves a selected replay with its new rank',()=>{
  const previousDocument=globalThis.document,previousStorage=globalThis.localStorage,head=new Node('head');
  const key='rw-v02-drill-history';
  const rows=Array.from({length:105},(_,i)=>({
    run:'sample-'+i,at:new Date(Date.UTC(2026,10,24,12,0,0)-i*1000).toISOString(),
    combo:i===104?'Ac Kd':'As Kh',node:'OOP',action:'过牌',street:'river',model:'河牌 CFR',loss:i===104?4:0,
  }));
  rows.push({...rows.at(-1),street:'flop',model:'摊牌权益启发式',loss:.42});
  const saved=JSON.stringify(rows),mem=new Map([[key,saved]]);
  globalThis.localStorage={getItem:k=>mem.get(k),setItem:(k,v)=>mem.set(k,v)};
  globalThis.document={head,createElement:t=>new Node(t),querySelector:s=>find(head,n=>'#'+n.id===s)};
  try{
    const root=new Node('main');
    mountPractice(root,{api:()=>{throw Error('Pagination must not solve');}}).open('hands');
    const control=name=>find(root,n=>n.attrs['aria-label']===name);
    const pageRows=()=>all(control('练习手牌表格'),n=>n.tag==='button');
    const pageControl=label=>find(control('练习手牌分页'),n=>n.tag==='button'&&n.textContent===label);
    expect(root.textContent).toContain('筛选后 105 手牌 · 第 1–10 手');
    expect(pageRows()).toHaveLength(10);
    expect(pageControl('上一页').disabled).toBe(true);
    for(let i=0;i<10;i++)pageControl('下一页').onclick();
    expect(root.textContent).toContain('筛选后 105 手牌 · 第 101–105 手');
    expect(pageRows()).toHaveLength(5);
    expect(pageControl('下一页').disabled).toBe(true);
    expect(pageControl('上一页').focused).toBe(true);
    const oldest=control('回看 Ac Kd');
    oldest.onclick();
    press(root,'翻牌 · 过牌');
    expect(root.textContent).toContain('启发式 EV 差 0.420 BB');
    press(root,'返回手牌列表');
    expect(oldest.focused).toBe(true);
    set(root,'手牌排序','cfr');
    expect(root.textContent).toContain('筛选后 105 手牌 · 第 1–10 手');
    expect(pageRows()[0].attrs['aria-label']).toBe('回看 Ac Kd');
    expect(control('回看 Ac Kd').attrs['aria-pressed']).toBe('true');
    expect(root.textContent).toContain('启发式 EV 差 0.420 BB');
    set(root,'手牌街道','river');
    expect(root.textContent).toContain('模型 EV 损失 4.000 BB');
    set(root,'手牌结果','needs-review');
    expect(root.textContent).toContain('筛选后 1 手牌 · 第 1–1 手');
    expect(control('练习手牌分页')).toBeFalsy();
    expect(mem.get(key)).toBe(saved);
  }finally{globalThis.document=previousDocument;globalThis.localStorage=previousStorage;}
});

test('Trainer feedback reviews the exact saved decision despite old Hands filters and returns without drawing',async()=>{
  const oldDoc=globalThis.document,oldStorage=globalThis.localStorage,head=new Node('head');
  const root=new Node('main'),history='rw-v02-drill-history',filters='rw-v02-drill-hands-filters';
  const filterText=JSON.stringify({search:'not-a-matching-combo',street:'preflop',result:'all',sort:'recent'});
  const mem=new Map([[filters,filterText]]),calls=[];
  const config={board:'As Kd 7c 4h 2s',pot:12,stack:25,bet:6,iterations:20,oop:'AhAc',ip:'KhKc'};
  globalThis.document={head,createElement:t=>new Node(t),querySelector:s=>find(head,n=>'#'+n.id===s)};
  globalThis.localStorage={getItem:k=>mem.get(k),setItem:(k,v)=>mem.set(k,v)};
  const button=label=>find(root,n=>n.tag==='button'&&n.textContent===label);
  const street=label=>button(label).attrs['aria-pressed'];
  try{
    let ui;
    ui=mountPractice(root,{getStudy:()=>({street:'flop',config}),onNavigate:p=>{ui.sync();ui.open(p);},api:async (route,cfg)=>{
      calls.push([route,cfg.street]);
      return {cfg,nodes:[{id:'oop',title:'OOP 首次行动',actions:['过牌','下注'],hands:[{combo:'AhAc',reach:1,p:.5,v:[0,0]}]}]};
    }});
    ui.sync();set(root,'反馈方式','manual');
    await press(root,'抽一题');press(root,'过牌');
    expect(button('回看本次决策')).toBeUndefined();
    await press(root,'下一街：转牌');press(root,'下注');
    expect(button('回看本次决策')).toBeUndefined();
    press(root,'显示参考答案');
    const saved=mem.get(history);
    press(root,'回看本次决策');
    expect(find(root,n=>n.attrs['aria-label']==='搜索练习手牌')).toBeUndefined();
    expect(find(root,n=>n.tag==='h3'&&n.textContent==='回看 · AhAc').focused).toBe(true);
    expect(street('转牌 · 下注')).toBe('true');
    expect(street('翻牌 · 过牌')).toBe('false');
    press(root,'翻牌 · 过牌');
    expect(street('翻牌 · 过牌')).toBe('true');
    press(root,'返回当前训练');
    expect(button('回看本次决策').focused).toBe(true);
    expect(root.textContent).toContain('已选 下注');
    expect(mem.get(history)).toBe(saved);
    expect(mem.get(filters)).toBe(filterText);
    expect(calls).toEqual([['study','flop'],['study','turn']]);
    press(root,'回看本次决策');
    expect(street('转牌 · 下注')).toBe('true');
    press(root,'Trainer · 决策训练');
    press(root,'Hands · 练习手牌');
    expect(find(root,n=>n.attrs['aria-label']==='搜索练习手牌').value).toBe('not-a-matching-combo');
    expect(root.textContent).toContain('暂无符合条件的记录');
  }finally{globalThis.document=oldDoc;globalThis.localStorage=oldStorage;}
});

test('Trainer edits the exact saved drill, preserves an answered question on cancel, and loads changes only after successful save',async()=>{
  const oldDoc=globalThis.document,oldStorage=globalThis.localStorage,head=new Node('head'),root=new Node('main');
  const key='rw-v02-drill-presets',history='rw-v02-drill-history';
  const origin={...portableDrill('要修改的预设'),id:'00000000-0000-4000-8000-000000000097',street:'flop',feedback:'manual'};
  const other={...portableDrill('另一预设'),id:'00000000-0000-4000-8000-000000000098'};
  const mem=new Map([[key,JSON.stringify([other,origin])]]),runs=[];
  let reject=false;
  globalThis.document={head,createElement:t=>new Node(t),querySelector:s=>find(head,n=>'#'+n.id===s)};
  globalThis.localStorage={getItem:k=>mem.get(k),setItem:(k,v)=>{if(reject&&k===key)throw Error('blocked');mem.set(k,v);}};
  const button=(label)=>find(root,n=>n.tag==='button'&&n.textContent===label);
  const aria=(label)=>find(root,n=>n.attrs['aria-label']===label);
  const nameField=()=>find(root,n=>n.tag==='input'&&n.maxLength===48);
  try{
    let ui;
    ui=mountPractice(root,{getStudy:()=>({street:'river',node:'oop',config:origin.config}),onNavigate:next=>{ui.sync();ui.open(next);},api:async(mode,cfg)=>{
      runs.push(cfg.street);
      return {cfg,nodes:[{id:'oop',title:'OOP 首次行动',actions:['过牌','下注'],hands:[{combo:'AhAc',reach:1,p:.5,v:[0,0]}]}]};
    }});
    ui.open('presets');
    press(row(root,origin.name),'使用');await press(root,'抽一题');press(root,'过牌');
    expect(root.textContent).toContain('显示参考答案');
    const snapshot=mem.get(history);
    aria('训练设置').onclick();
    press(root,'编辑此预设');
    expect(nameField().value).toBe(origin.name);
    expect(nameField().focused).toBe(true);
    input(root,'丢弃此修改');
    press(root,'取消');
    expect(root.textContent).toContain('显示参考答案');
    expect(button('编辑此预设').focused).toBe(true);
    expect(aria('训练设置').attrs['aria-expanded']).toBe('true');
    expect(mem.get(history)).toBe(snapshot);
    expect(JSON.parse(mem.get(key))).toEqual([other,origin]);

    press(root,'编辑此预设');
    input(root,'修改后的预设');
    set(root,'预设起始街道','turn');set(root,'预设反馈','instant');
    reject=true;press(root,'保存修改');
    expect(root.textContent).toContain('浏览器存储不可用');
    expect(nameField().value).toBe('修改后的预设');
    expect(nameField().focused).toBe(true);
    expect(JSON.parse(mem.get(key))).toEqual([other,origin]);
    reject=false;press(root,'保存修改');
    const revised={...origin,name:'修改后的预设',street:'turn',feedback:'instant'};
    expect(JSON.parse(mem.get(key))).toEqual([other,revised]);
    expect(root.textContent).toContain('已加载训练预设：修改后的预设');
    expect(button('抽一题').focused).toBe(true);
    expect(button('显示参考答案')).toBeUndefined();
    expect(aria('起始街道').value).toBe('turn');
    expect(mem.get(history)).toBe(snapshot);
    expect(runs).toEqual(['flop']);
    await press(root,'抽一题');press(root,'过牌');
    expect(button('显示参考答案')).toBeUndefined();
    expect(JSON.parse(mem.get(history)).map(x=>x.drill)).toEqual([revised,origin]);
    expect(runs).toEqual(['flop','turn']);
  }finally{globalThis.document=oldDoc;globalThis.localStorage=oldStorage;}
});

test('Trainer My Drills filters locally without rewriting presets or clearing a loaded drill',()=>{
  const oldDoc=globalThis.document,oldStorage=globalThis.localStorage;
  const head=new Node('head'),root=new Node('main'),key='rw-v02-drill-presets';
  const first={...portableDrill('River Alpha'),id:'00000000-0000-4000-8000-000000000011',tags:['学习','Value']};
  const second={...portableDrill('River Beta'),id:'00000000-0000-4000-8000-000000000012',tags:['学习','Bluff']};
  const third={...portableDrill('Third'),id:'00000000-0000-4000-8000-000000000013',tags:['e\u0301quity','value']};
  const initial=JSON.stringify([first,second,third]);
  let value=initial,writes=0;
  globalThis.document={head,createElement:t=>new Node(t),querySelector:s=>find(head,n=>'#'+n.id===s)};
  globalThis.localStorage={getItem:k=>k===key?value:null,setItem:()=>{writes++;}};
  const byLabel=label=>find(root,n=>n.attrs['aria-label']===label);
  const search=v=>{const field=byLabel('搜索训练预设');field.value=v;field.oninput();return field;};
  const names=()=>byLabel('匹配训练预设').children.filter(n=>n.tag==='button').map(n=>n.textContent);
  try{
    const ui=mountPractice(root,{api:()=>{throw Error('Filtering must not draw or solve');}});
    ui.sync();
    expect(names()).toEqual(['River Alpha','River Beta','Third']);
    expect(byLabel('训练预设标签').children.map(o=>o.value).filter(v=>v==='value')).toHaveLength(1);
    const field=search(' river ');
    expect(names()).toEqual(['River Alpha','River Beta']);
    expect(byLabel('搜索训练预设')).toBe(field);
    set(root,'训练预设标签','value');
    expect(names()).toEqual(['River Alpha']);
    press(byLabel('匹配训练预设'),'River Alpha');
    expect(root.textContent).toContain('已加载训练预设：River Alpha');
    expect(byLabel('起始街道').disabled).toBe(true);
    const start=find(root,n=>n.tag==='button'&&n.textContent==='抽一题');
    expect(start.focused).toBe(true);
    expect(names()).toEqual(['River Alpha']);
    expect(byLabel('匹配训练预设').children[0].attrs['aria-pressed']).toBe('true');
    search('ÉQUITY');
    expect(names()).toEqual(['Third']);
    expect(root.textContent).toContain('当前已加载的预设仍在使用。');
    search('zero hit');
    expect(root.textContent).toContain('没有符合筛选的预设。');
    expect(root.textContent).toContain('已加载训练预设：River Alpha');
    press(root,'My Drills');
    expect(byLabel('My Drills').focused).toBe(true);
    expect(byLabel('搜索训练预设').value).toBe('zero hit');
    expect(byLabel('训练预设标签').value).toBe('value');
    press(root,'清除预设筛选');
    expect(names()).toEqual(['River Alpha','River Beta','Third']);
    expect(byLabel('搜索训练预设').focused).toBe(true);
    expect(writes).toBe(0);
    expect(value).toBe(initial);

    value='[]';const emptyRoot=new Node('main');
    mountPractice(emptyRoot,{api:()=>{throw Error('Empty list must not draw');}}).sync();
    expect(emptyRoot.textContent).toContain('还没有保存的本地训练。');
    expect(emptyRoot.textContent).not.toContain('没有符合筛选的预设。');
  }finally{globalThis.document=oldDoc;globalThis.localStorage=oldStorage;}
});

test('Trainer appends beyond 1000 decisions and exports all pending records even when Sessions is filtered',async()=>{
  const oldDoc=globalThis.document,oldStorage=globalThis.localStorage,head=new Node('head'),root=new Node('main');
  const key='rw-v02-drill-history',mem=new Map(),oldCreate=URL.createObjectURL;
  const cfg={board:'As Kd 7c 4h 2s',pot:18,stack:30,bet:8,oop:'AhKh',ip:'AdKc',iterations:80};
  const initial=Array.from({length:1000},(_,i)=>({
    run:'synthetic-'+i,at:'2026-01-01T00:00:00.000Z',street:'river',combo:'AhKh',loss:0,model:'河牌 CFR'
  }));
  mem.set(key,JSON.stringify(initial));
  let reject=false,exported,download;
  globalThis.document={head,createElement:t=>{
    const element=new Node(t);
    if(t==='a')element.click=()=>{download=element.download;};
    return element;
  },querySelector:s=>find(head,n=>'#'+n.id===s)};
  globalThis.localStorage={getItem:k=>mem.get(k)??null,setItem:(k,v)=>{if(reject&&k===key)throw Error('QuotaExceeded');mem.set(k,v);}};
  URL.createObjectURL=blob=>{exported=blob;return 'blob:test-training-export';};
  const byLabel=label=>find(root,n=>n.attrs['aria-label']===label);
  const raw=()=>mem.get(key),rows=()=>JSON.parse(raw()),text=()=>root.textContent;
  try{
    const ui=mountPractice(root,{getStudy:()=>({street:'river',config:cfg,node:'oop'}),api:async(_,cfg)=>({
      cfg,nodes:[{id:'oop',title:'OOP 首次行动',actions:['过牌','下注'],hands:[{combo:'AhKh',reach:1,p:.5,v:[0,0]}]}]
    })});
    ui.sync();
    await press(root,'抽一题');press(root,'过牌');
    expect(rows()).toHaveLength(1001);
    expect(rows().slice(1)).toEqual(initial);
    const durable=raw();
    reject=true;
    await press(root,'下一题');press(root,'过牌');
    expect(text()).toContain('1 个新决策仅保留在此页');
    await press(root,'下一题');press(root,'下注');
    expect(raw()).toBe(durable);
    expect(text()).toContain('2 个新决策仅保留在此页');
    press(root,'去训练记录导出');
    expect(byLabel('导出 JSON').focused).toBe(true);
    set(root,'训练记录街道','flop');
    expect(text()).toContain('当前筛选没有训练记录');
    expect(text()).toContain('2 个新决策仅保留在此页');
    press(root,'导出 JSON');
    expect(download).toBe('river-workbench-drills.json');
    const pendingExport=JSON.parse(await exported.text());
    expect(pendingExport).toHaveLength(1003);
    expect(pendingExport.map(r=>r.action).slice(0,3)).toEqual(['下注','过牌','过牌']);
    expect(pendingExport.slice(3)).toEqual(initial);
    expect(raw()).toBe(durable);
    press(root,'重试保存');
    expect(byLabel('重试保存训练记录').focused).toBe(true);
    expect(raw()).toBe(durable);
    reject=false;
    press(root,'重试保存');
    expect(rows()).toEqual(pendingExport);
    expect(byLabel('导出 JSON').focused).toBe(true);
    expect(text()).not.toContain('仅保留在此页');
  }finally{URL.createObjectURL=oldCreate;globalThis.document=oldDoc;globalThis.localStorage=oldStorage;}
});

test('Trainer does not overwrite unreadable snapshots or a storage change seen after the page opened',async()=>{
  const oldDoc=globalThis.document,oldStorage=globalThis.localStorage,head=new Node('head');
  const key='rw-v02-drill-history',cfg={board:'As Kd 7c 4h 2s',pot:18,stack:30,bet:8,oop:'AhKh',ip:'AdKc',iterations:80};
  globalThis.document={head,createElement:t=>new Node(t),querySelector:s=>find(head,n=>'#'+n.id===s)};
  let raw,writes=0,unreadable=false;
  globalThis.localStorage={getItem:k=>{if(k!==key)return null;if(unreadable)throw Error('SecurityError');return raw;},setItem:(k,v)=>{if(k===key){writes++;raw=v;}}};
  const mount=root=>{const ui=mountPractice(root,{getStudy:()=>({street:'river',config:cfg,node:'oop'}),api:async(_,cfg)=>({
    cfg,nodes:[{id:'oop',title:'OOP 首次行动',actions:['过牌','下注'],hands:[{combo:'AhKh',reach:1,p:.5,v:[0,0]}]}]
  })});ui.sync();};
  const run=async root=>{await press(root,'抽一题');press(root,'过牌');press(root,'去训练记录导出');};
  try{
    for(const old of ['corrupt-data','[{"run":"valid-but-inaccessible"}]']){
      raw=old;unreadable=old.startsWith('[');
      const root=new Node('main');mount(root);unreadable=false;
      await run(root);
      expect(root.textContent).toContain('未能读取以前的训练记录');
      expect(root.textContent).toContain('1 个新决策仅保留在此页');
      expect(root.textContent).not.toContain('重试保存');
      expect(raw).toBe(old);
    }
    raw='[]';const root=new Node('main');mount(root);
    const newer='[{"run":"written-in-another-tab"}]';raw=newer;
    await run(root);
    expect(root.textContent).toContain('不会覆盖较新的版本');
    expect(root.textContent).toContain('1 个新决策仅保留在此页');
    expect(raw).toBe(newer);
    expect(writes).toBe(0);
  }finally{globalThis.document=oldDoc;globalThis.localStorage=oldStorage;}
});


test('ordinary Trainer starts the next hand at its configured street and node after advancing',async()=>{
  const oldDoc=globalThis.document,oldStorage=globalThis.localStorage,head=new Node('head'),root=new Node('main'),mem=new Map();
  globalThis.document={head,createElement:t=>new Node(t),querySelector:s=>find(head,n=>'#'+n.id===s)};
  globalThis.localStorage={getItem:k=>mem.get(k),setItem:(k,v)=>mem.set(k,v)};
  const requests=[];
  try{
    const ui=mountPractice(root,{getStudy:()=>({street:'flop',node:'ipFacingBet'}),
      api:async(_mode,cfg)=>{
        requests.push(cfg);
        return {cfg,nodes:[
          {id:'ipFacingBet',title:'IP 面对下注',actions:['弃牌','跟注'],hands:[{combo:'AhAc',reach:1,p:.5,ev:[0,0]}]},
          {id:'ipAfterCheck',title:'IP 面对过牌',actions:['过牌','下注'],hands:[{combo:'AhAc',reach:1,p:.5,ev:[0,0]}]},
        ]};
      }});
    ui.fromStudy();await press(root,'抽一题');
    press(root,'跟注');await press(root,'下一街：转牌');
    expect(find(root,n=>n.attrs['aria-label']==='起始街道').value).toBe('flop');
    expect(find(root,n=>n.attrs['aria-label']==='决策节点').value).toBe('ipFacingBet');
    expect(cards(requests[1].board).slice(0,3)).toEqual(cards(requests[0].board));
    press(root,'过牌');await press(root,'下一题');press(root,'跟注');
    expect(requests.map(x=>x.street)).toEqual(['flop','turn','flop']);
    const history=JSON.parse(mem.get('rw-v02-drill-history'));
    expect(history).toHaveLength(3);
    expect(history[2].run).toBe(history[1].run);
    expect(history[0].run).not.toBe(history[1].run);
  }finally{globalThis.document=oldDoc;globalThis.localStorage=oldStorage;}
});

test('Trainer retry restores the originating control after request failure and does not record a failed draw',async()=>{
  const previousDocument=globalThis.document,previousStorage=globalThis.localStorage,head=new Node('head');
  const mem=new Map(),root=new Node('main');
  globalThis.document={head,createElement:t=>new Node(t),querySelector:s=>find(head,n=>'#'+n.id===s)};
  globalThis.localStorage={getItem:k=>mem.get(k),setItem:(k,v)=>mem.set(k,v)};
  const requests=[];
  let fail=true;
  const button=text=>find(root,n=>n.tag==='button'&&n.textContent===text);
  try{
    const ui=mountPractice(root,{getStudy:()=>({street:'flop'}),api:async(_mode,cfg)=>{
      requests.push(cfg);
      if(fail)throw Error('合成连接错误');
      return {cfg,nodes:[{id:'oop',title:'OOP 首次行动',actions:['过牌','下注'],hands:[{combo:'AhAc',reach:1,p:.2,ev:[2,5]}]}]};
    }});
    ui.fromStudy();
    const hero=find(root,n=>n.attrs['aria-label']==='指定手牌');
    hero.value='Ah Ac';hero.oninput();
    await press(root,'抽一题');
    expect(button('抽一题').focused).toBe(true);
    expect(find(root,n=>n.attrs['aria-label']==='指定手牌').value).toBe('Ah Ac');
    expect(root.textContent).toContain('合成连接错误');expect(mem.has('rw-v02-drill-history')).toBe(false);
    fail=false;await press(root,'抽一题');press(root,'过牌');
    fail=true;await press(root,'下一街：转牌');
    expect(button('下一街：转牌').focused).toBe(true);
    expect(root.textContent).toContain('合成连接错误');
    expect(JSON.parse(mem.get('rw-v02-drill-history'))).toHaveLength(1);
    fail=false;await press(root,'下一街：转牌');
    expect(button('过牌').focused).toBe(true);
    expect(requests.map(x=>x.street)).toEqual(['flop','flop','turn','turn']);
  }finally{globalThis.document=previousDocument;globalThis.localStorage=previousStorage;}
});

test('empty Practice history takes a new player to explicit draw, or returns to the same unanswered decision',async()=>{
  const previousDocument=globalThis.document,previousStorage=globalThis.localStorage,head=new Node('head');
  const mem=new Map(),root=new Node('main');
  globalThis.document={head,createElement:t=>new Node(t),querySelector:s=>find(head,n=>'#'+n.id===s)};
  globalThis.localStorage={getItem:k=>mem.get(k),setItem:(k,v)=>mem.set(k,v)};
  let requests=0;
  const button=text=>find(root,n=>n.tag==='button'&&n.textContent===text);
  try{
    const ui=mountPractice(root,{getStudy:()=>({street:'flop'}),api:async(_mode,cfg)=>{
      requests++;
      return {cfg,nodes:[{id:'oop',title:'OOP 首次行动',actions:['过牌','下注'],hands:[{combo:'AhAc',reach:1,p:.2,ev:[2,5]}]}]};
    }});
    ui.fromStudy();
    for(const mode of ['sessions','stats','hands']){
      ui.open(mode);press(root,'前往决策训练');
      expect(button('抽一题').focused).toBe(true);
      expect(requests).toBe(0);
    }
    await press(root,'抽一题');
    for(const mode of ['sessions','stats','hands']){
      ui.open(mode);press(root,'继续决策训练');
      expect(button('过牌').focused).toBe(true);
      expect(requests).toBe(1);
      expect(mem.has('rw-v02-drill-history')).toBe(false);
    }
    press(root,'过牌');
    ui.open('sessions');
    const field=label=>find(root,n=>n.attrs['aria-label']===label);
    const select=(label,value)=>{const f=field(label);f.value=value;f.onchange();};
    select('训练记录排序','decisions');select('训练记录街道','river');
    expect(root.textContent).toContain('当前筛选没有训练记录');
    press(root,'清空训练记录筛选');
    expect(field('训练记录日期').focused).toBe(true);
    expect(field('训练记录排序').value).toBe('decisions');
    expect(root.textContent).toContain('筛选后 1 轮');
    ui.open('stats');select('统计街道','river');press(root,'清空统计筛选');
    expect(field('统计日期').focused).toBe(true);
    expect(root.textContent).toContain('匹配 1 轮');
  }finally{globalThis.document=previousDocument;globalThis.localStorage=previousStorage;}
});

test('Sessions previews and appends only validated, unique backup records without writing conflicts or stale previews',async()=>{
  const previousDocument=globalThis.document,previousStorage=globalThis.localStorage,head=new Node('head');
  const mem=new Map(),root=new Node('main'),key='rw-v02-drill-history';
  let quota=false;
  globalThis.document={head,createElement:t=>new Node(t),querySelector:s=>find(head,n=>'#'+n.id===s)};
  globalThis.localStorage={getItem:k=>mem.get(k)??null,setItem:(k,v)=>{if(quota&&k===key)throw Error('quota');mem.set(k,v);}};
  const button=text=>find(root,n=>n.tag==='button'&&n.textContent===text);
  try{
    const ui=mountPractice(root,{getStudy:()=>({street:'flop'}),api:async(_mode,cfg)=>({cfg,nodes:[
      {id:'oop',title:'OOP 首次行动',actions:['过牌','下注'],hands:[{combo:'AhAc',reach:1,p:.2,ev:[2,5]}]},
    ]})});
    ui.fromStudy();await press(root,'抽一题');press(root,'过牌');
    const original=mem.get(key),[record]=JSON.parse(original);
    const second={...record,run:'synthetic-backup-other-run'};
    const alter={...record,loss:9};
    expect(prepareTrainingHistoryImport(JSON.stringify([second,alter]),[record])).toMatchObject({added:[],conflicts:1,invalid:0});
    expect(prepareTrainingHistoryImport(JSON.stringify([second,{...second,board:'Ah Kd 7c'}]),[record])).toMatchObject({added:[],invalid:1});
    ui.open('sessions');
    const field=find(root,n=>n.attrs['aria-label']==='训练记录备份 JSON');
    const write=rows=>{field.value=JSON.stringify(rows);field.oninput();};
    write([second,record,second]);press(root,'预览恢复');
    expect(root.textContent).toContain('可追加 1 条；已存在 2 条');
    expect(mem.get(key)).toBe(original);
    mem.set(key,' '+original);
    press(root,'确认追加到浏览器');
    expect(root.textContent).toContain('重新预览');
    expect(mem.get(key)).toBe(' '+original);
    mem.set(key,original);
    press(root,'预览恢复');quota=true;press(root,'确认追加到浏览器');
    expect(root.textContent).toContain('现有记录未更改');
    expect(button('确认追加到浏览器').disabled).toBe(true);
    expect(mem.get(key)).toBe(original);
    quota=false;press(root,'预览恢复');press(root,'确认追加到浏览器');
    expect(JSON.parse(mem.get(key))).toEqual([record,second]);
    expect(root.textContent).toContain('已追加 1 条训练记录。');
    expect(root.textContent).toContain('筛选后 2 轮');
  }finally{globalThis.document=previousDocument;globalThis.localStorage=previousStorage;}
});

test('every Classic street records a restorable decision using actual solver output',async()=>{
  const oldDoc=globalThis.document,oldStorage=globalThis.localStorage,oldObjectUrl=URL.createObjectURL;
  const head=new Node('head'),root=new Node('main'),history='rw-v02-drill-history',storage=new Map();
  let downloaded;URL.createObjectURL=blob=>{downloaded=blob;return 'blob:synthetic-backup';};
  globalThis.document={head,createElement:t=>{const n=new Node(t);if(t==='a')n.click=()=>{};return n;},querySelector:s=>find(head,n=>'#'+n.id===s)};
  globalThis.localStorage={getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v)};
  const config={board:'As Kd 7c 4h 2s',pot:12,stack:25,bet:6,iterations:20,oop:'AhAc',ip:'KhKc',samples:16,position:'BTN'};
  try{
    for(const street of ['preflop','flop','turn','river']){
      const ui=mountPractice(root,{getStudy:()=>({street,config,node:'oop'}),
        api:async (route,cfg)=>route==='solve'?solve(cfg):studyStreet(cfg)});
      ui.fromStudy();
      await press(root,'抽一题');
      const controls=find(root,n=>n.attrs['aria-label']==='决策选项');
      expect(controls).toBeDefined();
      controls.children[0].onclick();
      const rows=JSON.parse(storage.get(history));
      expect(rows[0].street).toBe(street);
      expectBackupRoundTrip(storage.get(history));
      if(street==='river'){
        ui.open('sessions');press(root,'导出 JSON');
        const exported=await downloaded.text();
        expect(JSON.parse(exported)).toEqual(rows);
        expectBackupRoundTrip(exported);
      }
    }
  }finally{URL.createObjectURL=oldObjectUrl;globalThis.document=oldDoc;globalThis.localStorage=oldStorage;}
});

test('Sessions applies the same byte limit to pasted and selected backups without clearing the original draft',async()=>{
  const oldDoc=globalThis.document,oldStorage=globalThis.localStorage,head=new Node('head'),root=new Node('main');
  globalThis.document={head,createElement:t=>new Node(t),querySelector:s=>find(head,n=>'#'+n.id===s)};
  globalThis.localStorage={getItem:()=>null,setItem:()=>{throw Error('The preview must not write');}};
  const note='备份超过 5 MB';
  const text='牌'.repeat(1_666_667);
  expect(text.length).toBeLessThan(5_000_000);
  expect(()=>prepareTrainingHistoryImport(text,[])).toThrow(note);
  try{
    const ui=mountPractice(root,{api:async()=>{throw Error('Not needed');}});
    ui.open('sessions');
    const field=find(root,n=>n.attrs['aria-label']==='训练记录备份 JSON');
    const file=find(root,n=>n.attrs['aria-label']==='训练记录备份文件');
    find(root,n=>n.tag==='details'&&n.children[0]?.textContent==='恢复训练记录 JSON').isConnected=true;
    field.value=text;field.oninput();press(root,'预览恢复');
    expect(root.textContent).toContain(note);
    expect(field.value).toBe(text);
    field.value='[手动草稿]';field.oninput();
    file.files=[{size:5_000_001,text:async()=>{throw Error('Should not read large file');}}];
    await file.onchange();
    expect(root.textContent).toContain(note);
    expect(field.value).toBe('[手动草稿]');
    const preview=find(root,n=>n.tag==='button'&&n.textContent==='预览恢复');
    expect(preview.disabled).toBe(false);
    let complete;file.files=[{size:2,text:()=>new Promise(resolve=>{complete=resolve;})}];
    const loading=file.onchange();
    expect(preview.disabled).toBe(true);
    field.value='[更新的手动草稿]';field.oninput();
    complete('[]');await loading;
    expect(field.value).toBe('[更新的手动草稿]');
    expect(preview.disabled).toBe(false);
  }finally{globalThis.document=oldDoc;globalThis.localStorage=oldStorage;}
});

test('Trainer exact-card replacement preserves the previous decision and feedback until a valid new solve succeeds',async()=>{
  const oldDoc=globalThis.document,oldStorage=globalThis.localStorage,head=new Node('head'),root=new Node('main');
  const history='rw-v02-drill-history',mem=new Map();
  globalThis.document={head,createElement:t=>new Node(t),querySelector:s=>find(head,n=>'#'+n.id===s)};
  globalThis.localStorage={getItem:k=>mem.get(k),setItem:(k,v)=>mem.set(k,v)};
  const cfg={board:'As Kd 7c',pot:12,stack:25,bet:6,oop:'AhAc',ip:'KhKc',samples:16,position:'BTN'};
  const byLabel=label=>find(root,n=>n.attrs['aria-label']===label);
  const write=(label,value)=>{const f=byLabel(label);f.value=value;f.oninput();};
  let requests=0,reject=false;
  try{
    const ui=mountPractice(root,{getStudy:()=>({street:'flop',config:cfg,node:'oop'}),
      api:async(_,cfg)=>{requests++;if(reject)throw Error('合成连接失败');return studyStreet(cfg);}});
    ui.fromStudy();await press(root,'抽一题');
    expect(byLabel('训练牌桌').textContent).toContain('A♠K♦7♣');
    press(root,'过牌');
    const recorded=mem.get(history);
    expect(byLabel('本题反馈').textContent).toContain('已选 过牌');
    byLabel('训练设置').onclick();
    write('指定手牌','Ah Ah');
    await byLabel('重新抽题').onclick();
    expect(requests).toBe(1);
    expect(byLabel('训练牌桌').textContent).toContain('A♠K♦7♣');
    expect(byLabel('本题反馈').textContent).toContain('已选 过牌');
    expect(byLabel('训练设置').attrs['aria-expanded']).toBe('true');
    expect(byLabel('指定手牌')).toMatchObject({value:'Ah Ah',focused:true});
    expect(root.textContent).toContain('仍显示原题');
    expect(mem.get(history)).toBe(recorded);
    write('指定手牌','Ah Ac');write('指定公共牌','9s 8d 7c');
    reject=true;await byLabel('重新抽题').onclick();
    expect(byLabel('重新抽题').focused).toBe(true);
    expect(byLabel('指定公共牌').value).toBe('9s 8d 7c');
    expect(root.textContent).toContain('合成连接失败');
    expect(byLabel('训练牌桌').textContent).toContain('A♠K♦7♣');
    expect(mem.get(history)).toBe(recorded);
    reject=false;await byLabel('重新抽题').onclick();
    expect(requests).toBe(3);
    expect(byLabel('训练牌桌').textContent).toContain('9♠8♦7♣');
    expect(byLabel('本题反馈')).toBeUndefined();
    expect(byLabel('决策选项').children[0].focused).toBe(true);
    expect(root.textContent).not.toContain('仍显示原题');
    expect(mem.get(history)).toBe(recorded);
  }finally{globalThis.document=oldDoc;globalThis.localStorage=oldStorage;}
});

test('Range Builder keeps each applied node attempt with its exact combo overrides, score, and undo state',()=>{
  const oldDoc=globalThis.document,oldStorage=globalThis.localStorage,head=new Node('head'),root=new Node('main');
  globalThis.document={head,createElement:t=>new Node(t),querySelector:s=>find(head,n=>'#'+n.id===s)};
  globalThis.localStorage={getItem:()=>null,setItem:()=>{throw Error('A range draft must never write');}};
  const cfg={board:'Ks Kd 7c 4h 2s',pot:12,stack:25,bet:6,oop:'AA',ip:'QQ'};
  const oop={id:'oop',title:'OOP',actions:['过牌','下注'],hands:[{hand:'AA',combo:'AsAh',reach:3,p:0.2},{hand:'AA',combo:'AdAc',reach:1,p:0.8}]};
  const ip={...oop,id:'ipAfterCheck',title:'IP',actions:['过牌','下注']};
  const result={version:'fixture-1',cfg,nodes:[oop,ip]};
  let st={street:'river',node:'oop',result};
  const control=id=>find(root,n=>n.attrs['data-range-focus']===id);
  const paint=n=>{find(root,n=>n.tag==='input').value=String(n);};
  try{
    const ui=mountPractice(root,{getStudy:()=>st,api:()=>{throw Error('Use actual applied reference only');}});
    ui.open('range');
    paint(50);control('AA').onclick();
    press(root,'固定当前牌型 AA');
    paint(100);control('combo:AdAc').onclick();
    press(root,'提交并对照');
    expect(root.textContent).toContain('27.50 个百分点');
    press(root,'Summary · 摘要');
    st={...st,node:'ipAfterCheck'};ui.sync();
    expect(root.textContent).toContain('0/2 组合');
    expect(root.textContent).not.toContain('加权绝对差');
    expect(control('undo').disabled).toBe(true);
    paint(70);control('AA').onclick();
    st={...st,result:null};ui.sync();
    expect(root.textContent).toContain('两个合法动作的决策节点');
    // An edited but unapplied draft never changes the study-reference identity.
    st={...st,node:'oop',result,config:{...cfg,pot:90}};ui.sync();
    expect(root.textContent).toContain('已恢复此节点的练习草稿');
    expect(root.textContent).toContain('27.50 个百分点');
    expect(control('combo:AdAc').textContent).toContain('100.0% 单独设置');
    expect(control('summary').attrs['aria-pressed']).toBe('true');
    press(root,'Undo · 撤销');
    expect(control('combo:AdAc').textContent).toContain('50.0% 继承整类');
    press(root,'Redo · 重做');
    expect(control('combo:AdAc').textContent).toContain('100.0% 单独设置');
    press(root,'Table · 牌桌');expect(root.textContent).toContain('起始底池12 BB');
    st={...st,result:{...result,nodes:[{...oop,hands:oop.hands.map(h=>({...h,p:0.4}))},ip]}};ui.sync();
    expect(root.textContent).toContain('0/2 组合');
    st={...st,node:'ipAfterCheck',result};ui.sync();
    expect(root.textContent).toContain('2/2 组合');
    expect(control('AA').attrs['aria-label']).toContain('下注 70.0%');
    for(let pot=20;pot<=28;pot++){
      st={...st,node:'oop',result:{...result,cfg:{...cfg,pot}}};ui.sync();
      paint(pot);control('AA').onclick();
    }
    expect(root.textContent).toContain('最早离开的草稿已移除');
    st={...st,result};ui.sync();
    expect(root.textContent).toContain('0/2 组合');
    st={...st,result:{...result,cfg:{...cfg,pot:24}}};ui.sync();
    expect(control('AA').attrs['aria-label']).toContain('下注 24.0%');
  }finally{globalThis.document=oldDoc;globalThis.localStorage=oldStorage;}
});

test('Range Builder submits a frozen weighted result, and a revision can be assessed or hidden independently',()=>{
  const oldDoc=globalThis.document,oldStorage=globalThis.localStorage,head=new Node('head'),root=new Node('main');
  globalThis.document={head,createElement:t=>new Node(t),querySelector:s=>find(head,n=>'#'+n.id===s)};
  const writes=[];
  globalThis.localStorage={getItem:()=>null,setItem:(...args)=>writes.push(args)};
  const node={id:'oop',title:'OOP',actions:['过牌','下注'],hands:[
    {hand:'AA',combo:'AsAh',reach:1,p:0.25},
    {hand:'QQ',combo:'QsQh',reach:3,p:0.5},
  ]};
  const study={street:'river',node:'oop',result:{version:'submit-test',cfg:{board:'Ks Kd 7c 4h 2s'},nodes:[node]}};
  const open=()=>mountPractice(root,{getStudy:()=>study,api:()=>{throw Error('submission must reuse the applied policy');}}).open('range');
  const control=id=>find(root,n=>n.attrs['data-range-focus']===id);
  const assessment=()=>find(root,n=>n.attrs['aria-label']==='提交的范围对照');
  const paint=(hand,value)=>{find(root,n=>n.tag==='input').value=String(value);control(hand).onclick();};
  try{
    open();
    expect(control('submit-result').disabled).toBe(true);
    expect(assessment()).toBeUndefined();
    paint('AA',0);
    expect(root.textContent).toContain('未填写的组合不评分，也不算作 0%');
    expect(control('submit-result').disabled).toBe(false);
    expect(root.textContent).not.toContain('25.00 个百分点');
    // Hints are available only when requested; using one does not submit.
    press(root,'Hint · 提示');
    expect(root.textContent).toContain('下注 25.0%');
    expect(assessment()).toBeUndefined();
    press(root,'Hint · 提示');
    expect(root.textContent).not.toContain('下注 25.0%');
    press(root,'提交并对照');
    expect(control('submitted-result').focused).toBe(true);
    expect(control('submit-result').disabled).toBe(true);
    expect(assessment().textContent).toContain('1/2 组合 · 覆盖 25.0% · 加权绝对差 25.00 个百分点');
    paint('QQ',50);
    expect(root.textContent).toContain('2/2 组合 · 覆盖 100.0%');
    expect(assessment().textContent).toContain('草稿已修改');
    expect(assessment().textContent).not.toContain('QQ');
    press(root,'Undo · 撤销');
    expect(assessment().textContent).not.toContain('草稿已修改');
    expect(control('submit-result').disabled).toBe(true);
    press(root,'Redo · 重做');
    press(root,'重新提交并对照');
    expect(assessment().textContent).toContain('2/2 组合 · 覆盖 100.0% · 加权绝对差 6.25 个百分点');
    expect(assessment().textContent).toContain('QQ');
    press(root,'隐藏对照，继续练习');
    expect(assessment()).toBeUndefined();
    expect(control('submit-result').focused).toBe(true);
    expect(control('QQ').attrs['aria-label']).toContain('下注 50.0%');
    press(root,'提交并对照');
    press(root,'Reset · 重置');
    expect(assessment().textContent).toContain('加权绝对差 6.25 个百分点');
    expect(control('submit-result').disabled).toBe(true);
    open();
    expect(assessment()).toBeUndefined();
    expect(root.textContent).toContain('0/2 组合 · 覆盖 0.0%');
    expect(writes).toEqual([]);
  }finally{globalThis.document=oldDoc;globalThis.localStorage=oldStorage;}
});

test('submitted range rows reveal only frozen, scored precise combos with direction and restore focus',()=>{
  const oldDoc=globalThis.document,oldStorage=globalThis.localStorage,head=new Node('head'),root=new Node('main');
  globalThis.document={head,createElement:t=>new Node(t),querySelector:s=>find(head,n=>'#'+n.id===s)};
  const writes=[];
  globalThis.localStorage={getItem:()=>null,setItem:(...args)=>writes.push(args)};
  const node={id:'oop',title:'OOP',actions:['过牌','下注'],hands:[
    {hand:'AA',combo:'AsAh',reach:1,p:0.75},
    {hand:'AA',combo:'AsAd',reach:1,p:0.25},
    {hand:'AA',combo:'AhAd',reach:2,p:0.5},
    {hand:'AA',combo:'AsAc',reach:1,p:0.9},
    {hand:'AA',combo:'AdAc',reach:1,p:0.9},
    {hand:'QQ',combo:'QsQh',reach:1,p:0.8},
    {hand:'KK',reach:1,p:0.5},
  ]};
  const study={street:'river',node:'oop',result:{version:'submitted-combos',cfg:{board:'Ac 9d 7c 4h 2s'},nodes:[node]}};
  const lookup=id=>find(root,n=>n.attrs['data-range-focus']===id);
  const detail=()=>find(root,n=>n.id==='rw-p-submitted-combos');
  const setPaint=value=>{find(root,n=>n.tag==='input').value=String(value);};
  try{
    const ui=mountPractice(root,{getStudy:()=>study,api:()=>{throw Error('review must not request new reference data');}});
    ui.open('range');
    lookup('AA').onclick();
    lookup('pin').onclick();
    setPaint(0);lookup('combo:AsAh').onclick();
    setPaint(100);lookup('combo:AsAd').onclick();
    lookup('KK').onclick();
    expect(detail()).toBeUndefined();
    press(root,'提交并对照');
    expect(detail().hidden).toBe(true);
    expect(root.textContent).toContain('无具体组合记录');
    expect(root.textContent).not.toContain('查看 QQ 提交组合');
    press(root,'查看 AA 提交组合');
    expect(detail().hidden).toBe(false);
    expect(find(detail(),n=>n.tag==='h4').focused).toBe(true);
    expect(detail().textContent).toContain('3 个已提交组合');
    expect(detail().textContent).toContain('A♠A♥0.0%75.0%偏低 75.00 个百分点25.0%单独设置');
    expect(detail().textContent).toContain('A♠A♦100.0%25.0%偏高 75.00 个百分点25.0%单独设置');
    expect(detail().textContent).toContain('A♥A♦50.0%50.0%相同 0.00 个百分点50.0%继承整类');
    expect(detail().textContent).not.toContain('A♠A♣');
    expect(detail().textContent).not.toContain('Q♠Q♥');
    press(root,'返回 AA 对照行');
    expect(detail().hidden).toBe(true);
    expect(find(root,n=>n.tag==='button'&&n.textContent==='查看 AA 提交组合').focused).toBe(true);
    setPaint(25);lookup('combo:AsAh').onclick();
    press(root,'查看 AA 提交组合');
    expect(detail().textContent).toContain('A♠A♥0.0%75.0%偏低 75.00');
    press(root,'返回 AA 对照行');
    press(root,'重新提交并对照');
    press(root,'查看 AA 提交组合');
    expect(detail().textContent).toContain('A♠A♥25.0%75.0%偏低 50.00');
    expect(writes).toEqual([]);
  }finally{globalThis.document=oldDoc;globalThis.localStorage=oldStorage;}
});

test('Range Builder rejects retained Classic decisions outside a valid Study position, without losing submitted work',()=>{
  const oldDoc=globalThis.document,oldStorage=globalThis.localStorage,head=new Node('head'),root=new Node('main');
  globalThis.document={head,createElement:t=>new Node(t),querySelector:s=>find(head,n=>'#'+n.id===s)};
  globalThis.localStorage={getItem:()=>null,setItem:()=>{throw Error('Range attempts stay in this page');}};
  const cfg={board:'Ks Kd 7c 4h 2s',pot:12,stack:25,bet:6,oop:'AA',ip:'QQ'};
  const node={id:'oop',title:'OOP',actions:['过牌','下注'],hands:[{hand:'AA',combo:'AsAh',reach:1,p:.25}]};
  const same={mode:'custom',street:'river',node,result:{version:'fixture',cfg,nodes:[node]}};
  let st=same,reopened=0;
  const cell=()=>find(root,n=>n.attrs['data-range-focus']==='AA');
  try{
    const ui=mountPractice(root,{getStudy:()=>st,api:()=>{throw Error('No extra solving');},onOpenStudy:()=>reopened++});
    ui.open('range');
    cell().onclick();
    press(root,'提交并对照');
    expect(root.textContent).toContain('25.00 个百分点');
    for(const [extra,reason] of [[{terminal:'摊牌'},'行动线已结束'],[{mode:'tree'},'之前的经典策略'],[{mode:'turnTree'},'之前的经典策略'],[{mode:'flopSample'},'之前的经典策略']]){
      st={...same,...extra};ui.sync();
      expect(root.textContent).toContain(reason);
      expect(cell()).toBeUndefined();
      expect(root.textContent).not.toContain('25.00 个百分点');
      press(root,'返回策略研究');
    }
    expect(reopened).toBe(4);
    st=same;ui.sync();
    expect(root.textContent).toContain('已恢复此节点的练习草稿');
    expect(root.textContent).toContain('25.00 个百分点');
    expect(cell().attrs['aria-label']).toContain('下注 50.0%');
  }finally{globalThis.document=oldDoc;globalThis.localStorage=oldStorage;}
});

test('Trainer My Drills opens creation directly, cancels back to the same decision, and saves a reusable recipe',async()=>{
  const oldDoc=globalThis.document,oldStorage=globalThis.localStorage,head=new Node('head'),root=new Node('main'),mem=new Map();
  const presetKey='rw-v02-drill-presets',historyKey='rw-v02-drill-history';
  const config={board:'8c 7d 6s 5c 4h',pot:12,stack:25,bet:6,iterations:20,oop:'AhAc',ip:'KhKc'};
  const requests=[];
  globalThis.document={head,createElement:t=>new Node(t),querySelector:s=>find(head,n=>'#'+n.id===s)};
  globalThis.localStorage={getItem:k=>mem.get(k),setItem:(k,v)=>mem.set(k,v)};
  const byLabel=label=>find(root,n=>n.attrs['aria-label']===label);
  const byButton=label=>find(root,n=>n.tag==='button'&&n.textContent===label);
  const type=(field,value)=>{field.value=value;field.oninput();};
  try{
    const ui=mountPractice(root,{getStudy:()=>({street:'flop',config}),api:async(_mode,cfg)=>{
      requests.push(cfg);
      return {cfg,nodes:[{id:'oop',title:'OOP 首次行动',actions:['过牌','下注'],hands:[{combo:'AhAc',reach:1,p:.5,ev:[0,1]}]}]};
    }});
    ui.open('presets');ui.fromStudy();
    set(root,'反馈方式','manual');
    type(byLabel('指定公共牌'),'As Td 2s');
    type(byLabel('指定手牌'),'Ah Ac');
    await press(root,'抽一题');press(root,'过牌');
    const history=mem.get(historyKey);
    expect(requests[0].board).toBe('As Td 2s');
    press(root,'创建自定义训练');
    expect(byLabel('新建训练')).toBeDefined();
    const name=()=>find(root,n=>n.tag==='input'&&n.maxLength===48);
    expect(name().focused).toBe(true);
    type(name(),'不会保存');
    byLabel('新建训练').onkeydown({key:'Escape',preventDefault(){},stopPropagation(){}});
    expect(byButton('创建自定义训练').focused).toBe(true);
    expect(byButton('显示参考答案')).toBeDefined();
    expect(mem.get(presetKey)).toBeUndefined();
    expect(requests).toHaveLength(1);
    press(root,'创建自定义训练');
    expect(root.textContent).toContain('临时指定的公共牌和手牌不写入预设');
    type(name(),'可复用的翻牌');name().onkeydown({key:'Enter',preventDefault(){}});
    const [saved]=JSON.parse(mem.get(presetKey));
    expect(saved).toMatchObject({name:'可复用的翻牌',street:'flop',nodeID:'oop',feedback:'manual',config});
    expect(byLabel('打开训练 可复用的翻牌').focused).toBe(true);
    // Saving alone does not solve a new hand, clear feedback or mutate the history.
    expect(requests).toHaveLength(1);
    ui.open('drill');
    expect(byButton('显示参考答案')).toBeDefined();
    ui.open('presets');press(row(root,saved.name),'使用');
    expect(byButton('抽一题').focused).toBe(true);
    await press(root,'抽一题');
    expect(requests[1].board).toBe('8c 7d 6s');
    expect(mem.get(historyKey)).toBe(history);
  }finally{globalThis.document=oldDoc;globalThis.localStorage=oldStorage;}
});

const rangeTreeCfg={board:'As Kd 7c 4h 2s',pot:20,stack:45,betSizes:[6,14],raiseSizes:[32],maxRaises:1,
  oop:'AhKh:0.4 QsJs',ip:'AcKc 4s4d',iterations:20};
test('multi-action range uses exact applied solver vectors, absolute reach and proper total variation',()=>{
  const solved=solveTree(rangeTreeCfg), root=solved.nodes.find(n=>n.id===solved.root);
  const context=practiceMultiRangeContext(root,solved);
  expect(context.labels).toEqual(['过牌','下注 6','下注 14']);
  expect(context.total).toBeCloseTo(root.reach);
  expect(practiceMultiRangeContext({...root},solved)).toBeNull();
  const earlier=root.hands.find(h=>h.reach>0);
  const rejected=earlier.frequencies.pop();
  expect(practiceMultiRangeContext(root,solved)).toBeNull();
  earlier.frequencies.push(rejected);
  const [a,b]=context.rows;
  const cmp=multiRangeComparison(context,{[a.combo]:[15,25,60],[b.combo]:[34,33,32]});
  expect(cmp.filled).toBe(1);
  expect(cmp.coverage).toBeCloseTo(a.reach/root.reach);
  expect(cmp.user[2]).toBeCloseTo(.6);
  expect(cmp.reference[2]).toBeCloseTo(a.p[2]);
  expect(cmp.distance).toBeCloseTo([.15,.25,.60].reduce((sum,v,i)=>sum+Math.abs(v-a.p[i]),0)/2);
  const locked=solveTree({...rangeTreeCfg,locks:[{node:'r',combo:'AhKh',frequencies:[.2,.3,.5]}]});
  expect(practiceMultiRangeContext(locked.nodes[0],locked)).toBeNull();
});
test('three-action Range Builder applies valid mixes only and preserves frozen score and node drafts',()=>{
  const doc=globalThis.document,storage=globalThis.localStorage,head=new Node('head'),root=new Node('main');
  globalThis.document={head,createElement:t=>new Node(t),querySelector:s=>find(head,n=>'#'+n.id===s)};
  globalThis.localStorage={getItem:()=>null,setItem:()=>{throw Error('Range Builder should stay ephemeral');}};
  try{
    const solved=solveTree(rangeTreeCfg),node=solved.nodes.find(n=>n.id===solved.root),branch=solved.nodes.find(n=>n.id==='r.2');
    const ui=mountPractice(root,{getStudy:()=>({mode:'tree'}),api:()=>{throw Error('No new solver requests');}});
    const edit=(label,value)=>{
      const inp=find(root,n=>n.attrs['aria-label']===label+' 频率（%）');
      inp.value=value;inp.oninput();
    };
    ui.fromTreeRange({node,solution:solved});
    expect(root.textContent).toContain('范围构建器 · 多动作');
    expect(root.textContent).toContain('当前底池 20 BB');
    expect(root.textContent).not.toContain('提交加权均值');
    edit('过牌','60');edit('下注 6','50');
    expect(find(root,n=>n.textContent==='应用到当前组合'&&n.tag==='button').disabled).toBe(true);
    press(root,'应用到当前组合');expect(root.textContent).toContain('0/2 个组合');
    edit('过牌','30');
    expect(root.textContent).toContain('下注 14使用剩余 20%');
    press(root,'应用到当前组合');
    expect(root.textContent).toContain('1/2 个组合');expect(root.textContent).not.toContain('提交加权均值');
    press(root,'提交并对照');
    expect(row(root,'下注 14').children[1].text).toBe('20.0%');
    edit('过牌','40');press(root,'应用到当前组合');
    expect(row(root,'下注 14').children[1].text).toBe('20.0%');
    expect(root.textContent).toContain('重新提交才更新评分');
    press(root,'撤销');
    expect(find(root,n=>n.attrs['aria-label']==='过牌 频率（%）').value).toBe('30');
    press(root,'重做');
    expect(find(root,n=>n.attrs['aria-label']==='过牌 频率（%）').value).toBe('40');
    ui.fromTreeRange({node:branch,solution:solved});
    expect(root.textContent).toContain('当前底池 34 BB');
    expect(root.textContent).not.toContain('提交加权均值');
    ui.fromTreeRange({node,solution:solved});
    expect(row(root,'下注 14').children[1].text).toBe('20.0%');
    press(root,'重新提交并对照');
    expect(row(root,'下注 14').children[1].text).toBe('10.0%');
    ui.releaseTreeRange();ui.open('range');expect(root.textContent).not.toContain('范围构建器 · 多动作');
  }finally{globalThis.document=doc;globalThis.localStorage=storage;}
});

test('multi-action batch fills only unused exact combos in its category and is atomic in history',()=>{
  const doc=globalThis.document,storage=globalThis.localStorage,head=new Node('head'),root=new Node('main');
  globalThis.document={head,createElement:t=>new Node(t),querySelector:s=>find(head,n=>'#'+n.id===s)};
  globalThis.localStorage={getItem:()=>null,setItem:()=>{throw Error('Range Builder should stay ephemeral');}};
  try{
    const solution=solveTree({...rangeTreeCfg,oop:'AhKh:0.4 QsJs JcTc 8h6h'});
    const node=solution.nodes.find(n=>n.id===solution.root);
    const ui=mountPractice(root,{getStudy:()=>({mode:'tree'}),api:()=>{throw Error('No new solver requests');}});
    const byLabel=label=>find(root,n=>n.attrs['aria-label']===label);
    const edit=(name,value)=>{const x=byLabel(name+' 频率（%）');x.value=value;x.oninput();};
    const select=(name,value)=>{const x=byLabel(name);x.value=value;x.onchange();};
    const bulk=()=>find(root,n=>n.tag==='button'&&n.textContent==='批量填入未编辑组合');
    ui.fromTreeRange({node,solution});
    const combo=byLabel('选择具体组合').children.find(n=>n.textContent.includes('A♥K♥')).value;
    select('选择具体组合',combo);
    edit('过牌','30');edit('下注 6','50');
    press(root,'应用到当前组合');
    press(root,'提交并对照');
    expect(row(root,'过牌').children[1].text).toBe('30.0%');
    expect(bulk().disabled).toBe(true);
    select('批量范围类别','suited');
    expect(root.textContent).toContain('类别内 4 个可达组合 · 保留已填写 1 个 · 将填入 3 个。');
    edit('过牌','90');expect(bulk().disabled).toBe(true);
    edit('过牌','20');edit('下注 6','10');expect(bulk().disabled).toBe(false);
    press(root,'批量填入未编辑组合');
    expect(root.textContent).toContain('4/4 个组合 · 到达覆盖 100.0%');
    expect(bulk().disabled).toBe(true);
    expect(byLabel('批量范围类别').focused).toBe(true);
    expect(byLabel('过牌 频率（%）').value).toBe('30');
    expect(row(root,'过牌').children[1].text).toBe('30.0%');
    press(root,'撤销');
    expect(root.textContent).toContain('将填入 3 个。');
    expect(root.textContent).not.toContain('4/4 个组合');
    press(root,'重做');
    expect(root.textContent).toContain('4/4 个组合');
    const other=byLabel('选择具体组合').children.find(n=>n.value!==combo).value;
    select('选择具体组合',other);
    expect(byLabel('过牌 频率（%）').value).toBe('20');
    expect(byLabel('下注 6 频率（%）').value).toBe('10');
  }finally{globalThis.document=doc;globalThis.localStorage=storage;}
});

test('multi-action draft CSV contains only valid current combinations and spreadsheet-safe fields',()=>{
  const context={rows:[{combo:'AhKh'},{combo:'QsJs'},{combo:'JcTc'}],labels:['Check','  =1+2','Bet "large", 14']};
  expect(multiRangeDraftCsv(context,{'AdKd':[0,0,100],'QsJs':[50,50,50],'JcTc':[,0,100]})).toBe('');
  expect(multiRangeDraftCsv(context,{'AhKh':[0,50,50]})).toBe(
    '\uFEFFcombo,action,frequency_percent\r\n"AhKh","Check",0\r\n"AhKh","\'  =1+2",50\r\n"AhKh","Bet ""large"", 14",50\r\n');
});

test('multi-action CSV download works before grading and follows edits without changing the submitted score',async()=>{
  const doc=globalThis.document,storage=globalThis.localStorage,head=new Node('head'),root=new Node('main');
  const create=URL.createObjectURL,revoke=URL.revokeObjectURL;
  let output,filename,reject=false;
  URL.createObjectURL=blob=>{if(reject)throw Error('Unavailable');output=blob;return 'blob:test-multi-range';};
  URL.revokeObjectURL=()=>{};
  globalThis.document={head,createElement:t=>{
    const node=new Node(t);
    if(t==='a')node.click=()=>{filename=node.download;};
    return node;
  },querySelector:s=>find(head,n=>'#'+n.id===s)};
  globalThis.localStorage={getItem:()=>null,setItem:()=>{throw Error('No persistence');}};
  try{
    const solution=solveTree(rangeTreeCfg),node=solution.nodes.find(n=>n.id===solution.root);
    const ui=mountPractice(root,{getStudy:()=>({mode:'tree'}),api:()=>{throw Error('No new solver requests');}});
    const byLabel=label=>find(root,n=>n.attrs['aria-label']===label);
    const edit=(name,value)=>{const x=byLabel(name+' 频率（%）');x.value=value;x.oninput();};
    const button='下载练习草稿 CSV';
    ui.fromTreeRange({node,solution});
    expect(find(root,n=>n.tag==='button'&&n.textContent===button).disabled).toBe(true);
    const pick=byLabel('选择具体组合');
    pick.value=pick.children.find(n=>n.textContent.includes('A♥K♥')).value;
    pick.onchange();
    edit('下注 6','50');press(root,'应用到当前组合');
    edit('下注 6','40');press(root,button); // do not leak or apply the uncommitted field
    expect(filename).toBe('river-workbench-range-draft.csv');
    expect(await output.text()).toBe('combo,action,frequency_percent\r\n"AhKh","过牌",0\r\n"AhKh","下注 6",50\r\n"AhKh","下注 14",50\r\n');
    expect(root.textContent).toContain('1 个组合、3 条动作频率');
    expect(root.textContent).not.toContain('提交加权均值');
    press(root,'提交并对照');edit('下注 6','60');press(root,'应用到当前组合');
    expect(row(root,'下注 6').children[1].text).toBe('50.0%');
    press(root,button);
    expect(await output.text()).toContain('"AhKh","下注 6",60');
    expect(row(root,'下注 6').children[1].text).toBe('50.0%');
    reject=true;press(root,button);
    expect(root.textContent).toContain('无法生成下载，请重试；草稿仍保留。');
    expect(byLabel('下注 6 频率（%）').value).toBe('60');
  }finally{
    globalThis.document=doc;globalThis.localStorage=storage;URL.createObjectURL=create;URL.revokeObjectURL=revoke;
  }
});
