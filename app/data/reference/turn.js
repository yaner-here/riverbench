import {cards,parseRange,score,cardText,handClass} from '../public/poker.js';
import {buildTurnTree} from './turn-model.js';
import {indexPublicTree,solvePublicTreeWithWasm} from './public-tree-wasm.js';

export const version='turn-river-joint-cfr-wasm-1';
const LIMIT=70e6;
const MAX_ROWS=160000;
const compatible=(a,b)=>a.a!==b.a&&a.a!==b.b&&a.b!==b.a&&a.b!==b.b;
const asCombo=h=>cardText(h.a)+cardText(h.b);

export function normalizeTurn(raw){
  if(!raw||typeof raw!=='object'||Array.isArray(raw))throw Error('需要转牌求解参数。');
  const board=cards(raw.board);
  if(board.length!==4)throw Error('需输入四张不重复的转牌公共牌。');
  const pot=Number(raw.pot),stack=Number(raw.stack),iterations=Number(raw.iterations??350);
  const oop=typeof raw.oop==='string'?raw.oop.trim():null,ip=typeof raw.ip==='string'?raw.ip.trim():null;
  if(!oop||!ip||oop.length>16000||ip.length>16000)throw Error('双方范围必须为非空文本。');
  if(!Number.isFinite(pot)||pot<=0||pot>100000||!Number.isFinite(stack)||stack<=0||stack>100000)throw Error('底池与有效筹码须为正且不超过 100000 BB。');
  if(!Number.isInteger(iterations)||iterations<20||iterations>10000)throw Error('迭代数须为 20–10000 的整数。');
  const dec=(x)=>{if(!Array.isArray(x)||x.length>4||x.some(v=>typeof v!=='number'||!Number.isFinite(v)||v<=0||v>stack))throw Error('每街下注或加注到的总额支持 0–4 个正 BB 尺寸，不超过转牌起点有效筹码。');return [...new Set(x)].sort((a,b)=>a-b);};
  const nr=(x)=>{const y=Number(x??0);if(!Number.isInteger(y)||y<0||y>3)throw Error('每街加注上限为 0–3 次。');return y;};
  return {board:board.map(cardText).join(' '),pot,stack,oop,ip,turnBets:dec(raw.turnBets??[Math.min(stack,pot/2)]),turnRaises:dec(raw.turnRaises??[]),turnMaxRaises:nr(raw.turnMaxRaises),riverBets:dec(raw.riverBets??[Math.min(stack,pot/2)]),riverRaises:dec(raw.riverRaises??[]),riverMaxRaises:nr(raw.riverMaxRaises),iterations};
}

