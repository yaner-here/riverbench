"""Verify the six-seat squeeze against exhaustive, independent 52-card enumeration.

Run python3 tests/cli/complex_preflop.py build/river-gto; only a C++23 compiler
and standard Python are required. Fixed hole cards include known folded cards.
"""
import json
import os
from pathlib import Path
import shlex
import subprocess
import sys
import tempfile

from blackbox import near

ROOT = Path(__file__).resolve().parents[2]
FIXTURE = ROOT / "tests/examples/preflop/six-max-squeeze.spot.gto"
CLI = Path(sys.argv[1]).resolve()


def run(command, source):
    result = subprocess.run([CLI, command, "-"], input=source, text=True,
                            capture_output=True, check=True)
    return json.loads(result.stdout)


def replay_input(source):
    lines = []
    seat = 0
    for line in source.splitlines():
        fields = line.split()
        if fields[:1] == ["seat"]:
            blind = [6, 12, 0, 0, 0, 0][seat]
            lines.append(f"seat {360-blind} {blind} {blind} 0 0 -1 {fields[-1]}")
            seat += 1
        elif fields[:1] == ["state"]:
            lines.append("state 2 0 12 12 0 12 0 1 1")
        else:
            lines.append(line)
    lines.extend(["sizes 0 30 120", "posts 5 0 1 6 12",
                  "play 2 call", "play 3 call", "play 4 raise_to 30",
                  "play 5 call", "play 0 raise_to 120", "play 1 fold",
                  "play 2 fold", "play 3 fold", "play 4 call"])
    return "\n".join(lines) + "\n"


def root_actions(result):
    return {frozenset(row["hand"]): {a["kind"]: a for a in row["actions"]}
            for row in result["strategy"] if not row["history"]}


def compile_reference():
    with tempfile.TemporaryDirectory() as tmp:
        exe = Path(tmp) / "oracle"
        subprocess.run([*shlex.split(os.environ.get("CXX","c++")), "-std=c++23", "-O2",
                        str(ROOT / "tests/native/complex_preflop_oracle.cpp"), "-o", exe], check=True)
        return subprocess.check_output([exe], text=True)


def main():
    source = FIXTURE.read_text()
    snapshot = run("replay", replay_input(source))
    assert (snapshot["pot"], snapshot["actor"], snapshot["current_bet"]) == (306, 5, 120)
    assert [seat["committed"] for seat in snapshot["seats"]] == [120, 12, 12, 12, 120, 30]
    assert {action["kind"] for action in snapshot["legal_actions"]} == {"fold", "call"}
    if len(sys.argv) > 2:
        reference = subprocess.check_output([str(Path(sys.argv[2]).resolve())], text=True)
    else:
        reference = compile_reference()
    assert len(reference.splitlines()) == 2
    exact = root_actions(run("solve", source))
    sampled = root_actions(run("solve", source.replace("checkdown_exact 1", "checkdown_samples 128")))
    forced_deck = source.replace("checkdown_exact 1", "deck 5 2c 3d 7h 8s Ks")
    fixed = root_actions(run("solve", forced_deck))
    for line in reference.splitlines():
        second, boards, collected = line.split()
        assert int(boards) == 658008
        hand = frozenset(("Ad", second))
        call_ev = int(collected) / int(boards) - 120
        near(exact[hand]["call"]["conditional_ev"], call_ev, 1e-9)
        fold_ev = -30
        approx = sampled[hand]["call"]["conditional_ev"]
        near(sampled[hand]["fold"]["conditional_ev"], fold_ev)
        better = "call" if call_ev > fold_ev else "fold"
        exact_freq = exact[hand]["call"]["probability"]
        assert 0 <= exact_freq <= 1 and 0 <= sampled[hand]["call"]["probability"] <= 1
        near(exact[hand]["fold"]["conditional_ev"], fold_ev)
        # With no later betting, the known alternative is an exact best response.
        # Allow at most 0.1% of the decision pot in conditional regret.
        policy_ev = exact_freq*call_ev + (1-exact_freq)*fold_ev
        assert max(call_ev, fold_ev) - policy_ev <= 0.306
        assert sampled[hand][better]["probability"] >= 0.99
        # Permits eight equity percentage points in this deterministic 128-sample estimate.
        near(approx, call_ev, 396 * 0.08)
        near(fixed[hand]["call"]["conditional_ev"], -120)
        assert fixed[hand]["fold"]["probability"] >= 0.99
        print(f"Ad {second}: exact call {call_ev/12:+.6f} BB, sampled call {approx/12:+.6f} BB,"
              f" fold -2.5 BB, choose {better}; restricted runout call -10 BB, choose fold")


if __name__ == "__main__":
    main()
