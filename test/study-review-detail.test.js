import {expect,test} from 'bun:test';

async function detail(study){
  const src=await Bun.file(new URL('../public/app.js',import.meta.url)).text();
  const code=src.slice(src.indexOf('function filterStudyCombos('),src.indexOf('function renderStudy()'))
    .replace(/const studyWideLayout=[\s\S]*?studyWideLayout\.addEventListener\('change',syncStudySidebar\);/,'');
  let focused=null;
  const e=(tag,text,cls)=>({
    tag, textContent:text, cls, children:[], style:{}, dataset:{}, attr:{},
    setAttribute(k,v){this.attr[k]=v;},
    append(...children){this.children.push(...children);},
    replaceChildren(...children){this.children=children;},
    focus(){focused=this;},
  });
  const flex=(cls,...children)=>Object.assign(e('div',null,cls),{children});
  const btn=(title,onclick)=>Object.assign(e('button',title),{onclick});
  const table=(headers,rows)=>({headers,rows,children:[]});
  let rerenders=0;
  const deps={study,renderStudy:()=>{rerenders++;},$:()=>null,$$:()=>[],e,flex,btn,table,aria:(x,v)=>x.setAttribute('aria-pressed',String(v)),safeCards:x=>x,cardRow:(x)=>x,
    actionColor:{},freqBar:()=>{},tone:x=>x,pct:x=>Number.isFinite(x)?(x*100)+'%':'—',bb:x=>Number.isFinite(x)?x+' BB':'—',classicComboActions:()=>{}};
  const render=new Function(...Object.keys(deps),code+';return {showDetail,studySuitHands,studySuitFrequency,studyActionHands};')(...Object.values(deps));
  return {render:render.showDetail,match:render.studySuitHands,frequency:render.studySuitFrequency,actionHands:render.studyActionHands,getFocus:()=>focused,rerenders:()=>rerenders};
}
const h=(hand,combo,equity,reach=1)=>({hand,combo,equity,reach,p:0.25,ev:[null,2]});
const cfg={pot:1.5,stack:100};
const node=hands=>({title:'BTN',actions:['弃牌','加注'],hands});

test('Study Filters updates the matching count and list without replacing the active searchbox',async()=>{
  const study={config:cfg,detail:'overview',subset:'filters',street:'preflop',search:''};
  const {render,getFocus}=await detail(study);
  const [overview]=render(node([h('AKs','AsKs',0.4),h('AA','AhAc',0.8)]));
  const contents=overview.children[3], [toolbar,,,count,results]=contents.children;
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

test('Study high/low suit selectors recalculate real combo frequencies and combine with text search',async()=>{
  const study={config:cfg,detail:'overview',subset:'filters',street:'preflop',search:'AKo',suits:{high:'',low:''}};
  const {render,match,frequency,rerenders}=await detail(study);
  const d=node([
    {...h('AKo','KhAs',0.4),p:0.8,reach:3},
    {...h('AKo','AsKh',0.4),p:0.2,reach:1},
    {...h('AKo','AhKs',0.4),p:0.1,reach:7},
    {...h('AA','AhAs',0.8),p:0.5,reach:2},
  ]);
  d.frequency=0.33;
  expect(frequency(d,study.suits)).toBe(0.33);
  const [overview]=render(d);
  const [high,low]=overview.children[3].children[1].children.map(n=>n.children[0]);
  high.value='s';high.onchange();
  low.value='h';low.onchange();
  expect(rerenders()).toBe(2);
  expect(match(d.hands,study.suits).map(h=>h.combo)).toEqual(['KhAs','AsKh','AhAs']);
  expect(frequency(d,study.suits)).toBeCloseTo(0.6,10);
  const filtered=render(d)[0].children[3].children;
  expect(filtered[3].textContent).toContain('2 / 2');
  filtered[1].children[2].onclick();
  expect(study.suits).toEqual({high:'',low:''});
  expect(study.search).toBe('AKo');
  expect(frequency(d,{high:'d',low:'d'})).toBeNull();
});

test('Study action picks apply true probability-weighted reach after suits, union and toggle independently',async()=>{
  const study={config:cfg,detail:'overview',subset:'filters',street:'preflop',search:'AKo',suits:{high:'s',low:'h'}};
  const {render,actionHands,rerenders}=await detail(study);
  const d=node([
    {...h('AKo','AsKh',0.4),p:0.8,reach:5},
    {...h('AA','AsAh',0.4),p:0,reach:2},
    {...h('AKo','AhKs',0.4),p:1,reach:7},
    {...h('AQo','AsQh',0.4),p:1,reach:1},
  ]);
  const controls=()=>render(d)[0].children[1].children[0].children;
  expect(controls().map(x=>x.attr['aria-label'])).toEqual(['筛选动作：弃牌','筛选动作：加注']);
  controls()[1].onclick();
  expect(rerenders()).toBe(1);
  expect(controls().map(x=>x.attr['aria-pressed'])).toEqual(['false','true']);
  expect(actionHands(d).map(x=>[x.combo,x.reach])).toEqual([['AsKh',4],['AsQh',1]]);
  expect(controls()[1].children[1].textContent).toBe('62.5%');
  const filtered=render(d)[0].children[3].children;
  expect(filtered[0].textContent).toContain('未重新求解');
  expect(filtered[4].textContent).toContain('1 / 1');
  controls()[0].onclick();
  expect(actionHands(d).map(x=>[x.combo,x.reach])).toEqual([['AsKh',5],['AsAh',2],['AsQh',1]]);
  controls()[1].onclick();
  expect(actionHands(d).map(x=>x.combo)).toEqual(['AsKh','AsAh']);
  expect(actionHands(d)[0].reach).toBeCloseTo(1,12);
  const clear=render(d)[0].children[1].children[2];
  expect(clear.textContent).toBe('清除动作筛选');
  clear.onclick();
  expect(controls().every(x=>x.attr['aria-pressed']==='false')).toBe(true);
  controls()[0].onclick();
  const other=node(d.hands);
  expect(actionHands(other).map(x=>x.reach)).toEqual([5,2,1]);
  expect(d.hands.map(x=>x.reach)).toEqual([5,2,7,1]);
  study.terminal='摊牌';
  expect(controls().every(x=>x.disabled)).toBe(true);
  expect(actionHands(d).map(x=>x.reach)).toEqual([5,2,1]);
});
