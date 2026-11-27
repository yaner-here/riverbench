// Public action tree for a single heads-up river with equal remaining stacks.
// All target-to sizes are commitments on this street, in BB, not increments
// over the previous bet and not percentages of the pot.
const MAX_SIZES=16, MAX_NODES=4096, MAX_BB=100000;
const upperBound=(x)=>Number.isFinite(x)&&x>0&&x<=MAX_BB;
function normalizeSizes(list,stack,label){
  if(!Array.isArray(list)||list.length>MAX_SIZES)throw Error(label+'必须是数组，最多 '+MAX_SIZES+' 档。');
  for(const size of list){
    if(!Number.isFinite(size)||size<=0||size>stack)throw Error(label+'必须为正，且不能超过有效筹码。');
  }
  return [...new Set(list)].sort((a,b)=>a-b);
}
export function buildRiverTree(raw, { potLimit = false, minBet = 1 } = {}){
  if(!raw||typeof raw!=='object'||Array.isArray(raw))throw Error('需要河牌下注树参数。');
  if(potLimit&&!upperBound(minBet))throw Error('限池下注的最小开注须为正。');
  const {pot,stack,betSizes,raiseSizes=[],maxRaises=0}=raw;
  if(!upperBound(pot)||!upperBound(stack))throw Error('底池和有效筹码须为正，且不得超过 '+MAX_BB+' BB。');
  if(!Number.isInteger(maxRaises)||maxRaises<0||maxRaises>3)throw Error('每街加注次数上限须为 0–3 的整数。');
  const bets=normalizeSizes(betSizes,stack,'下注档位');
  const raises=normalizeSizes(raiseSizes,stack,'加注到的总额档位');
  const nodes=[];
  const root='r';
  function node(id,actor,invested,terminal,winner){
    if(nodes.length>=MAX_NODES)throw Error('河牌下注树过大，请减少尺寸档位或加注上限。');
    const n={id,actor,invested,actions:[]};
    if(terminal){n.terminal=terminal;n.winner=winner;}
    nodes.push(n);
    return n;
  }
  function grow(id,actor,invested,checked,lastFullRaise,usedRaises,canRaise){
    const n=node(id,actor,invested);
    const them=1-actor, own=invested[actor], outstanding=invested[them];
    function action(key,label,amount,callback){
      const child=id+'.'+n.actions.length;
      n.actions.push({key,label,child,amount});
      callback(child);
    }
    function put(key,target,newMin,newUsed,reopen){
      const next=[...invested];next[actor]=target;
      const label=(target===stack?'全下':key==='bet'?'下注':'加注到')+' '+target;
      action(key+':'+target,label,target-own,k=>grow(k,them,next,false,newMin,newUsed,reopen));
    }
    if(own===outstanding){
      action('check','过牌',0,k=>checked?node(k,null,[...invested],'showdown',null):grow(k,them,[...invested],true,0,0,true));
      for(const target of bets){
        if(potLimit&&(target>pot+8*Number.EPSILON*pot||(target<minBet&&target!==stack)))continue;
        put('bet',target,target,0,true);
      }
      return n;
    }
    action('fold','弃牌',0,k=>node(k,null,[...invested],'fold',them));
    const called=[...invested];called[actor]=outstanding;
    action('call','跟注',outstanding-own,k=>node(k,null,called,'showdown',null));

    if(canRaise&&usedRaises<maxRaises&&outstanding<stack){
      // After matching the bet, the pot is pot + 2 * outstanding. A pot-sized
      // raise adds that amount to the bettor's current total commitment.
      const maxTarget=potLimit?pot+3*outstanding:stack;
      for(const target of raises){
        if(target<=outstanding||target>maxTarget+8*Number.EPSILON*maxTarget)continue;
        const increase=target-outstanding;
        // BB inputs include decimals; allow noise around boundaries such as
        // 0.3+0.3 vs. an explicit 0.6 target (tolerance is relative, not chip-sized).
        const full=increase+8*Number.EPSILON*Math.max(target,lastFullRaise)>=lastFullRaise;
        if(full||target===stack)put('raise',target,full?increase:lastFullRaise,usedRaises+1,full);
      }
    }
    return n;
  }
  grow(root,0,[0,0],false,0,0,true);
  return {root,nodes};
}
