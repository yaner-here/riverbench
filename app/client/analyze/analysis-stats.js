export const analysisActionLineFields=Object.freeze({
  analysisPreflopLine:'preflop',analysisFlopLine:'flop',analysisTurnLine:'turn',analysisRiverLine:'river',
});
const lineStreets=Object.entries(analysisActionLineFields);
const streetLabels={preflop:'翻前',flop:'翻牌',turn:'转牌',river:'河牌'};
const actionLabels=Object.freeze({check:'过牌',bet:'下注',call:'跟注',fold:'弃牌',raise:'加注'});
const isHeroDecision=type=>Object.hasOwn(actionLabels,type);
const cleanActionLine=value=>value.length<=240&&value.split('.').every(isHeroDecision)?value:'';
export const formatAnalysisActionLine=value=>value.split('.').map(type=>actionLabels[type]).join(' → ');

function recordedHeroActionLines(hand){
  const lines={preflop:[],flop:[],turn:[],river:[]};
  if(hand.hero&&Array.isArray(hand.actions)){
    for(const event of hand.actions){
      if(event?.player===hand.hero&&Object.hasOwn(lines,event.street)&&isHeroDecision(event.type))
        lines[event.street].push(event.type);
    }
  }
  return lines;
}

export function analysisActionLineChoices(hands){
  const byStreet=new Map(lineStreets.map(([,street])=>[street,new Map()]));
  for(const hand of hands){
    const lines=recordedHeroActionLines(hand);
    for(const [,street] of lineStreets){
      const key=cleanActionLine(lines[street].join('.'));
      const counts=byStreet.get(street);
      if(key)counts.set(key,(counts.get(key)??0)+1);
    }
  }
  return Object.fromEntries([...byStreet].map(([street,lines])=>[street,
    [...lines].sort(([a,n],[b,m])=>m-n||a.localeCompare(b))]));
}

export function renderAnalysisActionLineOptions(select,choices=[],value=''){
  const option=(key,label)=>{
    const o=document.createElement('option');
    o.value=key;o.textContent=label;
    return o;
  };
  const selected=cleanActionLine(value);
  const items=choices.map(([key,count])=>option(key,formatAnalysisActionLine(key)+'（'+count+' 手）'));
  // A saved/shared filter may legitimately have no match after a different batch.
  if(selected&&!choices.some(([key])=>key===selected))
    items.unshift(option(selected,formatAnalysisActionLine(selected)+'（本批无记录）'));
  select.replaceChildren(option('','不限制'),...items);
  select.value=selected;
}

export const analysisFilterDefaults=Object.freeze({
  analysisStatus:'all',analysisPosition:'all',analysisMin:'',analysisSearch:'',
  analysisAction:'all',analysisPotType:'all',analysisCards:'',analysisResult:'all',
  analysisPreflopLine:'',analysisFlopLine:'',analysisTurnLine:'',analysisRiverLine:'',
});

const choices={
  analysisStatus:['all','graded','unsupported','ungraded'], analysisPosition:['all','IP','OOP'],
  analysisAction:['all','check','bet','call','fold','raise'],
  analysisPotType:['all','SRP','3-bet pot','4-bet pot','Limped pot'], analysisResult:['all','win','loss','zero','unknown'],
};
const key='rw-v1-analysis-stats-filters', maxProfiles=30;
const cleanName=value=>typeof value==='string'?value.trim().slice(0,64):'';

function cleanFilters(input){
  const safe={...analysisFilterDefaults};
  for(const [field,fallback] of Object.entries(safe)){
    const value=input?.[field];
    if(typeof value!=='string')continue;
    if(choices[field])safe[field]=choices[field].includes(value)?value:fallback;
    else if(Object.hasOwn(analysisActionLineFields,field))safe[field]=cleanActionLine(value);
    else if(field==='analysisMin')safe[field]=value.trim()&&Number.isFinite(Number(value))&&Number(value)>=0?String(Number(value)):'';
    else safe[field]=value.trim().slice(0,120);
  }
  return safe;
}

// Only generic conditions may leave the tab. Free-text identifiers and
// hole-card values are never included, even when a saved preset contains them.
const sharedKeys=Object.freeze({
  status:'analysisStatus', position:'analysisPosition', minLoss:'analysisMin',
  riverAction:'analysisAction', pot:'analysisPotType', result:'analysisResult',
  preflopLine:'analysisPreflopLine',flopLine:'analysisFlopLine',turnLine:'analysisTurnLine',riverLine:'analysisRiverLine',
});
export function sharedAnalysisFilters(input){
  const values=cleanFilters(input);
  const params=new URLSearchParams([['filters','1']]);
  for(const [name,field] of Object.entries(sharedKeys)){
    if(values[field]!==analysisFilterDefaults[field])params.set(name,values[field]);
  }
  return params;
}

