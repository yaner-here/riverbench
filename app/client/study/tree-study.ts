import {classicRangeExport,copyClassicRange} from './range-export.ts';
import {currentStudyActionRailKeys,studyActionRailKeysChange} from '../settings-hotkeys.ts';

type Poker = {
  cards: (text: string) => number[];
  cardText: (card: number) => string;
  grid: readonly string[];
};
type TreeHand = { hand: string; combo: string; reach: number; frequencies: number[]; ev: (number | null)[] | null; locked?: boolean };
type TreeAction = { key: string; label?: string; amount?: number; frequency: number | null; child: string };
type TreeNode = {
  id: string; actor: 0 | 1 | null; actions: TreeAction[]; hands: TreeHand[];
  title?: string; terminal?: 'fold' | 'showdown'; winner?: 0 | 1;
  invested?: [number, number]; reach?: number;
};
type TreeConfig = {
  board: string; pot: number; stack: number; betSizes: number[]; raiseSizes: number[];
  maxRaises: number; oop: string; ip: string; iterations: number;
  locks: { node: string; combo: string; frequencies: number[] }[];
};
type TreeSolution = {
  cfg: TreeConfig; nodes: TreeNode[]; cacheHit?: boolean; oopValue: number;
  nashConv: number; constrainedNashConv?: number; iterations?: number; matchups?: number;
};
type Scene = Partial<Pick<TreeConfig, 'board' | 'pot' | 'stack' | 'oop' | 'ip'> & { bet: number }>;
type CardCell = {
  reach: number; n: number; freq: Float64Array; ev: Float64Array; evReach: Float64Array;
  mixedValue: number; missingMixedValue: boolean; combos: TreeHand[];
};
type TreeOptions = {
  poker: Poker;
  api: (route: 'solve-tree', config: TreeConfig) => Promise<TreeSolution>;
  getConfig?: () => Scene;
  storage?: () => Pick<Storage,'getItem'|'setItem'>;
  onPracticeRange?: (value: { node: TreeNode; solution: TreeSolution }) => void;
  onPractice?: (value: { node: TreeNode; solution: TreeSolution }) => void;
};

const base={board:'As Kd 7c 4h 2s',pot:20,stack:35,betSizes:'6.6,15',raiseSizes:'18,35',maxRaises:1,
  oop:'AKs, AKo, AQs, AJs, 77, 44, 22, QQ, JJ, QJs',
  ip:'AKs, AKo, AQo, ATs, 77, 44, KK, KQs, QQ, JTs, QJs',iterations:200};
