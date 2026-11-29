#!/usr/bin/env python3
"""Exercise the local Study HTTP service. Add --browser for Chromium interaction checks."""
import argparse
from contextlib import contextmanager
import json
from pathlib import Path
import shutil
import socket
import subprocess
import sys
import time
import urllib.error
import urllib.request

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
    for state, mode in ((form,"fast"),(flop,"single"),(hu,"compact")):
        assert solve(state,"auto")["mode"] == mode
    request(url + "/api/replay", dict(form, path=[{"seat":1,"kind":"call"}]), "illegal_history")
    print("PASS Study HTTP defaults, preflop fast/three full algorithms, flop replay/full/single/compact, invalid history")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("cli", type=Path)
    parser.add_argument("--browser", action="store_true")
    args = parser.parse_args()
    with service(args.cli.resolve()) as url:
        api(url)
        if args.browser:
            from study_browser import check_browser
            check_browser(url, shutil.which("chromium"))
