import json,sys
from pathlib import Path
from fractions import Fraction as F
from collections import Counter
root=Path(__file__).resolve().parent
e=json.loads((root/'expected.json').read_text())
r=json.loads(Path(sys.argv[1]).read_text())
wrong=F(1,r['iterations']*(r['iterations']+1))
assert r['joint_hands']==2970
assert len(r['strategy'])==len(e)==1081
seen=set();errors=Counter();allgap=F(0)
def check(field,got,want):
    err=abs(float(want)-got);errors[field]=max(errors[field],err)
    assert err<1e-9,(field,got,float(want))
for row in r['strategy']:
    assert row['history']==''
    h=''.join(sorted(row['hand']));assert h not in seen;seen.add(h)
    s=e[h];q=F(s['reach']);a={x['kind']:x for x in row['actions']}
    assert set(a)=={'call','fold'}
    check('reach',row['reach'],q);check('CF reach',row['counterfactual_reach'],q)
    check('equity',row['showdown_equity'],F(s['equity']))
    check('fold EV',a['fold']['conditional_ev'],-6);check('call EV',a['call']['conditional_ev'],F(s['ev_call']))
    check('call probability',a['call']['probability'],(1-wrong if s['best']=='call' else wrong))
    check('fold probability',a['fold']['probability'],(1-wrong if s['best']=='fold' else wrong))
    allgap+=q*abs(F(s['ev_fold'])-F(s['ev_call']))
assert seen==set(e)
check('NashConv',r['nash_conv'],allgap*wrong)
sb=r['strategy'][0]['seat']
check('SB BR',r['best_response_utility_by_seat'][sb],F(2383,1485))
check('SB profile EV',r['expected_utility_by_seat'][sb],F(2383,1485)-allgap*wrong)
print(dict(errors))
