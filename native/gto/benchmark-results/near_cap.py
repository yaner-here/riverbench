from benchmark import *
cases={r['id']:r for r in CASES}
runs=json.loads(Path('runs.json').read_text())
out=[]
for id in ('ten-way-preflop','8p-flop-A'):
 row=next(r for r in runs if r['id']==id and r['algorithm']=='cfr' and r['mode']=='solve')
 c=cases[id];s=(ROOT/c['file']).read_text();cap=int(re.search(r'^limits .+$',s,re.M)[0].split()[4])
 one,_,_=run(TIMED,'solve',c,'cfr',1)
 delta=(row['work']-json.loads(one)['work'])//(row['iterations']-1)
 it=1+(cap-json.loads(one)['work'])//delta
 print(id,it,flush=True)
 raw,cli,kms=run(TIMED,'solve',c,'cfr',it)
 out.append(dict(id=id,mode='solve',algorithm='cfr',stage=row['stage'],requested_iterations=it,ret_cli_ms=cli,ret_kernel_ms=kms,**assess(c,json.loads(raw))))
 Path('near-cap.json').write_text(json.dumps(out,ensure_ascii=False))
