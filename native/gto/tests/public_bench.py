#!/usr/bin/env python3
"""Compare the public CLI with published equilibrium values at matched parameters.

Sources and the exact NLHE embedding are documented in examples/benchmarks/public/README.md.
"""
import itertools
import json
import math
from pathlib import Path
import subprocess
import sys

EXAMPLES = Path(__file__).resolve().parents[1] / "examples/benchmarks/public"
PROB_TOLERANCE = 0.012  # absolute probability (1.2 percentage points)


def check_close(label, actual, expected, tolerance):
    if not (math.isfinite(actual) and math.isfinite(expected) and
            math.isclose(actual, expected, rel_tol=0, abs_tol=tolerance)):
        raise AssertionError(f"{label}: got {actual:.8f}, expected {expected:.8f} ±{tolerance}")


def probability(result, history, rank, action):
    rows = [row for row in result["strategy"]
            if row["history"] == history and row["hand"][0][0] == rank]
    if len(rows) != 1:
        raise AssertionError(f"expected one row for {history!r} and {rank}, got {len(rows)}")
    value = next(a["probability"] for a in rows[0]["actions"] if a["kind"] == action)
    if not 0 <= value <= 1:
        raise AssertionError(f"invalid {rank} {action} probability at {history!r}: {value}")
    return value


def check_case(cli, mode, name):
    stdout = subprocess.check_output([str(cli), mode, str(EXAMPLES / (name + ".gto"))],
                                     text=True, timeout=90)
    result = json.loads(stdout)
    if name == "kuhn":
        if result["joint_hands"] != 6:
            raise AssertionError("Kuhn poker must deal six equally probable ordered rank pairs")
        alpha = probability(result, "", "J", "raise_to")
        # Each alpha specifies a different equilibrium. Compare its constrained frequencies.
        targets = [
            ("", "K", "raise_to", 3 * alpha),
            ("", "Q", "check", 1),
            ("0:check/1:raise_to:1", "Q", "call", alpha + 1 / 3),
            ("0:check", "J", "raise_to", 1 / 3),
            ("0:raise_to:1", "Q", "call", 1 / 3),
        ]
        expected_ev, pot = -1 / 18, 2
    else:
        bet, value_weight, bluff_weight = (10, 1, 1) if name == "wizard-polar" else (7, 5, 6)
        pot = 10
        call = pot / (pot + bet)
        bluff = value_weight * bet / (bluff_weight * (pot + bet))
        # The article's river EV includes the old pot. CLI net profit subtracts the 5-chip ante.
        expected_ev = value_weight / (value_weight + bluff_weight) * (pot + call * bet) - pot / 2
        targets = [
            ("", "A", "raise_to", 1),
            ("", "Q", "raise_to", bluff),
            (f"0:raise_to:{bet}", "K", "call", call),
        ]
    errors = []
    for history, rank, action, target in targets:
        actual = probability(result, history, rank, action)
        check_close(f"{name} {history!r} {rank} {action}", actual, target, PROB_TOLERANCE)
        errors.append(abs(actual - target))
    actual_ev = result["expected_utility_by_seat"]
    assert len(actual_ev) == 2
    check_close(name + " first-player EV", actual_ev[0], expected_ev, 0.001 * pot)
    check_close(name + " second-player EV", actual_ev[1], -expected_ev, 0.001 * pot)
    conv = result["nash_conv"] / pot
    if not 0 <= conv <= 0.005:
        raise AssertionError(f"{name}: NashConv/pot = {conv}, expected at most 0.005")
    print(f"PASS {mode:7s} {name:15s} EV={actual_ev[0]:+.7f} "
          f"max frequency residual={100 * max(errors):.4f} pp, NashConv/pot={100 * conv:.4f}%")


