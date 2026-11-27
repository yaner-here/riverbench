import {cards,cardText,handClass,parseRange,score} from '../public/poker.js';
import {normalizeFlopRunout,prepareFlopChance} from './flop-chance.js';
import {buildFlopTree} from './flop-model.js';
import {indexPublicTree,solvePublicTreeWithWasm} from './public-tree-wasm.js';

export const version='flop-turn-river-joint-cfr-wasm-1';
const MAX_COMBOS=16,MAX_WORK=35e6,MAX_PAIR_NODES=400000,MAX_HAND_ACTIONS=250000;
const compatible=(a,b)=>a.a!==b.a&&a.a!==b.b&&a.b!==b.a&&a.b!==b.b;
const explicit=/^(?:(?:[2-9tjqka]|10)[shdc♠♥♦♣]){2}(?::[^:]+)?$/i;

function range(input,board){
  if(typeof input!=='string'||input.length>1024)throw Error('仅支持双方明确指定的底牌组合。');
  const tokens=input.trim().split(/[\s,;]+/).filter(Boolean);
  if(!tokens.length||tokens.length>MAX_COMBOS||!tokens.every(s=>explicit.test(s))){
    throw Error('仅支持每方 1–16 个明确底牌组合，例如 AsAh KsKd:0.5。');
  }
  const r=parseRange(input,board);
  if(!r.length)throw Error('双方至少需一个未被牌面阻断且权重为正的组合。');
  const scale=r.reduce((m,h)=>Math.max(m,h.w),0);
  for(const h of r)h.w/=scale;
  return r;
}

// Library-only prototype. The reduced runout deck is a small-test fixture,
// not an approximation advertised as the full-deck game.
export function solveFlop(raw,{runoutDeck,expandedTree=false}={}){
  if(!raw||typeof raw!=='object'||Array.isArray(raw))throw Error('需要翻牌求解参数。');
  const {board,candidates}=normalizeFlopRunout(cards(raw.board),runoutDeck);
  const iterations=raw.iterations??350;
  if(!Number.isInteger(iterations)||iterations<20||iterations>2000)throw Error('翻牌原型支持 20–2000 次迭代。');
  const ranges=[range(raw.oop,board),range(raw.ip,board)], [A,B]=ranges;
  const S=candidates.length,pairBound=A.length*B.length;
  let work;
  const tree=buildFlopTree({...raw,board,runoutDeck:candidates},{expandedTree,beforeExpand(topology){
    // Bound all Cartesian pairs, including incompatible ones, and count
    // every action slot (even if that particular hand is publicly blocked).
    const {nodes,edges,decisionEdges}=topology;
    const handActions=A.length*decisionEdges[0]+B.length*decisionEdges[1];
    const pairNodes=pairBound*nodes;
    work=(nodes+edges+handActions)*pairBound*iterations+pairBound*S*S;
    const budget={
      work, maxWork:MAX_WORK, pairNodes, maxPairNodes:MAX_PAIR_NODES,
      handActions, maxHandActions:MAX_HAND_ACTIONS, nodes, edges,
      pairBound, runoutCandidates:S, iterations,
    };
    if(work>MAX_WORK||pairNodes>MAX_PAIR_NODES||handActions>MAX_HAND_ACTIONS){
      throw Object.assign(Error(`三街 CFR 超出本机工作量上限（估算工作量 ${work} / ${MAX_WORK}，配对节点 ${pairNodes} / ${MAX_PAIR_NODES}，手牌动作槽 ${handActions} / ${MAX_HAND_ACTIONS}）；请缩小明确底牌范围、减少下注／加注尺寸或降低迭代次数。`),
        {code:'FLOP_CFR_BUDGET',details:budget});
    }
  }});
  const ix=new Int16Array(52).fill(-1);
  for(let i=0;i<S;i++)ix[candidates[i]]=i;
  const na=[],nb=[],ww=[],weights=[];
  let normalization=0,min=Infinity,max=0;
  const delta=new Int8Array(pairBound*S*S);
  for(let i=0;i<A.length;i++)for(let j=0;j<B.length;j++){
    const a=A[i],b=B[j],w=a.w*b.w;
    if(!w||!compatible(a,b))continue;
    const aa=[a.a,a.b],bb=[b.a,b.b],chance=prepareFlopChance({board,runoutDeck:candidates},aa,bb),legal=chance.cards;
    const m=ww.length,base=m*S*S;
    na.push(i);nb.push(j);ww.push(w);weights.push(chance);normalization+=w;
    min=Math.min(min,legal.length*(legal.length-1));max=Math.max(max,legal.length*(legal.length-1));
    for(let x=0;x<legal.length;x++)for(let y=x+1;y<legal.length;y++){
      const turn=legal[x],river=legal[y],f=[...board,turn,river];
      const d=Math.sign(score([...f,...aa])-score([...f,...bb]));
      delta[base+ix[turn]*S+ix[river]]=d;
      delta[base+ix[river]*S+ix[turn]]=d;
    }
  }
  if(!normalization)throw Error('双方范围没有可同时发出的底牌。');
  for(let m=0;m<ww.length;m++)ww[m]/=normalization;

  const {nodes,root}=indexPublicTree(tree,ranges);
  for(const n of nodes)if(n.street==='river')n.runoutIndex=ix[n.turn]*S+ix[n.river];
  const qProb=(m,n,k)=>n.street==='flop'?weights[m].turnProbability(n.actions[k].card):weights[m].riverProbability(n.turn,n.actions[k].card);
  const pot=raw.pot;
  const terminal=(n,m)=>n.terminal==='fold'?(n.winner===0?1:-1)*(pot/2+n.invested[1-n.winner]):
    delta[m*S*S+n.runoutIndex]*(pot/2+n.invested[0]);
  const {nashConv,oopValue}=solvePublicTreeWithWasm({nodes,root,rangeSizes:[A.length,B.length],na,nb,ww,iterations,qProb,terminal});
  const out=nodes.map(n=>{
    const {id,actor,kind,street,invested,pot,stack,reach}=n;
    const common={id,actor,kind,street,board:n.board.map(cardText),invested,pot,stack,reach};
    if(kind==='terminal')return {...common,terminal:n.terminal,winner:n.winner,actions:[],hands:[]};
    if(kind==='chance')return {...common,nextStreet:n.nextStreet,actions:n.actions.map((a,k)=>({...a,card:cardText(a.card),frequency:reach?n.actionReach[k]/reach:null})),hands:[]};
    const totals=new Float64Array(n.nk);
    const hands=ranges[actor].flatMap((h,k)=>{
      if(n.board.includes(h.a)||n.board.includes(h.b))return [];
      const cf=n.cfReach[k],w=n.actualReach[k],st=k*n.nk;
      const frequencies=Array.from(n.p.subarray(st,st+n.nk));
      for(let a=0;a<n.nk;a++)totals[a]+=w*frequencies[a];
      return [{combo:cardText(h.a)+cardText(h.b),hand:handClass(h.a,h.b),reach:w,frequencies,ev:cf>0?Array.from(n.ev.subarray(st,st+n.nk),x=>x/cf):null,counterfactualReach:cf}];
    });
    return {...common,actions:n.actions.map((a,k)=>({...a,frequency:reach?totals[k]/reach:null})),hands};
  });
  return {version,street:'flop',provenance:'本地双人三街联合 CFR 原型，误差只评估指定下注树与范围',
    root:tree.root,iterations,matchups:ww.length,runoutCandidates:S,legalRunoutsPerMatchup:{min,max},work,nashConv,oopValue,nodes:out};
}
