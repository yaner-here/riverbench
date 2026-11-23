import {cards,parseRange,score,cardText,handClass} from './poker.js';
import {buildTurnTree} from './turn-tree.js';

export const version='turn-river-joint-cfr-2';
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
  const [A,B]=ranges, nA=A.length,nB=B.length,L=tree.nodes.length;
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
  const indexes=new Map(tree.nodes.map((n,i)=>[n.id,i]));
  const nodes=tree.nodes.map(n=>{
    const nk=n.actions.length, children=n.actions.map(a=>indexes.get(a.child)), ri=Number.isInteger(n.river)?riverIndices[n.river]:-1;
    if(n.kind==='chance')return {...n,nk,children,ri,deals:n.actions.map(a=>riverIndices[a.card])};
    if(n.kind!=='decision')return {...n,nk,children,ri};
    const H=ranges[n.actor].length,N=H*nk;
    return {...n,nk,H,children,ri,p:new Float64Array(N),reg:new Float64Array(N),delta:new Float64Array(N),avg:new Float64Array(N)};
  });
  const root=indexes.get(tree.root), vals=new Float64Array(L), ro=new Float64Array(L), ri=new Float64Array(L), rc=new Float64Array(L);
  const qProb=(m,d)=>privateDelta[m*S+d]===2?0:chanceDenom[m];
  const terminal=(n,m)=>{
    if(n.terminal==='fold')return (n.winner===0?1:-1)*(pot/2+n.invested[1-n.winner]);
    const d=privateDelta[m*S+n.ri];
    return d===2?0:d*(pot/2+n.invested[0]);
  };
  function backward(i,j,m){
    for(let ni=L-1;ni>=0;ni--){
      const n=nodes[ni];
      if(n.kind==='terminal'){vals[ni]=terminal(n,m);continue;}
      let value=0;
      if(n.kind==='chance'){
        for(let k=0;k<n.nk;k++)value+=qProb(m,n.deals[k])*vals[n.children[k]];
      }else{
        const st=(n.actor===0?i:j)*n.nk;
        for(let k=0;k<n.nk;k++)value+=n.p[st+k]*vals[n.children[k]];
      }
      vals[ni]=value;
    }
  }
  for(let t=1;t<=iterations;t++){
    for(const n of nodes)if(n.kind==='decision'){
      n.delta.fill(0);
      for(let h=0;h<n.H;h++){
        const st=h*n.nk;
        let sum=0;for(let k=0;k<n.nk;k++)sum+=n.reg[st+k];
        for(let k=0;k<n.nk;k++)n.p[st+k]=sum?n.reg[st+k]/sum:1/n.nk;
      }
    }
    for(let m=0;m<M;m++){
      const i=na[m],j=nb[m],w=ww[m];
      backward(i,j,m);
      ro[root]=ri[root]=rc[root]=1;
      for(let ni=root;ni<L;ni++){
        const n=nodes[ni];
        if(n.kind==='terminal')continue;
        if(n.kind==='chance'){
          for(let k=0;k<n.nk;k++){const child=n.children[k];ro[child]=ro[ni];ri[child]=ri[ni];rc[child]=rc[ni]*qProb(m,n.deals[k]);}
          continue;
        }
        const h=n.actor===0?i:j, st=h*n.nk, chance=rc[ni]*w;
        const cf=chance*(n.actor===0?ri[ni]:-ro[ni]), ownReach=chance*(n.actor===0?ro[ni]:ri[ni])*t;
        for(let k=0;k<n.nk;k++){
          const child=n.children[k], p=n.p[st+k];rc[child]=rc[ni];ro[child]=ro[ni]*(n.actor===0?p:1);ri[child]=ri[ni]*(n.actor===1?p:1);
          n.delta[st+k]+=cf*(vals[child]-vals[ni]);
          n.avg[st+k]+=ownReach*p;
        }
      }
    }
    for(const n of nodes)if(n.kind==='decision')for(let k=0;k<n.p.length;k++)n.reg[k]=Math.max(0,n.reg[k]+n.delta[k]);
  }
  for(const n of nodes){
    n.reach=0;
    if(n.kind==='chance')n.actionReach=new Float64Array(n.nk);
    if(n.kind!=='decision')continue;
    n.ev=new Float64Array(n.p.length);n.cfReach=new Float64Array(n.H);n.actualReach=new Float64Array(n.H);
    for(let h=0;h<n.H;h++){
      const st=h*n.nk;
      let sum=0;for(let k=0;k<n.nk;k++)sum+=n.avg[st+k];
      for(let k=0;k<n.nk;k++)n.p[st+k]=sum?n.avg[st+k]/sum:1/n.nk;
    }
  }

  // Card-conditioned but action-unconditioned equity for the range comparison.
  const eq=ranges.map(r=>new Float64Array((S+1)*r.length)), eqW=ranges.map(r=>new Float64Array((S+1)*r.length));
  let oopValue=0;
  for(let m=0;m<M;m++){
    const i=na[m],j=nb[m],w=ww[m]; let avg=0;
    for(let k=0;k<S;k++){
      const d=privateDelta[m*S+k];if(d===2)continue;
      const weighted=w*chanceDenom[m];avg+=d*chanceDenom[m];
      const a=k*nA+i,b=k*nB+j;
      eq[0][a]+=weighted*(1+d)/2;eqW[0][a]+=weighted;
      eq[1][b]+=weighted*(1-d)/2;eqW[1][b]+=weighted;
    }
    eq[0][S*nA+i]+=w*(1+avg)/2;eqW[0][S*nA+i]+=w;
    eq[1][S*nB+j]+=w*(1-avg)/2;eqW[1][S*nB+j]+=w;
    backward(i,j,m);
    oopValue+=w*vals[root];ro[root]=ri[root]=rc[root]=1;
    for(let ni=root;ni<L;ni++){
      const n=nodes[ni], chance=rc[ni]*w, actual=ro[ni]*ri[ni]*chance;
      n.reach+=actual;
      if(n.kind==='terminal')continue;
      if(n.kind==='chance'){
        for(let k=0;k<n.nk;k++){
          const child=n.children[k], p=qProb(m,n.deals[k]);
          ro[child]=ro[ni];ri[child]=ri[ni];rc[child]=rc[ni]*p;n.actionReach[k]+=actual*p;
        }
      }else{
        const h=n.actor===0?i:j, st=h*n.nk, cf=chance*(n.actor===0?ri[ni]:ro[ni]), sign=n.actor===0?1:-1;
        n.cfReach[h]+=cf;n.actualReach[h]+=actual;
        for(let k=0;k<n.nk;k++){
          const p=n.p[st+k], child=n.children[k];
          n.ev[st+k]+=cf*sign*vals[child];rc[child]=rc[ni];ro[child]=ro[ni]*(n.actor===0?p:1);ri[child]=ri[ni]*(n.actor===1?p:1);
        }
      }
    }
  }

  function bestResponse(target){
    const v=new Float64Array(M*L), cfReach=new Float64Array(M*L);
    for(let m=0;m<M;m++)cfReach[root*M+m]=1;
    for(let ni=root;ni<L;ni++){
      const n=nodes[ni];if(n.kind==='terminal')continue;
      for(let m=0;m<M;m++){
        const r=cfReach[ni*M+m], h=n.actor===0?na[m]:nb[m], st=h*n.nk;
        for(let k=0;k<n.nk;k++)cfReach[n.children[k]*M+m]=r*(n.kind==='chance'?qProb(m,n.deals[k]):n.actor===target?1:n.p[st+k]);
      }
    }
    const sign=target===0?1:-1;
    for(let ni=L-1;ni>=0;ni--){
      const n=nodes[ni], base=ni*M;
      if(n.kind==='terminal'){for(let m=0;m<M;m++)v[base+m]=sign*terminal(n,m);continue;}
      if(n.kind==='chance'||n.actor!==target){
        for(let m=0;m<M;m++){
          const st=(n.actor===0?na[m]:nb[m])*n.nk;
          let q=0;for(let k=0;k<n.nk;k++)q+=(n.kind==='chance'?qProb(m,n.deals[k]):n.p[st+k])*v[n.children[k]*M+m];
          v[base+m]=q;
        }
      }else{
        const values=new Float64Array(n.H*n.nk), chosen=new Uint8Array(n.H), hs=target===0?na:nb;
        for(let m=0;m<M;m++){
          const st=hs[m]*n.nk,w=ww[m]*cfReach[base+m];
          for(let k=0;k<n.nk;k++)values[st+k]+=w*v[n.children[k]*M+m];
        }
        for(let h=0;h<n.H;h++)for(let k=1;k<n.nk;k++)if(values[h*n.nk+k]>values[h*n.nk+chosen[h]])chosen[h]=k;
        for(let m=0;m<M;m++)v[base+m]=v[n.children[chosen[hs[m]]]*M+m];
      }
    }
    let ans=0;for(let m=0;m<M;m++)ans+=ww[m]*v[root*M+m];
    return ans;
  }
  const nashConv=Math.max(0,bestResponse(0)+bestResponse(1));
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