export function readSharedAnalysisFilters(search){
  const params=new URLSearchParams(search);
  if(params.get('filters')!=='1')return null;
  return cleanFilters(Object.fromEntries(Object.entries(sharedKeys)
    .map(([name,field])=>[field,params.get(name)])));
}

const filterNames={
  analysisStatus:'评估状态',analysisPosition:'位置',analysisMin:'最低模型损失',analysisSearch:'牌号',
  analysisAction:'英雄河牌',analysisPotType:'底池类型',analysisCards:'底牌',analysisResult:'实际盈亏',
};
const filterValues={
  analysisStatus:{graded:'已评分',unsupported:'不支持评分',ungraded:'未求解'},
  analysisAction:actionLabels,
  analysisResult:{win:'盈利',loss:'亏损',zero:'持平',unknown:'结算未知'},
};

// Use exactly the same defaults and normalization as list, replay and export.
export function describeAnalysisFilters(input){
  const values=cleanFilters(input);
  return Object.entries(values).flatMap(([field,value])=>{
    if(value===analysisFilterDefaults[field]||(field==='analysisSearch'&&value==='#'))return [];
    if(Object.hasOwn(analysisActionLineFields,field))
      return [{field,label:streetLabels[analysisActionLineFields[field]]+'英雄行动线：'+formatAnalysisActionLine(value)}];
    const display=field==='analysisMin'?value+' BB':filterValues[field]?.[value]??value;
    return [{field,label:filterNames[field]+'：'+display}];
  });
}

export const handSortKeys=Object.freeze(['recordedAt','finalPotBB','resultBB','loss']);
const handDensities=Object.freeze(['S','M','L']);
const handDensityKey='rw-v1-analysis-hands-density';

export function nextAnalysisHandSort(sort,key){
  if(!handSortKeys.includes(key))return sort;
  return {key,direction:sort?.key===key&&sort.direction==='descending'?'ascending':'descending'};
}

export function formatAnalysisHandTime(value){
  if(!value?.date)return '—';
  return [value.date,value.time,value.zone].filter(Boolean).join(' ');
}

// Compare the clock as recorded on the header, not UTC instants. For the same
// day, records without a time stay after precise times in either direction.
function compareRecordedTimes(l,r,sign){
  if(!l?.date||!r?.date)return l?.date?-1:r?.date?1:0;
  if(l.date!==r.date)return sign*(l.date<r.date?-1:1);
  if(!l.time||!r.time)return l.time?-1:r.time?1:0;
  return l.time===r.time?0:sign*(l.time<r.time?-1:1);
}

// A missing measurement isn't a zero. Keep missing values after all finite
// values in both directions, and preserve input order for ties.
export function sortAnalysisHands(hands,sort){
  if(!handSortKeys.includes(sort?.key))return hands;
  const sign=sort.direction==='ascending'?1:-1;
  return [...hands].sort((a,b)=>{
    if(sort.key==='recordedAt')return compareRecordedTimes(a.recordedAt,b.recordedAt,sign);
    const l=a.analysis?.[sort.key],r=b.analysis?.[sort.key];
    const lf=Number.isFinite(l),rf=Number.isFinite(r);
    if(lf!==rf)return lf?-1:1;
    return lf?sign*(l-r):0;
  });
}

export function createAnalysisHandsDensity(storage){
  let current='M';
  try{
    const value=storage().getItem(handDensityKey);
    if(handDensities.includes(value))current=value;
  }catch{}
  return {
    get:()=>current,
    set:value=>{
      if(!handDensities.includes(value))return current;
      current=value;
      try{storage().setItem(handDensityKey,current);}catch{}
      return current;
    },
  };
}

export const analysisHandColumns=Object.freeze({
  hand:'牌号',position:'位置',recordedAt:'记录日期',board:'公共牌',potType:'底池类型',
  preflop:'翻前',flop:'翻牌',turn:'转牌',river:'河牌',
  finalPotBB:'底池 BB',resultBB:'盈亏 BB',loss:'模型损失',status:'状态',
});
const columnKeys=Object.keys(analysisHandColumns);
const columnsKey='rw-v1-analysis-hands-columns';

