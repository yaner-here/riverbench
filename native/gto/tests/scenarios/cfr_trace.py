"""Trace simultaneous vanilla CFR with uniform iteration weights against the historical synchronous diagnostic.

Reads only chance-weighted terminal sequence payoffs from the independent game
builder. All players choose strategies from the previous regrets before any
regret update. The average is the simple sum of the players' realization plans.
"""
import argparse
from decimal import Decimal, getcontext, localcontext
from fractions import Fraction
import json
from pathlib import Path
import subprocess
import sys

from original_fixtures import fixture_path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "math-oracles"))
from sequence_oracle import Game
from sequence_policy import exported_policy


class SequenceCfr:
    def __init__(self, game):
        self.game = game
        self.roundoff = Decimal(1).scaleb(8 - getcontext().prec)
        self.regrets = {p: [Decimal(0)] * game.count[p] for p in game.players}
        self.sums = {p: [Decimal(0)] * game.count[p] for p in game.players}
        self.total_gradient = {p: [Decimal(0)] * game.count[p] for p in game.players}
        self.total_ev = [Decimal(0)] * game.n
        self.payoffs = [(ids, [Decimal(v.numerator) / Decimal(v.denominator) for v in row])
                        for ids, row in game.terms.items()]

    def step(self):
        game = self.game
        policy = {}
        reach = {}
        for p in game.players:
            x = [Decimal(1)] * game.count[p]
            for info in game.order[p]:
                seq = info["seq"]
                positive = [max(Decimal(0), self.regrets[p][s]) for s in seq]
                total = sum(positive)
                probs = [r / total for r in positive] if total else [Decimal(1) / len(seq)] * len(seq)
                policy[p, seq[0]] = probs
                for s, prob in zip(seq, probs):
                    x[s] = x[info["parent"]] * prob
                    self.sums[p][s] += x[s]
            reach[p] = x

        # Differentiate each player's sequence utility with respect to their
        # own realization weights. The gradient includes only opponent reach.
        g = {p: [Decimal(0)] * game.count[p] for p in game.players}
        for ids, payoffs in self.payoffs:
            weights = [reach[p][s] for p, s in zip(game.players, ids)]
            for i, p in enumerate(game.players):
                payoff = payoffs[p]
                for j, w in enumerate(weights):
                    if j != i:
                        payoff *= w
                g[p][ids[i]] += payoff
            joint_weight = Decimal(1)
            for w in weights:
                joint_weight *= w
            for i, payoff in enumerate(payoffs):
                self.total_ev[i] += joint_weight * payoff

        for p in game.players:
            for seq, derivative in enumerate(g[p]):
                self.total_gradient[p][seq] += derivative

        # Bellman backup using this iteration's frozen continuation policy.
        for p in game.players:
            for info in reversed(game.order[p]):
                seq = info["seq"]
                continuation = sum(prob * g[p][s] for s, prob in zip(seq, policy[p, seq[0]]))
                for s in seq:
                    r = self.regrets[p][s] + (g[p][s] - continuation)
                    # Reserve eight guard digits to suppress subtraction noise
                    # at numerical ties in this chip-scale experiment.
                    self.regrets[p][s] = Decimal(0) if abs(r) < self.roundoff else r
                g[p][info["parent"]] += continuation

    def empirical_joint(self, iterations):
        # Opponents share the same randomly selected training iteration. The
        # deviator chooses one contingent plan independently of that iteration.
        # Keeping the raw gradient avoids crediting a different deviation at
        # each time step. Negative external regret is possible against an
        # opponent whose strategy changed over time.
        br = self.total_ev.copy()
        local_bound = [Decimal(0)] * self.game.n
        for p in self.game.players:
            g = self.total_gradient[p].copy()
            for info in reversed(self.game.order[p]):
                g[info["parent"]] += max(g[s] for s in info["seq"])
                local_bound[p] += max(Decimal(0), max(self.regrets[p][s] for s in info["seq"]))
            br[p] = g[0]
        return dict(empirical_joint_ev=[float(v / iterations) for v in self.total_ev],
                    joint_br=[float(v / iterations) for v in br],
                    local_positive_regret_bound=[float(v / iterations) for v in local_bound],
                    signed_external_regret=[float((b - v) / iterations) for b, v in zip(br, self.total_ev)])

    def average(self):
        result = {}
        for p in self.game.players:
            for info in self.game.order[p]:
                values = [Fraction(self.sums[p][s]) for s in info["seq"]]
                total = sum(values)
                assert total > 0  # The first uniform iterate reaches every own sequence.
                result[p, info["history"], info["hand"]] = [x / total for x in values]
        return result


