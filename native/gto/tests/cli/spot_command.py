"""Solve a heads-up blind decision through the public command with explicit backends."""
import json
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory

cli = sys.argv[1]
with TemporaryDirectory() as tmp:
    model = Path(tmp, "spot.model")
    trace = Path(tmp, "spot.trace")
    # SB holds AA against BB's KK. The pot is three chips and completing costs one.
    template = (
        "river-gto-v2 mode cash 10 2 variant nlhe utility chip_ev "
        "limits 1 1 10000 0 32 100 backend BACKEND state 0 1 1 2 2 2 0 1 1 0 "
        "straddle -1 0 rake 0 board 0 deck 0 seats 2 "
        "seat 19 1 1 0 0 -1 1 hand 1 Ah Ad seat 18 2 2 0 0 -1 1 hand 1 Kh Kd "
        + " ".join(f"street_tree {street} max_raises 0 bets 0 oop_bets 0 ip_bets 0 "
                   "raises 0 oop_raises 0 ip_raises 0" for street in range(4)) + " locks 0"
    )
    for suffix, algorithm in (("5 2c 3d 7h 8s 9c checkdown_exact 1", "cfr_plus"),
                              ("0 sampled_study", "mccfr")):
        backend = "mccfr update_rule cfr_plus" if algorithm == "mccfr" else algorithm
        model.write_text(template.replace("BACKEND", backend), encoding="utf-8")
        trace.write_text("0 0 1 1 2 0 0 0 " + suffix, encoding="utf-8")
        result = subprocess.check_output([cli, "solve-spot", model, trace])
        assert subprocess.run([cli, "study", model, trace], capture_output=True).returncode != 0
        decision = json.loads(result)
        assert (decision["pot"], decision["call"], decision["algorithm"]) == (3, 1, algorithm)
        row, = decision["rows"]
        assert row["actions"] == ["fold", "call"], row
