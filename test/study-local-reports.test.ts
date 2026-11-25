import {expect,test} from 'bun:test';
import {classicStudyConfigChanges} from '../app/client/study/classic-config';
import {localReportGroups,localReportGroupsCsv,localReportRows,reportBoardTexture,localReportTextures,reportOrigin} from '../app/client/study/tree-study';

const snapshots=[
  {street:'flop',board:'As Kd 7c',pot:10,bet:2,locked:true,nodes:[{id:'r',frequency:0}]},
  {street:'flop',board:'As Qd 4c',pot:11,bet:4,nashConv:0,nodes:[{id:'r',frequency:1},{id:'other',frequency:.7}]},
  {street:'flop',board:'As Kd 7c',pot:10,bet:4,nodes:[{id:'r',frequency:.5}]},
  {street:'turn',board:'As Kd 7c 5d',pot:10,bet:6,nodes:[{id:'r',frequency:.2}]},
  {street:'flop',board:'As 2d 7h',pot:10,bet:6,nodes:[{id:'other',frequency:.9}]},
  {street:'flop',board:'As 8d 2h',pot:10,bet:6,nodes:[{id:'r',frequency:null}]},
];
test('local Report filters and equal-weight mean share the exact scoped result',()=>{
  const all=localReportRows(snapshots,'flop','r');
  expect(all.count).toBe(3);
  expect(all.sizes).toEqual([2,4]);
  expect(all.rows.map(r=>r.frequency)).toEqual([.5,1,0]);
  expect(all.mean).toBe(.5);
  const filtered=localReportRows(snapshots,'flop','r',{board:'  AS   kd ',bet:2});
  expect(filtered.count).toBe(3);
  expect(filtered.sizes).toEqual([2,4]);
  expect(filtered.rows).toEqual([{board:'As Kd 7c',pot:10,bet:2,locked:true,nashConv:null,frequency:0,origin:null}]);
  expect(filtered.mean).toBe(0);
  expect(localReportRows(snapshots,'flop','r',{board:'2h'}).mean).toBeNull();
  expect(localReportRows(snapshots,'river','r')).toEqual({count:0,sizes:[],rows:[],mean:null});
  expect(localReportRows(snapshots,'flop','other').rows.map(r=>r.frequency)).toEqual([.9,.7]);
});


const exact={street:'river',board:'As Kd 7c Td 2s',stack:50,pot:11,bet:7,iterations:160,
  position:'CO',oop:'JJ,77:0.2',ip:'AQs',lock:{node:'oop',freq:.65}};
const source={street:exact.street,board:exact.board,pot:11,bet:7,locked:true,
  mode:'custom',key:JSON.stringify(exact),nodes:[{id:'ipAfterCheck',frequency:.35}]};

test('report reopens the exact original settings and node without inferring them from board or bet',()=>{
  const old={...source,mode:undefined};
  const other={...source,key:JSON.stringify({...exact,stack:101,ip:'TT'})};
  const {rows,mean}=localReportRows([source,old,other],'river','ipAfterCheck',{board:'as kd'});
  expect(rows.map(x=>x.origin?.cfg.stack??null)).toEqual([101,null,50]);
  expect(rows[2].origin).toEqual({mode:'custom',nodeId:'ipAfterCheck',cfg:exact,key:source.key});
  expect(mean).toBeCloseTo(.35);
  expect(reportOrigin({...source,mode:'cash'},'oop')).toBeNull();
  expect(reportOrigin({...source,board:'As Kd 7c Td 3s'},'oop')).toBeNull();
  expect(reportOrigin({...source,key:JSON.stringify({...exact,board:'As As 7c Td 2s'}),board:'As As 7c Td 2s'},'oop')).toBeNull();
  expect(reportOrigin({...source,locked:false},'oop')).toBeNull();
  expect(reportOrigin(source,'terminal')).toBeNull();
});