function normalizeHandColumns(value){
  const hidden=columnKeys.filter(key=>key!=='hand'&&Array.isArray(value?.hidden)&&value.hidden.includes(key));
  const allowed=key=>Object.hasOwn(analysisHandColumns,key)&&!hidden.includes(key);
  const left=allowed(value?.left)?value.left:null;
  const right=allowed(value?.right)&&value.right!==left?value.right:null;
  const order=Array.isArray(value?.order)?[...new Set(value.order.filter(key=>columnKeys.includes(key)))]:[];
  for(const key of columnKeys)if(!order.includes(key))order.push(key);
  return {hidden,left,right,order};
}

export function createAnalysisHandColumns(storage){
  let current=normalizeHandColumns();
  try{current=normalizeHandColumns(JSON.parse(storage().getItem(columnsKey)));}catch{}
  const set=value=>{
    current=normalizeHandColumns(value);
    try{storage().setItem(columnsKey,JSON.stringify(current));}catch{}
  };
  const center=()=>current.order.filter(key=>key!==current.left&&key!==current.right&&!current.hidden.includes(key));
  return {
    columns:()=>[current.left,...center(),current.right].filter(Boolean),
    move:(key,delta)=>{
      if(delta!==-1&&delta!==1)return;
      const visible=center(), source=visible.indexOf(key);
      if(source<0||!visible[source+delta])return;
      const order=[...current.order],a=order.indexOf(key),b=order.indexOf(visible[source+delta]);
      [order[a],order[b]]=[order[b],order[a]];
      set({...current,order});
    },
    canMove:(key,delta)=>{
      const visible=center(), source=visible.indexOf(key);
      return source>=0&&(delta===-1||delta===1)&&!!visible[source+delta];
    },
    visible:key=>Object.hasOwn(analysisHandColumns,key)&&!current.hidden.includes(key),
    side:key=>key&&key===current.left?'left':key&&key===current.right?'right':null,
    show:(key,visible)=>{
      if(!Object.hasOwn(analysisHandColumns,key)||key==='hand'||typeof visible!=='boolean')return;
      set({...current,hidden:visible?current.hidden.filter(x=>x!==key):[...current.hidden,key]});
    },
    pin:(key,side)=>{
      if(!Object.hasOwn(analysisHandColumns,key)||current.hidden.includes(key)||!([null,'left','right'].includes(side)))return;
      set({...current,
        left:side==='left'?key:current.left===key?null:current.left,
        right:side==='right'?key:current.right===key?null:current.right});
    },
    reset:()=>set(undefined),
  };
}


export function analysisHandsAvailability(imported,matched,onlyMarked){
  if(imported===0)return 'empty-import';
  if(matched>0)return 'populated';
  return onlyMarked?'empty-review':'empty-filter';
}

export function createAnalysisStats(storage){
  let profiles=new Map(), activeName='';
  try{
    const stored=JSON.parse(storage().getItem(key));
    if(Array.isArray(stored?.profiles))for(const item of stored.profiles.slice(0,maxProfiles)){
      const name=cleanName(item?.name);
      if(name)profiles.set(name,cleanFilters(item.filters));
    }
    if(profiles.has(stored?.activeName))activeName=stored.activeName;
  }catch{}
  function write(next,name){
    storage().setItem(key,JSON.stringify({
      activeName:name, profiles:[...next].map(([name,filters])=>({name,filters})),
    }));
    profiles=next;activeName=name;
  }
  return {
    names:()=>[...profiles.keys()],
    activeName:()=>activeName,
    active:()=>profiles.has(activeName)?{...profiles.get(activeName)}:null,
    save(raw,filters){
      const name=cleanName(raw);
      if(!name)throw Error('请输入筛选名称。');
      if(!profiles.has(name)&&profiles.size>=maxProfiles)throw Error('最多可保存 30 组筛选。');
      const next=new Map(profiles).set(name,cleanFilters(filters));
      write(next,name);return name;
    },
    apply(name){
      if(!profiles.has(name))throw Error('请先选择已保存的筛选。');
      write(profiles,name);
      return {...profiles.get(name)};
    },
    rename(from,raw){
      if(!profiles.has(from))throw Error('请先选择已保存的筛选。');
      const name=cleanName(raw);
      if(!name)throw Error('请输入新筛选名称。');
      if(name===from)return from;
      if(profiles.has(name))throw Error('已有同名筛选；未覆盖任何内容。');
      const next=new Map([...profiles].map(([key,filters])=>[key===from?name:key,filters]));
      write(next,activeName===from?name:activeName);
      return name;
    },
    remove(name){
      if(!profiles.has(name))throw Error('请先选择已保存的筛选。');
      const next=new Map(profiles);next.delete(name);
      write(next,activeName===name?'':activeName);
    },
    clearActive(){if(activeName)write(profiles,'');},
  };
}

