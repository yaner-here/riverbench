"""Whole-table suit relabeling must preserve sampled six-way preflop decisions."""
import itertools
import json
from pathlib import Path
import re
import subprocess
import sys

from blackbox import near

ROOT = Path(__file__).resolve().parents[2]
SPOT = ROOT / "tests/examples/preflop/6p-weighted-3bet.spot.gto"


def root_strategy(cli, spot):
    result = json.loads(subprocess.check_output([cli, "solve", "-", "--iterations", "64"],
                                                input=spot, text=True))
    return {(row["hand"][0][0], action["kind"], action["to"]):
            (action["probability"], action["conditional_ev"])
            for row in result["strategy"] if row["history"] == ""
            for action in row["actions"]}


if __name__ == "__main__":
    cli = str(Path(sys.argv[1]).resolve())
    spot = re.sub(r"(?m)^deck .*", "deck 0", SPOT.read_text()) + "\ncheckdown_samples 128\n"
    original = root_strategy(cli, spot)
    for perm in itertools.permutations("cdhs"):
        rename = dict(zip("cdhs", perm))
        transformed = re.sub(r"(?<=[2-9TJQKA])[cdhs]\b", lambda match: rename[match[0]], spot)
        renamed = root_strategy(cli, transformed)
        assert original and renamed.keys() == original.keys(), perm
        for key, expected in original.items():
            for a,b in zip(renamed[key], expected):
                near(a, b, 1e-9)
    print("PASS 24 suit permutations preserve six-seat sampled preflop frequencies and EVs")