test('report row click uses the archived configuration, restores focus and refuses stale completions',async()=>{
  const js=await Bun.file(new URL('../public/app.js',import.meta.url)).text();
  const helper=js.slice(js.indexOf('function applyArchivedStudy('),js.indexOf('function reportPane('));
  const setup=new Function('classicStudyConfigChanges','applied',`
    let navEpoch=5,run=10,studyRoute='reports',reopenSequence=0,reopeningButton=null,savedStudyRevision=0;
    const study={mode:'custom',config:applied,busy:false};let draft={...applied};const config=()=>draft;
    const defaults={board:'4h 5s 6d 7c 8h',lockFreq:39};
    const fields=['board','pot','stack','bet','iterations','position','oop','ip','lock','lockFreq'];
    const solver={elements:Object.fromEntries(fields.map(k=>[k,{value:null}]))};
    const deferred=[],calls=[],focus=[],shownModes=[];
    const cache=new Map();
    const page=(view,sub)=>{navEpoch++;studyRoute=sub;calls.push([view,sub]);};
    const syncStudySection=()=>shownModes.push(study.mode);
    const loadStudy=async result=>{run++;calls.push(result);};
    const api=(path,cfg)=>new Promise(resolve=>deferred.push({path,cfg,resolve}));
    const preset={};
    const $=s=>s==='#preset'?preset:{focus:()=>focus.push(s)};
    ${helper}
    return {reopenReport, deferred,calls,focus,shownModes,study,solver,preset,navigate:()=>navEpoch++,
      edit:pot=>{draft={...applied,pot};savedStudyRevision++;}};
  `);
  const mount=()=>setup(classicStudyConfigChanges,exact);
  const makeButton=()=>({isConnected:true,setAttribute(){},removeAttribute(){},focus(){}});
  const o=mount();
  const old=o.reopenReport(reportOrigin(source,'ipAfterCheck'),makeButton(),{});
  const newCfg={...exact,stack:99};
  const next=o.reopenReport(reportOrigin({...source,key:JSON.stringify(newCfg)},'oop'),makeButton(),{});
  expect(o.deferred[1].path).toBe('solve');
  expect(o.deferred[1].cfg).toEqual(newCfg);
  o.deferred[0].resolve({nodes:[{id:'ipAfterCheck'}]});await old;
  expect(o.calls).toEqual([]);
  const solution={nodes:[{id:'oop'}]};
  o.deferred[1].resolve(solution);await next;
  expect(o.study).toMatchObject({mode:'custom',street:'river',nodeId:'oop',tab:'strategy'});
  expect(o.solver.elements.stack.value).toBe(99);
  expect(o.solver.elements.lockFreq.value).toBe(65);
  expect(o.calls).toEqual([['study','study'],solution]);
  expect(o.focus).toEqual(['#actionRail [aria-pressed="true"]']);
  expect(o.shownModes).toEqual(['custom']);
  const cancelled=mount(),wait=cancelled.reopenReport(reportOrigin(source,'ipAfterCheck'),makeButton(),{});
  cancelled.navigate();
  cancelled.deferred[0].resolve({nodes:[{id:'ipAfterCheck'}]});await wait;
  expect(cancelled.calls).toEqual([]);

  const blocked=mount(), notice={textContent:''}, row=reportOrigin(source,'ipAfterCheck');
  blocked.edit(24);
  await blocked.reopenReport(row,makeButton(),notice);
  expect(notice.textContent).toContain('未应用的自定义参数（底池）');
  expect(blocked.deferred).toEqual([]);
  expect(blocked.study.config).toBe(exact);
  expect(blocked.calls).toEqual([]);
  blocked.edit(exact.pot);
  blocked.study.busy=true;
  await blocked.reopenReport(row,makeButton(),notice);
  expect(notice.textContent).toContain('正在计算');
  expect(blocked.deferred).toEqual([]);
  blocked.study.busy=false;
  const inFlight=blocked.reopenReport(row,makeButton(),notice);
  blocked.edit(30);
  blocked.deferred[0].resolve({nodes:[{id:'ipAfterCheck'}]});await inFlight;
  expect(notice.textContent).toContain('本次恢复已取消');
  expect(blocked.calls).toEqual([]);
  blocked.edit(exact.pot);
  const retried=blocked.reopenReport(row,makeButton(),notice);
  const retryResult={nodes:[{id:'ipAfterCheck'}]};
  blocked.deferred[1].resolve(retryResult);await retried;
  expect(blocked.calls).toEqual([['study','study'],retryResult]);
});


