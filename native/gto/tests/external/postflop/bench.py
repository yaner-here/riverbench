"""Offline EV and best-response checks against frozen external strategies."""
import argparse
import json
import math
from fractions import Fraction
from pathlib import Path
import subprocess
import sys

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
sys.path[:0] = [str(HERE.parent), str(ROOT / "math-oracles"), str(HERE.parents[1] / "scenarios")]
from answer_io import load_answer
from sequence_oracle import Game
from sequence_policy import exported_policy

POLICY_CASES = ("bluff-river", "donk-turn")
CASES = ("connected-flop", "two-tone-turn", "asymmetric-river", *POLICY_CASES)
FREQUENCY_TOLERANCE = .01
POLICY_ITERATIONS = 8192


def fixture_path(case):
    street = case.rsplit("-", 1)[1]
    return ROOT / "tests/examples" / street / f"{case}.spot.gto"


def hand_key(hand):
    return "".join(sorted((hand[:2], hand[2:])))


def reference_policy(game, rows):
    expected = {(s, i["history"], hand_key(i["hand"])): (i["hand"], i["actions"])
                for s, infos in game.order.items() for i in infos}
    probabilities = {}
    for row in rows:
        seat, history, hand = row["seat"], row["history"], row["hand"]
        key = (seat, history, hand_key(hand))
        actual_hand, actual_actions = expected[key]
        actions = row["actions"]
        assert actions.keys() == set(actual_actions)
        assert (seat, history, actual_hand) not in probabilities
        by_action = {action: Fraction(str(probability)) for action, probability in actions.items()}
        mass = sum(by_action.values())
        assert abs(mass - 1) < 2e-6 and min(by_action.values()) >= 0, key
        probabilities[seat, history, actual_hand] = [by_action[a] / mass for a in actual_actions]
    assert len(probabilities) == len(expected), (len(probabilities), len(expected))
    return probabilities


def verify_replay(cli, model, game, strategy):
    replay = model.with_name(model.name.replace(".spot.gto", ".replay.gto"))
    snapshot = json.loads(subprocess.check_output([cli, "replay", replay], timeout=15))
    assert snapshot["board"] == game.m["board"] and snapshot["actor"] == game.m["actor"]
    assert snapshot["pot"] == sum(seat[1] for seat, _ in game.m["seats"])
    assert snapshot["current_bet"] == game.m["price"] and snapshot["raises_this_street"] == game.m["count"]
    assert [[row[key] for key in ("behind", "committed", "street_committed", "dead_committed", "folded")]
            for row in snapshot["seats"]] == [seat[:5] for seat, _ in game.m["seats"]]
    actions = {f"raise_to:{a['to']}" if a["kind"] == "raise_to" else a["kind"]
               for a in snapshot["legal_actions"]}
    assert all(row["actions"].keys() == actions for row in strategy if not row["history"])


def check_probe_frequencies(game, expected, actual):
    # Compare the lead and the opponent's response. Other histories can have
    # zero reach with valid equilibria that differ on their conditional mixes.
    probe_histories = {"", "0:raise_to:20"}
    probe_hand, = (info for info in game.order[0] if not info["history"] and hand_key(info["hand"]) == "6c7c")
    assert 0 < expected[0, "", probe_hand["hand"]][probe_hand["actions"].index("raise_to:20")] < 1
    worst = 0.0
    checked = 0
    for seat, infos in game.order.items():
        for info in infos:
            if info["history"] not in probe_histories:
                continue
            key = seat, info["history"], info["hand"]
            for action, want, got in zip(info["actions"], expected[key], actual[key]):
                error = abs(float(got - want))
                assert error <= FREQUENCY_TOLERANCE, (seat, info["history"], info["hand"], action, float(want), float(got))
                worst = max(worst, error)
                checked += 1
    assert checked == 6
    return worst, checked


def bench(cli, case, algorithm):
    model = fixture_path(case)
    reference = load_answer(case, model)
    saved, reported = reference["answer"], reference["reported"]
    game = Game(model)
    assert len(game.players) == 2
    pot = sum(seat[1] for seat, _ in game.m["seats"])
    ev_tolerance, nash_tolerance = pot * .001, pot * .002
    expected = reference_policy(game, reference["strategy"])
    ref_ev, ref_br = game.eval(expected, exact=False)
    ref_nc = sum(ref_br) - sum(ref_ev)
    assert saved["unit"] == "chips" and saved["oop_seat"] == 0
    assert abs(ref_nc - saved["nash_conv"]) <= 1e-8
    for observed, target in ((ref_ev, saved["ev_by_seat"]), (ref_br, saved["best_response_ev_by_seat"])):
        assert len(observed) == len(target) and all(abs(a - b) <= 1e-8 for a, b in zip(observed, target))
    lower, upper = saved["oop_equilibrium_ev_interval"]
    assert abs(lower + ref_br[1]) <= 1e-8 and abs(upper - ref_br[0]) <= 1e-8
    assert saved["nash_conv"] <= nash_tolerance / 2
    assert abs(ref_nc - reported["nash_conv"]) <= 2e-5 * pot
    assert all(abs(a - b) <= 2e-5 * pot for a, b in zip(ref_ev, reported["ev_oop_ip"]))

    options = ["--target-nash-conv", str(nash_tolerance)]
    if case in POLICY_CASES:
        verify_replay(cli, model, game, reference["strategy"])
        options = ["--iterations", str(POLICY_ITERATIONS)]
    result = json.loads(subprocess.check_output(
        [cli, "solve", model, "--algorithm", algorithm, *options, "--timing"], timeout=240))
    assert result["joint_hands"] == game.worlds
    assert result["algorithm"] == algorithm
    actual = exported_policy(game, result["strategy"])
    ev, br = game.eval(actual, exact=False)
    ev, br = list(map(float, ev)), list(map(float, br))
    nc = sum(br) - sum(ev)
    assert math.isclose(nc, result["nash_conv"], rel_tol=0, abs_tol=1e-8)
    assert all(abs(a - b) <= 1e-8 for a, b in zip(ev, result["expected_utility_by_seat"]))
    assert all(abs(a - b) <= 1e-8 for a, b in zip(br, result["best_response_utility_by_seat"]))
    mid = (lower + upper) / 2
    report = dict(case=case, algorithm=algorithm, joints=game.worlds, ordered_deals=game.chances,
                  infosets=len(reference["strategy"]), external_ev=saved["ev_by_seat"],
                  external_nash_conv=saved["nash_conv"],
                  external_oop_interval=[lower, upper], actual_ev=ev, actual_nash_conv=nc,
                  ev_tolerance=ev_tolerance, nash_tolerance=nash_tolerance,
                  iterations=result["iterations"], work=result["work"], timing=result["timing"],
                  passed=abs(ev[0] - mid) <= ev_tolerance and nc <= nash_tolerance)
    if case in POLICY_CASES:
        assert result["iterations"] == POLICY_ITERATIONS
        error, checked = check_probe_frequencies(game, expected, actual)
        report.update(max_error_pp=100 * error, action_probabilities_checked=checked)
    print(json.dumps(report, allow_nan=False))
    return report["passed"]


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("cli", type=Path)
    parser.add_argument("--case", choices=CASES, required=True)
    parser.add_argument("--algorithm", choices=("cfr", "cfr_plus", "dcfr"), default="cfr_plus")
    args = parser.parse_args()
    sys.exit(0 if bench(args.cli.resolve(), args.case, args.algorithm) else 1)
