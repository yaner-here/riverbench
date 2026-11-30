#!/usr/bin/env python3
"""Check sample files and independently enumerate five-card rankings and turn runouts."""
import argparse
from collections import Counter
from itertools import combinations
import json
import math
from pathlib import Path
import random
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[1]
RANK = "23456789TJQKA"
DECK = [r + s for r in RANK for s in "cdhs"]


def rank_five(cards):
    counts = Counter(RANK.index(c[0]) + 2 for c in cards)
    groups = sorted(((count, rank) for rank, count in counts.items()), reverse=True)
    ranks = sorted(counts, reverse=True)
    flush = len({c[1] for c in cards}) == 1
    straight = 0
    if len(ranks) == 5:
        if ranks == [14, 5, 4, 3, 2]:
            straight = 5
        elif ranks[0] - ranks[-1] == 4:
            straight = ranks[0]
    if flush and straight:
        return (8, straight)
    shape = tuple(count for count, _ in groups)
    classes = {(4, 1): 7, (3, 2): 6, (3, 1, 1): 3, (2, 2, 1): 2, (2, 1, 1, 1): 1}
    if shape in classes:
        return (classes[shape], *(r for _, r in groups))
    if flush:
        return (5, *ranks)
    if straight:
        return (4, straight)
    return (0, *ranks)


def rank_hand(game, hand, board):
    if game == "nlhe":
        return max(map(rank_five, combinations(hand + board, 5)))
    return max(rank_five(h + b) for h in combinations(hand, 2) for b in combinations(board, 3))


def run(cli, mode, path, *extra, code=None):
    result = subprocess.run([str(cli), mode, str(path), *extra], capture_output=True, text=True, timeout=90)
    if code:
        if result.returncode == 0 or json.loads(result.stderr)["code"] != code:
            raise AssertionError((mode, path, code, result.stdout[:150], result.stderr))
        return None
    if result.returncode:
        raise AssertionError((mode, path, result.stderr))
    return json.loads(result.stdout)


def near(actual, expected, tolerance=1e-8):
    if not (math.isfinite(actual) and math.isfinite(expected) and
            math.isclose(actual, expected, abs_tol=tolerance, rel_tol=0)):
        raise AssertionError((actual, expected, tolerance))


def vector(actual, expected, tolerance=1e-8):
    if len(actual) != len(expected):
        raise AssertionError("seat count")
    for a, b in zip(actual, expected):
        near(a, b, tolerance)


def fixtures(cli):
    folder = ROOT / "examples/basics"
    answers = {
        "multiway/three-way-river": [20, -10, -10], "multiway/three-way-all-in": [20, -10, -10],
        "rules/side-pots-4-10-16": [8, 2, -10], "rules/royal-board-nlhe": [0, 0],
        "rules/royal-board-plo4": [10, -10], "rules/royal-board-plo5": [10, -10],
        "rules/weighted-blocker": [10, -10], "rules/turn-two-rivers": [0, 0],
        "rules/three-way-odd-chip": [1, 0, 0]
    }
    for street in ("flop", "turn", "river"):
        answers["multiway/ten-way-" + street] = [40, -10, -10, -10, -10, 40, -10, -10, -10, -10]
    count = 0
    for name, expected in answers.items():
        path = folder / (name + ".gto")
        for mode in (("solve", "compact") if len(expected) == 2 else ("solve",)):
            result = run(cli, mode, path)
            vector(result["expected_utility_by_seat"], expected)
            vector(result["best_response_utility_by_seat"], expected)
            near(result["nash_conv"], 0)
            count += 1
    for name in ("multiway/three-way-all-in", "multiway/three-way-river"):
        run(cli, "compact", folder / (name + ".gto"), code="unsupported_mode")
        count += 1
    for b in (5, 10, 20):
        for mode in ("solve", "compact"):
            result = run(cli, mode, folder / f"strategy/polarized-bet-{b}.gto", "--iterations", "10000")
            ev = 10 * b / (20 + b)
            vector(result["expected_utility_by_seat"], [ev, -ev], 0.05)
            if not 0 <= result["nash_conv"] <= .1:
                raise AssertionError(("NashConv", result["nash_conv"]))
            count += 1
    result = run(cli, "solve", folder / "strategy/hidden-hand-best-response.gto", "--iterations", "4")
    near(result["best_response_utility_by_seat"][1], -2.5)
    count += 1
    for name, q, ideal, root_action in (
        ("below", 1/5, [-1,-2,-18,-2,0,-74,59,38], "fold"),
        ("equal", 3/13, [-1,-2,-18,-2,0,-74,59,38], None),
        ("above", 3/5, [-1,-2,-18,-2,0,2.8,59,-38.8], "call")
    ):
        r = run(cli, "solve", ROOT / "examples/benchmarks/side-pot-threshold" / (name + ".gto"))
        vector(r["expected_utility_by_seat"], ideal, 1e-4)
        vector(r["best_response_utility_by_seat"], ideal, 1e-4)
        near(r["nash_conv"], 0, 1e-4)
        rows = [row for row in r["strategy"] if row["history"] == ""]
        if len(rows) != 2:
            raise AssertionError("expected both bluff-catcher hands")
        for row in rows:
            if row["seat"] != 5:
                raise AssertionError("expected seat 5 decision")
            actions = {a["kind"]: a for a in row["actions"]}
            near(actions["fold"]["conditional_ev"], -74)
            near(actions["call"]["conditional_ev"], 208 * q - 122)
            if root_action:
                near(actions[root_action]["probability"], 1, 1e-5)
            else:
                near(actions["fold"]["probability"] + actions["call"]["probability"], 1, 1e-5)
        count += 1
    print(f"PASS {count} CLI example/mode checks")
    return count