export const matrixEVStyle=`.matrix .cell .rwt-cell-ev{inset:auto 0 2px;display:flex;pointer-events:none;opacity:1}
.matrix .cell .rwt-cell-ev span{flex:none;min-width:0;container-type:inline-size;text-align:center;overflow:hidden}
.matrix .cell .rwt-cell-ev b{display:none;font-size:clamp(7px,.75vw,11px);color:#fff;text-shadow:0 1px 2px #000;white-space:nowrap;font-weight:700}
@container (min-width: 17px){.matrix .cell .rwt-cell-ev b{display:block}}
.matrix .cell .rwt-cell-ev b{max-width:100%;text-overflow:ellipsis;overflow:hidden}
.matrix .cell .rwt-cell-ev-missing{inset:auto 2px 2px;color:#fff;opacity:1}`;
const css=`
.rwt-config,.rwt-pad{padding:9px}.rwt-inputs{display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:6px}
.rwt-toolbar,.rwt-crumbs,.rwt-actions{display:flex;gap:4px;align-items:center;flex-wrap:wrap}.rwt-toolbar{justify-content:space-between}
.rwt-crumbs{margin-bottom:5px}.rwt-crumbs button,.rwt-actions button{font-size:11px}.rwt-selected{border-color:var(--mint);color:var(--mint)}
.rwt-actions button{color:#fff;border-top:3px solid var(--rwt-color);text-align:left;background:#222b27}
.rwt-actions strong{display:block;font-size:13px}.rwt-budget{font:11px ui-monospace,monospace;color:var(--muted);margin:4px 0}
.rwt-locks{margin:7px 0;padding:6px 8px;background:#202823;border:1px solid var(--edge)}
.rwt-locks summary{cursor:pointer}.rwt-lock-grid{display:grid;grid-template-columns:1fr 1fr 2fr;gap:6px}
.rwt-card{background:#222a26;border:1px solid var(--edge);padding:5px;border-radius:4px;min-width:0}
.rwt-card small{display:block;overflow:hidden;text-overflow:ellipsis;font-size:10px;color:var(--muted)}
.rwt-solution{margin-top:8px}.rwt-scroll{max-height:480px;overflow:auto}.rwt-node-tab{margin:2px 0}
.rwt-range-export{margin-top:9px}.rwt-range-export textarea{display:block;width:100%;min-width:0;box-sizing:border-box}
.rwt-range-export summary,.rwt-saved-config summary{cursor:pointer}
.rwt-saved-config{margin-top:8px;min-width:0}.rwt-saved-config :is(input,select){box-sizing:border-box;min-width:0;max-width:100%}
@media(max-width:520px){.rwt-range-export :is(summary,select,button),.rwt-saved-config :is(summary,input,select,button){min-height:44px}}
.rwt-empty{padding:18px 9px;color:var(--muted)}.rwt-legend{font-size:11px;margin:5px 0;color:var(--muted)}
.rwt-main .cell{aspect-ratio:1.29}${matrixEVStyle}.rwt-color{color:var(--rwt-color);font-weight:700}
@media(max-width:890px){.rwt-inputs{grid-template-columns:repeat(3,minmax(0,1fr))}}
@media(max-width:520px){.rwt-inputs,.rwt-lock-grid{grid-template-columns:repeat(2,minmax(0,1fr))}}
`;
const e=<K extends keyof HTMLElementTagNameMap>(type:K,text?:string|number|null,cls?:string)=>{const el=document.createElement(type);if(text!==undefined&&text!==null)el.textContent=String(text);if(cls)el.className=cls;return el;};
const flex=(cls:string,...children:Node[])=>{const box=e('div',null,cls);box.append(...children);return box;};
const btn=(name:string,click:()=>void,cls?:string)=>{const el=e('button',name,cls);el.type='button';el.onclick=click;return el;};
const finite=(x:unknown):x is number=>typeof x==='number'&&Number.isFinite(x);
const pct=(x:unknown)=>finite(x)?(100*x).toFixed(1)+'%':'—';
const bb=(x:unknown)=>finite(x)?x.toFixed(3)+' BB':'—';
/** Keep classic two-action combo frequencies and their own EV paired in Hands. */
export function classicComboActions(actions: readonly string[], hand: { p: number; ev?: readonly (number | null)[] | null }, metric: string, palette: readonly string[]) {
  const list=e('dl',null,'study-combo-actions');
  actions.forEach((action,index)=>{
    const row=e('div');
    if(palette[index])row.style.setProperty('--combo-action-color',palette[index]);
    const frequency=finite(hand.p)?index===0?1-hand.p:hand.p:null;
    row.append(e('dt',action),e('dd',pct(frequency)),e('dd',metric+' '+bb(hand.ev?.[index])));
    list.append(row);
  });
  return list;
}
const asNumber=(x:unknown)=>finite(x)?Number(x):null;
const money=(x:unknown)=>finite(x)?String(Number(x.toFixed(4))):'—';
const role=(x:TreeNode['actor'])=>x===0?'OOP':x===1?'IP':'终局';
const isPlaying=(n?:TreeNode)=>n?.actor===0||n?.actor===1;
const actionColors=['#bd504c','#973d68','#8752a0','#b47438','#ab3d48','#8d536f'];
const actionName=(a:TreeAction)=>a.label??(({fold:'弃牌',check:'过牌',call:'跟注'} as Record<string,string>)[a.key]??((a.key.startsWith('raise')?'加注到 ':'下注 ')+money(a.amount)+' BB'));
const actionColor=(a:TreeAction,i:number)=>(({fold:'#356794',check:'#328064',call:'#358e60'} as Record<string,string>)[a.key]??actionColors[i%actionColors.length]);
function bar(values:number[],palette:string[]){
  const row=e('div',null,'freq-bar');
  values.forEach((x,i)=>{const z=e('i');z.style.width=Math.max(0,(asNumber(x)??0)*100)+'%';z.style.background=palette[i];row.append(z);});
  return row;
}
export function mixGradient(probabilities:readonly number[],palette:readonly string[]){
  if(!probabilities.length)return '';
  const positive=probabilities.map(v=>Math.max(0,Number(v)||0));
  const sum=positive.reduce((a,b)=>a+b,0);
  if(!sum)return '';
  let at=0;
  const stops=positive.flatMap((n,i)=>{if(!n)return [];const start=at;at+=n/sum*100;return [palette[i]+' '+start.toFixed(4)+'%',palette[i]+' '+Math.min(100,at).toFixed(4)+'%'];});
  return 'linear-gradient(90deg,'+stops.join(',')+')';
}
export function aggregateClasses(hands:readonly TreeHand[],actionCount:number){
  const groups=new Map<string,CardCell>();
  for(const h of hands){
    const c=groups.get(h.hand)??{reach:0,n:0,freq:new Float64Array(actionCount),ev:new Float64Array(actionCount),evReach:new Float64Array(actionCount),mixedValue:0,missingMixedValue:false,combos:[]};
    c.n++;c.combos.push(h);
    if(h.reach>0){
      c.reach+=h.reach;
      let mixed=0, mass=0;
      for(let i=0;i<actionCount;i++){
        const f=h.frequencies?.[i], v=h.ev?.[i];
        if(!finite(f)||f<0)c.missingMixedValue=true;
        else {
          mass+=f;
          c.freq[i]+=h.reach*f;
          if(f>0){
            if(finite(v))mixed+=f*v;
            else c.missingMixedValue=true;
          }
        }
        if(finite(v)){c.ev[i]+=h.reach*v;c.evReach[i]+=h.reach;}
      }
      if(Math.abs(mass-1)>1e-6)c.missingMixedValue=true;
      c.mixedValue+=h.reach*mixed;
    }
    groups.set(h.hand,c);
  }
  return groups;
}
// The policy and EV must be multiplied inside each combo, before reach weighting.
export function matrixPolicyEV(group:CardCell|undefined){
  if(!group||!(group.reach>0)||group.missingMixedValue)return null;
  const value=group.mixedValue/group.reach;
  return Number.isFinite(value)?value:null;
}
const matrixNumber=new Intl.NumberFormat('en-US',{useGrouping:false,maximumFractionDigits:2});
// Conditional on arriving with the class, then choosing the action as a
// counterfactual: weight finite action values by combo reach, not action use.
export function matrixActionEV(group:CardCell|undefined,i:number){
  if(!group)return null;
  const weight=group.evReach[i];
  if(!(weight>0))return null;
  const value=group.ev[i]/weight;
  return Number.isFinite(value)?value:null;
}
export function showMatrixActionEV(cell:HTMLButtonElement,label:string,group:CardCell|undefined,actionLabels:string[],frequencies:number[]){
  const mixed=matrixPolicyEV(group);
  const parts=actionLabels.map((action,i)=>({action,value:matrixActionEV(group,i)}));
  const details=parts.map(({action,value})=>action+' EV '+bb(value)).join(' / ');
  cell.title=(cell.title||label)+' · '+details+' · 策略 EV '+bb(mixed);
  cell.setAttribute('aria-label',label+'，'+details+'，策略 EV '+bb(mixed));
  if(!group||!(group.reach>0)){
    const missing=e('small','—','rwt-cell-ev-missing');
    missing.setAttribute('aria-hidden','true');cell.append(missing);return;
  }
  const row=e('small',null,'rwt-cell-ev');
  row.setAttribute('aria-hidden','true');
  const weights=frequencies.map(v=>Math.max(0,Number(v)||0));
  const sum=weights.reduce((a,b)=>a+b,0);
  for(const [i,{value}] of parts.entries()){
    if(!(sum>0&&weights[i]>0))continue;
    const segment=e('span');segment.style.width=weights[i]/sum*100+'%';
    segment.append(e('b',value===null?'—':matrixNumber.format(value)));
    row.append(segment);
  }
  cell.append(row);
}
export const matrixEVLegend='色带宽度：动作频率；色带内数字：各动作的到达权重平均 EV（BB）。窄色带与零频率动作的 EV 可见于格子提示；— 表示无可定义值。';
function table(headers:string[],rows:(string|number|Node|null|undefined)[][]){
  if(!rows.length)return e('p','当前没有可显示的数据。','muted');
  const el=e('table',null,'data-table'), head=e('thead'), body=e('tbody');
  const row=(values:(string|number|Node|null|undefined)[],kind:'td'|'th')=>{const tr=e('tr');for(const x of values){const cell=e(kind);if(x instanceof Node)cell.append(x);else cell.textContent=String(x??'—');tr.append(cell);}return tr;};
  head.append(row(headers,'th'));body.append(...rows.map(x=>row(x,'td')));el.append(head,body);return flex('rwt-scroll',el);
}
function cardRow(board:string,{cards,cardText}:Poker){
  const suits:Record<string,string>={s:'♠',h:'♥',d:'♦',c:'♣'};
  let cs:string[]=[];try{cs=cards(board).map(cardText);}catch{}
  return flex('cards',...cs.map(c=>{const face=e('span',c[0]+suits[c[1]],'card');face.setAttribute('data-suit',c[1]);return face;}));
}
const input=(label:string,key:string,value:string|number,kind='text')=>{
  const shell=e('label',label), f=e(kind==='textarea'?'textarea':'input');f.name=key;f.value=String(value);
  if(kind==='textarea')(f as HTMLTextAreaElement).rows=2;else {const field=f as HTMLInputElement;field.type=kind;if(kind==='number')field.step='any';}
  shell.append(f);return shell;
};
function scalar(data:FormData,key:string,{low=0,high=100000,integer=false,allowZero=false}={}){
  const raw=String(data.get(key)??'').trim(), v=Number(raw);
  if(!raw||!Number.isFinite(v)||v<low||v>high||(!allowZero&&v===0)||(integer&&!Number.isInteger(v)))throw Error('请检查 '+key+' 的数值范围。');
  return v;
}
function list(str:unknown,allowEmpty=false,allowZero=false){
  const s=String(str??'').trim();if(!s&&allowEmpty)return [];
  if(!s)throw Error('请至少填一个尺寸。');
  const parts=s.split(/[ ,，;；\s]+/).map(x=>Number(x));
  if(parts.some(v=>!Number.isFinite(v)||(allowZero?v<0:v<=0)))throw Error('尺寸和频率必须是有效数字。');
  return parts;
}
function configOf(form:HTMLFormElement,{cards,cardText}:Poker){
  const data=new FormData(form);
  const board=cards(String(data.get('board'))).map(cardText);
  if(board.length!==5)throw Error('河牌树需要五张不重复的公共牌。');
  const rawSize=String(data.get('betSizes')), rawRaise=String(data.get('raiseSizes'));
  const cfg:TreeConfig={board:board.join(' '),pot:scalar(data,'pot'),stack:scalar(data,'stack'),
    betSizes:list(rawSize),raiseSizes:list(rawRaise,true),maxRaises:scalar(data,'maxRaises',{low:0,high:3,integer:true,allowZero:true}),
    oop:String(data.get('oop')).trim(),ip:String(data.get('ip')).trim(),
    iterations:scalar(data,'iterations',{low:20,high:10000,integer:true}),locks:[]};
  if(!cfg.oop||!cfg.ip)throw Error('请给双方输入范围。');
  const node=String(data.get('lockNode')).trim(), comboInput=String(data.get('lockCombo')).trim(), lockMix=String(data.get('lockMix')).trim();
  if(node||comboInput||lockMix){
    if(!/^r(?:\.\d+)*$/.test(node)||!lockMix)throw Error('节点锁需要一个有效节点 ID（例如 r）和按动作顺序给出的频率。');
    const combo=cards(comboInput);
    if(combo.length!==2)throw Error('节点锁需要两张确定底牌，例如 AhKd。');
    const weights=list(lockMix,false,true), total=weights.reduce((a,b)=>a+b,0);
    if(Math.abs(total-100)>1e-7)throw Error('锁定频率用百分数，合计必须为 100。');
    cfg.locks.push({node,combo:combo.sort((a,b)=>a-b).map(cardText).join(''),frequencies:weights.map(x=>x/100)});
  }
  return cfg;
}
const treeConfigKey='rw-v1-multi-size-river-configs';
const treeConfigLimit=30;
type TreePreset = {name:string; cfg:TreeConfig};

