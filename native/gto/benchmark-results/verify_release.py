"""Compare every measured strategy with the current build."""
from pathlib import Path
import hashlib, json, subprocess, sys
base=Path(sys.argv[1]).resolve()
rows=json.loads(Path('runs.json').read_text())
cases={c['id']:c for c in json.loads((base/'math-oracles/answers.json').read_text())['cases']}
for row in rows:
    model=str(base/cases[row['id']]['file'])
    out=subprocess.check_output([str(base/'bin/linux-x86_64/river-gto'),row['mode'],model,'--algorithm',row['algorithm'],'--initial-street-only'])
    assert hashlib.sha256(out).hexdigest()==row['sha256'], (row['id'],row['mode'],row['algorithm'])
print(f'{len(rows)}/{len(rows)} output SHA-256 digests match the benchmark.')
