"""Reconstruct five published GTO Mentor river trees on the physical deck.

Chip precision is 0.01 BB. At each decision use the probability of reaching
the node with each private hand, including card removal, to aggregate the mix.
"""
import argparse
import itertools
import json
import math
from pathlib import Path
import subprocess

SITE = "https://www.gtomentor.com/insights/"
POLAR = ("KQs KQo KJs KJo KTs", "77 22 K9s AA QJs JTs QTs A5s 65s T8s")
# board, pot and stack in BB, hand classes, bet sizes in chips, published
# conditional action frequencies, IP gross river EV (where available), source
CASES = {
    1: ("Ks 7d 2c 4h 9s", 20, 60, POLAR, (660,),
        [("0:check", 660, .487), ("0:check/1:raise_to:660", "call", .752)], 9.74, "river-strategy-poker-guide"),
    2: ("Ks 7d 2c 4h 9s", 20, 60, POLAR, (3000,),
        [("0:check", 3000, .624), ("0:check/1:raise_to:3000", "call", .401)], 12.48, "river-strategy-poker-guide"),
    3: ("Ks 8d 4c 2h Jd", 20, 60, ("AKo KQo KTs K9s QQ TT 99 A8s", "KJs 88 44 AKs KQs AQs A5s QTs T9s 97s 76s 65s"), (1500,),
        [("0:check", 1500, .405), ("0:check/1:raise_to:1500", "call", .539)], None, "check-call-poker-guide"),
    4: ("Qd 9c 3s 7h 2d", 10, 45, ("AQs KQs KQo QJs 99 A9s K9s JTs T8s KJs KTs 86s AJs", "QTs JJ TT 88 66 55 44"), (330,750),
        [("", 330, .098), ("", 750, .661), ("0:raise_to:330", "call", .773), ("0:raise_to:750", "call", .577)], None, "underpair-poker-strategy-odds"),
    5: ("Js 9d 4h 3c 6s", 12, 40, ("KJs QJs JTs T9s 98s KQs KQo QTs KTs T8s 87s", "AKo AQs ATs A5s 55 22 AJs 99"), (396,900),
        [("", 396, 0.0), ("", 900, .463), ("0:raise_to:900", "call", .561)], None, "high-card-poker-rules-odds-ace-high"),
}


def expand(classes, board):
    deck = [r+s for r in "AKQJT98765432" for s in "cdhs" if r+s not in board]
    wanted = set(classes.split())
    hands = []
    for a,b in itertools.combinations(deck, 2):
        kind = "" if a[0] == b[0] else ("s" if a[1] == b[1] else "o")
        if a[0]+b[0]+kind in wanted:
            hands.append((a,b))
    return hands


def spot(number, iterations):
    board, pot, stack, ranges, bets, *_ = CASES[number]
    lines = ["river-gto-v1", "mode custom 0 100", "variant nlhe", "utility chip_ev",
             f"limits {iterations} 1 300000 1500000000 128 5000", "state 0 0 0 100 0 100 0 1 1",
             "board 5 " + board, "deck 5 " + board, "seats 2"]
    for classes in ranges:
        hands = expand(classes, board.split())
        lines.append(f"seat {stack*100} {pot*50} 0 0 0 -1 {len(hands)}")
        lines.extend(f"hand 1 {a} {b}" for a,b in hands)
    lines.extend(["raises 3 1", "bets 3 " + " ".join(map(str, bets))])
    return "\n".join(lines)+"\n"


def frequency(rows, history, action):
    matches = [row for row in rows if row["history"] == history]
    mass = sum(row["reach"] for row in matches)
    if mass <= 0:
        raise ValueError(f"unreachable public node {history}")
    def prob(row):
        return next(a["probability"] for a in row["actions"] if
                    (a["to"] if a["kind"] == "raise_to" else a["kind"]) == action)
    return sum(row["reach"]*prob(row) for row in matches)/mass


def measure(cli, number, iterations):
    board, pot, stack, ranges, bets, targets, ev, source = CASES[number]
    result = json.loads(subprocess.check_output([cli, "compact", "-"], text=True,
                                                input=spot(number, iterations)))
    items = []
    for history, action, reference in targets:
        actual = frequency(result["strategy"], history, action)
        items.append(dict(history=history, action=action, reference=reference, actual=actual,
                          error_pp=100*(actual-reference)))
    actual_ev = result["expected_utility_by_seat"][1] / 100 + pot/2
    nc = result["nash_conv"]/100
    # Use the same limits as the existing GTO Mentor benchmark. EV is gross
    # at the river root, with the player's sunk contribution added back.
    passed = all(abs(m["error_pp"]) <= .4 for m in items) and 0 <= nc <= .03
    passed = passed and (ev is None or abs(actual_ev-ev) <= .015) and math.isfinite(actual_ev)
    return dict(round=number, scenario=board, pot_bb=pot, stack_bb=stack, ranges=ranges,
                bets_bb=[b/100 for b in bets], joint_deals=result["joint_hands"], iterations=result["iterations"],
                source=SITE+source, frequencies=items, max_error_pp=max(abs(m["error_pp"]) for m in items),
                frequency_tolerance_pp=.4, reference_ip_gross_ev_bb=ev, actual_ip_gross_ev_bb=actual_ev,
                ev_tolerance_bb=.015, nash_conv_bb=nc, nash_tolerance_bb=.03, passed=passed)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("solver", type=Path)
    parser.add_argument("--case", type=int, choices=CASES, required=True)
    parser.add_argument("--iterations", type=int, default=2000)
    args = parser.parse_args()
    record = measure(args.solver.resolve(), args.case, args.iterations)
    print(json.dumps(record, allow_nan=False))
    raise SystemExit(0 if record["passed"] else 1)