const validPresetName=(name:unknown):name is string=>
  typeof name==='string'&&name===name.trim()&&!!name&&name.length<=60&&!/[\p{Cc}]/u.test(name);

// Persist the applied inputs only; loading always asks the solver to validate the
// domain constraints again before changing any visible form or decision.
function safeTreePresetConfig(value:unknown,{cards,cardText}:Poker):TreeConfig|null{
  if(!value||typeof value!=='object')return null;
  const x=value as TreeConfig;
  const amount=(n:number)=>finite(n)&&n>0&&n<=100000;
  const sizes=(s:number[])=>Array.isArray(s)&&s.length<=5&&s.every(n=>amount(n)&&n<=x.stack);
  const range=(s:string)=>typeof s==='string'&&!!s.trim()&&s.length<=16000;
  if(typeof x.board!=='string'||x.board.length>64||!amount(x.pot)||!amount(x.stack)||!sizes(x.betSizes)||!x.betSizes.length||!sizes(x.raiseSizes)||
    !Number.isInteger(x.maxRaises)||x.maxRaises<0||x.maxRaises>3||!Number.isInteger(x.iterations)||x.iterations<20||x.iterations>10000||
    !range(x.oop)||!range(x.ip)||!Array.isArray(x.locks)||x.locks.length>1)return null;
  try{
    const board=cards(x.board);
    if(board.length!==5)return null;
    const locks:TreeConfig['locks']=[];
    for(const lock of x.locks){
      if(!lock||typeof lock.node!=='string'||lock.node.length>32||!/^r(?:\.\d+)*$/.test(lock.node)||
        typeof lock.combo!=='string'||lock.combo.length>32||!Array.isArray(lock.frequencies)||!lock.frequencies.length||lock.frequencies.length>7||
        !lock.frequencies.every(n=>finite(n)&&n>=0&&n<=1)||Math.abs(lock.frequencies.reduce((a,b)=>a+b,0)-1)>1e-7)
        return null;
      const hole=cards(lock.combo);
      if(hole.length!==2||hole.some(card=>board.includes(card)))return null;
      locks.push({node:lock.node,combo:hole.sort((a,b)=>a-b).map(cardText).join(''),frequencies:[...lock.frequencies]});
    }
    return {board:board.map(cardText).join(' '),pot:x.pot,stack:x.stack,betSizes:[...x.betSizes],raiseSizes:[...x.raiseSizes],
      maxRaises:x.maxRaises,iterations:x.iterations,oop:x.oop.trim(),ip:x.ip.trim(),locks};
  }catch{return null;}
}
export function createSavedTreeConfigs(storage:NonNullable<TreeOptions['storage']>,poker:Poker){
  function read():TreePreset[]{
    const raw=storage().getItem(treeConfigKey);
    if(raw===null)return [];
    const list:unknown=JSON.parse(raw);
    if(!Array.isArray(list)||list.length>treeConfigLimit)throw Error('无法读取本机的多尺寸预设。');
    const names=new Set<string>();
    return list.map(x=>{
      const cfg=safeTreePresetConfig(x?.cfg,poker);
      if(!validPresetName(x?.name)||!cfg||names.has(x.name))throw Error('无法读取本机的多尺寸预设。');
      names.add(x.name);
      return {name:x.name,cfg};
    });
  }
  return {
    names:()=>read().map(x=>x.name),
    load:(name:string)=>read().find(x=>x.name===name)?.cfg??null,
    save(rawName:string,value:TreeConfig){
      const name=rawName.trim(), cfg=safeTreePresetConfig(value,poker);
      if(!validPresetName(name))throw Error('请输入有效的预设名称（最多 60 个字符）。');
      if(!cfg)throw Error('请先求解并应用有效的河牌配置。');
      const list=read();
      if(list.some(x=>x.name===name))throw Error('名称已存在，请使用不同的名称。');
      if(list.length===treeConfigLimit)throw Error('最多保存 30 个多尺寸预设。');
      storage().setItem(treeConfigKey,JSON.stringify([...list,{name,cfg}]));
      return name;
    },
    remove(name:string){
      const list=read(), kept=list.filter(x=>x.name!==name);
      if(kept.length===list.length)return false;
      storage().setItem(treeConfigKey,JSON.stringify(kept));
      return true;
    },
  };
}

/** Exact commitment and price from the applied, equal-effective-stack river tree. */
export function treeDecisionPrice(node: TreeNode, cfg: Pick<TreeConfig,'pot'|'stack'>) {
  const {pot,stack}=cfg, {invested,actor,actions}=node;
  if(!isPlaying(node)||node.terminal||!finite(pot)||pot<=0||!finite(stack)||stack<=0||
    !Array.isArray(invested)||invested.length!==2||!invested.every(v=>finite(v)&&v>=0&&v<=stack+1e-8))return null;
  const [oop,ip]=invested, currentPot=pot+oop+ip;
  if(!Number.isFinite(currentPot))return null;
  if(actor!==0&&actor!==1)return null;
  const toCall=invested[1-actor]-invested[actor], callActions=actions.filter(a=>a.key==='call');
  const amount=callActions.length===1?callActions[0].amount:null;
  const call=toCall>1e-8&&finite(amount)&&amount>0&&Math.abs(toCall-amount)<1e-8&&amount<=stack-invested[actor]+1e-8?amount:null;
  return {openingPot:pot,currentPot,remaining:[Math.max(0,stack-oop),Math.max(0,stack-ip)],
    call,potOdds:call===null?null:call/(currentPot+call)};
}

