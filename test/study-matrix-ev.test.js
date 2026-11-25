import {test,expect} from 'bun:test';
import {pathToFileURL} from 'node:url';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {solveTurn} from '../src/solver-turn.js';
import {turnPosterior} from '../src/turn-posterior.js';
import {solveTree} from '../src/solver-tree.js';
import {cards,cardText,grid} from '../src/poker.js';
import {mountTurnStudy} from '../app/client/study/turn-study.js';
import {classicComboActions,replaceStudyRail,enableMatrixKeyboard,aggregateClasses,matrixPolicyEV,matrixActionEV,showMatrixActionEV,mountTreeStudy,treeRangeExport,createSavedTreeConfigs} from '../app/client/study/tree-study.ts';

const dir=await mkdtemp(join(tmpdir(),'rw-study-matrix-'));
let sampledSessionPosterior;
try{
  const name='turn-session-engine.js';
  const source=await Bun.file(new URL('../public/'+name,import.meta.url)).text();
  await Bun.write(join(dir,name),source.replace("'/poker.js'",JSON.stringify(pathToFileURL(import.meta.dir+'/../src/poker.js').href)));
  ({sampledSessionPosterior}=await import(join(dir,name)));
}finally{await rm(dir,{recursive:true,force:true});}

test('class EV weights at the combo level, handles zero, and never imputes an unavailable played action',()=>{
  const A={hand:'AKs',reach:3,frequencies:[1,0],ev:[0,null]};
  const B={hand:'AKs',reach:1,frequencies:[0.25,0.75],ev:[-8,8]};
  const Z={hand:'AKs',reach:0,frequencies:[1,0],ev:null};
  const value=(...rows)=>matrixPolicyEV(aggregateClasses(rows,2).get('AKs'));
  expect(value(A,B,Z)).toBe(1);
  expect(value(A)).toBe(0);
  expect(value(Z)).toBeNull();
  expect(value(A,{...B,ev:[-8,null]})).toBeNull();
  expect(value(A,{...B,frequencies:[0,0]})).toBeNull();
  const c=aggregateClasses([A,B,Z],2).get('AKs');
  expect(matrixActionEV(c,0)).toBe(-2);
  expect(matrixActionEV(c,1)).toBe(8);
  expect(matrixActionEV(aggregateClasses([A],2).get('AKs'),0)).toBe(0);
  expect(matrixActionEV(aggregateClasses([A],2).get('AKs'),1)).toBeNull();
});

