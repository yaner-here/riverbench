"""Matched heads-up river trees against the upstream TexasSolver console executable."""
import argparse
import hashlib
import json
import re
import subprocess
import tempfile
from pathlib import Path

from policy_audit import audit

HERE = Path(__file__).resolve().parent
REV = "02c8021ee1307c18aa1e76b772c6ae1451601bc6"
# name, board, pot, remaining stack, betting choices (%pot), all-in raise enabled
CASES = {
    16: ("Dry ace high", "As 7d 2c 4h 9s", 20, 40, [50], False),
    17: ("Paired kings", "Kh Kd 6c 8d 2s", 24, 48, [50], True),
    18: ("Three hearts", "Ah 8h 2d Jh 5c", 20, 60, [50,100], True),
    19: ("Four-card straight", "8d 9s Tc Jh 3c", 28, 70, [50,100], True),
    20: ("Double-paired river", "Qc Qs 7d 7h 4c", 36, 54, [50,100], True),
}
# Weighted exact combos represent overpairs, top pairs, draws, made straights and sets.
RANGES = [
    "AcAd AsAh KsKh QhQd JsJd TcTd 9d9h 8c8s 7c7s 6d6s 5d5s AcKc AdQd KhQh KdJd QcJc JsTs Th9h 8h7h 6c5c Ah4h 5s3s",
    "AsAd AhAc KcKd QcQh JcJh TsTh 9c9s 8d8h 7h7d 6c6h 4d4s AhKh AsQs KcQc KhJh QdJd JcTc Td9d 9h8h 7s6s 5d4d Ac3c",
]


def case(number):
    name, raw_board, pot, stack, percents, reraise = CASES[number]
    board = raw_board.split()
    # Remove public blockers before giving identical support to both engines.
    ranges = [[(h, (1, .75, .5, .25)[(i + number + seat) % 4])
               for i, h in enumerate(line.split()) if h[:2] not in board and h[2:] not in board]
              for seat, line in enumerate(RANGES)]
    return name, board, pot, stack, percents, reraise, ranges


# button=0, SB/BB=1/2 chips. The river ranges are conditional on the recorded
# public line; folding seats have unknown private cards throughout the replay.
# n, initial chips per seat, preflop, flop, turn. A numeric action is raise-to.
LINES = {
    16: (2, 50, "0:4 1:call", "1:check 0:6 1:call", "1:check 0:check"),
    17: (3, 60, "0:fold 1:4 2:12 1:call", "1:check 2:check", "1:check 2:check"),
    18: (4, 69, "3:call 0:fold 1:5 2:call 3:fold", "1:check 2:4 1:call", "1:check 2:check"),
    19: (6, 82, "4:fold 5:fold 0:fold 1:call 2:12 3:call 1:fold", "2:check 3:check", "2:check 3:check"),
    20: (8, 70, "3:call 4:fold 5:fold 6:fold 7:fold 0:call 1:6 2:call 3:fold 0:fold",
         "1:check 2:4 1:call", "1:6 2:call"),
}


def replay_input(number):
    n, stack, *streets = LINES[number]
    board = case(number)[1]
    small, big = (0,1) if n==2 else (1,2)
    posts = {small:1, big:2}
    if number==19:
        posts[3]=4
    price=max(posts.values())
    first_actor=(max(posts,key=posts.get)+1)%n
    text=["river-gto-v1","mode custom 0 2","variant nlhe","utility chip_ev",
          f"state {first_actor} 1 {price} {price} 0 2 0 1 1","board 0",f"seats {n}"]
    for seat in range(n):
        paid=posts.get(seat,0)
        text.append(f"seat {stack-paid} {paid} {paid} 0 0 -1 0")
    if number==19:
        text.append("straddle 3 4")
    path=[]
    for st,actions in enumerate(streets):
        sizes=[]
        for step in actions.split():
            seat,action=step.split(":")
            if action.isdigit():
                sizes.append(action)
                action="raise_to "+action
            path.append(f"play {seat} {action}")
        if sizes:
            for label in ("bets","sizes"):
                text.append(f"{label} {st} "+" ".join(sizes))
        path.append("deal "+" ".join([board[:3],board[3:4],board[4:]][st]))
    text.append(f"posts 0 {small} {big} 1 2")
    return "\n".join(text+path)+"\n", path