function decisionSummary(node:TreeNode,cfg:TreeConfig){
  return flex('summary-strip',e('b',node.title??role(node.actor)),e('span',node.id),e('span','当前底池 '+money(cfg.pot+(node.invested??[]).reduce((a,b)=>a+b,0))+' BB'),
    e('span','到达 '+pct(node.reach)),e('span','OOP / IP 投入 '+(node.invested??[]).map(money).join(' / ')+' BB'));
}
export function treeRangeExport(
  node: TreeNode, hands: readonly TreeHand[], board: string, poker: Poker, action: number | null,
) {
  try{if(!isPlaying(node)||node.terminal||!node.actions?.length||poker.cards(board).length!==5)return {text:'',count:0};}
  catch{return {text:'',count:0};}
  if(action===null)return classicRangeExport(hands,board,poker);
  if(!Number.isInteger(action)||action<0||action>=node.actions.length)return {text:'',count:0};
  return classicRangeExport(hands.flatMap(h=>{
    const f=h.frequencies?.[action];
    return finite(f)&&f>0&&f<=1&&finite(h.reach)&&h.reach>0&&h.reach<=1?[{...h,reach:h.reach*f}]:[];
  }),board,poker);
}
export function mountTreeStudy(root:HTMLElement,{api,getConfig,onPractice,onPracticeRange,poker,storage=()=>localStorage}:TreeOptions){
  const {cards,grid}=poker;
  if(!document.querySelector('#rw-tree-style')){const tag=e('style',css);tag.id='rw-tree-style';document.head.append(tag);}
  let priceOpen=false;
  const form=e('form',null,'panel rwt-config'), risk=e('p','双人无抽水、同起始有效筹码的有限河牌树。投入与加注到尺寸均为 BB；固定动作之后仍会自行重算其余策略。','muted');
  const fields=flex('rwt-inputs',input('五张公共牌','board',base.board),input('底池 BB','pot',base.pot,'number'),input('有效筹码 BB','stack',base.stack,'number'),
    input('开下注 BB','betSizes',base.betSizes),input('加注到 BB','raiseSizes',base.raiseSizes),input('最多加注次数','maxRaises',base.maxRaises,'number'));
  const size=input('CFR 迭代次数','iterations',base.iterations,'number');
  const lockBox=e('details',null,'rwt-locks');
  lockBox.append(e('summary','可选 · 单节点单组合锁定'),flex('rwt-lock-grid',input('节点 ID，例如 r.0','lockNode',''),input('具体底牌，例如 AhKd','lockCombo',''),
    input('动作百分比（合计 100）','lockMix','')),e('p','可先求解，然后在组合表点「锁定」带入节点及动作顺序，再改频率重算。锁定变化后，NashConv 仍按原来未加锁的同一棵树衡量。','muted'));
  const submit=e('button','求解河牌树','primary');submit.id='rwt-solve';
  const reset=btn('重置示例',()=>{seedForm(true);clear();});
  const importCfg=btn('带入当前 Study 局面',()=>{seedForm(false);clear();});
  form.append(flex('rwt-toolbar',e('strong','自定义多尺寸河牌树'),flex('rwt-toolbar',reset,importCfg)),
    fields,flex('range-fields',input('OOP 初始手牌范围','oop',base.oop,'textarea'),input('IP 初始手牌范围','ip',base.ip,'textarea')),
    size,lockBox,submit,risk);
  const saved=createSavedTreeConfigs(storage,poker), savedPanel=e('details',null,'panel rwt-config rwt-saved-config');
  const savedName=e('input');savedName.maxLength=60;savedName.placeholder='例如：20 BB 双尺寸';
  savedName.setAttribute('aria-label','多尺寸预设名称');
  const savedList=e('select');savedList.setAttribute('aria-label','选择多尺寸预设');
  const savedStatus=e('p',null,'muted');savedStatus.setAttribute('role','status');
  const savePreset=btn('保存已求解的多尺寸配置',saveConfig);
  const openPreset=btn('载入多尺寸预设并求解',()=>loadConfig());
  const removePreset=btn('删除多尺寸预设',()=>{removing=savedList.value;syncPresets();confirmRemoval.focus();});
  const undoRemoval=btn('取消删除多尺寸预设',()=>{removing='';syncPresets();removePreset.focus();});
  const confirmRemoval=btn('确认删除多尺寸预设',()=>{
    try{
      if(!saved.remove(removing))throw Error('所选预设已不在列表中。');
      savedNote('已删除「'+removing+'」；当前策略未改变。');removing='';refreshPresets();savedList.focus();
    }catch(err){savedNote('未删除预设：'+errorText(err));}
  });
  const removeLabel=e('span');
  const removal=flex('rwt-toolbar',removeLabel,confirmRemoval,undoRemoval);
  savedPanel.append(e('summary','已保存的多尺寸河牌配置'),
    e('p','仅在此浏览器保存已求解参数，不保存策略、选中的节点或筛选。载入成功后从根节点重新打开；当前草稿需先求解或重置。','muted'),
    flex('rwt-toolbar',savedName,savePreset),flex('rwt-toolbar',savedList,openPreset,removePreset),removal,savedStatus);
  const status=e('p',null,'status');status.setAttribute('role','status');
  const rail=e('div',null,'panel rwt-pad rwt-solution'), main=e('div',null,'rwt-main study-grid rwt-solution');
  root.replaceChildren(form,savedPanel,status,rail,main);
  let sequence=0, revision=0, selected='r', tab='strategy', search='', pulled=false, dirty=false;
  let solution:TreeSolution|null=null, hand:string|null=null, reportOriginNode:string|null=null;
  let exportOpen=false, exportAction:number|null=null;
  let removing='', storageReady=false, pendingPreset='';
  const resetExport=()=>{exportOpen=false;exportAction=null;};
  const field=(name:string)=>form.elements.namedItem(name) as HTMLInputElement|HTMLTextAreaElement;
  function note(s:string,bad=false){status.textContent=s;status.classList.toggle('bad',bad);}
  const errorText=(err:unknown)=>err instanceof Error?err.message:'处理失败。';
  const savedNote=(s:string)=>{savedStatus.textContent=s;};
  function syncPresets(){
    savePreset.disabled=!storageReady||!solution||dirty||submit.disabled;
    openPreset.disabled=!storageReady||!savedList.value||dirty||submit.disabled;
    removePreset.disabled=!storageReady||!savedList.value||submit.disabled;
    removal.hidden=!removing;
    removeLabel.textContent=removing?'删除「'+removing+'」？':'';
  }
  function refreshPresets(selected=savedList.value){
    try{
      const names=saved.names();
      const placeholder=e('option','选择已保存的多尺寸配置');placeholder.value='';
      savedList.replaceChildren(placeholder,...names.map(name=>{const item=e('option',name);item.value=name;return item;}));
      savedList.value=names.includes(selected)?selected:'';
      storageReady=true;
    }catch{
      storageReady=false;savedList.replaceChildren();savedList.value='';savedNote('无法访问此浏览器的多尺寸河牌预设。');
    }
    syncPresets();
  }
  function saveConfig(){
    if(savePreset.disabled||!solution)return;
    try{
      const name=saved.save(savedName.value,solution.cfg);
      savedName.value='';removing='';refreshPresets(name);
      savedNote('已保存「'+name+'」的求解参数。');savedList.focus();
    }catch(err){savedNote('未保存预设：'+errorText(err));}
  }
  function loadConfig(){
    if(openPreset.disabled)return;
    const name=savedList.value;
    let cfg:TreeConfig|null;
    try{cfg=saved.load(name);if(!cfg)throw Error('所选预设已不在列表中。');}
    catch(err){savedNote('无法载入预设：'+errorText(err)+' 当前结果未改变。');return;}
    removing='';
    return solveRequest(cfg,name);
  }
  savedList.onchange=()=>{
    if(pendingPreset)cancelPending('已取消载入：预设选择发生变化。');
    else savedNote('');
    removing='';syncPresets();
  };
  function showAppliedFields(cfg:TreeConfig){
    for(const k of ['board','pot','stack','betSizes','raiseSizes','maxRaises','oop','ip','iterations'] as const)
      field(k).value=String(cfg[k]);
    const lock=cfg.locks[0];
    field('lockNode').value=lock?.node??'';field('lockCombo').value=lock?.combo??'';
    field('lockMix').value=lock?.frequencies.map(x=>String(x*100)).join(', ')??'';
    lockBox.open=!!lock;
  }
  function cancelPending(message='已取消本次求解；原结果未改变。'){
    if(!submit.disabled)return;
    ++revision;++sequence;submit.disabled=false;
    if(pendingPreset)savedNote(message);
    pendingPreset='';note(message);render();
  }
  function seedForm(defaults:boolean){
    const existing=defaults?{}:getConfig?.()??{}, cfg={...base};
    if(existing.board)cfg.board=existing.board;
    if(existing.pot!=null)cfg.pot=existing.pot;
    if(existing.stack!=null)cfg.stack=existing.stack;
    if(existing.oop)cfg.oop=existing.oop;
    if(existing.ip)cfg.ip=existing.ip;
    try{if(cards(cfg.board).length!==5)cfg.board=base.board;}catch{cfg.board=base.board;}
    if(cfg.oop==='*'&&cfg.ip==='*'){cfg.oop=base.oop;cfg.ip=base.ip;}
    if(!defaults&&Number(existing.bet)>0&&Number(existing.bet)<=Number(cfg.stack)){
      cfg.betSizes=[Math.min(Number(cfg.stack),Number(existing.bet)*0.5),Math.min(Number(cfg.stack),Number(existing.bet))].map(x=>Number(x.toFixed(4))).filter((x,i,a)=>x&&a.indexOf(x)===i).join(',')||base.betSizes;
      cfg.raiseSizes=[Math.min(Number(cfg.stack),Number(existing.bet)*2),Number(cfg.stack)].map(x=>Number(x.toFixed(4))).filter((x,i,a)=>x&&a.indexOf(x)===i).join(',');
    }
    for(const [k,v] of Object.entries(cfg))field(k).value=String(v);
    for(const k of ['lockNode','lockCombo','lockMix'])field(k).value='';
  }
  function clear(){
    cancelPending();++revision;++sequence;solution=null;selected='r';reportOriginNode=null;hand=null;search='';resetExport();dirty=false;submit.disabled=false;note('配置尺寸、范围和牌面，再求解。');render();
  }
  form.oninput=()=>{
    ++revision;const wasDirty=dirty,wasPending=submit.disabled;dirty=true;
    cancelPending('配置已修改，已取消过期的求解。');
    if(solution)note('配置已修改；当前仍显示上一次已求解结果。');
    if(!wasDirty&&!wasPending)render();
  };
  form.onsubmit=ev=>{
    ev.preventDefault();
    if(submit.disabled)return;
    ++revision;
    try{return solveRequest(configOf(form,poker));}
    catch(err){dirty=true;note(errorText(err),true);render();}
  };
  async function solveRequest(cfg:TreeConfig,name=''){
    ++revision;const id=++sequence;
    pendingPreset=name;submit.disabled=true;
    const working=name?'正在重新求解「'+name+'」；仍保留原局面。':'本机计算对策中…';
    note(working);
    if(name)savedNote(working);
    render();
    try{
      const data=await api('solve-tree',cfg);
      if(id!==sequence)return;
      if(!Array.isArray(data?.nodes)||!data.nodes.some(n=>n.id==='r'&&isPlaying(n)))throw Error('求解结果缺少根节点。');
      const effective={...cfg,...data.cfg};
      if(name){
        if(!safeTreePresetConfig(effective,poker))throw Error('求解返回的预设配置无效。');
        showAppliedFields(effective);
        savedNote('已应用「'+name+'」并打开根节点。');
      }
      ++revision;solution={...data,cfg:effective};selected='r';reportOriginNode=null;hand=null;search='';resetExport();dirty=false;
      if(name)tab='strategy';
      note('求解完成 · '+data.nodes.length+' 个动作树节点 · '+(data.cacheHit?'SQLite 命中':'本地结果'));
    }catch(err){if(id===sequence){
      if(!name)dirty=true;
      const error=(name?'无法载入预设：':'')+errorText(err)+(solution?' 当前结果未改变。':'');
      note(error,true);
      if(name)savedNote(error);
    }}finally{if(id===sequence){
      submit.disabled=false;pendingPreset='';render();
      if(name)(rail.querySelector<HTMLButtonElement>('.rwt-selected')??openPreset).focus();
    }}
  }
  function select(id:string,focusReportNode?:string){
    if(!solution?.nodes.some(x=>x.id===id))return;
    cancelPending();++revision;selected=id;hand=null;search='';resetExport();render(focusReportNode);
  }
  function applyLock(node:TreeNode,h:TreeHand){
    cancelPending();
    field('lockNode').value=node.id;field('lockCombo').value=h.combo;
    const units=(h.frequencies??[]).map(x=>Math.round(x*100000));
    if(units.length){const top=units.indexOf(Math.max(...units));units[top]+=100000-units.reduce((a,b)=>a+b,0);}
    field('lockMix').value=units.map(x=>(x/1000).toFixed(3)).join(', ');
    lockBox.open=true;lockBox.scrollIntoView({block:'nearest'});field('lockMix').focus();
    ++revision;dirty=true;note('已填入锁定字段；编辑百分比后再次求解。');render();
  }
  function render(focusReportNode?:string){
    syncPresets();
    const current=solution;
    if(!current){rail.replaceChildren(e('p','选择独立的本地河牌方案；尚未生成下注树。','rwt-empty'));main.replaceChildren();return;}
    const nodes=new Map(current.nodes.map(x=>[x.id,x])), node=nodes.get(selected)??nodes.get('r');
    if(!node)return;
    const parent=new Map<string,{node:string;action:TreeAction}>();for(const n of current.nodes)for(const a of n.actions??[])parent.set(a.child,{node:n.id,action:a});
    const path=[];for(let x:string|undefined=node.id;x!==undefined;){const prev=parent.get(x);path.unshift({id:x,label:prev?actionName(prev.action):'根节点'});x=prev?.node;}
    const trail=flex('rwt-crumbs',...path.map(({id,label})=>btn(label,()=>select(id),id===node.id?'rwt-selected':'')));
    const actions=node.actions??[], palette=actions.map(actionColor);
    const links=flex('rwt-actions',...actions.map((a,i)=>{
      const b=btn('',()=>select(a.child));b.title='进入 '+a.child;b.style.setProperty('--rwt-color',palette[i]);
      b.append(e('strong',actionName(a)),e('span',pct(a.frequency)));return b;}));
    const price=treeDecisionPrice(node,current.cfg), panel=e('details',null,'rwt-decision-price');
    if(price){
      panel.open=priceOpen;
      panel.ontoggle=()=>{if(panel.isConnected)priceOpen=panel.open;};
      panel.append(e('summary','查看当前节点跟注价格'));
      const facts=flex('facts',e('span','局面起始底池 '+money(price.openingPot)+' BB'),
        e('span','当前底池 '+money(price.currentPot)+' BB'),e('span','OOP 剩余 '+money(price.remaining[0])+' BB'),
        e('span','IP 剩余 '+money(price.remaining[1])+' BB'));
      if(price.call!==null)facts.append(e('span','还需跟注 '+money(price.call)+' BB'),e('span','底池赔率 '+pct(price.potOdds)));
      panel.append(facts,e('p',price.call===null?'当前节点没有可核实的跟注价格。':
        '底池赔率 = 还需跟注额 ÷（当前底池 + 还需跟注额）。按已应用的双人无抽水模型，不读取未求解草稿。','muted'));
    }
    const returnToReport=reportOriginNode&&tab!=='report'?btn('返回树报告原节点行',()=>{
      const origin=reportOriginNode;
      if(!origin||solution!==current)return;
      reportOriginNode=null;tab='report';select(origin,origin);
    }):null;
    rail.replaceChildren(flex('rwt-toolbar',trail,cardRow(current.cfg.board,poker),...(returnToReport?[returnToReport]:[])),
      decisionSummary(node,current.cfg),links,...(price?[panel]:[]));
    if(!isPlaying(node)){
      const label=node.terminal==='fold'?(node.winner==null?'弃牌终局':role(node.winner)+' 赢得底池'):'摊牌终局';
      main.replaceChildren(flex('panel rwt-pad',e('strong',label),e('p','终局没有可选动作。可用上方路径返回决策节点。','muted')));
      return;
    }
    const left=e('article',null,'panel'), right=e('aside',null,'panel');
    const tabs=flex('inline-tabs',...['strategy','strategy-ev','ranges','report'].map((id,i)=>{
      const b=btn(['策略','策略 + EV','范围','树报告'][i],()=>{tab=id;if(id==='report')reportOriginNode=null;render();});b.setAttribute('aria-pressed',String(tab===id));return b;}));
    left.append(flex('panel-top',tabs,e('span','本地 CFR · 河牌','badge')));
    const hands=node.hands??[], grouped=aggregateClasses(hands,actions.length);
    let focusReportButton: HTMLButtonElement | undefined;
    if(tab==='report'){
      const report=e('div',null,'rwt-pad');
      report.append(flex('facts',e('span','OOP EV '+bb(current.oopValue)),e('span','NashConv '+bb(current.nashConv)),
        ...(current.cfg.locks?.length?[e('span','锁定约束内 NashConv '+bb(current.constrainedNashConv))]:[]),
        e('span','迭代 '+(current.iterations??current.cfg.iterations)),e('span','合法发牌 '+(current.matchups??'—'))),
        table(['节点','位置','动作数','到达权重','动作频率'],current.nodes.filter(isPlaying).map(n=>{
          const open=btn(n.id,()=>{
            if(solution!==current)return;
            reportOriginNode=n.id;tab='strategy';select(n.id);
            rail.querySelector<HTMLButtonElement>('.rwt-selected')?.focus();
          });
          open.title='查看 '+n.id+' 的策略';
          if(n.id===focusReportNode)focusReportButton=open;
          return [open,role(n.actor),n.actions.length,pct(n.reach),
            n.actions.map(a=>actionName(a)+' '+pct(a.frequency)).join(' / ')];})),
        e('p','NashConv 衡量这个有限树中双方单边最佳反应的改进量之和，不是任意尺寸扑克的可利用度。频率由当前范围和锁定设置决定。','muted'));
      left.append(report);
    }else {
      const matrix=e('div',null,'matrix');matrix.setAttribute('aria-label','多尺寸河牌手牌矩阵');
      const showEV=tab==='strategy-ev', names=actions.map(actionName);
      const max=Math.max(...[...grouped.values()].map(x=>x.reach),1e-12);
      for(const label of grid){
        const hit=grouped.get(label), x=btn(label,()=>{hand=hand===label?null:label;search='';render();},'cell'+(hit?.reach?'':' empty'));
        x.setAttribute('aria-pressed',String(hand===label));
        const f=hit?.reach?Array.from(hit.freq,a=>a/hit.reach):[];
        if(hit?.reach&&tab!=='ranges'){
          x.style.background=mixGradient(f,palette);
          x.title=label+' · '+names.map((name,i)=>name+' '+pct(f[i])).join(' / ');
        }else if(hit?.reach){
          const span=100*hit.reach/max;x.style.background='linear-gradient(90deg,#3f8d67 '+span+'%,#26382f '+span+'%)';x.title=label+' · 到达 '+pct(hit.reach);
        }
        if(showEV)showMatrixActionEV(x,label,hit,names,f);
        else if(hit?.reach)x.append(e('small',tab==='ranges'?hit.n:(f.length>1?Math.round(f.slice(1).reduce((a,b)=>a+b,0)*100):'')));
        matrix.append(x);
      }
      const legend=flex('rwt-legend',...actions.map((a,i)=>{const t=e('span',actionName(a)+'　','rwt-color');t.style.setProperty('--rwt-color',palette[i]);return t;}));
      left.append(flex('rwt-pad',legend,...(showEV?[e('p',matrixEVLegend,'rwt-legend')]:[]),matrix));
    }
    right.append(flex('panel-top',e('strong',hand?hand+' · 组合详情':'组合详情'),e('span','各动作 EV','badge')));
    const rows=hands.filter(x=>(!hand||x.hand===hand)&&(!search||x.combo.toLowerCase().includes(search)||x.hand.toLowerCase().includes(search)));
    const slice=rows.slice(0,100);
    const edit=e('input');edit.placeholder='筛选牌型 / 组合';edit.value=search;
    edit.oninput=()=>{search=edit.value.toLowerCase();render();const f=right.parentElement?.querySelector<HTMLInputElement>('input.rwt-search')??main.querySelector<HTMLInputElement>('input.rwt-search');f?.focus();f?.setSelectionRange(f.value.length,f.value.length);};
    edit.className='rwt-search';edit.setAttribute('aria-label','筛选多尺寸组合');
    right.append(flex('rwt-pad',flex('rwt-toolbar',edit,e('span',slice.length+' / '+rows.length+' 个组合','muted')),
      table(['组合','到达',...actions.map(actionName),'操作'],slice.map(h=>[h.combo,pct(h.reach),...h.frequencies.map((p,i)=>pct(p)+' / '+bb(h.ev?.[i])),
        btn(h.locked?'已锁定 · 编辑':'锁定',()=>applyLock(node,h))])),
      e('p','每个动作格显示频率 / 条件 EV。未到达组合不用于频率矩阵；显示“—”表示模型没有可定义的条件值。','muted')));
    const exportPanel=e('details',null,'rwt-range-export rwt-pad');
    exportPanel.open=exportOpen;
    exportPanel.ontoggle=()=>{if(exportPanel.isConnected)exportOpen=exportPanel.open;};
    exportPanel.append(e('summary','导出多尺寸节点范围'));
    const modes=e('select');modes.setAttribute('aria-label','多尺寸范围导出动作');
    const option=(label:string,value:string)=>{const item=e('option',label); item.value=value;return item;};
    modes.append(option('行动前范围',''),...actions.map((action,index)=>option(actionName(action),String(index))));
    modes.value=exportAction===null?'':String(exportAction);
    const scope=e('p',null,'muted'), help=e('p',null,'muted');
    const output=e('textarea');output.readOnly=true;output.spellcheck=false;output.rows=4;
    output.setAttribute('aria-label','多尺寸精确组合范围文本');
    const feedback=e('p',null,'muted');feedback.setAttribute('role','status');
    let exportRevision=0;
    const copy=btn('复制多尺寸范围',async()=>{
      let clipboard: Clipboard|undefined;
      try{clipboard=globalThis.navigator?.clipboard;}catch{}
      const request=++exportRevision, text=output.value;
      const copied=await copyClassicRange(text,clipboard);
      if(!exportPanel.isConnected||request!==exportRevision)return;
      if(copied){feedback.textContent='已复制当前精确组合范围。';return;}
      feedback.textContent='无法直接写入剪贴板，已选中文本，可按 Ctrl+C 或 Command+C 复制。';
      output.focus();output.select();
    });
    const refreshExport=()=>{
      ++exportRevision;
      const result=treeRangeExport(node,rows,current.cfg.board,poker,exportAction);
      output.value=result.text;output.hidden=!result.count;copy.disabled=!result.count;
      feedback.textContent=result.count?'':'当前动作及筛选没有可导出的已知组合。';
      const when=dirty||submit.disabled?'上次已求解配置（不使用草稿）':'已求解配置';
      scope.textContent='本地 CFR · '+when+' · '+role(node.actor)+' · '+node.id+' · '+result.count+' 个精确组合。仅导出行动方，沿用牌型与组合筛选。';
      help.textContent=(exportAction===null?'行动前的节点到达权重。':'所选动作的组合权重＝节点到达权重 × 该组合的动作频率。')+
        ' 不重新归一化，不等于单独的动作频率。精确组合:权重。';
    };
    modes.onchange=()=>{exportAction=modes.value===''?null:Number(modes.value);refreshExport();};
    exportPanel.append(modes,scope,help,output,copy,feedback);
    refreshExport();
    right.append(exportPanel);
    if(onPractice&&(node.reach??0)>0){
      const practice=btn('练习当前节点',()=>{if(!dirty&&!submit.disabled&&solution===current&&selected===node.id)onPractice({node,solution:current});});
      practice.disabled=dirty||submit.disabled;
      const handoff=flex('rwt-pad',practice);
      if(onPracticeRange&&node.actions.length>=3&&!current.cfg.locks.length){
        const range=btn('练习多动作范围',()=>{
          if(!dirty&&!submit.disabled&&solution===current&&selected===node.id)onPracticeRange({node,solution:current});
        });
        range.disabled=dirty||submit.disabled;
        handoff.append(range);
      }
      right.append(handoff);
    }
    main.replaceChildren(left,right);
    focusReportButton?.focus();
  }
  seedForm(true);refreshPresets();clear();
  return {
    open(){if(!pulled&&!solution&&!dirty){pulled=true;seedForm(false);}render();},
    revision:()=>revision,
    cancelPending,
    restore(data:TreeSolution,id:string){
      const cfg=data.cfg;
      if(!Array.isArray(cfg?.locks)||cfg.locks.length||!data.nodes.some(n=>n.id===id&&isPlaying(n)))return false;
      cancelPending();++revision;++sequence;pulled=true;dirty=false;submit.disabled=false;
      showAppliedFields(cfg);
      solution=data;selected=id;reportOriginNode=null;hand=null;search='';resetExport();tab='strategy';
      note('已恢复当时求解的多尺寸河牌节点 · '+id);
      render();return true;
    },
  };
}

