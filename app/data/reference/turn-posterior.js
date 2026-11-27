import {cards,cardText,parseRange} from '../public/poker.js';

const compatible=(a,b)=>a.a!==b.a&&a.a!==b.b&&a.b!==b.a&&a.b!==b.b;
const combo=h=>cardText(h.a)+cardText(h.b);
const blocks=(a,b,c)=>c===a.a||c===a.b||c===b.a||c===b.b;
const canonical=(s)=>{
  if(typeof s!=='string'||s.length>48)throw Error('必须提供两张底牌，例如 AsKd。');
  const ids=cards(s);
  if(ids.length!==2)throw Error('必须提供两张底牌，例如 AsKd。');
  return ids.sort((a,b)=>a-b).map(cardText).join('');
};
const dealCard=(action)=>{
  if(Number.isInteger(action.card)&&cardText(action.card)!=null)return action.card;
  const ids=cards(action.card??String(action.key).replace(/^deal:/,''));
  if(ids.length!==1)throw Error('机会节点没有有效的河牌。');
  return ids[0];
};

function orderedPath(solution,nodeId){
  const nodes=new Map(solution.nodes.map(node=>[node.id,node]));
  if(!nodes.has(solution.root)||!nodes.has(nodeId))throw Error('转河树中找不到该节点。');
  const parents=new Map();
  for(const node of solution.nodes)for(const [i,a] of node.actions.entries()){
    if(parents.has(a.child))throw Error('求解树中一个节点有多个上级。');
    parents.set(a.child,{node,a,i});
  }
  const path=[],seen=new Set();
  let here=nodeId;
  while(here!==solution.root){
    if(seen.has(here))throw Error('求解树路径中存在循环。');
    seen.add(here);
    const step=parents.get(here);
    if(!step)throw Error('目标节点没有通往起点的路径。');
    const {node,a,i}=step;
    if(node.kind==='chance'){
      const candidates=node.actions.map(dealCard);
      if(new Set(candidates).size!==candidates.length)throw Error('机会节点的候选牌重复。');
      path.push({...step,candidates,selected:candidates[i]});
    }else if(node.kind==='decision'&&(node.actor===0||node.actor===1)){
      path.push({...step,policy:new Map(node.hands.map(h=>[h.combo,h.frequencies?.[i]]))});
    }else throw Error('求解树路径节点类型无效。');
    here=node.id;
  }
  return path.reverse();
}

/** Exact reach under the returned average strategy. Neither a Bayesian
 * independence approximation nor a property of the training iterations.
 */
