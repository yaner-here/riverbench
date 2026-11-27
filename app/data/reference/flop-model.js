// Public topology only, not a strategy solution. As with buildTurnTree,
// private-card blockers and chance probabilities belong to the solver.
import {cardText} from '../public/poker.js';
import {normalizeFlopRunout} from './flop-chance.js';
import {buildRiverTree} from './river-model.js';

const STREETS=['flop','turn','river'];
const DEFAULT_MAX_NODES=32768, EXPANDED_MAX_NODES=65536, MAX_SIZES=16, MAX_BB=100000;
const bb=x=>Number.isFinite(x)&&x>0&&x<=MAX_BB;

export function buildFlopTree(raw,{expandedTree=false,beforeExpand}={}){
  if(!raw||typeof raw!=='object'||Array.isArray(raw))throw Error('需要翻牌下注树参数。');
  const {pot,stack,runoutDeck}=raw,{board,candidates}=normalizeFlopRunout(raw.board,runoutDeck);
  if(!bb(pot)||!bb(stack))throw Error('初始底池和有效筹码须为正，且不得超过 100000 BB。');
  const spec=STREETS.map(street=>{
    const option=(suffix,fallback)=>raw[street+suffix]===undefined?fallback:raw[street+suffix];
    const betSizes=option('Bets',[]),raiseSizes=option('Raises',[]),maxRaises=option('MaxRaises',0);
    if(![betSizes,raiseSizes].every(list=>Array.isArray(list)&&list.length<=MAX_SIZES&&
       Array.from(list).every(x=>Number.isFinite(x)&&x>0&&x<=stack))){
      throw Error('每街下注和加注尺寸须为正且不超过初始有效筹码，各最多 16 档。');
    }
    if(!Number.isInteger(maxRaises)||maxRaises<0||maxRaises>3)throw Error('每街加注次数上限须为 0–3 的整数。');
    return {betSizes,raiseSizes,maxRaises};
  });
  if(typeof expandedTree!=='boolean')throw Error('扩展公共树开关须为布尔值。');
  const maxNodes=expandedTree?EXPANDED_MAX_NODES:DEFAULT_MAX_NODES;
  const nodes=[],templates=STREETS.map(()=>new Map());
  const topologyLimit=nodesAtLeast=>Object.assign(
    Error(`完整翻牌至河牌公共树超出节点上限（至少 ${nodesAtLeast} / ${maxNodes}）；请减少下注尺寸或加注层数。`),
    {code:'FLOP_TOPOLOGY_LIMIT',details:{nodesAtLeast,maxNodes}});
  const add=n=>{
    if(nodes.length===maxNodes)throw topologyLimit(maxNodes+1);
    nodes.push(n);
  };
  function template(i,remaining){
    const cache=templates[i];
    if(!cache.has(remaining)){
      const {betSizes,raiseSizes,maxRaises}=spec[i];
      const trim=list=>[...new Set(list.map(x=>Math.min(x,remaining)))];
      // The single-street builder validates pot but does not use it to choose
      // actions; the actual (possibly >100000 BB) pot is attached to each node.
      cache.set(remaining,buildRiverTree({pot,stack:remaining,betSizes:trim(betSizes),raiseSizes:trim(raiseSizes),maxRaises}));
    }
    return cache.get(remaining);
  }
  // At a fixed street and remaining stack the public topology is invariant
  // over the actual public cards. Only chance fan-out matters here: S then
  // S-1. Use the same single-street templates and all-in transitions as grow.
  const sizes=STREETS.map(()=>new Map());
  function measure(i,remaining){
    const cache=sizes[i];
    if(cache.has(remaining))return cache.get(remaining);
    const counts={nodes:0,edges:0,decisionEdges:[0,0]};
    const addClose=streetCommitment=>{
      counts.nodes++;
      if(i===2)return;
      const branches=candidates.length-i,next=measure(i+1,remaining-streetCommitment);
      counts.nodes+=branches*next.nodes;
      counts.edges+=branches*(1+next.edges);
      for(let a=0;a<2;a++)counts.decisionEdges[a]+=branches*next.decisionEdges[a];
    };
    if(remaining===0)addClose(0);
    else for(const n of template(i,remaining).nodes){
      if(n.terminal==='showdown'&&i<2)addClose(n.invested[0]);
      else {
        counts.nodes++;
        counts.edges+=n.actions.length;
        if(n.actor!==null)counts.decisionEdges[n.actor]+=n.actions.length;
      }
      if(counts.nodes>maxNodes)throw topologyLimit(counts.nodes);
    }
    if(counts.nodes>maxNodes)throw topologyLimit(counts.nodes);
    cache.set(remaining,counts);
    return counts;
  }
  const topology=measure(0,stack);
  beforeExpand?.(topology);

  function grow(i,root,publicCards,committed,streetPot,remaining){
    const street=STREETS[i],turn=publicCards[3],river=publicCards[4];
    const state={street,board:publicCards,...(i>0?{turn}:{}),...(i===2?{river}:{})};
    function close(id,streetCommitment){
      // Subtract amounts local to this street to make a called all-in exactly
      // zero even when adding two decimal BB contributions would round up.
      const nextStack=remaining-streetCommitment;
      const closed=nextStack===0?stack:committed+streetCommitment;
      const invested=[closed,closed],nextPot=pot+2*closed;
      if(i===2){
        add({id,...state,kind:'terminal',actor:null,invested,actions:[],terminal:'showdown',winner:null,pot:streetPot,stack:remaining});
        return;
      }
      const available=i===0?candidates:candidates.filter(c=>c!==turn);
      const actions=available.map((card,k)=>({key:'deal:'+cardText(card),label:cardText(card),child:id+'.'+k,amount:0,card}));
      add({id,...state,kind:'chance',actor:null,invested,actions,nextStreet:STREETS[i+1],pot:nextPot,stack:nextStack});
      for(const a of actions)grow(i+1,a.child,[...publicCards,a.card],closed,nextPot,nextStack);
    }
    // All-in runouts keep both chance nodes but never add betting decisions.
    if(remaining===0){close(root,0);return;}
    const t=template(i,remaining),rename=id=>root+id.slice(t.root.length);
    for(const n of t.nodes){
      const id=rename(n.id),invested=n.invested.map(x=>x===remaining?stack:committed+x);
      if(n.terminal==='showdown'&&i<2){close(id,n.invested[0]);continue;}
      add({...n,...state,id,invested,kind:n.actor===null?'terminal':'decision',pot:streetPot,stack:remaining,
        actions:n.actions.map(a=>({...a,child:rename(a.child)}))});
    }
  }
  grow(0,'r',[...board],0,pot,stack);
  return {root:'r',nodes};
}
