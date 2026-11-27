import {cards,parseRange,score,cardText,handClass} from './public/poker.js';
import {buildRiverTree} from './river-tree.js';
import {parseOmahaRange,scoreOmahaRiver} from './omaha-river.js';

export const version='river-tree-cfr-1';
const omahaVersion='omaha-river-tree-cfr-1';
const REACH=1e-15;
const LIMIT=80e6;
const mismatch=(u,v)=>u.a===v.a||u.a===v.b||u.b===v.a||u.b===v.b;

export function normalizeTree(input){
  return normalizeRiver(input,2);
}

function normalizeRiver(input,holeCount){
  if(!input||typeof input!=='object'||Array.isArray(input))throw Error('需要河牌求解参数。');
  const board=cards(input.board);
  if(board.length!==5)throw Error('需输入五张河牌公共牌。');
  const {oop,ip}=input;
  if([oop,ip].some(x=>typeof x!=='string'||x.length>16000))throw Error('双方范围格式不合法。');
  const pot=Number(input.pot),stack=Number(input.stack),iterations=Number(input.iterations??1200),maxRaises=Number(input.maxRaises??1);
  const iterationLimit=holeCount===2?10_000:100_000;
  if(!Number.isInteger(iterations)||iterations<20||iterations>iterationLimit)throw Error('迭代数须为 20–'+iterationLimit+' 的整数。');
  const convert=(raw)=>{if(!Array.isArray(raw)||raw.length>5||raw.some(v=>typeof v!=='number'||!Number.isFinite(v)||v<=0))throw Error('下注／加注尺寸各支持 0–5 个正数。');return [...new Set(raw)].sort((a,b)=>a-b);};
  const betSizes=convert(input.betSizes??[Math.min(stack,pot*.75)]),raiseSizes=convert(input.raiseSizes??[]);
  const rawLocks=input.locks??[];
  if(!Array.isArray(rawLocks)||rawLocks.length>64)throw Error('节点锁最多 64 项。');
  const locks=rawLocks.map(x=>{
    if(typeof x?.node!=='string'||!/^r(?:\.\d+)*$/.test(x.node)||!Array.isArray(x.frequencies)||x.frequencies.some(y=>typeof y!=='number'||!Number.isFinite(y)||y<0||y>1)||Math.abs(x.frequencies.reduce((a,b)=>a+b,0)-1)>1e-7)throw Error('锁定需指定节点和动作概率，各概率之和必须为 1。');
    let combo=x.combo??'*';
    if(combo!=='*'){const hs=cards(combo);if(hs.length!==holeCount)throw Error('锁定组合须指定 '+holeCount+' 张具体底牌，或 *。');combo=hs.sort((a,b)=>a-b).map(cardText).join('');}
    return {node:x.node,combo,frequencies:[...x.frequencies]};
  });
  const cfg={board:board.map(cardText).join(' '),pot,stack,betSizes,raiseSizes,maxRaises,oop:oop.trim(),ip:ip.trim(),iterations,locks};
  return holeCount===2?cfg:{...cfg,minBet:input.minBet??1};
}

export function solveTree(raw, {workLimit=LIMIT}={}){
  return solveRiver(raw,2,workLimit);
}

export function solveOmahaRiver(raw, variant, {workLimit=LIMIT}={}){
  if(variant!=='plo4'&&variant!=='plo5')throw Error('奥马哈河牌求解要求指定 plo4 或 plo5。');
  return solveRiver(raw,variant==='plo4'?4:5,workLimit);
}

