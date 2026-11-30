"""Freeze public or externally solved postflop policies for offline CTest."""
import argparse
import hashlib
import json
from pathlib import Path
import subprocess

from bench import CASES, Game, fixture_path, hand_key, reference_policy
from answer_io import save_answer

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


def freeze(case, source_path):
    model = fixture_path(case)
    if case == "asymmetric-river":
        engine, revision = "ucsandman/postflop", PUBLISHED_REV
        iterations, nc, ev, rows = read_published(source_path)
        source = dict(engine=engine, revision=revision, mode="published_export", iterations=iterations,
                      url=f"https://github.com/{engine}/blob/{revision}/fixture-river.json",
                      export_sha256=PUBLISHED_SHA)
    else:
        engine, revision = "b-inary/postflop-solver", RUST_REV
        iterations, nc, ev, rows = read_generated(source_path, model)
        source = dict(engine=engine, revision=revision, mode="solver_export", iterations=iterations,
                      url=f"https://github.com/{engine}/tree/{revision}")
    game = Game(model)
    expected = {(seat, i["history"], hand_key(i["hand"]))
                for seat, infos in game.order.items() for i in infos}
    # External arrays may include a hand with no compatible opponent on a runout.
    # A full decision history still needs to exist in the same public game.
    assert {(seat, history) for seat, history, *_ in rows} == {(s, h) for s, h, _ in expected}
    rows = sorted(row for row in rows if (row[0], row[1], hand_key(row[2])) in expected)
    assert len(rows) == len(expected)
    strategy = []
    for seat, history, hand, actions, weights in rows:
        assert len(actions) == len(set(actions)) == len(weights)
        strategy.append(dict(seat=seat, history=history, hand=hand_key(hand),
                             actions=dict(zip(actions, weights))))
    ref_ev, ref_br = game.eval(reference_policy(game, strategy), exact=False)
    ref_ev, ref_br = list(map(float, ref_ev)), list(map(float, ref_br))
    answer = dict(unit="chips", oop_seat=0, ev_by_seat=ref_ev, best_response_ev_by_seat=ref_br,
                  nash_conv=max(0.0, sum(ref_br) - sum(ref_ev)),
                  oop_equilibrium_ev_interval=[-ref_br[1], max(-ref_br[1], ref_br[0])])
    return save_answer(case, model, source, dict(ev_oop_ip=ev, nash_conv=nc), answer, strategy)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("case", choices=CASES)
    parser.add_argument("source", type=Path, help="upstream fixture-river.json or compiled Rust exporter")
    args = parser.parse_args()
    print(freeze(args.case, args.source.resolve()))
