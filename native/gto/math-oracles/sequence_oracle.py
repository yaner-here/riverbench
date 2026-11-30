"""Independent finite-game oracle for the supplied range-line snapshots.

Enumerates compatible private cards and ordered public runouts, then builds sparse
sequence payoffs. Does not import the poker solver, run its CLI or read its outputs.
"""
from collections import Counter, defaultdict
from fractions import Fraction as F
from functools import lru_cache
from itertools import combinations, permutations, product
from pathlib import Path
import json, math

D=Path(__file__).resolve().parent
ROOT = D.parent
EX = ROOT / 'tests/examples'
REPLAY_FIXTURES = ROOT / 'tests/replay-fixtures'
def read(path):
    m=dict(seats=[],menu={})
    for line in path.read_text().splitlines():
        k,*v=line.split()
        if k=='state': m['actor'],m['post'],m['price'],m['inc'],m['count'],m['min'],m['external_dead_pot'],*_=map(int,v)
        elif k in ('deck','board'): m[k]=v[1:]
        elif k=='seat': m['seats'].append((list(map(int,v[:-1])),[]))
        elif k=='hand': m['seats'][-1][1].append((int(v[0]),tuple(v[1:])))
        elif k in ('bets','sizes','raises','oop_bets','ip_bets','oop_raises','ip_raises'):
            m['menu'][int(v[0]),k]=[x if x=='allin' else int(x) for x in v[1:]]
    return m

@lru_cache(None)
def rank5(cards):
    vals=['23456789TJQKA'.index(c[0])+2 for c in cards]
    grouped=sorted(((v,k) for k,v in Counter(vals).items()),reverse=True)
    shape=tuple(v for v,k in grouped)
    order=tuple(k for v,k in grouped)
    straight=0
    if len(set(vals))==5:
        if max(vals)-min(vals)==4:straight=max(vals)
        elif set(vals)=={14,2,3,4,5}:straight=5
    flush=len({c[1] for c in cards})==1
    if straight and flush:return (8,straight)
    if shape==(4,1):return (7,*order)
    if shape==(3,2):return (6,*order)
    if flush:return (5,*order)
    if straight:return (4,straight)
    return ({(3,1,1):3,(2,2,1):2,(2,1,1,1):1}.get(shape,0),*order)

@lru_cache(None)
def rank(hand,board):
    return max(rank5(tuple(sorted(cards))) for cards in combinations(hand+board,5))