/** Rebuilding a rail must not drop its focused control or reset its scroller. */
export function replaceStudyRail(rail: HTMLElement, scope: string, ...children: Node[]) {
  const active = rail.ownerDocument.activeElement;
  const key = active && rail.contains(active) ? active.getAttribute('data-rail-key') : null;
  const sameScope = rail.dataset.railScope === scope;
  const scroll = sameScope ? rail.scrollLeft : 0;
  rail.replaceChildren(...children);
  rail.dataset.railScope = scope;
  if (sameScope && key !== null) {
    const target = [...rail.querySelectorAll<HTMLButtonElement>('button[data-rail-key]')]
      .find(button => button.dataset.railKey === key && !button.disabled);
    target?.focus({ preventScroll: true });
  }
  rail.scrollLeft = scroll;
}

const actionRailButtons = (rail: HTMLElement) =>
  [...rail.querySelectorAll<HTMLButtonElement>('button[data-rail-key]')]
    .filter(button => !button.disabled && !button.hidden);

export function syncStudyActionRailTabStop(rail: HTMLElement, preferredKey: string, target?: EventTarget | null) {
  const buttons = actionRailButtons(rail);
  if(rail.dataset.railKeys==='off'){
    for(const button of buttons)button.tabIndex=0;
    return;
  }
  const active = target ?? rail.ownerDocument.activeElement;
  const chosen = buttons.find(button => button === active) ??
    buttons.find(button => button.dataset.railKey === preferredKey) ?? buttons[0];
  for (const button of buttons) button.tabIndex = button === chosen ? 0 : -1;
}

