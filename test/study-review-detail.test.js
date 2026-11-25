import {expect,test} from 'bun:test';
import {cards,cardText,parseRange,score} from '../app/data/public/poker.js';
import {classicRangeExport,copyClassicRange} from '../app/actions/study/public/range-export.ts';
import {compareClassicComboEV,formatClassicDelta} from '../app/actions/study/public/compare-ev.ts';

async function detail(study){
  const src=await Bun.file(new URL('../app/actions/public/workbench.js',import.meta.url)).text();
  const code=src.slice(src.indexOf('function filterStudyCombos('),src.indexOf('function renderStudy()'))
    .replace(/const studyWideLayout=[\s\S]*?studyWideLayout\.addEventListener\('change',syncStudySidebar\);/,'');
  let focused=null;
  const e=(tag,text,cls)=>({
    tag, textContent:text, cls, children:[], style:{}, dataset:{}, attr:{},
    setAttribute(k,v){this.attr[k]=v;},
    append(...children){this.children.push(...children);},
    replaceChildren(...children){this.children=children;},
    focus(){focused=this;},
    select(){this.selected=true;},
  });
  const flex=(cls,...children)=>Object.assign(e('div',null,cls),{children});
  const btn=(title,onclick)=>Object.assign(e('button',title),{onclick});
  const table=(headers,rows)=>({headers,rows,children:[]});
  let rerenders=0;
  const deps={study,cards,cardText,score,classicRangeExport,copyClassicRange,renderStudy:()=>{rerenders++;},$:selector=>study.focusTarget?.[selector]??null,$$:()=>[],e,flex,btn,table,aria:(x,v)=>x.setAttribute('aria-pressed',String(v)),safeCards:x=>x,cardRow:(x)=>x,
    compareClassicComboEV,formatClassicDelta,actionColor:{},freqBar:()=>{},tone:x=>x,pct:x=>Number.isFinite(x)?(x*100)+'%':'—',bb:x=>Number.isFinite(x)?x+' BB':'—',classicComboActions:()=>{}};
  const render=new Function(...Object.keys(deps),code+';return {showDetail,studySuitHands,studySuitFrequency,studyActionHands,studyMadeBoard,studyMadeHands,studyImmediateDraw};')(...Object.values(deps));
  return {render:render.showDetail,match:render.studySuitHands,frequency:render.studySuitFrequency,actionHands:render.studyActionHands,madeBoard:render.studyMadeBoard,madeHands:render.studyMadeHands,draw:render.studyImmediateDraw,getFocus:()=>focused,rerenders:()=>rerenders};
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
  const tableRegion=render(d).find(x=>x.cls==='study-combo-table');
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

test('Study made-hand UI uses the active street and intersects suit and action probabilities',async()=>{
  // Kd would give AsKh two pair on the turn, but is not public on the flop.
  const study={config:{...cfg,board:'Ad 7c 2s Kd Qc'},detail:'overview',subset:'filters',street:'flop',search:'',suits:{high:'s',low:'h'}};
  const {render,actionHands,frequency,madeBoard,madeHands}=await detail(study);
  const d=node([
    {...h('AKo','AsKh',0.6),p:0.8,reach:5},
    {...h('A7o','As7h',0.6),p:0.6,reach:2},
    {...h('AKo','AcKh',0.6),p:0.4,reach:3},
    {...h('KQo','KsQh',0.2),p:0,reach:1},
    {...h('AQo','AdQh',null),p:1,reach:4}, // board collision
    {...h('AJo','AsJh',null),p:1,reach:0}, // not reached
  ]);
  const filterView=()=>render(d)[0].children[3].children;
  const category=()=>filterView().find(c=>c.cls==='study-made-filter');
  const actions=()=>render(d)[0].children[1].children[0].children;
  expect(category().children[0].children[0].attr['aria-label']).toBe('已成牌类别');
  let [select]=category().children[0].children;
  select.value='1';select.onchange();
  actions()[1].onclick();
  expect(actionHands(d).map(x=>[x.combo,x.reach])).toEqual([['AsKh',4]]);
  expect(actions()[1].children[1].textContent).toBe('80%');
  expect(filterView().find(c=>c.cls?.includes('study-combo-results-count')).textContent).toContain('1 / 1');

  study.street='turn';
  [select]=category().children[0].children;
  expect(actionHands(d)).toEqual([]);
  expect(frequency(d,study.suits,'1',madeBoard('turn',study.config.board))).toBe(0); // KsQh is a real passive pair.
  expect(actions()[1].children[1].textContent).toBe('0%');
  select.value='8';select.onchange();
  expect(frequency(d,study.suits,'8',madeBoard('turn',study.config.board))).toBeNull();
  expect(actions()[1].children[1].textContent).toBe('—');
  expect(actions()[1].disabled).toBe(false); // active filter stays removable
  select.value='2';select.onchange();
  expect(actionHands(d).map(x=>[x.combo,x.reach])).toEqual([['AsKh',4],['As7h',1.2]]);
  category().children[1].onclick();
  expect(study.madeHand).toBe('');
  expect(study.suits).toEqual({high:'s',low:'h'});
  expect(study.selectedActions.ids).toEqual([1]);

  expect(madeBoard('turn','Ad 7c 2s')).toBeNull();
  expect(madeBoard('river','Ad 7c 2s Kd Kd')).toBeNull();
  expect(madeHands(d.hands,'1',null)).toEqual([]);
  study.street='preflop';
  expect(category()).toBeUndefined();
});

test('Study combo table pages every matching combo and resets page after changing the selected class',async()=>{
  const study={config:cfg,detail:'table',street:'preflop',suits:{high:'',low:''}};
  const {render,getFocus}=await detail(study);
  const pairs=[];
  const d=node(Array.from({length:195},(_,i)=>h(i===194?'AA':'AKs',i===194?'AsAh':'combo'+i,i/195)));
  const [,region,paging]=render(d);
  const [prev,count,next]=paging.children;
  expect(prev.disabled).toBe(true);
  expect(count.textContent).toBe('第 1–30 个，共 195 个组合');
  pairs.push(...region.children[0].rows.map(row=>row[0]));
  next.onclick();
  expect(getFocus()).toBe(next);
  expect(count.textContent).toBe('第 31–60 个，共 195 个组合');
  pairs.push(...region.children[0].rows.map(row=>row[0]));
  while(!next.disabled){
    next.onclick();
    pairs.push(...region.children[0].rows.map(row=>row[0]));
  }
  expect(next.disabled).toBe(true);
  expect(getFocus()).toBe(prev);
  expect(count.textContent).toBe('第 181–195 个，共 195 个组合');
  expect(pairs).toEqual(d.hands.map(x=>x.combo));
  prev.onclick();
  expect(count.textContent).toBe('第 151–180 个，共 195 个组合');
  study.chosen='AA';
  const narrowed=render(d);
  expect(narrowed.some(x=>x.cls==='study-combo-pagination')).toBe(false);
  expect(narrowed.find(x=>x.cls==='study-combo-table').children[0].rows.map(row=>row[0])).toEqual(['AsAh']);
});

test('Study selected class table restores the chosen matrix cell even for an empty filtered class',async()=>{
  let focusCount=0;
  const study={config:cfg,tab:'strategy',detail:'table',street:'preflop',chosen:'AKs',
    focusTarget:{'#studyBody [data-study-hand="AKs"]':{focus(){focusCount++;}}}};
  const {render}=await detail(study);
  const result=render(node([h('AA','AhAc',.8)]));
  expect(result[1].textContent).toContain('没有到达组合');
  expect(result.at(-1).textContent).toBe('返回 AKs 牌型');
  result.at(-1).onclick();
  expect(focusCount).toBe(1);
  expect(study.chosen).toBe('AKs');
});

test('Compare EV uses the selected physical combo and labels proxy versus CFR without turning missing values into zero',async()=>{
  const hands=[
    {...h('AKs','AsKs',0.52,0.1),p:0.01,ev:[-1,2]},
    {...h('AKs','AdKd',0.19,0.99),p:0.99,ev:[null,0]},
    {...h('AQs','AsQs',0.8),ev:[0,12]},
  ];
  const study={config:cfg,detail:'table',street:'flop',chosen:'AKs',evCombo:''};
  const {render}=await detail(study);
  render(node(hands)).find(x=>x.attr?.['data-study-compare-entry']==='').onclick();
  expect(study.detail).toBe('compare');
  const [,view]=render(node(hands)), [,explain,label,result]=view.children, [chooser]=label.children;
  expect(explain.textContent).toContain('不是 GTO 求解结果');
  expect(chooser.children.map(x=>x.value)).toEqual(['','AsKs','AdKd']);
  expect(result.children[0].textContent).toContain('不把同类牌的均值');
  chooser.value='AsKs';chooser.onchange();
  expect(result.children[1].children.map(row=>row.children[1].textContent)).toEqual(['-1 BB','2 BB','+3.000 BB']);
  expect(study.evCombo).toBe('AsKs');
  chooser.value='AdKd';chooser.onchange();
  expect(result.children[1].children.map(row=>row.children[1].textContent)).toEqual(['—','0 BB','—']);
  expect(result.children[2].textContent).toContain('不能计算差值');
  study.street='river';
  expect(render(node(hands))[1].children[1].textContent).toContain('河牌 CFR');
  expect(render(node([hands[2]]))[1].children[2].textContent).toContain('没有到达组合');
  expect(study.evCombo).toBe('');
});

test('Classic Study Summary exports exact compatible node reach after action, not raw combo frequency',async()=>{
  const d={...node([
    {...h('AKo','KhAs',0.4,0.4),p:0.75},
    {...h('AKo','AcKd',0.4,0.1),p:0.25}, // blocked by the board
    {...h('AKo','AhKs',0.4,0),p:0.75}, // unreachable
    {...h('AKo','AdKs',0.4,0.2),p:null}, // unavailable action strategy
    {...h('AKo','AhKd',0.4,0.1),p:0}, // zero for selected action
    {...h('AA','AdAh',0.4,0.1),p:0.5}, // outside selection
  ]),reach:0.9};
  const study={config:{...cfg,board:'Ac Jd 8c 2h 3c'},result:{},detail:'overview',subset:'summary',street:'river',chosen:'AKo',search:'unused'};
  const {render}=await detail(study);
  const panel=()=>render(d)[0].children[3].children.find(x=>x.cls==='study-range-export');
  const output=p=>p.children.find(x=>x.tag==='textarea');
  expect(panel().children[0].textContent).toBe('导出范围');
  expect(output(panel()).value).toBe('AsKh:0.4, AhKd:0.1, AdKs:0.2');
  study.selectedActions={node:d,ids:[1]};
  const after=panel();
  expect(output(after).value).toBe('AsKh:0.3');
  expect(output(after).readOnly).toBe(true);
  expect(after.children.map(x=>x.textContent).join(' ')).toContain('不等于组合的动作频率');
  expect(parseRange(output(after).value,cards(study.config.board)).map(x=>x.w)).toEqual([0.3]);
  // Selecting both actions preserves the known positive pre-action mass, but never
  // invents strategy for the unavailable action row.
  study.selectedActions.ids=[0,1];
  expect(output(panel()).value).toBe('AsKh:0.4, AhKd:0.1');
  study.suits={high:'d'};
  expect(output(panel())).toBeUndefined();
  expect(panel().children[1].textContent).toContain('没有可导出的已知组合');
  study.terminal='摊牌';
  expect(output(panel())).toBeUndefined();
  expect(panel().children[1].textContent).toContain('行动线已结束');
});

test('Classic Study range clipboard rejection preserves selectable manual text',async()=>{
  const d={...node([h('AKs','AsKs',0.4,0.25)]),reach:0.25};
  const study={config:cfg,result:{},detail:'overview',subset:'summary',street:'preflop'};
  const {render,getFocus}=await detail(study);
  const panel=render(d)[0].children[3].children.find(x=>x.cls==='study-range-export');
  panel.isConnected=true;
  const [,,,output,button,status]=panel.children;
  const onClipboard=Object.getOwnPropertyDescriptor(globalThis.navigator,'clipboard');
  Object.defineProperty(globalThis.navigator,'clipboard',{configurable:true,value:{async writeText(){throw new Error('permission denied');}}});
  try{
    await button.onclick();
    expect(output.value).toBe('AsKs:0.25');
    expect(output.selected).toBe(true);
    expect(getFocus()).toBe(output);
    expect(status.textContent).toContain('无法直接写入剪贴板');
    expect(status.textContent).not.toContain('已复制');
  }finally{
    if(onClipboard)Object.defineProperty(globalThis.navigator,'clipboard',onClipboard);
    else delete globalThis.navigator.clipboard;
  }
  const copied=[];
  expect(await copyClassicRange(output.value,{async writeText(text){copied.push(text);}})).toBe(true);
  expect(copied).toEqual(['AsKs:0.25']);
  expect(await copyClassicRange(output.value)).toBe(false);
});

test('Study immediate draws exclude backdoors, already-made hands and a next card giving only a better public straight',async()=>{
  const {draw,madeHands}=await detail({});
  const matches=(board,hole,kind)=>draw(cards(board),cards(hole),kind);
  expect(matches('8h 9h 2c','JhTh','flush')).toBe(true);
  expect(matches('8h 9h 2c','JhTh','straight')).toBe(true);
  expect(matches('8h 9s 2c','JhTh','flush')).toBe(false); // Backdoor only.
  expect(matches('8h 9h 2h','JhTh','flush')).toBe(false); // Already a flush.
  expect(matches('8h 9h 2h 7h','JcTc','flush')).toBe(false); // Board-only flush.
  expect(matches('8h 9h 2c 7s','JhTh','straight')).toBe(false); // Already a straight.
  expect(matches('2c 4d 9s','Ah3h','straight')).toBe(true); // Wheel (gutshot).
  expect(matches('3c 4d 5s 6c','AhKh','straight')).toBe(false); // Wheel worse than the public 2–6.
  expect(matches('3c 4d 6s 7c','Ah8h','straight')).toBe(true); // 5 completes both, but hero has the higher straight.
  expect(matches('8h 9h 2c 7s 2s','AhKh','flush')).toBe(false); // No later community card.
  expect(madeHands([h('AKs','Ah9h',null),h('JTs','JhTh',null,0)],'',cards('8h 9h 2c'),'flush')).toEqual([]);
});

test('Study draw filters use one weighted denominator and intersect made hands, suits and actions',async()=>{
  const study={config:{...cfg,board:'8h 9h 2c'},detail:'overview',subset:'filters',street:'flop',search:'',
    focusTarget:{'#detailBody [data-study-draw]':{focus(){restored++;}}}};
  let restored=0;
  const {render,actionHands,frequency,madeBoard}=await detail(study);
  const d=node([
    {...h('JTs','JhTh',.5,3),p:.8},
    {...h('JTs','JsTs',.4,2),p:.6},
    {...h('AKs','AhKh',.3,1),p:.2},
    {...h('AKs','AsKs',.2,5),p:.9},
    {...h('A2s','Ah2h',.25,6),p:.5},
  ]);
  d.frequency=12/17;
  const panel=()=>render(d)[0], filters=()=>panel().children[3].children;
  const control=()=>filters().find(c=>c.cls?.includes('study-draw-filter'));
  const reach=()=>actionHands(d).map(x=>x.combo);
  const select=control().children[0].children[0];
  expect(select.attr['aria-label']).toBe('听牌类别');
  expect(select.children.map(o=>o.value)).toEqual(['','flush','straight']);
  select.value='flush';select.onchange();
  expect(reach()).toEqual(['JhTh','AhKh','Ah2h']);
  expect(frequency(d,{},'',madeBoard('flop',study.config.board),'flush')).toBeCloseTo(.56,12);
  const bets=panel().children[1].children[0].children[1];
  expect(parseFloat(bets.children[1].textContent)).toBeCloseTo(56,10);
  bets.onclick();
  const weights=actionHands(d).map(x=>x.reach);
  expect(weights).toHaveLength(3);
  [2.4,.2,3].forEach((weight,i)=>expect(weights[i]).toBeCloseTo(weight,12));
  study.madeHand='1';
  expect(reach()).toEqual(['Ah2h']);
  study.suits={high:'s',low:''};
  expect(reach()).toEqual([]);
  expect(frequency(d,study.suits,'1',madeBoard('flop',study.config.board),'flush')).toBeNull();
  control().children[1].onclick();
  expect(study.drawHand).toBe('');
  expect(study.madeHand).toBe('1');
  expect(study.selectedActions.ids).toEqual([1]);
  expect(restored).toBe(1);
  study.street='river';study.config.board='8h 9h 2c 7s 2s';
  expect(control()).toBeUndefined();
});