export function matchAnalysisHands(hands,input,parseCards){
  const f=cleanFilters(input);
  const query=f.analysisCards, wanted=query?parseCards(query):[];
  const floor=f.analysisMin===''?null:Number(f.analysisMin), search=f.analysisSearch.replace(/^#/,'');
  const selectedLines=lineStreets.filter(([field])=>f[field]);
  return hands.filter(h=>{
    const a=h.analysis??{}, x=a.resultBB, result=f.analysisResult;
    return (f.analysisStatus==='all'||a.status===f.analysisStatus)
      &&(f.analysisPosition==='all'||a.position===f.analysisPosition)
      &&(floor===null||(a.status==='graded'&&Number.isFinite(a.loss)&&a.loss>=floor))
      &&(!search||String(h.id).includes(search))
      &&(f.analysisAction==='all'||a.streetActions?.river?.includes(f.analysisAction))
      &&(f.analysisPotType==='all'||a.potType===f.analysisPotType)
      &&(!query||(wanted.length>0&&wanted.every(c=>h.hole?.includes(c))))
      &&(result==='all'||(result==='unknown'&&!Number.isFinite(x))||(Number.isFinite(x)&&(result==='win'?x>0:result==='loss'?x<0:result==='zero'&&x===0)))
      &&(!selectedLines.length||matchesActionLines(h,selectedLines,f));
  });
}

function matchesActionLines(hand,selected,filters){
  const lines=recordedHeroActionLines(hand);
  return selected.every(([field,street])=>lines[street].join('.')===filters[field]);
}

// A missing dimension is an exact bucket, not a wildcard for that dimension.
function analysisGroup(h){
  const position=h.analysis?.position??null, potType=h.analysis?.potType??null;
  return {key:JSON.stringify([position,potType]),name:(position??'未知')+' / '+(potType??'未知')};
}

export function analysisGroupHands(hands,groupKey){
  return hands.filter(h=>analysisGroup(h).key===groupKey);
}

// Analyzer decisions are hero-only; parsed and unsupported hands have no model EV.
export function summarizeAnalysisStats(hands,riverAction='all'){
  const groups=new Map();
  let netCount=0, scoredCount=0, netBB=0, wholeLossBB=0;
  const riverDecision=choices.analysisAction.includes(riverAction)&&riverAction!=='all'?{count:0,lossBB:0}:null;
  for(const h of hands){
    const a=h.analysis??{}, {key,name}=analysisGroup(h);
    const group=groups.get(key)??{key,name,hands:0,netCount:0,netBB:0,scoredCount:0,lossBB:0};
    group.hands++;
    if(Number.isFinite(a.resultBB)){netCount++;netBB+=a.resultBB;group.netCount++;group.netBB+=a.resultBB;}
    if(a.status==='graded'&&Number.isFinite(a.loss)){scoredCount++;wholeLossBB+=a.loss;group.scoredCount++;group.lossBB+=a.loss;}
    if(riverDecision&&a.status==='graded')for(const d of a.decisions??[]){
      if(d.street==='river'&&d.action===riverAction&&Number.isFinite(d.loss)){
        riverDecision.count++;riverDecision.lossBB+=d.loss;
      }
    }
    groups.set(key,group);
  }
  return {matched:hands.length,netCount,netBB,scoredCount,wholeLossBB,riverDecision,groups:[...groups.values()]};
}

// Export only derived, allowlisted fields. Never serialize a hand or user-supplied filter text.
export function analysisHandsCsv(hands){
  const header='row,status,position,pot_type,final_pot_bb,verified_net_bb,model_loss_bb,model_scope';
  const number=value=>Number.isFinite(value)?String(value):'';
  const rows=hands.map((h,i)=>{
    const a=h.analysis??{};
    const status=['graded','unsupported','ungraded'].includes(a.status)?a.status:'ungraded';
    const potType=choices.analysisPotType.slice(1).includes(a.potType)||a.potType==='5-bet+ pot'?a.potType:'';
    const graded=status==='graded';
    return [i+1,status,a.position==='IP'||a.position==='OOP'?a.position:'',potType,number(a.finalPotBB),
      number(a.resultBB),graded?number(a.loss):'',graded?(a.model==='turn-river'?'turn-river-cfr':a.model==null?'river-cfr':''):''].join(',');
  });
  return [header,...rows].join('\r\n')+'\r\n';
}

export function renderAnalysisCsvExport(hands){
  const button=document.createElement('button');
  button.type='button';
  button.textContent='导出筛选结果 CSV';
  button.disabled=hands.length===0;
  button.onclick=()=>{
    if(!hands.length)return;
    const url=URL.createObjectURL(new Blob([analysisHandsCsv(hands)],{type:'text/csv;charset=utf-8'}));
    const link=document.createElement('a');
    link.href=url;
    link.download='river-workbench-analyze-metrics.csv';
    document.body.append(link);
    try{link.click();}
    finally{link.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);}
  };
  return button;
}

