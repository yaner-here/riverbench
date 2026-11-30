"""Audit vanilla CFR on the original, locked-opponent and heads-up versions of cases 12 and 21.

The locked game keeps the original tree. Each non-learning opponent uses its
CFR+ 4000-iteration policy. The two learners' total utility can still vary.
The heads-up control changes eligibility: everyone except seats 0 and 1 has
folded at the turn. Their private cards and committed chips stay in the model.
Subtracting half those dead chips from each learner's utility gives zero sum.
"""
import argparse
import json
from pathlib import Path
from tempfile import TemporaryDirectory

from three_way_turn import ROOT, run
from sequence_oracle import Game, minimax
from sequence_policy import exported_policy

LEARNERS = (0, 1)
AUDIT_TOL = 1e-8


def solve(cli, model, algorithm, iterations):
    result = run(cli, "solve", model, "--algorithm", algorithm, "--iterations", str(iterations),
                 timeout=max(180, iterations * .1))
    assert (result["algorithm"], result["iterations"]) == (algorithm, iterations)
    return result


def frozen_rows(result, frozen):
    return {(row["seat"], row["history"], "".join(sorted(row["hand"]))):
            {(f"raise_to:{a['to']}" if a["kind"] == "raise_to" else a["kind"]): a["probability"]
             for a in row["actions"]} for row in result["strategy"] if row["seat"] in frozen}


def audit(game, result, frozen=()):
    ev, br = game.eval(exported_policy(game, result["strategy"]))
    gains = [float(b - v) for b, v in zip(br, ev)]
    allowed = sum(gains[i] for i in game.players if i not in frozen)
    assert abs(allowed - result["nash_conv"]) <= AUDIT_TOL
    for seat, value in enumerate(ev):
        assert abs(float(value) - result["expected_utility_by_seat"][seat]) <= AUDIT_TOL
        response = value if seat in frozen else br[seat]
        assert abs(float(response) - result["best_response_utility_by_seat"][seat]) <= AUDIT_TOL
    return dict(ev=list(map(float, ev)), unrestricted_gains=gains, constrained_nash_conv=allowed,
                unrestricted_nash_conv=sum(gains), two_seat_gain=sum(gains[i] for i in LEARNERS))


def experiment(cli, number, budgets):
    path = ROOT / "examples/benchmarks/original20" / "turn" / f"{number}.spot.gto"
    original = path.read_text()
    game = Game(path)
    frozen = [p for p in game.players if p not in LEARNERS]
    rows = frozen_rows(solve(cli, original, "cfr_plus", 4000), frozen)
    locked = original
    for (seat, history, hand), actions in rows.items():
        if len(actions) > 1:
            mixture = " ".join(f"{a}={v:.17g}" for a, v in actions.items())
            locked += f"lock {seat} {history or '-'} {hand} {mixture}\n"

    # Change only the folded flag of each other seat. The source replay ends
    # at the original game, so the heads-up snapshot is a counterfactual.
    lines = original.splitlines()
    seat_lines = [i for i, line in enumerate(lines) if line.startswith("seat ")]
    dead = 0
    for i in seat_lines[2:]:
        fields = lines[i].split()
        dead += int(fields[2])
        fields[5] = "1"
        lines[i] = " ".join(fields)
    heads_up = "\n".join(lines) + "\n"
    with TemporaryDirectory() as tmp:
        path = Path(tmp) / "heads-up.gto"
        path.write_text(heads_up)
        heads_up_game = Game(path)
    assert tuple(heads_up_game.players) == LEARNERS
    equilibrium, best = heads_up_game.eval(minimax(heads_up_game))
    assert sum(equilibrium[:2]) == dead and sum(best) - sum(equilibrium) <= AUDIT_TOL

    results = []
    for it in budgets:
        baseline = audit(game, solve(cli, original, "cfr", it))
        result = solve(cli, locked, "cfr", it)
        observed = frozen_rows(result, frozen)
        assert rows.keys() == observed.keys()
        for key, reference in rows.items():
            assert reference.keys() == observed[key].keys()
            assert all(abs(observed[key][a] - v) <= 1e-12 for a, v in reference.items())
        restricted = audit(game, result, frozen)
        hu = audit(heads_up_game, solve(cli, heads_up, "cfr", it))
        assert abs(sum(hu["ev"][:2]) - dead) <= AUDIT_TOL
        hu["zero_sum_seat0_ev"] = hu["ev"][0] - dead / 2
        results.append(dict(iterations=it, original=baseline, locked=restricted, heads_up=hu))
    return dict(case=number, unit="chips", learners=LEARNERS, locked_seats=frozen,
                lock_algorithm="cfr_plus", lock_iterations=4000, heads_up_dead_chips=dead,
                heads_up_zero_sum_seat0_minimax_ev=float(equilibrium[0]) - dead / 2, results=results)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("cli", type=Path)
    parser.add_argument("--case", type=int, choices=(12, 21), help="default: run both cases")
    parser.add_argument("--iterations", type=int, nargs="+", default=[64, 256, 1024, 4000])
    args = parser.parse_args()
    if min(args.iterations) < 1:
        parser.error("--iterations must be positive")
    cases = (args.case,) if args.case else (12, 21)
    print(json.dumps([experiment(args.cli.resolve(), n, args.iterations) for n in cases],
                     indent=2, allow_nan=False))