def compare(native_point, game, model, tolerance):
    iteration = native_point["iterations"]
    native = exported_policy(game, native_point["strategy"])
    expected = model.average()
    assert set(expected) == set(native)
    worst_error = -1.
    worst_key = None
    differing = 0
    for key, probs in expected.items():
        err = max(float(abs(x - y)) for x, y in zip(probs, native[key]))
        if err > tolerance:
            differing += 1
        if err > worst_error:
            worst_error, worst_key = err, key
    ev, best = game.eval(expected)
    nc = float(sum(best) - sum(ev))
    assert len(ev) == len(native_point["independent_product_ev"]) == game.n
    assert len(best) == len(native_point["independent_product_br"]) == game.n
    errors = [max(abs(float(v) - y) for v, y in zip(ev, native_point["independent_product_ev"])),
              max(abs(float(v) - y) for v, y in zip(best, native_point["independent_product_br"])),
              abs(nc - native_point["independent_product_nash_conv"])]
    # Also audit the strategy actually emitted by the native run, even if its
    # finite-precision training trajectory has diverged from this trajectory.
    native_ev, native_br = game.eval(native)
    native_audit = max(
        max(abs(float(v) - y) for v, y in zip(native_ev, native_point["independent_product_ev"])),
        max(abs(float(v) - y) for v, y in zip(native_br, native_point["independent_product_br"])),
        abs(float(sum(native_br) - sum(native_ev)) - native_point["independent_product_nash_conv"]))
    return dict(iterations=iteration, infosets=len(expected), max_policy_error=worst_error,
                native_profile_audit_error=native_audit,
                worst_infoset=list(worst_key), differing_infosets=differing,
                max_ev_error=errors[0], max_best_response_error=errors[1], nash_conv_error=errors[2],
                independent_average_ev=list(map(float, ev)), independent_average_br=list(map(float, best)),
                expected_nash_conv=nc, native_nash_conv=native_point["independent_product_nash_conv"],
                **model.empirical_joint(iteration),
                passed=max(worst_error, native_audit, *errors) <= tolerance)


def audit_dynamics(expected, native, tolerance):
    # The independent gradient maximizes payoffs against the opponents'
    # empirical joint distribution. Native code uses cumulative local regrets.
    fields = (("joint_ev", "empirical_joint_ev"),
              ("empirical_fixed_br", "joint_br"),
              ("signed_external_regret", "signed_external_regret"),
              ("local_positive_regret_bound", "local_positive_regret_bound"),
              ("independent_product_ev", "independent_average_ev"),
              ("independent_product_br", "independent_average_br"))
    errors = {}
    for native_name, reference_name in fields:
        actual = native[native_name]
        reference = expected[reference_name]
        assert len(actual) == len(reference)
        errors[native_name] = max(abs(x - y) for x, y in zip(actual, reference))
    errors["independent_product_nash_conv"] = abs(native["independent_product_nash_conv"]
                                                  - expected["expected_nash_conv"])
    expected["dynamics_errors"] = errors
    expected["passed"] &= max(errors.values()) <= tolerance


def trace(dynamics, number, checkpoints, tolerance, precision=50):
    path = fixture_path(number, "spot")
    game = Game(path)
    records = []
    with localcontext() as ctx:
        ctx.prec = precision
        model = SequenceCfr(game)
        for i in range(1, max(checkpoints) + 1):
            model.step()
            if i in checkpoints:
                raw = subprocess.check_output([dynamics, path, str(i), "--dump-at", str(i)], text=True)
                native = json.loads(raw)
                assert native["iterations"] == i
                point = compare(native, game, model, tolerance)
                audit_dynamics(point, native, tolerance)
                records.append(point)
    return dict(round=number, diagnostic="historical_simultaneous_cfr", tolerance=tolerance, decimal_precision=precision,
                comparisons=records, passed=all(r["passed"] for r in records))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("dynamics", type=Path, help="historical river-cfr-dynamics executable")
    parser.add_argument("--case", type=int, choices=(12, 21), required=True)
    parser.add_argument("--checkpoints", type=int, nargs="+", default=[1, 2, 4, 16, 64])
    parser.add_argument("--tolerance", type=float, default=1e-8)
    parser.add_argument("--precision", type=int, default=50, help="decimal digits in the independent training trace")
    parser.add_argument("--json", action="store_true")
    args = parser.parse_args()
    if min(args.checkpoints) < 1 or args.tolerance <= 0:
        parser.error("checkpoints and tolerance must be positive")
    if args.precision < 24:
        parser.error("at least 24 decimal digits are required")
    result = trace(args.dynamics.resolve(), args.case, set(args.checkpoints), args.tolerance, args.precision)
    print(json.dumps(result, allow_nan=False, indent=None if args.json else 2))
    sys.exit(0 if result["passed"] else 1)
