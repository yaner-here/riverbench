from benchmark import *
lookup={c['id']:c for c in CASES}
def schedule(r):
    if r['id']=='ten-way-preflop':return [64,160,192]
    if r['family']=='84 条行动线':return [2048,8192,32768]
    if r['family'].startswith('七个翻前'):return [1024,4096]
    if r['family']=='八人边池门槛':return [100000,1500000]
    return [20000,100000,250000]
def main():
    if hasattr(os,'sched_getaffinity'):
        try:os.sched_setaffinity(0,{sorted(os.sched_getaffinity(0))[-2]})
        except OSError:pass
    out=[]
    for r in json.loads(Path('runs.json').read_text()):
        if not r['failed']:continue
        c=lookup[r['id']]
        for n in schedule(r):
            row={k:r[k] for k in ('id','family','mode','algorithm','stage')}
            row['requested_iterations']=n
            try:
                raw,ms,ks=run(TIMED,r['mode'],c,r['algorithm'],n)
                row.update(assess(c,json.loads(raw)),ret_cli_ms=ms,ret_kernel_ms=ks)
            except RuntimeError as ex:
                row['error']=str(ex)
            out.append(row)
            if row.get('error') or not row['failed']:break
        Path('retries.json').write_text(json.dumps(out,ensure_ascii=False))
        print(r['id'],r['mode'],r['algorithm'],n,row.get('error',row.get('failed')),flush=True)
if __name__=='__main__':main()
