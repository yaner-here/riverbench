#!/usr/bin/env python3
"""Replay each independently specified path and solve its separately authored snapshot."""
import argparse
from collections import Counter
from fractions import Fraction
import json
from pathlib import Path
import sys
from blackbox import near, run, vector

ROOT = Path(__file__).resolve().parents[2]
FIXTURES = ROOT / "tests/replay-fixtures"


def canonical(action):
    if isinstance(action, str):
        return action
    return f"raise_to:{action['to']}" if action["kind"] == "raise_to" else action["kind"]


def equal(actual, wanted, key):
    if actual != wanted:
        raise AssertionError(f"{key}={actual!r}, expected {wanted!r}")


def check_path(cli, folder, case, compare_compact):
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

    result = run(cli, "solve", folder / case["spot"])
    errors = [check_solution(result, case)]
    if compare_compact and case["street"] != "preflop" and case["folded"].count(False) == 2:
        compact = run(cli, "compact", folder / case["spot"])
        errors.append(check_solution(compact, case))
    return max((e for e, _ in errors if e is not None), default=None), max(n for _, n in errors)


def check_solution(solved, case):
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
    deviation = max(abs(a-b) for a, b in zip(ev, case["ev"])) if "ev" in case else None
    return deviation, solved["nash_conv"]


def load_cases(manifest):
    def read(path):
        return json.loads(path.read_text(encoding="utf-8"))

    data = read(manifest)
    grid_cases = data if isinstance(data, list) else data["cases"]
    grid = Counter((c["players"], c["street"]) for c in grid_cases)
    for players in range(2, 9):
        for street in ("preflop", "flop", "turn", "river"):
            if grid[players, street] < 3:
                raise ValueError(f"missing paths for {players}/{street}")

    cases = [(manifest.parent, c, False) for c in grid_cases]
    certificates = {c["id"]: c for c in read(ROOT / "math-oracles/answers.json")["cases"]}
    for name in ("range-lines", "preflop-equity"):
        entries = read(FIXTURES / f"{name}.json")
        equal(sorted(c["players"] for c in entries), list(range(2, 9)), f"{name} table sizes")
        for c in entries:
            if name == "range-lines":
                answer = certificates[c["id"]]
                pot = c["pot"]
                ev_tol = max(.05, .003 * pot)
                nash_tol = max(.10, .005 * pot)
                c.update(nash_conv=float(Fraction(answer["nash_conv"])), nash_tolerance=nash_tol)
                # All two-live-seat zero-sum equilibria have the same value.
                # The separate locked-certificate suite checks that equilibrium's
                # payoffs for all cases, including multiway pots.
                if c["folded"].count(False) == 2:
                    c.update(ev=[float(Fraction(x)) for x in answer["ev"]],
                             br=[float(Fraction(x)) for x in answer["best_response"]],
                             ev_tolerance=ev_tol, br_tolerance=ev_tol+nash_tol)
            cases.append((FIXTURES, c, name == "range-lines"))
    equal(len({c["id"] for _, c, _ in cases}), len(cases), "unique case ids")
    return cases


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("cli", type=Path, nargs="?")
    parser.add_argument("--manifest", type=Path, default=ROOT / "tests/replay-fixtures/action-lines.json")
    group = parser.add_mutually_exclusive_group()
    group.add_argument("--case", help="run one case by exact ID")
    group.add_argument("--list", action="store_true", help="list case IDs for CTest discovery")
    args = parser.parse_args()
    cases = load_cases(args.manifest)
    if args.list:
        print("\n".join(c["id"] for _, c, _ in cases))
        sys.exit(0)
    if not args.cli:
        parser.error("a solver executable is required")
    if args.case:
        cases = [(f, c, compact) for f, c, compact in cases if c["id"] == args.case]
        if not cases:
            parser.error(f"unknown case {args.case}")
    failures = 0
    for folder, case, compare_compact in cases:
        try:
            error, nash = check_path(args.cli.resolve(), folder, case, compare_compact)
            ev_message = f" EV error {error:.9g}," if error is not None else ""
            print(f"PASS {case['id']}{ev_message} NashConv {nash:.9g}")
        except Exception as exc:
            failures += 1
            print(f"FAIL {case['id']} -- {exc}", flush=True)
    print(f"{len(cases)-failures}/{len(cases)} action lines passed")
    sys.exit(bool(failures))
