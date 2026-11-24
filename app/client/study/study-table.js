// Classic Study browses independent two-player spots rather than a continuous hand.
// Do not read the historical rail selections to infer accounting for the selected node.
const boardCount={preflop:0,flop:3,turn:4,river:5};
const positions=new Set(['UTG','HJ','CO','BTN','SB','BB']);
const actors={oop:'oop',ipAfterCheck:'ip',ipFacingBet:'ip',oopFacingBet:'oop'};
const knownPositive=n=>Number.isFinite(n)&&n>0;

export function classicTableState({street,cfg,id,board=[],terminal=false}){
  const count=Object.hasOwn(boardCount,street)?boardCount[street]:0;
  const actor=terminal||!Object.hasOwn(actors,id)?null:actors[id];
  const openingPot=knownPositive(cfg?.pot)?cfg.pot:null;
  const effective=knownPositive(cfg?.stack)?cfg.stack:null;
  const preflop=street==='preflop';
  const bet=cfg?.bet;
  const facing=id==='ipFacingBet'||id==='oopFacingBet';
  // The two-action postflop model defines a single fresh bet, not a raise-to amount.
  // The preflop policy does not allocate the posted blinds per seat; a raise-to
  // amount is insufficient to reconstruct the money already committed.
  const knownPayments=actor!==null&&!preflop&&(street==='flop'||street==='turn'||street==='river')&&
    (!facing||(knownPositive(bet)&&effective!==null&&bet<=effective));
  const paid=knownPayments?(facing?(actor==='oop'?[0,bet]:[bet,0]):[0,0]):[null,null];
  const currentPot=knownPayments&&openingPot!==null?openingPot+paid[0]+paid[1]:null;
  const call=knownPayments&&facing?bet:null;
  const seats=['oop','ip'].map((side,i)=>({
    label:preflop?(i===0?(positions.has(cfg?.position)?cfg.position:'本方'):'另一方'):side.toUpperCase(),
    active:side===actor,
    committed:paid[i],
    // The local river abstraction uses equal starting stacks. The effective
    // stack alone cannot give the actual amount held by each other seat.
    remaining:street==='river'&&effective!==null&&paid[i]!==null?effective-paid[i]:null,
  }));
  return {
    board:board.length>=count?board.slice(0,count):[],
    terminal:!!terminal,preflop,actor,openingPot,effective,seats,
    currentPot,call,potOdds:call!==null&&currentPot!==null?call/(currentPot+call):null,
  };
}
