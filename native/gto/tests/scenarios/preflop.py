"""Construct five preflop decision spots from posted blinds and independently price fold/call."""
import argparse
from collections import defaultdict
from dataclasses import dataclass
from functools import lru_cache
from itertools import combinations, permutations, product
import json
import math
import os
import shlex
import tempfile
from pathlib import Path
import subprocess
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "cli"))
from blackbox import rank_hand, near, vector


@dataclass(frozen=True)
class Spot:
    name: str
    stacks: tuple
    line: tuple
    hero: int
    paid: tuple
    folded: tuple
    ranges: tuple
    deck: str
    straddle: bool = False
    prizes: tuple = ()
    off_table: tuple = ()


SPOTS = {
    1: Spot("HU SB opens, four-bets and faces the BB five-bet shove",
            (100,90), ((0,6),(1,18),(0,40),(1,90)), 0,(40,90),(),
            ("AsAh:2 AcKd:3 8s2h:1","KsKh:3 QdQs:2"),
            ""),
    2: Spot("MTT: button open, SB three-bet, short BB shove, button reshoves",
            (79,25,61), ((2,6),(0,18),(1,25),(2,61)), 0,(18,25,61),(),
            ("AsAh:3 AdQc:2 7c6c:3","QhQd:3 9d9s:2","KsKh:3 AcKc:1"),
            "2d 3h 4c 5s 6d 7h 8c 9c Td Js Qc Ah", prizes=(90,48,20),off_table=(55,92)),
    3: Spot("live UTG straddle, button opens, SB flats, BB squeezes, button jams",
            (105,100,72,83), ((3,12),(0,"call"),(1,38),(2,"fold"),(3,83),(0,"fold")),
            1,(12,38,4,83),(0,2),
            ("Qc6d:2 Ac8c:1","AsAh:2 TsTc:3 Jc3h:1","7s8d:1","KsKh:3 QsQh:2"),
            "2c 3d 4c 5h 6h 7d 8h 9s Td Js Qd Kd",True),
    4: Spot("six-seat MTT squeeze, short SB cold shove and UTG reshove",
            (26,102,62,88,98,156),
            ((2,6),(3,"call"),(4,18),(5,"fold"),(0,26),(1,"fold"),(2,62),(3,"fold")),
            4,(26,2,62,6,18,0),(1,3,5),
            ("JsJh:1 KhQh:2","8c5c:1","KdKs:2 AdKc:1","9d8d:2 Qc7c:1",
             "AsAh:2 QdQs:3 6s5s:1","2d4d:1"),
            "2c 3c 4h 5d 6h 7h 8s 9s Th Jc Qh Ac",prizes=(210,120,70),off_table=(42,87)),
    5: Spot("eight-seat straddled limp, raise, flat, BTN squeeze, SB jam and BB short call",
            (80,51,120,94,108,116,89,135),
            ((3,"call"),(4,12),(5,"call"),(6,"fold"),(7,34),(0,80),(1,"call"),
             (2,"fold"),(3,"fold"),(4,"fold"),(5,"fold")),
            7,(80,51,4,4,12,12,0,34),(2,3,4,5,6),
            ("KsKh:3 AsQd:1","JcJs:2 AhTh:1","2d6h:1","3c9s:1","Qs8d:2 Ac7h:1",
             "4hTd:1","5s6d:1","AsAd:2 QcQh:3 7s6s:1"),
            "2c 3h 4d 5c 6c 7c 8h 9d Ts Jh Kd Ah",True),
}


def run(cli, command, lines, *options):
    result = subprocess.run([cli,command,"-",*options], input="\n".join(lines)+"\n", text=True,
                            capture_output=True,timeout=90)
    if result.returncode:
        raise RuntimeError(result.stderr)
    return json.loads(result.stdout)


def read_ranges(spot):
    return [[(tuple(sorted((item[:2],item[2:4]))), int(item.split(":")[1]))
             for item in text.split()] for text in spot.ranges]