// The review queue belongs to the active in-memory import, never to saved filters.
export function createAnalysisReviewQueue(){
  const marked=new Set();
  let only=false, lastBulk=null;
  function setMarked(id,value){if(value)marked.add(id);else marked.delete(id);}
  return {
    has:id=>marked.has(id),
    toggle(id){lastBulk=null;setMarked(id,!marked.has(id));},
    bulk(hands,value){
      const changed=[];
      for(const {id} of hands){
        if(marked.has(id)===value)continue;
        setMarked(id,value);changed.push(id);
      }
      if(changed.length)lastBulk={ids:changed,value};
      return changed.length;
    },
    lastBulk:()=>lastBulk?{count:lastBulk.ids.length,value:lastBulk.value}:null,
    undoBulk(){
      if(!lastBulk)return null;
      const {ids,value}=lastBulk;
      lastBulk=null;
      for(const id of ids)setMarked(id,!value);
      return {count:ids.length,value};
    },
    only:()=>only,
    setOnly:value=>{only=Boolean(value);},
    select(hands,applyOnly=true){
      const pending=marked.size?hands.filter(h=>marked.has(h.id)):[];
      return {hands:only&&applyOnly?pending:hands,pending:pending.length,total:marked.size,only:only&&applyOnly};
    },
    reset(){marked.clear();only=false;lastBulk=null;},
  };
}

export function renderAnalysisReviewToggle(text,pressed,toggle){
  const button=document.createElement('button');
  button.type='button';
  button.textContent=text;
  button.setAttribute('aria-pressed',String(pressed));
  button.onclick=toggle;
  return button;
}

// The denominator describes the whole import, not the current filter or display cap.
export function renderAnalysisReviewSummary({pending,total,only}){
  const status=document.createElement('span');
  status.className='muted';
  status.setAttribute('role','status');
  status.setAttribute('aria-atomic','true');
  const empty=only&&pending===0?(total?' · 有待复盘手牌被当前筛选或分组排除。':' · 当前导入尚未标记待复盘手牌。'):'';
  status.textContent=`待复盘：当前筛选及分组 ${pending} 手 / 当前导入 ${total} 手${empty}`;
  return status;
}

// Scores are ordered but contain no index into the original timeline. Only map
// a street when its entire scored hero sequence agrees with the recording.
export function analysisScoredReplaySteps(hand){
  const byStreet=new Map(), recorded=new Map(), result=new Map();
  if(!hand.hero||!Array.isArray(hand.actions)||!Array.isArray(hand.analysis?.decisions))return result;
  for(const [step,action] of hand.actions.entries()){
    if(action.player!==hand.hero||!isHeroDecision(action.type))continue;
    if(!recorded.has(action.street))recorded.set(action.street,[]);
    recorded.get(action.street).push([step,action.type]);
  }
  for(const [i,decision] of hand.analysis.decisions.entries()){
    const street=decision.street??'river';
    if(!byStreet.has(street))byStreet.set(street,[]);
    byStreet.get(street).push([i,decision.action]);
  }
  for(const [street,scores] of byStreet){
    const events=recorded.get(street)??[];
    if(events.length!==scores.length||scores.some(([,action],i)=>action!==events[i][1]))continue;
    scores.forEach(([index],i)=>result.set(index,events[i][0]));
  }
  return result;
}

