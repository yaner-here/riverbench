// Common bounded heads-up, zero-sum public-tree CFR. Callers supply
// pair-conditioned chance and terminal utility; nodes are in parent-first order.
export function fillCfrNodes(tree,ranges){
  const indexes=new Map(tree.nodes.map((n,i)=>[n.id,i]));
  const nodes=tree.nodes.map(n=>{
    const nk=n.actions.length,children=n.actions.map(a=>indexes.get(a.child));
    if(n.kind!=='decision')return {...n,nk,children};
    const H=ranges[n.actor].length,N=H*nk;
    return {...n,nk,H,children,p:new Float64Array(N),reg:new Float64Array(N),delta:new Float64Array(N),avg:new Float64Array(N)};
  });
  return {nodes,root:indexes.get(tree.root)};
}
export function runPublicCfr({nodes,root,na,nb,ww,iterations,qProb,terminal,observePair}){
  const L=nodes.length,M=ww.length;
  const vals=new Float64Array(L),ro=new Float64Array(L),ri=new Float64Array(L),rc=new Float64Array(L);
  function backward(i,j,m){
    for(let ni=L-1;ni>=0;ni--){
      const n=nodes[ni];
      if(n.kind==='terminal'){vals[ni]=terminal(n,m);continue;}
      let value=0;
      if(n.kind==='chance'){
        for(let k=0;k<n.nk;k++)value+=qProb(m,n,k)*vals[n.children[k]];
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
          for(let k=0;k<n.nk;k++){const child=n.children[k];ro[child]=ro[ni];ri[child]=ri[ni];rc[child]=rc[ni]*qProb(m,n,k);}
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

  let oopValue=0;
  for(let m=0;m<M;m++){
    const i=na[m],j=nb[m],w=ww[m];
    observePair?.(i,j,m,w);
    backward(i,j,m);
    oopValue+=w*vals[root];ro[root]=ri[root]=rc[root]=1;
    for(let ni=root;ni<L;ni++){
      const n=nodes[ni], chance=rc[ni]*w, actual=ro[ni]*ri[ni]*chance;
      n.reach+=actual;
      if(n.kind==='terminal')continue;
      if(n.kind==='chance'){
        for(let k=0;k<n.nk;k++){
          const child=n.children[k], p=qProb(m,n,k);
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
        for(let k=0;k<n.nk;k++)cfReach[n.children[k]*M+m]=r*(n.kind==='chance'?qProb(m,n,k):n.actor===target?1:n.p[st+k]);
      }
    }
    const sign=target===0?1:-1;
    for(let ni=L-1;ni>=0;ni--){
      const n=nodes[ni], base=ni*M;
      if(n.kind==='terminal'){for(let m=0;m<M;m++)v[base+m]=sign*terminal(n,m);continue;}
      if(n.kind==='chance'||n.actor!==target){
        for(let m=0;m<M;m++){
          const st=(n.actor===0?na[m]:nb[m])*n.nk;
          let q=0;for(let k=0;k<n.nk;k++)q+=(n.kind==='chance'?qProb(m,n,k):n.p[st+k])*v[n.children[k]*M+m];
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
  return {nashConv,oopValue};
}
