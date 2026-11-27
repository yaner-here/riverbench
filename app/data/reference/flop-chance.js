// Pair-conditioned public cards for a heads-up flop-root game. No betting
// policy is assumed; a future CFR engine can use the same conditional weights.
import {deck,score} from '../public/poker.js';

const validCard=c=>Number.isInteger(c)&&c>=0&&c<deck.length;
const validCards=(list,min,max)=>Array.isArray(list)&&list.length>=min&&list.length<=max&&
  Array.from(list).every(validCard)&&new Set(list).size===list.length;

export function normalizeFlopRunout(board,runoutDeck){
  if(!validCards(board,3,3))throw Error('翻牌必须是三张不重复的有效公共牌。');
  const banned=new Set(board);
  const candidates=runoutDeck===undefined?deck.map((_,i)=>i).filter(i=>!banned.has(i)):runoutDeck;
  if(!validCards(candidates,2,49)||candidates.some(c=>banned.has(c))){
    throw Error('候选发牌至少需要两张不重复的有效牌，且不能包含翻牌。');
  }
  return {board:[...board],candidates:[...candidates]};
}

export function prepareFlopChance({board,runoutDeck},oop,ip){
  const base=normalizeFlopRunout(board,runoutDeck);
  if(!validCards(oop,2,2)||!validCards(ip,2,2)||new Set([...base.board,...oop,...ip]).size!==7){
    throw Error('双方底牌须各有两张有效牌，不能与公共牌或对方底牌冲突。');
  }
  const blocked=new Set([...oop,...ip]);
  const cards=Object.freeze(base.candidates.filter(c=>!blocked.has(c)));
  const count=cards.length;
  if(count<2)throw Error('该底牌配对在候选牌堆中不足两张合法发牌。');
  const legal=new Set(cards);
  const turnWeight=1/count,riverWeight=1/(count-1);
  // Blocked turn branches cannot be reached; do not normalize their children.
  const turnProbability=card=>legal.has(card)?turnWeight:0;
  const riverProbability=(turn,card)=>turn!==card&&legal.has(turn)&&legal.has(card)?riverWeight:0;
  return {cards,turnProbability,riverProbability};
}

// Rolls a fixed private pair to showdown with no further decisions. This is
// equity, not a strategic EV for a line in which more betting is permitted.
export function flopCheckdownEquity(config,oop,ip){
  const chance=prepareFlopChance(config,oop,ip);
  let wins=0,losses=0,ties=0;
  for(const turn of chance.cards)for(const river of chance.cards){
    if(turn===river)continue;
    const b=[...config.board,turn,river],a=score([...b,...oop]),p=score([...b,...ip]);
    if(a>p)wins++;else if(a<p)losses++;else ties++;
  }
  const runouts=wins+losses+ties;
  return {wins,losses,ties,runouts,equity:(wins+ties/2)/runouts};
}
