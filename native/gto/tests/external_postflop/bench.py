"""Offline EV and best-response checks against frozen external strategies."""
import argparse
import gzip
import hashlib
import json
import math
from fractions import Fraction
from pathlib import Path
import subprocess
import sys

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
sys.path[:0] = [str(ROOT / "math-oracles"), str(HERE.parent / "scenarios")]
from sequence_oracle import Game
from sequence_policy import exported_policy

CASES = ("connected-flop", "two-tone-turn", "asymmetric-river")


def fixture_path(case):
    street = case.rsplit("-", 1)[1]
    return ROOT / "tests/examples" / street / f"{case}.spot.gto"


def hand_key(hand):
    return "".join(sorted((hand[:2], hand[2:])))


def evaluate_reference(game, rows):
    expected = {(s, i["history"], hand_key(i["hand"])): (i["hand"], i["actions"])
                for s, infos in game.order.items() for i in infos}
    probabilities = {}
    for seat, history, hand, actions, weights in rows:
        key = (seat, history, hand_key(hand))
        actual_hand, actual_actions = expected[key]
        assert set(actions) == set(actual_actions) and len(actions) == len(actual_actions)
        assert len(actions) == len(weights)
        assert (seat, history, actual_hand) not in probabilities
        by_action = dict(zip(actions, [Fraction(str(x)) for x in weights]))
        mass = sum(by_action.values())
        assert abs(mass - 1) < 2e-6 and min(by_action.values()) >= 0, key
        probabilities[seat, history, actual_hand] = [by_action[a] / mass for a in actual_actions]
    assert len(probabilities) == len(expected), (len(probabilities), len(expected))
    return game.eval(probabilities, exact=False)


def bench(cli, case):
    model = fixture_path(case)
    with gzip.open(HERE / f"{case}.json.gz", "rt", encoding="utf-8") as saved:
        reference = json.load(saved)
    assert hashlib.sha256(model.read_bytes().replace(b"\r\n", b"\n")).hexdigest() == reference["input_sha256"]
    game = Game(model)
    assert len(game.players) == 2
    pot = sum(seat[1] for seat, _ in game.m["seats"])
    ev_tolerance, nash_tolerance = pot * .001, pot * .002
    ref_ev, ref_br = evaluate_reference(game, reference["strategy"])
    ref_ev = list(map(float, ref_ev))
    ref_br = list(map(float, ref_br))
    ref_nc = sum(ref_br) - sum(ref_ev)
    assert ref_nc <= nash_tolerance / 2
    assert abs(ref_nc - reference["reported_nash_conv"]) <= 2e-5 * pot
    assert all(abs(a - b) <= 2e-5 * pot for a, b in zip(ref_ev, reference["reported_ev"]))
    lower, upper = -ref_br[1], ref_br[0]

    result = json.loads(subprocess.check_output(
        [cli, "solve", model, "--algorithm", "cfr_plus", "--target-nash-conv", str(nash_tolerance),
         "--timing"], timeout=240))
    assert result["joint_hands"] == game.worlds
    ev, br = game.eval(exported_policy(game, result["strategy"]), exact=False)
    ev, br = list(map(float, ev)), list(map(float, br))
    nc = sum(br) - sum(ev)
    assert math.isclose(nc, result["nash_conv"], rel_tol=0, abs_tol=1e-8)
    assert all(abs(a - b) <= 1e-8 for a, b in zip(ev, result["expected_utility_by_seat"]))
    assert all(abs(a - b) <= 1e-8 for a, b in zip(br, result["best_response_utility_by_seat"]))
    mid = (lower + upper) / 2
    report = dict(case=case, joints=game.worlds, ordered_deals=game.chances,
                  infosets=len(reference["strategy"]), external_ev=ref_ev, external_nash_conv=ref_nc,
                  external_oop_interval=[lower, upper], actual_ev=ev, actual_nash_conv=nc,
                  ev_tolerance=ev_tolerance, nash_tolerance=nash_tolerance,
                  iterations=result["iterations"], work=result["work"], timing=result["timing"],
                  passed=abs(ev[0] - mid) <= ev_tolerance and nc <= nash_tolerance)
    print(json.dumps(report, allow_nan=False))
    return report["passed"]


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("cli", type=Path)
    parser.add_argument("--case", choices=CASES, required=True)
    args = parser.parse_args()
    sys.exit(0 if bench(args.cli.resolve(), args.case) else 1)