class FakeNode{
  constructor(tag){
    this.tag=tag;this.children=[];this.attrs={};this.text='';this.title='';this.value='';
    this.style={setProperty(){}};this.classList={toggle(){}};
  }
  append(...nodes){this.children.push(...nodes);}
  replaceChildren(...nodes){this.children=nodes;}
  set textContent(v){this.text=String(v);this.children=[];}
  get textContent(){return this.text+this.children.map(c=>c.textContent).join('');}
  setAttribute(k,v){this.attrs[k]=v;}
  scrollIntoView(){}
  focus(){this.focused=true;}
  querySelector(s){return s==='.rwt-selected'?first(this,n=>n.className==='rwt-selected'):null;}
  querySelectorAll(s){return s==='tbody tr'?all(this,n=>n.tag==='tbody').flatMap(body=>body.children):[];}
  get lastElementChild(){return this.children.at(-1);}
  get elements(){const fields=Object.fromEntries(all(this,n=>n.name).map(n=>[n.name,n]));return {...fields,namedItem:key=>fields[key]??null};}
}
const all=(root,fn)=>[...(fn(root)?[root]:[]),...root.children.flatMap(c=>all(c,fn))];
const first=(root,f)=>all(root,f)[0];
const named=(root,label)=>first(root,n=>n.tag==='button'&&n.textContent===label);
const cell=(root,label)=>first(root,n=>n.className?.split(' ').includes('cell')&&n.text===label);
async function withDOM(run){
  const prev={document:globalThis.document,FormData:globalThis.FormData,Node:globalThis.Node};
  const head=new FakeNode('head');
  globalThis.document={head,createElement:t=>new FakeNode(t),querySelector:s=>first(head,n=>'#'+n.id===s)};
  globalThis.FormData=class{constructor(form){this.fields=form.elements;}get(k){return this.fields[k]?.value??null;}};
  globalThis.Node=FakeNode;
  try{await run(new FakeNode('main'));}finally{Object.assign(globalThis,prev);}
}
test('classic Hands labels each action with its matching frequency and own EV',()=>withDOM(()=>{
  const names=['弃牌','加注'], palette=['#3270a0','#ad5046'];
  const rows=(hand,metric)=>classicComboActions(names,hand,metric,palette).children.map(row=>row.children.map(n=>n.textContent));
  // A zero-frequency action can still have real zero EV; missing values are not zero.
  expect(rows({p:0,ev:[null,0]},'代理 EV')).toEqual([
    ['弃牌','100.0%','代理 EV —'],['加注','0.0%','代理 EV 0.000 BB'],
  ]);
  expect(rows({p:.25,ev:[-2,5]},'EV')).toEqual([
    ['弃牌','75.0%','EV -2.000 BB'],['加注','25.0%','EV 5.000 BB'],
  ]);
  expect(rows({p:NaN,ev:null},'EV')).toEqual([
    ['弃牌','—','EV —'],['加注','—','EV —'],
  ]);
}));
test('action EV bands preserve frequency widths and expose zero/absent narrow actions',()=>withDOM(root=>{
  const h={hand:'AKs',reach:3,frequencies:[0.7,0.295,0.005,0],ev:[0,-8,4,null]};
  const g=aggregateClasses([h],4).get('AKs');
  const labels=['过牌','下注 2 BB','下注 5 BB','下注 10 BB'];
  const button=root;
  showMatrixActionEV(button,'AKs',g,labels,h.frequencies);
  expect(button.children[0].attrs['aria-hidden']).toBe('true');
  button.children[0].children.forEach((n,i)=>expect(Number.parseFloat(n.style.width)).toBeCloseTo([70,29.5,0.5][i],9));
  expect(button.children[0].children.map(n=>n.textContent)).toEqual(['0','-8','4']);
  expect(button.attrs['aria-label']).toContain('过牌 EV 0.000 BB / 下注 2 BB EV -8.000 BB / 下注 5 BB EV 4.000 BB / 下注 10 BB EV —');
  expect(button.title).toContain('下注 10 BB EV —');
  const zero=new FakeNode('button');
  showMatrixActionEV(zero,'AKs',aggregateClasses([{...h,frequencies:[1,0,0,0]}],4).get('AKs'),labels,[1,0,0,0]);
  expect(zero.children[0].children.map(n=>n.textContent)).toEqual(['0']);
  expect(zero.title).toContain('下注 2 BB EV -8.000 BB');
}));
function switchBoth(root,label){
  cell(root,label).onclick();
  const band=cell(root,label).style.background;
  expect(band).toMatch(/^linear-gradient/);
  expect(cell(root,label).attrs['aria-pressed']).toBe('true');
  expect(cell(root,label).attrs['aria-label']).toBeUndefined();
  named(root,'策略 + EV').onclick();
  expect(named(root,'策略 + EV').attrs['aria-pressed']).toBe('true');
  expect(cell(root,label).attrs['aria-pressed']).toBe('true');
  expect(cell(root,label).style.background).toBe(band);
  expect(cell(root,label).attrs['aria-label']).toMatch(/过牌 EV -?[\d.]+ BB \/ 下注 .* EV .*策略 EV -?[\d.]+ BB/);
  expect(cell(root,label).children[0].children.map(n=>Number.parseFloat(n.style.width)).reduce((a,b)=>a+b,0)).toBeCloseTo(100,9);
  expect(cell(root,label).title).toContain('下注');
  expect(cell(root,'AA').children[0].textContent).toBe('—');
  named(root,'策略').onclick();
  expect(cell(root,label).attrs['aria-pressed']).toBe('true');
  expect(cell(root,label).attrs['aria-label']).toBeUndefined();
}