class Game:
    def __init__(self, path):
        m=self.m=read(path)
        self.n=len(m['seats'])
        self.players=[i for i,(s,h) in enumerate(m['seats']) if not s[4] and s[0]>0]
        self.count={p:1 for p in self.players}
        self.info=[{} for p in range(self.n)]
        self.terms=defaultdict(lambda:[F(0)]*self.n)
        self.worlds=self.chances=0
        self.leaves=0
        roots=[]
        assert all(hands or seat[4] for seat,hands in m['seats'])
        for joint in product(*(hands or [(1, ())] for _,hands in m['seats'])):
            w=math.prod(t[0] for t in joint)
            holes=tuple(t[1] for t in joint)
            used=[c for h in holes for c in h]+m['board']
            if len(set(used))!=len(used):continue
            rest=sorted(set(m['deck'])-set(used))
            if m['board']:
                runs=list(permutations(rest,5-len(m['board'])))
            else:
                runs=[flop + later for flop in combinations(rest, 3)
                      for later in permutations(sorted(set(rest)-set(flop)), 2)]
            if runs:roots.append((w,holes,runs))
        total=sum(z[0] for z in roots)
        self.worlds=len(roots)
        self.mass=F(0); self.hand_mass=defaultdict(F)
        for w,h,runs in roots:
            self.hand_mass["".join(h[m["actor"]])]+=F(w,total)
            for run in runs:
                self.chances+=1
                chance=F(w,total*len(runs)); self.mass+=chance
                self.branch(h,run,tuple(m['board']),tuple(s[1] for s,_ in m['seats']),
                    tuple(s[2] for s,_ in m['seats']),tuple(s[4] for s,_ in m['seats']),
                    tuple(s[5] for s,_ in m['seats']),m['actor'],m['price'],m['inc'],m['count'],
                    '',(0,)*self.n,chance)
        assert self.mass==1
        self.order={p:list(self.info[p].values()) for p in self.players}
        for p,items in self.order.items():
            items.sort(key=lambda it:it['seq'][0])
            assert all(it['parent']<min(it['seq']) for it in items)
    def branch(self,h,run,b,paid,street,fold,last,actor,price,inc,count,path,seq,chance):
        m=self.m
        def behind(i):return sum(m['seats'][i][0][:2])-paid[i]
        active=[i for i in range(self.n) if not fold[i]]
        if len(active)==1 or (actor is None and len(b)==5):
            returns=[-v for v in paid];prev=0
            for level in sorted(set(paid)-{0}):
                donors=[i for i,x in enumerate(paid) if x>=level]
                pool=len(donors)*(level-prev);prev=level
                elig=[i for i in donors if not fold[i]]
                if len(donors)==1:winners=donors
                elif len(elig)<=1:winners=elig
                else:
                    scores=[rank(h[i],b) for i in elig]
                    winners=[i for i,r in zip(elig,scores) if r==max(scores)]
                assert winners
                q,r=divmod(pool,len(winners))
                for j,i in enumerate(winners):returns[i]+=q+int(j<r)
            assert sum(returns)==0
            dst=self.terms[tuple(seq[p] for p in self.players)]
            for i,a in enumerate(returns):dst[i]+=chance*a
            self.leaves+=1
            return
        if actor is None:
            candidates=[i for i in range(self.n) if i in active and behind(i)>0]
            order=[(m['post']+i)%self.n for i in range(self.n)]
            nxt=next((i for i in order if i in candidates),None) if len(candidates)>1 else None
            dealt=3 if not b else 1
            self.branch(h,run[dealt:],b+run[:dealt],paid,(0,)*self.n,fold,(-1,)*self.n,nxt,0,m['min'],0,
                        path+'/deal:'+''.join(run[:dealt]),seq,chance)
            return
        i=actor;stage=len(b)-2 if b else 0
        menu=m['menu'];actions=['fold','call'] if street[i]<price else ['check']
        if (count<menu.get((stage,'raises'),[0])[0] and
            (last[i]<0 or price-last[i]>=inc) and any(j!=i and behind(j)>0 for j in active)):
            side = 'oop' if i == m['post'] else 'ip'
            specialized = (stage, side + ('_raises' if price else '_bets'))
            default = (stage, 'sizes' if price else 'bets')
            for size in menu.get(specialized, menu.get(default, [])):
                to = street[i]+behind(i) if size=='allin' else size
                if to>price and to<=street[i]+behind(i) and (to-price>=max(inc,m['min']) or to==street[i]+behind(i)):actions.append('raise_to:'+str(to))
            actions = list(dict.fromkeys(actions))
        key=(path,''.join(h[i]))
        if key not in self.info[i]:
            s=self.count[i];self.count[i]+=len(actions)
            self.info[i][key]=dict(history=path,hand=key[1],actions=actions,
                parent=seq[i],seq=list(range(s,s+len(actions))))
        it=self.info[i][key]
        assert it['parent']==seq[i] and it['actions']==actions
        for a,t in zip(actions,it['seq']):
            pp,ss,ff,ll,qq=map(list,(paid,street,fold,last,seq));qq[i]=t
            pr,ic,cnt=price,inc,count
            if a=='fold':ff[i]=1
            else:
                to=min(price,ss[i]+behind(i)) if a=='call' else ss[i] if a=='check' else int(a.split(':')[1])
                if to>price:pr=to;ic=max(inc,to-price);cnt+=1
                pp[i]+=to-ss[i];ss[i]=to;ll[i]=pr
            able=[j for j in range(self.n) if not ff[j] and sum(m['seats'][j][0][:2])>pp[j]]
            nxt=next((j for off in range(1,self.n+1) if (j:=(i+off)%self.n) in able and (ss[j]<pr or ll[j]<0 and len(able)>1)),None)
            self.branch(h,run,b,tuple(pp),tuple(ss),tuple(ff),tuple(ll),nxt,pr,ic,cnt,path+('/' if path else '')+str(i)+':'+a,tuple(qq),chance)

    def eval(self,pol,*,exact=True):
        """Evaluate in rational arithmetic, or use floats for larger trees."""
        scalar = F if exact else float
        tolerance = 0 if exact else 1e-10
        x={}
        for p in self.players:
            r=[scalar(1)]*self.count[p]
            for it in self.order[p]:
                probs=pol[p,it['history'],it['hand']]
                assert sum(probs)==1 and min(probs)>=0
                if not exact: probs = map(float, probs)
                for j,q in zip(it['seq'],probs):r[j]=r[it['parent']]*q
            x[p]=r
        v=[scalar(0)]*self.n;g={p:[scalar(0)]*self.count[p] for p in self.players}
        for ids,row in self.terms.items():
            if not exact: row = list(map(float, row))
            weights=[x[p][i] for p,i in zip(self.players,ids)]
            joint=math.prod(weights)
            for i in range(self.n):v[i]+=joint*row[i]
            for k,p in enumerate(self.players):g[p][ids[k]]+=math.prod(weights[:k]+weights[k+1:])*row[p]
        br=v.copy()
        for p in self.players:
            for it in reversed(self.order[p]):
                g[p][it['parent']]+=max(g[p][a] for a in it['seq'])
            br[p]=g[p][0]
        assert abs(sum(v))<=tolerance and all(y+tolerance>=x for x,y in zip(v,br))
        return v,br

    def root_action_values(self,pol):
        """Counterfactual expected utility under a one-off forced root action."""
        p=self.m['actor']
        opp={}
        for q in self.players:
            if q==p:continue
            x=[F(1)]*self.count[q]
            for it in self.order[q]:
                for a,t in zip(it['seq'],pol[q,it['history'],it['hand']]):x[a]=x[it['parent']]*t
            opp[q]=x
        g=[F(0)]*self.count[p]
        for ids,values in self.terms.items():
            prob=math.prod(opp[q][a] for q,a in zip(self.players,ids) if q!=p)
            g[ids[self.players.index(p)]]+=values[p]*prob
        root={}
        for it in reversed(self.order[p]):
            if it['history']=='':
                root[it['hand']]={a:g[k]/self.hand_mass[it['hand']] for a,k in zip(it['actions'],it['seq'])}
            g[it['parent']]+=sum(g[a]*w for a,w in zip(it['seq'],pol[p,it['history'],it['hand']]))
        return root

