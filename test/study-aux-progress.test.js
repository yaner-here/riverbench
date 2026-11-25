import {expect,test} from 'bun:test';

const source=await Bun.file(new URL('../public/app.js',import.meta.url)).text();
const block=source.slice(source.indexOf('const planKey='),source.indexOf('function syncStudySection()'));
class Node {
  constructor(tag,text='',className=''){this.tag=tag;this.text=text??'';this.className=className;this.attrs={};this.children=[];this.dataset={};this.isConnected=true;}
  set textContent(v){this.text=v;this.children=[];}
  get textContent(){return this.text+this.children.map(c=>c.textContent).join('');}
  append(...nodes){this.children.push(...nodes);}
  replaceChildren(...nodes){this.children=nodes;}
  setAttribute(k,v){this.attrs[k]=v;}
  removeAttribute(k){delete this.attrs[k];}
  querySelector(s){return find(this,x=>s==='input'?x.tag==='input':
    s==='.study-plan-editor'?x.className==='study-plan-editor':
    s==='[data-plan-index="'+x.dataset.planIndex+'"]'||s==='[data-plan-edit-index="'+x.dataset.planEditIndex+'"]');}
  focus(){this.focused=true;}
  select(){this.selected=true;}
  click(){this.onclick?.();}
}
function find(root,predicate){return predicate(root)?root:root.children.map(c=>find(c,predicate)).find(Boolean);}
const named=(root,title)=>find(root,n=>n.tag==='button'&&n.textContent===title);
function mount(initial={},deps={}){
  const storage=new Map(Object.entries(initial).map(([k,v])=>[k,JSON.stringify(v)]));
  const localStorage={getItem:k=>storage.get(k)??null,setItem:(k,v)=>storage.set(k,v)};
  const e=(...props)=>new Node(...props);
  const btn=(text,onclick)=>Object.assign(e('button',text),{onclick});
  const flex=(c,...nodes)=>{const el=e('div',null,c);el.append(...nodes);return el;};
  const aria=(el,v)=>el.setAttribute('aria-pressed',String(v));
  const methods=new Function('localStorage','e','flex','btn','aria','get','cardRow',...Object.keys(deps),block+'return {renderLocalPlans,renderLocalSpot};')(
    localStorage,e,flex,btn,aria,k=>JSON.parse(localStorage.getItem(k)??'[]'),cards=>e('cards',cards.join(' ')),...Object.values(deps),
  );
  return {storage,localStorage,e,...methods};
}

test('plans preserve legacy entries, update progress and recover focus across a disappearing row',()=>{
  const key='rw-v3-study-plans', t=mount({[key]:[{text:'旧计划',done:false,tag:'preserve'}]});
  const root=t.e('main');t.renderLocalPlans(root);
  expect(root.textContent).toContain('0 / 1 项已完成');
  const pending=named(root,'待完成');pending.onclick();
  const check=root.querySelector('[data-plan-index="0"]');check.checked=true;check.onchange();
  expect(JSON.parse(t.storage.get(key))).toEqual([{text:'旧计划',done:true,tag:'preserve'}]);
  expect(pending.focused).toBe(true);expect(root.textContent).toContain('1 / 1 项已完成');
  expect(root.textContent).toContain('当前筛选没有研究项目');
  const restored=t.e('main');t.renderLocalPlans(restored);
  named(restored,'已完成').onclick();
  expect(restored.querySelector('[data-plan-index="0"]').checked).toBe(true);
  const input=find(restored,n=>n.attrs['aria-label']==='计划项目');
  input.value='新任务';find(restored,n=>n.tag==='form').onsubmit({preventDefault(){}});
  expect(JSON.parse(t.storage.get(key)).map(x=>[x.text,x.done])).toEqual([['新任务',false],['旧计划',true]]);
});

