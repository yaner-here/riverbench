"""Compare the distributed C++ executable with the independent rational certificates."""
from fractions import Fraction
import json
from pathlib import Path
import subprocess
import sys

HERE = Path(__file__).resolve().parent
PROJECT = HERE.parent

def expected(value):
    return float(Fraction(value))

def check(actual, target, label):
    if not abs(actual - expected(target)) <= 1e-8:
        raise AssertionError(f"{label}: {actual} vs {target}")

def solve_with_locks(cli, source, rows, free_seat=None):
    directives = []
    for row in rows:
        if row["seat"] == free_seat:
            continue
        weights = [
            f"{action}={expected(p):.17g}"
            for action, p in zip(row["actions"], row["probability"])
        ]
        directives.append(" ".join(["lock", str(row["seat"]), row["history"] or "-",
                                     row["hand"], *weights]))
    model = source + "\n" + "\n".join(directives) + "\n"
    run = subprocess.run([str(cli), "solve", "-", "--iterations", "1"],
                         input=model, text=True, capture_output=True)
    if run.returncode:
        raise RuntimeError(run.stderr)
    return json.loads(run.stdout)

def main(cli):
    aggregate = {}
    answers = json.loads((HERE / "answers.json").read_text(encoding="utf-8"))
    by_id = {row["id"]: row for row in answers["cases"]}
    action_count = 0
    for path in sorted((HERE / "certificates").glob("*.json")):
        cert = json.loads(path.read_text(encoding="utf-8"))
        source = (PROJECT / "examples/replays/range-lines" / (path.stem + ".spot.gto")).read_text()
        rows = cert["policy"]
        result = solve_with_locks(cli, source, rows)
        assert len(result["expected_utility_by_seat"]) == len(cert["ev"])
        for seat, ev in enumerate(cert["ev"]):
            check(result["expected_utility_by_seat"][seat], ev, f"{path.stem}, seat {seat} EV")
        exact = by_id[path.stem]["conditional_ev"]
        root_rows = [row for row in result["strategy"] if not row["history"]]
        covered = set()
        for row in root_rows:
            hand = "".join(row["hand"])
            for action in row["actions"]:
                kind = action["kind"]
                if kind == "raise_to":
                    kind += ":" + str(action["to"])
                check(action["conditional_ev"], exact[hand][kind], f"{path.stem}, {hand}, {kind}")
                covered.add((hand, kind))
        assert covered == {(hand, kind) for hand, values in exact.items() for kind in values}
        action_count += len(covered)
        # Releasing one seat at a time makes its entire information-set response available.
        for seat in cert["players"]:
            unlocked = solve_with_locks(cli, source, rows, free_seat=seat)
            check(unlocked["best_response_utility_by_seat"][seat], cert["best_response"][seat],
                  f"{path.stem}, seat {seat} BR")
        aggregate[path.stem] = len(cert["players"])
        print(f"{path.stem}: EV and {len(cert['players'])} unrestricted best responses passed")
    if len(aggregate) != 7:
        raise AssertionError("expected all seven weighted cases")
    print(f"Passed {len(aggregate)} profiles, {sum(aggregate.values())} best responses and {action_count} conditional EVs.")

if __name__ == "__main__":
    binary = Path(sys.argv[1]) if len(sys.argv) > 1 else PROJECT / "build/river-gto"
    main(binary.resolve())