// riverDeck is only for exhaustive small-game tests, never accepted from the public API.
export function solveTurn(raw,{riverDeck}={}){
  const cfg=normalizeTurn(raw), board=cards(cfg.board),{pot,iterations}=cfg;
  const tree=buildTurnTree({...cfg,board,...(riverDeck===undefined?{}:{riverDeck})});
  const ranges=[parseRange(cfg.oop,board),parseRange(cfg.ip,board)];
  if(ranges.some(r=>!r.length))throw Error('双方至少需一个未被牌面阻断的组合。');
  const [A,B]=ranges, nA=A.length,nB=B.length;
  const cost=tree.nodes.reduce((s,n)=>s+n.actions.length+1,0), work=nA*nB*cost*iterations;
  const rowCap=tree.nodes.reduce((s,n)=>s+(n.kind==='decision'?ranges[n.actor].length:0),0);
  if(work>LIMIT||rowCap>MAX_ROWS)throw Error('完整转河树超出本机工作量上限；请缩小范围、减少下注／加注尺寸或降低迭代次数。');
  for(const range of ranges){const norm=range.reduce((s,h)=>Math.max(s,h.w),0);for(const h of range)h.w/=norm;}
  const na=[],nb=[],chanceDenom=[],ww=[],ds=[];
  const candidate=riverDeck??Array.from({length:52},(_,i)=>i).filter(i=>!board.includes(i));
  const S=candidate.length;
  const riverIndices=new Uint8Array(52);candidate.forEach((c,i)=>riverIndices[c]=i);
  const ranks=ranges.map(range=>range.map(h=>candidate.map(c=>c===h.a||c===h.b?null:score([...board,c,h.a,h.b]))));
  let normalizer=0;
  const legalDistribution=new Set();
  for(let i=0;i<nA;i++)for(let j=0;j<nB;j++)if(compatible(A[i],B[j])){
    const w=A[i].w*B[j].w;
    if(!w)continue;
    const outcomes=candidate.map((_,z)=>ranks[0][i][z]==null||ranks[1][j][z]==null?2:Math.sign(ranks[0][i][z]-ranks[1][j][z]));
    const legal=outcomes.reduce((acc,z)=>acc+(z!==2),0);
    if(!legal)throw Error('所选候选河牌下，有底牌配对没有任何合法河牌。');
    na.push(i);nb.push(j);ww.push(w);chanceDenom.push(1/legal);ds.push(...outcomes);normalizer+=w;legalDistribution.add(legal);
  }
  if(!normalizer)throw Error('双方范围没有可同时发出的底牌。');
  for(let m=0;m<ww.length;m++)ww[m]/=normalizer;
  const M=ww.length, privateDelta=Int8Array.from(ds);
  const {nodes,root}=indexPublicTree(tree,ranges);
  for(const n of nodes)n.ri=Number.isInteger(n.river)?riverIndices[n.river]:-1;
  const qProb=(m,n,k)=>privateDelta[m*S+riverIndices[n.actions[k].card]]===2?0:chanceDenom[m];
  const terminal=(n,m)=>{
    if(n.terminal==='fold')return (n.winner===0?1:-1)*(pot/2+n.invested[1-n.winner]);
    const d=privateDelta[m*S+n.ri];
    return d===2?0:d*(pot/2+n.invested[0]);
  };
  // Card-conditioned but action-unconditioned equity for the range comparison.
  const eq=ranges.map(r=>new Float64Array((S+1)*r.length)), eqW=ranges.map(r=>new Float64Array((S+1)*r.length));
  function observePair(i,j,m,w){
    let avg=0;
    for(let k=0;k<S;k++){
      const d=privateDelta[m*S+k];if(d===2)continue;
      const weighted=w*chanceDenom[m];avg+=d*chanceDenom[m];
      const a=k*nA+i,b=k*nB+j;
      eq[0][a]+=weighted*(1+d)/2;eqW[0][a]+=weighted;
      eq[1][b]+=weighted*(1-d)/2;eqW[1][b]+=weighted;
    }
    eq[0][S*nA+i]+=w*(1+avg)/2;eqW[0][S*nA+i]+=w;
    eq[1][S*nB+j]+=w*(1-avg)/2;eqW[1][S*nB+j]+=w;
  }
  for (let m=0;m<M;m++)observePair(na[m],nb[m],m,ww[m]);
  const {nashConv,oopValue}=solvePublicTreeWithWasm({nodes,root,rangeSizes:[nA,nB],na,nb,ww,iterations,qProb,terminal});
  const out=nodes.map(n=>{
    const {id,actor,kind,street,invested,pot,stack,reach}=n, river=n.ri===-1?undefined:cardText(n.river);
    const common={id,actor,kind,street,invested,pot,stack,river,reach};
    if(kind==='terminal')return {...common,title:n.terminal==='fold'?'弃牌结算':'摊牌结算',terminal:n.terminal,winner:n.winner,actions:[],hands:[]};
    if(kind==='chance')return {...common,title:'发河牌',actions:n.actions.map((a,k)=>({...a,card:cardText(a.card),frequency:reach?n.actionReach[k]/reach:null})),hands:[]};
    const q=n.ri<0?S:n.ri, totals=new Float64Array(n.nk), sign=actor===0?'OOP':'IP';
    const label=(street==='turn'?'转牌':'河牌')+' · '+sign;
    const hands=ranges[actor].flatMap((h,k)=>{
      const cf=n.cfReach[k],w=n.actualReach[k],st=k*n.nk;
      const eIdx=q*n.H+k;
      if(!(eqW[actor][eIdx]>0))return [];
      const frequencies=Array.from(n.p.subarray(st,st+n.nk));
      for(let a=0;a<n.nk;a++)totals[a]+=w*frequencies[a];
      return [{combo:asCombo(h),hand:handClass(h.a,h.b),reach:w,frequencies,ev:cf>0?Array.from(n.ev.subarray(st,st+n.nk),x=>x/cf):null,counterfactualReach:cf,equity:eq[actor][eIdx]/eqW[actor][eIdx]}];
    });
    return {...common,title:label,actions:n.actions.map((a,k)=>({...a,frequency:reach?totals[k]/reach:null})),hands};
  });
  const legal=[...legalDistribution.values()].sort((a,b)=>a-b);
  return {version,street:'turn',provenance:'本地双人转河联合 CFR · 玩家只观察自身底牌与公共牌/历史',cfg,iterations,matchups:M,
    riverCandidates:S,legalRiversPerMatchup:{min:legal[0],max:legal.at(-1)},work,root:tree.root,nashConv,oopValue,nodes:out};
}
