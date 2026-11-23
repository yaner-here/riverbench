// Public topology only, not a strategy solution. As with buildTurnTree,
// private-card blockers and chance probabilities belong to the solver.
import {cardText,deck} from './poker.js';
import {buildRiverTree} from './river-tree.js';

const STREETS=['flop','turn','river'];
const MAX_NODES=32768, MAX_SIZES=16, MAX_BB=100000;
const validCard=c=>Number.isInteger(c)&&c>=0&&c<deck.length;
const bb=x=>Number.isFinite(x)&&x>0&&x<=MAX_BB;
const validCards=(list,min,max)=>Array.isArray(list)&&list.length>=min&&list.length<=max&&
  Array.from(list).every(validCard)&&new Set(list).size===list.length;

export function buildFlopTree(raw){
  if(!raw||typeof raw!=='object'||Array.isArray(raw))throw Error('需要翻牌下注树参数。');
  const {board,pot,stack,runoutDeck}=raw;
  if(!validCards(board,3,3))throw Error('翻牌必须是三张不重复的有效公共牌。');
  if(!bb(pot)||!bb(stack))throw Error('初始底池和有效筹码须为正，且不得超过 100000 BB。');
  const banned=new Set(board);
  const candidates=runoutDeck===undefined?deck.map((_,i)=>i).filter(i=>!banned.has(i)):runoutDeck;
  if(!validCards(candidates,2,49)||candidates.some(c=>banned.has(c))){
    throw Error('候选发牌至少需要两张不重复的有效牌，且不能包含翻牌。');
  }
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
  const nodes=[],templates=STREETS.map(()=>new Map());
  const add=n=>{
    if(nodes.length===MAX_NODES)throw Error('完整翻牌至河牌公共树超出节点上限；请减少下注尺寸或加注层数。');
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