test('completed plans can be renamed in place; failed save or Escape never mutates the original',()=>{
  const key='rw-v3-study-plans',old=[{text:'已完成的A',done:true,tag:'preserve'},{text:'尚未完成的B',done:false}];
  const t=mount({[key]:old}),root=t.e('main');t.renderLocalPlans(root);
  const item=(label)=>find(root,n=>n.attrs['aria-label']===label);
  named(root,'已完成').onclick();
  item('编辑 已完成的A').click();
  const editor=root.querySelector('.study-plan-editor'),input=item('编辑计划项目');
  expect(input.focused).toBe(true);expect(input.selected).toBe(true);
  input.value='  ';
  const event={preventDefault(){},stopPropagation(){}};
  editor.onsubmit(event);
  expect(root.textContent).toContain('计划项目不能为空');
  input.value=' 修改后的A ';
  const working=t.localStorage.setItem;t.localStorage.setItem=()=>{throw Error('quota');};
  editor.onsubmit(event);
  expect(input.value).toBe(' 修改后的A ');expect(root.textContent).toContain('无法保存计划');
  expect(JSON.parse(t.storage.get(key))).toEqual(old);
  editor.onkeydown({...event,key:'Escape',isComposing:true});
  expect(root.querySelector('.study-plan-editor')).toBe(editor);
  editor.onkeydown({...event,key:'Escape'});
  expect(item('编辑 已完成的A').focused).toBe(true);
  expect(root.textContent).not.toContain('无法保存计划');
  t.localStorage.setItem=working;
  item('编辑 已完成的A').click();
  item('编辑计划项目').value=' 修改后的A ';
  root.querySelector('.study-plan-editor').onsubmit(event);
  expect(JSON.parse(t.storage.get(key))).toEqual([{...old[0],text:'修改后的A'},old[1]]);
  expect(item('编辑 修改后的A').focused).toBe(true);
  expect(named(root,'已完成').attrs['aria-pressed']).toBe('true');
  expect(root.textContent).toContain('1 / 2 项已完成');
  expect(root.textContent).toContain('计划项目已保存');
  const restored=mount({[key]:JSON.parse(t.storage.get(key))}),fresh=restored.e('main');
  restored.renderLocalPlans(fresh);
  expect(fresh.textContent).toContain('修改后的A');
  expect(fresh.textContent).toContain('1 / 2 项已完成');
});

test('weekly completion is an explicit local toggle and is reloaded from the same week',()=>{
  const t=mount(), root=t.e('main');t.renderLocalSpot(root);
  expect(find(root,n=>n.tag==='details').textContent).toContain('展开说明');
  expect(root.textContent).toContain('本周尚未标为复盘');
  named(root,'标为已复盘').onclick();
  expect(root.textContent).toContain('本周已标为复盘');
  const restored=t.e('main');t.renderLocalSpot(restored);
  named(restored,'取消复盘标记').onclick();
  expect(restored.textContent).toContain('本周尚未标为复盘');
});


