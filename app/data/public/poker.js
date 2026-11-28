export const ranks = 'AKQJT98765432', suits = 'shdc';
export const deck = [...ranks].flatMap(r => [...suits].map(s => r+s));
const id = new Map(deck.map((c,i)=>[c,i]));
export const cardText = i => deck[i];
export function cards(input) {
  const v=String(input??'').trim();
  if (!v) return [];
  const matches = [...v.matchAll(/([2-9tjqka]|10)([shdc♠♥♦♣])/gi)];
  if (v.replace(/([2-9tjqka]|10)([shdc♠♥♦♣])/gi,'').replace(/[\s,;\[\]-]/g,'')) throw Error('请输入有效牌，如 As Kd 7h。');
  const out=matches.map(([,r,s])=>id.get((r==='10'?'T':r.toUpperCase())+({'♠':'s','♥':'h','♦':'d','♣':'c'}[s]??s.toLowerCase())));
  if(new Set(out).size!==out.length) throw Error('牌面中有重复的牌。');
  return out;
}
export function handClass(a,b){
  const lo=Math.min(a,b), hi=Math.max(a,b), x=deck[lo], y=deck[hi];
  return x[0]+y[0]+(x[0]===y[0]?'':(x[1]===y[1]?'s':'o'));
}
const combos={};
for(let a=0;a<52;a++)for(let b=a+1;b<52;b++)(combos[handClass(a,b)]??=[]).push([a,b]);
export const grid=Array.from({length:169},(_,i)=>{
  const a=Math.floor(i/13),b=i%13;
  return ranks[Math.min(a,b)]+ranks[Math.max(a,b)]+(a===b?'':a<b?'s':'o');
});
export function parseRange(input, blocked=[]){
  const all=new Map();
  const bans=new Set(blocked);
  for(const raw of String(input??'').trim().split(/[\s,;]+/).filter(Boolean)){
    const [token, weight, ...rest]=raw.split(':');
    const w=weight===undefined?1:Number(weight);
    if(rest.length||weight===''||!Number.isFinite(w)||w<0||w>1) throw Error('范围权重须介于 0 和 1，例如 AKs:0.5。');
    const norm=token.slice(0,2).toUpperCase()+token.slice(2).toLowerCase();
    const pairPlus=/^([2-9TJQKA])\1\+$/.exec(norm);
    const suitedPlus=/^([2-9TJQKA])([2-9TJQKA])([so])\+$/.exec(norm);
    const hiIdx=suitedPlus?ranks.indexOf(suitedPlus[1]):-1, loIdx=suitedPlus?ranks.indexOf(suitedPlus[2]):-1;
    const items=norm==='*'?Object.values(combos).flat():pairPlus?[...ranks.slice(0,ranks.indexOf(pairPlus[1])+1)].flatMap(r=>combos[r+r]):(suitedPlus&&loIdx>hiIdx)?[...ranks.slice(hiIdx+1,loIdx+1)].flatMap(r=>combos[suitedPlus[1]+r+suitedPlus[3]]):combos[norm]??[cards(token)];
    for(const c of items){
      if(c.length!==2) throw Error('无法识别范围项：'+raw);
      const [a,b]=c.toSorted((x,y)=>x-y);
      if(!bans.has(a)&&!bans.has(b)) { if(w) all.set(a*52+b,{a,b,w}); else all.delete(a*52+b); }
    }
  }
  return [...all.values()].sort((u,v)=>u.a-v.a||u.b-v.b);
}
const encode=(cat,arr)=>Array.from({length:5},(_,i)=>arr[i]??0).reduce((n,x)=>n*15+x,cat);
function straight(bits){
  if(bits&(1<<14))bits|=2;
  for(let hi=14;hi>=5;--hi)if(((bits>>(hi-4))&31)===31)return hi;
  return 0;
}
export function score(cs){
  const counts=new Uint8Array(15), masks=new Uint16Array(4);
  let mask=0;
  for(const c of cs){const r=14-(c>>2); counts[r]++; mask|=1<<r; masks[c%4]|=1<<r;}
  const rs=[], pairs=[], triples=[], single=[];
  for(let r=14;r>=2;--r)if(counts[r]){rs.push(r);if(counts[r]===2)pairs.push(r);if(counts[r]===3)triples.push(r);if(counts[r]===1)single.push(r);}
  const flush=[...masks].map(b=>rs.filter(r=>b&(1<<r))).find(v=>v.length>=5);
  const sf=flush&&straight(flush.reduce((b,r)=>b|(1<<r),0));
  if(sf)return encode(8,[sf]);
  const q=rs.find(r=>counts[r]===4);
  if(q)return encode(7,[q,rs.find(r=>r!==q)]);
  if(triples.length&&(pairs.length||triples.length>1))return encode(6,[triples[0],Math.max(pairs[0]??0,triples[1]??0)]);
  if(flush)return encode(5,flush);
  const st=straight(mask);
  if(st)return encode(4,[st]);
  if(triples.length)return encode(3,[triples[0],...single.slice(0,2)]);
  if(pairs.length>=2)return encode(2,[pairs[0],pairs[1],rs.find(r=>r!==pairs[0]&&r!==pairs[1])]);
  if(pairs.length)return encode(1,[pairs[0],...single.slice(0,3)]);
  return encode(0,rs);
}
export function equity({hero,villain,board='',samples=15000,seed=42}){
  return showdownEquity({hero,opponents:[villain ?? ''],board,samples,seed});
}
/** @param {{hero: string, opponents: (string | null)[], board?: string, samples?: number, seed?: number}} input */
export function showdownEquity({hero,opponents,board='',samples=15000,seed=42}){
  const a=cards(hero), hands=opponents.map(hand=>hand===null?null:cards(hand)), d=cards(board);
  const known=[...a,...hands.flatMap(hand=>hand??[]),...d];
  if(a.length!==2||!hands.length||hands.length>9||hands.some(hand=>hand!==null&&hand.length!==2)||
    d.length>5||new Set(known).size!==known.length)throw Error('每位玩家各需两张底牌，公共牌最多五张，不能重复。');
  const blocked=new Set(known);
  const pool=deck.map((_,i)=>i).filter(card=>!blocked.has(card));
  const n=5-d.length;
  const draws=n+2*hands.filter(hand=>hand===null).length;
  const exact=draws===n&&n<=2;
  let wins=0,ties=0,total=0,share=0;
  function count(extra){
    const run=d.concat(extra);
    const heroScore=score(a.concat(run));
    let tiedPlayers=1, nextCard=n;
    total++;
    for(const hand of hands){
      // Unknown hands draw disjoint cards after the sampled board.
      const opponent=hand??pool.slice(nextCard,nextCard+2);
      if(hand===null)nextCard+=2;
      const opponentScore=score(opponent.concat(run));
      if(opponentScore>heroScore)return;
      if(opponentScore===heroScore)tiedPlayers++;
    }
    if(tiedPlayers===1)wins++;
    else ties++;
    share+=1/tiedPlayers;
  }
  if(exact){
    if(!n)count([]);
    if(n===1)for(const x of pool)count([x]);
    if(n===2)for(let i=0;i<pool.length;i++)for(let j=i+1;j<pool.length;j++)count([pool[i],pool[j]]);
  } else {
    const N=Math.max(100,Math.min(50000,Math.trunc(Number(samples))||15000));
    let x=Number(seed)|0;if(!x)x=42;
    for(let i=0;i<N;i++){
      for(let j=0;j<draws;j++){
        x^=x<<13;x^=x>>>17;x^=x<<5;
        const k=j+((x>>>0)%(pool.length-j));[pool[j],pool[k]]=[pool[k],pool[j]];
      }
      count(pool.slice(0,n));
    }
  }
  return {wins,ties,losses:total-wins-ties,total,exact,equity:share/total};
}
export function icm({stacks,payouts}){
  if(!Array.isArray(stacks)||!Array.isArray(payouts)||stacks.length<2||stacks.length>12||payouts.length>stacks.length||!payouts.length||stacks.some(x=>!Number.isFinite(x)||x<=0)||payouts.some(x=>!Number.isFinite(x)||x<0)||payouts.some((x,i)=>i>0&&x>payouts[i-1]))throw Error('输入 2–12 个正筹码量，以及不多于人数的非递增奖金。');
  const n=stacks.length,N=1<<n, dp=new Float64Array(N), out=new Float64Array(n);
  dp[N-1]=1;
  for(let mask=N-1;mask>0;--mask){
    if(!dp[mask])continue;
    let sum=0,k=0,scale=0;
    for(let i=0;i<n;i++)if(mask&(1<<i)){scale=Math.max(scale,stacks[i]);k++;}
    for(let i=0;i<n;i++)if(mask&(1<<i))sum+=stacks[i]/scale;
    if(n-k>=payouts.length)continue;
    for(let i=0;i<n;i++)if(mask&(1<<i)){
      const p=dp[mask]*((stacks[i]/scale)/sum);
      out[i]+=p*payouts[n-k]; dp[mask^(1<<i)]+=p;
    }
  }
  return [...out];
}
