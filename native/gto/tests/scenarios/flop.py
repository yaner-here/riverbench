"""Five flop decisions (rounds 6–10), replayed from the blinds and independently priced."""
import argparse
from functools import lru_cache
import itertools
import json
from pathlib import Path
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "tests" / "cli"))
from blackbox import DECK, rank_hand

# Actions are seat + c(call), x(check), f(fold), or a street raise-to in chips.
# paid and live are independently written snapshots at the tested decision.
CASES = {
    6: dict(title="HU single-raised pot, flop donk and locked turn barrel",
            stacks=[100,100], board="7h 8s 2c", pre="0:6 1:c", flop="1:8", hero=0,
            paid=[6,14], street=[0,8], live=[0,1], caller=8, barrel=4,
            bettor=1, runouts="2d 3c 4c 9h Qc Kd As", prizes=[]),
    7: dict(title="Three-handed final table, three-bet pot, check facing bet and short overcall",
            stacks=[70,80,26], board="9c 7d 2h", pre="2:6 0:12 1:c 2:c",
            flop="0:x 1:14 2:c", hero=0, paid=[12,26,26], street=[0,14,14],
            live=[0,1,2], caller=14, bettor=1, prizes=[50,30,20]),
    8: dict(title="Four-handed squeeze, flop continuation bet faces a jam",
            stacks=[110,82,60,100], board="Jc 8s 5h", pre="2:6 3:c 0:20 1:f 2:c 3:c",
            flop="0:12 2:40 3:f", hero=0, paid=[32,2,60,20], street=[12,0,40,0],
            live=[0,2], caller=28, bettor=2, prizes=[]),
    9: dict(title="Six-handed final table, limp-reraise, short donk and isolation raise",
            stacks=[48,35,110,62,95,92], board="Kd 8s 2h",
            pre="2:c 3:c 4:8 5:c 0:f 1:c 2:22 3:f 4:c 5:f 1:c",
            flop="1:13 2:32", hero=4, paid=[1,35,54,2,22,8], street=[0,13,32,0,0,0],
            live=[1,2,4], caller=32, bettor=2, prizes=[100,70,45]),
    10: dict(title="Eight-handed straddled pot, button squeeze, flop raise after check",
             stacks=[100,80,150,70,150,100,95,80], board="Th 8c 5d", straddle=4,
             pre="3:c 4:12 5:c 6:f 7:30 0:f 1:f 2:c 3:f 4:c 5:f",
             flop="2:x 4:20 7:50 2:f", hero=4, paid=[1,2,30,4,50,12,0,80],
             street=[0,0,0,0,20,0,0,50], live=[4,7], caller=30, bettor=7, prizes=[]),
}
FILL = ["2d3c","4h5c","3h4d","6h7c","8h9d","TsQh","KcKs","JhQc"]


def ranges(c):
    hands = [[(hand, 1)] for hand in FILL[:len(c["stacks"])]]
    hands[c["hero"]] = [("AhAd", 3), ("JdTd", 2), ("6s6d", 4)]
    hands[c["bettor"]] = [("AsAd", 2), ("QsQc", 3)]
    return hands


def trace(actions):
    result = []
    for token in actions.split():
        seat, action = token.split(":")
        kind = {"c":"call", "x":"check", "f":"fold"}.get(action)
        result.append(f"play {seat} {kind or ('raise_to ' + action)}")
    return result


def execute(cli, command, lines, *options):
    result = subprocess.run([str(cli), command, "-", *options],input="\n".join(lines)+"\n",
                            text=True,capture_output=True,timeout=180)
    if result.returncode:
        raise ValueError(f"{command}: {result.stderr}")
    return json.loads(result.stdout)