test('river Study keeps selected combo and non-root action path when toggling EV',()=>withDOM(async root=>{
  let practice,range;
  mountTreeStudy(root,{poker:{cards,cardText,grid},api:async(_,cfg)=>solveTree({...cfg,oop:'AhKh',ip:'QsJs',iterations:20}),onPractice:value=>{practice=value;},onPracticeRange:value=>{range=value;}});
  const form=first(root,n=>n.tag==='form');
  await form.onsubmit({preventDefault(){}});
  first(root,n=>n.title==='进入 r.0').onclick();
  const node=first(root,n=>n.className==='rwt-crumbs').textContent;
  switchBoth(root,'QJs');
  expect(first(root,n=>n.className==='rwt-crumbs').textContent).toBe(node);
  expect(root.textContent).toContain('QJs · 组合详情');
  named(root,'练习当前节点').onclick();
  expect(practice.node.id).toBe('r.0');
  expect(practice.solution.cfg.ip).toBe('QsJs');
  named(root,'练习多动作范围').onclick();
  expect(range.node).toBe(practice.node);
  expect(range.solution).toBe(practice.solution);
  range=practice=null;
  named(root,'锁定').onclick();
  expect(form.elements.lockNode.value).toBe('r.0');
  expect(form.elements.lockCombo.value).toBe('QsJs');
  expect(form.elements.lockMix.value.split(', ').map(Number).reduce((a,b)=>a+b,0)).toBeCloseTo(100,9);
  expect(form.elements.lockMix.focused).toBe(true);
  expect(named(root,'练习当前节点').disabled).toBe(true);
  expect(named(root,'练习多动作范围').disabled).toBe(true);
  named(root,'练习当前节点').onclick();
  named(root,'练习多动作范围').onclick();
  expect(practice).toBeNull();
  expect(range).toBeNull();
}));

test('tree export excludes blocked, missing, invalid and zero combinations while preserving action mass',()=>{
  const board='As Kd 7c 4h 2s', node={actor:0,actions:[{},{}]}, poker={cards,cardText,grid};
  const rows=[
    {combo:'AhKh',reach:.4,frequencies:[.25,.75]},
    {combo:'QsJs',reach:.2,frequencies:[1,0]},
    {combo:'QhJh',reach:.3,frequencies:[1]},
    {combo:'KsJs',reach:.8,frequencies:[0,1.1]},
    {combo:'AsQs',reach:.4,frequencies:[.25,.75]},
    {combo:'Th9s',reach:2,frequencies:[.75,.25]},
  ];
  expect(treeRangeExport(node,rows,board,poker,1)).toEqual({text:'AhKh:0.3',count:1});
  expect(treeRangeExport(node,rows,board,poker,null).count).toBe(4);
  expect(treeRangeExport({...node,actor:null},rows,board,poker,1).count).toBe(0);
  expect(treeRangeExport(node,rows,'?',poker,null).count).toBe(0);
  expect(treeRangeExport(node,rows,board,poker,2).count).toBe(0);
});

test('river tree export respects selected class, actor and action even after changing nodes or drafting a board',()=>withDOM(async root=>{
  const poker={cards,cardText,grid};
  let solution;
  mountTreeStudy(root,{poker,api:async(_,cfg)=>solution=solveTree({...cfg,oop:'AhKh QsJs',ip:'AcKc 4s4d',iterations:20})});
  const form=first(root,n=>n.tag==='form');
  await form.onsubmit({preventDefault(){}});
  const range=()=>first(root,n=>n.attrs['aria-label']==='多尺寸精确组合范围文本');
  const selector=()=>first(root,n=>n.attrs['aria-label']==='多尺寸范围导出动作');
  const panel=()=>first(root,n=>n.className==='rwt-range-export rwt-pad');
  const inputFor=(id)=>first(root,n=>n.title==='进入 '+id);
  expect(range().value).toContain('QsJs:');
  expect(range().value).not.toContain('AcKc:');
  cell(root,'AKs').onclick();
  expect(range().value).toBe('AhKh:'+Number(solution.nodes[0].hands.find(h=>h.combo==='AhKh').reach.toPrecision(12)));
  selector().value='1';selector().onchange();
  const original=solution.nodes[0].hands.find(h=>h.combo==='AhKh');
  expect(Number(range().value.split(':')[1])).toBeCloseTo(original.reach*original.frequencies[1],10);
  panel().open=true;panel().isConnected=true;panel().ontoggle();
  named(root,'范围').onclick();
  expect(panel().open).toBe(true);
  expect(selector().value).toBe('1');
  form.elements.board.value='Ah Kd 7c 4h 2s';form.oninput();
  expect(panel().textContent).toContain('上次已求解配置（不使用草稿）');
  expect(range().value).toContain('AhKh:');
  inputFor('r.0').onclick();
  expect(panel().open).toBe(false);
  expect(selector().value).toBe('');
  expect(range().value).toContain('AcKc:');
  expect(range().value).not.toContain('QsJs:');
}));