def encode(spot, ranges, snapshot=None):
    n = len(spot.stacks)
    hero = spot.hero
    first = 1 if n == 2 else 0
    blind_posts = (1,2,4) if spot.straddle else (1,2)
    paid = list(blind_posts) + [0]*(n-len(blind_posts))
    open_actor = 0 if n==2 else len(blind_posts)%n
    price = 4 if spot.straddle else 2
    if snapshot:
        state = [hero, first, snapshot["current_bet"], snapshot["last_full_raise"], snapshot["raises_this_street"]]
    else:
        state = [open_actor,first,price,price,0]
    deck = spot.deck.split()
    lines = ["river-gto-v1","mode custom 0 2","variant nlhe",
             "utility "+("icm" if spot.prizes else "chip_ev"),"board 0",
             "deck "+str(len(deck))+" "+" ".join(deck),"limits 256 1 200000 20000000 64 10000",
             "state "+" ".join(map(str,state))+" 2 0 1 1",
             "straddle 2 4" if spot.straddle else "straddle -1 0",
             "seats "+str(n)]
    if spot.prizes:
        lines += ["prizes "+" ".join(map(str,spot.prizes)),"off_table "+" ".join(map(str,spot.off_table))]
    for i,rng in enumerate(ranges):
        commitment = spot.paid[i] if snapshot else paid[i]
        last = snapshot["seats"][i]["last_acted_price"] if snapshot else None
        folded = int(snapshot is not None and i in spot.folded)
        lines.append(f"seat {spot.stacks[i]-commitment} {commitment} {commitment} 0 {folded} "
                     f"{-1 if last is None else last} {len(rng)}")
        lines.extend(f"hand {w} {' '.join(cards)}" for cards,w in rng)
    sizes = sorted({a for _,a in spot.line if isinstance(a,int)})
    lines.extend(["raises 0 "+str(len(sizes)), "sizes 0 "+" ".join(map(str,sizes))])
    lines.extend(f"raises {street} 0" for street in (1,2,3))
    if snapshot:
        lines += ["initial_street_only 1","checkdown_exact 1"]
    return lines


def replay_lines(spot, ranges):
    n = len(spot.stacks)
    button = 0 if n == 2 else n-1
    history = [f"play {s} raise_to {action}" if isinstance(action,int) else f"play {s} {action}"
               for s,action in spot.line]
    return encode(spot,ranges) + [f"posts {button} 0 1 1 2"] + history


def settle(paid, folded, scores):
    # Main and side pots are defined by live eligibility at each contribution height.
    pools = defaultdict(int)
    net = [-c for c in paid]
    for chip in range(1,max(paid)+1):
        contributors = [s for s,c in enumerate(paid) if c>=chip]
        if len(contributors)==1:
            net[contributors[0]] += 1
        else:
            eligible = tuple(s for s in contributors if s not in folded)
            assert eligible, (paid,folded)
            pools[eligible] += len(contributors)
    for seats,pot in pools.items():
        top = max(scores[s] for s in seats)
        winners = [s for s in seats if scores[s]==top]
        share,extra = divmod(pot,len(winners))
        for j,s in enumerate(winners):
            net[s] += share+(j<extra)
    assert sum(net)==0
    return tuple(net)


@lru_cache(maxsize=None)
def icm(stacks, prizes):
    # Probability of each *ordered* in-the-money finish, independent of the
    # solver's subset DP. In these fields at least three players always survive.
    live = [i for i,s in enumerate(stacks) if s>0]
    assert len(live)>=len(prizes)
    out = [0.]*len(stacks)
    for order in permutations(live,len(prizes)):
        prob = 1.
        total = sum(stacks)
        for s in order:
            prob *= stacks[s]/total
            total -= stacks[s]
        for s,prize in zip(order,prizes):
            out[s] += prob*prize
    return tuple(out)


@lru_cache(maxsize=None)
def rank(cards,board):
    return rank_hand("nlhe",cards,board)


def full_deck_counts(ranges, oracle):
    pairs = {tuple("".join(h) for h,_ in seats) for seats in product(*ranges)
             if len(set(seats[0][0]+seats[1][0]))==4}
    request = "".join(f"{a} {b}\n" for a,b in sorted(pairs))
    with tempfile.TemporaryDirectory() as tmp:
        if oracle is None:
            oracle = Path(tmp) / "rank-oracle"
            source = Path(__file__).resolve().parents[1] / "native" / "complex_preflop_oracle.cpp"
            subprocess.run([*shlex.split(os.getenv("CXX","c++")),"-O2","-std=c++17",source,"-o",oracle],check=True)
        text = subprocess.check_output([oracle,"--heads-up"],input=request,text=True,timeout=120)
    counts = {}
    for row in text.splitlines():
        a,b,w,t,l = row.split()
        tally = {(1,0):int(w), (0,0):int(t), (0,1):int(l)}
        assert sum(tally.values())==math.comb(48,5) and min(tally.values())>=0
        counts[a,b] = tally
    assert set(counts)==pairs
    return counts