def inputs(c, snapshot=None):
    n = len(c["stacks"])
    sb, bb = 0, 1
    button, first = (0,1) if n == 2 else (n-1,0)
    straddle = c.get("straddle", 0)
    board = c["board"].split()
    deck = board + c["runouts"].split() if "runouts" in c else []
    lines = ["river-gto-v1", "mode custom 0 2", "variant nlhe",
             "utility "+("icm" if c["prizes"] else "chip_ev"),
             "limits 32 1 600000 30000000 128 100",
             "deck "+str(len(deck))+" "+" ".join(deck)]
    if c["prizes"]:
        lines += ["prizes "+" ".join(map(str,c["prizes"]))]
    if straddle:
        lines.append("straddle 2 4")
    if snapshot is None:
        commitments = [1,2]+[0]*(n-2)
        if straddle:
            commitments[2] = straddle
        street = commitments
        actor = (3 if straddle else 2) % n
        price = max(commitments)
        last_raise, count, folded, last = price, 0, [], [-1]*n
        lines.append("board 0")
    else:
        commitments, street, actor, price = c["paid"], c["street"], c["hero"], max(c["street"])
        last_raise = snapshot["last_full_raise"]
        count = snapshot["raises_this_street"]
        folded = set(range(n))-set(c["live"])
        last = [s["last_acted_price"] for s in snapshot["seats"]]
        lines.append("board 3 "+c["board"])
    lines += [f"state {actor} {first} {price} {last_raise} {count} 2 0 1 1",f"seats {n}"]
    for i, hands in enumerate(ranges(c)):
        lines.append(f"seat {c['stacks'][i]-commitments[i]} {commitments[i]} {street[i]} 0 "
                     f"{int(i in folded)} {last[i] if last[i] is not None else -1} {len(hands)}")
        lines.extend(f"hand {weight} {hand[:2]} {hand[2:]}" for hand,weight in hands)
    if snapshot is None:
        for st, key in enumerate(["pre","flop"]):
            sizes = [t.split(":")[1] for t in c[key].split() if t.split(":")[1].isdigit()]
            lines += [f"bets {st} "+" ".join(sizes), f"sizes {st} "+" ".join(sizes)]
        lines += [f"posts {button} {sb} {bb} 1 2",*trace(c["pre"]),"deal "+c["board"],*trace(c["flop"])]
    else:
        lines += ["raises 1 0","raises 3 0"]
        if "barrel" in c:
            lines += ["raises 2 1", "oop_bets 2 4", "ip_bets 2"]
            for turn in c["runouts"].split():
                path=f"{actor}:call/deal:{turn}"
                lines += [f"lock 1 {path} * raise_to:4=1",f"lock 0 {path}/1:raise_to:4 * call=1"]
        else:
            lines += ["raises 2 0","initial_street_only 1","checkdown_exact 1"]
    return lines


@lru_cache(maxsize=None)
def score(hand, board):
    return rank_hand("nlhe",(hand[:2],hand[2:]),board)


@lru_cache(maxsize=None)
def icm(stacks, prizes, original):
    # Recursively select each finishing player in proportion to stack.
    # Simultaneous busts place in pre-hand stack order and split ties.
    n = len(stacks)
    positive = tuple(i for i,x in enumerate(stacks) if x)
    full_prizes = prizes + (0,)*(n-len(prizes))
    result=[0.]*n
    bust = sorted((i for i in range(n) if not stacks[i]),key=lambda i:-original[i])
    offset=len(positive)
    for _, group in itertools.groupby(bust,key=lambda i: original[i]):
        indices=list(group)
        shared=sum(full_prizes[offset:offset+len(indices)])/len(indices)
        for i in indices:
            result[i]=shared
        offset+=len(indices)
    def visit(remaining,place,mass):
        if place>=len(prizes) or not remaining:
            return
        total=sum(stacks[i] for i in remaining)
        for i in remaining:
            prob=mass*stacks[i]/total
            result[i]+=prob*prizes[place]
            visit(tuple(j for j in remaining if j!=i),place+1,prob)
    visit(positive,0,1.)
    return tuple(result)


def pots(c, call):
    hero=c["hero"]
    paid=c["paid"].copy()
    live=set(c["live"])
    if call:
        paid[hero]+=c["caller"]
        if "barrel" in c:
            for i in live:
                paid[i]+=c["barrel"]
    else:
        live.remove(hero)
    # Define each pot by successive live caps. A sole top contributor gets
    # any unmatched excess back; other chips affect only pools it can win.
    refund=[0]*len(paid)
    highest=sorted(paid,reverse=True)
    if highest[0]>highest[1]:
        i=paid.index(highest[0])
        refund[i]=highest[0]-highest[1]
    matched=[x-y for x,y in zip(paid,refund)]
    parts=[]
    lower=0
    for cap in sorted({matched[i] for i in live}):
        if cap==0:
            continue
        pot=sum(max(0,min(x,cap)-lower) for x in matched)
        parts.append((pot, [i for i in sorted(live) if matched[i]>=cap]))
        lower=cap
    if sum(x for x,_ in parts)+sum(refund)!=sum(paid):
        raise ValueError("unassigned chips")
    return paid,refund,parts


