"""Compare production CFR with independent signed-regret, uniform-average seat updates."""
import argparse
from decimal import localcontext
import json
from pathlib import Path
import subprocess

from cfr_trace import Game, ROOT, SequenceCfr, exported_policy

ROUNDS = 4
TOLERANCE = 1e-8


def average(game):
    with localcontext() as context:
        context.prec = 50
        model = SequenceCfr(game)
        for _ in range(ROUNDS):
            for seat in game.players:
                # Compute regrets under the current joint profile. Keep only this
                # seat's signed regrets and unweighted average before the next seat acts.
                saved = {i: (model.regrets[i].copy(), model.sums[i].copy())
                         for i in game.players if i != seat}
                model.step()
                for i, (regrets, sums) in saved.items():
                    model.regrets[i], model.sums[i] = regrets, sums
        return model.average()


def solve(cli, path, algorithm, iterations, *options):
    return json.loads(subprocess.check_output([cli, "solve", path, "--algorithm", algorithm,
                      "--iterations", str(iterations), *options], text=True))


def distance(a, b):
    assert a.keys() == b.keys()
    return max(float(abs(x - y)) for k in a for x, y in zip(a[k], b[k]))


def verify_policy(cli, path):
    game = Game(path)
    expected = average(game)
    result = solve(cli, path, "cfr", ROUNDS)
    assert (result["algorithm"], result["cfr_update"], result["iterations"]) == ("cfr", "alternating", ROUNDS)
    native = exported_policy(game, result["strategy"])
    error = distance(expected, native)
    assert error <= TOLERANCE, error
    target = solve(cli, path, "cfr", ROUNDS, "--target-nash-conv", "0")
    assert target["iterations"] == ROUNDS and target["target_met"] is False
    assert target["cfr_update"] == "alternating" and target["strategy"] == result["strategy"]
    plus = solve(cli, path, "cfr_plus", ROUNDS)
    assert distance(expected, exported_policy(game, plus["strategy"])) > TOLERANCE
    return error


def check_budget(cli, path):
    one = solve(cli, path, "cfr", 1, "--max-work", "unlimited", "--target-nash-conv", "none")
    cap = one["work"]
    limited = solve(cli, path, "cfr", 500, "--max-work", str(cap))
    assert limited["work"] == cap and limited["iterations"] == 1
    assert limited["stop_reason"] == "work_budget" and limited["target_met"] is None
    assert limited["strategy"] == one["strategy"]
    for target, reason, met in (("0", "work_budget", False), ("10000", "target_reached", True)):
        checked = solve(cli, path, "cfr", 500, "--max-work", str(cap), "--target-nash-conv", target)
        assert checked["iterations"] == 1 and checked["work"] <= cap
        assert checked["stop_reason"] == reason and checked["target_met"] is met
        assert checked["strategy"] == one["strategy"]
    for target in ([], ["--target-nash-conv", "10000"]):
        failure = subprocess.run([cli, "solve", path, "--algorithm", "cfr", "--iterations", "500",
                                  "--max-work", str(cap-1), *target], capture_output=True, text=True)
        assert failure.returncode != 0 and "budget_exceeded" in failure.stderr, failure.stderr


def verify(cli, number):
    path = ROOT / "examples/benchmarks/original20" / "turn" / f"{number}.spot.gto"
    errors = {str(number): verify_policy(cli, path)}
    if number == 12:
        check_budget(cli, path)
        kuhn = ROOT / "examples/benchmarks/public" / "kuhn.gto"
        errors["heads_up_kuhn"] = verify_policy(cli, kuhn)
        stopped = solve(cli, kuhn, "cfr", 100, "--target-nash-conv", "10")
        assert stopped["target_met"] and stopped["stop_reason"] == "target_reached" and 0 < stopped["iterations"] < 100
        fixed = solve(cli, kuhn, "cfr", stopped["iterations"])
        assert stopped["strategy"] == fixed["strategy"]
        # A discretionary check at round 20 must leave room for the last affordable round.
        fixed = solve(cli, kuhn, "cfr", 21)
        limited = solve(cli, kuhn, "cfr", 100, "--max-work", str(fixed["work"]), "--target-nash-conv", "0")
        assert limited["iterations"] == fixed["iterations"] == 21, (limited["iterations"], limited["work"])
        assert limited["stop_reason"] == "work_budget" and limited["target_met"] is False
        assert limited["work"] <= fixed["work"]
        for field in ("strategy", "expected_utility_by_seat", "best_response_utility_by_seat", "nash_conv"):
            assert limited[field] == fixed[field], field
        # A target stored in a model can be cleared from the command line.
        model = kuhn.read_text() + "\ntarget_nash_conv 10\n"
        cleared = subprocess.check_output([cli, "solve", "-", "--algorithm", "cfr", "--iterations", "100",
                                           "--max-work", "unlimited", "--target-nash-conv", "none"],
                                          input=model, text=True)
        cleared = json.loads(cleared)
        assert cleared["target_nash_conv"] is None and cleared["target_met"] is None
        assert cleared["iterations"] == 100 and cleared["stop_reason"] == "iteration_limit"
        for flag, value in (("--max-work", "0"), ("--iterations", "0"), ("--target-nash-conv", "nan")):
            rejected = subprocess.run([cli, "solve", kuhn, flag, value], capture_output=True, text=True)
            assert rejected.returncode != 0 and "invalid_input" in rejected.stderr
    return dict(case=number, iterations=ROUNDS, max_policy_error=errors)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("cli", type=Path)
    parser.add_argument("--case", type=int, choices=[12, 21], required=True)
    args = parser.parse_args()
    print(json.dumps(verify(args.cli.resolve(), args.case), allow_nan=False))
