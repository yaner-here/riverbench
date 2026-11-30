#!/usr/bin/env python3
"""Run four plausible action trees for the under-specified GTO Mentor trap spot."""
import argparse
import itertools
import json
from pathlib import Path
import subprocess

BOARD = "Ks 7d 2c 4h 9s".split()
OOP = "KJs KJo KTs K8s 88 TT JJ A7s 99 K7s"
IP = "77 22 K9s AA QJs JTs QTs A5s 65s T8s AKs AKo KQs KQo"


def expand(classes):
    deck = [r + s for r in "AKQJT98765432" for s in "cdhs" if r + s not in BOARD]
    classes = set(classes.split())
    combos = []
    for a, b in itertools.combinations(deck, 2):
        suffix = "" if a[0] == b[0] else "s" if a[1] == b[1] else "o"
        if a[0] + b[0] + suffix in classes:
            combos.append((a, b))
    return combos


def run(cli, iterations, allow_oop_lead, extra_raise, keep_k9):
    # Unit of account: one chip is 0.1bb. All numeric sizes are street totals.
    lines = ["river-gto-v1", "mode custom 0 10", "variant nlhe", "utility chip_ev",
             f"limits {iterations} 1 300000 2000000000 128 5000", "state 0 0 0 1 0 1 0 1 1",
             "straddle -1 0", "rake 1 0 0 0", "board 5 " + " ".join(BOARD),
             "deck 5 " + " ".join(BOARD), "seats 2"]
    ranges = (expand(OOP), expand(IP if keep_k9 else IP.replace("K9s", "")))
    for combos in ranges:
        lines.append(f"seat 600 100 0 0 0 -1 {len(combos)}")
        lines.extend(f"hand 1 {a} {b}" for a, b in combos)
    lines += ["raises 0 0", "raises 1 0", "raises 2 0", "raises 3 3", "bets 3 66 150 300 600",
              "sizes 3 300 600" if extra_raise else "sizes 3 600"]
    if not allow_oop_lead:
        lines.append("oop_bets 3")
    result = json.loads(subprocess.check_output([str(cli), "compact", "-"],
                                                input="\n".join(lines) + "\n", text=True))
    def frequencies(history):
        rows = [row for row in result["strategy"] if row["history"] == history]
        mass = sum(row["reach"] for row in rows)
        fractions = {}
        for i, action in enumerate(rows[0]["actions"]):
            key = str(action["to"] / 10) + "bb" if action["kind"] == "raise_to" else action["kind"]
            fractions[key] = round(100 * sum(row["reach"] * row["actions"][i]["probability"]
                                             for row in rows) / mass, 3)
        return fractions

    return dict(iterations=iterations, allow_oop_lead=allow_oop_lead, extra_raise_to_30=extra_raise,
                ranges=list(map(len, ranges)), deals=result["joint_hands"],
                nash_conv_bb=result["nash_conv"] / 10, oop=frequencies(""), ip=frequencies("0:check"),
                oop_vs_15=frequencies("0:check/1:raise_to:150"))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("cli", type=Path)
    parser.add_argument("--iterations", type=int, default=4000)
    args = parser.parse_args()
    for scenario in [(False, False, True), (True, False, True), (False, True, True),
                     (False, False, False)]:
        print(json.dumps(run(args.cli.resolve(), args.iterations, *scenario)), flush=True)