function solveRiver(raw,holeCount,workLimit){
  if(!Number.isSafeInteger(workLimit)||workLimit<=0)throw Error('求解工作量上限必须为正整数。');
  const cfg=normalizeRiver(raw,holeCount), {pot,stack,iterations,locks}=cfg;
  const omaha=holeCount!==2;
  const tree=buildRiverTree(cfg,{potLimit:omaha,minBet:cfg.minBet}), board=cards(cfg.board);
  const ranges=[cfg.oop,cfg.ip].map(range=>omaha?parseOmahaRange(range,board,holeCount):parseRange(range,board));
  if(ranges.some(r=>!r.length))throw Error('双方至少需要一个未被公共牌阻断的组合。');
  const L=tree.nodes.length, actionCount=tree.nodes.reduce((s,n)=>s+n.actions.length,0), work=ranges[0].length*ranges[1].length*Math.max(1,actionCount)*iterations;
  if(work>workLimit)throw Error('求解工作量超过 '+(workLimit/1e4)+' 万个组合×动作×迭代。请缩短范围、减少尺寸、加注层数或迭代次数。');

  const combo=omaha?h=>h.combo:h=>cardText(h.a)+cardText(h.b);
  const overlaps=omaha?(u,v)=>u.holes.some(card=>v.holes.includes(card)):mismatch;
  for(const range of ranges){const max=range.reduce((s,h)=>Math.max(s,h.w),0);for(const h of range)h.w/=max;}
  const [A,B]=ranges, marks=ranges.map(range=>range.map(h=>omaha?scoreOmahaRiver(h.holes,board):score([...board,h.a,h.b])));
  const ds=[],aa=[],bb=[],ww=[];
  let W=0;
  for(let i=0;i<A.length;i++)for(let j=0;j<B.length;j++)if(!overlaps(A[i],B[j])){
    const w=A[i].w*B[j].w;if(!w)continue;
    aa.push(i);bb.push(j);ds.push(Math.sign(marks[0][i]-marks[1][j]));ww.push(w);W+=w;
  }
  if(!(W>0))throw Error('双方范围没有可同时发出的底牌。');
  const M=aa.length;
  const eq=[new Float64Array(A.length),new Float64Array(B.length)],eqw=[new Float64Array(A.length),new Float64Array(B.length)];
  for(let m=0;m<M;m++){ww[m]/=W;
    eq[0][aa[m]]+=ww[m]*(ds[m]+1)/2;eq[1][bb[m]]+=ww[m]*(1-ds[m])/2;
    eqw[0][aa[m]]+=ww[m];eqw[1][bb[m]]+=ww[m];}
  const indexes=new Map(tree.nodes.map((n,i)=>[n.id,i]));
  const nodes=tree.nodes.map(n=>{
    const nk=n.actions.length, children=n.actions.map(a=>indexes.get(a.child));
    if(n.actor==null)return {...n,nk,children};
    const H=ranges[n.actor].length, N=H*nk;
    return {...n,nk,H,children,p:new Float64Array(N),reg:new Float64Array(N),delta:new Float64Array(N),avg:new Float64Array(N),frozen:Array.from({length:H},()=>null)};
  });
  const root=indexes.get(tree.root);
  for(const {node,combo:id,frequencies} of locks){
    const n=nodes[indexes.get(node)];
    if(!n||n.actor==null||n.nk!==frequencies.length)throw Error('锁定节点无效，或动作概率数量与节点动作数不一致：'+node);
    const sum=frequencies.reduce((s,p)=>s+p,0), f=frequencies.map(p=>p/sum);
    if(id==='*')n.frozen.fill(f);
    else{const i=ranges[n.actor].findIndex(h=>combo(h)===id);if(i===-1)throw Error('锁定组合不在此节点行动方的合法范围：'+id);n.frozen[i]=f;}
  }

  const Hpot=pot/2, vals=new Float64Array(L), reachO=new Float64Array(L),reachI=new Float64Array(L);
  const terminal=(n,d)=>n.terminal==='showdown'?d*(Hpot+n.invested[0]):(n.winner===0?1:-1)*(Hpot+n.invested[1-n.winner]);
  for(let t=1;t<=iterations;t++){
    for(const n of nodes)if(n.actor!=null){
      n.delta.fill(0);
      for(let h=0;h<n.H;h++){
        const base=h*n.nk, fixed=n.frozen[h];
        let total=0;for(let k=0;k<n.nk;k++)total+=n.reg[base+k];
        for(let k=0;k<n.nk;k++)n.p[base+k]=fixed?fixed[k]:total?n.reg[base+k]/total:1/n.nk;
      }
    }
    for(let m=0;m<M;m++){
      const i=aa[m], j=bb[m], d=ds[m], w=ww[m];
      for(let ni=L-1;ni>=0;ni--){
        const n=nodes[ni];
        if(n.actor==null){vals[ni]=terminal(n,d);continue;}
        const start=(n.actor===0?i:j)*n.nk;
        let x=0;
        for(let k=0;k<n.nk;k++)x+=n.p[start+k]*vals[n.children[k]];
        vals[ni]=x;
      }
      reachO[root]=reachI[root]=1;
      for(let ni=root;ni<L;ni++){
        const n=nodes[ni];if(n.actor==null)continue;
        const h=n.actor===0?i:j, start=h*n.nk;
        const cf=n.actor===0?w*reachI[ni]:-w*reachO[ni], own=n.actor===0?reachO[ni]:reachI[ni];
        for(let k=0;k<n.nk;k++){
          const child=n.children[k], p=n.p[start+k];
          reachO[child]=reachO[ni]*(n.actor===0?p:1);
          reachI[child]=reachI[ni]*(n.actor===1?p:1);
          if(!n.frozen[h])n.delta[start+k]+=cf*(vals[child]-vals[ni]);
          n.avg[start+k]+=own*t*w*p;
        }
      }
    }
    for(const n of nodes)if(n.actor!=null)for(let k=0;k<n.p.length;k++)n.reg[k]=Math.max(0,n.reg[k]+n.delta[k]);
  }
  for(const n of nodes)if(n.actor!=null){
    n.ev=new Float64Array(n.p.length);n.cfReach=new Float64Array(n.H);n.actualReach=new Float64Array(n.H);
    for(let h=0;h<n.H;h++){
      const start=h*n.nk, fixed=n.frozen[h];
      let total=0;for(let k=0;k<n.nk;k++)total+=n.avg[start+k];
      for(let k=0;k<n.nk;k++)n.p[start+k]=fixed?fixed[k]:total?n.avg[start+k]/total:1/n.nk;
    }
  }
  let oopValue=0;
  for(let m=0;m<M;m++){
    const i=aa[m],j=bb[m],d=ds[m],w=ww[m];
    for(let ni=L-1;ni>=0;ni--){
      const n=nodes[ni];
      if(n.actor==null){vals[ni]=terminal(n,d);continue;}
      const start=(n.actor===0?i:j)*n.nk;
      let q=0;for(let k=0;k<n.nk;k++)q+=n.p[start+k]*vals[n.children[k]];
      vals[ni]=q;
    }
    oopValue+=w*vals[root];
    reachO[root]=reachI[root]=1;
    for(let ni=root;ni<L;ni++){
      const n=nodes[ni];if(n.actor==null)continue;
      const h=n.actor===0?i:j, start=h*n.nk;
      const cf=n.actor===0?w*reachI[ni]:w*reachO[ni], sign=n.actor===0?1:-1;
      n.cfReach[h]+=cf;n.actualReach[h]+=w*reachO[ni]*reachI[ni];
      for(let k=0;k<n.nk;k++){
        const child=n.children[k],p=n.p[start+k];
        reachO[child]=reachO[ni]*(n.actor===0?p:1);reachI[child]=reachI[ni]*(n.actor===1?p:1);
        n.ev[start+k]+=cf*sign*vals[child];
      }
    }
  }

  // Choose a single best action per information set, not per opponent hand.
  // Compute reach induced by only the other strategy, so off-path deviations count.
  function bestResponse(target, constrained){
    const vs=new Float64Array(M*L), oppReach=new Float64Array(M*L), idx=(n,m)=>n*M+m;
    for(let m=0;m<M;m++)oppReach[idx(root,m)]=1;
    for(let ni=root;ni<L;ni++){
      const n=nodes[ni];
      if(n.actor==null)continue;
      for(let m=0;m<M;m++){
        const reach=oppReach[idx(ni,m)], st=(n.actor===0?aa[m]:bb[m])*n.nk;
        for(let k=0;k<n.nk;k++)oppReach[idx(n.children[k],m)]=reach*(n.actor===target?1:n.p[st+k]);
      }
    }
    const sign=target===0?1:-1;
    for(let ni=L-1;ni>=0;ni--){
      const n=nodes[ni];
      if(n.actor==null){for(let m=0;m<M;m++)vs[idx(ni,m)]=sign*terminal(n,ds[m]);continue;}
      if(n.actor!==target){
        for(let m=0;m<M;m++){
          const st=(n.actor===0?aa[m]:bb[m])*n.nk;
          let v=0;for(let k=0;k<n.nk;k++)v+=n.p[st+k]*vs[idx(n.children[k],m)];
          vs[idx(ni,m)]=v;
        }
        continue;
      }
      const cf=new Float64Array(n.H*n.nk), pick=new Uint16Array(n.H);
      for(let m=0;m<M;m++){
        const h=target===0?aa[m]:bb[m], w=ww[m]*oppReach[idx(ni,m)];
        for(let k=0;k<n.nk;k++)cf[h*n.nk+k]+=w*vs[idx(n.children[k],m)];
      }
      for(let h=0;h<n.H;h++)for(let k=1;k<n.nk;k++)if(cf[h*n.nk+k]>cf[h*n.nk+pick[h]])pick[h]=k;
      for(let m=0;m<M;m++){
        const h=target===0?aa[m]:bb[m], fixed=constrained?n.frozen[h]:null;
        if(fixed){let v=0;for(let k=0;k<n.nk;k++)v+=fixed[k]*vs[idx(n.children[k],m)];vs[idx(ni,m)]=v;}
        else vs[idx(ni,m)]=vs[idx(n.children[pick[h]],m)];
      }
    }
    return ww.reduce((s,w,m)=>s+w*vs[idx(root,m)],0);
  }
  const nashConv=Math.max(0,bestResponse(0,false)+bestResponse(1,false));
  const constrainedNashConv=locks.length?Math.max(0,bestResponse(0,true)+bestResponse(1,true)):nashConv;
  const out=nodes.map(n=>{
    const {id,actor,invested}=n;
    if(actor==null)return {id,actor,invested,title:n.terminal==='fold'?'弃牌结算':'摊牌结算',terminal:n.terminal,winner:n.winner,hands:[],actions:[]};
    const reach=n.actualReach.reduce((s,v)=>s+v,0), totals=new Float64Array(n.nk);
    const hands=ranges[actor].flatMap((h,i)=>{
      const w=n.actualReach[i],cf=n.cfReach[i];
      if(cf<=REACH)return [];
      const start=i*n.nk;
      const frequencies=Array.from(n.p.subarray(start,start+n.nk));
      for(let k=0;k<n.nk;k++)totals[k]+=w*frequencies[k];
      return [{combo:combo(h),hand:omaha?combo(h):handClass(h.a,h.b),reach:w,frequencies,ev:Array.from(n.ev.subarray(start,start+n.nk),z=>z/cf),equity:eq[actor][i]/eqw[actor][i],locked:!!n.frozen[i]}];
    });
    const title=(actor===0?'OOP':'IP')+' · '+(invested[1-actor]>invested[actor]?'面对 '+(invested[1-actor]-invested[actor]).toFixed(2).replace(/\.?0+$/,'')+' BB':'首次行动');
    return {id,actor,invested,title,reach,actions:n.actions.map((a,k)=>({...a,frequency:reach?totals[k]/reach:null})),hands};
  });
  const provenance=omaha?'本地奥马哈河牌 CFR · 配置的限池下注树':'本地河牌 CFR · 配置的多尺寸下注树';
  const game=omaha?{variant:holeCount===4?'plo4':'plo5'}:{};
  return {version:omaha?omahaVersion:version,street:'river',provenance,...game,cfg,iterations,matchups:M,work,root:tree.root,nashConv,constrainedNashConv,oopValue,nodes:out};
}