/** Navigate the visible action strip without changing the selected branch. */
export function bindStudyActionRailKeys(rail: HTMLElement) {
  function setMode(enabled:boolean){
    const previous=actionRailButtons(rail).find(button=>button.getAttribute('aria-pressed')==='true');
    rail.dataset.railKeys=enabled?'on':'off';
    rail.setAttribute('role',enabled?'toolbar':'group');
    rail.setAttribute('aria-label',enabled?'行动线（左右方向键浏览，Enter 选择）':'行动线（Tab 浏览，Enter 选择）');
    if(enabled)rail.setAttribute('aria-orientation','horizontal');
    else rail.removeAttribute('aria-orientation');
    syncStudyActionRailTabStop(rail,previous?.dataset.railKey??'');
  }
  setMode(currentStudyActionRailKeys());
  rail.addEventListener(studyActionRailKeysChange,event=>{
    const enabled=(event as CustomEvent<unknown>).detail;
    if(typeof enabled==='boolean')setMode(enabled);
  });
  rail.addEventListener('focusin', event => {
    if (actionRailButtons(rail).some(button => button === event.target))
      syncStudyActionRailTabStop(rail, '', event.target);
  });
  rail.addEventListener('keydown', event => {
    if (rail.dataset.railKeys==='off'||event.defaultPrevented||event.altKey||event.ctrlKey||event.metaKey||event.shiftKey)return;
    const buttons = actionRailButtons(rail);
    const index = buttons.findIndex(button => button === event.target);
    if (index < 0) return;
    const rtl = getComputedStyle(rail).direction === 'rtl';
    let next: number;
    switch (event.key) {
      case 'ArrowLeft': next = index + (rtl ? 1 : -1); break;
      case 'ArrowRight': next = index + (rtl ? -1 : 1); break;
      case 'Home': next = 0; break;
      case 'End': next = buttons.length - 1; break;
      default: return;
    }
    event.preventDefault();
    const target = buttons[Math.min(buttons.length - 1, Math.max(0, next))];
    if (target === buttons[index]) return;
    syncStudyActionRailTabStop(rail, '', target);
    target.focus({preventScroll: true});
    const outer = rail.getBoundingClientRect();
    const inner = target.getBoundingClientRect();
    if (inner.left < outer.left) rail.scrollLeft += inner.left - outer.left;
    else if (inner.right > outer.right) rail.scrollLeft += inner.right - outer.right;
  });
}

