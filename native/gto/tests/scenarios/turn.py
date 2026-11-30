"""Original turn replays, compared to independent finite-game oracles."""
import argparse
import itertools
import json
import math
from functools import lru_cache
from pathlib import Path
import subprocess
import sys
import tempfile

TESTS = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(TESTS / "cli"))
sys.path.insert(0, str(TESTS.parent / "math-oracles"))
from blackbox import DECK, rank_hand
from sequence_oracle import Game, minimax
from sequence_policy import exported_policy


# Seats are SB, BB, then clockwise. Numeric plays are totals on that street.
# The three blocks give all actions from the blinds through the decision.
CASES = {
    11: dict(name="3-bet pot: BB donks a heart-draw turn", board="Qh 8h 3c 2d",
             stacks=[150,150], hero=0, rivers="Ah 4h Qs 7d Tc Kc 9h",
             hands=["2:AcAd 3:JhTh 1:8s8d", "3:KcQd 2:AhKh 2:AcJs"],
             line=["0:6 1:18 0:c","1:x 0:12 1:c","1:16"],
             menus=["sizes 0 6 18", "bets 1 12", "bets 2 16", "sizes 2 44", "bets 3 24"]),
    13: dict(name="Four-handed MTT: short flop shove, raise, big-blind turn lead", board="6c 7d 8h 9s",
             stacks=[30,102,130,140], hero=2, prizes=[88,61,24], other=[48],
             hands=["2:QcQh 1:JhTh","3:9h9d 2:6hTs","2:AsAd 1:TdJc 1:7h7s",""],
             line=["2:5 3:c 0:c 1:18 2:c 3:c 0:c","0:12 1:c 2:36 3:f 1:c","1:48"],
             menus=["sizes 0 5 18", "bets 1 12", "sizes 1 36", "bets 2 48"]),
    14: dict(name="Six-handed MTT: cold call/squeeze, flop raise, turn donk shove", board="Ac Jc 6c 3d",
             stacks=[99,82,65,144,100,140], hero=5, prizes=[180,115,80,55], other=[88,135],
             hands=["","2:QcTc 2:AsKh 1:Kc5c","","","","2:KcKd 1:8c9c 2:AdJh"],
             line=["2:f 3:6 4:c 5:18 0:f 1:c 3:c 4:c","1:x 3:x 4:12 5:36 1:c 3:f 4:c","1:28 4:f"],
             menus=["sizes 0 6 18", "bets 1 12", "sizes 1 36", "bets 2 28"]),
    15: dict(name="Eight-handed: four live, turn check-jam and two callers to act", board="Qc Qs 4d 4s",
             stacks=[90,132,48,98,100,160,85,110], hero=3, next_seat=5,
             hands=["","2:QhJd 3:9d9s","2:4c5h 1:AcKd","1:QdJh 2:KsKh","","2:4h5h 1:AsAd","",""],
             line=["2:c 3:8 4:f 5:c 6:f 7:c 0:f 1:c 2:c",
                   "1:x 2:14 3:40 5:c 7:f 1:c 2:c","1:x 3:28 5:c 1:84"],
             menus=["sizes 0 8","bets 1 14","sizes 1 40","bets 2 28","sizes 2 84"]),
}


def combos(spec):
    return [(s.split(":")[1], int(s.split(":")[0])) for s in spec.split()] or [("", 1)]