def make_text(variant, board, deck, hands):
    public = ["river-gto-v1", "mode custom 0 1", "variant " + variant, "utility chip_ev",
              "limits 1 1 100000 10000000 128 100", "state 0 0 0 1 0 1 0 1 1",
              "straddle -1 0", "rake 1 0 0 0",
              f"board {len(board)} " + " ".join(board), f"deck {len(deck)} " + " ".join(deck),
              f"seats {len(hands)}"]
    for rng in hands:
        public.append(f"seat 90 10 0 0 0 -1 {len(rng)}")
        public.extend(f"hand {weight} " + " ".join(hand) for hand, weight in rng)
    return "\n".join(public + [f"raises {n} 0" for n in range(4)]) + "\n"


def oracle(variant, board, deck, hands):
    weighted, mass = 0., 0.
    for hand0, w0 in hands[0]:
        for hand1, w1 in hands[1]:
            if set(hand0) & set(hand1):
                continue
            rivers = [()] if len(board) == 5 else [
                (card,) for card in deck if card not in board and card not in hand0 and card not in hand1]
            if not rivers:
                continue
            weight = w0 * w1
            mass += weight
            for extra in rivers:
                public = tuple(board) + extra
                score0 = rank_hand(variant, tuple(hand0), public)
                score1 = rank_hand(variant, tuple(hand1), public)
                weighted += 10 * ((score0 > score1) - (score0 < score1)) * weight / len(rivers)
    return weighted / mass


def random_positions(cli, n, seed):
    randomizer = random.Random(seed)
    modes = ("nlhe", "plo4", "plo5")
    with tempfile.TemporaryDirectory() as folder:
        path = Path(folder, "case.gto")
        for i in range(n):
            variant = modes[i % 3]
            num = (2, 4, 5)[i % 3]
            cards = DECK[:]
            randomizer.shuffle(cards)
            board = cards[:5 if i % 2 else 4]
            pool = cards[6:6 + num * 4]
            # The shared pool makes opponent blockers frequent. One disjoint pair guarantees a deal.
            hands = []
            for seat in range(2):
                rng = [(pool[seat * num:(seat + 1) * num], 1 + randomizer.randrange(4))]
                while len(rng) < 3:
                    hand = randomizer.sample(pool, num)
                    if all(set(hand) != set(h) for h, _ in rng):
                        rng.append((hand, 1 + randomizer.randrange(4)))
                hands.append(rng)
            # Some potential runouts appear in private ranges; two always survive removal.
            deck = board + pool[:2] + cards[-2:]
            expected = oracle(variant, board, deck, hands)
            path.write_text(make_text(variant, board, deck, hands), encoding="utf-8")
            for mode in ("solve", "compact"):
                try:
                    r = run(cli, mode, path)
                    vector(r["expected_utility_by_seat"], [expected, -expected])
                    near(r["nash_conv"], 0)
                except Exception as exc:
                    raise AssertionError(f"seed={seed}, case={i}, mode={mode}\n{path.read_text()}") from exc
    print(f"PASS {n} differential deals x 2 engines, seed={seed}; five-card enumeration and per-deal runout normalization")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("cli", type=Path)
    parser.add_argument("--deals", type=int, default=60)
    parser.add_argument("--seed", type=int, default=20261129)
    args = parser.parse_args()
    if args.deals < 1:
        sys.exit("--deals must be positive")
    cli = args.cli.resolve()
    fixtures(cli)
    random_positions(cli, args.deals, args.seed)
    from normal_form import check
    with tempfile.TemporaryDirectory() as folder:
        check(cli, Path(folder, "check-raise.gto"))
