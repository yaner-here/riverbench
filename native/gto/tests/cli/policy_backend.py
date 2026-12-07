"""Build a standalone inference-only solver and run the public spot command."""
import json
import math
from pathlib import Path
import subprocess
import sys
import tempfile


def exercise(cli, directory):
    model = directory / "opening.model"
    trace = directory / "opening.trace"
    seats = [0, 0, 0, 0, 1, 2]
    streets = [
        f"street_tree {i} max_raises {int(i == 0)} bets 0 oop_bets 0 ip_bets 0 "
        f"raises {('1 1 to 5' if i == 0 else '0')} oop_raises 0 ip_raises 0"
        for i in range(4)
    ]
    opening = " ".join([
        "river-gto-v2 mode cash 30 2 variant nlhe utility chip_ev",
        "limits 0 1 10000 0 32 100 backend fixture_network state 0 4 4 2 2 2 0 1 1 0",
        "straddle -1 0 rake 0 board 0 deck 0 seats 6",
        *(f"seat {60 - p} {p} {p} 0 0 -1 0" for p in seats), *streets, "locks 0",
    ])
    trace.write_text("3 4 5 1 2 0 0 0 0", encoding="utf-8")
    model.write_text(opening, encoding="utf-8")
    command = [cli, "solve-spot", model, trace]
    result = json.loads(subprocess.check_output(command))
    assert (result["algorithm"], result["iterations"], result["stopReason"]) == ("fixture_network", 0, "completed")
    assert result["nashConv"] is None and len(result["rows"]) == 169
    assert "cfrUpdate" not in result and "sampledStudy" not in result
    for row in result["rows"]:
        assert row["actions"] == ["fold", "call", "raise:5"]
        assert all(0 <= p <= 1 for p in row["probabilities"])
        assert math.isclose(sum(row["probabilities"]), 1)
        assert row["action_evs"] == [None] * 3 and row["reach"] is None and row["counterfactual_reach"] is None
    aa = result["rows"][-1]["probabilities"]
    assert math.isclose(aa[-1], math.exp(3) / (1 + math.exp(1.5) + math.exp(3)))
    # The same model receives the seat reached after replaying UTG's limp.
    trace.write_text("3 4 5 1 2 0 1 1 act 0 call 0", encoding="utf-8")
    continued = json.loads(subprocess.check_output(command))
    assert continued["pot"] == 5 and all(row["player"] == 1 for row in continued["rows"])
    model.write_text(opening.replace("fixture_network", "invalid_fixture"), encoding="utf-8")
    invalid = subprocess.run(command, capture_output=True, text=True)
    assert invalid.returncode and "probabilities must sum to one" in invalid.stderr, invalid
    for unavailable in ("cfr_plus", "mccfr", "missing"):
        model.write_text(opening.replace("fixture_network", "mccfr update_rule cfr" if unavailable == "mccfr" else unavailable), encoding="utf-8")
        run = subprocess.run(command, capture_output=True, text=True)
        assert run.returncode and f"unavailable spot backend: {unavailable}" in run.stderr, run


if __name__ == "__main__":
    cmake, source, generator, compiler, make_program = sys.argv[1:]
    source = Path(source)
    with tempfile.TemporaryDirectory() as tmp:
        build = Path(tmp)
        subprocess.run([cmake, "-S", source, "-B", build, "-G", generator, "-DBUILD_TESTING=OFF",
                        "-DCMAKE_BUILD_TYPE=Release", f"-DCMAKE_CXX_COMPILER={compiler}",
                        f"-DCMAKE_MAKE_PROGRAM={make_program}", "-DRIVER_ENABLE_CFR=OFF",
                        f"-DRIVER_SPOT_BACKEND_SOURCE={source / 'tests/native/policy_network.cpp'}"], check=True)
        subprocess.run([cmake, "--build", build, "--config", "Release", "--target", "river-gto", "--parallel", "2"], check=True)
        cli = next(p for p in build.rglob("river-gto*") if p.is_file() and p.name in ("river-gto", "river-gto.exe"))
        exercise(cli, build)
