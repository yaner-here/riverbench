"""Round 12: independently price a three-player turn policy and every unilateral best response."""
import argparse
import json
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "math-oracles"))
from sequence_oracle import Game
from sequence_policy import exported_policy

BOARD = "Kh 8s 5h 6c"
RIVERS = "2d 9h As"
HANDS = (("3 Kd Qd", "2 Ah Th"), ("2 8c 8d", "3 7s 7c"), ("2 Ac Ks", "3 Jh 9h"))
HISTORY = """posts 2 0 1 1 2
play 2 call
play 0 raise_to 8
play 1 call
play 2 call
deal Kh 8s 5h
play 0 check
play 1 raise_to 6
play 2 raise_to 16
play 0 call
play 1 call
deal 6c""".splitlines()
ITERATIONS = 4000
MAX_WORK = 2_000_000_000


def encode(at_turn):
    paid = (24, 24, 24) if at_turn else (1, 2, 0)
    state = "0 0 0 2 0 2 0 1 1" if at_turn else "2 0 2 2 0 2 0 1 1"
    lines = ["river-gto-v1", "mode custom 0 2", "variant nlhe", "utility chip_ev",
             f"limits {ITERATIONS} 1 1000000 {MAX_WORK} 128 10000", "state " + state,
             "board 4 " + BOARD if at_turn else "board 0", "deck 7 " + BOARD + " " + RIVERS,
             "seats 3"]
    for amount, rng in zip(paid, HANDS):
        lines.append(f"seat {100 - amount} {amount} {0 if at_turn else amount} 0 0 -1 {len(rng)}")
        lines.extend("hand " + h for h in rng)
    lines += ["raises 0 1", "sizes 0 8", "raises 1 2", "bets 1 6", "sizes 1 16",
              "raises 2 2", "bets 2 12", "sizes 2 30", "raises 3 1", "bets 3 16"]
    if not at_turn:
        lines.extend(HISTORY)
    return "\n".join(lines) + "\n"


def run(cli, command, text, *options, timeout=120):
    result = subprocess.run([cli, command, "-", *options], input=text, text=True, capture_output=True,
                            check=False, timeout=timeout)
    if result.returncode:
        raise RuntimeError(result.stderr)
    return json.loads(result.stdout)


def solve_budget(cli, text, algorithm, iterations, max_work, target, timing, timeout, expect_work_stop=False):
    options = ["--max-work", str(max_work)]
    if timing:
        options.append("--timing")
    if target is not None:
        options.extend(["--target-nash-conv", str(target)])
    result = run(cli, "solve", text, "--algorithm", algorithm, "--iterations", str(iterations),
                 *options, timeout=timeout)
    assert result["algorithm"] == algorithm
    assert 0 < result["iterations"] <= iterations and 0 < result["work"] <= max_work
    assert result["target_nash_conv"] == target
    if algorithm in ("cfr", "dcfr"):
        assert result["cfr_update"] == "alternating"
    if target is None:
        assert result["target_met"] is None
    else:
        assert result["target_met"] is (result["nash_conv"] <= target)
    reason = result["stop_reason"]
    if reason == "iteration_limit":
        assert result["iterations"] == iterations
    elif reason == "work_budget":
        assert result["iterations"] < iterations and result["target_met"] is not True
    else:
        assert reason == "target_reached" and result["target_met"] is True
    if expect_work_stop:
        assert reason == "work_budget" and target is None
        # These fixed trees have identical traversal cost on each untargeted round.
        # Subtraction removes one-time construction and final certification work.
        work = [run(cli, "solve", text, "--algorithm", algorithm, "--iterations", str(n),
                    "--max-work", str(max_work))["work"] for n in (1, 2)]
        assert max_work - result["work"] < work[1] - work[0]
    elif target is None and algorithm != "cfr":
        assert reason == "iteration_limit"
    return result