// This audit concerns exact replay coverage, not whether a solver returns EV
// somewhere else in the hand. Ignore posting, collection and showdown events.
export function analysisReplayCoverage(hand,steps=analysisScoredReplaySteps(hand)){
  const mapped=new Set(hand.analysis?.status==='graded'?steps.values():[]);
  const rows=Object.keys(streetLabels).map(street=>({street,recorded:0,matched:0,firstUnmatched:null}));
  const byStreet=new Map(rows.map(row=>[row.street,row]));
  if(hand.hero&&Array.isArray(hand.actions))for(const [step,action] of hand.actions.entries()){
    const row=byStreet.get(action.street);
    if(!row||action.player!==hand.hero||!isHeroDecision(action.type))continue;
    row.recorded++;
    if(mapped.has(step))row.matched++;
    else row.firstUnmatched??=step;
  }
  return {rows,total:rows.reduce((n,row)=>n+row.recorded,0),matched:rows.reduce((n,row)=>n+row.matched,0)};
}

// Snapshot only the submitted input used by the river solver. Never retain raw
// hand text or read the live draft while inspecting a completed import.
export function analysisRiverRequestSnapshot({model,oop,ip,iterations,example=false}={}){
  if(model!=='river'||typeof oop!=='string'||typeof ip!=='string'||!oop.trim()||!ip.trim()||
    !Number.isInteger(iterations)||iterations<20||iterations>10000)return null;
  return Object.freeze({oop:oop.trim(),ip:ip.trim(),iterations,example:example===true});
}

// An exact recorded action match is not sufficient to recover its original model input.
export function analysisStudyHandoff(hand,position,action,steps=analysisScoredReplaySteps(hand),snapshot=null){
  const a=hand.analysis;
  if(!action||action.player!==hand.hero||!isHeroDecision(action.type))
    return {kind:'not-hero',message:'当前不是英雄的实录决策；请选择要复盘的动作。'};
  if(a?.status!=='graded')
    return {kind:'ungraded',message:'此手没有可核实的本机评分，不能恢复原研究节点。'};
  if(!Array.isArray(a.decisions))
    return {kind:'no-exact-step',message:'无法将当前实录动作与原评分一一对应，不能用近似节点替代。'};
  const score=a.decisions.find((_,index)=>steps.get(index)===position);
  if(!score)
    return {kind:'no-exact-step',message:'无法将当前实录动作与原评分一一对应，不能用近似节点替代。'};
  if(a.model==='turn-river')
    return {kind:'joint',message:'此步已与原评分匹配，但没有可恢复的转河起始范围及联合路径快照。'};
  if(action.street!=='river'||score.action!==action.type||!score.node)
    return {kind:'no-exact-step',message:'缺少可核实的河牌节点，不能用近似节点替代。'};
  if(snapshot&&[a.pot,a.stack,a.bet].every(v=>Number.isFinite(v)&&v>0)&&a.bet<=a.stack&&hand.board?.length===5){
    return {kind:'river-basis',restoreBlocker:'missing-model-version',
      message:'此步已匹配本机河牌评分。可复制已知参数手动对照；原评分记录缺少求解版本，不能核实并恢复同一 Study 节点。',
      basis:{...snapshot,board:hand.board.join(' '),node:score.node,pot:a.pot,stack:a.stack,bet:a.bet,betSource:a.betSource},
      comboStudy:Array.isArray(hand.hole)&&hand.hole.length===2&&[score.ev,score.bestEv,score.loss,score.frequency].every(Number.isFinite)&&
        score.frequency>=0&&score.frequency<=1&&score.loss>=0?
        {hole:[...hand.hole],action:action.type,step:position+1,frequency:score.frequency,ev:score.ev,bestEv:score.bestEv,loss:score.loss}:null};
  }
  return {kind:'no-model-snapshot',message:'此步已与本机河牌评分匹配，但评分记录没有保存双方原始范围和求解配置。不能用当前草稿替代。'};
}

// Serialize only the independently accepted scoring inputs; never turn this
// manual recipe into a restore origin or include raw replay data.
export function analysisManualRiverParameters({kind,basis}={}){
  if(kind!=='river-basis'||!basis)return '';
  const {board,node,pot,stack,bet,betSource,iterations,oop,ip}=basis;
  return JSON.stringify({model:'river',board,node,pot,stack,bet,betSource,iterations,oop,ip},null,2);
}

export function analysisUnsupportedReason(hand){
  return hand.analysis?.status==='unsupported' ? hand.analysis.reason||'未提供原因' : null;
}

