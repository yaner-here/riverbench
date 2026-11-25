type Street = 'flop' | 'turn' | 'river';
type Suit = 's' | 'h' | 'd' | 'c';
type Card = `${string}${Suit}`;
type Seat = 0 | 1;
type Action = { child: string; card?: Card; label: string; frequency: number | null };
type Hand = { combo: string; frequencies: number[]; ev: (number | null)[] | null };
type PublicNode = {
  id: string;
  street: Street;
  board: Card[];
  pot: number;
  stack: number;
  invested: [number, number];
  actions: Action[];
} & (
  | { kind: 'decision'; actor: Seat; hands: Hand[] }
  | { kind: 'chance'; cardsInTree: number }
  | { kind: 'terminal'; terminal: 'fold' | 'showdown'; winner?: Seat }
);

type Sample = {
  root: string;
  nodes: PublicNode[];
  cfg: { oop: string; ip: string; turnBets: number[]; riverBets: number[] };
  cacheHit?: boolean;
  fullNodeCount: number;
  iterations: number;
  nashConv: number;
};

type Variant = 'turn-bet' | 'turn-river-bet';

type SampleApi = (route: 'solve-flop-sample', body: { variant?: Variant }) => Promise<Sample>;

const labels={flop:'翻牌',turn:'转牌',river:'河牌'};
const suits={s:'♠',h:'♥',d:'♦',c:'♣'};
const e=<K extends keyof HTMLElementTagNameMap>(tag:K,text?:string|null,cls?:string)=>{
  const node=document.createElement(tag);
  if(text!=null)node.textContent=text;
  if(cls)node.className=cls;
  return node;
};
const box=(cls:string,...nodes:Node[])=>{const out=e('div',null,cls);out.append(...nodes);return out;};
const button=(text:string,fn:()=>void,cls?:string)=>{const b=e('button',text,cls);b.type='button';b.onclick=fn;return b;};
const isFiniteNumber=(x:unknown):x is number=>typeof x==='number'&&Number.isFinite(x);
const percent=(f:unknown)=>isFiniteNumber(f)?(f*100).toFixed(2)+'%':'—';
const bb=(x:unknown)=>isFiniteNumber(x)?x.toFixed(3)+' BB':'—';
const formatCard=(c:Card)=>c[0]+suits[c[1] as Suit];
const row=(tag:'td'|'th',items:string[])=>{const tr=e('tr');tr.append(...items.map(x=>e(tag,x)));return tr;};

// Node IDs encode child indices and can change between variant trees. Rebuild
// using strict public state/action identity only, never by ID or nearest size.
function sharedSamplePath(previous:Map<string,PublicNode>,path:string[],next:Map<string,PublicNode>,root:string){
  const samePublic=(a:PublicNode|undefined,b:PublicNode|undefined)=>{
    if(!a||!b||a.kind!==b.kind||a.street!==b.street||a.pot!==b.pot||a.stack!==b.stack||
      a.board.length!==b.board.length||a.board.some((card,i)=>card!==b.board[i])||
      a.invested.some((value,i)=>value!==b.invested[i]))return false;
    if(a.kind==='decision'&&b.kind==='decision')return a.actor===b.actor;
    if(a.kind==='terminal'&&b.kind==='terminal')return a.terminal===b.terminal&&a.winner===b.winner;
    return true;
  };
  const rebuilt=[root];
  if(!samePublic(previous.get(path[0]),next.get(root)))return rebuilt;
  for(let i=1;i<path.length;i++){
    const old=previous.get(path[i-1])?.actions.find(a=>a.child===path[i]);
    if(!old)break;
    const candidates=next.get(rebuilt.at(-1)!)?.actions.filter(a=>old.card!==undefined
      ?a.card===old.card
      :a.card===undefined&&a.label===old.label)??[];
    if(candidates.length!==1||!samePublic(previous.get(path[i]),next.get(candidates[0].child)))break;
    rebuilt.push(candidates[0].child);
  }
  return rebuilt;
}