test('multi-size preset storage retains exact single-combo lock settings without strategy snapshots',()=>{
  const db=new Map(), repo=createSavedTreeConfigs(()=>({
    getItem:k=>db.get(k)??null,setItem:(k,v)=>db.set(k,v),
  }),{cards,cardText,grid});
  const cfg={board:'As Kd 7c 4h 2s',pot:20,stack:35,betSizes:[6,14],raiseSizes:[18,35],maxRaises:1,iterations:20,
    oop:'AhKh QsJs',ip:'AcKc 4s4d',locks:[{node:'r',combo:'KhAh',frequencies:[.375,.625,0]}],strategy:'ephemeral'};
  expect(repo.save(' 锁定示例 ',cfg)).toBe('锁定示例');
  const loaded=repo.load('锁定示例');
  expect(loaded.locks).toEqual([{node:'r',combo:'AhKh',frequencies:[.375,.625,0]}]);
  expect(loaded).not.toHaveProperty('strategy');
  loaded.betSizes.length=0;loaded.locks[0].frequencies[0]=1;
  expect(repo.load('锁定示例').locks[0].frequencies[0]).toBe(.375);
  expect(()=>repo.save('锁定示例',cfg)).toThrow('名称已存在');
  expect(()=>repo.save('非法配置',{...cfg,betSizes:[36]})).toThrow('有效的河牌配置');
  expect(repo.remove('不存在')).toBe(false);
  expect(repo.remove('锁定示例')).toBe(true);
});

