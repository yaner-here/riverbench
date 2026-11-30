"""Replay TexasSolver GPU range presets and check settlement with their full weights."""
import argparse
import hashlib
from itertools import combinations
import json
from pathlib import Path
import subprocess
import sys

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parents[1] / "cli"))
from blackbox import DECK, near, rank_hand, vector

SEATS = {"BTN": 0, "SB": 1, "BB": 2}
CHIPS_PER_BB = 2
BOARD = ("Ah", "9d", "4h", "7s", "2c")


def chips(bb):
    value = float(bb) * CHIPS_PER_BB
    assert value.is_integer(), bb
    return int(value)


def expand(weights):
    hands = {}
    frequencies = {hand: float(weight) for hand, weight in weights.items()}
    assert all(0 <= weight <= 1 for weight in frequencies.values())
    for first, second in combinations(DECK, 2):
        low, high = first[0], second[0]
        suffix = "" if low == high else "s" if first[1] == second[1] else "o"
        weight = frequencies.get(high + low + suffix, 0)
        if weight > 0:
            hands[tuple(sorted((first, second)))] = weight
    return hands


def read_ranges(seats):
    ranges = []
    for seat in seats:
        hands = seat["range"]
        weights = {tuple(sorted(hand["cards"])): hand["weight"] for hand in hands}
        assert len(weights) == len(hands)
        ranges.append(weights)
    return ranges


def encode_seats(seats, ranges):
    lines = [f"seats {len(seats)}"]
    for seat, hands in zip(seats, ranges):
        behind, committed, street_committed, folded = seat
        lines.append(f"seat {behind} {committed} {street_committed} 0 {int(folded)} -1 {len(hands)}")
        lines.extend(f"hand {weight} {first} {second}" for (first, second), weight in hands.items())
    return lines


def run(cli, command, lines):
    result = subprocess.run([cli, command, "-"], input="\n".join(lines) + "\n",
                            text=True, capture_output=True, timeout=60)
    if result.returncode:
        raise AssertionError(result.stderr)
    return json.loads(result.stdout)


def checkdown_ev(ranges, paid, pot):
    board = set(BOARD)

    def rank_range(hands):
        return [(set(hand), weight, rank_hand("nlhe", hand, BOARD))
                for hand, weight in hands.items() if board.isdisjoint(hand)]

    btn, bb = (rank_range(ranges[SEATS[pos]]) for pos in ("BTN", "BB"))
    worlds, total, btn_gross = 0, 0.0, 0.0
    for btn_cards, btn_weight, btn_rank in btn:
        for bb_cards, bb_weight, bb_rank in bb:
            if not btn_cards.isdisjoint(bb_cards):
                continue
            worlds += 1
            weight = btn_weight * bb_weight
            total += weight
            if btn_rank >= bb_rank:
                # Seat 0 receives the odd chip when the two players tie.
                btn_gross += weight * (pot if btn_rank > bb_rank else (pot + 1) // 2)
    btn_gross /= total
    expected = [-value for value in paid]
    expected[SEATS["BTN"]] += btn_gross
    expected[SEATS["BB"]] += pot - btn_gross
    return worlds, expected


def bench(cli, game, case):
    assert game["players"] == 6 and game["ante"] == game["straddle"] == 0
    sb, bb, stack = (chips(game[key]) for key in ("sb", "bb", "stack"))
    pot = chips(case["flop_pot_bb"])
    behind = chips(case["flop_effective_stack_bb"])
    sizes = sorted({chips(step["raw_action"][:-2]) for step in case["actions"]
                    if step["raw_action"].endswith("bb")})
    actions = []
    for step in case["actions"]:
        seat, action = SEATS[step["actor"]], step["raw_action"]
        actions.append(f"play {seat} call" if action == "Call" else
                       f"play {seat} raise_to {chips(action.removesuffix('bb'))}")

    ranges = [{} for _ in range(game["players"])]
    for pos, reference in case["ranges"].items():
        weights = reference["weights"]
        original = ",".join(f"{hand}:{weight}" for hand, weight in weights.items())
        assert hashlib.sha256(original.encode("ascii")).hexdigest() == reference["sha256"]
        ranges[SEATS[pos]] = expand(weights)
    # The imported ranges describe the end of the line. Replay bets separately
    # from strategy decisions and carry the preset ranges to the requested node.
    posts = [0, sb, bb, 0, 0, 0]
    preflop = [(stack - value, value, value, False) for value in posts]
    header = ["river-gto-v1", f"mode custom 0 {CHIPS_PER_BB}", "variant nlhe", "utility chip_ev"]
    replay = header + [f"state 3 1 {bb} {bb} 0 {bb} 0 0 1", "board 0"]
    replay += encode_seats(preflop, ranges)
    replay += [f"raises 0 {len(sizes)}", "sizes 0 " + " ".join(map(str, sizes)),
               f"posts 0 1 2 {sb} {bb}", "play 3 fold", "play 4 fold", "play 5 fold",
               actions[0], "play 1 fold", *actions[1:], "deal " + " ".join(BOARD[:3])]
    flop = run(cli, "replay", replay)
    assert flop["board"] == list(BOARD[:3]) and flop["actor"] == SEATS["BB"]
    assert flop["pot"] == pot and flop["current_bet"] == 0
    assert [i for i, seat in enumerate(flop["seats"]) if not seat["folded"]] == [0, 2]
    assert [seat["committed"] for seat in flop["seats"]] == [stack - behind, sb, stack - behind, 0, 0, 0]
    assert flop["seats"][0]["behind"] == flop["seats"][2]["behind"] == behind
    assert read_ranges(flop["seats"]) == ranges

    river_path = replay + ["play 2 check", "play 0 check", f"deal {BOARD[3]}",
                           "play 2 check", "play 0 check", f"deal {BOARD[4]}"]
    river = run(cli, "replay", river_path)
    assert river["board"] == list(BOARD) and river["actor"] == SEATS["BB"] and river["pot"] == pot
    seats = river["seats"]
    river_ranges = read_ranges(seats)
    assert river_ranges == ranges
    snapshot = header + ["limits 1 1 100 100000000 10 1000000", f"state 2 1 0 {bb} 0 {bb} 0 0 1",
                         "board 5 " + " ".join(BOARD)]
    snapshot += encode_seats([(s["behind"], s["committed"], s["street_committed"], s["folded"])
                              for s in seats], river_ranges)
    result = run(cli, "solve", snapshot)
    worlds, expected = checkdown_ev(ranges, [s["committed"] for s in flop["seats"]], pot)
    assert result["joint_hands"] == worlds
    vector(result["expected_utility_by_seat"], expected, 1e-7)
    vector(result["best_response_utility_by_seat"], expected, 1e-7)
    near(result["nash_conv"], 0, 1e-7)
    ev_error = max(abs(got - want) for got, want in zip(result["expected_utility_by_seat"], expected))
    print(f"{case['scenario_id']} pot={pot / CHIPS_PER_BB:g}bb stack={behind / CHIPS_PER_BB:g}bb "
          f"BTN={len(ranges[0])} combos BB={len(ranges[2])} combos legal_deals={worlds} "
          f"max_ev_error={ev_error:.3g} chips")


if __name__ == "__main__":
    fixture = json.loads((HERE / "btn-bb-100bb.json").read_text(encoding="utf-8"))
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("cli", type=Path)
    parser.add_argument("--case", required=True, choices=fixture["cases"])
    args = parser.parse_args()
    bench(args.cli.resolve(), fixture["game"], fixture["cases"][args.case])