def benchmark(cli, algorithm="cfr_plus", iterations=ITERATIONS, max_work=MAX_WORK, timing=False, target=None, expect_work_stop=False):
    replay = run(cli, "replay", encode(False))
    assert (replay["actor"], replay["pot"], replay["board"]) == (0, 72, BOARD.split())
    assert replay["current_bet"] == replay["raises_this_street"] == 0
    for seat in replay["seats"]:
        assert (seat["committed"], seat["behind"], seat["street_committed"], seat["folded"]) == (24,76,0,False)
        assert seat["last_acted_price"] is None
    text = encode(True)
    solve_timeout = max(120, 120 * iterations / ITERATIONS)
    solved = solve_budget(cli, text, algorithm, iterations, max_work, target, timing, solve_timeout, expect_work_stop)
    with TemporaryDirectory() as tmp:
        path = Path(tmp) / "turn.gto"
        path.write_text(text)
        oracle = Game(path)
    assert oracle.worlds == solved["joint_hands"] == 8 and oracle.chances == 20
    policy = exported_policy(oracle, solved["strategy"])
    v, br = oracle.eval(policy)
    nc = float(sum(br) - sum(v))
    ev = list(map(float, v))
    best = list(map(float, br))
    actual = solved["expected_utility_by_seat"]
    response = solved["best_response_utility_by_seat"]
    assert len(actual) == len(ev) == len(response) == len(best) == 3
    error = max(abs(x-y) for x,y in zip(actual, ev))
    br_error = max(abs(x-y) for x,y in zip(response, best))
    # The bound is 0.1% of the 72-chip turn pot; it concerns this game only.
    nash_tol = 0.072
    audit_tol = 1e-8
    nash_error = abs(nc - solved["nash_conv"])
    passed = max(error, br_error, nash_error) <= audit_tol and -audit_tol <= nc <= nash_tol
    if target is not None:
        passed = passed and solved["target_met"] and nc <= target
    nontrivial = [sum(len(info["actions"]) > 1 for info in oracle.order[seat]) for seat in range(3)]
    assert min(nontrivial) > 0
    report = dict(round=12, scenario="Three-way limp/raise, flop lead/raise/cold-call, turn donk and river continuation",
                players=3, street="turn", format="cash", unit="chips", seat=0, starting_stacks=[100]*3,
                committed=[24]*3, folded=[], pot=72, history=HISTORY, board=BOARD.split(),
                deck=(BOARD+" "+RIVERS).split(), ranges=HANDS, legal_deals=oracle.worlds,
                board_deal_pairs=oracle.chances, nontrivial_info_sets_by_seat=nontrivial,
                reference_kind="independent sequence-form evaluation of returned profile and unrestricted unilateral best responses",
                expected_ev=ev[0], actual_ev=actual[0], ev_error=error, ev_tolerance=1e-8,
                expected_ev_by_seat=ev, actual_ev_by_seat=actual,
                reference_best_response_by_seat=best, actual_best_response_by_seat=response,
                max_best_response_error=br_error, nash_conv=nc, reported_nash_conv=solved["nash_conv"],
                nash_tolerance=nash_tol, iterations=solved["iterations"], work=solved["work"], max_work=max_work,
                algorithm=algorithm, requested_iterations=iterations, cfr_update=solved.get("cfr_update"),
                target_nash_conv=target, target_met=solved["target_met"], stop_reason=solved["stop_reason"], frequencies=[],
                independent_gain=nc, max_profile_ev_error=error, nash_recalculation_error=nash_error,
                audit_tolerance=audit_tol,
                restriction="weighted turn-conditional ranges; river draws from 2d,9h,As after card removal; turn bet 12/raise to 30; river bet 16 with no raise; no rake",
                passed=passed)
    if timing:
        report["timing"] = solved["timing"]
    return report


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("cli", type=Path)
    parser.add_argument("--case", type=int, choices=[12], required=True)
    parser.add_argument("--algorithm", choices=("cfr","cfr_plus","dcfr"), default="cfr_plus")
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
        result = benchmark(args.cli.resolve(), args.algorithm, args.iterations, args.max_work, args.timing, args.target_nash_conv, args.expect_work_stop)
    except (AssertionError, KeyError, RuntimeError, ValueError, OSError, subprocess.SubprocessError) as exc:
        if not args.json:
            raise
        result = dict(round=12, algorithm=args.algorithm, requested_iterations=args.iterations, max_work=args.max_work,
                      passed=False, error=f"{type(exc).__name__}: {exc}")
    print(json.dumps(result, allow_nan=False, indent=None if args.json else 2))
    sys.exit(0 if result["passed"] else 1)