test('multi-size presets save applied inputs, survive remount, and only reapply a valid current solve',()=>withDOM(async root=>{
  const entries=new Map();
  const storage=()=>({getItem:key=>entries.get(key)??null,setItem(key,value){
    if(failStorage)throw Error('blocked storage');entries.set(key,value);
  }});
  let failStorage=false, deferred=null, failure=false, calls=[];
  const api=async(_,cfg)=>{
    calls.push(cfg);
    if(deferred)return deferred.promise;
    if(failure)throw Error('solve declined');
    return solveTree(cfg);
  };
  const options={storage,api,poker:{cards,cardText,grid}};
  mountTreeStudy(root,options);
  const form=first(root,n=>n.tag==='form'), solve=()=>form.onsubmit({preventDefault(){}});
  const field=key=>form.elements[key], set=(key,value)=>{field(key).value=value;form.oninput();};
  const byLabel=label=>first(root,n=>n.attrs['aria-label']===label);
  const save=()=>named(root,'保存已求解的多尺寸配置');
  const load=()=>named(root,'载入多尺寸预设并求解');
  const summary=()=>first(root,n=>n.className==='summary-strip').textContent;
  expect(save().disabled).toBe(true);
  set('oop','AhKh QsJs');set('ip','AcKc 4s4d');set('iterations','20');set('betSizes','6,14');
  await solve();
  first(root,n=>n.title==='进入 r.2').onclick();
  expect(summary()).toContain('当前底池 34 BB');
  byLabel('多尺寸预设名称').value='双尺寸';
  failStorage=true;save().onclick();
  expect(root.textContent).toContain('blocked storage');
  expect(entries.size).toBe(0);
  expect(summary()).toContain('当前底池 34 BB');
  failStorage=false;save().onclick();
  const persisted=JSON.parse([...entries.values()][0]);
  expect(persisted).toEqual([{name:'双尺寸',cfg:{board:'As Kd 7c 4h 2s',pot:20,stack:35,betSizes:[6,14],raiseSizes:[18,35],
    maxRaises:1,iterations:20,oop:'AhKh QsJs',ip:'AcKc 4s4d',locks:[]}}]);
  expect(byLabel('选择多尺寸预设').focused).toBe(true);
  set('pot','24');
  expect(save().disabled).toBe(true);
  expect(load().disabled).toBe(true);
  await solve();
  expect(summary()).toContain('当前底池 24 BB');
  failure=true;await load().onclick();
  expect(root.textContent).toContain('solve declined');
  expect(summary()).toContain('当前底池 24 BB');
  expect(field('pot').value).toBe('24');
  failure=false;
  const delay=Promise.withResolvers();deferred=delay;
  const old=load().onclick();
  set('pot','27');
  delay.resolve(solveTree(calls.at(-1)));await old;deferred=null;
  expect(summary()).toContain('当前底池 24 BB');
  expect(field('pot').value).toBe('27');
  await solve();
  expect(summary()).toContain('当前底池 27 BB');
  const navigation=Promise.withResolvers();deferred=navigation;
  const navigationLoad=load().onclick();
  named(root,'重置示例').onclick();
  navigation.resolve(solveTree(calls.at(-1)));await navigationLoad;deferred=null;
  expect(root.textContent).toContain('尚未生成下注树');
  const restarted=new FakeNode('main');
  mountTreeStudy(restarted,options);
  const restoredList=first(restarted,n=>n.attrs['aria-label']==='选择多尺寸预设');
  restoredList.value='双尺寸';restoredList.onchange();
  await named(restarted,'载入多尺寸预设并求解').onclick();
  const revivedForm=first(restarted,n=>n.tag==='form');
  expect(revivedForm.elements.pot.value).toBe('20');
  expect(revivedForm.elements.betSizes.value).toBe('6,14');
  expect(revivedForm.elements.oop.value).toBe('AhKh QsJs');
  expect(revivedForm.elements.ip.value).toBe('AcKc 4s4d');
  expect(first(restarted,n=>n.className==='rwt-selected').textContent).toBe('根节点');
  expect(first(restarted,n=>n.className==='rwt-selected').focused).toBe(true);
}));

test('joint Study keeps river card, actions and selected hand when toggling EV',()=>withDOM(async root=>{
  mountTurnStudy(root,{poker:{cards,cardText,grid},sampledSessionPosterior,api:async(_,cfg)=>solveTurn({...cfg,oop:'AhKh',ip:'QsJs',turnBets:[],iterations:20})});
  const form=first(root,n=>n.tag==='form');
  await form.onsubmit({preventDefault(){}});
  for(let i=0;i<2;i++)first(first(root,n=>n.className==='rw-turn-actions'),n=>n.tag==='button'&&n.text.startsWith('过牌')).onclick();
  const river=first(root,n=>n.tag==='button'&&n.attrs['aria-label']?.startsWith('发出 ')&&!n.disabled);
  river.onclick();
  const path=first(root,n=>n.className==='rw-turn-crumb').textContent;
  switchBoth(root,'AKs');
  expect(first(root,n=>n.className==='rw-turn-crumb').textContent).toBe(path);
  expect(root.textContent).toContain('河牌策略矩阵');
  expect(root.textContent).toContain('AKs 的具体组合');
}));