type MatrixCursor = { index: number };

/** Native buttons keep Enter/Space activation; arrows only move the tab stop. */
export function enableMatrixKeyboard(
  cells: readonly HTMLButtonElement[],
  columns: number,
  cursor: MatrixCursor,
  choose: (index: number) => void,
) {
  if(!cells.length)return;
  cursor.index=Math.min(cells.length-1,Math.max(0,cursor.index));
  const moveTabStop=(next:number)=>{
    cells[cursor.index].tabIndex=-1;
    cursor.index=next;
    cells[next].tabIndex=0;
  };
  cells.forEach((cell,index)=>{
    cell.tabIndex=index===cursor.index?0:-1;
    cell.onfocus=()=>moveTabStop(index);
    cell.onclick=()=>{moveTabStop(index);choose(index);};
    cell.onkeydown=event=>{
      if(event.altKey||event.ctrlKey||event.metaKey||event.shiftKey)return;
      let next=index;
      switch(event.key){
      case 'ArrowLeft': if(index%columns)next--;break;
      case 'ArrowRight': if(index%columns<columns-1&&index+1<cells.length)next++;break;
      case 'ArrowUp': if(index>=columns)next-=columns;break;
      case 'ArrowDown': if(index+columns<cells.length)next+=columns;break;
      default: return;
      }
      event.preventDefault();
      if(next!==index){moveTabStop(next);cells[next].focus();}
    };
  });
}

type LocalReportSnapshot = {
  key?: string;
  mode?: string;
  street: string;
  board: string;
  pot: number;
  bet: number;
  nashConv?: number | null;
  locked?: boolean;
  nodes?: { id: string; frequency?: number | null }[];
};

const reportBoardSize: Record<string, number> = {preflop:0,flop:3,turn:4,river:5};
const reportNodes = ['oop','ipAfterCheck','ipFacingBet','oopFacingBet'];
const reportPositions = ['BTN','UTG','HJ','CO','SB','BB'];

// A legacy summary has no recorded mode. Don't reconstruct it from matching
// board and bet sizes: its range, position and lock can be different.
export function reportOrigin(snapshot: LocalReportSnapshot, nodeId: string) {
  if ((snapshot.mode !== 'cash' && snapshot.mode !== 'custom') ||
      typeof snapshot.key !== 'string' || snapshot.key.length > 32000 ||
      !reportNodes.includes(nodeId) || !Object.hasOwn(reportBoardSize,snapshot.street)) return null;
  try {
    const cfg=JSON.parse(snapshot.key);
    if (!cfg || cfg.street !== snapshot.street || cfg.board !== snapshot.board ||
        cfg.pot !== snapshot.pot || cfg.bet !== snapshot.bet ||
        ![cfg.pot,cfg.stack,cfg.bet].every(v=>typeof v==='number'&&Number.isFinite(v)&&v>0) ||
        !Number.isInteger(cfg.iterations) || !reportPositions.includes(cfg.position) ||
        ![cfg.oop,cfg.ip].every(v=>typeof v==='string'&&v.trim())) return null;
    const board=cfg.board?cfg.board.split(' '):[];
    if(board.length!==reportBoardSize[cfg.street]||new Set(board).size!==board.length||
       !board.every((c:string)=>/^[2-9TJQKA][cdhs]$/.test(c)))return null;
    if(cfg.street==='river'){
      if(cfg.lock!==null&&(!cfg.lock||!reportNodes.includes(cfg.lock.node)||
        !Number.isFinite(cfg.lock.freq)||cfg.lock.freq<0||cfg.lock.freq>1||snapshot.mode==='cash'))return null;
      if(!!cfg.lock!==(snapshot.locked===true))return null;
    }else if(cfg.samples!==48||cfg.lock!=null||snapshot.locked===true)return null;
    return {mode:snapshot.mode,nodeId,cfg,key:snapshot.key};
  } catch { return null; }
}