def audit_three_player_profile(result):
    # Reconstruct the one-bet Kuhn game directly: three antes of one, at
    # most one additional chip per seat. A pure best response knows only its
    # own rank and the public history, including off-path decisions.
    ranks = "JQKA"
    policy = {}
    menus = [dict() for _ in range(3)]
    for row in result["strategy"]:
        seat, history, rank = row["seat"], row["history"], row["hand"][0][0]
        choices = {a["kind"]: a["probability"] for a in row["actions"]}
        if not all(0 <= x <= 1 for x in choices.values()):
            raise AssertionError("invalid three-player Kuhn action probability")
        check_close("policy mass", sum(choices.values()), 1, 1e-10)
        policy[seat, history, rank] = choices
        menus[seat][history] = tuple(choices)

    def play(deal, target, plan, seat=0, history="", paid=(1,1,1), folded=(), left=3, bet=False):
        if left == 0:
            winner = max((i for i in range(3) if i not in folded), key=lambda i: ranks.index(deal[i]))
            return (sum(paid) if target == winner else 0) - paid[target]
        choices = policy[seat,history,deal[seat]]
        assert set(choices) == ({"fold","call"} if bet else {"check","raise_to"})
        total = 0.
        for action, probability_ in choices.items():
            if plan is not None and seat == target:
                probability_ = int(action == plan[history])
            step = f"{seat}:" + ("raise_to:1" if action == "raise_to" else action)
            updated = list(paid)
            updated[seat] += action in ("raise_to","call")
            child = play(deal, target, plan, (seat+1)%3, history+"/"+step if history else step,
                         updated, folded+(seat,) if action == "fold" else folded,
                         2 if action == "raise_to" else left-1, bet or action=="raise_to")
            total += probability_*child
        return total

    deals = list(itertools.permutations(ranks, 3))
    ev, br = [], []
    for seat, menu in enumerate(menus):
        ev.append(sum(play(deal, seat, None) for deal in deals)/len(deals))
        plans = [dict(zip(menu, actions)) for actions in itertools.product(*menu.values())]
        br.append(sum(max(sum(play(deal, seat, plan) for deal in deals if deal[seat] == rank)
                          for plan in plans) for rank in ranks)/len(deals))
    for field, expected in (("expected_utility_by_seat",ev), ("best_response_utility_by_seat",br)):
        assert len(result[field]) == 3
        for actual, target in zip(result[field], expected):
            check_close(field, actual, target, 1e-9)
    check_close("three-player independent NashConv", result["nash_conv"], sum(br)-sum(ev), 1e-9)


def check_three_player(cli):
    """AAMAS 2013, Table 3. Utilities in this equilibrium family vary with beta."""
    path = EXAMPLES / "kuhn-three.gto"
    result = json.loads(subprocess.check_output([str(cli), "solve", str(path)],
                                                text=True, timeout=90))
    if result["joint_hands"] != 24:
        raise AssertionError("three-player Kuhn requires 24 equally likely ordered deals")
    beta = max(probability(result, "0:check", rank, "raise_to") for rank in ("J", "Q"))
    audit_three_player_profile(result)
    expected = [-(0.5 + beta) / 24, -1 / 48, (1 + beta) / 24]
    # AAMAS derives one equilibrium family. Other low-gain profiles can be
    # valid; report distance to this family without requiring membership.
    residual = max(abs(actual-target) for actual, target in zip(result["expected_utility_by_seat"], expected))
    compatible = beta <= 0.25 + PROB_TOLERANCE and residual <= 0.001
    if not 0 <= result["nash_conv"] <= 0.003:
        raise AssertionError(f"three-player Kuhn NashConv = {result['nash_conv']}")
    print(f"PASS solve   kuhn-three      beta={beta:.6f}, "
          f"published-family residual={residual:.8f} compatible={compatible}, "
          f"EV={[round(e, 7) for e in result['expected_utility_by_seat']]}, "
          f"NashConv={result['nash_conv']:.8f}")


def check_mentor_river(cli):
    """Compare published third-party solver results for a 27-combo vs 39-combo river."""
    template = (EXAMPLES / "mentor-river.gto").read_text()
    for bet, published_ev, published_bet, published_call in (
        (15, 11.15, 0.557, 0.572),
        (60, 13.65, 0.683, 0.249),
    ):
        spot = template.replace("bets 3 15\n", f"bets 3 {bet}\n")
        result = json.loads(subprocess.check_output([str(cli), "compact", "-"],
                                                     input=spot, text=True, timeout=90))
        if result["joint_hands"] != 969:
            raise AssertionError("expected 969 blocker-compatible river deals")
        # Aggregate action probabilities conditional on arriving at the public node.
        def frequency(history, action):
            rows = [row for row in result["strategy"] if row["history"] == history]
            mass = sum(row["reach"] for row in rows)
            return sum(row["reach"] * next(a["probability"] for a in row["actions"]
                                           if a["kind"] == action) for row in rows) / mass

        gross_ev = result["expected_utility_by_seat"][1] + 10
        bet_frequency = frequency("0:check", "raise_to")
        call_frequency = frequency(f"0:check/1:raise_to:{bet}", "call")
        check_close("GTO Mentor IP river EV", gross_ev, published_ev, 0.015)
        check_close("GTO Mentor IP bet", bet_frequency, published_bet, 0.004)
        check_close("GTO Mentor OOP call", call_frequency, published_call, 0.004)
        if not 0 <= result["nash_conv"] <= 0.03:
            raise AssertionError(f"mentor river NashConv = {result['nash_conv']}")
        print(f"PASS compact mentor-river {bet:2d}bb bet: IP EV {gross_ev:.4f}bb, "
              f"IP bet {bet_frequency:.3%}, OOP call {call_frequency:.3%}")


if __name__ == "__main__":
    cli = Path(sys.argv[1] if len(sys.argv) > 1 else EXAMPLES.parents[1] / "build/river-gto").resolve()
    for mode in ("solve", "compact"):
        for case in ("wizard-polar", "wizard-weighted", "kuhn"):
            check_case(cli, mode, case)
    check_three_player(cli)
    check_mentor_river(cli)