test('joint Study loads the real posterior and passes a sampled private pair at the selected river node',()=>withDOM(async root=>{
  let solution, practice, calls=[];
  mountTurnStudy(root,{poker:{cards,cardText,grid},sampledSessionPosterior,api:async(route,cfg)=>{
    calls.push([route,cfg]);
    if(route==='solve-turn')return solution=solveTurn({...cfg,oop:'AhKh',ip:'QsJs',turnBets:[],iterations:20});
    return turnPosterior(solution,cfg.nodeId,cfg);
  },onPractice:payload=>{practice=payload;}});
  const form=first(root,n=>n.tag==='form');
  await form.onsubmit({preventDefault(){}});
  for(let i=0;i<2;i++)first(first(root,n=>n.className==='rw-turn-actions'),n=>n.tag==='button'&&n.text.startsWith('过牌')).onclick();
  first(root,n=>n.tag==='button'&&n.attrs['aria-label']?.startsWith('发出 ')&&!n.disabled).onclick();
  named(root,'联合范围与概率追踪').onclick();
  await Promise.resolve();
  expect(root.textContent).toContain('正后验配对 1');
  expect(root.textContent).toContain('联合后验');
  expect(root.textContent).toContain('AhKh');
  expect(root.textContent).toContain('QsJs');
  await named(root,'查看因子').onclick();
  expect(root.textContent).toContain('AhKh × QsJs · 发牌与行动因子');
  expect(calls.at(-1)[1].pair).toEqual({oop:'AhKh',ip:'QsJs'});
  await named(root,'从此处开始连贯训练').onclick();
  expect(practice.nodeId).toBe(calls.at(-1)[1].nodeId);
  expect(practice.posterior.sampled).toMatchObject({oop:'AhKh',ip:'QsJs'});
  expect(await practice.drawPosterior()).toEqual(practice.posterior);
}));


test('classic Strategy matrix keeps one tab stop, moves by row without choosing, and preserves the cursor on rerender',()=>{
  const cursor={index:0}, selections=[];
  let focused;
  const makeCells=()=>Array.from({length:169},()=>({
    focus(){focused=this;this.onfocus();},
  }));
  let cells=makeCells();
  const bind=()=>enableMatrixKeyboard(cells,13,cursor,i=>selections.push(grid[i]));
  const tabStops=()=>cells.map((cell,i)=>cell.tabIndex===0?i:-1).filter(i=>i>=0);
  const press=(key,overrides={})=>{
    let prevented=false;
    cells[cursor.index].onkeydown({key,preventDefault(){prevented=true;},...overrides});
    return prevented;
  };
  bind();
  expect(tabStops()).toEqual([0]);
  expect(press('ArrowLeft')).toBe(true);
  expect(press('ArrowUp')).toBe(true);
  expect(tabStops()).toEqual([0]);
  expect(press('ArrowRight')).toBe(true);
  expect(focused).toBe(cells[1]);
  expect(press('ArrowDown')).toBe(true);
  expect(focused).toBe(cells[14]);
  expect(tabStops()).toEqual([14]);
  expect(selections).toEqual([]);
  expect(press('ArrowUp',{altKey:true})).toBe(false);
  expect(press('Enter')).toBe(false);
  expect(press(' ')).toBe(false);
  cells[14].onclick(); // Native Enter/Space dispatch this same activation.
  expect(selections).toEqual([grid[14]]);
  cells=makeCells();
  bind();
  expect(tabStops()).toEqual([14]);
  cells[25].focus(); // Rightmost cell of the second row: no wrap to the third.
  expect(press('ArrowRight')).toBe(true);
  expect(tabStops()).toEqual([25]);
  cells[168].focus();
  expect(press('ArrowDown')).toBe(true);
  expect(tabStops()).toEqual([168]);
  cells[22].onclick(); // Pointer activation takes over the next matrix tab stop.
  expect(tabStops()).toEqual([22]);
  expect(selections).toEqual([grid[14],grid[22]]);
});


test('classic action rail retains keyboard focus and scroll only in the same context',()=>{
  const doc={activeElement:null};
  const button=key=>({
    dataset:{railKey:key},
    getAttribute:name=>name==='data-rail-key'?key:null,
    focus(opts){expect(opts).toEqual({preventScroll:true});doc.activeElement=this;},
  });
  const rail={
    ownerDocument:doc,dataset:{},scrollLeft:0,children:[],
    contains(node){return this.children.includes(node);},
    querySelectorAll(){return this.children;},
    replaceChildren(...children){
      if(this.contains(doc.activeElement))doc.activeElement=null;
      this.children=children;this.scrollLeft=0;
    },
  };
  const old=button('oop:0'), next=button('oop:0'), other=button('ipFacingBet');
  replaceStudyRail(rail,'preflop',old);
  doc.activeElement=old;rail.scrollLeft=135;
  replaceStudyRail(rail,'preflop',other,next);
  expect(doc.activeElement).toBe(next);
  expect(rail.scrollLeft).toBe(135);

  const outside=button('oop:0');
  doc.activeElement=outside;rail.scrollLeft=70;
  replaceStudyRail(rail,'preflop',button('oop:0'));
  expect(doc.activeElement).toBe(outside);
  expect(rail.scrollLeft).toBe(70);

  doc.activeElement=rail.children[0];
  replaceStudyRail(rail,'flop',button('oop:0'));
  expect(doc.activeElement).toBeNull();
  expect(rail.scrollLeft).toBe(0);
});

