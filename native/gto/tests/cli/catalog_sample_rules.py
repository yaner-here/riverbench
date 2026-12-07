"""A winning river call has one uniform round and a pure policy thereafter."""
import json
import subprocess
import sys
from pathlib import Path
from tempfile import TemporaryDirectory

rounds = 8
with TemporaryDirectory() as tmp:
    model = Path(tmp) / "forced-call.gto"
    for rule in ("cfr", "cfr_plus", "dcfr"):
        model.write_text(
            f"river-gto-v2 mode custom 0 1 variant nlhe utility chip_ev "
            f"limits {rounds} 1 1000 100000 32 100 algorithm {rule} "
            "state 0 0 0 1 8 8 0 1 1 1 straddle -1 0 rake 0 "
            "board 5 2c 3d 7h 8s 9c deck 0 seats 2 "
            "seat 25 5 0 0 0 -1 1 hand 1 Ac Ad seat 0 13 8 0 0 8 1 hand 1 Kc Kd "
            + " ".join(f"street_tree {s} max_raises 0 bets 0 oop_bets 0 ip_bets 0 "
                       "raises 0 oop_raises 0 ip_raises 0" for s in range(4)) + " locks 0"
        )
        for threads in (1, 2):
            command = [sys.argv[1], "sample", model, "146", "--threads", str(threads)]
            out = json.loads(subprocess.check_output(command))
            assert out["algorithm"] == rule
            root, = out["strategy"]
            assert root["actions"] == ["fold", "call"], root
            power = {"cfr": 0, "cfr_plus": 1, "dcfr": 2}[rule]
            # The parallel CFR and CFR+ sampler freezes four rounds per batch.
            first = 4 if threads > 1 and rule != "dcfr" else 1
            mass = lambda n: sum(t**power for t in range(1, n + 1))
            expected_fold = .5 * mass(first) / mass(rounds)
            assert abs(root["probabilities"][0] - expected_fold) < 1e-12, (rule, threads, root, expected_fold)
        if rule == "cfr":
            assert subprocess.run([sys.argv[1], "sample", model, "146", "--algorithm", "vanilla"], capture_output=True).returncode
            assert subprocess.run([sys.argv[1], "solve", model, "--vanilla"], capture_output=True).returncode
            assert json.loads(subprocess.check_output([sys.argv[1], "solve", model, "--cfr"]))["algorithm"] == rule
        if rule == "dcfr":
            forced = json.loads(subprocess.check_output([sys.argv[1], "sample", model, "146", "--cfr-plus"]))
            assert forced["algorithm"] == "cfr_plus"
