"""Freeze public or externally solved postflop policies for offline CTest."""
import argparse
import gzip
import hashlib
import json
from pathlib import Path
import subprocess

from bench import CASES, HERE, ROOT, Game, hand_key

RUST_REV = "9d1509fe5077d019825f833eed04b16d342dfda1"
PUBLISHED_REV = "5fc7ee3d92b823b6c58e4f58cbee7d50d5e9e6de"
PUBLISHED_SHA = "518e20b153e0b687b064837e9d42b2b6d73c644f09d25678504cd49089e073f7"


def digest(data):
    return hashlib.sha256(data).hexdigest()


def read_published(path):
    raw = path.read_bytes()
    assert digest(raw) == PUBLISHED_SHA
    source = json.loads(raw)
    lines = {0: "", 1: "0:check", 3: "0:check/1:raise_to:10", 6: "0:raise_to:10",
             9: "0:raise_to:10/1:raise_to:20"}
    rows = []
    for node in source["nodes"]:
        if node.get("player") not in (0, 1):
            continue
        seat = node["player"]
        combos = source["root_combos"][seat]
        count = node["combo_count"]
        assert count == len(combos)
        actions = []
        for a in node["actions"]:
            kind = a["kind"]
            actions.append("raise_to:20" if kind == "AllIn" else
                           f"raise_to:{int(a['amount'])}" if kind == "Bet" else kind.lower())
        for j, combo in enumerate(combos):
            rows.append([seat, lines[node["node"]], combo["cards"], actions, node["strategy"][j::count]])
    return (source["meta"]["iterations"], source["meta"]["exploitability_chips"],
            source["meta"]["root_evs"]["zero_sum"], rows)


def read_generated(exe, model):
    rows = []
    for line in subprocess.check_output([exe, model], text=True).splitlines():
        kind, *fields = line.split("\t")
        if kind == "meta":
            iterations, nc, oop, ip = fields
        else:
            assert kind == "row"
            seat, history, hand, actions, values = fields
            rows.append([int(seat), history, hand, actions.split(","), list(map(float, values.split(",")))])
    return int(iterations), float(nc), [float(oop), float(ip)], rows


def freeze(case, source):
    model = ROOT / "examples/benchmarks/external-postflop" / f"{case}.gto"
    if case == "asymmetric-river":
        engine, revision = "ucsandman/postflop", PUBLISHED_REV
        iterations, nc, ev, rows = read_published(source)
    else:
        engine, revision = "b-inary/postflop-solver", RUST_REV
        iterations, nc, ev, rows = read_generated(source, model)
    game = Game(model)
    expected = {(seat, i["history"], hand_key(i["hand"]))
                for seat, infos in game.order.items() for i in infos}
    # External arrays may include a hand with no compatible opponent on a runout.
    # A full decision history still needs to exist in the same public game.
    assert {(seat, history) for seat, history, *_ in rows} == {(s, h) for s, h, _ in expected}
    rows = sorted(row for row in rows if (row[0], row[1], hand_key(row[2])) in expected)
    assert len(rows) == len(expected)
    record = dict(engine=engine, revision=revision, input_sha256=digest(model.read_bytes().replace(b"\r\n", b"\n")),
                  iterations=iterations, reported_ev=ev, reported_nash_conv=nc, strategy=rows)
    payload = json.dumps(record, separators=(",", ":"), allow_nan=False).encode("utf-8")
    (HERE / f"{case}.json.gz").write_bytes(gzip.compress(payload, mtime=0))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("case", choices=CASES)
    parser.add_argument("source", type=Path, help="upstream fixture-river.json or compiled Rust exporter")
    args = parser.parse_args()
    freeze(args.case, args.source.resolve())