test('joint Study restore rebuilds the public breadcrumb and rejects stale training and solve attempts',()=>withDOM(async root=>{
  const cfg={board:'As Kd 7c 4h',pot:12,stack:30,oop:'AhKh QsJs',ip:'AdKc 4s4d',iterations:37,
    turnBets:[6],turnRaises:[],turnMaxRaises:0,riverBets:[4,8],riverRaises:[],riverMaxRaises:0};
  const solution=solveTurn(cfg),index=new Map(solution.nodes.map(n=>[n.id,n]));
  const follow=(n,key)=>index.get(n.actions.find(a=>a.key===key).child);
  const decision=follow(follow(follow(follow(index.get('r'),'bet:6'),'call'),'deal:2s'),'bet:8');
  let launch=null,finish;
  const ui=mountTurnStudy(root,{poker:{cards,cardText,grid},captureOrigin:n=>n.kind==='decision'?{nodeId:n.id}:null,
    onPracticeDecision:x=>{launch=x;},api:()=>new Promise(resolve=>{finish=resolve;})});
  expect(ui.restore(solution,decision.id)).toBe(true);
  const form=first(root,n=>n.tag==='form');
  expect(form.elements.riverBets.value).toBe('4,8');
  expect(root.textContent).toContain('转牌起点下注 6跟注发出 2♠下注 8');
  named(root,'练习当前联合节点').onclick();
  expect(launch.node).toBe(decision);
  const oldButton=named(root,'练习当前联合节点');
  launch=null;
  const rev=ui.revision();
  const pending=form.onsubmit({preventDefault(){}});
  expect(ui.revision()).toBeGreaterThan(rev);
  expect(named(root,'练习当前联合节点')).toBeUndefined();
  form.elements.riverBets.value='5,8';
  form.oninput();
  finish(solution);
  await pending;
  oldButton.onclick();
  expect(launch).toBeNull();
  expect(form.elements.riverBets.value).toBe('5,8');
  expect(named(root,'练习当前联合节点')).toBeUndefined();
  expect(ui.restore(solution,decision.id)).toBe(false);
  expect(form.elements.riverBets.value).toBe('5,8');
  form.elements.riverBets.value='4,8';
  form.oninput();
  expect(ui.restore(solution,decision.id)).toBe(true);
  expect(form.elements.riverBets.value).toBe('4,8');
  expect(root.textContent).toContain('已恢复当时求解的联合节点 · '+decision.id);
}));

test('multi-size river prices follow actual legal call and applied node investments',async()=>{
  const {treeDecisionPrice}=await import('../app/client/study/tree-study.ts');
  const cfg={board:'As Kd 7c 4h 2s',pot:20,stack:45,betSizes:[6,14],raiseSizes:[32],maxRaises:1,oop:'AhKh QsJs',ip:'AcKc 4s4d',iterations:20,locks:[]};
  const solved=solveTree(cfg),root=solved.nodes[0];
  const child=(node,action)=>solved.nodes.find(n=>n.id===node.actions.find(action).child);
  const priced=child(root,a=>a.amount===14), raised=child(priced,a=>a.key.startsWith('raise'));
  expect(treeDecisionPrice(root,cfg)).toEqual({openingPot:20,currentPot:20,remaining:[45,45],call:null,potOdds:null});
  expect(treeDecisionPrice(priced,cfg)).toEqual({openingPot:20,currentPot:34,remaining:[31,45],call:14,potOdds:14/48});
  expect(treeDecisionPrice(raised,cfg)).toEqual({openingPot:20,currentPot:66,remaining:[31,13],call:18,potOdds:18/84});
  expect(treeDecisionPrice(child(priced,a=>a.key==='call'),cfg)).toBeNull();
  expect(treeDecisionPrice({...priced,actions:[{key:'call',amount:13}]},cfg)?.call).toBeNull();
  expect(treeDecisionPrice({...priced,invested:[99,0]},cfg)).toBeNull();
});

