"""Export the original benchmark inputs as native CLI replay and solve files."""
import argparse
from pathlib import Path
import sys

import flop
import limped
import preflop
import three_way_turn
import turn

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "external_river"))
import bench as river


def text(lines):
    return "\n".join(line.rstrip() for line in lines) + "\n"


def native_inputs(cli, number):
    if number <= 5:
        spot = preflop.SPOTS[number]
        ranges = preflop.read_ranges(spot)
        replay = preflop.replay_lines(spot, ranges)
        snapshot = preflop.run(cli, "replay", replay)
        return text(replay), text(preflop.encode(spot, ranges, snapshot))
    if number <= 10:
        case = flop.CASES[number]
        replay = flop.inputs(case)
        snapshot = flop.execute(cli, "replay", replay)
        return text(replay), text(flop.inputs(case, snapshot))
    if number == 12:
        return three_way_turn.encode(False), three_way_turn.encode(True)
    if number <= 15:
        replay, spot, *_ = turn.inputs(turn.CASES[number])
        return replay, spot
    if number == 21:
        return limped.encode(False), limped.encode(True)
    replay, _ = river.replay_input(number)
    snapshot, _, _ = river.replay(cli, number)
    return replay, river.native_input(number, snapshot)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("cli", type=Path, help="path to river-gto")
    parser.add_argument("output_dir", type=Path)
    parser.add_argument("--case", type=int, choices=range(1, 22))
    parser.add_argument("--check", action="store_true", help="compare with the distributed inputs without writing files")
    args = parser.parse_args()
    numbers = [args.case] if args.case is not None else range(1, 22)
    for number in numbers:
        replay, spot = native_inputs(args.cli.resolve(), number)
        street = "turn" if number == 21 else ("preflop", "flop", "turn", "river")[(number - 1) // 5]
        folder = args.output_dir / street
        if not args.check:
            folder.mkdir(parents=True, exist_ok=True)
        for kind, model in (("replay", replay), ("spot", spot)):
            path = folder / f"{number:02}.{kind}.gto"
            if args.check:
                if path.read_text(encoding="utf-8") != model:
                    raise ValueError(f"{path} differs from the benchmark input")
            else:
                path.write_text(model, encoding="utf-8")


if __name__ == "__main__":
    main()