test('groups only the active cohort, separates unverified lock state, and counts board paths without double-counting flop permutations',()=>{
  const make=(cfg:typeof exact,frequency:number)=>({...source,board:cfg.board,pot:cfg.pot,bet:cfg.bet,key:JSON.stringify(cfg),nodes:[{id:'ipAfterCheck',frequency}]});
  const duplicateBoard=make({...exact,board:'7c As Kd Td 2s',stack:60},0);
  const alternatePath=make({...exact,board:'As Kd 7c 2s Td'},1);
  const otherPot=make({...exact,pot:22},.9);
  const unlocked={...make(exact,.7),locked:false,key:JSON.stringify({...exact,lock:null})};
  const legacy={...make(exact,.2),mode:undefined,locked:false};
  const invalid=make({...exact,board:'As As Kd Td 2s'},.8);
  const records=[source,duplicateBoard,alternatePath,otherPot,unlocked,legacy,invalid];
  const {rows}=localReportRows(records,'river','ipAfterCheck');
  const groups=localReportGroups(rows,'river');
  expect(groups).toEqual([
    {pot:11,bet:7,configuration:'locked',count:3,boardCount:2,mean:(1+.35)/3},
    {pot:11,bet:7,configuration:'unlocked',count:1,boardCount:1,mean:.7},
    {pot:11,bet:7,configuration:'unverified',count:2,boardCount:1,mean:.5},
    {pot:22,bet:7,configuration:'locked',count:1,boardCount:1,mean:.9},
  ]);
  for(const g of groups){
    const detail=localReportRows(records,'river','ipAfterCheck',g);
    expect(detail.rows.length).toBe(g.count);
    expect(detail.mean).toBe(g.mean);
  }
  const constrained=localReportRows(records,'river','ipAfterCheck',{...groups[0],board:'as kd 7c 2s td'});
  expect(constrained.rows.map(r=>r.frequency)).toEqual([1]);
  expect(localReportGroups(constrained.rows,'river')[0]?.boardCount).toBe(1);
});

test('texture recognizes exact observed rank and suit counts, not future or duplicate cards',()=>{
  expect(reportBoardTexture('As Kd 7c','flop')?.key).toBe('unpaired-3');
  expect(reportBoardTexture(' Kd  As   Ad ','flop')).toEqual({key:'paired-2',label:'有公共牌同点数 · 2 种花色'});
  expect(reportBoardTexture('Ah Kh Qh','flop')?.key).toBe('unpaired-1');
  expect(reportBoardTexture('As Kd 7c 5h','turn')?.key).toBe('unpaired-4');
  expect(reportBoardTexture('As Ad Ac 5h','turn')?.key).toBe('paired-4');
  expect(reportBoardTexture('As As 7c','flop')).toBeNull();
  expect(reportBoardTexture('As Kd 7c 5d','flop')).toBeNull();
  expect(reportBoardTexture('As Kd 7c 5d 3h','river')).toBeNull();
});

test('texture partitions filtered sampled records, preserves genuine zero frequency and intersects other filters',()=>{
  const data=[...snapshots,
    {street:'flop',board:'As Ad 7c',pot:10,bet:4,nodes:[{id:'r',frequency:.8}]},
    {street:'flop',board:'As As 7c',pot:10,bet:4,nodes:[{id:'r',frequency:.9}]}];
  const {rows}=localReportRows(data,'flop','r',{board:'As',bet:4,pot:10});
  expect(localReportTextures(rows,'flop')).toEqual({unclassified:1,groups:[
    {key:'paired-3',label:'有公共牌同点数 · 3 种花色',count:1,mean:.8},
    {key:'unpaired-3',label:'无公共牌同点数 · 3 种花色',count:1,mean:.5},
  ]});
  const matching=localReportRows(data,'flop','r',{board:'As',bet:2,texture:'unpaired-3'});
  expect(matching.count).toBe(5);
  expect(matching.rows.map(x=>x.board)).toEqual(['As Kd 7c']);
  expect(matching.mean).toBe(0);
  expect(localReportRows(data,'flop','r',{board:'Qs',bet:2,texture:'unpaired-3'}).mean).toBeNull();
});

