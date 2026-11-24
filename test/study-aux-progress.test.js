import {expect,test} from 'bun:test';

const source=await Bun.file(new URL('../public/app.js',import.meta.url)).text();
const block=source.slice(source.indexOf('const planKey='),source.indexOf('function syncStudySection()'));
class Node {
  constructor(tag,text='',className=''){this.tag=tag;this.text=text??'';this.className=className;this.attrs={};this.children=[];this.dataset={};}
  set textContent(v){this.text=v;this.children=[];}
  get textContent(){return this.text+this.children.map(c=>c.textContent).join('');}
  append(...nodes){this.children.push(...nodes);}
  replaceChildren(...nodes){this.children=nodes;}
  setAttribute(k,v){this.attrs[k]=v;}
  querySelector(s){return find(this,x=>s==='input'?x.tag==='input':s==='[data-plan-index="'+x.dataset.planIndex+'"]');}
  focus(){this.focused=true;}
}
function find(root,predicate){return predicate(root)?root:root.children.map(c=>find(c,predicate)).find(Boolean);}
const named=(root,title)=>find(root,n=>n.tag==='button'&&n.textContent===title);
function mount(initial={}){
  const storage=new Map(Object.entries(initial).map(([k,v])=>[k,JSON.stringify(v)]));
  const localStorage={getItem:k=>storage.get(k)??null,setItem:(k,v)=>storage.set(k,v)};
  const e=(...props)=>new Node(...props);
  const btn=(text,onclick)=>Object.assign(e('button',text),{onclick});
  const flex=(c,...nodes)=>{const el=e('div',null,c);el.append(...nodes);return el;};
  const aria=(el,v)=>el.setAttribute('aria-pressed',String(v));
  const methods=new Function('localStorage','e','flex','btn','aria','get','cardRow',block+'return {renderLocalPlans,renderLocalSpot};')(
    localStorage,e,flex,btn,aria,k=>JSON.parse(localStorage.getItem(k)??'[]'),cards=>e('cards',cards.join(' ')),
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
