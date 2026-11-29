from benchmark import *
def main():
    if hasattr(os,'sched_getaffinity'):
        try:os.sched_setaffinity(0,{sorted(os.sched_getaffinity(0))[-3]})
        except OSError:pass
    idset=['2p-weighted-3bet','four-handed-blind-squeeze','three-way-turn-lead','seven-handed-cold-four-bet']
    cases={c['id']:c for c in CASES}
    out=[]
    tasks=[(id,alg,n) for id in idset for alg in ALG for n in (32,256,2048)]
    random.Random(421).shuffle(tasks)
    for id,alg,n in tasks:
        c=cases[id];raw,_,_=run(PROD,'solve',c,alg,n)
        duration=[]
        for _ in range(3):
            r,_,t=run(TIMED,'solve',c,alg,n)
            assert r==raw
            duration.append(t)
        out.append(dict(id=id,algorithm=alg,stage={0:'翻前',3:'翻牌',4:'转牌',5:'河牌'}[len(c['root']['board'])],kernel_ms=duration,**assess(c,json.loads(raw))))
    Path('fixed-budget.json').write_text(json.dumps(out,ensure_ascii=False))
if __name__=='__main__':main()
