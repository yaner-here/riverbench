"""Exercise public river tree reuse and NashConv targets under binding work limits."""
import json
import re
import subprocess
import sys
from pathlib import Path

from public_bench import audit_three_player_profile, check_close

EXAMPLES = Path(__file__).resolve().parents[1] / "examples"
CLI = Path(sys.argv[1]).resolve()


def model(name, nodes=None, work=None):
    original = (EXAMPLES / name).read_text()

    def replace(match):
        fields = match.group().split()
        if nodes is not None:
            fields[3] = str(nodes)
        if work is not None:
            fields[4] = str(work)
        return " ".join(fields)
    return re.sub(r"^limits .+$", replace, original, flags=re.MULTILINE)


def solve(text, iterations, target=None, error=None, algorithm="cfr_plus"):
    args = [str(CLI), "solve", "-", "--iterations", str(iterations), "--algorithm", algorithm]
    if target is not None:
        args.extend(["--target-nash-conv", str(target)])
    run = subprocess.run(args, input=text, capture_output=True, text=True, timeout=90)
    result = json.loads(run.stdout or run.stderr)
    if error:
        assert run.returncode and result["code"] == error, result
        return
    assert run.returncode == 0, result
    if target is not None:
        assert result["target_met"] and 0 <= result["nash_conv"] <= target, result["nash_conv"]
    return result


def independent_decisions():
    # One opponent always calls a bet and has no bet after a check. With AA,
    # betting wins 15 net; with QQ, checking loses 5. In ICM, compute prize
    # equity from ordered first/second finish probabilities before averaging.
    locked = model("benchmarks/public/wizard-polar.gto") + "\nip_bets 3\nlock 1 0:raise_to:10 * call=1\n"
    def prize(stack):
        total = sum(stack)
        return 50*stack[0]/total + sum(25*x/total*stack[0]/(total-x) for x in stack[1:])
    expected_prize = (prize((30,0,25)) + prize((10,20,25))) / 2 - prize((15,15,25))
    tournament = locked.replace("utility chip_ev", "utility icm\nprizes 50 25\noff_table 25")
    for algorithm in ("cfr", "cfr_plus", "dcfr"):
        for text, value in ((locked, 5), (tournament, expected_prize)):
            result = solve(text, 1, algorithm=algorithm)
            check_close("single-decision EV", result["expected_utility_by_seat"][0], value, 1e-12)
            check_close("single-decision BR", result["best_response_utility_by_seat"][0], value, 1e-12)
            check_close("single-decision NashConv", result["nash_conv"], 0, 1e-12)
            bets = {r["hand"][0][0]: next(a["probability"] for a in r["actions"] if a["kind"]=="raise_to")
                    for r in result["strategy"] if not r["history"]}
            assert bets == {"A":1, "Q":0}
    # Against a folding opponent AA's check and bet are worth exactly 5.
    tie = solve(locked.replace("call=1", "fold=1"), 1)
    aa = next(r for r in tie["strategy"] if not r["history"] and r["hand"][0][0] == "A")
    assert all(0 <= a["probability"] <= 1 for a in aa["actions"])
    check_close("indifferent action mass", sum(a["probability"] for a in aa["actions"]), 1, 1e-12)
    for a in aa["actions"]:
        check_close("indifferent action EV", a["conditional_ev"], 5, 1e-12)

    # The same player must respond again after the locked raise. Valuing that
    # response at its initial uniform mix makes a bet look tied with a check;
    # optimal play wins 40. This catches applying the one-decision shortcut
    # to an ancestor of another free decision.
    tree = model("basics/strategy/river-lp-blockers.gto")
    tree = tree[:tree.index("seat 90")] + """seat 90 10 0 0 0 -1 1
hand 1 As Ah
seat 90 10 0 0 0 -1 1
hand 1 Ks Kh
raises 3 2
oop_bets 3 10
ip_bets 3
ip_raises 3 30
lock 1 0:raise_to:10 * raise_to:30=1
"""
    nested = solve(tree, 256)
    check_close("sequential raise-and-call value", nested["expected_utility_by_seat"][0], 40, .01)
    check_close("sequential best response", nested["best_response_utility_by_seat"][0], 40, 1e-12)


def main():
    independent_decisions()
    # The 969 compatible deals have the same river legal-action tree. Under
    # this node limit, compare to the published 75%-pot GTO Mentor chip EV.
    mentor = solve(model("benchmarks/public/mentor-river.gto", nodes=300), 2000)
    assert mentor["joint_hands"] == 969 and 0 <= mentor["nash_conv"] <= 0.03
    check_close("Mentor IP gross EV", mentor["expected_utility_by_seat"][1] + 10, 11.15, 0.015)

    # Budget equals a measured fixed-round solve including its one reporting
    # pass. The extended maximum must still allow that same quality, even if
    # there is room for only a single evaluation at the end.
    kuhn = "benchmarks/public/kuhn-three.gto"
    minimum = solve(model(kuhn, nodes=100), 1)["work"]
    solve(model(kuhn, nodes=100, work=minimum), 1)
    solve(model(kuhn, nodes=100, work=1), 1, error="budget_exceeded")
    reference = solve(model(kuhn, nodes=100), 20)
    budget = reference["work"]
    reached = solve(model(kuhn, nodes=100, work=budget), 10000, reference["nash_conv"] + 1e-10)
    assert reached["stop_reason"] == "target_reached" and reached["work"] <= budget
    assert reached["joint_hands"] == 24
    audit_three_player_profile(reached)

    # Six seats, private blockers and public turn/river chance. This cap
    # accommodates certification but is far below the optional iteration cap.
    turn = solve(model("replays/range-lines/six-handed-squeeze-overcall.spot.gto", work=170000), 10000, 2)
    assert turn["stop_reason"] == "target_reached" and turn["work"] <= 170000
    check_close("six-seat turn chip conservation", sum(turn["expected_utility_by_seat"]), 0, 1e-9)

    # Exact checkdown: an explicit target may finish early. Without a target
    # the caller requested every iteration, so a partial result is an error.
    exact = "replays/preflop-equity/6p-weighted-3bet.spot.gto"
    option = "\ncheckdown_exact 1\n"
    fixed = solve(model(exact) + option, 12)
    capped = model(exact, work=fixed["work"]) + option
    solved = solve(capped, 10000, fixed["nash_conv"] + 1e-10)
    assert solved["checkdown_exact"] and solved["work"] <= fixed["work"]
    assert solved["stop_reason"] == "target_reached" and solved["strategy"]
    solve(capped, 10000, error="budget_exceeded")
    print("PASS shared river tree versus published chip EV, independent three-seat BR, "
          "six-seat turn target and exact-checkdown budget contracts")


if __name__ == "__main__":
    main()
