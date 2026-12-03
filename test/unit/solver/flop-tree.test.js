import {test,expect} from 'bun:test';
import {cards} from '../../../app/data/public/poker.js';
import {buildFlopTree} from '../../../app/data/reference/flop-model.js';

const board=cards('As Kd 7c');
const base={board,pot:20,stack:35};
const small={...base,runoutDeck:cards('2s 2h 3d')};

function walk(tree,...keys){
  const by=new Map(tree.nodes.map(n=>[n.id,n]));
  let n=by.get(tree.root);
  for(const key of keys){
    const a=n.actions.find(x=>x.key===key);
    if(!a)throw Error('Missing '+key+' at '+n.id);
    n=by.get(a.child);
  }
  return n;
}

test('standard deck exposes 49 public turn cards and 48 ordered river cards under each turn',()=>{
  const t=buildFlopTree(base);
  const turn=walk(t,'check','check');
  expect(turn).toMatchObject({kind:'chance',street:'flop',nextStreet:'turn',board,pot:20,stack:35,invested:[0,0]});
  expect(turn.actions).toHaveLength(49);
  let ordered=0;
  const pos=new Map(t.nodes.map((n,i)=>[n.id,i]));
  expect(pos.size).toBe(t.nodes.length);
  expect(t.nodes).toHaveLength(3+49*(3+48*3));
  for(const n of t.nodes){
    for(const a of n.actions)if(!(pos.get(a.child)>pos.get(n.id)))throw Error('Not topological at '+n.id);
    if(n.kind==='chance'&&n.street==='turn'){
      expect(n.actions).toHaveLength(48);
      expect(n.actions.every(a=>!n.board.includes(a.card))).toBe(true);
      expect(new Set(n.actions.map(a=>a.card)).size).toBe(48);
    }
    if(n.street==='river'&&n.terminal==='showdown'){
      if(new Set(n.board).size!==5||n.board[3]!==n.turn||n.board[4]!==n.river)throw Error('Invalid board at '+n.id);
      ordered++;
    }
  }
  expect(ordered).toBe(49*48);
  expect(turn.actions.every(a=>!board.includes(a.card))).toBe(true);
  expect(walk(t,'check','check','deal:2s','check','check','deal:2h').board).toEqual([...board,...cards('2s 2h')]);
  expect(walk(t,'check','check','deal:2h','check','check','deal:2s').board).toEqual([...board,...cards('2h 2s')]);
});

test('two calls carry total contributions and per-street pot/stack; new action amounts are incremental for that street',()=>{
  const t=buildFlopTree({...small,flopBets:[8],turnBets:[12],riverBets:[16,30]});
  const f=['bet:8','call'];
  expect(walk(t,...f)).toMatchObject({street:'flop',kind:'chance',invested:[8,8],pot:36,stack:27});
  expect(walk(t,...f,'deal:2s')).toMatchObject({street:'turn',kind:'decision',invested:[8,8],pot:36,stack:27});
  const startRiver=[...f,'deal:2s','bet:12','call'];
  const chance=walk(t,...startRiver);
  expect(chance).toMatchObject({kind:'chance',street:'turn',nextStreet:'river',invested:[20,20],pot:60,stack:15});
  expect(chance.actions.map(x=>x.key)).toEqual(['deal:2h','deal:3d']);
  const r=walk(t,...startRiver,'deal:3d');
  expect(r.actions).toMatchObject([{key:'check',amount:0},{key:'bet:15',amount:15,label:'全下 15'}]);
  expect(walk(t,...startRiver,'deal:3d','bet:15','call')).toMatchObject({terminal:'showdown',invested:[35,35],pot:60,stack:15});
});
test('folds stop immediately; a flop all-in reveals two cards with no intervening betting',()=>{
  const t=buildFlopTree({...small,flopBets:[8,35],turnBets:[12],riverBets:[15]});
  expect(walk(t,'bet:8','fold')).toMatchObject({street:'flop',terminal:'fold',winner:0,invested:[8,0],actions:[]});
  expect(walk(t,'bet:8','call','deal:2s','bet:12','fold')).toMatchObject({street:'turn',terminal:'fold',invested:[20,8],actions:[]});
  const allIn=['bet:35','call'];
  expect(walk(t,...allIn)).toMatchObject({street:'flop',kind:'chance',pot:90,stack:0});
  expect(walk(t,...allIn,'deal:2s')).toMatchObject({street:'turn',kind:'chance',actor:null,pot:90,stack:0,invested:[35,35]});
  expect(walk(t,...allIn,'deal:2s','deal:3d')).toMatchObject({street:'river',terminal:'showdown',pot:90,stack:0,invested:[35,35],actions:[]});
});

test('decimal flop commitment followed by a capped turn all-in still skips river betting',()=>{
  const t=buildFlopTree({...small,stack:0.11,flopBets:[0.04],turnBets:[0.11],riverBets:[0.11]});
  const line=['bet:0.04','call','deal:2s'];
  const turn=walk(t,...line);
  const allIn=turn.actions.find(a=>a.key.startsWith('bet:'));
  expect(allIn.amount).toBe(0.11-0.04);
  const close=['call','deal:3d'];
  expect(walk(t,...line,allIn.key,...close)).toMatchObject({terminal:'showdown',street:'river',stack:0,invested:[0.11,0.11],actions:[]});
});

