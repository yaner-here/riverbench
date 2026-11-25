import {cards,parseRange,score,cardText,handClass} from './public/poker.js';
export const version='river-cfr-2';
const clamp=(x,l,h)=>Math.max(l,Math.min(x,h));
const clash=(u,v)=>u.a===v.a||u.a===v.b||u.b===v.a||u.b===v.b;
const cfgNodes=['oop','ipAfterCheck','ipFacingBet','oopFacingBet'];
const titles=['OOP 首次行动','IP 面对过牌','IP 面对下注','OOP 过牌后面对下注'];
const names=[['过牌','下注'],['过牌','下注'],['弃牌','跟注'],['弃牌','跟注']];
export function normalize(raw){
  const board=cards(raw.board), pot=Number(raw.pot), stack=Number(raw.stack), bet=Number(raw.bet);
  if(board.length!==5||!Number.isFinite(pot)||pot<=0||pot>1e5||!Number.isFinite(stack)||stack<=0||stack>1e5||!Number.isFinite(bet)||bet<=0||bet>stack)throw Error('需要五张不重复的河牌牌面、正底池和底池外有效筹码，下注额不得超过有效筹码。');
  for(const x of [raw.oop,raw.ip])if(typeof x!=='string'||x.length>16000)throw Error('对手范围格式不合法。');
  const iterations=Number(raw.iterations??1200);
  if(!Number.isInteger(iterations)||iterations<20||iterations>10000)throw Error('迭代数须为 20–10000 的整数。');
  const lock=raw.lock==null?null:{node:raw.lock.node,freq:Number(raw.lock.freq)};
  if(lock&&(!cfgNodes.includes(lock.node)||!Number.isFinite(lock.freq)||lock.freq<0||lock.freq>1))throw Error('锁定节点频率须介于 0 和 1。');
  return {board:board.map(cardText).join(' '),oop:raw.oop.trim(),ip:raw.ip.trim(),pot,stack,bet,iterations,lock};
}
export function solve(raw){
  const cfg=normalize(raw), {pot,bet,iterations,lock}=cfg, board=cards(cfg.board), H=pot/2, T=H+bet;
  const A=parseRange(cfg.oop,board), B=parseRange(cfg.ip,board);
  if(!A.length||!B.length)throw Error('去除公共牌后两边都至少需要一个手牌组合。');
  const work=A.length*B.length*iterations;
  if(work>50e6)throw Error('求解工作量超过本机上限，请缩小范围或减少迭代次数。');
  const marks=[A,B].map(range=>range.map(h=>score([...board,h.a,h.b])));
  const as=[],bs=[],vs=[],ws=[];
  for(let i=0;i<A.length;i++)for(let j=0;j<B.length;j++)if(!clash(A[i],B[j])){
    as.push(i);bs.push(j); vs.push(Math.sign(marks[0][i]-marks[1][j])); ws.push(A[i].w*B[j].w);
  }
  const M=as.length,Z=ws.reduce((s,w)=>s+w,0);
  if(!M||!(Z>0))throw Error('双方范围之间没有可同时发出的底牌组合。');
  const a=Int32Array.from(as),b=Int32Array.from(bs),v=Int8Array.from(vs),w=Float64Array.from(ws,x=>x/Z);
  // Blocker-adjusted showdown equity before action, not conditioned on reach.
  const eq=[new Float64Array(A.length),new Float64Array(B.length)];
  const eqMass=[new Float64Array(A.length),new Float64Array(B.length)];
  for(let m=0;m<M;m++){
    eq[0][a[m]]+=w[m]*(v[m]+1)/2;eqMass[0][a[m]]+=w[m];
    eq[1][b[m]]+=w[m]*(1-v[m])/2;eqMass[1][b[m]]+=w[m];
  }
  const counts=[A.length,B.length,B.length,A.length];
  const vec=()=>counts.map(n=>new Float64Array(n));
  const r0=vec(),r1=vec(),d0=vec(),d1=vec(),p=vec(),s=vec(),norm=vec();
  const [dx,dbet,dcallB,dcallA]=p, locked=lock?cfgNodes.indexOf(lock.node):-1;
  for(let t=1;t<=iterations;t++){
    for(let g=0;g<4;g++)for(let k=0;k<counts[g];k++){
      const sum=r0[g][k]+r1[g][k];
      p[g][k]=g===locked?lock.freq:sum>0?r1[g][k]/sum:0.5;
    }
    for(let g=0;g<4;g++)for(let k=0;k<counts[g];k++){
      // Branch 0 for OOP first action (check) is own reach at node 3.
      const f=t*(g===3?(1-dx[k]):1);
      s[g][k]+=f*p[g][k];norm[g][k]+=f;
      d0[g][k]=d1[g][k]=0;
    }
    for(let m=0;m<M;m++){
      const i=a[m],j=b[m], prob=w[m], X=v[m]*H,Y=v[m]*T;
      const x=dx[i],y=dbet[j], c=dcallB[j],d=dcallA[i];
      const facedBet=d*Y+(1-d)*-H, checked=(1-y)*X+y*facedBet, betted=(1-c)*H+c*Y;
      const delA=betted-checked,delB=X-facedBet,delC=H-Y,delD=Y+H;
      d0[0][i]-=prob*x*delA;d1[0][i]+=prob*(1-x)*delA;
      d0[1][j]-=prob*(1-x)*y*delB;d1[1][j]+=prob*(1-x)*(1-y)*delB;
      d0[2][j]-=prob*x*c*delC;d1[2][j]+=prob*x*(1-c)*delC;
      d0[3][i]-=prob*y*d*delD;d1[3][i]+=prob*y*(1-d)*delD;
    }
    for(let g=0;g<4;g++)if(g!==locked)for(let k=0;k<counts[g];k++){
      r0[g][k]=Math.max(0,r0[g][k]+d0[g][k]);r1[g][k]=Math.max(0,r1[g][k]+d1[g][k]);
    }
  }
  for(let g=0;g<4;g++)for(let k=0;k<counts[g];k++)p[g][k]=g===locked?lock.freq:norm[g][k]?clamp(s[g][k]/norm[g][k],0,1):0.5;
  const e0=vec(),e1=vec(),reach=vec();
  let profile=0;
  for(let m=0;m<M;m++){
    const i=a[m],j=b[m],prob=w[m], X=v[m]*H,Y=v[m]*T;
    const x=dx[i],y=dbet[j],c=dcallB[j],d=dcallA[i];
    const faced=d*Y+(1-d)*-H, checked=(1-y)*X+y*faced, betted=(1-c)*H+c*Y;
    e0[0][i]+=prob*checked;e1[0][i]+=prob*betted;reach[0][i]+=prob;
    e0[1][j]-=prob*(1-x)*X;e1[1][j]-=prob*(1-x)*faced;reach[1][j]+=prob*(1-x);
    e0[2][j]-=prob*x*H;e1[2][j]-=prob*x*Y;reach[2][j]+=prob*x;
    e0[3][i]-=prob*y*H;e1[3][i]+=prob*y*Y;reach[3][i]+=prob*y;
    profile+=prob*((1-x)*checked+x*betted);
  }
  const b0=new Float64Array(A.length), b1=new Float64Array(B.length);
  for(let m=0;m<M;m++){
    const i=a[m],j=b[m], prob=w[m], X=v[m]*H,Y=v[m]*T;
    const aCall=e1[3][i]>e0[3][i];
    b0[i]+=prob*((1-dbet[j])*X+dbet[j]*(aCall?Y:-H));
    b1[j]-=prob*(1-dx[i])*(dcallA[i]*Y+(1-dcallA[i])*-H);
  }
  const sumBR0=b0.reduce((s,v,i)=>s+Math.max(v,e1[0][i]),0);
  const sumBR1=b1.reduce((s,v,j)=>s+Math.max(v,e0[1][j])+Math.max(e0[2][j],e1[2][j]),0);
  const nodes=counts.map((n,g)=>{
    const source=g===0||g===3?A:B;
    const hands=source.flatMap(({a,b},i)=>{
      const rr=reach[g][i];
      const reachWeight=g===3?rr*(1-dx[i]):rr;
      const side=(g===0||g===3)?0:1;
      return rr>1e-15?[{combo:cardText(a)+cardText(b),hand:handClass(a,b),p:p[g][i],reach:reachWeight,ev:[e0[g][i]/rr,e1[g][i]/rr],equity:eq[side][i]/eqMass[side][i]}]:[];
    });
    const total=hands.reduce((s,h)=>s+h.reach,0);
    return {id:cfgNodes[g],title:titles[g],actions:names[g],hands,reach:total,frequency:total?hands.reduce((s,h)=>s+h.p*h.reach,0)/total:null};
  });
  return {version,street:'river',provenance:'本地河牌 CFR · 双人简化树',cfg,iterations,matchups:M,work,oopValue:profile,ipValue:-profile,nashConv:Math.max(0,sumBR0+sumBR1),unconstrained:true,nodes};
}
