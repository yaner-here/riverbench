#!/usr/bin/env python3
"""Exercise the local Study HTTP service. Add --browser for Chromium interaction checks."""
import argparse
from contextlib import contextmanager
import json
import runpy
from pathlib import Path
import shutil
import socket
import subprocess
import sys
import time
import urllib.error
import urllib.request
from unittest.mock import patch

from blackbox import vector

ROOT = Path(__file__).resolve().parents[1]


def request(url, form=None, error=None):
    payload = None if form is None else json.dumps(form).encode()
    req = urllib.request.Request(url, data=payload, headers={"Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=50) as r:
            data = json.load(r)
    except urllib.error.HTTPError as e:
        body = json.load(e)
        if e.code != 400 or body["code"] != error:
            raise AssertionError((url, e.code, body)) from e
        return body
    if error:
        raise AssertionError(("expected failure", error, data))
    return data


@contextmanager
def service(cli):
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]
    proc = subprocess.Popen([sys.executable, str(ROOT / "study/server.py"), "--cli", str(cli), "--port", str(port)],
                            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    url = f"http://127.0.0.1:{port}"
    try:
        for _ in range(100):
            try:
                request(url + "/api/defaults")
                break
            except OSError:
                if proc.poll() is not None:
                    raise RuntimeError("Study exited before serving")
                time.sleep(.05)
        else:
            raise RuntimeError("Study did not start")
        yield url
    finally:
        proc.terminate()
        proc.wait(timeout=5)


def api(url):
    defaults = request(url + "/api/defaults")
    assert set(defaults) == {"nlhe", "plo4", "plo5"}
    for variant in defaults:
        assert set(defaults[variant]) == set(map(str, (2,3,4,6,8,9)))
    form = dict(seats=3, variant="nlhe", depth=100, bb=2, deck="2c 3d 7h 8s 9c",
                ranges=["AsAh","KsKh","QsQh"], iterations=2, raises=0, path=[])
    replay = lambda f: request(url + "/api/replay", f)
    solve = lambda f, mode, err=None: request(url + "/api/solve", dict(f, mode=mode), err)
    initial = replay(form)
    assert (initial["actor"], initial["pot"]) == (0, 3)
    quick = solve(form, "fast")
    assert quick["mode"] == "fast" and quick["approximate"] and quick["opponents"] == 2
    assert len(quick["seat_map"]) == 2 and quick["seat_map"][0] == 0
    for mode in ("cfr", "cfr_plus", "dcfr"):
        result = solve(form, mode)
        assert result["seat_map"] == [0,1,2] and not result["approximate"] and result["mode"] == mode
    actions = [{"seat":0,"kind":"call"},{"seat":1,"kind":"call"},{"seat":2,"kind":"check"},
               {"kind":"deal","cards":["2c","3d","7h"]}]
    flop = dict(form, path=actions)
    snap = replay(flop)
    assert snap["board"] == ["2c","3d","7h"] and snap["actor"] == 1 and snap["pot"] == 6
    full = solve(flop, "cfr_plus")
    vector(full["result"]["expected_utility_by_seat"], [4,-2,-2])
    single = solve(flop, "single")
    assert single["approximate"] and single["opponents"] == 2 and single["seat_map"][0] == 1
    solve(flop, "compact", "unsupported_mode")
    hu = dict(form, path=[dict(seat=0, kind="fold"), *actions[1:]])
    compact = solve(hu, "compact")
    assert compact["seat_map"] == [0,1,2] and not compact["approximate"]
    vector(compact["result"]["expected_utility_by_seat"], [0,2,-2])
    for state, mode in ((form,"cfr_plus"),(flop,"cfr_plus"),(hu,"compact")):
        assert solve(state,"auto")["mode"] == mode
    demo = dict(form, deck="", ranges=defaults["nlhe"]["3"], iterations=64, raises=1, continuation="sampled")
    default_result = solve(dict(demo, continuation="checkdown"), "auto")
    assert default_result["checkdown_exact"] and default_result["checkdown_samples"] == 0
    assert default_result["seat_map"] == [0,1,2] and not default_result["approximate"]
    sampled_result = solve(demo, "auto")
    assert default_result["seat_map"] == [0,1,2] and default_result["runout_deck_size"] == 52
    assert sampled_result["approximate"] and not sampled_result["representative_opponent"]
    assert sampled_result["checkdown_samples"] == 128 and sampled_result["mode"] == "cfr_plus"
    # Folded ranges still remove hole cards from the deck. Auto must retain them.
    blockers = dict(hu, ranges=["AsAh,AdAc","KsKh","QsQh"])
    solve(blockers, "compact", "unsupported_mode")
    fallback = solve(blockers, "auto")
    assert fallback["mode"] == "cfr_plus" and fallback["result"]["joint_hands"] == 2

    turn = dict(seats=2, variant="nlhe", depth=20, bb=2, deck="2c 3d 7h 8s 9c 4d",
                ranges=["AsAh,QsQh","KsKh,QdQc"], iterations=32, raises=1,
                path=[dict(seat=0,kind="call"),dict(seat=1,kind="check"),
                      dict(kind="deal",cards=["2c","3d","7h"]),
                      dict(seat=1,kind="check"),dict(seat=0,kind="check"),
                      dict(kind="deal",cards=["8s"])])
    full_turn = solve(turn, "cfr_plus")
    short_turn = solve(dict(turn, continuation="checkdown"), "cfr_plus")
    assert full_turn["continuation"] == "betting" and short_turn["continuation"] == "checkdown"
    assert not full_turn["checkdown_exact"] and short_turn["checkdown_exact"]
    # Test the wager menu delivered to the CLI. Equal EVs would be legitimate
    # in two different trees, e.g. when both ranges always check the new branch.
    snapshot = replay(turn)
    solve_form = runpy.run_path(str(ROOT / "study/server.py"))["solve_form"]
    solve_form.__globals__["replay"] = lambda _: snapshot
    solve_form.__globals__["run"] = lambda command, rows, algorithm: rows
    for continuation, expected_cap in (("betting", 1), ("checkdown", 0)):
        sent = solve_form(dict(turn, mode="cfr_plus", continuation=continuation))["result"]
        assert f"raises 3 {expected_cap}" in sent
        if expected_cap:
            assert any(line.startswith("bets 3 ") for line in sent)
    defaults_sent = solve_form(dict(turn, mode="cfr_plus"))["result"]
    assert "limits 32 1 175000 unlimited 128 12000 250000" in defaults_sent
    assert not any(line.startswith("target_nash_conv ") for line in defaults_sent)
    custom = dict(turn, mode="cfr_plus", iterations="10001", max_work=str(2**64-1),
                  target_nash_conv="0.025")
    encoded = solve_form(custom)["result"]
    assert "limits 10001 1 175000 18446744073709551615 128 12000 250000" in encoded
    assert "target_nash_conv 0.025" in encoded
    for mode in ("cfr_plus", "compact"):
        early = solve(dict(turn, iterations=10001, target_nash_conv=1000), mode)["result"]
        assert early["stop_reason"] == "target_reached" and early["iterations"] < 10001
        assert early["target_nash_conv"] == 1000 and early["target_met"]
        limited = solve(dict(turn, max_work=1), mode, "budget_exceeded")
        assert "工作量上限" in limited["message"]
    for key, bad in (("max_work", -1), ("max_work", 0), ("max_work", 2**64),
                     ("max_work", True), ("max_work", 3.5), ("iterations", 0),
                     ("iterations", 1.5), ("target_nash_conv", -1),
                     ("target_nash_conv", "NaN"), ("target_nash_conv", "Infinity")):
        solve(dict(turn, **{key:bad}), "cfr_plus", "invalid_input")
    standard = dict(turn, deck="", raises=0, iterations=1)
    expanded = solve(standard, "cfr_plus")
    enumerated = solve(dict(standard, continuation="checkdown"), "cfr_plus")
    assert enumerated["runout_deck_size"] == 52 and enumerated["checkdown_exact"]
    vector(enumerated["result"]["expected_utility_by_seat"], expanded["result"]["expected_utility_by_seat"])
    request(url + "/api/replay", dict(form, path=[{"seat":1,"kind":"call"}]), "illegal_history")
    print("PASS Study HTTP modes, replay, work limits, NashConv targets and invalid inputs")


def process_timeout():
    run = runpy.run_path(str(ROOT / "study/server.py"))["run"]
    run.__globals__["CLI"] = Path("river-gto")
    result = subprocess.CompletedProcess([], 0, "{}", "")
    with patch.object(subprocess, "run", return_value=result) as child:
        run("solve", [])
        assert child.call_args.kwargs["timeout"] is None
        run.__globals__["SOLVE_TIMEOUT"] = 3.5
        run("replay", [])
        assert child.call_args.kwargs["timeout"] is None
        child.side_effect = subprocess.TimeoutExpired("river-gto", 3.5)
        try:
            run("compact", [])
        except run.__globals__["InputError"] as error:
            assert error.code == "timeout" and "3.5" in str(error)
        else:
            raise AssertionError("expected a wall-clock timeout")
        assert child.call_args.kwargs["timeout"] == 3.5


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("cli", type=Path)
    parser.add_argument("--browser", action="store_true")
    args = parser.parse_args()
    process_timeout()
    with service(args.cli.resolve()) as url:
        api(url)
        if args.browser:
            from study_browser import check_browser
            check_browser(url, shutil.which("chromium"))
