from pathlib import Path
import json

out=Path(__file__).resolve().parent
folder = out.parent / "examples/preflop"
folder.mkdir(parents=True, exist_ok=True)
cases=json.loads((out/"action-lines.json").read_text(encoding="utf-8"))
result=[]
for case in cases:
    if case["street"]!="preflop" or case["line"]!="B":
        continue
    n=case["players"]; hero=case["actor"]; villain=(hero+1)%n
    cold=iter(["4c 4d","6c 6d","Jc Jd","Tc Td","5c 5d","4h 2h"])
    hands=[[(1,"As Ah"),(1,"5h 5s")] if i==hero else [(2,"Ks Kh"),(1,"Qs Qh")] if i==villain else [(1,next(cold))] for i in range(n)]
    def rewrite(key):
        lines=[];idx=0
        for line in (out/case[key]).read_text(encoding="utf-8").splitlines():
            if line.startswith("hand "):continue
            if line.startswith("seat "):
                head=line.rsplit(" ",1)[0];lines.append(head+" "+str(len(hands[idx])))
                lines += [f"hand {weight} {cards}" for weight,cards in hands[idx]]
                idx+=1
            elif line.startswith("deck "):lines.append("deck 6 2c 3d 7h 8s 9c Kd")
            else:lines.append(line)
        lines.append("initial_street_only 1")
        filename=f"{n}p-weighted-3bet.{key}.gto"
        (folder/filename).write_text("\n".join(lines)+"\n", encoding="utf-8")
        return f"../examples/preflop/{filename}"
    row=case.copy();row.update(id=f"{n}p-equity",spot=rewrite("spot"),replay=rewrite("replay"),line="equity")
    ev=[-x for x in row["committed"]];ev[hero]=(row["pot"]+10)*2/9-11
    ev[villain]=-sum(x for i,x in enumerate(ev) if i!=villain)
    row.update(ev=ev,ev_tolerance=0.02,nash_tolerance=0.03,root_hand_call={"AsAh":1,"5h5s":0})
    result.append(row)
(out/"preflop-equity.json").write_text(json.dumps(result,indent=2)+"\n", encoding="utf-8")