test('group export uses exact filtered denominators and fixed column identities',()=>{
  const {rows,count}=localReportRows(snapshots,'flop','r',{board:'AS KD',bet:2});
  const csv=localReportGroupsCsv(localReportGroups(rows,'flop'),'flop','oop',rows.length,count);
  expect(csv.split('\r\n')).toEqual([
    'street,node_id,starting_pot_bb,bet_size_bb,configuration,group_records,distinct_board_paths,matched_records,node_records,mean_secondary_action_frequency_ratio',
    'flop,oop,10,2,unverified,1,1,1,3,0',
    '',
  ]);
  expect(csv).not.toContain('As Kd 7c');
  const entered=localReportRows([{street:'preflop',board:'',pot:1.5,bet:2.5,nodes:[{id:'oop',frequency:.375}]}],'preflop','oop');
  expect(localReportGroupsCsv(localReportGroups(entered.rows,'preflop'),'preflop','oop',1,1))
    .toEndWith('preflop,oop,1.5,2.5,unverified,1,,1,1,0.375\r\n');
  expect(localReportGroupsCsv(localReportGroups(rows,'flop'),'=cmd','+cmd',rows.length,count))
    .toEndWith(',,10,2,unverified,1,1,1,3,0\r\n');
});

test('group report exports only the displayed cohort and clears stale downloads',async()=>{
  const js=await Bun.file(new URL('../public/app.js',import.meta.url)).text();
  const helper=js.slice(js.indexOf('function reportPane('),js.indexOf('function breakdown('));
  const setup=new Function('localReportRows','localReportGroups','localReportGroupsCsv','stored',`
    const study={street:'flop'},streetLabel={flop:'翻牌'};
    const reportConfigLabels={unverified:'原配置未核实'};
    const reportFilters={display:'table',board:'',bet:null,configuration:null,texture:null,pot:null};
    const e=(type,text=null)=>({type,text,value:'',children:[],setAttribute(){},focus(){},
      append(...items){this.children.push(...items)},replaceChildren(...items){this.children=items}, remove(){},
      click(){if(type==='a')downloads.push(this.download)}});
    const flex=(cls,...children)=>Object.assign(e('div'),{children});
    const btn=(label,callback)=>Object.assign(e('button',label),{click:callback});
    const aria=()=>{},table=()=>e('table'),pct=()=>'',bb=()=>'',returnToClassicStudy=()=>{};
    const blobs=[],downloads=[];
    const URL={createObjectURL(blob){blobs.push(blob);return 'blob:csv'},revokeObjectURL(){}};
    const document={body:e('body')},setTimeout=()=>{};
    ${helper}
    const view=reportPane({id:'r',title:'测试',actions:['过牌','下注']});
    const flat=(root)=>[root,...root.children.flatMap(flat)];
    const btnText=text=>flat(view).find(x=>x.type==='button'&&x.text===text);
    return {btnText,search:flat(view).find(x=>x.type==='search'),blobs,downloads};
  `);
  const ui=setup(localReportRows,localReportGroups,localReportGroupsCsv,snapshots);
  const download=ui.btnText('导出当前分组 CSV');
  expect(download.hidden).toBe(true);
  ui.btnText('分组').click();
  expect(download.disabled).toBe(false);
  ui.search.value='As Qd';ui.search.oninput();
  download.click();
  expect(ui.downloads).toEqual(['river-workbench-study-groups.csv']);
  expect(await ui.blobs[0].text()).toEndWith('flop,,11,4,unverified,1,1,1,3,1\r\n');
  ui.search.value='nonexistent';ui.search.oninput();
  expect(download.disabled).toBe(true);
  download.click();
  ui.btnText('表格').click();
  expect(download.hidden).toBe(true);
  download.click();
  expect(ui.downloads).toHaveLength(1);
});