// Coverage and denominators for this imported, filtered cohort; missing values are never zero.
export function summarizeAnalysisGtoReport(hands){
  const report={count:hands.length,graded:0,unsupported:0,ungraded:0,
    netCount:0,netBB:null,lossCount:0,lossBB:null,reasons:[],
    streets:['preflop','flop','turn','river'].map(street=>({street,observed:0,scored:0,lossBB:null})),
    mistakes:[]};
  const byStreet=new Map(report.streets.map(row=>[row.street,row])), reasons=new Map();
  for(const hand of hands){
    const a=hand.analysis??{};
    const graded=a.status==='graded';
    if(graded)report.graded++;
    else if(a.status==='unsupported'){
      report.unsupported++;
      const why=analysisUnsupportedReason(hand);
      reasons.set(why,(reasons.get(why)??0)+1);
    }else report.ungraded++;
    if(Number.isFinite(a.resultBB)){report.netCount++;report.netBB=(report.netBB??0)+a.resultBB;}
    if(graded&&Number.isFinite(a.loss)){report.lossCount++;report.lossBB=(report.lossBB??0)+a.loss;}
    for(const row of report.streets){
      const seen=a.streetActions?.[row.street];
      if(Array.isArray(seen))row.observed+=seen.length;
    }
    const steps=graded?analysisScoredReplaySteps(hand):new Map();
    for(const [index,d] of (graded&&Array.isArray(a.decisions)?a.decisions:[]).entries()){
      const street=d.street??'river', row=byStreet.get(street);
      if(!row||!Number.isFinite(d.loss))continue;
      row.scored++;row.lossBB=(row.lossBB??0)+d.loss;
      if(d.loss>0)report.mistakes.push({id:hand.id,street,action:d.action,loss:d.loss,...(steps.has(index)?{step:steps.get(index)}:{})});
    }
  }
  report.reasons=[...reasons].sort((a,b)=>b[1]-a[1]);
  report.mistakes.sort((a,b)=>b.loss-a.loss);
  return report;
}

const reportDecisionPageSize=25;
export function createAnalysisReportDecisionList(){
  let batch=null, filterKey=null, street=null, page=1, order='descending', scope={};
  return {
    sync(nextBatch,nextFilterKey,nextStreet){
      if(batch!==nextBatch||filterKey!==nextFilterKey||street!==nextStreet){
        batch=nextBatch;filterKey=nextFilterKey;street=nextStreet;page=1;scope={};
      }
      return scope;
    },
    sort(direction){
      if(direction!=='ascending'&&direction!=='descending')return;
      if(direction!==order){order=direction;page=1;}
    },
    go(nextPage){if(Number.isInteger(nextPage))page=nextPage;},
    view(errors){
      const rows=errors.map((decision,index)=>({decision,index}));
      rows.sort((a,b)=>(order==='ascending'?a.decision.loss-b.decision.loss:b.decision.loss-a.decision.loss)||a.index-b.index);
      const total=rows.length, pages=Math.ceil(total/reportDecisionPageSize);
      page=Math.min(Math.max(1,page),Math.max(1,pages));
      const start=(page-1)*reportDecisionPageSize,end=Math.min(start+reportDecisionPageSize,total);
      return {page,pages,total,start,end,order,scope,rows:rows.slice(start,end)};
    },
  };
}

const reportOptions=Object.freeze({
  layout:[['general','总体'],['overview','街道概览'],['detail','损失明细']],
  street:[['preflop','翻前'],['flop','翻牌'],['turn','转牌'],['river','河牌']],
});
export function selectAnalysisReportControl(state,control,value){
  if(!Object.hasOwn(reportOptions,control)||!reportOptions[control].some(([key])=>key===value))return state;
  if(control==='layout')return {...state,layout:value};
  return {...state,street:value,layout:state.layout==='general'?'overview':state.layout};
}

export function renderAnalysisReportControls(state,onChange){
  const toolbar=document.createElement('div');toolbar.className='analysis-report-tabs';
  for(const [control,title] of [['layout','视图'],['street','街道']]){
    const group=document.createElement('fieldset');group.className='analysis-report-segments';
    const legend=document.createElement('legend');legend.textContent=title;
    const track=document.createElement('div');track.className='analysis-report-segment-track';
    for(const [value,label] of reportOptions[control]){
      const choice=document.createElement('label');
      const radio=document.createElement('input');
      radio.type='radio';radio.name='analysis-report-'+control;radio.value=value;
      radio.id=radio.name+'-'+value;radio.checked=state[control]===value;
      radio.onchange=()=>{if(radio.checked)onChange(control,value,radio.id);};
      const caption=document.createElement('span');caption.textContent=label;
      choice.append(radio,caption);track.append(choice);
    }
    group.append(legend,track);toolbar.append(group);
  }
  return toolbar;
}