test('weekly spot preserves research until an exact root solve succeeds and retries in place',async()=>{
  const study={mode:'tree',route:{river:{oop:1}},suits:{high:'s',low:'d'},search:'AA',chosen:'AA',detail:'combos'};
  const calls=[], pages=[], applied=[], completes=[];
  let changes=['底池'];
  const rail=new Node('button');
  const t=mount({}, {study,$:()=>rail,page:(...args)=>pages.push(args),
    applyArchivedStudy:(origin,result)=>applied.push({origin,result}),
    api:(route,recipe)=>{calls.push([route,recipe]);return new Promise((resolve,reject)=>completes.push({resolve,reject}));},
    navEpoch:3,run:7,savedStudyRevision:0,studyRoute:'spot',cache:new Map(),
    classicStudyConfigChanges:()=>changes,config:()=>({})});
  const root=t.e('main');t.renderLocalSpot(root);
  const board=find(root,n=>n.tag==='cards').textContent;
  const open=named(root,'在研究中打开');
  study.mode='custom';study.busy=true;
  await open.onclick();
  expect(root.textContent).toContain('正在计算自定义局面');
  study.busy=false;study.config={pot:24};
  await open.onclick();
  expect(root.textContent).toContain('未应用的自定义参数');
  expect(calls).toEqual([]);
  study.mode='tree';
  const badNetwork=open.onclick();
  expect(root.textContent).toContain('当前研究局面未更改');
  expect(open.attrs['aria-disabled']).toBe('true');
  await open.onclick();
  expect(calls).toHaveLength(1);
  expect(calls[0]).toEqual(['solve',expect.objectContaining({street:'river',board,pot:20,stack:100,bet:15,lock:null})]);
  expect(pages).toEqual([]);
  expect(applied).toEqual([]);
  completes[0].reject(Error('测试网络错误'));await badNetwork;
  expect(root.textContent).toContain('测试网络错误。当前研究未更改，可以重试');
  expect(open.attrs['aria-disabled']).toBeUndefined();

  const missingRoot=open.onclick();
  completes[1].resolve({nodes:[{id:'ipFacingBet'}]}); await missingRoot;
  expect(root.textContent).toContain('求解结果没有起始决策节点');
  expect(pages).toEqual([]);
  expect(study).toMatchObject({mode:'tree',search:'AA',chosen:'AA',route:{river:{oop:1}}});

  const left=open.onclick();
  open.isConnected=false;
  const result={nodes:[{id:'oop'}]};
  completes[2].resolve(result);await left;
  expect(applied).toEqual([]);
  open.isConnected=true;

  study.mode='custom';changes=[];
  const success=open.onclick();completes[3].resolve(result);await success;
  expect(pages).toEqual([['study','study']]);
  expect(applied).toEqual([{origin:{cfg:calls[3][1],mode:'custom',nodeId:'oop'},result}]);
  expect(study.weight).toBe(1);
  expect(root.textContent).toContain('底池 20 BB');
  expect(t.storage.size).toBe(0);
});

test('a plan can reopen an allowlisted workspace without marking the task complete',()=>{
  const key='rw-v3-study-plans', routes=[];
  const unsafe={text:'外部链接',done:false,destination:'https://example.invalid/'};
  const t=mount({[key]:[unsafe]},{modern:true,page:(...args)=>routes.push(args)}),root=t.e('main');
  t.renderLocalPlans(root);
  const item=label=>find(root,n=>n.attrs['aria-label']===label);
  const read=()=>JSON.parse(t.storage.get(key));
  const event={preventDefault(){}};
  item('计划项目').value='随手练一题';
  item('计划打开的页面').value='trainer';
  find(root,n=>n.tag==='form').onsubmit(event);
  expect(read()).toEqual([{text:'随手练一题',done:false,destination:'trainer'},unsafe]);
  const link=find(root,n=>n.tag==='a');
  expect(link.href).toBe('/practice/trainer');
  expect(link.textContent).toBe('打开决策训练');
  link.onclick({...event,button:0,ctrlKey:true});
  expect(routes).toEqual([]);
  link.onclick({...event,button:0});
  expect(routes).toEqual([['practice','trainer']]);
  expect(read()[0].done).toBe(false);
  item('编辑 随手练一题').click();
  item('编辑计划打开的页面').value='spot';
  root.querySelector('.study-plan-editor').onsubmit(event);
  expect(read()[0]).toEqual({text:'随手练一题',done:false,destination:'spot'});
  const rebooted=mount({[key]:read()},{modern:true}),fresh=rebooted.e('main');rebooted.renderLocalPlans(fresh);
  expect(find(fresh,n=>n.tag==='a').href).toBe('/study/spot');
  find(fresh,n=>n.attrs['aria-label']==='编辑 随手练一题').click();
  find(fresh,n=>n.attrs['aria-label']==='编辑计划打开的页面').value='';
  fresh.querySelector('.study-plan-editor').onsubmit(event);
  expect(find(fresh,n=>n.tag==='a')).toBeUndefined();
});