export function mountFlopStudy(host:HTMLElement,{api}:{api:SampleApi}){
  let solution:Sample|null=null;
  let index=new Map<string,PublicNode>(),path:string[]=[];
  const message=e('p','尚未求解。','status');message.setAttribute('role','status');
  const surface=e('div');
  const load=async (variant?:Variant)=>{
    if(solve.disabled)return;
    solve.disabled=solveTurn.disabled=solveBoth.disabled=true;
    message.textContent='正在本机求解标准牌堆…';message.classList.remove('bad');
    try{
      const result=await api('solve-flop-sample',variant?{variant}:{});
      const next=new Map(result.nodes.map(n=>[n.id,n]));
      if(!next.has(result.root))throw Error('示例没有根节点。');
      const oldSteps=Math.max(0,path.length-1);
      const restored=keepPath.checked&&solution&&oldSteps>0;
      const nextPath=restored?sharedSamplePath(index,path,next,result.root):[result.root];
      solution=result;index=next;path=nextPath;render(restored?true:false);
      const shared=nextPath.length-1;
      const update=!restored?'':shared===oldSteps?' · 已保留 '+shared+' 步公共行动与发牌；策略为新模型。'
        :' · 新模型只匹配前 '+shared+' / '+oldSteps+' 步，已停在最后可匹配的公共节点。';
      message.textContent=(result.cacheHit?'命中本机缓存':'本次本机求解')+' · '+result.fullNodeCount.toLocaleString()+' 个完整树节点 · '+result.iterations+' 次迭代 · NashConv '+bb(result.nashConv)+update;
    }catch(err){
      message.textContent='没有拿到新解：'+(err instanceof Error?err.message:String(err))+(solution?'。仍显示上一次成功结果。':'。');message.classList.add('bad');
    }finally{solve.disabled=solveTurn.disabled=solveBoth.disabled=false;}
  };
  const solve=button('求解三街示例 · 河牌下注',()=>load(),'primary');
  const solveTurn=button('求解三街示例 · 转牌下注',()=>load('turn-bet'));
  const solveBoth=button('求解三街示例 · 转河双街下注',()=>load('turn-river-bet'));
  const keepPath=e('input');keepPath.type='checkbox';keepPath.checked=true;
  keepPath.setAttribute('aria-label','切换示例时保留可匹配的行动线');
  const keepLabel=e('label');keepLabel.append(keepPath,e('span','切换示例时保留可匹配的行动线'));
  host.append(box('panel detail-pad',e('p','STUDY / THREE-STREET CFR SAMPLE','eyebrow'),e('h2','翻牌 → 转牌 → 河牌联合求解示例'),
    e('p','固定双人范围与公开示范牌线。标准牌堆参与求解，但界面只展示一张转牌、一张河牌，保留它们在原树中的真实条件频率。翻牌只可过牌；转牌下注 4 BB、河牌下注 5 BB，可分别开启或同时开启，不允许加注。双街示例仅迭代 35 次，不是高精度解；NashConv 只对应当前固定范围与下注树。此处不能自定义。','muted'),
    box('toolbar',solve,solveTurn,solveBoth,keepLabel),message,surface));

  function render(focusHeading=false){
    const current=solution,n=index.get(path[path.length-1]);
    if(!current||!n)throw Error('示例牌路中缺少节点。');
    const back=button('上一步',()=>{path.pop();render();});
    back.disabled=path.length<=1;
    const home=button('回到翻牌起点',()=>{path=[current.root];render();});
    home.disabled=path.length<=1;
    const cb=box('cards',...n.board.map(c=>{const face=e('span',formatCard(c),'card');face.setAttribute('data-suit',c[1]);return face;}));
    const heading=e('h3',labels[n.street]+(n.kind==='chance'?' · 公开发牌':n.kind==='decision'?' · '+(n.actor===0?'OOP':'IP')+' 行动':' · 结算'));
    heading.tabIndex=-1;
    const ranges=e('p','固定范围：OOP '+current.cfg.oop+'；IP '+current.cfg.ip+'。','muted');
    const pot=e('p',(n.kind==='chance'?'结算本街后底池 ':'本街起始底池 ')+bb(n.pot)+' · 有效筹码 '+bb(n.stack)+' · 双方从翻牌起点已投入 '+n.invested.map(bb).join(' / ')+'。','muted');
    const steps=e('ol');
    for(let i=1;i<path.length;i++){
      const from=index.get(path[i-1]),a=from?.actions.find(x=>x.child===path[i]);
      if(!from||!a)throw Error('示例牌路中缺少动作。');
      steps.append(e('li',labels[from.street]+'：'+(a.card?'发出 '+formatCard(a.card):a.label)));
    }
    const controls=box('toolbar',...n.actions.map(a=>button(
      (a.card?'发出 '+formatCard(a.card):a.label)+' · '+percent(a.frequency),
      ()=>{path.push(a.child);render();},
    )));
    const terminal=(n:Extract<PublicNode,{kind:'terminal'}>)=>e('p',n.terminal==='fold'?'弃牌结束 · '+(n.winner===0?'OOP':'IP')+' 获胜。':'摊牌结束 · 顺序与底牌范围取自本次联合解。','muted');
    const dealers=(n:Extract<PublicNode,{kind:'chance'}>)=>e('p','只展示固定发牌，其余 '+(n.cardsInTree-1)+' 张公共候选在此处省略；条件频率不重新归一化。','muted');
    function table(n:Extract<PublicNode,{kind:'decision'}>){
      const t=e('table',null,'data-table'),h=e('thead'),b=e('tbody');
      h.append(row('th',['底牌',...n.actions.map(a=>a.label+' · 频率 / EV')]));
      for(const x of n.hands)b.append(row('td',[x.combo,...x.frequencies.map((f,i)=>percent(f)+' / '+bb(x.ev?.[i]))]));
      t.append(h,b);
      return box('scroll',t);
    }
    const chosen=e('p','当前解：转牌'+(current.cfg.turnBets.length?'下注 4 BB':'过牌')+'，河牌'+(current.cfg.riverBets.length?'下注 5 BB':'过牌')+'。','muted');
    surface.replaceChildren(heading,cb,pot,ranges,chosen,box('toolbar',back,home),...(path.length>1?[steps]:[]),
      controls,n.kind==='decision'?table(n):n.kind==='chance'?dealers(n):terminal(n));
    if(focusHeading)heading.focus();
  }
  return {open:()=>solve.focus()};
}
