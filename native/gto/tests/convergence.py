"""Check convergence metadata, option precedence, and final-boundary certification."""
import json
import subprocess
import sys
from pathlib import Path

cli = Path(sys.argv[1]).resolve()
fixture = (Path(__file__).resolve().parents[1] / "examples/benchmarks/public/wizard-polar.gto").read_text()


def solve(iterations, *flags, model=""):
    output = subprocess.check_output(
        [str(cli), "solve", "-", "--iterations", str(iterations), *flags],
        input=fixture + "\n" + model, text=True)
    return json.loads(output)


def main():
    unbounded = solve(3)
    assert unbounded["target_met"] is None and unbounded["target_nash_conv"] is None
    first = solve(1, "--target-nash-conv", "100", model="target_nash_conv 0")
    assert first["target_met"] and first["stop_reason"] == "iteration_limit"
    missed = solve(64, "--target-nash-conv", "0")
    assert missed["nash_conv"] >= 0 and missed["target_met"] == (missed["nash_conv"] == 0)
    # Fixed-budget regression on Wizard's analytically solved 10-chip pot.
    assert missed["nash_conv"] <= 0.1
    stopped = solve(500, model="target_nash_conv 0.5")
    assert 0 < stopped["iterations"] < 500 and stopped["target_met"]
    assert stopped["stop_reason"] == "target_reached" and stopped["nash_conv"] <= 0.5
    # Copying a reported NashConv back to the CLI must preserve the exact double.
    kuhn = Path(__file__).resolve().parents[1] / "examples/benchmarks/public/kuhn.gto"
    cmd = [cli, "solve", kuhn, "--algorithm", "cfr", "--iterations", "9"]
    measured = json.loads(subprocess.check_output(cmd))["nash_conv"]
    replay = json.loads(subprocess.check_output([*cmd, "--target-nash-conv", repr(measured)]))
    assert replay["target_met"] and replay["nash_conv"] == replay["target_nash_conv"]
    tiny = solve(1, "--target-nash-conv", "1e-320")
    assert tiny["target_nash_conv"] == float("1e-320")
    # A CLI override may cancel both limits set in the model.
    limited_model = "limits 3 1 300000 1 128 10000 1000000\ntarget_nash_conv 100"
    for work in ("unlimited", str(2**64 - 1)):
        result = solve(3, "--max-work", work, "--target-nash-conv", "none", model=limited_model)
        assert result["strategy"] == unbounded["strategy"] and result["work"] == unbounded["work"]
        assert result["target_met"] is None and result["stop_reason"] == "iteration_limit"
    overflow = subprocess.run([cli, "solve", "-", "--max-work", str(2**64)],
                              input=fixture, capture_output=True, text=True)
    assert overflow.returncode != 0 and json.loads(overflow.stderr)["code"] == "invalid_input"
    print("PASS CLI convergence targets, work and iteration overrides, and early stop")


if __name__ == "__main__":
    main()