// Two distinct units: one verified net amount per hand, and model opportunity loss per decision.
export function summarizeAnalysisResults(hands){
  const net=[],decisions=[];
  let netBB=null,lossBB=null;
  for(const hand of hands){
    const a=hand.analysis??{};
    if(Number.isFinite(a.resultBB)){
      net.push({id:hand.id,value:a.resultBB,position:a.position??null,potType:a.potType??null});
      netBB=(netBB??0)+a.resultBB;
    }
    if(a.status!=='graded'||!Array.isArray(a.decisions))continue;
    const steps=analysisScoredReplaySteps(hand);
    for(const [index,d] of a.decisions.entries()){
      if(!Number.isFinite(d.loss))continue;
      decisions.push({id:hand.id,street:d.street??'river',action:d.action,node:d.node,frequency:d.frequency,bestEv:d.bestEv,ev:d.ev,loss:d.loss,...(steps.has(index)?{step:steps.get(index)}:{})});
      lossBB=(lossBB??0)+d.loss;
    }
  }
  decisions.sort((a,b)=>b.loss-a.loss);
  return {count:hands.length,net,netBB,decisions,lossBB};
}

// The input is already filtered and preserves source order. Missing hands
// keep their row and never contribute a zero to the verified subtotal.
export function analysisActualResultRows(hands){
  let running=null;
  return hands.map(({id,recordedAt,analysis},index)=>{
    const value=Number.isFinite(analysis?.resultBB)?analysis.resultBB:null;
    if(value!==null)running=(running??0)+value;
    return {index:index+1,id,recordedAt,position:analysis?.position??null,potType:analysis?.potType??null,
      value,verifiedSubtotal:value===null?null:running};
  });
}

// Plot verified settlements at their original row indices. Unknown rows never
// become zero-valued points, and adjacent runs break across missing rows.
export function analysisActualResultSeries(rows){
  const points=[];
  for(const [i,row] of rows.entries())if(Number.isFinite(row.value)&&Number.isFinite(row.verifiedSubtotal))
    points.push({index:i+1,subtotal:row.verifiedSubtotal});
  if(points.length<2)return {points,plot:null};
  let low=0,high=0;
  for(const {subtotal} of points){low=Math.min(low,subtotal);high=Math.max(high,subtotal);}
  const magnitude=Math.max(1,Math.abs(low),Math.abs(high));
  const bottom=low/magnitude,span=high/magnitude-bottom;
  const y=value=>span===0?96:150-108*((value/magnitude-bottom)/span);
  const segments=[];
  for(const [i,point] of points.entries()){
    if(i===0||point.index!==points[i-1].index+1)segments.push([]);
    segments.at(-1).push([80+560*(point.index-1)/(rows.length-1),y(point.subtotal)]);
  }
  return {points,plot:{low,high,zeroY:y(0),segments}};
}

export function analysisResultCoverage(summary){
  const scoredHands=new Set(summary.decisions.map(decision=>decision.id)).size;
  return {matched:summary.count,settledHands:summary.net.length,scoredHands,scoredDecisions:summary.decisions.length};
}

export function analysisResultPage(total,requested,pageSize=25){
  const pages=Math.max(1,Math.ceil(total/pageSize));
  const page=Math.max(1,Math.min(pages,requested));
  const start=(page-1)*pageSize;
  return {page,pages,start,end:Math.min(total,start+pageSize)};
}

// Summary entry points should display their own new data, while Imports
// and Hands retain the original behavior of opening the newly imported hand list.
export function analysisImportDestination(view){
  switch(view){
    case 'results':
    case 'reports':
    case 'stats': return {tab:view,focus:'#analyzeTitle'};
    default: return {tab:'hands',focus:'#analysisHandsCount'};
  }
}

export function analysisResultsAvailability(imported,matched,samples){
  if(!imported)return 'no-import';
  if(!matched)return 'no-match';
  return samples?'available':'not-covered';
}

// Presentation uses a different denominator for each eligible metric.
export function analysisStatsMetrics(stats,totalHands,formatBB){
  return [
    ['已匹配手牌',String(stats.matched),'当前批次共 '+totalHands+' 手'],
    ['可核实实际净额',stats.netCount?formatBB(stats.netBB):'—',`${stats.netCount} 手可核实结算`],
    ['整手模型 EV 总损失',stats.scoredCount?formatBB(stats.wholeLossBB):'—',`${stats.scoredCount} 手有整手评分`],
  ];
}
