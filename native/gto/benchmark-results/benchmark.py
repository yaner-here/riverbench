"""Run inside the directory containing the released riverbench tree and timed-cli."""
import collections, hashlib, json, math, os, random, re, statistics, subprocess, sys, time
from fractions import Fraction as F
from pathlib import Path
ROOT=Path('riverbench').resolve()
CASES=json.loads((ROOT/'math-oracles/answers.json').read_text())['cases']
PROD=ROOT/'bin/linux-x86_64/river-gto';TIMED=Path('timed-cli').resolve()
ALG=['cfr','cfr_plus','dcfr']
def number(v): return float(F(v))
def act(a):return 'raise_to:'+str(a['to']) if a['kind']=='raise_to' else a['kind']
def settings(c):
    name=c['id'];f=c['family'];pot=c['root']['pot']
    if f=='84 条行动线':return max(.05,.003*pot),max(.1,.005*pot)
    if f.startswith('七个翻前'):return .02,.03
    if f=='八人边池门槛':return 1e-4,1e-4
    if f=='七条加权长线' or name.startswith('polarized-bet-') or name in ('ten-way-preflop','hidden-hand-best-response'):return .05,.1
    return 1e-8,1e-8
def assess(c,r):
    ev=r['expected_utility_by_seat'];br=r['best_response_utility_by_seat'];v=list(map(number,c['ev']));nc=r['nash_conv'];a,b=settings(c)
    assert len(ev)==len(v)==len(br) and all(math.isfinite(x) for x in ev+br+[nc])
    assert abs(sum(ev)-sum(v))<1e-7 and abs(sum(y-x for x,y in zip(ev,br))-nc)<1e-7
    assert all(y>=x-1e-8 for x,y in zip(ev,br))
    root={}
    for row in r['strategy']:
        probs=[z['probability'] for z in row['actions']]
        assert min(probs)>=0 and max(probs)<=1+1e-12 and abs(sum(probs)-1)<1e-8
        if not row['history']:
            assert row['seat']==c['root']['actor']
            root[''.join(row['hand'])]={act(z):z['probability'] for z in row['actions']}
    assert root
    err=max(abs(x-y) for x,y in zip(ev,v))
    # Three decision-makers may have different equilibrium payoffs. Report EV-distance as diagnostic.
    multi_range=c['id'] in ('three-way-turn-lead','six-handed-squeeze-overcall')
    symptoms=[]
    if not multi_range and err>a:symptoms.append('EV')
    if nc>b:symptoms.append('NashConv')
    prob_error=None
    if c['id'].startswith('polarized-bet-'):
        bet=int(c['id'].split('-')[-1])
        key=f'raise_to:{bet}'
        follow=next(row for row in r['strategy'] if row['history']==f'0:{key}')
        call=next(x['probability'] for x in follow['actions'] if x['kind']=='call')
        prob_error=max(abs(root['AsAh'][key]-1),abs(root['JhJd'][key]-bet/(20+bet)),abs(call-20/(20+bet)))
        if prob_error>.02:symptoms.append('frequency')
    if c['family'].startswith('七个翻前'):
        prob_error=max(abs(root['AsAh']['call']-1),abs(root['5h5s']['call']))
        if prob_error>.005:symptoms.append('frequency')
    if c['family']=='八人边池门槛':
        prob_error=max(abs(1-sum(acts[key] for key in c['root_optimal'])) for acts in root.values())
        if prob_error>1e-5:symptoms.append('frequency')
    return dict(ev=ev,br=br,exact_ev=c['ev'],ev_error=err,nashconv=nc,ev_limit=a,nash_limit=b,
                ev_gate=not multi_range,prob_error=prob_error,root=root,failed=symptoms,nodes=r['nodes'],work=r['work'],iterations=r['iterations'])
def run(binary,mode,c,alg,it=None):
    argv=[str(binary),mode,str(ROOT/c['file']),'--algorithm',alg,'--initial-street-only']
    if it is not None:argv.extend(['--iterations',str(it)])
    t=time.perf_counter_ns()
    p=subprocess.run(argv,capture_output=True)
    wall=(time.perf_counter_ns()-t)/1e6
    kern=re.search(rb'kernel_ns=(\d+)',p.stderr)
    if p.returncode:raise RuntimeError(p.stderr.decode()[-250:])
    return p.stdout,wall,(int(kern[1])/1e6 if kern else None)
def main():
    if hasattr(os,'sched_getaffinity'):
        try: os.sched_setaffinity(0,{max(os.sched_getaffinity(0))})
        except OSError:pass
    jobs=[(c,m,a) for c in CASES for m,algs in [('solve',ALG),('compact',ALG[1:])] for a in algs
        if m=='solve' or (c['root']['board'] and c['root']['folded'].count(False)==2)]
    run(PROD,*('solve',CASES[0],'cfr_plus'));run(TIMED,*('solve',CASES[0],'cfr_plus'))
    results={}
    for rep in range(3):
        order=jobs.copy();random.Random(20261129+rep).shuffle(order)
        for j,(c,m,a) in enumerate(order):
            k=(c['id'],m,a)
            if rep==0:results[k]=dict(id=c['id'],family=c['family'],mode=m,algorithm=a,stage={0:'翻前',3:'翻牌',4:'转牌',5:'河牌'}[len(c['root']['board'])],pot=c['root']['pot'],cli_ms=[],kernel_ms=[])
            cell=results[k]
            raw,wall,_=run(PROD,m,c,a)
            measured,_,core=run(TIMED,m,c,a)
            assert raw==measured, (k,'benchmark and delivered binary differ')
            sig=hashlib.sha256(raw).hexdigest()
            if rep==0:cell.update(assess(c,json.loads(raw)),sha256=sig)
            else:assert sig==cell['sha256']
            cell['cli_ms'].append(wall);cell['kernel_ms'].append(core)
        Path('runs.json').write_text(json.dumps(list(results.values()),ensure_ascii=False))
        print('completed pass',rep+1,len(results),'failures',sum(bool(x['failed']) for x in results.values()),flush=True)
if __name__=='__main__':main()
