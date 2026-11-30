"""Six-handed turn, two side pots. Compare a replayed snapshot to exact private-deal and river enumeration."""
from fractions import Fraction
from functools import lru_cache
from itertools import product
from pathlib import Path
import json
import subprocess
import sys

from blackbox import DECK, rank_hand, near, vector

FLOP = ("2h", "7h", "9c")
RANGES = [
    [("9h9s", 2), ("AcKh", 1)],
    [("JhQh", 3), ("7c7s", 1)],
    [("ThTd", 3), ("KsKc", 2), ("AhAd", 1)],
    [("Jc8c", 2), ("AsAh", 3), ("3c3d", 1), ("AhKh", 4)],
    [("Qc4d", 1)], [("5s6d", 1)],
]
# Seat 0/1 all-in on flop. Seat 2 shoves turn. Seat 3 covers and can call/fold.
STACKS = [15, 35, 110, 140, 92, 81]
ROOT_PAID = [15, 35, 110, 55, 5, 5]
TRACE = """posts 5 0 1 1 2
play 2 raise_to 5
play 3 call
play 4 call
play 5 call
play 0 call
play 1 call
deal 2h 7h 9c
play 0 raise_to 10
play 1 raise_to 30
play 2 raise_to 50
play 3 call
play 4 fold
play 5 fold
deal {turn}
play 2 raise_to 55"""


def execute(cli, command, lines):
    response = subprocess.run([cli, command, "-"], input="\n".join(lines) + "\n",
                              capture_output=True, text=True, check=True, timeout=45)
    return json.loads(response.stdout)


def encode(at_root, board):
    paid = ROOT_PAID if at_root else [1, 2, 0, 0, 0, 0]
    street = [0, 0, 55, 0, 0, 0] if at_root else paid
    lines = ["river-gto-v1", "mode custom 0 2", "variant nlhe", "utility chip_ev",
             "limits 64 1 500000 30000000 64 200",
             "state 3 0 55 55 1 2 0 1 1" if at_root else "state 2 0 2 2 0 2 0 1 1",
             "board 4 " + " ".join(board) if at_root else "board 0", "seats 6"]
    for i, entries in enumerate(RANGES):
        folded = int(at_root and i >= 4)
        last = 55 if at_root and i == 2 else -1
        lines.append(f"seat {STACKS[i]-paid[i]} {paid[i]} {street[i]} 0 {folded} {last} {len(entries)}")
        lines.extend(f"hand {weight} {hand[:2]} {hand[2:]}" for hand, weight in entries)
    lines.extend(["raises 0 1", "sizes 0 5", "raises 1 3", "bets 1 10", "sizes 1 30 50",
                  "raises 2 1", "bets 2 55", "raises 3 0"])
    return lines


@lru_cache(maxsize=None)
def rank(hand, board, river):
    return rank_hand("nlhe", (hand[:2], hand[2:]), board + (river,))


def payoff(ranks, call):
    # Contributions up to 15 form 70 (4 x 15 + 2 folded x 5).
    # Next 20 from seats 1/2/3 form 60. Seats 2/3 contest the remaining
    # 150 after a call. On a fold seat 2 collects 40 and recovers 55 uncalled.
    paid = ROOT_PAID.copy()
    gross = [0] * 6
    if call:
        paid[3] += 55
        pots = [(70, (0,1,2,3)), (60, (1,2,3)), (150, (2,3))]
    else:
        gross[2] = 95
        pots = [(70, (0,1,2)), (60, (1,2))]
    for amount, eligible in pots:
        highest = max(ranks[i] for i in eligible)
        winners = [i for i in eligible if ranks[i] == highest]
        share, extra = divmod(amount, len(winners))
        for index, seat in enumerate(winners):
            gross[seat] += share + (index < extra)
    return [gross[i] - paid[i] for i in range(6)]


def verify(cli, turn):
    board = FLOP + (turn,)
    replay = execute(cli, "replay", encode(False, board) + TRACE.format(turn=turn).splitlines())
    assert (replay["actor"], replay["pot"], replay["board"]) == (3, 225, list(board))
    assert [s["committed"] for s in replay["seats"]] == ROOT_PAID
    assert [s["behind"] for s in replay["seats"]] == [s-p for s,p in zip(STACKS, ROOT_PAID)]
    assert {a["kind"] for a in replay["legal_actions"]} == {"fold", "call"}
    solved = execute(cli, "solve", encode(True, board))
    rows = {"".join(sorted(row["hand"])): row for row in solved["strategy"] if not row["history"]}
    assert len(rows) == len(RANGES[3])
    mass, totals, nworlds, outcomes = {}, {}, 0, 0
    for assignments in product(*RANGES):
        hands, weights = zip(*assignments)
        gone = [card for hand in hands for card in (hand[:2], hand[2:])] + list(board)
        if len(set(gone)) != len(gone):
            continue
        nworlds += 1
        hand = hands[3]
        mass.setdefault(hand, 0)
        sums = totals.setdefault(hand, [[0]*6 for _ in range(2)])
        weight = 1
        for w in weights:
            weight *= w
        for river in sorted(set(DECK) - set(gone)):
            ranks = [rank(h, board, river) for h in hands[:4]]
            mass[hand] += weight
            outcomes += 1
            for choice in (0,1):
                values = payoff(ranks, choice)
                for i, v in enumerate(values):
                    sums[choice][i] += weight*v
    assert solved["joint_hands"] == nworlds
    total_mass = sum(mass.values())
    ev, br, optimal = [0.]*6, 0., {}
    for hand, sums in totals.items():
        key = "".join(sorted((hand[:2], hand[2:])))
        row = rows[key]
        stats = {s["kind"]: s for s in row["actions"]}
        freq = stats["call"]["probability"]
        prior = mass[hand]/total_mass
        near(row["reach"], prior)
        fold, call = [Fraction(s[3],mass[hand]) for s in sums]
        near(stats["fold"]["conditional_ev"], float(fold))
        near(stats["call"]["conditional_ev"], float(call))
        best = int(call > fold)
        optimal[hand] = best
        # Bound lost value for this hand to 0.1% of the 225-chip decision pot.
        # Frequencies may differ between valid averaging schemes.
        assert 0 <= freq <= 1
        near(stats["fold"]["probability"] + freq, 1)
        loss = max(call, fold) - ((1-freq)*float(fold) + freq*float(call))
        assert loss <= 0.225, (hand, freq, loss)
        for i in range(6):
            ev[i] += ((1-freq)*sums[0][i]+freq*sums[1][i])/total_mass
        br += prior*float(max(call,fold))
        print(f"{hand} fold={fold} call={call} ({float(call):.6f}) call_frequency={freq:.8f}")
    assert set(optimal.values()) == {0,1}
    vector(solved["expected_utility_by_seat"], ev)
    responses = ev.copy()
    responses[3] = br
    vector(solved["best_response_utility_by_seat"], responses)
    near(solved["nash_conv"], br-ev[3])
    print(f"PASS 6-max {turn}: {nworlds} deals x 36 rivers = {outcomes} outcomes; NashConv={br-ev[3]:.8f}")
    return optimal


if __name__ == "__main__":
    cli = str(Path(sys.argv[1]).resolve())
    ten, four = verify(cli, "Ts"), verify(cli, "4s")
    assert (ten["Jc8c"], four["Jc8c"]) == (1, 0)
    assert (ten["AhKh"], four["AhKh"]) == (0, 1)
