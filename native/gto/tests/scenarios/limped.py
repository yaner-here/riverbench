"""Round 21. Independently audit the four live players in an unraised six-handed cash pot."""
import argparse
import json
from pathlib import Path
import subprocess
import sys

from three_way_turn import run, solve_budget
from sequence_oracle import Game
from sequence_policy import exported_policy

ITERATIONS = 4000
MAX_WORK = 4_000_000_000
BOARD = ("Js", "7d", "3d", "8c")
RIVERS = ("9d", "Jc", "2s")
STACKS = (12, 18, 30, 42, 35, 36)
COMMITTED = (6, 6, 6, 2, 2, 6)
LIVE = (0, 1, 2, 5)
HANDS = (("2 Qd Td", "3 Jh 8h"), ("2 7c 7s", "3 Ad 5d"),
         ("3 Jc Qs", "2 6d 5d"), ("1 4h 2c",), ("1 Kh Ac",),
         ("2 9d Td", "3 8s 7h"))
HISTORY = """posts 5 0 1 1 2
play 2 call
play 3 call
play 4 call
play 5 call
play 0 call
play 1 check
deal Js 7d 3d
play 0 check
play 1 check
play 2 raise_to 4
play 3 fold
play 4 fold
play 5 call
play 0 call
play 1 call
deal 8c""".splitlines()

MODEL_DIR = Path(__file__).resolve().parents[2] / "examples/benchmarks/original20" / "turn"


def encode(at_turn):
    paid = COMMITTED if at_turn else (1, 2, 0, 0, 0, 0)
    state = "0 0 0 2 0 2 0 1 1" if at_turn else "2 0 2 2 0 2 0 1 1"
    lines = ["river-gto-v1", "mode custom 0 2", "variant nlhe", "utility chip_ev",
             f"limits {ITERATIONS} 1 1000000 {MAX_WORK} 128 50000", "state " + state,
             "board 4 " + " ".join(BOARD) if at_turn else "board 0",
             "deck 7 " + " ".join(BOARD + RIVERS), "seats 6"]
    for seat, (stack, amount, hands) in enumerate(zip(STACKS, paid, HANDS)):
        folded = int(at_turn and seat not in LIVE)
        street = 0 if at_turn else amount
        lines.append(f"seat {stack - amount} {amount} {street} 0 {folded} -1 {len(hands)}")
        lines.extend("hand " + hand for hand in hands)
    # Preflop raises are legal in this menu. All six players chose to limp or check.
    lines += ["raises 0 2", "sizes 0 6 14", "raises 1 2", "bets 1 4", "sizes 1 12",
              "raises 2 2", "bets 2 6", "sizes 2 12", "raises 3 1", "bets 3 6"]
    if not at_turn:
        lines.extend(HISTORY)
    return "\n".join(lines) + "\n"