def inputs(c):
    n = len(c["stacks"])
    post = int(n == 2)
    first = 0 if n == 2 else 2
    board = c["board"].split()
    # Independently track chip commitments. Replay must recover the same snapshot.
    paid = [1,2]+[0]*(n-2)
    street = paid.copy()
    folded = [False]*n
    last = [-1]*n
    trace = []
    for stage, actions in enumerate(c["line"]):
        price, increment, raises = (2,2,0) if stage == 0 else (0,2,0)
        if stage:
            trace.append("deal " + (" ".join(board[:3]) if stage == 1 else board[3]))
            street = [0]*n
            last = [-1]*n
        for item in actions.split():
            seat, code = item.split(":")
            s = int(seat)
            if code == "f":
                folded[s] = True
                trace.append(f"play {s} fold")
                continue
            if code == "x":
                assert price == street[s]
                dest = price
                action = "check"
            elif code == "c":
                dest = min(price, c["stacks"][s]-paid[s]+street[s])
                action = "call"
            else:
                dest = int(code)
                assert dest > price
                action = f"raise_to {dest}"
                increment = max(increment, dest-price)
                raises += 1
                price = dest
            paid[s] += dest-street[s]
            street[s] = dest
            last[s] = price
            trace.append(f"play {s} {action}")
    def model(root):
        lines = ["river-gto-v1", "mode custom 0 1", "variant nlhe",
                 "limits 2048 1 1000000 500000000 128 200",
                 f"utility {'icm' if 'prizes' in c else 'chip_ev'}"]
        if "prizes" in c:
            lines += ["prizes " + " ".join(map(str,c["prizes"])),
                      "off_table " + " ".join(map(str,c["other"]))]
        lines.append(f"state {c['hero']} {post} {price} {increment} {raises} 2 0 1 1" if root
                     else f"state {first} {post} 2 2 0 2 0 1 1")
        lines.append("board 4 " + c["board"] if root else "board 0")
        if "rivers" in c:
            deck = board + c["rivers"].split()
            lines.append(f"deck {len(deck)} " + " ".join(deck))
        lines.append(f"seats {n}")
        for s,stack in enumerate(c["stacks"]):
            p = paid[s] if root else (1 if s==0 else 2 if s==1 else 0)
            st = street[s] if root else p
            hs = combos(c["hands"][s]) if c["hands"][s] else []
            lines.append(f"seat {stack-p} {p} {st} 0 {int(root and folded[s])} {last[s] if root else -1} {len(hs)}")
            lines.extend(f"hand {w} {h[:2]} {h[2:]}" for h,w in hs)
        lines.extend(["raises 0 3","raises 1 2",f"raises 2 {2 if 'rivers' in c else raises}",
                      f"raises 3 {int('rivers' in c)}",*c["menus"]])
        if not root:
            lines.extend([f"posts {0 if n==2 else n-1} 0 1 1 2", *trace])
        return "\n".join(lines)+"\n"
    return model(False), model(True), trace, paid, street, folded, price


def cli_run(cli, command, model, *options):
    return json.loads(subprocess.check_output([cli,command,"-",*options],input=model,text=True))


@lru_cache(None)
def equity(stacks, initial, prizes, other):
    if not prizes:
        return tuple(x-y for x,y in zip(stacks,initial))
    all_stacks = stacks+other
    n = len(stacks)
    values = [0.]*len(all_stacks)
    active = [i for i,x in enumerate(all_stacks) if x>0]
    bust = sorted((i for i,x in enumerate(all_stacks) if not x), key=lambda i:-initial[i])
    # Equal-stack simultaneous eliminations share the affected paying places.
    for _, peers_iter in itertools.groupby(enumerate(bust),key=lambda pair:initial[pair[1]]):
        peers = list(peers_iter)
        share = sum(prizes[len(active)+k] if len(active)+k<len(prizes) else 0 for k,_ in peers)/len(peers)
        for _,s in peers:
            values[s] = share
    def places(remaining, place, prob):
        if place>=len(prizes) or not remaining:
            return
        total=sum(all_stacks[s] for s in remaining)
        for seat in remaining:
            w=prob*all_stacks[seat]/total
            values[seat]+=w*prizes[place]
            places(tuple(s for s in remaining if s!=seat),place+1,w)
    places(tuple(active),0,1.)
    return tuple(values[:n])


