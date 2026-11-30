"""Exact evaluation of freely trained, unmodified policies from the delivered Linux CLI."""
from fractions import Fraction as F
from pathlib import Path
import hashlib
import json
import subprocess
import sys

OUT=Path(__file__).resolve().parent
ROOT=OUT/'riverbench'
sys.path.insert(0,str(ROOT/'math-oracles'))
from sequence_oracle import Game

CLI=ROOT/'bin/linux-x86_64/river-gto'
CERT=ROOT/'math-oracles/certificates'
TOL=1e-8

def action_name(a):
    return 'raise_to:'+str(a['to']) if a['kind']=='raise_to' else a['kind']

def point(path,game,iterations):
    opts=[str(CLI),'solve',str(path),'--iterations',str(iterations)]
    raw=subprocess.check_output(opts)
    cli=json.loads(raw,parse_float=F)
    assert cli['iterations']==iterations
    source=path.read_text().splitlines()
    assert not any(x.startswith('lock ') for x in source)
    reported={}
    for row in cli['strategy']:
        key=(row['seat'],row['history'],''.join(row['hand']))
        assert key not in reported, key
        reported[key]=row['actions']
    policy={}
    largest_normalization=F(0)
    for p in game.players:
        for it in game.order[p]:
            key=(p,it['history'],it['hand'])
            report=reported[key]
            a={action_name(x):F(x['probability']) for x in report}
            assert sorted(a)==sorted(it['actions']) and len(report)==len(a)
            z=sum(a.values())
            largest_normalization=max(largest_normalization,abs(z-1))
            assert abs(z-1)<F('1e-12') and min(a.values())>=0
            policy[key]=[a[k]/z for k in it['actions']]
    assert set(reported)==set(policy)
    ev,br=game.eval(policy)
    nc=sum(br)-sum(ev)
    root=game.root_action_values(policy)
    rp=game.m['actor']
    rerrors=[abs(next(a['conditional_ev'] for a in reported[rp,'',h] if action_name(a)==k)-v)
             for h,m in root.items() for k,v in m.items()]
    er=lambda xs,ys:max(abs(F(x)-F(y)) for x,y in zip(xs,ys,strict=True))
    diffs={ 'ev': float(er(ev,cli['expected_utility_by_seat'])),
            'br':float(er(br,cli['best_response_utility_by_seat'])),
            'nashconv':float(abs(nc-cli['nash_conv'])),
            'root_action_ev':float(max(rerrors))}
    assert all(x<TOL for x in diffs.values()),diffs
    equilibrium=json.loads((CERT/(path.name.removesuffix('.spot.gto')+'.json')).read_text())
    ref=list(map(F,equilibrium['ev']))
    return dict(id=path.name.removesuffix('.spot.gto'),iterations=iterations,rows=len(reported),
                root_action_count=len(rerrors),reported_policy_sha256=hashlib.sha256(raw).hexdigest(),
                max_row_normalization_correction=float(largest_normalization),
                max_abs_reporting_errors=diffs,independent_ev=list(map(float,ev)),
                independent_br=list(map(float,br)),independent_gains=[float(b-e) for b,e in zip(br,ev)],
                independent_nashconv=float(nc),reference_equilibrium_ev=list(map(float,ref)),
                max_abs_ev_gap_to_reference_equilibrium=float(er(ev,ref)),
                independent_root_action_values={h:{a:float(v) for a,v in av.items()} for h,av in root.items()})

def main():
    cases=[]
    games={}
    answers = json.loads((ROOT/'math-oracles/answers.json').read_text(encoding='utf-8'))
    paths = sorted((ROOT/case['file'] for case in answers['cases'] if 'certificate' in case),
                   key=lambda path: path.name)
    assert len(paths)==7
    audit=dict(executable='bin/linux-x86_64/river-gto',executable_sha256=hashlib.sha256(CLI.read_bytes()).hexdigest(),
               description='Fractions parsed from emitted decimal numbers. Within each information set, divide by its emitted probability sum to reverse JSON rounding. Complete unmodified game, CFR+, all rows, no locks.',reporting_tolerance=TOL,defaults=cases,retests=[])
    save=lambda:(OUT/'independent.json').write_text(json.dumps(audit,indent=2)+'\n')
    for p in paths:
        g=Game(p);games[p]=g
        r=point(p,g,2000);cases.append(r);save()
        print(r['id'],r['iterations'],r['rows'],r['independent_nashconv'],r['max_abs_ev_gap_to_reference_equilibrium'],r['max_abs_reporting_errors'],flush=True)
    extras=sys.argv[1:]
    if not extras:
        extras=[r['id'] for r in cases if r['independent_nashconv']>0.1]
    for id in extras:
        p=D/(id+'.spot.gto')
        r=point(p,games[p],20000);audit['retests'].append(r);save()
        print('retest',r['id'],r['independent_nashconv'],r['max_abs_ev_gap_to_reference_equilibrium'],r['max_abs_reporting_errors'],flush=True)
if __name__=='__main__':main()