def get_policy(game, realizations):
    policy={}
    for p in game.players:
        x=realizations[p]
        for it in game.order[p]:
            vals=[max(0,x[s]) for s in it['seq']]
            z=sum(vals)
            if z>1e-9: vals=[F(float(v/z)).limit_denominator(1000000) for v in vals]
            else: vals=[F(1,len(vals))]*len(vals)
            policy[p,it['history'],it['hand']]=[v/sum(vals) for v in vals]
    return policy

def minimax(g, *, bound_root=False):
    import numpy as np
    from scipy.optimize import linprog
    from scipy.sparse import coo_matrix, hstack
    p,q=g.players
    root_bounds={}
    def flow(i):
        rows=[0];cols=[0];data=[1.]
        for k,t in enumerate(g.order[i],1):
            cols.extend([t['parent'],*t['seq']]);rows.extend([k]*(1+len(t['seq'])));data.extend([-1.,*([1.]*len(t['seq']))])
        return coo_matrix((data,(rows,cols)),shape=(1+len(g.order[i]),g.count[i])).tocsr()
    def optimize(i,j,axis):
        E,Fmat=flow(i),flow(j)
        A=coo_matrix(([float(row[i]) for row in g.terms.values()],
            ([pair[axis] for pair in g.terms],[pair[1-axis] for pair in g.terms])),
            shape=(g.count[i],g.count[j])).tocsr()
        N=g.count[i];M=Fmat.shape[0]
        program=dict(
            A_ub=hstack([-A.transpose(),Fmat.transpose()]),b_ub=np.zeros(g.count[j]),
            A_eq=hstack([E,coo_matrix((E.shape[0],M))]),b_eq=[1]+[0]*(E.shape[0]-1),
            bounds=[(0,None)]*N+[(None,None)]*M,method='highs',
            options={'primal_feasibility_tolerance':1e-9,'dual_feasibility_tolerance':1e-9})
        def solve_lp(objective):
            answer=linprog(objective,**program)
            if not answer.success:raise ValueError(answer.message)
            return answer.x
        solution=solve_lp([0]*N+[-1]+[0]*(M-1))
        if bound_root and i==g.m['actor']:
            # Root sequences have a unit parent. Their realization weights
            # therefore bound the conditional frequencies at near-optimal play.
            program['bounds'][N]=(solution[N]-1e-9,None)
            for info in g.order[i]:
                if info['history']:continue
                for action,index in zip(info['actions'],info['seq']):
                    objective=np.zeros(N+M)
                    objective[index]=1
                    lower=solve_lp(objective)[index]
                    upper=solve_lp(-objective)[index]
                    root_bounds[info['hand'],action]=(float(lower),float(upper))
        return solution[:N]
    policy=get_policy(g,{p:optimize(p,q,0),q:optimize(q,p,1)})
    return (policy,root_bounds) if bound_root else policy