def terminal(c, paid, folded, ranks):
    stacks = [a-b for a,b in zip(c["stacks"],paid)]
    previous = 0
    for level in sorted(set(paid)-{0}):
        contributors = [s for s,p in enumerate(paid) if p>=level]
        live = [s for s in contributors if not folded[s]]
        if len(contributors)==1:
            winners=contributors
        else:
            highest=max(ranks[s] for s in live)
            winners=[s for s in live if ranks[s]==highest]
        chips,odd = divmod((level-previous)*len(contributors),len(winners))
        for j,s in enumerate(winners):
            stacks[s] += chips+(j<odd)
        previous=level
    return equity(tuple(stacks),tuple(c["stacks"]),tuple(c.get("prizes",[])),tuple(c.get("other",[])))


@lru_cache(None)
def rating(hand, board, river):
    return rank_hand("nlhe",(hand[:2],hand[2:]),board+(river,))


def leaves(c, paid, street, folded, price):
    players=[c["hero"]]+([c["next_seat"]] if "next_seat" in c else [])
    board=tuple(c["board"].split())
    worlds=[]
    for deal in itertools.product(*(combos(x) for x in c["hands"])):
        hands, weights=zip(*deal)
        cards=[card for h in hands if h for card in (h[:2],h[2:])]+list(board)
        if len(cards)!=len(set(cards)):
            continue
        rivers=sorted(set(DECK)-set(cards))
        values={}
        for actions in itertools.product((0,1),repeat=len(players)):
            amounts,folds=paid.copy(),folded.copy()
            for s,call in zip(players,actions):
                if call:
                    amounts[s]+=min(price-street[s],c["stacks"][s]-paid[s])
                else:
                    folds[s]=True
            total=[0.]*len(paid)
            for river in rivers:
                ranks=[rating(h,board,river) if not f else () for h,f in zip(hands,folds)]
                v=terminal(c,amounts,folds,ranks)
                total=[x+y for x,y in zip(total,v)]
            values[actions]=[v/len(rivers) for v in total]
        worlds.append((hands,math.prod(weights),values))
    return players,worlds


def mixed_equilibrium(plan_sets, players, ev):
    # At most four OOP and sixteen IP pure contingent plans in this spot.
    # This is a bimatrix game: the two all-in opponents keep their own EVs.
    # Enumerate nondegenerate equal-size supports, then verify all deviations.
    import numpy as np
    first, second = plan_sets
    payouts = np.array([[ev({**p, **q}) for q in second] for p in first])
    a, b = payouts[:, :, players[0]], payouts[:, :, players[1]]
    def indifferent(m):
        dim = len(m)
        system = np.vstack((m[1:]-m[0], np.ones(dim)))
        try:
            probs = np.linalg.solve(system, np.r_[np.zeros(dim-1), 1])
        except np.linalg.LinAlgError:
            return None
        return probs if min(probs)>1e-9 else None
    for size in range(2,min(a.shape)+1):
        for i in itertools.combinations(range(len(first)),size):
            for j in itertools.combinations(range(len(second)),size):
                x = indifferent(b[np.ix_(i,j)].T)
                y = indifferent(a[np.ix_(i,j)])
                if x is None or y is None:
                    continue
                br1 = a[:,j] @ y
                br2 = x @ b[i,:]
                value = x @ br1[list(i)]
                if max(br1)-value < 1e-9 and max(br2)-br2[list(j)]@y < 1e-9:
                    return float(value)
    raise AssertionError("no certified equilibrium found for the eight-handed game")


