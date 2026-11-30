"""Compare a preflop decision's per-combo frequencies to an independent LP."""
import argparse
from fractions import Fraction
import gzip
import hashlib
import json
from pathlib import Path
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[2]
sys.path[:0] = [str(ROOT / "math-oracles"), str(ROOT / "tests/cli")]
from sequence_oracle import Game, minimax
from sequence_policy import exported_policy
from blackbox import near, vector

MODEL = ROOT / "tests/examples/preflop/btn-bb-three-action-mix.spot.gto"
ANSWER = ROOT / "math-oracles/certificates/btn-bb-three-action-mix.json.gz"
ITERATIONS = {"cfr": 8192, "cfr_plus": 4096, "dcfr": 24576}
FREQUENCY_TOLERANCE = .01
NASH_TOLERANCE = .02


def input_hash():
    return hashlib.sha256(MODEL.read_bytes().replace(b"\r\n", b"\n")).hexdigest()


def refresh(game):
    import scipy

    policy, bounds = minimax(game, bound_root=True)
    ev, br = game.eval(policy)
    assert sum(br) - sum(ev) == 0
    root = game.m["actor"]
    target = policy[root, "", "4c4d"]
    assert len(target) == 3 and min(target) > 0
    rows = [
        dict(seat=seat, history=info["history"], hand=info["hand"],
             actions=dict(zip(info["actions"], map(str, policy[seat, info["history"], info["hand"]]))))
        for seat, infos in game.order.items() for info in infos
    ]
    record = dict(
        input_sha256=input_hash(), solver="SciPy HiGHS sequence-form linear programming",
        scipy_version=scipy.__version__, ev=list(map(str, ev)), strategy=rows,
        root_bounds={info["hand"]: {action: bounds[info["hand"], action] for action in info["actions"]}
                     for info in game.order[root] if not info["history"]})
    payload = json.dumps(record, separators=(",", ":"), allow_nan=False).encode("utf-8")
    ANSWER.write_bytes(gzip.compress(payload, mtime=0))


def check(cli, game, algorithm):
    with gzip.open(ANSWER, "rt", encoding="utf-8") as stream:
        answer = json.load(stream)
    assert answer["input_sha256"] == input_hash()
    by_node = {(r["seat"], r["history"], r["hand"]): r["actions"] for r in answer["strategy"]}
    assert len(by_node) == len(answer["strategy"])
    reference = {}
    for seat, infos in game.order.items():
        for info in infos:
            key = seat, info["history"], info["hand"]
            actions = by_node.pop(key)
            assert actions.keys() == set(info["actions"])
            reference[key] = [Fraction(actions[a]) for a in info["actions"]]
    assert not by_node
    ev, br = game.eval(reference)
    assert ev == br == list(map(Fraction, answer["ev"]))

    rounds = ITERATIONS[algorithm]
    result = json.loads(subprocess.check_output(
        [cli, "solve", MODEL, "--algorithm", algorithm, "--iterations", str(rounds), "--timing"],
        timeout=160))
    assert result["iterations"] == rounds and result["algorithm"] == algorithm
    assert result["joint_hands"] == game.worlds
    actual = exported_policy(game, result["strategy"])
    actual_ev, actual_br = game.eval(actual, exact=False)
    gap = sum(actual_br) - sum(actual_ev)
    near(result["nash_conv"], gap)
    vector(result["expected_utility_by_seat"], actual_ev)
    vector(result["best_response_utility_by_seat"], actual_br)
    assert 0 <= gap <= NASH_TOLERANCE, gap

    root = game.m["actor"]
    rows = {}
    max_error = 0.0
    for info in game.order[root]:
        if info["history"]:
            continue
        hand = info["hand"]
        key = root, "", hand
        assert set(info["actions"]) == {"fold", "call", "raise_to:22"}
        rows[hand] = {}
        for action, want, got in zip(info["actions"], reference[key], actual[key]):
            lower, upper = answer["root_bounds"][hand][action]
            assert 0 <= upper - lower <= 1e-6 and lower - 1e-8 <= want <= upper + 1e-8
            error = abs(float(got - want))
            assert error <= FREQUENCY_TOLERANCE, (algorithm, hand, action, float(want), float(got), error)
            max_error = max(max_error, error)
            rows[hand][action] = {"reference": float(want), "actual": float(got)}
    print(json.dumps(dict(algorithm=algorithm, iterations=rounds, seat=root, root=rows,
                          max_error_pp=100 * max_error, nash_conv=gap, timing=result["timing"])))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("cli", nargs="?", type=Path)
    parser.add_argument("--algorithm", choices=ITERATIONS, default="cfr_plus")
    parser.add_argument("--refresh", action="store_true", help="recompute the independent SciPy certificate")
    args = parser.parse_args()
    game = Game(MODEL)
    if args.refresh:
        refresh(game)
    elif args.cli:
        check(args.cli.resolve(), game, args.algorithm)
    else:
        parser.error("a solver executable is required")
