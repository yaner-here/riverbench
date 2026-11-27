import {parseHistory} from './public/history.js';
import {cards,cardText,parseRange} from './public/poker.js';
import {solveTree} from './solver-tree.js';
import {solveTurn,normalizeTurn} from './solver-turn.js';
import {buildTurnTree} from './turn-tree.js';

const header=/^PokerStars (?:Zoom )?(?:Hand|Game) #([\w-]+):\s*(.*)$/i;
const numberedHeader=/^PokerStars\s+.*?\b(?:Hand|Game)\s+#/i;
const seat=/^Seat (\d+): (.+) \([\$€£]?([\d,]+(?:\.\d+)?) in chips\)( is sitting out)?$/;
const sample=`PokerStars Hand #876543210: Hold'em No Limit ($0.50/$1.00 USD) - 2025/02/08 19:01:00 ET
Table 'Workbench Demo' 2-max Seat #1 is the button
Seat 1: Hero ($100 in chips)
Seat 2: Villain ($100 in chips)
Hero: posts small blind $0.50
Villain: posts big blind $1
*** HOLE CARDS ***
Dealt to Hero [As Kd]
Hero: raises $2 to $3
Villain: calls $2
*** FLOP *** [7c 4h 2s]
Villain: checks
Hero: checks
*** TURN *** [7c 4h 2s] [Jd]
Villain: checks
Hero: checks
*** RIVER *** [7c 4h 2s Jd] [Ac]
Villain: bets $3
Hero: calls $3
*** SHOW DOWN ***
Villain: shows [Ah Qc]
Hero: shows [As Kd]
Hero collected $12 from pot
*** SUMMARY ***
Total pot $12 | Rake $0
Board [7c 4h 2s Jd Ac]
Seat 1: Hero (button) (small blind) showed [As Kd] and won ($12)
Seat 2: Villain (big blind) showed [Ah Qc] and lost
`;
// Demo values are synthetic, not published strategies.
export const analyzerSample={text:sample,oop:'AQs AQo AJs 77 44 JJ',ip:'AKs AKo AQs AQo 77 44 QQ QJs',bet:3,joint:{oop:'AhQc 7s7d',ip:'AsKd QsJs',turnBet:3,bet:3}};

const cap = 100e6;
const near=(a,b)=>Math.abs(a-b)<=Math.max(1e-8,Number.EPSILON*Math.max(Math.abs(a),Math.abs(b))*20);
const positive=(a)=>typeof a==='number'&&Number.isSafeInteger(Math.trunc(a))&&a>0;
const sum=(xs)=>[...xs].reduce((a,b)=>a+b,0);
function fail(reason){throw Error(reason)}
const num=(s)=>Number(s.replaceAll(',',''));

