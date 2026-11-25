import {expect,test} from 'bun:test';
const source=await Bun.file(new URL('../app/actions/public/workbench.js',import.meta.url)).text();
const block=source.slice(source.indexOf("const coachingKey="),source.indexOf('function syncStudySection()'));
class Node {
  constructor(tag,text='',className){this.tag=tag;this.text=text??'';this.className=className;this.attrs={};this.children=[];}
  set textContent(value){this.text=value;this.children=[];}
  get textContent(){return this.text+this.children.map(x=>x.textContent).join('');}
  append(...children){this.children.push(...children);}
  replaceChildren(...children){this.children=children;}
  setAttribute(key,value){this.attrs[key]=value;}
  focus(){this.focused=true;}
}
function lookup(root,isMatch){return isMatch(root)?root:root.children.map(n=>lookup(n,isMatch)).find(Boolean);}
const button=(root,label)=>lookup(root,n=>n.tag==='button'&&(n.attrs['aria-label']??n.textContent)===label);
const card='先对齐局面，再比较动作';
function mount(initial){
  let data=initial,allowWrite=true;
  const storage={getItem:()=>data,setItem:(_,v)=>{data=v;}};
  const write=(key,v)=>{if(!allowWrite)return false;storage.setItem(key,JSON.stringify(v));return true;};
  const e=(...args)=>new Node(...args);
  const flex=(className,...children)=>{const node=e('div',null,className);node.append(...children);return node;};
  const btn=(text,onclick)=>Object.assign(e('button',text),{onclick});
  const aria=(node,on)=>node.setAttribute('aria-pressed',String(on));
  const routes=[];
  const render=new Function('e','flex','btn','aria','localStorage','writeStudyProgress','page',block+'return renderLocalCoaching;')(
    e,flex,btn,aria,storage,write,(...route)=>routes.push(route));
  function renderPage(){const root=e('main');render(root);return root;}
  return {renderPage,routes,stored:()=>data,blockWrite:()=>{allowWrite=false;}};
}
test('read and favorite are independent after filtering away a card and remounting',()=>{
  const t=mount(),root=t.renderPage();
  expect(root.textContent).toContain('3 / 3');
  button(root,'收藏：'+card).onclick();
  button(root,'未读').onclick();
  const guide=lookup(root,n=>n.tag==='details');
  guide.open=true;
  button(root,'已读：'+card).onclick();
  expect(root.textContent).toContain('2 / 3');
  expect(button(root,'未读').focused).toBe(true);
  const reload=t.renderPage();
  button(reload,'已收藏').onclick();
  expect(button(reload,'已读：'+card).attrs['aria-pressed']).toBe('true');
  button(reload,'收藏：'+card).onclick();
  expect(reload.textContent).toContain('此筛选下暂无本地指引');
  expect(button(reload,'已收藏').focused).toBe(true);
  button(reload,'显示全部').onclick();
  expect(button(reload,'全部').focused).toBe(true);
  button(reload,'打开训练统计').onclick();
  expect(t.routes).toEqual([['practice','stats']]);
});
test('failed writes leave pressed state and storage unchanged',()=>{
  const t=mount('malformed'),root=t.renderPage();
  t.blockWrite();const favorite=button(root,'收藏：'+card);favorite.onclick();
  expect(favorite.attrs['aria-pressed']).toBe('false');
  expect(t.stored()).toBe('malformed');
  expect(root.textContent).toContain('原状态未更改');
});
test('search and category state survive a trip to the honest empty schedule',()=>{
  const t=mount(),root=t.renderPage();
  const finder=lookup(root,n=>n.attrs['aria-label']==='搜索本地指引');
  finder.value='CFR';finder.oninput();
  expect(root.textContent).toContain('1 / 3');
  button(root,'即将开展').onclick();
  expect(root.textContent).toContain('暂无本地排期');
  expect(lookup(root,n=>n.className==='study-coaching-toolbar').hidden).toBe(true);
  button(root,'本地指引').onclick();
  expect(root.textContent).toContain('1 / 3');
  finder.value='not available';finder.oninput();
  button(root,'显示全部').onclick();
  expect(root.textContent).toContain('3 / 3');
  expect(finder.value).toBe('');
});