def replay(cli, number):
    text,path=replay_input(number)
    _, board, expected_pot, remaining, _, _, ranges = case(number)
    snapshot=json.loads(subprocess.check_output([cli,"replay","-"],input=text,text=True))
    oop=snapshot["actor"]
    live=[i for i,row in enumerate(snapshot["seats"]) if not row["folded"]]
    assert len(live)==2 and oop in live
    ip=next(i for i in live if i!=oop)
    assert snapshot["pot"]==expected_pot and snapshot["board"]==board and snapshot["current_bet"]==0
    assert all(snapshot["seats"][i]["behind"]==remaining for i in live)
    assert all(row["range"]==[] for row in snapshot["seats"])
    for seat,hands in zip((oop,ip),ranges):
        snapshot["seats"][seat]["range"]=[{"cards":[h[:2],h[2:]],"weight":w} for h,w in hands]
    return snapshot,[oop,ip],path


def native_input(number, s):
    _, _, _, _, percents, reraise, _ = case(number)
    lines = ["river-gto-v1", "mode custom 0 2", "variant nlhe", "utility chip_ev",
             "limits 1500 1 100000 500000000 128 3000",
             f"state {s['actor']} 1 {s['current_bet']} {s['last_full_raise']} {s['raises_this_street']} 2 {s['external_dead_pot']} 1 1",
             "board 5 " + " ".join(s["board"]), f"seats {len(s['seats'])}"]
    for seat in s["seats"]:
        acted=seat["last_acted_price"]
        lines.append("seat "+" ".join(map(str,[seat["behind"],seat["committed"],seat["street_committed"],
                    seat["dead_committed"],int(seat["folded"]),-1 if acted is None else acted,len(seat["range"])])))
        lines.extend(f"hand {hand['weight']} "+" ".join(hand["cards"]) for hand in seat["range"])
    lines += ["raises 3 2", "bets 3 " + " ".join(str(s["pot"]*x//100) for x in percents)]
    if reraise:
        lines.append("sizes 3 allin")
    return "\n".join(lines) + "\n"


def upstream_input(number, s, live):
    _, _, _, _, percents, reraise, _ = case(number)
    ranges=[[("".join(h["cards"]),h["weight"]) for h in s["seats"][i]["range"]] for i in live]
    lines = [f"set_pot {s['pot']}", f"set_effective_stack {min(s['seats'][i]['behind'] for i in live)}",
             "set_board " + ",".join(s["board"])]
    for side, hands in zip(("oop","ip"), ranges):
        lines += ["set_range_" + side + " " + ",".join(f"{h}:{w}" for h,w in hands),
                  f"set_bet_sizes {side},river,bet," + ",".join(map(str, percents))]
        if reraise:
            lines += [f"set_bet_sizes {side},river,raise,10000"]
    lines += ["set_allin_threshold 100", "build_tree", "set_thread_num 1", "set_accuracy 0",
              "set_use_isomorphism 0", "set_max_iteration 10001", "set_print_interval 10000",
              "start_solve", "set_dump_rounds 1", "dump_result result.json"]
    return "\n".join(lines) + "\n"


def canon(hand):
    return "".join(sorted((hand[:2], hand[2:])))


def native_action(action):
    return "raise_to:" + str(action["to"]) if action["kind"]=="raise_to" else action["kind"]


def reference(number, exe, resources, cli):
    snapshot,live,_ = replay(cli, number)
    configuration = upstream_input(number, snapshot, live)
    with tempfile.TemporaryDirectory() as tmp:
        work = Path(tmp)
        (work / "input.txt").write_text(configuration)
        log = subprocess.check_output([exe, "-r", resources, "-i", "input.txt", "-m", "holdem"],
                                      cwd=work, text=True, timeout=180)
        tree = json.loads((work / "result.json").read_text())
    final = log[log.rindex("Iter: "):]
    assert final.startswith("Iter: 10001")
    br = [float(re.search(rf"player {i} exploitability (\S+)", final).group(1)) for i in range(2)]
    # TexasSolver seat 0 is IP and seat 1 is OOP. The zero-sum game's OOP value lies
    # between -BR(IP) and BR(OOP). Use their midpoint with the interval recorded.
    nodes = {}
    full_policy = {}
    def visit(node, history):
        actor = len(history) % 2
        assert node["player"] == 1 - actor
        actions = node["actions"]
        converted = []
        for a in actions:
            parts = a.split()
            label = "raise_to:" + str(int(float(parts[1]))) if len(parts)==2 else a.lower()
            converted.append(label)
            if a in node.get("childrens", {}):
                visit(node["childrens"][a], history + [str(actor)+":"+label])
        key="/".join(history)
        nodes[key] = converted
        full_policy[key]={canon(hand):dict(zip(converted, probs)) for hand,probs in node["strategy"]["strategy"].items()}
    visit(tree, [])
    policy = tree["strategy"]["strategy"]
    _,_,_,_,_,_,ranges = case(number)
    ip = [(set((h[:2],h[2:])),w) for h,w in ranges[1]]
    def mass(h,w):
        return w*sum(v for c,v in ip if not c.intersection((h[:2],h[2:])))
    weights = {canon(h):mass(h,w) for h,w in ranges[0]}
    norm=sum(weights.values())
    totals=[sum(weights[canon(h)]*p[j] for h,p in policy.items())/norm for j in range(len(tree["actions"]))]
    assert abs(sum(totals)-1) < 1e-5
    return dict(round=number,revision=REV,upstream_iterations=10001,oop_lower=-br[0],oop_upper=br[1],
                reference_nash_conv=sum(br),nodes=nodes,root=dict(zip(nodes[""],totals)),
                policy=full_policy,
                input_sha256=hashlib.sha256(configuration.encode()).hexdigest())


def run(cli, number, algorithm="cfr_plus", iterations=1500, max_root_frequency_delta_pp=None, backend=None, timing=False):
    ref=json.loads((HERE/"references.json").read_text())[str(number)]
    snapshot,live,path=replay(cli,number)
    assert ref["input_sha256"] == hashlib.sha256(upstream_input(number,snapshot,live).encode()).hexdigest()
    # Vanilla CFR is supported by the full-tree backend. River cards are fixed,
    # so both representations solve the same game (menus and BR are audited below).
    backend=backend or ("full_tree" if algorithm=="cfr" else "compact")
    command="solve" if backend=="full_tree" else "compact"
    options = ["--timing"] if timing else []
    raw = subprocess.check_output([cli, command, "-", "--algorithm", algorithm, "--iterations", str(iterations), *options],
                                  input=native_input(number,snapshot), text=True, timeout=180)
    result=json.loads(raw)
    assert result["algorithm"] == algorithm and result["iterations"] == iterations and result["mode"] == backend
    nodes={}
    policy={}
    root={}
    for row in result["strategy"]:
        menu=sorted(native_action(a) for a in row["actions"])
        def translate(step):
            i,action=step.split(":",1)
            return str(live.index(int(i)))+":"+action
        relative_history="/".join(translate(step) for step in row["history"].split("/") if step)
        assert nodes.setdefault(relative_history,menu) == menu
        policy.setdefault(relative_history,{})[canon("".join(row["hand"]))]={
            native_action(a):a["probability"] for a in row["actions"]}
        if not row["history"]:
            for a in row["actions"]:
                key=native_action(a)
                root[key]=root.get(key,0)+row["reach"]*a["probability"]
    assert nodes == {h:sorted(menu) for h,menu in ref["nodes"].items()}
    assert abs(sum(root.values())-1)<1e-8
    oop=live[0]
    shift=snapshot["pot"]/2-snapshot["seats"][oop]["committed"]
    mid=(ref["oop_lower"]+ref["oop_upper"])/2+shift
    folded=sum(s["committed"] for s in snapshot["seats"] if s["folded"])
    assert shift*2==folded
    assert abs(sum(result["expected_utility_by_seat"])-0) < 1e-8
    for i,seat in enumerate(snapshot["seats"]):
        if seat["folded"]: assert abs(result["expected_utility_by_seat"][i]+seat["committed"])<1e-8
    name,board,pot,stack,_,_,ranges=case(number)
    r=dict(round=number,scenario=name,expected_ev=mid,actual_ev=result["expected_utility_by_seat"][oop],
           nash_conv=result["nash_conv"],ev_tolerance=pot*.001,nash_tolerance=pot*.002,
           seat=oop,players=len(snapshot["seats"]),live=2,live_seats=live,street="river",format="cash",unit="chips",
           history=path,forced_posts={"button":0,"sb":1,"bb":2,"straddle":4 if number==19 else 0},
           dead_chips=folded,external_to_table_ev_shift=shift,board=board,pot=pot,stack=stack,range_sizes=list(map(len,ranges)),
           joint_hands=result["joint_hands"],iterations=result["iterations"],algorithm=algorithm,backend=result["mode"],
           reference_nash_conv=ref["reference_nash_conv"],reference_interval=[ref["oop_lower"]+shift,ref["oop_upper"]+shift],
           reference_root=ref["root"],actual_root=root,matched_public_decisions=len(nodes))
    ours=audit(policy,ranges,board,pot)
    theirs=audit(ref["policy"],ranges,board,pot,1e-6)
    r.update(audited_riverbench_ev=ours["ev"][0]+shift, audited_reference_ev=theirs["ev"][0]+shift,
             audited_riverbench_nash_conv=ours["nash_conv"],audited_reference_nash_conv=theirs["nash_conv"],
             audited_riverbench_br=[b+shift for b in ours["br"]],audited_reference_br=[b+shift for b in theirs["br"]])
    for idx,seat in enumerate(live):
        assert abs(ours["ev"][idx]+shift-result["expected_utility_by_seat"][seat])<1e-8
        assert abs(ours["br"][idx]+shift-result["best_response_utility_by_seat"][seat])<1e-8
    assert abs(ours["nash_conv"]-result["nash_conv"])<1e-8
    assert abs(theirs["br"][0]-ref["oop_upper"])<2e-5 and abs(theirs["br"][1]+ref["oop_lower"])<2e-5
    if ours["bluff"]:
        b=ours["bluff"]
        r["bluff_example"]={**b,"seat":oop,"external_bet_frequency":ref["policy"][""][b["hand"]][b["action"]]}
    r["root_max_frequency_delta_pp"] = 100*max(abs(root[a]-ref["root"][a]) for a in root)
    # Aggregate mix is diagnostic. Co-optimal strategies can have different frequencies.
    assert -1e-5 <= ref["reference_nash_conv"] < r["ev_tolerance"]
    r["ev_pass"]=abs(r["actual_ev"]-mid)<=r["ev_tolerance"]
    r["nash_pass"]=0<=r["nash_conv"]<=r["nash_tolerance"]
    r["frequency_tolerance_pp"]=max_root_frequency_delta_pp
    r["frequency_pass"]=None if max_root_frequency_delta_pp is None else (
        r["root_max_frequency_delta_pp"]<=max_root_frequency_delta_pp)
    r["passed"]=r["ev_pass"] and r["nash_pass"] and r["frequency_pass"] is not False
    if timing:
        r["timing"] = result["timing"]
    return r


def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("cli",type=Path)
    p.add_argument("--case",type=int,choices=CASES)
    p.add_argument("--timing", action="store_true", help="include solver wall and process CPU time")
    p.add_argument("--json",action="store_true")
    p.add_argument("--algorithm",choices=("cfr","cfr_plus","dcfr"),default="cfr_plus")
    p.add_argument("--iterations",type=int,default=1500)
    p.add_argument("--backend", choices=("full_tree","compact"),
                   help="default: full_tree for CFR, compact for CFR+ and DCFR")
    p.add_argument("--max-root-frequency-delta-pp",type=float,
                   help="optional aggregate root frequency threshold, in percentage points")
    p.add_argument("--refresh",type=Path,help="upstream console_solver binary")
    p.add_argument("--resources",type=Path,help="upstream resources directory")
    a=p.parse_args()
    if a.iterations<=0: p.error("--iterations must be positive")
    if a.max_root_frequency_delta_pp is not None and not (0<=a.max_root_frequency_delta_pp<=100):
        p.error("frequency threshold must be between 0 and 100 pp")
    if a.refresh:
        if not a.resources: p.error("--refresh requires --resources")
        refs={n:reference(n,a.refresh.resolve(),a.resources.resolve(),a.cli.resolve()) for n in CASES}
        (HERE/"references.json").write_text(json.dumps(refs, indent=2)+"\n")
    rows=[]
    for i in ([a.case] if a.case else CASES):
        try:
            rows.append(run(a.cli.resolve(),i,a.algorithm,a.iterations,a.max_root_frequency_delta_pp,a.backend,a.timing))
        except (AssertionError,RuntimeError,ValueError,OSError,subprocess.SubprocessError) as exc:
            rows.append(dict(round=i,algorithm=a.algorithm,backend=a.backend,iterations_requested=a.iterations,
                             passed=False,error=f"{type(exc).__name__}: {exc}"))
    print(json.dumps(rows[0] if a.case else rows,ensure_ascii=False,indent=None if a.json else 2))
    return 0 if all(row["passed"] for row in rows) else 1

if __name__=="__main__":
    raise SystemExit(main())
