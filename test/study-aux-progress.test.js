import {expect,test} from 'bun:test';
import {solve} from '../app/data/solver.js';
import {routeHref} from '../app/ui/public/navigation.tsx';

const source=await Bun.file(new URL('../app/actions/public/workbench.js',import.meta.url)).text();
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
  const methods=new Function('localStorage','e','flex','btn','aria','get','cardRow','routeHref',...Object.keys(deps),block+'return {renderLocalPlans,renderLocalSpot};')(
    localStorage,e,flex,btn,aria,k=>JSON.parse(localStorage.getItem(k)??'[]'),cards=>e('cards',cards.join(' ')),routeHref,...Object.values(deps),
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

const weeklyAnswer='rw-v1-spot-answer';
const weeklyAnswerFor=week=>weeklyAnswer+':'+week;
const fixedWeek=n=>class extends Date{static now(){return n*604800000;}};
const pct=x=>(x*100).toFixed(1)+'%';
const bb=x=>x.toFixed(3)+' BB';

test('each rotating local quiz reveals the same reachable exact combo as the real CFR solver only after submission',async()=>{
  for(const [week,combo] of [[300,'AhJh'],[301,'7s7h'],[302,'QhQc']]){
    const calls=[];
    const t=mount({}, {Date:fixedWeek(week),cache:new Map(),pct,bb,api(route,recipe){calls.push([route,recipe]);return solve(recipe);}});
    const root=t.e('main');t.renderLocalSpot(root);
    const submit=named(root,'提交本周选择'), reveal=named(root,'揭晓模型结果'), bet=named(root,'下注 15 BB');
    expect(root.textContent).toContain(combo.slice(0,2)+' '+combo.slice(2));
    expect(submit.disabled).toBe(true);expect(reveal.hidden).toBe(true);
    await reveal.onclick();expect(calls).toEqual([]);
    bet.click();
    expect(bet.attrs['aria-pressed']).toBe('true');expect(t.storage.size).toBe(0);
    submit.click();expect(reveal.focused).toBe(true);
    expect(root.textContent).toContain('已提交：下注 15 BB');expect(calls).toEqual([]);
    named(root,'过牌').click();
    expect(JSON.parse(t.storage.get(weeklyAnswerFor(week))).choice).toBe(1);
    await reveal.onclick();
    expect(calls).toHaveLength(1);expect(calls[0][0]).toBe('solve');
    const decision=solve(calls[0][1]).nodes[0].hands.find(h=>h.combo===combo);
    expect(root.textContent).toContain('下注 15 BB：频率 '+pct(decision.p)+' · EV '+bb(decision.ev[1]));
    expect(root.textContent).toContain('过牌：频率 '+pct(1-decision.p)+' · EV '+bb(decision.ev[0]));
    expect(root.textContent).toContain('相差 '+bb(Math.max(...decision.ev)-decision.ev[1]));
    expect(find(root,n=>n.tag==='h4'&&n.textContent==='模型揭晓').focused).toBe(true);
    expect(root.textContent).toContain('本周尚未标为复盘');
    const restored=t.e('main');t.renderLocalSpot(restored);
    expect(restored.textContent).toContain('已提交：下注 15 BB');
    expect(restored.textContent).not.toContain('模型揭晓');expect(calls).toHaveLength(1);
    const next=mount({[weeklyAnswerFor(week)]:JSON.parse(t.storage.get(weeklyAnswerFor(week)))},{Date:fixedWeek(week+1)}), fresh=next.e('main');
    next.renderLocalSpot(fresh);expect(named(fresh,'揭晓模型结果').hidden).toBe(true);
  }
});

test('weekly quiz preserves saved choice on a failed solve, guards repeated reveals, and ignores disconnected results',async()=>{
  const requests=[];
  const t=mount({}, {Date:fixedWeek(300),cache:new Map(),pct,bb,api(route,recipe){
    return new Promise(resolve=>requests.push(response=>resolve(response===undefined?solve(recipe):response)));
  }});
  const root=t.e('main');t.renderLocalSpot(root);
  const home=()=>{const n=t.e('main');t.renderLocalSpot(n);return n;};
  const earlier=home();
  const oldSetter=t.localStorage.setItem;t.localStorage.setItem=()=>{throw Error('quota');};
  named(root,'过牌').click();named(root,'提交本周选择').click();
  expect(root.textContent).toContain('无法保存本周选择');expect(named(root,'揭晓模型结果').hidden).toBe(true);
  t.localStorage.setItem=oldSetter;
  named(root,'提交本周选择').click();
  named(earlier,'下注 15 BB').click();named(earlier,'提交本周选择').click();
  expect(earlier.textContent).toContain('已提交：过牌');
  const button=named(root,'揭晓模型结果'), first=button.onclick();
  await button.onclick();expect(requests).toHaveLength(1);expect(button.attrs['aria-disabled']).toBe('true');
  requests[0]({nodes:[{id:'oop',actions:['过牌','下注'],hands:[]} ]});await first;
  expect(root.textContent).toContain('当前组合没有可核实的动作结果');
  expect(root.textContent).toContain('已提交：过牌');expect(button.attrs['aria-disabled']).toBeUndefined();
  const late=button.onclick();button.isConnected=false;requests[1]();await late;
  expect(root.textContent).not.toContain('模型揭晓');
  const reopened=home(), retry=named(reopened,'揭晓模型结果').onclick();requests[2]();await retry;
  expect(reopened.textContent).toContain('模型揭晓');expect(reopened.textContent).toContain('你的选择：过牌');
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


test('weekly answers survive across rollovers, show only valid prior choices, and preserve a legacy submission',()=>{
  const first={prompt:'v1|300|As Kd 7c 4h 2s|AhJh',choice:0};
  const initial={
    [weeklyAnswer]:first,
    [weeklyAnswerFor(299)]:{prompt:'v1|299|Ad Qs 7h 4d 2c|QhQc',choice:7},
    [weeklyAnswerFor(298)]:{prompt:'v1|298|As Kd 7c 4h 2s|AhJh',choice:1}, // mismatched actual deal
    [weeklyAnswerFor(302)]:{prompt:'v1|302|Ad Qs 7h 4d 2c|QhQc',choice:0}, // future
  };
  const old=mount(initial,{Date:fixedWeek(300)}), oldRoot=old.e('main');old.renderLocalSpot(oldRoot);
  expect(oldRoot.textContent).toContain('已提交：过牌');
  expect(oldRoot.textContent).toContain('往期作答 · 0 条');

  const t=mount(initial,{Date:fixedWeek(301)}),root=t.e('main');t.renderLocalSpot(root);
  expect(root.textContent).toContain('往期作答 · 1 条');
  expect(root.textContent).toContain('已选：过牌');
  expect(root.textContent).not.toContain('已提交：');
  named(root,'下注 15 BB').click();named(root,'提交本周选择').click();
  expect(JSON.parse(t.storage.get(weeklyAnswer))).toEqual(first);
  expect(JSON.parse(t.storage.get(weeklyAnswerFor(301))).choice).toBe(1);
  expect(root.textContent).toContain('往期作答 · 1 条');

  const next=mount(Object.fromEntries([...t.storage].map(([key,value])=>[key,JSON.parse(value)])),{Date:fixedWeek(302)});
  const nextRoot=next.e('main');next.renderLocalSpot(nextRoot);
  const history=find(nextRoot,n=>n.className==='study-week-details study-week-history');
  expect(history.textContent).toContain('往期作答 · 2 条');
  const rows=find(history,n=>n.tag==='ul').children;
  expect(rows[0].textContent).toContain('Ac Kh 7d 5s 3c');
  expect(rows[0].textContent).toContain('7s 7h');
  expect(rows[0].textContent).toContain('已选：下注 15 BB');
  expect(rows[1].textContent).toContain('已选：过牌');
  expect(rows[0].children[0].attrs.datetime>rows[1].children[0].attrs.datetime).toBe(true);
  expect(history.textContent).not.toContain('模型揭晓');
});
