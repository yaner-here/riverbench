import {cards,cardText,parseRange,score} from '../../../data/public/poker.js';

const sideName=['oop','ip'];
const bounded=v=>typeof v==='number'&&Number.isFinite(v);
const precision=1e-8;
const boardText=xs=>xs.map(cardText);
const compatible=(a,b)=>a.every(x=>!b.includes(x));
const comboText=h=>boardText([...h].sort((a,b)=>a-b)).join('');
const identity=s=>JSON.stringify([s.version,s.cfg,s.root,s.iterations,s.matchups,s.nodes.length]);
const assert=(ok,msg)=>{if(!ok)throw Error(msg);};
function randomUnit(random) {
  const v=random();
  assert(bounded(v)&&v>=0&&v<1,'随机源须返回 [0, 1) 范围内的有限数。');
  return v;
}
function draw(rows,weight,random){
  let total=rows.reduce((s,r)=>s+weight(r),0);
  assert(total>0&&bounded(total),'此节点没有可抽取的正概率分支。');
  const v=randomUnit(random)*total;
  let sum=0,last=null;
  for(const r of rows){
    const w=weight(r);
    if(w>0){last=r;sum+=w;if(v<sum)return r;}
  }
  return last;
}
function dataset(solution){
  assert(solution&&Array.isArray(solution.nodes)&&solution.cfg&&typeof solution.root==='string','未找到转河求解结果。');
  const base=cards(solution.cfg.board),pot=solution.cfg.pot,stack=solution.cfg.stack;
  assert(base.length===4&&bounded(pot)&&pot>0&&bounded(stack)&&stack>0,'此求解结果不是有效的转河树。');
  const nodes=new Map(solution.nodes.map(n=>[n.id,n]));
  assert(nodes.has(solution.root)&&nodes.size===solution.nodes.length,'求解树缺少唯一根节点。');
  return {base,pot,stack,nodes};
}
function startPairs(solution,d,node,posterior){
  if(posterior==null){
    assert(node.id===solution.root,'从非根节点开始需要完整联合后验，而非单边范围。');
    const ranges=sideName.map(s=>parseRange(solution.cfg[s],d.base));
    const maxima=ranges.map(xs=>xs.reduce((m,x)=>Math.max(m,x.w),0));
    const pairs=[];
    for(const a of ranges[0])for(const b of ranges[1]){
      const oop=[a.a,a.b],ip=[b.a,b.b];
      if(!compatible(oop,ip))continue;
      const w=(a.w/maxima[0])*(b.w/maxima[1]);
      if(w>0)pairs.push({oop,ip,w});
    }
    return pairs;
  }
  const presampled=posterior.sampled!=null;
  assert(posterior.nodeId===node.id&&(presampled?posterior.rows===undefined&&typeof posterior.sampled==='object':Array.isArray(posterior.rows))&&(!bounded(posterior.reach)||posterior.reach>0),
    '联合后验不属于当前节点，或该节点不可达。');
  const blocked=d.base.concat(node.river?cards(node.river):[]);
  const positive=[],unique=new Set(),ranges=sideName.map(s=>new Set(parseRange(solution.cfg[s],blocked).map(h=>comboText([h.a,h.b]))));
  let mass=0;
  for(const row of (presampled?[posterior.sampled]:posterior.rows)){
    const w=row.posterior;
    assert(bounded(w)&&w>=0&&w<=1+precision,'联合后验权重无效。');
    if(w===0){assert(!presampled,'已经抽中的配对不能为零后验概率。');continue;}
    const oop=cards(row.oop), ip=cards(row.ip);
    const a=comboText(oop),b=comboText(ip),key=a+':'+b;
    assert(oop.length===2&&ip.length===2&&compatible(oop,ip)&&compatible(oop,blocked)&&compatible(ip,blocked)&&ranges[0].has(a)&&ranges[1].has(b)&&!unique.has(key),
      '联合后验包含不合法的底牌配对。');
    unique.add(key);mass+=w;positive.push({oop,ip,w});
  }
  // A UI preview may list just the top rows. Sampling it would silently bias practice.
  if(!presampled)assert(Math.abs(mass-1)<=precision,'仅返回了部分配对；训练需要总概率为 1 的完整后验，或后端已从完整分布抽出的配对。');
  return positive;
}
function look(d,id){const n=d.nodes.get(id);assert(n,'训练引用了未知的下注树节点。');return n;}
function publicBoard(d,node){return node.river?d.base.concat(cards(node.river)):d.base;}
function layout(d,node){
  assert(Array.isArray(node.invested)&&node.invested.length===2&&node.invested.every(x=>bounded(x)&&x>=0&&x<=d.stack+precision),'筹码记录无效。');
  const invested=node.invested.slice();
  return {board:boardText(publicBoard(d,node)),street:node.street,pot:d.pot+invested[0]+invested[1],
    stacks:invested.map(x=>Math.max(0,d.stack-x)),invested};
}
function policy(node,privateCards){
  const h=node.hands?.find(x=>x.combo===comboText(privateCards));
  assert(h&&Array.isArray(h.frequencies)&&h.frequencies.length===node.actions.length&&h.frequencies.every(p=>bounded(p)&&p>=0&&p<=1+precision)
     &&Math.abs(h.frequencies.reduce((s,p)=>s+p,0)-1)<=precision,'当前底牌缺少有效的求解策略。');
  return h;
}
function finish(d,node,session){
  const bc=publicBoard(d,node);
  let winner=node.winner;
  if(node.terminal==='showdown'){
    assert(bc.length===5&&compatible(session.pair[0],bc)&&compatible(session.pair[1],bc),'摊牌缺少一张合法的河牌。');
    const [x,y]=session.pair.map(h=>score([...bc,...h]));
    winner=x===y?null:x>y?0:1;
  }else assert(node.terminal==='fold'&&(winner===0||winner===1),'未知结算类型。');
  const invested=layout(d,node).invested, matched=Math.min(...invested);
  if(node.terminal==='showdown')assert(Math.abs(invested[0]-invested[1])<=precision,'摊牌时双方投入不相等。');
  const finalPot=d.pot+2*matched;
  // This is the same symmetric pot baseline used by solveTurn terminal EVs.
  const payoff=winner==null?0:(winner===session.hero?1:-1)*finalPot/2;
  const refund=invested.map(x=>x-matched);
  const afterStacks=invested.map((x,i)=>d.stack-x+refund[i]+(winner==null?finalPot/2:winner===i?finalPot:0));
  return {reason:node.terminal,winner,payoff,netFromStart:payoff+d.pot/2,finalPot,refund,afterStacks};
}
function advance(d,session,action,random){
  const q={...session,history:session.history.slice()};
  let armed=action!=null, steps=0;
  while(true){
    assert(++steps<=d.nodes.size+1,'训练树出现了循环。');
    const node=look(d,q.nodeId);
    if(node.kind==='terminal'){
      assert(!armed,'手牌已结束，不能提交动作。');
      q.result=finish(d,node,q);return q;
    }
    const current=layout(d,node);
    const isChance=node.kind==='chance', isHero=node.kind==='decision'&&node.actor===q.hero;
    let selected,frequency=null,chanceProbability=null,ev=null,bestEV=null,loss=null;
    if(isHero){
      if(!armed)return q;
      const expected=typeof action==='string'?node.id:action.nodeId;
      const key=typeof action==='string'?action:action.key;
      assert(expected===node.id,'动作属于上一节点，请刷新当前选择。');
      const index=node.actions.findIndex(a=>a.key===key);
      assert(index>=0,'当前没有这个合法动作。');
      armed=false;
      selected=node.actions[index];
      const own=policy(node,q.pair[q.hero]);
      frequency=own.frequencies[index];
      if(Array.isArray(own.ev)&&own.ev.length===node.actions.length&&own.ev.every(bounded)){
        ev=own.ev[index];bestEV=Math.max(...own.ev);loss=Math.max(0,bestEV-ev);
      }
    }else if(isChance){
      assert(!armed,'等待自动发牌时不能提交玩家动作。');
      const known=[...d.base,...q.pair[0],...q.pair[1]];
      const legal=node.actions.filter(a=>{
        const c=cards(a.card);return c.length===1&&!known.includes(c[0]);
      });
      assert(legal.length>0,'当前两手底牌没有可发的河牌。');
      selected=legal[Math.floor(randomUnit(random)*legal.length)];
      chanceProbability=1/legal.length;
      // Public action frequencies include card-removal beliefs. A dealt pair instead sees a uniform live deck.
    }else{
      assert(!armed,'等待对手行动时不能提交玩家动作。');
      assert(node.kind==='decision'&&(node.actor===0||node.actor===1),'未知的训练节点类型。');
      const villain=policy(node,q.pair[1-q.hero]);
      selected=draw(node.actions.map((a,i)=>({action:a,p:villain.frequencies[i]})),row=>row.p,random).action;
    }
    const next=look(d,selected.child), after=layout(d,next);
    q.history.push({nodeId:node.id,nextNodeId:next.id,street:current.street,board:current.board,
      pot:current.pot,stacks:current.stacks,invested:current.invested,actor:isChance?null:node.actor,
      key:selected.key,label:selected.label,amount:selected.amount,ev,bestEV,loss,frequency,chanceProbability,
      afterPot:after.pot,afterStacks:after.stacks,afterBoard:after.board,afterInvested:after.invested,afterStreet:after.street});
    q.nodeId=next.id;
  }
}
// A sampled result from the local API is already drawn from the full
// distribution. It must not be confused with a partial table of preview rows.
export function sampledSessionPosterior(nodeId,raw) {
  assert(raw?.nodeId===nodeId&&raw.sampled&&bounded(raw.sampled.posterior)&&raw.sampled.posterior>0,
    '当前线路没有可抽取的底牌配对。');
  return {nodeId,sampled:raw.sampled};
}
export function startSession({solution,hero=0,posterior,nodeId=posterior?.nodeId??solution?.root,random=Math.random}={}){
  const d=dataset(solution);
  assert((hero===0||hero===1)&&typeof random==='function','训练位置或随机源不正确。');
  const node=look(d,nodeId);
  assert((node.kind==='decision'||node.kind==='chance')&&(!bounded(node.reach)||node.reach>0),'只可从有到达概率的决策或发牌节点开始。');
  const candidates=startPairs(solution,d,node,posterior);
  const pair=posterior?.sampled?candidates[0]:draw(candidates,row=>row.w,random);
  const session={version:1,solutionId:identity(solution),startNodeId:nodeId,nodeId,hero,pair:[pair.oop,pair.ip],history:[],result:null};
  return advance(d,session,null,random);
}
function validateSession(solution,session){
  const d=dataset(solution);
  assert(session?.version===1&&session.solutionId===identity(solution),'训练属于不同的求解配置。');
  const n=look(d,session.nodeId);
  const bc=publicBoard(d,n);
  assert((session.hero===0||session.hero===1)&&Array.isArray(session.history)&&Array.isArray(session.pair)&&session.pair.length===2&&
    session.pair.every(x=>Array.isArray(x)&&x.length===2&&x.every(c=>Number.isInteger(c)&&c>=0&&c<52))&&new Set([...bc,...session.pair.flat()]).size===bc.length+4,
    '训练底牌与公共牌不相容。');
  return d;
}
export function playSession({solution,session,action,random=Math.random}={}){
  const d=validateSession(solution,session);
  assert(action!=null&&!session.result&&typeof random==='function','只可提交进行中手牌的合法动作。');
  return advance(d,session,action,random);
}
export function sessionView({solution,session}={}){
  const d=validateSession(solution,session), n=look(d,session.nodeId);
  return {nodeId:n.id,startNodeId:session.startNodeId,hero:session.hero,heroCards:boardText(session.pair[session.hero]),
    opponentCards:session.result?.reason==='showdown'?boardText(session.pair[1-session.hero]):null,...layout(d,n),
    actions:!session.result&&n.kind==='decision'&&n.actor===session.hero?n.actions.map(({key,label,amount})=>({key,label,amount})):[],
    history:session.history.map(r=>({...r,board:[...r.board],stacks:[...r.stacks],invested:[...r.invested],afterBoard:[...r.afterBoard],afterStacks:[...r.afterStacks],afterInvested:[...r.afterInvested]})),
    result:session.result?{...session.result,refund:[...session.result.refund],afterStacks:[...session.result.afterStacks]}:null,solutionNashConv:solution.nashConv??null};
}
