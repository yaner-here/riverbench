from itertools import combinations
from collections import Counter,defaultdict
from fractions import Fraction as F
import json
from pathlib import Path
board=('2c','2d','2h','2s','3d')
ranks='23456789TJQKA'
deck=[r+s for r in ranks for s in 'cdhs' if r+s not in board]
opps=[('Ks','Kh'),('Qs','Qh'),('Js','Jh')]
by_equity=Counter();by_kicker=defaultdict(Counter);by_m=Counter();tot=Counter()
rows={};avg=F(0);btn=F(0)
for hand in combinations(deck,2):
 legal=[o for o in opps if not(set(o)&set(hand))]
 k=max(ranks.index(c[0]) for c in (*hand,'3d'))
 ks=[max(ranks.index(c[0]) for c in o) for o in legal]
 w=sum(k>x for x in ks);t=sum(k==x for x in ks);l=len(ks)-w-t;m=len(ks)
 prob=F(m,2970);eq=F(2*w+t,2*m)
 ev=-16+34*eq;fold=F(-6);act='call' if ev>fold else 'fold' if ev<fold else 'mix'
 avg+=prob*max(ev,fold)
 by_m[m]+=1;tot[act]+=1;tot['prob_'+act]+=prob;by_equity[eq,act]+=1;by_kicker[ranks[k]][act]+=1
 rows[''.join(sorted(hand))]=dict(hand=hand,opponent_combinations=m,matchups=[w,t,l],reach=str(prob),equity=str(eq),ev_fold=str(fold),ev_call=str(ev),best=act)
print('counts',tot,by_m,by_equity,'weighted EV',avg,float(avg))
print('kicker',dict(by_kicker))
print('root check',sum(F(h['reach']) for h in rows.values()),sum(x['opponent_combinations'] for x in rows.values()))
p=Path(__file__).resolve().parent
(p/'expected.json').write_text(json.dumps(rows,indent=1)+'\n')