export function turnPosterior(solution,nodeId,{limit=50,oop,ip,pair,sample}={}){
  if(!solution?.cfg||!Array.isArray(solution.nodes))throw Error('需要有效的转河求解结果。');
  if(!Number.isInteger(limit)||limit<0||limit>500)throw Error('显示行数须为 0–500 的整数。');
  if(sample!=null&&(!Number.isFinite(sample)||sample<0||sample>=1))throw Error('抽样分位数须在 [0,1) 内。');
  const sampling=sample==null?null:[];
  const filters=[oop==null?null:canonical(oop),ip==null?null:canonical(ip)];
  if(pair!=null&&(!pair||Array.isArray(pair)||typeof pair!=='object'))throw Error('底牌配对格式无效。');
  const traceKey=pair==null?null:[canonical(pair.oop),canonical(pair.ip)];
  const board=cards(solution.cfg.board),path=orderedPath(solution,nodeId);
  const ranges=[parseRange(solution.cfg.oop,board),parseRange(solution.cfg.ip,board)];
  if(ranges.some(a=>!a.length))throw Error('双方至少各需一组未被牌面阻断的底牌。');
  const scaled=ranges.map(range=>{
    const scale=range.reduce((m,h)=>Math.max(m,h.w),0);
    return range.map(h=>({...h,combo:combo(h),weight:h.w/scale}));
  });
  const sums=new Float64Array(path.length+1);
  const marg=[new Map(),new Map()];
  const rows=[];
  let compatiblePairs=0,pairsTotal=0,matchingPairs=0, traced;
  for(const a of scaled[0])for(const b of scaled[1]){
    if(!compatible(a,b))continue;
    const w=a.weight*b.weight;
    if(w===0)continue;
    compatiblePairs++;
    const recordTrace=traceKey!=null&&traceKey[0]===a.combo&&traceKey[1]===b.combo;
    const traceSteps=recordTrace?[]:null;
    const products=[1,1,1];
    let mass=w;
    sums[0]+=mass;
    for(const [i,s] of path.entries()){
      const {node,a:edge}=s;
      let factor,reason, legalCards;
      if(node.kind==='chance'){
        legalCards=s.candidates.reduce((n,c)=>n+Number(!blocks(a,b,c)),0);
        if(!legalCards)throw Error('该底牌配对没有合法河牌。');
        const blocked=blocks(a,b,s.selected);
        factor=blocked?0:1/legalCards;
        if(blocked)reason='blocked-card';
        products[2]*=factor;
      }else{
        factor=s.policy.get(node.actor===0?a.combo:b.combo);
        if(!Number.isFinite(factor)||factor<0||factor>1+1e-12){
          if(mass>0)throw Error('求解结果缺少可达组合的动作概率。');
          reason='unavailable-off-path-policy';
          factor=null;
        }
        if(products[node.actor]!=null)products[node.actor]=factor==null?null:products[node.actor]*factor;
        if(factor===0)reason='zero-action';
      }
      mass=mass===0?0:mass*factor;
      sums[i+1]+=mass;
      if(traceSteps)traceSteps.push({nodeId:node.id,child:edge.child,actor:node.actor,key:edge.key,
        label:edge.label,factor,...(legalCards===undefined?{}:{legalCards}),reason:reason??null,priorWeightedReach:mass});
    }
    if(recordTrace)traced={oop:a.combo,ip:b.combo,compatible:true,prior:w,priorWeightedReach:mass,steps:traceSteps};
    if(!(mass>0))continue;
    pairsTotal++;
    if(sampling)sampling.push({oop:a.combo,ip:b.combo,mass});
    marg[0].set(a.combo,(marg[0].get(a.combo)??0)+mass);
    marg[1].set(b.combo,(marg[1].get(b.combo)??0)+mass);
    if((filters[0]&&filters[0]!==a.combo)||(filters[1]&&filters[1]!==b.combo))continue;
    matchingPairs++;
    if(limit)rows.push({oop:a.combo,ip:b.combo,prior:w,posterior:mass,actionOOP:products[0],actionIP:products[1],chance:products[2]});
  }
  const base=sums[0],weight=sums.at(-1);
  if(!(base>0))throw Error('没有合法的双方底牌配对。');
  if(traceKey&&!traced)traced={oop:traceKey[0],ip:traceKey[1],compatible:false,reason:'not-in-compatible-prior',
    prior:0,priorWeightedReach:0,posterior:weight>0?0:null,steps:[]};
  if(traced?.compatible){
    traced.prior/=base;
    traced.posterior=weight>0?traced.priorWeightedReach/weight:null;
    traced.priorWeightedReach/=base;
    for(const step of traced.steps)step.priorWeightedReach/=base;
  }
  const sortBy=(field)=>(a,b)=>b[field]-a[field]||(a.combo??a.oop).localeCompare(b.combo??b.oop)||String(a.ip).localeCompare(String(b.ip));
  const marginal=(side)=>[...marg[side]].map(([combo,m])=>({combo,probability:m/weight})).sort(sortBy('probability'));
  let sampled;
  if(sampling?.length){
    let remaining=sample*weight;
    const draw=sampling.find(x=>(remaining-=x.mass)<0)??sampling.at(-1);
    sampled={oop:draw.oop,ip:draw.ip,posterior:draw.mass/weight};
  }
  return {nodeId,reach:weight/base,zeroReach:weight===0,compatiblePairs,pairsTotal,matchingPairs,
    rows:rows.sort(sortBy('posterior')).slice(0,limit).map(x=>({...x,prior:x.prior/base,posterior:x.posterior/weight,
      marginalProduct:(marg[0].get(x.oop)/weight)*(marg[1].get(x.ip)/weight)})),
    marginals:{oop:marginal(0),ip:marginal(1)},
    path:path.map(({node,a},i)=>({nodeId:node.id,child:a.child,actor:node.actor,key:a.key,label:a.label,
      fromReach:sums[i]/base,toReach:sums[i+1]/base,conditional:sums[i]>0?sums[i+1]/sums[i]:null})),
    ...(traced?{traced}:{}),...(sampling?{sampled:sampled??null}:{})};
}