def root_equilibrium(c, solved, states):
    paid,street,folded,price=states
    players,worlds=leaves(c,paid,street,folded,price)
    mass=sum(w for _,w,_ in worlds)
    rows={}
    for row in solved["strategy"]:
        if row["actions"][0]["kind"]=="check" and len(row["actions"])==1:
            continue
        actions={a["kind"]:a for a in row["actions"]}
        assert set(actions)=={"fold","call"}
        rows[row["seat"],row["history"],frozenset(row["hand"])]=actions
    def key(s, hist, hand):
        return (s,hist,frozenset((hand[:2],hand[2:])))
    def history(a):
        return f"{players[0]}:{'call' if a else 'fold'}"
    probs={k:v["call"]["probability"] for k,v in rows.items()}
    def ev(profile):
        scores=[0.]*len(paid)
        for hands,w,poss in worlds:
            p=profile[key(players[0],"",hands[players[0]])]
            for actions,v in poss.items():
                prob=p if actions[0] else 1-p
                if len(players)>1:
                    q=profile[key(players[1],history(actions[0]),hands[players[1]])]
                    prob*=q if actions[1] else 1-q
                for s in range(len(paid)):
                    scores[s]+=w*prob*v[s]/mass
        return scores
    def plans(p):
        keys=[k for k in rows if k[0]==p]
        return [dict(zip(keys,freqs)) for freqs in itertools.product((0.,1.),repeat=len(keys))]
    possible=[plans(p) for p in players]
    strategy_ev=ev(probs)
    best=strategy_ev.copy()
    for i,p in enumerate(players):
        best[p]=max(ev({**probs,**v})[p] for v in possible[i])
    # Search pure plans first, then obtain a mixed witness when necessary.
    # Certify every seat's incentive rather than assuming a zero-sum payout.
    equilibria=[]
    for pair in itertools.product(*possible):
        profile={k:v for plan in pair for k,v in plan.items()}
        scores=ev(profile)
        if all(max(ev({**profile,**v})[p] for v in possible[i])-scores[p]<1e-8
               for i,p in enumerate(players)):
            equilibria.append(scores[c["hero"]])
    if not equilibria and len(players) == 2:
        equilibria.append(mixed_equilibrium(possible, players, ev))
    assert equilibria, "no verified equilibrium witness"
    # ICM terminal equities are absolute. Solver reports changes from start.
    if "prizes" in c:
        base=equity(tuple(c["stacks"]),tuple(c["stacks"]),tuple(c["prizes"]),tuple(c["other"]))
    else:
        base=[0]*len(paid)
    assert len(worlds)==solved["joint_hands"]
    values = [x-y for x,y in zip(strategy_ev,base)]
    responses = [x-y for x,y in zip(best,base)]
    return equilibria[0]-base[c["hero"]],len(worlds),values,responses