function blocks(text,accepted){
  const keep=new Map();
  let active=null;
  for(const [index,raw] of text.replace(/^\uFEFF/,'').split(/\r\n?|\n/).entries()){
    const line=raw.trim(), h=line.match(header);
    if(h||numberedHeader.test(line)){
      active=h&&accepted.get(h[1])===index+1?{rules:h[2],lines:[]}:null;
      if(active)keep.set(h[1],active);
    }else if(active)active.lines.push(line);
  }
  return keep;
}
function tableDetails(raw){
  const stacks=new Map(), occupied=new Map(), inactive=new Set();
  let button, total, rake, riverHeaders=0, flopHeaders=0, turnHeaders=0, summary=false;
  for(const line of raw.lines){
    if(line.startsWith('*** FLOP ***'))flopHeaders++;
    if(line.startsWith('*** TURN ***'))turnHeaders++;
    if(line.startsWith('*** RIVER ***'))riverHeaders++;
    if(line==='*** SUMMARY ***')summary=true;
    const m=line.match(seat);
    if(!summary&&m){
      const n=Number(m[1]), player=m[2], amount=num(m[3]);
      if(!positive(amount)||!Number.isSafeInteger(n)||occupied.has(n)||stacks.has(player))fail('座位或起始筹码不一致。');
      occupied.set(n,player);stacks.set(player,amount);if(m[4])inactive.add(player);
    }
    const b=line.match(/^Table .* Seat #(\d+) is the button(?:\s|$)/);
    if(b){
      if(button!=null)fail('重复的按钮位置。');
      button=Number(b[1]);
    }
    if(summary&&line.startsWith('Total pot ')){
      const t=line.match(/^Total pot [\$€£]?([\d,]+(?:\.\d+)?) \| Rake [\$€£]?([\d,]+(?:\.\d+)?)$/);
      if(!t||total!=null)fail('不支持边池、奖池扣款或无法核对的总额格式。');
      total=num(t[1]);rake=num(t[2]);
    }
  }
  if(!positive(total)||typeof rake!=='number'||rake<0||rake>total)fail('缺少可校验的底池与抽水摘要。');
  if(flopHeaders!==1||turnHeaders!==1||riverHeaders!==1)fail('缺少完整的单牌面逐街记录。');
  if(!occupied.has(button)||stacks.size<2||stacks.size>10)fail('缺少有效的座位、起始筹码或按钮位置。');
  const order=[...occupied.keys()].sort((a,b)=>a-b);
  const i=order.indexOf(button);
  return {stacks,inactive,total,rake,order:order.slice(i+1).concat(order.slice(0,i+1)).map(s=>occupied.get(s))};
}
const phases=['preflop','flop','turn','river'];
const voluntary=new Set(['fold','check','call','bet','raise']);

function reconstruct(hand, raw, joint){
  if(hand.warnings.length)fail('牌谱存在解析警告，无法可靠重建。');
  if(!raw||!/^Hold['’]?em No Limit\s*\(/i.test(raw.rules)||!hand.stakes||!hand.hero||hand.hole.length!==2||hand.board.length!==5)fail('仅支持含英雄底牌及五张公共牌的英文 PokerStars 无限注德州现金桌。');
  const {stacks,inactive,total,rake,order}=tableDetails(raw);
  const invested=new Map([...stacks.keys()].map(x=>[x,0])), collected=new Map(invested), folded=new Set(inactive);
  const remain=p=>stacks.get(p)-invested.get(p);
  let streets={};let nRaise=0, potAtRiver, effStack, first, second, heroPosition, turn;
  for(const stage of phases){
    const actions=hand.actions.filter(a=>a.street===stage);
    const paid=new Map([...stacks.keys()].map(p=>[p,0]));
    let max=0, sb=0, bb=0, cursor=order.length-1, acting=false;
    const pending=new Set(order.filter(p=>!folded.has(p)&&remain(p)>1e-8));
    if(stage==='turn'){
      const live=order.filter(p=>!folded.has(p));
      if(live.length===2&&live.includes(hand.hero)&&live.every(p=>remain(p)>1e-8))
        turn={players:live,pot:sum(invested.values()),stack:Math.min(...live.map(remain)),stacks:live.map(remain)};
    }
    if(stage==='river'){
      const only=order.filter(p=>!folded.has(p)&&remain(p)>1e-8);
      const active=order.filter(p=>!folded.has(p));
      if(only.length!==2||active.length!==2||!only.includes(hand.hero))fail('不支持河牌多人、已有全下，或英雄已弃牌。');
      [first,second]=only;heroPosition=hand.hero===first?'OOP':'IP';
      potAtRiver=sum(invested.values());effStack=Math.min(remain(first),remain(second));
    }
    streets[stage]=actions.filter(a=>voluntary.has(a.type));
    if(!streets[stage].length)fail('逐街缺少行动记录。');
    for(const a of actions){
      const {player:p,type,amount,to,allIn}=a;
      if(!stacks.has(p))fail('牌谱行动者没有座位或起始筹码。');
      if(type==='collect'){collected.set(p,collected.get(p)+amount);continue;}
      if(type==='show'||type==='muck')continue;
      if(folded.has(p)||remain(p)<-1e-8)fail('已弃牌或筹码不足的玩家仍被记为行动。');
      const already=paid.get(p);
      if(voluntary.has(type)){
        acting=true;
        const orderNow=order.slice(cursor+1).concat(order.slice(0,cursor+1));
        if(orderNow.find(x=>pending.has(x))!==p)fail('行动者与座位顺序不一致，或同一街道存在多余行动。');
        if(type==='bet'||type==='raise'){
          pending.clear();
          for(const x of order)if(x!==p&&!folded.has(x)&&remain(x)>1e-8)pending.add(x);
        }else pending.delete(p);
        cursor=order.indexOf(p);
      }
      let delta=0;
      switch(type){
        case 'ante':
          if(stage!=='preflop'||acting||!positive(amount))fail('前注金额或位置无效。');
          break;
        case 'small-blind':
        case 'big-blind':
          if(stage!=='preflop'||acting||!positive(amount))fail('盲注必须在翻前。');
          if(type==='small-blind'&&(!near(amount,hand.stakes.smallBlind)||++sb!==1))fail('小盲与标题不一致或附加盲注无法识别。');
          if(type==='big-blind'){
            if(!near(amount,hand.stakes.bigBlind)||++bb!==1)fail('大盲与标题不一致或附加盲注无法识别。');
            cursor=order.indexOf(p);
          }
          delta=amount;break;
        case 'fold':
          if(near(already,max))fail('未面对下注却弃牌，记录不完整。');
          folded.add(p);break;
        case 'check':
          if(!near(already,max))fail('面对下注却记为过牌，记录不完整。');
          break;
        case 'bet':
          if(!positive(amount)||!near(max,0))fail('下注时已有下注或金额无效。');
          delta=amount;break;
        case 'call':
          if(!positive(amount)||(!near(amount,max-already)&&!(allIn&&amount<max-already)))fail('跟注与已投入筹码不一致。');
          delta=amount;break;
        case 'raise':
          if(stage==='preflop')nRaise++;
          if(!positive(to)||!positive(amount)||!near(to-max,amount)||to<=max)fail('加注增量与 raise-to 金额不一致。');
          delta=to-already;break;
        case 'refund':{
          const nextLargest=Math.max(0,...[...paid].filter(([z])=>z!==p).map(([,val])=>val));
          if(pending.size||!positive(amount)||!near(already-nextLargest,amount))fail('未跟注退回金额与已投入筹码不一致。');
          delta=-amount;break;
        }
        default:fail('不支持额外盲注、扣款或特殊下注规则。');
      }
      const real=type==='ante'?amount:delta;
      if(real-remain(p)>1e-8||invested.get(p)+real< -1e-8)fail('筹码支出与起始筹码不一致。');
      invested.set(p,invested.get(p)+real);
      if(allIn&&!near(remain(p),0))fail('全下标志与起始筹码不一致。');
      paid.set(p,already+delta);max=Math.max(...paid.values());
    }
    if(stage==='preflop'&&(sb!==1||bb!==1))fail('未识别完整大小盲。');
    if(pending.size)fail('街道结束前仍有待行动玩家。');
    if(stage!=='river'&&[...paid].some(([p,v])=>!folded.has(p)&&!near(v,max)))fail('换街时上一街仍有未处理的下注。');
  }
  for(const a of hand.actions.filter(a=>a.street==='showdown')){
    if(!stacks.has(a.player)||!['collect','show','muck'].includes(a.type))fail('摊牌时有未支持的账目变更。');
    if(a.type==='collect')collected.set(a.player,collected.get(a.player)+a.amount);
  }
  if(!near(sum(invested.values()),total)||!near(sum(collected.values()),total-rake)||[...collected].some(([p,w])=>w>0&&folded.has(p)))fail('玩家投入、退回、实收与摘要底池不守恒。');
  const bb=hand.stakes.bigBlind, river=streets.river;
  const stats={
    pot:potAtRiver/bb,stack:effStack/bb,position:heroPosition,
    resultBB:(collected.get(hand.hero)-invested.get(hand.hero))/bb,finalPotBB:total/bb,rakeBB:rake/bb,
    potType:nRaise===0?'Limped pot':nRaise===1?'SRP':nRaise===2?'3-bet pot':nRaise===3?'4-bet pot':'5-bet+ pot',
    streetActions:Object.fromEntries(phases.map(p=>[p,streets[p].filter(a=>a.player===hand.hero).map(a=>a.type)])),
  };
  if(joint)return {...stats,replay:{turn,turnActions:streets.turn,riverActions:river,bb}};
  let steps, betAmount, requiresDecision;
  if(river[0]?.player!==first)fail('河牌首个行动与座位顺序不一致。');
  if(river[0].type==='bet'){
    betAmount=river[0].amount;steps=[['oop',1],['ipFacingBet']];requiresDecision=river[1];
    if(river.length!==2||requiresDecision?.player!==second)fail('河牌下注后只支持对手跟注或弃牌。');
  }else if(river[0].type==='check'){
    if(river[1]?.player!==second)fail('河牌过牌后行动顺序不一致。');
    if(river[1].type==='check'&&river.length===2)steps=[['oop',0],['ipAfterCheck',0]];
    else if(river[1].type==='bet'&&river.length===3&&river[2]?.player===first){
      betAmount=river[1].amount;steps=[['oop',0],['ipAfterCheck',1],['oopFacingBet']];requiresDecision=river[2];
    }else fail('河牌仅支持过牌—过牌或单一下注后的跟注与弃牌，不支持加注。');
  }else fail('河牌首个行动不是过牌或下注。');
  if(requiresDecision){
    const d=requiresDecision;
    if(d.type==='call'&&near(d.amount,betAmount))steps.at(-1)[1]=1;
    else if(d.type==='fold')steps.at(-1)[1]=0;
    else fail('不支持河牌加注或不等额跟注。');
  }
  if(betAmount-effStack>1e-8)fail('记录下注超过河牌开始时的有效筹码。');
  return {
    ...stats,observedBet:betAmount==null?null:Math.min(betAmount,effStack)/bb,
    steps:steps.map(([node,choice],i)=>({node,choice,...river[i]})),
  };
}

function replayJoint(h,replay,opts,resolve){
  const {turn,turnActions,riverActions,bb}=replay;
  if(!turn||!near(...turn.stacks))fail('转河联合评分要求转牌起点为双人且剩余筹码相同，未提前全下。');
  const pot=turn.pot/bb,stack=turn.stack/bb;
  for(const [actions,stage] of [[turnActions,'转牌'],[riverActions,'河牌']])
    if(actions.some(a=>a.type==='raise'||a.allIn))fail(stage+'联合复盘暂不支持加注或全下。');
  // The betting abstraction and range priors are chosen at the turn root.
  // Neither the shown river nor any later action may change this solve.
  const specified=x=>x!=null&&x!=='';
  const modelSize=x=>specified(x)?Number(x):Math.min(stack,pot/2);
  const cfg=normalizeTurn({board:h.board.slice(0,4).join(' '),pot,stack,
    oop:opts.oop,ip:opts.ip,iterations:opts.iterations,
    turnBets:[modelSize(opts.turnBet)],riverBets:[modelSize(opts.bet)]});
  const result=resolve(cfg);
  const nodes=new Map(result.nodes.map(n=>[n.id,n]));
  const combo=cards(h.hole.join(' ')).sort((a,b)=>a-b).map(cardText).join('');
  const decisions=[];
  let n=nodes.get(result.root);
  const walk=(actions,stage)=>{
    for(const a of actions){
      if(n?.kind!=='decision'||n.street!==stage||turn.players[n.actor]!==a.player)
        fail('牌谱行动者或街道不匹配转河求解树。');
      const index=n.actions.findIndex(x=>x.key.split(':')[0]===a.type&&(!['bet','call'].includes(a.type)||near(x.amount,a.amount/bb)));
      if(index<0)fail((stage==='turn'?'转牌':'河牌')+'实录动作或尺寸不在预设转河求解树内。');
      if(a.player===h.hero){
        const row=n.hands.find(x=>x.combo===combo);
        if(!row?.ev||!(row.reach>1e-12))fail('英雄底牌不在界定的入转牌范围内，或该节点在模型下不可可靠评分。');
        const ev=row.ev[index],bestEv=Math.max(...row.ev);
        decisions.push({node:n.id,street:stage,action:a.type,frequency:row.frequencies[index],ev,bestEv,loss:Math.max(0,bestEv-ev)});
      }
      n=nodes.get(n.actions[index].child);
    }
  };
  walk(turnActions,'turn');
  const deal=n?.kind==='chance'&&n.actions.find(a=>a.card===h.board[4]);
  if(!deal)fail('实录河牌未匹配转河求解树的发牌节点。');
  n=nodes.get(deal.child);
  walk(riverActions,'river');
  if(n?.kind!=='terminal'||!decisions.length)fail('牌谱未走完可评分的转河路径。');
  return {
    model:'turn-river',turnPot:pot,turnStack:stack,turnBet:cfg.turnBets[0],bet:cfg.riverBets[0],
    turnBetSource:specified(opts.turnBet)?'configured':'illustrative',
    betSource:specified(opts.bet)?'configured':'illustrative',
    nashConv:result.nashConv,decisions,loss:decisions.reduce((sum,d)=>sum+d.loss,0),
    provenance:'本机双人转河联合 CFR：输入为入转牌范围，只按实录顺序经过行动和河牌；每街一档下注，无加注和抽水。下注档位在转牌起点固定，不用实录河牌或后续动作选尺寸。EV 损失是各节点最佳与实录动作的 EV 差额之和。'
  };
}

export function analyzeHistory({text,oop,ip,model='river',iterations=model==='turn-river'?350:1200,bet,turnBet}={}){
  if(!['river','turn-river'].includes(model))fail('不支持的牌谱评分模型。');
  const joint=model==='turn-river';
  const accepted=new Map();
  const parsed=parseHistory(text,(id,start)=>accepted.set(id,start)), raw=blocks(text,accepted);
  let remaining=cap;
  const byConfig=new Map();
  let graded=0,totalModelLoss=0;
  const hands=parsed.hands.map(h=>{
    const {id}=h;
    let details={};
    try{
      const derived=reconstruct(h,raw.get(id),joint);
      const {steps,replay,...stats}=derived;
      details=stats;
      if(joint){
        const info=replayJoint(h,replay,{oop,ip,iterations,bet,turnBet},cfg=>{
          const key=JSON.stringify(cfg);
          if(byConfig.has(key))return byConfig.get(key);
          const board=cards(cfg.board),tree=buildTurnTree({...cfg,board});
          const count=tree.nodes.reduce((s,n)=>s+n.actions.length+1,0);
          const work=parseRange(cfg.oop,board).length*parseRange(cfg.ip,board).length*cfg.iterations*count;
          if(work>70e6)fail('单局转河求解工作量过大，请缩小范围或减少迭代。');
          if(work>remaining)fail('本批求解工作量已达上限，请分批评分。');
          remaining-=work;
          const result=solveTurn(cfg);
          byConfig.set(key,result);
          return result;
        });
        ++graded;totalModelLoss+=info.loss;
        return {...h,analysis:{...stats,...info,status:'graded'}};
      }
      const betSource=derived.observedBet!=null?'recorded':bet==null||bet===''?'illustrative':'configured';
      const usedBet=derived.observedBet??(betSource==='illustrative'?Math.min(stats.pot*.75,stats.stack):Number(bet));
      const cfg={board:h.board.join(' '),pot:stats.pot,stack:stats.stack,bet:usedBet,oop,ip,iterations:Number(iterations)};
      if(!Number.isInteger(cfg.iterations)||cfg.iterations<20||cfg.iterations>10000)fail('CFR 迭代次数须为 20–10000 的整数。');
      if(typeof oop!=='string'||typeof ip!=='string'||oop.length>16000||ip.length>16000)fail('请设置双方手牌范围。');
      if(!positive(usedBet)||usedBet>stats.stack)fail('模拟下注额必须为正数且不超过剩余有效筹码。');
      const treeCfg={board:h.board.join(' '),pot:stats.pot,stack:stats.stack,betSizes:[usedBet],raiseSizes:[],maxRaises:0,oop,ip,iterations:Number(iterations)};
      const key=JSON.stringify(treeCfg);
      let result=byConfig.get(key);
      if(!result){
        const d=cards(cfg.board), a=parseRange(oop,d), b=parseRange(ip,d);
        const work=Math.max(1,a.length*b.length)*cfg.iterations;
        if(work>50e6)fail('单局求解工作量过大，请缩小范围或减少迭代。');
        if(work>remaining)fail('本批求解工作量已达上限，请分批评分。');
        remaining-=work;
        result=solveTree(treeCfg,{workLimit:500e6});byConfig.set(key,result);
      }
      const treeNodeMap={oop:'r',ipAfterCheck:'r.0',ipFacingBet:'r.1',oopFacingBet:'r.0.1'};
      const combo=cards(h.hole.join(' ')).sort((a,b)=>a-b).map(cardText).join('');
      const decisions=steps.filter(s=>s.player===h.hero).map(s=>{
        const node=result.nodes.find(n=>n.id===treeNodeMap[s.node]), row=node?.hands.find(x=>x.combo===combo);
        if(!row||!(row.reach>1e-12))fail('英雄底牌不在指定范围内，或该节点在模型下不可可靠评分。');
        const ev=row.ev[s.choice], bestEv=Math.max(...row.ev), frequency=row.frequencies[s.choice];
        return {node:s.node,street:'river',action:s.type,frequency,ev,bestEv,loss:Math.max(0,bestEv-ev)};
      });
      if(!decisions.length)fail('未找到可评分的英雄河牌行动。');
      const loss=decisions.reduce((s,d)=>s+d.loss,0);
      totalModelLoss+=loss;++graded;
      return {...h,analysis:{...details,status:'graded',bet:usedBet,betSource,loss,decisions,nashConv:result.nashConv,provenance:'本机河牌 CFR，用户范围，单一尺寸，无抽水模型；损失为记录中各动作相对本节点最佳动作的差额之和。'}};
    }catch(e){
      return {...h,analysis:{...details,status:'unsupported',reason:e.message||String(e)}};
    }
  });
  return {...parsed,hands,summary:{...parsed.summary,graded,unsupported:hands.length-graded,totalModelLoss}};
}