test('validates public cards and sizes and bounds large public expansion',()=>{
  for(const x of [{board:[0,0,1]},{board:Array(3)},{runoutDeck:[0,0]},{runoutDeck:[0,board[0]]},{runoutDeck:[0]},
    {runoutDeck:Array(2)},{flopBets:null},{flopBets:[36]},{turnBets:Array(1)},{riverMaxRaises:4},{pot:100001}]){
    expect(()=>buildFlopTree({...small,...x})).toThrow();
  }
  expect(()=>buildFlopTree({...base,flopBets:[8],turnBets:[8],riverBets:[8]})).toThrow(/节点上限/);
  const t=buildFlopTree({...small,pot:100000,stack:100000,flopBets:[35000],turnBets:[10000]});
  expect(walk(t,'bet:35000','call','deal:2s','bet:10000','call','deal:2h')).toMatchObject({pot:190000,stack:55000});
});

test('template preflight matches materialized public counts across bet, raise and all-in closing paths',()=>{
  const board=cards('2c 7d Jc'), runoutDeck=cards('3c 4d 5h 6s');
  const x={board,runoutDeck,pot:10,stack:0.6,
    flopBets:[0.3,0.6],flopRaises:[0.6],flopMaxRaises:1,turnBets:[0.2,0.4],riverBets:[0.1,0.6]};
  let plan;
  const tree=buildFlopTree(x,{beforeExpand:p=>{plan=p;}});
  const counts={nodes:tree.nodes.length,edges:0,decisionEdges:[0,0]};
  for(const n of tree.nodes){
    counts.edges+=n.actions.length;
    if(n.kind==='decision')counts.decisionEdges[n.actor]+=n.actions.length;
  }
  expect(plan).toEqual(counts);
  expect(tree.nodes.some(n=>n.kind==='chance'&&n.stack===0)).toBe(true);
});

test('public topology limit reports a lower bound without admitting expansion',()=>{
  let admitted=false;
  const options={beforeExpand:()=>{admitted=true;}};
  try {
    buildFlopTree({board:cards('2c 7d Jc'),pot:10,stack:25,turnBets:[4],riverBets:[5]},options);
    throw Error('expected topology refusal');
  } catch(error){
    expect(error.code).toBe('FLOP_TOPOLOGY_LIMIT');
    expect(error.details.maxNodes).toBe(32768);
    expect(error.details.nodesAtLeast).toBeGreaterThan(error.details.maxNodes);
    expect(admitted).toBe(false);
  }
});

// Independent path enumeration in integer chips. No materialized tree,
// template cache, or production chance/raise helpers are used by this oracle.
function enumerateSmallFlop(config,stack,cardCount){
  const totals={nodes:0,edges:0,decisionEdges:[0,0]};
  function close(street,remaining,available){
    totals.nodes++;
    if(street===2)return;
    for(let card=0;card<available;card++){
      totals.edges++;
      begin(street+1,remaining,available-1);
    }
  }
  function begin(street,remaining,available){
    if(remaining===0){close(street,0,available);return;}
    const [bets,raises,raiseCap]=config[street];
    const sizes=xs=>Array.from(new Set(xs.map(x=>Math.min(x,remaining))));
    function action(actor,fn){
      totals.edges++;
      totals.decisionEdges[actor]++;
      fn();
    }
    function turn(actor,own,other,priorCheck,lastFull,raisesUsed){
      totals.nodes++;
      if(own===other){
        action(actor,()=>priorCheck?close(street,remaining,available):turn(1-actor,0,0,true,0,0));
        for(const target of sizes(bets))action(actor,()=>turn(1-actor,0,target,false,target,0));
      }else{
        action(actor,()=>{totals.nodes++;}); // fold resolves without runout
        action(actor,()=>close(street,remaining-other,available));
        // In a heads-up game a short raise can only be all-in; the next
        // actor cannot raise it further because no effective stack remains.
        if(raisesUsed<raiseCap&&other<remaining)
          for(const target of sizes(raises))
            if(target>other&&(target>=other+lastFull||target===remaining))
              action(actor,()=>turn(1-actor,other,target,false,target-other,raisesUsed+1));
      }
    }
    turn(0,0,0,false,0,0);
  }
  begin(0,stack,cardCount);
  return totals;
}

test('independent path enumeration agrees with preflight through full and short all-in raises',()=>{
  const deck=cards('2s 2h 3d 4c');
  const fixtures=[
    [[[],[],0],[[2],[5,8],2],[[3],[6,8],2]],
    [[[2,3,8],[4,5,8],3],[[2,4,8],[4,8],1],[[2,8],[5,8],1]],
    [[[3],[5,8],0],[[8],[8],3],[[3,4,8],[6,8],3]],
    [[[2,2,5],[4,7,8],2],[[2,3],[4,5,8],2],[[2],[4,6,8],3]],
  ];
  for(const [index,config] of fixtures.entries()){
    const runoutDeck=deck.slice(0,2+index%2),expected=enumerateSmallFlop(config,8,runoutDeck.length);
    const raw={...base,stack:8,runoutDeck};
    for(const [i,street] of ['flop','turn','river'].entries()){
      const [bets,raises,maxRaises]=config[i];
      Object.assign(raw,{[street+'Bets']:bets,[street+'Raises']:raises,[street+'MaxRaises']:maxRaises});
    }
    const t=buildFlopTree(raw,{beforeExpand:result=>expect(result).toEqual(expected)});
    expect(t.nodes.length).toBe(expected.nodes);
    expect(expected.edges).toBe(expected.nodes-1);
  }
});