def run(cli,number,algorithm="cfr_plus",iterations=2048, timing=False):
    c=CASES[number]
    replay,model,trace,paid,street,folded,price=inputs(c)
    state=cli_run(cli,"replay",replay)
    assert state["board"]==c["board"].split() and state["actor"]==c["hero"]
    assert [s["committed"] for s in state["seats"]]==paid and state["pot"]==sum(paid)
    assert [s["folded"] for s in state["seats"]]==folded and state["current_bet"]==price
    assert [s["street_committed"] for s in state["seats"]]==street
    model_rows = [line.split() for line in model.splitlines()]
    public = next(row for row in model_rows if row[0] == "state")
    assert (state["last_full_raise"], state["raises_this_street"]) == (int(public[4]), int(public[5]))
    last_prices = [int(row[6]) for row in model_rows if row[0] == "seat"]
    assert [s["last_acted_price"] for s in state["seats"]] == [None if x<0 else x for x in last_prices]
    options = ["--timing"] if timing else []
    result=cli_run(cli,"solve",model,"--algorithm",algorithm,"--iterations",str(iterations), *options)
    assert result["algorithm"] == algorithm and result["iterations"] == iterations
    if number==11:
        with tempfile.TemporaryDirectory() as tmp:
            f=Path(tmp)/"model.gto"; f.write_text(model)
            game=Game(f)
        eq,br=game.eval(minimax(game))
        assert 0<=sum(br)-sum(eq)<1e-7
        values,responses=game.eval(exported_policy(game,result["strategy"]))
        expected,worlds=float(eq[c["hero"]]),game.worlds
    else:
        expected,worlds,values,responses=root_equilibrium(c,result,(paid,street,folded,price))
    values = list(map(float,values))
    responses = list(map(float,responses))
    assert len(result["expected_utility_by_seat"]) == len(values) == len(paid)
    assert len(result["best_response_utility_by_seat"]) == len(responses) == len(paid)
    actual = result["expected_utility_by_seat"][c["hero"]]
    profile_error = max(abs(x-y) for x,y in zip(result["expected_utility_by_seat"],values))
    br_error = max(abs(x-y) for x,y in zip(result["best_response_utility_by_seat"],responses))
    independent_gain = sum(br-v for br,v in zip(responses,values))
    nash_error = abs(result["nash_conv"] - independent_gain)
    audit_tol = 1e-8
    eps = .04
    # The bimatrix equilibrium in #15 is a witness. A second equilibrium
    # may give different seat payoffs, so only unilateral gains are bounded.
    ev_error = abs(expected-actual)
    passed = (max(profile_error,br_error,nash_error) <= audit_tol
              and -audit_tol <= independent_gain <= eps
              and (number == 15 or ev_error <= eps))
    root_strategy = {"".join(row["hand"]): {
        (f"raise_to:{a['to']}" if a["kind"]=="raise_to" else a["kind"]):
        {"probability": a["probability"], "ev": a["conditional_ev"]} for a in row["actions"]}
        for row in result["strategy"] if not row["history"]}
    detail = {}
    if number == 11:
        # For JhTh, all three BB combos are compatible with hero's two cards.
        # BB must decide before the next river, so weight its fold by prior combo mass.
        bb_ranges = dict(combos(c["hands"][1]))
        fold_mass = 0.
        for row in result["strategy"]:
            if row["history"]=="0:raise_to:44":
                weight = bb_ranges["".join(row["hand"])]
                fold_mass += weight*next(a["probability"] for a in row["actions"] if a["kind"]=="fold")
        detail["jhth_raise_fold_equity"]=fold_mass/sum(bb_ranges.values())
    report = dict(round=number,scenario=c["name"],players=len(paid),street="turn",format="MTT ICM" if "prizes" in c else "NLHE cash",
                unit="prize" if "prizes" in c else "chips",seat=c["hero"],expected_ev=expected,actual_ev=actual,
                algorithm=algorithm,passed=passed,ev_error=ev_error,ev_tolerance=eps if number!=15 else None,
                nash_conv=result["nash_conv"],independent_gain=independent_gain,
                reference_profile_ev_by_seat=values,reference_best_response_by_seat=responses,
                max_profile_ev_error=profile_error,max_best_response_error=br_error,
                nash_recalculation_error=nash_error,audit_tolerance=audit_tol,
                reference_kind="certified equilibrium witness" if number==15 else "equilibrium value",
                nash_tolerance=eps,history=trace,board=c["board"],
                ranges=c["hands"],pot=sum(paid),live_seats=folded.count(False),joint_hands=worlds,iterations=result["iterations"],
                stacks=c["stacks"],off_table=c.get("other",[]),payouts=c.get("prizes",[]),
                river_pool=c.get("rivers","all remaining standard cards"),root_strategy=root_strategy,**detail)
    if timing:
        report["timing"] = result["timing"]
    return report


if __name__=="__main__":
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("cli",type=Path)
    p.add_argument("--case",required=True,type=int,choices=CASES)
    p.add_argument("--algorithm",choices=("cfr","cfr_plus","dcfr"),default="cfr_plus")
    p.add_argument("--iterations",type=int,default=2048)
    p.add_argument("--timing", action="store_true", help="include solver wall and process CPU time")
    p.add_argument("--json",action="store_true")
    args=p.parse_args()
    if args.iterations < 1:
        p.error("--iterations must be positive")
    try:
        result = run(str(args.cli.resolve()), args.case,args.algorithm,args.iterations,args.timing)
    except ModuleNotFoundError as exc:
        if exc.name not in ("numpy","scipy"):
            raise
        print(f"Install {exc.name} to run this independent game oracle.", file=sys.stderr)
        sys.exit(77)
    except (AssertionError, RuntimeError, ValueError, OSError, subprocess.SubprocessError) as exc:
        if not args.json:
            raise
        result = dict(round=args.case,algorithm=args.algorithm,iterations=args.iterations,
                      passed=False,error=f"{type(exc).__name__}: {exc}")
    print(json.dumps(result, allow_nan=False, indent=None if args.json else 2))
    sys.exit(0 if result["passed"] else 1)
