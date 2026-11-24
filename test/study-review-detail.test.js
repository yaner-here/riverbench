import {expect,test} from 'bun:test';

async function detail(study){
  const src=await Bun.file(new URL('../public/app.js',import.meta.url)).text();
  const code=src.slice(src.indexOf('function filterStudyCombos('),src.indexOf('function renderStudy()'))
    .replace(/const studyWideLayout=[\s\S]*?studyWideLayout\.addEventListener\('change',syncStudySidebar\);/,'');
  let focused=null;
  const e=(tag,text,cls)=>({
    tag, textContent:text, cls, children:[], style:{}, dataset:{}, attr:{},
    setAttribute(k,v){this.attr[k]=v;},
    replaceChildren(...children){this.children=children;},
    focus(){focused=this;},
  });
  const flex=(cls,...children)=>Object.assign(e('div',null,cls),{children});
  const btn=(title,onclick)=>Object.assign(e('button',title),{onclick});
  const table=(headers,rows)=>({headers,rows,children:[]});
  const deps={study,e,flex,btn,table,aria:()=>{},safeCards:x=>x,cardRow:(x)=>x,
    actionColor:{},freqBar:()=>{},tone:()=>{},pct:x=>Number.isFinite(x)?(x*100)+'%':'—',bb:x=>Number.isFinite(x)?x+' BB':'—',classicComboActions:()=>{}};
  const render=new Function(...Object.keys(deps),code+';return showDetail;')(...Object.values(deps));
  return {render,getFocus:()=>focused};
}
const h=(hand,combo,equity,reach=1)=>({hand,combo,equity,reach,p:0.25,ev:[null,2]});
const cfg={pot:1.5,stack:100};
const node=hands=>({title:'BTN',actions:['弃牌','加注'],hands});

test('Study Filters updates the matching count and list without replacing the active searchbox',async()=>{
  const study={config:cfg,detail:'overview',subset:'filters',street:'preflop',search:''};
  const {render,getFocus}=await detail(study);
  const [overview]=render(node([h('AKs','AsKs',0.4),h('AA','AhAc',0.8)]));
  const contents=overview.children[3], [toolbar,count,results]=contents.children;
  const [search,clear]=toolbar.children;
  search.focus(); search.value=' AKS '; search.selectionStart=2; search.oninput();
  expect(count.textContent).toContain('1 / 1');
  expect(results.children[0].children).toHaveLength(1);
  expect(getFocus()).toBe(search);
  expect(search.selectionStart).toBe(2);
  expect(study.search).toBe(' AKS ');
  search.value='not-a-combo';search.oninput();
  expect(count.textContent).toBe('0 个匹配组合。');
  expect(results.children[0].textContent).toContain('没有到达组合');
  clear.onclick();
  expect(count.textContent).toContain('2 / 2');
  expect(study.search).toBe('');
  expect(clear.disabled).toBe(true);
  expect(getFocus()).toBe(search);
});

test('Study Table and Equity distinguish selected empty sets from unavailable metrics alongside real zero equity',async()=>{
  const study={config:cfg,detail:'table',street:'preflop',chosen:'AKs'};
  const {render}=await detail(study);
  const d=node([h('AKs','AsKs',0),h('AA','AhAc',null)]);
  const [,tableRegion]=render(d);
  expect(tableRegion.tabIndex).toBe(0);
  expect(tableRegion.attr['aria-label']).toContain('滚动');
  expect(tableRegion.children[0].rows).toEqual([['AsKs','75%','25%','—','2 BB','0%']]);
  study.chosen='AKo';
  expect(render(d)[1].textContent).toContain('没有到达组合');
  study.detail='equity';study.chosen='AA';
  expect(render(d)[1].textContent).toContain('没有可用的摊牌权益数据');
  study.chosen='AKs';
  const [,chart]=render(d);
  const bins=chart.children[1].children;
  expect(bins[0].children.at(-1).textContent).toBe('100%');
  expect(bins[1].children.at(-1).textContent).toBe('0%');
});
