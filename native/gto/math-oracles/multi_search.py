"""Find a candidate profile independently; certify in rational arithmetic in sequence_oracle.py."""
from pathlib import Path
import subprocess,tempfile

def candidate(g,steps=120000):
    from sequence_oracle import get_policy
    lines=[str(steps)]
    for p in g.players:
        lines.append(f'{g.count[p]} {len(g.order[p])}')
        lines.extend(' '.join(map(str,(it['parent'],len(it['seq']),*it['seq']))) for it in g.order[p])
    lines.append(str(len(g.terms)))
    for key,val in g.terms.items():
        lines.append(' '.join(map(str,(*key,*(float(val[p]) for p in g.players)))))
    with tempfile.TemporaryDirectory() as d:
        src=Path(__file__).with_suffix('.cpp')
        binary=Path(d)/'search'
        subprocess.run(['c++','-std=c++17','-O3',str(src),'-o',str(binary)],check=True)
        data=subprocess.check_output([str(binary)],input='\n'.join(lines),text=True)
    return get_policy(g,{p:list(map(float,row.split())) for p,row in zip(g.players,data.splitlines())})