// Browser snapshots are not a solved board universe; keep this an equal-weight view.
export function localReportRows(
  snapshots: LocalReportSnapshot[],
  street: string,
  nodeId: string,
  filter: { board?: string; bet?: number | null; pot?: number | null; configuration?: ReportConfiguration | null; texture?: string | null } = {},
) {
  const scoped = snapshots.flatMap(snapshot => {
    if (snapshot?.street !== street || typeof snapshot.board !== 'string' ||
      !Number.isFinite(snapshot.pot) || !Number.isFinite(snapshot.bet) || !Array.isArray(snapshot.nodes)) return [];
    const frequency = snapshot.nodes.find(node => node?.id === nodeId)?.frequency;
    if (typeof frequency !== 'number' || !Number.isFinite(frequency) || frequency < 0 || frequency > 1) return [];
    return [{
      board: snapshot.board, pot: snapshot.pot, bet: snapshot.bet, frequency,
      nashConv: snapshot.nashConv ?? null, locked: snapshot.locked === true,
      origin: reportOrigin(snapshot,nodeId),
    }];
  });
  const normalize=(value: string)=>value.trim().toLowerCase().replace(/\s+/g,'');
  const phrase=normalize(filter.board ?? '');
  const matching=scoped.filter(row =>
    (filter.bet == null || row.bet === filter.bet) &&
    (filter.pot == null || row.pot === filter.pot) &&
    (filter.configuration == null || reportConfiguration(row) === filter.configuration) &&
    (filter.texture == null || reportBoardTexture(row.board, street)?.key === filter.texture) &&
    (!phrase || normalize(row.board || '翻前').includes(phrase)),
  ).reverse();
  return {
    count: scoped.length,
    sizes: Array.from(new Set(scoped.map(row=>row.bet))).sort((a,b)=>a-b),
    rows: matching,
    mean: matching.length ? matching.reduce((sum,row)=>sum+row.frequency,0)/matching.length : null,
  };
}

type ReportRow = ReturnType<typeof localReportRows>['rows'][number];
type ReportConfiguration = 'locked' | 'unlocked' | 'unverified';

function reportConfiguration(row: {origin: ReturnType<typeof reportOrigin>; locked: boolean}): ReportConfiguration {
  return row.origin ? row.locked ? 'locked' : 'unlocked' : 'unverified';
}

// Group configurations without assuming the same board means the same sample.
export function localReportGroups(rows: readonly ReportRow[], street: string) {
  const groups = new Map<string, {
    pot: number; bet: number; configuration: ReportConfiguration;
    boards: Set<string>; sum: number; count: number;
  }>();
  for (const row of rows) {
    const configuration = reportConfiguration(row);
    const key = JSON.stringify([row.pot, row.bet, configuration]);
    const g = groups.get(key) ?? {
      pot: row.pot, bet: row.bet, configuration, boards: new Set<string>(), sum: 0, count: 0,
    };
    groups.set(key, g);
    const board = row.board.trim().toLowerCase().split(/\s+/);
    if (board.length === reportBoardSize[street] && board.length >= 3 && new Set(board).size === board.length
      && board.every(c => /^[2-9tjqka][cdhs]$/.test(c))) {
      // Flop cards are unordered; turn/river order is part of the public trace.
      g.boards.add([...board.slice(0,3).sort(),...board.slice(3)].join(' '));
    }
    g.sum += row.frequency;
    g.count++;
  }
  return [...groups.values()]
    .map(({boards,sum,...group}) => ({...group,boardCount:boards.size,mean:sum/group.count}))
    .sort((a,b) => a.pot-b.pot || a.bet-b.bet || a.configuration.localeCompare(b.configuration));
}


// Only fixed labels and derived numbers leave the local report. Do not export
// raw boards, browser filter text, ranges, or saved configuration keys.
export function localReportGroupsCsv(
  groups: ReturnType<typeof localReportGroups>, street: string, nodeId: string,
  matchedRecords: number, nodeRecords: number,
) {
  const header='street,node_id,starting_pot_bb,bet_size_bb,configuration,group_records,distinct_board_paths,matched_records,node_records,mean_secondary_action_frequency_ratio';
  const rows=groups.map(g=>[
    Object.hasOwn(reportBoardSize,street)?street:'', reportNodes.includes(nodeId)?nodeId:'',
    g.pot, g.bet, g.configuration, g.count, street==='preflop'?'':g.boardCount,
    matchedRecords, nodeRecords, g.mean,
  ].join(','));
  return [header,...rows].join('\r\n')+'\r\n';
}


/** Reports is a route, not a replacement for the active Study workspace view. */
export function classicStudyView(view: string, route: string) {
  return route === 'reports' ? 'reports' : view;
}

/** Arrow travel is manual: a native button still activates only on Enter/Space. */
export function bindStudyViewKeys(group: HTMLElement, selector: string) {
  group.addEventListener('keydown', event => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || event.defaultPrevented) return;
    const buttons = [...group.querySelectorAll<HTMLButtonElement>(selector)].filter(button => !button.disabled && !button.hidden);
    const current = buttons.indexOf(event.target as HTMLButtonElement);
    if (current < 0) return;
    const rtl = getComputedStyle(group).direction === 'rtl';
    let next: number;
    switch (event.key) {
      case 'Home': next = 0; break;
      case 'End': next = buttons.length - 1; break;
      case 'ArrowLeft': next = (current + (rtl ? 1 : -1) + buttons.length) % buttons.length; break;
      case 'ArrowRight': next = (current + (rtl ? -1 : 1) + buttons.length) % buttons.length; break;
      default: return;
    }
    event.preventDefault();
    buttons[next].focus();
  });
}

/** Texture uses only the observed board, not hole cards or model configuration. */
export function reportBoardTexture(board: string, street: string) {
  const expected = street === 'flop' ? 3 : street === 'turn' ? 4 : 0;
  if (!expected) return null;
  const cards = board.trim().toLowerCase().split(/\s+/);
  if (cards.length !== expected || new Set(cards).size !== expected ||
      !cards.every(card => /^[2-9tjqka][cdhs]$/.test(card))) return null;
  const suits = new Set(cards.map(card => card[1])).size;
  const paired = new Set(cards.map(card => card[0])).size < expected;
  return {key: (paired ? 'paired-' : 'unpaired-') + suits,
    label: (paired ? '有公共牌同点数' : '无公共牌同点数') + ' · ' + suits + ' 种花色'};
}

export function localReportTextures(rows: readonly ReportRow[], street: string) {
  const groups = new Map<string,{key:string;label:string;count:number;sum:number}>();
  let unclassified = 0;
  for (const row of rows) {
    const texture = reportBoardTexture(row.board, street);
    if (!texture) { unclassified++; continue; }
    const group = groups.get(texture.key) ?? {...texture,count:0,sum:0};
    group.count++;
    group.sum += row.frequency;
    groups.set(texture.key,group);
  }
  return {unclassified, groups:[...groups.values()].sort((a,b)=>a.key.localeCompare(b.key))
    .map(({sum,...group})=>({...group,mean:sum/group.count}))};
}
