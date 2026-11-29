from pathlib import Path
import subprocess,sys
root=Path(sys.argv[1]).resolve()
body=(root/'src/cli.cpp').read_text()
old='output(unwrap(solve(parsed.p,parsed.o)),parsed.p);'
assert body.count(old)==1
instrument='''auto started = std::chrono::steady_clock::now();
auto result = solve(parsed.p,parsed.o);
auto ended = std::chrono::steady_clock::now();
std::cerr << "kernel_ns=" << std::chrono::duration_cast<std::chrono::nanoseconds>(ended-started).count() << "\\n";
output(unwrap(std::move(result)),parsed.p);'''
Path('timed_cli.cpp').write_text('#include <chrono>\n'+body.replace(old,instrument))
subprocess.run(['g++','-std=c++17','-O2','-static','-s','-I'+str(root/'include'),'-I'+str(root/'src'),str(root/'src/game.cpp'),str(root/'src/solver.cpp'),*map(str,(root/'src').glob('gto_input.cpp')),'timed_cli.cpp','-o','timed-cli'],check=True)