def benchmark(cli, algorithm="cfr_plus", iterations=ITERATIONS, timing=False, target=None, expect_work_stop=False, max_work=MAX_WORK):
    replay = encode(False)
    spot = encode(True)
    oracle_path = MODEL_DIR / "21.spot.gto"
    assert (MODEL_DIR / "21.replay.gto").read_text() == replay and oracle_path.read_text() == spot
    state = run(cli, "replay", replay)
    assert (state["actor"], state["pot"], state["board"]) == (0, 28, list(BOARD))
    assert state["current_bet"] == state["raises_this_street"] == 0 and state["last_full_raise"] == 2
    for i, s in enumerate(state["seats"]):
        assert (s["committed"], s["behind"], s["folded"]) == (COMMITTED[i], STACKS[i]-COMMITTED[i], i not in LIVE)
        assert s["street_committed"] == 0 and s["last_acted_price"] is None

    solved = solve_budget(cli, spot, algorithm, iterations, max_work, target, timing,
                          max(240, 240 * iterations / ITERATIONS), expect_work_stop)
    oracle = Game(oracle_path)
    assert tuple(oracle.players) == LIVE and oracle.worlds == solved["joint_hands"] == 9
    assert oracle.chances == 18
    policy = exported_policy(oracle, solved["strategy"])
    turn_infos = [sum("/deal:" not in i["history"] and len(i["actions"]) > 1
                      for i in oracle.info[seat].values()) for seat in range(6)]
    river_infos = [sum("/deal:" in i["history"] and len(i["actions"]) > 1
                       for i in oracle.info[seat].values()) for seat in range(6)]
    assert all(turn_infos[i] > 0 and river_infos[i] > 0 for i in LIVE)
    assert any(i["actions"] == ["fold", "call", "raise_to:12"] for seat in LIVE
               for i in oracle.info[seat].values() if "/deal:" not in i["history"])

    ev, best = oracle.eval(policy)
    gains = [float(b-v) for b, v in zip(best, ev)]
    nc = sum(gains)
    ev, best = list(map(float, ev)), list(map(float, best))
    actual, response = solved["expected_utility_by_seat"], solved["best_response_utility_by_seat"]
    assert len(actual) == len(response) == 6
    error = max(abs(a-b) for a, b in zip(actual, ev))
    br_error = max(abs(a-b) for a, b in zip(response, best))
    nash_error = abs(solved["nash_conv"] - nc)
    audit_tol = 1e-8
    nash_tol = 0.001 * state["pot"]
    root_values = oracle.root_action_values(policy)
    root_strategy = {}
    root_ev_error = 0.0
    for row in solved["strategy"]:
        if row["history"]:
            continue
        hand = "".join(row["hand"])
        actions = {}
        for action in row["actions"]:
            label = f"raise_to:{action['to']}" if action["kind"] == "raise_to" else action["kind"]
            oracle_ev = float(root_values[hand][label])
            root_ev_error = max(root_ev_error, abs(oracle_ev - action["conditional_ev"]))
            actions[label] = dict(probability=action["probability"], conditional_ev=action["conditional_ev"],
                                  independent_conditional_ev=oracle_ev)
        root_strategy[hand] = actions
    assert len(root_strategy) == 2
    report = dict(round=21, scenario="Six-way limped pot, flop lead and three calls, four live on the turn",
                players=6, street="turn", format="cash", unit="chips", seat=0, starting_stacks=STACKS,
                committed=COMMITTED, folded=[3, 4], live_seats=list(LIVE), pot=state["pot"], history=HISTORY,
                board=BOARD, deck=BOARD+RIVERS, ranges=HANDS, legal_deals=oracle.worlds,
                board_deal_pairs=oracle.chances, turn_decision_info_sets=turn_infos, river_decision_info_sets=river_infos,
                reference_kind="independent sequence-form evaluation of the returned policy and every unilateral best response",
                expected_ev=ev[0], actual_ev=actual[0], ev_error=error, ev_tolerance=audit_tol,
                expected_ev_by_seat=ev, actual_ev_by_seat=actual, max_profile_ev_error=error,
                reference_best_response_by_seat=best, actual_best_response_by_seat=response,
                max_best_response_error=br_error, gains_by_seat=gains, nash_conv=nc,
                reported_nash_conv=solved["nash_conv"], nash_recalculation_error=nash_error,
                independent_gain=nc, nash_tolerance=nash_tol, audit_tolerance=audit_tol,
                algorithm=algorithm, iterations=solved["iterations"], requested_iterations=iterations,
                work=solved["work"], max_work=max_work, cfr_update=solved.get("cfr_update"),
                target_nash_conv=target, target_met=solved["target_met"], stop_reason=solved["stop_reason"], frequencies=[],
                root_strategy=root_strategy, max_conditional_ev_error=root_ev_error,
                conditional_ev_tolerance=audit_tol,
                restriction="conditional weighted ranges, two compatible nonblocking fixed mucks, three candidate rivers after card removal, turn bet 6 and raise to 12, river bet 6, no rake",
                passed=max(error, br_error, nash_error, root_ev_error) <= audit_tol and nc <= nash_tol)
    if target is not None:
        report["passed"] = report["passed"] and solved["target_met"] and nc <= target
    if timing:
        report["timing"] = solved["timing"]
    return report


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("cli", type=Path)
    parser.add_argument("--case", type=int, choices=[21], required=True)
    parser.add_argument("--algorithm", choices=("cfr", "cfr_plus", "dcfr"), default="cfr_plus")
    parser.add_argument("--iterations", type=int, default=ITERATIONS)
    parser.add_argument("--max-work", type=int, default=MAX_WORK, help="upper bound on solver work units")
    parser.add_argument("--expect-work-stop", action="store_true", help="require the work budget to bind")
    parser.add_argument("--target-nash-conv", type=float)
    parser.add_argument("--timing", action="store_true", help="include solver wall and process CPU time")
    parser.add_argument("--json", action="store_true")
    args = parser.parse_args()
    if args.iterations < 1:
        parser.error("--iterations must be positive")
    if args.max_work < 1:
        parser.error("--max-work must be positive")
    try:
        result = benchmark(args.cli.resolve(), args.algorithm, args.iterations, args.timing, args.target_nash_conv, args.expect_work_stop, args.max_work)
    except (AssertionError, KeyError, RuntimeError, ValueError, OSError, subprocess.SubprocessError) as exc:
        if not args.json:
            raise
        result = dict(round=21, algorithm=args.algorithm, iterations=args.iterations,
                      passed=False, error=f"{type(exc).__name__}: {exc}")
    print(json.dumps(result, allow_nan=False, indent=None if args.json else 2))
    sys.exit(0 if result["passed"] else 1)
