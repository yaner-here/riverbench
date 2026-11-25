import {cards, cardText, handClass, parseRange, score} from './public/poker.js';

export const version='street-equity-policy-1';
const lengths={preflop:0,flop:3,turn:4};
const positions=['UTG','HJ','CO','BTN','SB','BB'];
const nodes=['oop','ipAfterCheck','ipFacingBet','oopFacingBet'];
const titles=['OOP 首次行动','IP 面对过牌','IP 面对下注','OOP 过牌后面对下注'];
const valid=(a,b)=>a.a!==b.a&&a.a!==b.b&&a.b!==b.a&&a.b!==b.b;
const sigmoid=x=>1/(1+Math.exp(-x));
const SEEDS=[0xc4df3327,0x9e3779b9];
const FULL=Array.from({length:52},(_,i)=>i);
function seedFor(board,hero,side){
  let s=SEEDS[side];
  for(const v of [...board,hero.a,hero.b])s=Math.imul(s^v,16777619);
  return s||1;
}
function rng(seed){
  let x=seed|0;
  return ()=>{x^=x<<13;x^=x>>>17;x^=x<<5;return (x>>>0)/4294967296;};
}
export function normalizeStreet(raw){
  if(!raw||typeof raw!=='object'||Array.isArray(raw)||!Object.hasOwn(lengths,raw.street))throw Error('教学模型支持翻前、翻牌、转牌；河牌请使用 CFR 求解。');
  const {street}=raw;
  const board=cards(raw.board);
  if(board.length!==lengths[street])throw Error('翻前不需要公共牌，翻牌需要 3 张，转牌需要 4 张。');
  const pot=Number(raw.pot??(street==='preflop'?1.5:20));
  const stack=Number(raw.stack??100);
  const bet=Number(raw.bet??Math.min(stack,street==='preflop'?2.5:pot/2));
  if(![pot,stack,bet].every(x=>Number.isFinite(x)&&x>0&&x<=100000)||bet>stack)throw Error('底池、有效筹码和下注须为正，下注不得超过有效筹码。');
  const oop=raw.oop??'*', ip=raw.ip??'*';
  if([oop,ip].some(x=>typeof x!=='string'||x.length>16000))throw Error('双方范围格式不合法。');
  const position=String(raw.position??'BTN').toUpperCase();
  if(!positions.includes(position))throw Error('该模型仅支持 UTG/HJ/CO/BTN/SB/BB 六个位置标签。');
  const samples=Number(raw.samples??64);
  if(!Number.isInteger(samples)||samples<16||samples>128)throw Error('每个组合须设为 16 至 128 次模拟。');
  return {street,board:board.map(cardText).join(' '),pot,stack,bet,oop:oop.trim(),ip:ip.trim(),position,samples};
}
function findWeight(cdf,r){
  let l=0,h=cdf.length-1;
  while(l<h){const m=(l+h)>>1;if(cdf[m]<=r)l=m+1;else h=m;}
  return l;
}
function calcEquity(board,hero,opp,work,side){
  const boardMap=new Uint8Array(52);
  for(const x of board)boardMap[x]=1;
  const all=FULL.filter(x=>!boardMap[x]&&x!==hero.a&&x!==hero.b);
  const cdf=[], legal=[];
  let mass=0;
  for(const v of opp)if(valid(hero,v)){mass+=v.w;cdf.push(mass);legal.push(v);}
  if(!legal.length)return {equity:null,samples:0};
  const next=rng(seedFor(board,hero,side));
  const draw=5-board.length;
  const heroRun=[...board,hero.a,hero.b], oppRun=[...board,0,0];
  const bLen=board.length;
  let wins=0;
  const count=()=>{const delta=score(heroRun)-score(oppRun);return delta===0?0.5:delta>0?1:0;};
  // A tiny turn range can be exhaustively evaluated without exceeding the sample budget.
  const exactWork=(all.length-2)*legal.length;
  if(draw===1&&exactWork<=work){
    for(const v of legal){
      oppRun[bLen]=v.a;oppRun[bLen+1]=v.b;
      const runWeight=(v.w/mass)/(all.length-2);
      for(const x of all)if(x!==v.a&&x!==v.b){
        heroRun[bLen+2]=oppRun[bLen+2]=x;wins+=runWeight*count();
      }
    }
    return {equity:Math.max(0,Math.min(1,wins)),samples:exactWork,exact:true};
  }
  // Weighted opponent combos; uniform runouts without replacement from unblocked deck.
  for(let s=0;s<work;s++){
    const v=legal[findWeight(cdf,next()*mass)];
    oppRun[bLen]=v.a;oppRun[bLen+1]=v.b;
    const picked=[];
    for(let i=0;i<draw;i++){
      let x;
      do{x=all[Math.floor(next()*all.length)];}while(x===v.a||x===v.b||picked.includes(x));
      picked.push(x);heroRun[bLen+2+i]=oppRun[bLen+2+i]=x;
    }
    wins+=count();
  }
  return {equity:wins/work,samples:work,exact:false};
}
function policy(q,cfg,i){
  const {pot,bet,position,street}=cfg;
  const pf=street==='preflop', face=i>=2;
  const callThreshold=bet/(pot+2*bet);
  if(face){
    // Treat the opponent range as unconditional and avoid assuming a solved post-action range.
    const continuationThreshold=callThreshold+(pf?0.11:0.07);
    return {p:sigmoid((q-continuationThreshold)*17),ev:[0,q*(pot+2*bet)-bet]};
  }
  const loose={UTG:0.065,HJ:0.035,CO:0.005,BTN:-0.04,SB:-0.02,BB:0.012}[position];
  const aggression=pf?0.56+loose+(i===1?-0.02:0):0.62+(i===1?-0.07:0);
  const p=Math.min(1,sigmoid((q-aggression)*17)+(pf?0:0.11*Math.exp(-((q-0.22)**2)/0.014)));
  const fixedFold=pf?0.50:0.30;
  return {p,ev:[pf?0:q*pot,fixedFold*pot+(1-fixedFold)*(q*(pot+2*bet)-bet)]};
}
export function studyStreet(raw){
  const cfg=normalizeStreet(raw), board=cards(cfg.board);
  const rangeA=parseRange(cfg.oop,board),rangeB=parseRange(cfg.ip,board);
  if(!rangeA.length||!rangeB.length)throw Error('移除公共牌阻断后，双方范围都必须有合法组合。');
  const sumW=xs=>xs.reduce((s,x)=>s+x.w,0);
  const aTotal=sumW(rangeA),bTotal=sumW(rangeB);
  // Normalize individually to preserve very small but positive user weights in range pairs.
  for(const a of rangeA)a.w/=aTotal;
  for(const b of rangeB)b.w/=bTotal;
  const sampleA=rangeA.map(v=>calcEquity(board,v,rangeB,cfg.samples,0));
  const sampleB=rangeB.map(v=>calcEquity(board,v,rangeA,cfg.samples,1));
  const cfgPre=cfg.street==='preflop';
  const ranges=[rangeA,rangeB,rangeB,rangeA];
  const samples=[sampleA,sampleB,sampleB,sampleA];
  const pp=nodes.map((_,k)=>samples[k].map(s=>s.equity===null?null:policy(s.equity,cfg,k)));
  const rw=ranges.map(r=>new Float64Array(r.length));
  let total=0,matchups=0;
  // Compute the conditional reach of each displayed toy branch with actual card removal.
  for(let i=0;i<rangeA.length;i++)for(let j=0;j<rangeB.length;j++){
    const a=rangeA[i],b=rangeB[j];
    if(!valid(a,b))continue;
    const w=a.w*b.w;
    total+=w;matchups++;
    const b0=pp[0][i].p,b1=pp[1][j].p;
    rw[0][i]+=w;
    rw[1][j]+=cfgPre?w:w*(1-b0);
    rw[2][j]+=w*b0;
    rw[3][i]+=cfgPre?w*b1:w*(1-b0)*b1;
  }
  if(!(total>0))throw Error('双方范围没有可同时发出的组合。');
  const allNodes=nodes.map((id,i)=>{
    const facing=i>=2, actionKeys=facing?['fold','call']:cfgPre?['fold','raise']:['check','bet'];
    const actions=facing?['弃牌','跟注']:cfgPre?['弃牌','加注']:['过牌','下注'];
    const hands=ranges[i].flatMap((h,j)=>{
      const reach=rw[i][j]/total;
      return reach>0?[{combo:cardText(h.a)+cardText(h.b),hand:handClass(h.a,h.b),...pp[i][j],...samples[i][j],reach}]:[];
    });
    const reach=hands.reduce((s,h)=>s+h.reach,0);
    const title=cfgPre?[
      cfg.position+' 首次行动',
      '另一方先开池（独立路线）',
      '另一方防守 '+cfg.position+' 开池',
      cfg.position+' 防守另一方开池',
    ][i]:titles[i];
    return {id,title,actions,actionKeys,reach,frequency:reach?hands.reduce((s,h)=>s+h.reach*h.p,0)/reach:null,hands};
  });
  return {version,street:cfg.street,provenance:'本地权益模拟与教学启发式（非 GTO）',
    note:'双方底牌阻断后独立加权，使用固定种子的摊牌模拟；转牌对手范围很小时改为精确枚举。不模拟后续街下注、对手策略或六人均衡。翻前两条开池路线独立，弃牌后不会让该玩家重返牌局。动作 EV 是假定开池弃牌率 50% / 翻后弃牌率 30%、之后直接摊牌的代理值，不能与 CFR 均衡 EV 等同。',
    cfg,samples:cfg.samples,matchups,nashConv:null,nodes:allNodes};
}
