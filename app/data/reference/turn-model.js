// Two-street public topology for equal-stack heads-up Hold'em.
// Private-card blockers are applied by the CFR engine, not the public tree.
import {cardText,deck} from '../public/poker.js';
import {buildRiverTree} from './river-model.js';

const MAX_NODES=4096, MAX_SIZES=16;
const validCard=c=>Number.isInteger(c)&&c>=0&&c<deck.length;
function checkSizes(list,stack,description){
  if(!Array.isArray(list)||list.length>MAX_SIZES||Array.from(list).some(x=>!Number.isFinite(x)||x<=0||x>stack)){
    throw Error(description+'应为不超过初始有效筹码的正数数组，最多 '+MAX_SIZES+' 档。');
  }
}
export function buildTurnTree(raw){
  if(!raw||typeof raw!=='object'||Array.isArray(raw))throw Error('需要转牌下注树参数。');
  const {board,pot,stack,turnBets=[],turnRaises=[],riverBets=[],riverRaises=[],turnMaxRaises=0,riverMaxRaises=0,riverDeck}=raw;
  if(!Array.isArray(board)||board.length!==4||Array.from(board).some(c=>!validCard(c))||new Set(board).size!==4)throw Error('转牌必须是四张不重复的有效公共牌。');
  if(!Number.isFinite(stack)||stack<=0||stack>100000)throw Error('有效筹码须为正且不超过 100000 BB。');
  if(!Number.isInteger(riverMaxRaises)||riverMaxRaises<0||riverMaxRaises>3)throw Error('河牌加注次数上限须为 0–3 的整数。');
  checkSizes(riverBets,stack,'河牌下注档位');
  checkSizes(riverRaises,stack,'河牌加注到的总额档位');
  const banned=new Set(board);
  const candidates=riverDeck===undefined?deck.map((_,i)=>i).filter(i=>!banned.has(i)):riverDeck;
  if(!Array.isArray(candidates)||!candidates.length||Array.from(candidates).some(c=>!validCard(c)||banned.has(c))||new Set(candidates).size!==candidates.length){
    throw Error('候选河牌必须非空、互不重复，且不能包含任一转牌公共牌。');
  }
  const turn=buildRiverTree({pot,stack,betSizes:turnBets,raiseSizes:turnRaises,maxRaises:turnMaxRaises});
  const templates=new Map(), nodes=[];
  const same=(n,base)=>n.invested.map(i=>base+i);
  function push(n){
    if(nodes.length>=MAX_NODES)throw Error('转牌到河牌下注树过大，请减少尺寸或加注层数。');
    nodes.push(n);
  }
  function template(remaining){
    let t=templates.get(remaining);
    if(!t){
      // BuildRiverTree's pot argument is only validated, never determines its
      // actions. The true enlarged pot is attached to each copied node below.
      const trim=list=>[...new Set(list.map(x=>Math.min(x,remaining)))];
      t=buildRiverTree({pot,stack:remaining,betSizes:trim(riverBets),raiseSizes:trim(riverRaises),maxRaises:riverMaxRaises});
      templates.set(remaining,t);
    }
    return t;
  }
  for(const n of turn.nodes){
    if(n.actor!==null){
      push({...n,kind:'decision',street:'turn',pot,stack});
    }else if(n.terminal==='fold'){
      push({...n,kind:'terminal',street:'turn',pot,stack});
    }else{
      // Both players have committed exactly the same amount when the street
      // ends by a call or two checks. All-in still reveals the river.
      const closed=n.invested[0], residualPot=pot+2*closed, residualStack=stack-closed;
      const deal=candidates.map((card,k)=>({key:'deal:'+cardText(card),label:cardText(card),child:n.id+'.'+k,amount:0,card}));
      push({id:n.id,actor:null,kind:'chance',street:'turn',invested:[...n.invested],actions:deal,pot:residualPot,stack:residualStack});
      const t=residualStack?template(residualStack):null;
      for(const chance of deal){
        const river=chance.card;
        if(!t){
          push({id:chance.child,actor:null,kind:'terminal',street:'river',invested:[closed,closed],actions:[],terminal:'showdown',winner:null,river,pot:residualPot,stack:0});
          continue;
        }
        const rename=id=>chance.child+id.slice(t.root.length);
        for(const v of t.nodes){
          push({...v,id:rename(v.id),invested:same(v,closed),
            actions:v.actions.map(a=>({...a,child:rename(a.child)})),
            kind:v.actor===null?'terminal':'decision',street:'river',river,pot:residualPot,stack:residualStack});
        }
      }
    }
  }
  return {root:turn.root,nodes};
}