def save(g,pol,path):
    ev,br=g.eval(pol)
    body=dict(players=g.players,worlds=g.worlds,ordered_deals=g.chances,terminals=g.leaves,weighted_sequence_cells=len(g.terms),
       ev=list(map(str,ev)),best_response=list(map(str,br)),gains=[str(b-a) for a,b in zip(ev,br)],nashconv=str(sum(br)-sum(ev)),
       policy=[dict(seat=p,history=it['history'],hand=it['hand'],actions=it['actions'],probability=list(map(str,pol[p,it['history'],it['hand']]))) for p in g.players for it in g.order[p]])
    path.write_text(json.dumps(body,ensure_ascii=False,indent=1)+'\n');print(path.stem,len(body['policy']),[round(float(x),6) for x in ev],float(F(body['nashconv'])),flush=True)
    return body
def loadpol(path):
    return {(z['seat'],z['history'],z['hand']):list(map(F,z['probability'])) for z in json.loads(path.read_text())['policy']}

if __name__=='__main__':
    import sys
    cases = json.loads((REPLAY_FIXTURES / 'range-lines.json').read_text(encoding='utf-8'))
    spots = [(REPLAY_FIXTURES / case['spot']).resolve() for case in cases]
    for f in sorted(spots, key=lambda path: path.name):
        g=Game(f);name=f.name.removesuffix('.spot.gto');path=D/'certificates'/(name+'.json')
        if '--verify' in sys.argv:
            pol=loadpol(path);v,br=g.eval(pol); cert=json.loads(path.read_text())
            assert cert['ev']==list(map(str,v)) and cert['best_response']==list(map(str,br))
            print(name,'verified',len(pol),float(sum(br)-sum(v)))
        elif len(g.players)==2:save(g,minimax(g),path)
        else:
            # The exact verified certificates are distributed as inputs. Preserve them.
            v,br=g.eval(loadpol(path)); print(name,'verified existing',float(sum(br)-sum(v)))
