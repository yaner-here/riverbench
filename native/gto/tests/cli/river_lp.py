"""Optional independent river oracle. Run: python tests/cli/river_lp.py build/river-gto

Requires NumPy and SciPy. LPs for both seats certify the equilibrium value of
tests/examples/river/river-lp-blockers.spot.gto. Pure plans prescribe an action per private
hand, including OOP's reaction to a raise. Plans cannot observe opposing cards.
"""
import argparse
import itertools
import json
from pathlib import Path
import subprocess
import sys

try:
    import numpy as np
    from scipy.optimize import linprog
except ModuleNotFoundError as exc:
    if exc.name not in ("numpy", "scipy"):
        raise
    print(f"Skipped LP oracle: install {exc.name} for {sys.executable}")
    sys.exit(77)

ROOT = Path(__file__).resolve().parents[2]
FIXTURE = ROOT / "tests/examples/river/river-lp-blockers.spot.gto"
# On 2c 3d 7h 8s 9c the ordinal scores are pair of fours (1), JJ (2),
# QQ (3), AA (4), set of eights (5), nine-high (6) and jack-high straight (7).
OOP = [(("Js", "Tc"), 2, 7), (("Ad", "Ah"), 3, 4),
       (("8d", "8h"), 1, 5), (("4s", "4h"), 4, 1)]
IP = [(("Qs", "Qc"), 3, 3), (("6h", "5d"), 2, 6),
      (("Js", "Jh"), 4, 2), (("As", "Ad"), 1, 4)]
PLANS = np.array(list(itertools.product(range(3), repeat=4)))


def payoff_matrix():
    # OOP plan per hand: check; bet 10/fold to 30; bet 10/call to 30.
    # IP plan per hand: fold; call 10; raise to 30. IP checks behind by rule.
    # Net payoff includes 10 already committed by each player.
    matrix = np.zeros((len(PLANS), len(PLANS)))
    total_weight = 0
    for i, (cards_a, weight_a, rank_a) in enumerate(OOP):
        for j, (cards_b, weight_b, rank_b) in enumerate(IP):
            if set(cards_a).intersection(cards_b):
                continue
            win = (rank_a > rank_b) - (rank_a < rank_b)
            weight = weight_a * weight_b
            local = np.array([[10 * win] * 3,
                              [10, 20 * win, -20],
                              [10, 20 * win, 40 * win]])
            matrix += weight * local[PLANS[:, i, None], PLANS[:, j]]
            total_weight += weight
    assert total_weight == 89
    return matrix / total_weight


def maximin(matrix):
    n, m = matrix.shape
    result = linprog(np.r_[np.zeros(n), -1],
                     A_ub=np.c_[-matrix.T, np.ones(m)], b_ub=np.zeros(m),
                     A_eq=[np.r_[np.ones(n), 0]], b_eq=[1],
                     bounds=[(0, None)] * n + [(None, None)], method="highs")
    if not result.success:
        raise RuntimeError(result.message)
    return result.x[-1]


def profile_distribution(result):
    rows = {(tuple(sorted(r["hand"])), r["history"]):
            {(a["kind"], a["to"]): a["probability"] for a in r["actions"]}
            for r in result["strategy"]}
    for choices in rows.values():
        if not all(0 <= p <= 1 for p in choices.values()):
            raise AssertionError("invalid behavioral policy")
        np.testing.assert_allclose(sum(choices.values()), 1, rtol=0, atol=1e-10)
    profile = []
    bet = "0:raise_to:10"
    for seat, hands in enumerate((OOP, IP)):
        hand_plans = []
        for cards, _, _ in hands:
            key = tuple(sorted(cards))
            if seat == 0:
                root = rows[key, ""]
                facing = rows[key, bet + "/1:raise_to:30"]
                p_bet = root["raise_to", 10]
                hand_plans.append([root["check", 0], p_bet * facing["fold", 0],
                                   p_bet * facing["call", 0]])
            else:
                facing = rows[key, bet]
                hand_plans.append([facing["fold", 0], facing["call", 0],
                                   facing["raise_to", 30]])
        probs = np.prod(np.asarray(hand_plans)[np.arange(4), PLANS], axis=1)
        np.testing.assert_allclose(probs.sum(), 1, equal_nan=False, rtol=0, atol=1e-10)
        profile.append(probs)
    return profile


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("solver", type=Path)
    parser.add_argument("--iterations", type=int, nargs="+", default=[64, 2048])
    args = parser.parse_args()
    matrix = payoff_matrix()
    value = maximin(matrix)
    np.testing.assert_allclose(value, -maximin(-matrix.T), equal_nan=False, rtol=0, atol=1e-9)
    print(f"LP value OOP {value:.9f} chips; 81 × 81 pure plans, 14 legal deals")
    # At 2048 passes budget NashConv at 0.75%, 0.025%, and 0.2% of the
    # 20-chip pot for CFR, CFR+, and DCFR. Compact supports the latter two.
    for algorithm, max_gap in (("cfr", 0.15), ("cfr_plus", 0.005), ("dcfr", 0.04)):
        modes = ("solve",) if algorithm == "cfr" else ("solve", "compact")
        for mode, iterations in itertools.product(modes, args.iterations):
            check(args.solver.resolve(), matrix, value, mode, algorithm, iterations, max_gap)


def check(solver, matrix, value, mode, algorithm, iterations, max_gap):
    raw = subprocess.check_output([str(solver), mode, str(FIXTURE),
                                   "--algorithm", algorithm, "--iterations", str(iterations)],
                                  timeout=90)
    result = json.loads(raw)
    assert result["algorithm"] == algorithm
    assert result["mode"] == ("full_tree" if mode == "solve" else "compact")
    oop, ip = profile_distribution(result)
    oop_vs_ip = matrix @ ip
    ip_vs_oop = oop @ matrix
    ev = oop @ oop_vs_ip
    nash_conv = oop_vs_ip.max() - ip_vs_oop.min()
    np.testing.assert_allclose([ev, -ev], result["expected_utility_by_seat"], equal_nan=False, rtol=0, atol=1e-9)
    np.testing.assert_allclose([oop_vs_ip.max(), -ip_vs_oop.min()],
                               result["best_response_utility_by_seat"], equal_nan=False, rtol=0, atol=1e-9)
    np.testing.assert_allclose(nash_conv, result["nash_conv"], equal_nan=False, rtol=0, atol=1e-9)
    assert abs(ev - value) <= nash_conv + 1e-9
    print(f"{mode}/{algorithm} {iterations:5d} rounds: OOP EV {ev:.9f}, error {ev-value:+.9f}, "
          f"NashConv {nash_conv:.9f} chips; work {result['work']}")
    if iterations == 2048:
        assert nash_conv <= max_gap, (mode, algorithm, iterations, nash_conv, max_gap)


if __name__ == "__main__":
    main()
