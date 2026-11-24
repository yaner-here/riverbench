import {solveFlop,version} from './solver-flop.js';

export const flopSampleVersion=version+'-study-demo-1';
export const flopSampleConfig=Object.freeze({
  board:'2c 7d Jc',oop:'AsAh:0.35 3s3h',ip:'KsKh QsQh:0.65',pot:10,stack:25,
  flopBets:Object.freeze([]),turnBets:Object.freeze([]),riverBets:Object.freeze([5]),iterations:100,
});
export const flopTurnBetSampleConfig=Object.freeze({
  ...flopSampleConfig,turnBets:Object.freeze([4]),riverBets:Object.freeze([]),
});
const flopTurnRiverSampleConfig=Object.freeze({
  ...flopSampleConfig,turnBets:Object.freeze([4]),iterations:35,
});
const route=Object.freeze(['3c','Qd']);
export function requireFixedFlopSample(body){
  const keys=Object.keys(body);
  if(keys.length===0)return flopSampleConfig;
  if(keys.length===1&&keys[0]==='variant'&&body.variant==='turn-bet')return flopTurnBetSampleConfig;
  if(keys.length===1&&keys[0]==='variant'&&body.variant==='turn-river-bet')return flopTurnRiverSampleConfig;
  throw Error('仅支持内置示例，不接受自定义范围、下注、牌面或候选牌堆。');
}

export function solveFlopStudySample(cfg){
  // Solve standard full chance, not the shown runout alone. The API response
  // contains only the selected view branches, so it need not serialize the
  // other thousands of branches or pretend the displayed deal has probability 1.
  const {nodes:full,...meta}=solveFlop(cfg,{expandedTree:cfg===flopTurnRiverSampleConfig});
  const tree=new Map(full.map(n=>[n.id,n])),nodes=[];
  function pick(id){
    const node=tree.get(id);
    const cardsInTree=node.kind==='chance'?node.actions.length:undefined;
    const actions=cardsInTree===undefined?node.actions:node.actions.filter(a=>a.card===route[node.street==='flop'?0:1]);
    if(cardsInTree!==undefined&&actions.length!==1)throw Error('固定示例牌面不在实际求解树中。');
    nodes.push({...node,actions,...(cardsInTree===undefined?{}:{cardsInTree})});
    for(const action of actions)pick(action.child);
  }
  pick(meta.root);
  return {...meta,cfg,displayedRunout:route,fullNodeCount:full.length,nodes};
}