def payoff(c, tiers, scores):
    paid, refunds, parts = tiers
    gross = refunds.copy()
    for pot, eligible in parts:
        best=max(scores[i] for i in eligible)
        winners=[i for i in eligible if scores[i]==best]
        each,rem=divmod(pot,len(winners))
        for k,i in enumerate(winners):
            gross[i]+=each+int(k<rem)
    net=[x-y for x,y in zip(gross,paid)]
    if c["prizes"]:
        initial=tuple(c["stacks"])
        final=tuple(x+y for x,y in zip(initial,net))
        prizes=tuple(c["prizes"])
        return [x-y for x,y in zip(icm(final,prizes,initial),icm(initial,prizes,initial))]
    return net


def verify(cli, number, algorithm="cfr_plus", iterations=32, timing=False):
    c=CASES[number]
    snap=execute(cli,"replay",inputs(c))
    n=len(c["stacks"])
    assert snap["board"] == c["board"].split() and snap["current_bet"] == max(c["street"])
    assert [s["committed"] for s in snap["seats"]]==c["paid"]
    assert [s["street_committed"] for s in snap["seats"]]==c["street"]
    assert [i for i,s in enumerate(snap["seats"]) if not s["folded"]]==c["live"]
    assert snap["actor"]==c["hero"] and snap["pot"]==sum(c["paid"])
    options = ["--timing"] if timing else []
    solved=execute(cli,"solve",inputs(c,snap),"--algorithm",algorithm,"--iterations",str(iterations), *options)
    assert solved["algorithm"] == algorithm and solved["iterations"] == iterations, (solved["algorithm"],solved["iterations"])
    hero=c["hero"]
    board=tuple(c["board"].split())
    base=c["runouts"].split() if "runouts" in c else DECK
    tiers=[pots(c,call) for call in (False,True)]
    sums,weights={},{}
    outcomes=worlds=0
    for world in itertools.product(*ranges(c)):
        hands, factors=zip(*world)
        known=list(board)+[card for h in hands for card in (h[:2],h[2:])]
        if len(set(known))!=len(known):
            continue
        cards=[x for x in base if x not in known]
        pairs=list(itertools.combinations(cards,2))
        assert pairs
        weight=1
        for factor in factors:
            weight*=factor
        choice=hands[hero]
        scores=sums.setdefault(choice,[[0.]*n for _ in range(2)])
        weights[choice]=weights.get(choice,0)+weight
        worlds+=1
        outcomes+=len(pairs)
        for runout in pairs:
            ranks={i:score(hands[i],board+runout) for i in c["live"]}
            for a in (0,1):
                for i,v in enumerate(payoff(c,tiers[a],ranks)):
                    scores[a][i]+=v*weight/len(pairs)
    assert solved["joint_hands"]==worlds
    rows={tuple(sorted(row["hand"])):row for row in solved["strategy"] if not row["history"]}
    mass=sum(weights.values())
    expected=[0.]*n
    actual_profile=[0.]*n
    details={}
    tol=3e-8
    frequency_tolerance=.003
    max_conditional_ev_error=0.
    for hand,w in weights.items():
        row=rows[tuple(sorted((hand[:2],hand[2:])))]
        actions={a["kind"]:a for a in row["actions"]}
        assert set(actions)=={"fold","call"}
        fv,cv=[sums[hand][a][hero]/w for a in (0,1)]
        assert abs(row["reach"]-w/mass)<=tol
        for label,ev in (("fold",fv),("call",cv)):
            error=abs(actions[label]["conditional_ev"]-ev)
            assert error<=tol,(number,hand,label,ev,actions[label])
            max_conditional_ev_error=max(max_conditional_ev_error,error)
        best=int(cv>fv)
        freq=actions["call"]["probability"]
        assert all(0<=a["probability"]<=1 for a in actions.values())
        assert abs(sum(a["probability"] for a in actions.values())-1)<=tol
        frequency_error=abs(freq-best) if abs(cv-fv)>tol else 0.
        for i in range(n):
            expected[i]+=sums[hand][best][i]/mass
            actual_profile[i]+=((1-freq)*sums[hand][0][i]+freq*sums[hand][1][i])/mass
        details[hand]={"fold_ev":fv,"call_ev":cv,"expected_call":best if abs(cv-fv)>tol else None,
                       "actual_call":freq,"frequency_error":frequency_error}
    ev=solved["expected_utility_by_seat"]
    br=solved["best_response_utility_by_seat"]
    for i in range(n):
        assert abs(ev[i]-actual_profile[i])<=tol,(number,i,ev,actual_profile)
        assert abs(br[i]-(expected[i] if i==hero else actual_profile[i]))<=tol
    gain=expected[hero]-actual_profile[hero]
    assert abs(solved["nash_conv"]-gain)<=tol
    ceiling=0.003*max(abs(c["caller"]),1) if not c["prizes"] else 0.03
    ev_error=abs(expected[hero]-ev[hero])
    passed=(ev_error<=ceiling and solved["nash_conv"]<=ceiling and
            all(row["frequency_error"]<=frequency_tolerance for row in details.values()))
    report = dict(round=number,algorithm=algorithm,iterations=solved["iterations"],passed=passed,
                ev_error=ev_error,independent_gain=gain,frequency_tolerance=frequency_tolerance,
                max_conditional_ev_error=max_conditional_ev_error,conditional_ev_tolerance=tol,
                scenario=c["title"],players=n,street="flop",
                format="MTT final table ICM" if c["prizes"] else "NLHE cash",
                unit="prize" if c["prizes"] else "chips",seat=hero,
                expected_ev=expected[hero],actual_ev=ev[hero],nash_conv=solved["nash_conv"],
                ev_tolerance=ceiling,nash_tolerance=ceiling,history="; ".join(["SB 0 posts 1, BB 1 posts 2"] +
                            (["seat 2 straddles 4"] if c.get("straddle") else []) + trace(c["pre"]) +
                            ["flop "+c["board"]] + trace(c["flop"])),
                board=board,blinds=[1,2],ranges=ranges(c),runout_deck=base,legal_worlds=worlds,
                unordered_runouts=outcomes,root_hand_actions=details,prizes=c["prizes"],
                branch="turn OOP bets 4 and IP calls on every legal turn; river checks"
                       if "barrel" in c else "turn and river checked through")
    if timing:
        report["timing"] = solved["timing"]
    return report


