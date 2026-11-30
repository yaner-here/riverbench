"""Verify condensed checkdown utilities against full chance trees and a full-deck reference."""
import json
import re
import subprocess
import sys
from pathlib import Path

from blackbox import near, vector

CLI = Path(sys.argv[1]).resolve()
EXAMPLES = Path(__file__).resolve().parents[1] / "examples"


def solve(text, error=None):
    run = subprocess.run([str(CLI), "solve", "-"], input=text, text=True, capture_output=True)
    result = json.loads(run.stdout or run.stderr)
    if error:
        assert run.returncode and result["code"] == error, (run.returncode, result)
    else:
        assert run.returncode == 0, result
    return result


def compare_fixed_profile(text):
    # These games force every decision (one legal action or a supplied lock).
    # Both chance-tree representations must evaluate the same fixed distribution.
    if "initial_street_only" not in text:
        text += "\ninitial_street_only 1\n"
    tree = solve(text)
    exact = solve(text + "checkdown_exact 1\n")
    assert exact["checkdown_exact"] and exact["checkdown_samples"] == 0
    for name in ["expected_utility_by_seat", "best_response_utility_by_seat"]:
        vector(tree[name], exact[name], 1e-9)
    def actions(result):
        return {(r["history"],r["seat"],tuple(sorted(r["hand"])),a["kind"],a["to"]):
                (a["conditional_ev"], a["probability"]) for r in result["strategy"] for a in r["actions"]}
    a, b = actions(tree), actions(exact)
    assert a.keys() == b.keys()
    for key in a:
        for x, y in zip(a[key],b[key]):
            if x is None or y is None:
                assert x is None and y is None, (key,x,y)
            else:
                near(x, y, 1e-9)


def main():
    six = (EXAMPLES/"replays/preflop-equity/6p-weighted-3bet.spot.gto").read_text()
    compare_fixed_profile(six + "\nlock 2 - * fold=0.375 call=0.625\n")
    full = re.sub(r"^deck .*", "deck 0", six, flags=re.M)
    exact = solve(full+"checkdown_exact 1\n")
    # Independent seven-card oracle gross-pot totals over C(40,5) boards.
    # Columns are opponent KK and QQ, with prior weights 2 and 1.
    oracle = Path(sys.argv[2]).resolve()
    counts = subprocess.check_output([str(oracle), "--weighted-three-bet"], text=True)
    gross = {}
    for line in counts.splitlines():
        hero, villain, boards, total = line.split()
        assert int(boards) == 658008
        gross.setdefault(hero, {})[villain] = int(total)
    assert set(gross) == {"AsAh", "5h5s"}
    assert all(set(payouts) == {"KsKh", "QsQh"} for payouts in gross.values())
    hand_key = lambda cards: tuple(sorted(cards))
    by_hand = {hand_key((hand[:2], hand[2:])): result for hand, result in gross.items()}
    assert {hand_key(row["hand"]) for row in exact["strategy"]} == set(by_hand)
    for row in exact["strategy"]:
        payout = by_hand[hand_key(row["hand"])]
        kk, qq = payout["KsKh"], payout["QsQh"]
        ev = {a["kind"]: a["conditional_ev"] for a in row["actions"]}
        near(ev["call"], (2*kk+qq)/(3*658008)-16, 1e-10)
        near(ev["fold"], -6, 1e-10)
    assert len(exact["strategy"]) == len(gross)
    for variant in ("plo4","plo5"):
        model = (EXAMPLES/f"basics/rules/royal-board-{variant}.gto").read_text()
        model = model.replace("board 5 As Ks Qs Js Ts","board 3 As Ks Qs")
        model = model.replace("deck 5 As Ks Qs Js Ts","deck 5 Js Ts 7s 7h 6c")
        compare_fixed_profile(model)
    side = (EXAMPLES/"basics/rules/side-pots-4-10-16.gto").read_text()
    side = side.replace("board 5 2c 3d 7h 8s 9c","board 4 2c 3d 7h 8s")
    side = side.replace("deck 5 2c 3d 7h 8s 9c","deck 4 9c Kc Ac Qc")
    side = side.replace("rake 1 0 0 0","rake 1 0.05 4 1")
    compare_fixed_profile(side+"\nlock 1 - * check=1\n")
    solve(full+"checkdown_exact 1\ncheckdown_samples 2\n","invalid_input")
    solve(full+"checkdown_exact 1\nraises 2 1\nbets 2 5\n","invalid_input")
    solve(full.replace("350000000","10000")+"checkdown_exact 1\n","budget_exceeded")
    print("PASS exact full-deck AA/55 EV, expanded NLHE/PLO trees, side pots, rake, locks, and budget limits")


if __name__ == "__main__":
    main()
