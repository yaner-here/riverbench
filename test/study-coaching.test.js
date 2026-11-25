import {expect,test} from 'bun:test';
const source=await Bun.file(new URL('../public/app.js',import.meta.url)).text();
const block=source.slice(source.indexOf("const coachingKey="),source.indexOf('function composedStudyReport()'));
class Node {
  constructor(tag,text='',className){this.tag=tag;this.text=text??'';this.className=className;this.attrs={};this.children=[];}
  set textContent(value){this.text=value;this.children=[];}
  get textContent(){return this.text+this.children.map(x=>x.textContent).join('');}
  append(...children){for(const child of children)child.parentElement=this;this.children.push(...children);}
  prepend(...children){for(const child of children)child.parentElement=this;this.children.unshift(...children);}
  replaceChildren(...children){this.children=[];this.append(...children);}
  remove(){if(this.parentElement)this.parentElement.children=this.parentElement.children.filter(child=>child!==this);}
  setAttribute(key,value){this.attrs[key]=value;}
  focus(){this.focused=true;}
}
function lookup(root,isMatch){return isMatch(root)?root:root.children.map(n=>lookup(n,isMatch)).find(Boolean);}
const button=(root,label)=>lookup(root,n=>n.tag==='button'&&(n.attrs['aria-label']??n.textContent)===label);
const card='先对齐局面，再比较动作';
function mount(initial,{modern=false}={}){
  let data=initial,allowWrite=true;
  const storage={getItem:()=>data,setItem:(_,v)=>{data=v;}};
  const write=(key,v)=>{if(!allowWrite)return false;storage.setItem(key,JSON.stringify(v));return true;};
  const e=(...args)=>new Node(...args);
  const flex=(className,...children)=>{const node=e('div',null,className);node.append(...children);return node;};
  const btn=(text,onclick)=>Object.assign(e('button',text),{onclick});
  const aria=(node,on)=>node.setAttribute('aria-pressed',String(on));
  const routes=[],navPaths=['/study/coaching'];
  const pageBody=source.slice(source.indexOf('function page(view,sub,'),source.indexOf("addEventListener('click',ev=>"));
  let root, render, page;
  const selectors={study:e('section'),practice:e('section'),analyze:e('section'),livePractice:e('section'),classicPractice:e('section'),
    practiceTools:e('div'),returnLiveButton:e('button'),liveHistoryButton:e('button')};
  const location={pathname:'/study/coaching',hash:'#study/coaching'};
  const history={pushState(_state,_title,route){navPaths.push(route);location.pathname=route;},
    replaceState(_state,_title,route){if(route.startsWith('#'))location.hash=route;else {navPaths[navPaths.length-1]=route;location.pathname=route;}},back(){navPaths.pop();location.pathname=navPaths.at(-1);
      page(...location.pathname.split('/').filter(Boolean),'popstate');}};
  const $=selector=>{
    const key=selector.slice(1);
    return selectors[key]??[root,selectors.study,selectors.practice,selectors.analyze]
      .filter(Boolean).map(n=>lookup(n,trueMatch=>trueMatch.id===key)).find(Boolean);
  };
  const win={dispatchEvent:()=>{}},doc={};
  const pageEnv={
    $,$$:()=>[],document:doc,window:win,history,location,CustomEvent:class {},
    captureAnalysisColumnScroll(){},analysisColumnScroll:{restore(){}},leaveAnalysisStatsGroup(){},
    isGuideGroup(){return false;},showGuide(){},stopOpeningSavedStudy(){},treeStudy:{cancelPending(){}},
    loadStudy(){},renderStudy(){},analysis:{},analysisRequests:{cancel:()=>false},analysisImport:{close(){}},
    practice:{open(){}},live:{hasSession:()=>false},renderAnalysis(){},modern,
    syncStudySection(restore){t.current=renderPage(restore);},
    viewTitles:{study:'Study',practice:'Practice',analyze:'Analyze'},composedStudyModes:new Set(),study:{mounted:true},
    didNavigate(...args){routes.push(args);},
  };
  ({render,page}=new Function('e','flex','btn','aria','localStorage','writeStudyProgress',...Object.keys(pageEnv),
    `let navEpoch=0,navApp=null,studyRoute='coaching';
${block}
${pageBody.replace("  navEpoch++;","  navEpoch++;didNavigate(view,sub,source);")}
return {render:renderLocalCoaching,page};`)(
    e,flex,btn,aria,storage,write,...Object.values(pageEnv)));
  function renderPage(restore){root=e('main');render(root,restore);return root;}
  const t={renderPage,routes,page,$,current:null,history,location,navPaths,
    stored:()=>data,replaceStored:value=>{data=value;},blockWrite:()=>{allowWrite=false;}};
  return t;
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
  expect(t.routes).toEqual([['practice','stats','coaching-open']]);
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

test.each([false,true])('direct return restores exact guide, source list and focus (modern=%s)',modern=>{
  const t=mount(undefined,{modern}),root=t.renderPage();
  const guideCard='分开看 CFR 与近似评分';
  button(root,'收藏：'+guideCard).onclick();
  button(root,'已收藏').onclick();
  const finder=lookup(root,n=>n.attrs['aria-label']==='搜索本地指引');
  finder.value=' CFR ';finder.oninput();
  lookup(root,n=>n.tag==='details').open=true;
  const action=button(root,'打开训练统计');
  action.onclick();
  expect(t.routes.at(-1)).toEqual(['practice','stats','coaching-open']);
  const back=t.$('#coachingReturn');
  expect(back.parentElement.parentElement===t.$('#practice')).toBe(true);
  expect(back.focused).toBe(true);
  back.onclick();
  expect(t.routes.at(-1)).toEqual(['study','coaching','coaching-return']);
  expect(t.$('#coachingReturn')).toBeUndefined();
  expect(t.current.textContent).toContain('1 / 3');
  expect(button(t.current,'已收藏').attrs['aria-pressed']).toBe('true');
  expect(lookup(t.current,n=>n.attrs['aria-label']==='搜索本地指引').value).toBe(' CFR ');
  expect(lookup(t.current,n=>n.tag==='details').open).toBe(true);
  expect(button(t.current,'打开训练统计').focused).toBe(true);
  if(modern)expect(t.location.pathname).toBe('/study/coaching');
});
test('a normal navigation away ends the workflow and subsequent visits do not reopen it',()=>{
  const t=mount(undefined,{modern:true}),root=t.renderPage();
  button(root,'打开策略研究').onclick();
  expect(t.$('#coachingReturn')).toBeDefined();
  t.page('practice','stats');
  expect(t.$('#coachingReturn')).toBeUndefined();
  t.page('study','coaching','popstate');
  expect(button(t.current,'打开策略研究').focused).toBeUndefined();
  t.page('study','study','popstate');
  expect(t.$('#coachingReturn')).toBeUndefined();
});

test('a cross-tab status change respects the latest saved filter result and focuses that filter',()=>{
  const t=mount(),root=t.renderPage();
  button(root,'收藏：'+card).onclick();
  button(root,'已收藏').onclick();
  button(root,'打开策略研究').onclick();
  t.replaceStored(JSON.stringify({study:{favorite:false,read:false}}));
  t.$('#coachingReturn').onclick();
  expect(t.current.textContent).toContain('此筛选下暂无本地指引');
  expect(button(t.current,'已收藏').focused).toBe(true);
});