if __name__=="__main__":
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("solver",type=Path,nargs="?",default=ROOT/"build"/"river-gto")
    parser.add_argument("--cli",type=Path)
    parser.add_argument("--case",type=int,choices=CASES)
    parser.add_argument("--algorithm",choices=("cfr","cfr_plus","dcfr"),default="cfr_plus")
    parser.add_argument("--iterations",type=int,default=32)
    parser.add_argument("--timing", action="store_true", help="include solver wall and process CPU time")
    parser.add_argument("--json",action="store_true")
    args=parser.parse_args()
    if args.iterations < 1:
        parser.error("--iterations must be positive")
    passed=True
    for k in ([args.case] if args.case else CASES):
        try:
            result=verify((args.cli or args.solver).resolve(),k,args.algorithm,args.iterations,args.timing)
        except (AssertionError, RuntimeError, ValueError, OSError, subprocess.SubprocessError) as error:
            if not args.json:
                raise
            result=dict(round=k,algorithm=args.algorithm,iterations=args.iterations,passed=False,
                        error=f"{type(error).__name__}: {error}")
        passed=passed and result["passed"]
        print(json.dumps(result,ensure_ascii=False,allow_nan=False) if args.json else
              f"{'PASS' if result['passed'] else 'FAIL'} {k}: {result['scenario']}, "
              f"EV {result['actual_ev']:.8f}, NashConv {result['nash_conv']:.8f}")
    sys.exit(0 if passed else 1)