test('tree report opens the exact solved node strategy and returns to the same row from a terminal descendant',()=>withDOM(async root=>{
  let solved, requestCount=0;
  mountTreeStudy(root,{poker:{cards,cardText,grid},api:async(_,cfg)=>{
    requestCount++;return solved=solveTree({...cfg,oop:'AhKh QsJs',ip:'AcKc 4s4d',iterations:20});
  }});
  const form=first(root,n=>n.tag==='form');
  await form.onsubmit({preventDefault(){}});
  named(root,'树报告').onclick();
  const openingBet=solved.nodes.find(n=>n.id==='r').actions.find(a=>a.amount>0);
  const node=solved.nodes.find(n=>n.id===openingBet.child);
  expect(node.actor).toBe(1);
  named(root,node.id).onclick();
  expect(named(root,'策略').attrs['aria-pressed']).toBe('true');
  expect(first(root,n=>n.className==='rwt-selected').focused).toBe(true);
  expect(root.textContent).toContain('组合详情');
  const terminal=node.actions.find(a=>solved.nodes.find(n=>n.id===a.child)?.terminal);
  first(root,n=>n.title==='进入 '+terminal.child).onclick();
  expect(root.textContent).toContain('终局没有可选动作');
  named(root,'返回树报告原节点行').onclick();
  expect(named(root,'树报告').attrs['aria-pressed']).toBe('true');
  expect(named(root,node.id).focused).toBe(true);
  expect(first(root,n=>n.className==='rwt-selected').textContent).toContain('下注');
  expect(named(root,'返回树报告原节点行')).toBeUndefined();
  expect(requestCount).toBe(1);
}));

test('joint Study pins a specific pair through both actions and a legally public but pair-blocked river',()=>withDOM(async root=>{
  let solution, requests=[];
  mountTurnStudy(root,{poker:{cards,cardText,grid},api:async(route,cfg)=>{
    requests.push({route,cfg});
    if(route==='solve-turn')return solution=solveTurn({...cfg,oop:'AhKh 7h7d',ip:'QsJs 4s4d',turnBets:[],iterations:20});
    return turnPosterior(solution,cfg.nodeId,cfg);
  }});
  const form=first(root,n=>n.tag==='form');
  await form.onsubmit({preventDefault(){}});
  named(root,'联合范围与概率追踪').onclick();
  first(root,n=>n.attrs['aria-label']==='筛选 OOP 组合').value='AhKh';
  first(root,n=>n.attrs['aria-label']==='筛选 IP 组合').value='QsJs';
  await named(root,'查看指定配对').onclick();
  expect(root.textContent).toContain('已固定 AhKh × QsJs');
  for(let i=0;i<2;i++)first(first(root,n=>n.className==='rw-turn-actions'),n=>n.tag==='button'&&n.text.startsWith('过牌')).onclick();
  const r=first(root,n=>n.attrs['aria-label']?.startsWith('发出 Q♠，'));
  expect(r.disabled).toBe(false);
  r.onclick();
  await Promise.resolve();
  expect(root.textContent).toContain('河牌被任一方底牌阻断');
  expect(requests.filter(x=>x.cfg.pair).map(x=>x.cfg.nodeId)).toHaveLength(4);
  named(root,'转牌起点').onclick();
  await Promise.resolve();
  expect(root.textContent).toContain('尚未经过行动或公开发牌');
  named(root,'取消固定配对').onclick();
  expect(named(root,'查看指定配对').focused).toBe(true);
  expect(root.textContent).not.toContain('已固定');
  expect(root.textContent).not.toContain('AhKh × QsJs · 发牌与行动因子');
  expect(requests.filter(x=>x.route==='solve-turn')).toHaveLength(1);
}));
