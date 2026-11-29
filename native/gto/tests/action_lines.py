#!/usr/bin/env python3
"""Replay each independently specified path and solve its separately authored snapshot."""
import argparse
from collections import Counter
import json
from pathlib import Path
import sys
from blackbox import near, run, vector

ROOT = Path(__file__).resolve().parents[1]


def canonical(action):
    if isinstance(action, str):
        return action
    return f"raise_to:{action['to']}" if action["kind"] == "raise_to" else action["kind"]


def equal(actual, wanted, key):
    if actual != wanted:
        raise AssertionError(f"{key}={actual!r}, expected {wanted!r}")


def check_path(cli, folder, case):
    replayed = run(cli, "replay", folder / case["replay"])
    state = replayed.get("state", replayed)
    equal(replayed["pot"], case["pot"], "pot")
    for key in ("actor", "current_bet", "last_full_raise", "raises_this_street"):
        equal(state[key], case[key], key)
    if "board" in case:
        equal(state["board"], case["board"], "board")
    for key in ("committed", "behind", "street_committed", "folded", "last_acted_price"):
        equal([seat[key] for seat in replayed["seats"]], case[key], key)
    observed = [canonical(a) for a in replayed["legal_actions"]]
    equal(sorted(observed), sorted(case["legal"]), "legal_actions")

    solved = run(cli, "solve", folder / case["spot"])
    root = [r for r in solved["strategy"] if not r["history"]]
    if not root:
        raise AssertionError("no strategy at snapshot")
    for r in root:
        equal(r["seat"], case["actor"], "root actor")
        equal(sorted(canonical(a) for a in r["actions"]), sorted(case["legal"]), "root actions")
    if "root_hand_call" in case:
        expected_calls = {tuple(sorted(h[i:i+2] for i in range(0,len(h),2))): p
                          for h,p in case["root_hand_call"].items()}
        got_calls = {tuple(sorted(r["hand"])): next(a["probability"] for a in r["actions"] if a["kind"] == "call")
                     for r in root}
        equal(got_calls.keys(), expected_calls.keys(), "root private hands")
        for hand, wanted in expected_calls.items():
            near(got_calls[hand], wanted, .005)
    for r in solved["strategy"]:
        probs = [a["probability"] for a in r["actions"]]
        if any(not 0 <= p <= 1 for p in probs):
            raise AssertionError("invalid probability")
        near(sum(probs), 1)
    ev, br = solved["expected_utility_by_seat"], solved["best_response_utility_by_seat"]
    equal(len(ev), case["players"], "EV seat count")
    equal(len(br), len(ev), "BR seat count")
    near(sum(ev), 0)
    near(solved["nash_conv"], sum(b-a for a, b in zip(ev, br)))
    if any(b + 1e-8 < a for a, b in zip(ev, br)):
        raise AssertionError("BR lower than EV")
    if "ev" in case:
        vector(ev, case["ev"], case.get("ev_tolerance", max(.05, .003 * case["pot"])))
    if "br" in case:
        vector(br, case["br"], case.get("br_tolerance", 1e-8))
    if "nash_conv" in case:
        near(solved["nash_conv"], case["nash_conv"], case.get("nash_tolerance", max(.1, .005 * case["pot"])))
    if "ev" not in case and case["street"] != "preflop" and case["folded"].count(False) == 2:
        compact = run(cli, "compact", folder / case["spot"])
        for key in ("expected_utility_by_seat", "best_response_utility_by_seat"):
            vector(compact[key], solved[key], 1e-7)
        near(compact["nash_conv"], solved["nash_conv"], 1e-7)
        def policies(result):
            return {(row["seat"], tuple(sorted(row["hand"])), row["history"], canonical(a)): a["probability"]
                    for row in result["strategy"] for a in row["actions"]}
        left, right = policies(solved), policies(compact)
        equal(left.keys(), right.keys(), "compact decision keys")
        for key, probability in left.items():
            near(probability, right[key], 1e-7)
    deviation = max((abs(a-b) for a, b in zip(ev, case.get("ev", []))), default=0)
    return deviation, solved["nash_conv"]


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("cli", type=Path)
    parser.add_argument("--manifest", type=Path, default=ROOT / "examples/action-lines/manifest.json")
    args = parser.parse_args()
    data = json.loads(args.manifest.read_text(encoding="utf-8"))
    cases = data if isinstance(data, list) else data["cases"]
    ids = [case["id"] for case in cases]
    equal(len(set(ids)), len(cases), "unique case ids")
    grid = Counter((c["players"], c["street"]) for c in cases)
    for n_table in range(2, 9):
        for street in ("preflop", "flop", "turn", "river"):
            if grid[n_table, street] < 3:
                sys.exit(f"missing paths for {n_table}/{street}")
    failures = []
    scores = []
    for case in cases:
        try:
            error, conv = check_path(args.cli.resolve(), args.manifest.parent, case)
            scores.append((case["id"], error, conv, case["pot"]))
        except Exception as exc:
            failures.append((case["id"], str(exc)))
            print(f"FAIL {case['id']} -- {exc}", flush=True)
    if scores:
        for title, fn in (("maximum seat EV error, chips", lambda x: x[1]), ("maximum NashConv, chips", lambda x: x[2]),
                          ("maximum seat EV error / pot", lambda x: x[1]/x[3]), ("maximum NashConv / pot", lambda x: x[2]/x[3])):
            worst = max(scores, key=fn)
            print(f"{title}: {fn(worst):.9g} ({worst[0]})")
    print(f"{len(cases)-len(failures)}/{len(cases)} action lines passed; {len(grid)} table/street cells")
    weighted = args.manifest.parent.parent / "range-lines" / "manifest.json"
    ranges = json.loads(weighted.read_text(encoding="utf-8"))
    equal(sorted(c["players"] for c in ranges), list(range(2,9)), "table sizes in weighted-range sample")
    range_nc = []
    for case in ranges:
        try:
            _, nc = check_path(args.cli.resolve(), weighted.parent, case)
            range_nc.append((nc, case["id"]))
        except Exception as exc:
            failures.append((case["id"], str(exc)))
            print(f"FAIL {case['id']} -- {exc}", flush=True)
    print(f"{len(range_nc)}/{len(ranges)} weighted multi-street examples passed")
    if range_nc:
        worst, name = max(range_nc)
        print(f"Largest observed weighted-example NashConv: {worst:.9g} chips ({name})")
    preflop = weighted.parent.parent / "preflop-equity" / "manifest.json"
    preflops = json.loads(preflop.read_text(encoding="utf-8"))
    equal(sorted(c["players"] for c in preflops), list(range(2,9)), "table sizes in unknown-board preflop sample")
    observed = []
    for case in preflops:
        try:
            ev_error, nc = check_path(args.cli.resolve(), preflop.parent, case)
            observed.append((ev_error, nc))
        except Exception as exc:
            failures.append((case["id"], str(exc)))
            print(f"FAIL {case['id']} -- {exc}", flush=True)
    print(f"{len(observed)}/{len(preflops)} unknown-board preflop samples passed")
    if observed:
        print(f"Maximum preflop seat EV error {max(x[0] for x in observed):.9g}; NashConv {max(x[1] for x in observed):.9g}")
    sys.exit(bool(failures))
