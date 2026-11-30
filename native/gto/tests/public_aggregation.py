"""Validate range frequencies at public nodes against individual combo reaches."""
import json
import math
from pathlib import Path
import subprocess
import sys

from published_rivers import frequency, spot


def solve(cli, mode, text):
    return json.loads(subprocess.check_output([cli, mode, "-"], input=text, text=True))


def by_node(result):
    nodes = {(r["seat"], r["history"]): r for r in result["public_strategy"]}
    if len(nodes) != len(result["public_strategy"]):
        raise AssertionError("duplicate public node")
    groups = {}
    for row in result["strategy"]:
        groups.setdefault((row["seat"], row["history"]), []).append(row)
    if groups.keys() != nodes.keys():
        raise AssertionError("public and combo-level nodes disagree")
    for key, rows in groups.items():
        mass = sum(row["reach"] for row in rows)
        node = nodes[key]
        assert math.isclose(node["reach"], mass, rel_tol=1e-12, abs_tol=1e-15)
        actions = {(a["kind"], a["to"]): a["probability"] for a in node["actions"]}
        expected = {}
        for row in rows:
            for a in row["actions"]:
                action = (a["kind"], a["to"])
                expected[action] = expected.get(action, 0) + row["reach"] * a["probability"]
        assert len(actions) == len(node["actions"]) and actions.keys() == expected.keys()
        for action, weight in expected.items():
            if mass:
                assert math.isclose(actions[action], weight / mass, rel_tol=1e-12, abs_tol=1e-15)
            else:
                assert actions[action] is None
    return nodes


def run(cli):
    # This published spot has blockers. Its raw unweighted mean call probability
    # over hole-card combos differs materially from its public-node frequency.
    result = solve(cli, "compact", spot(3, 600))
    pub = by_node(result)
    history = "0:check/1:raise_to:1500"
    call = next(a["probability"] for a in pub[0, history]["actions"] if a["kind"] == "call")
    assert math.isclose(call, frequency(result["strategy"], history, "call"), abs_tol=1e-12)
    assert abs(call - 0.539) <= 0.01
    raw = [a["probability"] for row in result["strategy"] if row["history"] == history
           for a in row["actions"] if a["kind"] == "call"]
    assert abs(call - sum(raw) / len(raw)) > 0.02

    multi = solve(cli, "compact", spot(4, 2))
    root = by_node(multi)[0, ""]
    assert {a["to"] for a in root["actions"] if a["kind"] == "raise_to"} == {330, 750}

    locked = Path(__file__).resolve().parents[1] / "tests/examples/river/polarized-bet-10.spot.gto"
    text = locked.read_text().replace("limits 5000", "limits 4") + "\nlock 0 - * check=1\n"
    for mode in ("solve", "compact"):
        nodes = by_node(solve(cli, mode, text))
        unreachable = nodes[1, "0:raise_to:10"]
        assert unreachable["reach"] == 0
        assert all(a["probability"] is None for a in unreachable["actions"])
    print("PASS public range aggregation: blocked deals, distinct bet sizes, unreachable histories")


if __name__ == "__main__":
    run(Path(sys.argv[1]).resolve())