def benchmark(cli,number,oracle=None,algorithm="cfr_plus",iterations=256, timing=False):
    spot = SPOTS[number]
    ranges = read_ranges(spot)
    hero = spot.hero
    n = len(ranges)
    replay = replay_lines(spot,ranges)
    history = [line for line in replay if line.startswith("play ")]
    snapshot = run(cli,"replay",replay)
    assert snapshot["actor"]==hero and [s["committed"] for s in snapshot["seats"]]==list(spot.paid)
    assert {i for i,s in enumerate(snapshot["seats"]) if s["folded"]}==set(spot.folded)
    assert {a["kind"] for a in snapshot["legal_actions"]}=={"fold","call"}
    assert snapshot["board"]==[] and snapshot["pot"]==sum(spot.paid)
    options = ["--timing"] if timing else []
    result = run(cli,"solve",encode(spot,ranges,snapshot),"--algorithm",algorithm,"--iterations",str(iterations), *options)
    assert result["algorithm"] == algorithm and result["iterations"] == iterations, (result["algorithm"],result["iterations"])
    root = {tuple(sorted(row["hand"])):row for row in result["strategy"] if not row["history"]}
    assert set(root)=={h for h,_ in ranges[hero]}
    seat_values = {hand:[[0.]*n,[0.]*n] for hand in root}
    chip_totals = {hand:[0.,0.] for hand in root}
    weights = defaultdict(int)
    count = 0
    boards = 0
    payouts = spot.prizes
    initial = icm(spot.stacks+spot.off_table,payouts) if payouts else ()
    deck = set(spot.deck.split())
    complete = full_deck_counts(ranges, oracle) if not deck else None
    for assignments in product(*ranges):
        hands,priors = zip(*assignments)
        cards = [c for hand in hands for c in hand]
        if len(set(cards))!=len(cards):
            continue
        count += 1
        weight = math.prod(priors)
        hand = hands[hero]
        weights[hand] += weight
        payment = list(spot.paid)
        payment[hero] = min(spot.stacks[hero],max(spot.paid))
        if complete is not None:
            orders = complete[tuple("".join(h) for h in hands)]
        else:
            orders = defaultdict(int)
            for board in combinations(sorted(deck-set(cards)),5):
                scores = [None if i in spot.folded else rank(h,board) for i,h in enumerate(hands)]
                ranks = {v:i for i,v in enumerate(sorted({v for v in scores if v is not None}))}
                orders[tuple(ranks.get(v,-1) for v in scores)] += 1
        runout_count = sum(orders.values())
        assert runout_count>1
        boards += runout_count
        for scores,multiplicity in orders.items():
            for call in (0,1):
                net = settle(payment if call else spot.paid,set(spot.folded) | (set() if call else {hero}),scores)
                w = weight*multiplicity/runout_count
                chip_totals[hand][call] += w*net[hero]
                if payouts:
                    final = tuple(s+x for s,x in zip(spot.stacks,net))+spot.off_table
                    final_prizes = icm(final,payouts)
                    net = [final_prizes[i]-initial[i] for i in range(n)]
                for i,v in enumerate(net):
                    seat_values[hand][call][i] += v*w
    assert result["joint_hands"]==count
    total = sum(weights.values())
    expected = 0.
    observed_policy_ev = [0.]*n
    comparisons = []
    max_cond_error = 0.
    for hand,row in root.items():
        outcomes = seat_values[hand]
        choice_ev = [a[hero]/weights[hand] for a in outcomes]
        stats = {a["kind"]:a for a in row["actions"]}
        assert set(stats)=={"fold","call"}
        for i,name in enumerate(("fold","call")):
            actual = stats[name]["conditional_ev"]
            near(actual,choice_ev[i],1e-8)
            max_cond_error = max(max_cond_error,abs(actual-choice_ev[i]))
        freq = stats["call"]["probability"]
        near(freq+stats["fold"]["probability"],1)
        assert 0<=freq<=1
        reach = weights[hand]/total
        near(row["reach"],reach)
        best = max(choice_ev)
        expected += reach*best
        for i in range(n):
            observed_policy_ev[i] += ((1-freq)*outcomes[0][i] + freq*outcomes[1][i])/total
        lower,upper = (0.,1.) if abs(choice_ev[1]-choice_ev[0])<1e-10 else ((1.,1.) if choice_ev[1]>choice_ev[0] else (0.,0.))
        comparisons.append(dict(hand="".join(hand),expected_fold_ev=choice_ev[0],expected_call_ev=choice_ev[1],
                                actual_fold_ev=stats["fold"]["conditional_ev"],actual_call_ev=stats["call"]["conditional_ev"],
                                call_advantage=choice_ev[1]-choice_ev[0],chip_call_advantage=(chip_totals[hand][1]-chip_totals[hand][0])/weights[hand],
                                expected_call_interval=[lower,upper],
                                actual_call=freq,frequency_error=max(0,lower-freq,freq-upper)))
    assert any(a["call_advantage"]<0 for a in comparisons)
    assert any(a["call_advantage"]>0 for a in comparisons)
    vector(result["expected_utility_by_seat"],observed_policy_ev,1e-8)
    br = observed_policy_ev.copy()
    br[hero] = expected
    vector(result["best_response_utility_by_seat"],br,1e-8)
    ev = result["expected_utility_by_seat"][hero]
    gain = expected-observed_policy_ev[hero]
    near(result["nash_conv"],gain,1e-8)
    # 0.1% of root pot for cash, $0.05 for tournament prize equity.
    tol = .05 if payouts else .001*sum(spot.paid)
    passed = abs(expected-ev)<=tol and gain<=tol and all(v["frequency_error"]<=.01 for v in comparisons)
    report = dict(round=number,scenario=spot.name,players=n,street="preflop",format="MTT" if payouts else "cash",
                unit="USD prize equity" if payouts else "chips",seat=hero,history=history,board=[],
                starting_stacks=spot.stacks,committed=spot.paid,folded=spot.folded,pot=sum(spot.paid),
                legal_deals=count,board_deal_pairs=boards,deck=spot.deck.split() if deck else "standard 52 cards",ranges=spot.ranges,
                prizes=payouts,off_table=spot.off_table,expected_ev=expected,actual_ev=ev,nash_conv=result["nash_conv"],independent_gain=gain,
                ev_error=abs(expected-ev),ev_tolerance=tol,nash_tolerance=tol,frequencies=comparisons,
                max_conditional_ev_error=max_cond_error,conditional_ev_tolerance=1e-8,frequency_tolerance=.01,
                algorithm=algorithm,iterations=result["iterations"],restriction=("conditional root ranges; standard 52-card deck, all compatible boards; no future betting" if not deck else
                                            "conditional root ranges; all remaining board combinations from listed 12-card deck; no future betting"),
                passed=passed)
    if timing:
        report["timing"] = result["timing"]
    return report


if __name__=="__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("cli",type=Path)
    parser.add_argument("--oracle",type=Path,help="compiled complex_preflop_oracle.cpp for full-deck case 1")
    parser.add_argument("--case",type=int,choices=SPOTS,required=True)
    parser.add_argument("--algorithm",choices=("cfr","cfr_plus","dcfr"),default="cfr_plus")
    parser.add_argument("--iterations",type=int,default=256)
    parser.add_argument("--timing", action="store_true", help="include solver wall and process CPU time")
    parser.add_argument("--json",action="store_true")
    args=parser.parse_args()
    if args.iterations < 1:
        parser.error("--iterations must be positive")
    try:
        output=benchmark(args.cli.resolve(),args.case,args.oracle.resolve() if args.oracle else None,args.algorithm,args.iterations,args.timing)
    except (AssertionError, RuntimeError, ValueError, OSError, subprocess.SubprocessError) as error:
        if not args.json:
            raise
        output=dict(round=args.case,algorithm=args.algorithm,iterations=args.iterations,passed=False,
                    error=f"{type(error).__name__}: {error}")
    print(json.dumps(output,indent=None if args.json else 2,allow_nan=False))
    sys.exit(0 if output["passed"] else 1)
