"""Check the complete offline TexasSolver GPU range and action-table snapshot."""
import argparse
from collections import Counter, defaultdict
from decimal import Decimal
from functools import lru_cache
import gzip
from itertools import combinations, product
import json
from math import prod
from pathlib import Path, PurePosixPath

from bench import BOARD, DECK, encode_seats, expand, near, rank_hand, read_ranges, run, vector
from import_tables import FIXTURE, REVISION

SEATS = {
    "6max_range": ("BTN", "SB", "BB", "UTG", "MP", "CO"),
    "headsup": ("SB", "BB"),
    "spin & go": ("BTN", "SB", "BB"),
}
RANGE_FAMILIES = tuple(SEATS)
QB = "100bb 2.5x 500rake"
PIO = "PioRanges_nlhe_100bb_3x_NL200"
FAMILIES = (*SEATS, QB, PIO)
INVENTORY = {
    "6max_range": (424, 1479, 0, 53),
    "headsup": (54, 108, 54, 54),
    "spin & go": (265, 530, 265, 265),
    QB: (510, 1108, 0, 0),
    PIO: (342, 426, 0, 0),
}
EXPECTED_COVERAGE = {
    "6max_range": {"all_in_showdowns": 195, "deals": 2648, "incompatible_ranges": 1,
                   "index_implied_folds": 6, "no_positive_range": 23, "prefixes": 123, "showdowns": 277},
    "headsup": {"deals": 424, "index_rounded": 9, "metadata_rounded": 9, "prefixes": 1,
                "showdowns": 53},
    "spin & go": {"deals": 1997, "index_rounded": 18, "metadata_rounded": 18,
                   "no_positive_range": 5, "showdowns": 260},
    QB: {"hand_rows": 25837, "partial_mass": 439, "unlisted_legal_actions": 85, "zero_mass_rows": 60353},
    PIO: {"tables": 426},
}
RANKS = "AKQJT98765432"
HAND_CLASSES = ({rank * 2 for rank in RANKS} |
                {high + low + suffix for high, low in combinations(RANKS, 2) for suffix in "so"})
SB, BB, STACK_100BB = 50, 100, 10000
HEADER = ["river-gto-v1", f"mode custom 0 {BB}", "variant nlhe", "utility chip_ev"]
ALGORITHMS = ("cfr", "cfr_plus", "dcfr")


def chips(value):
    scaled = Decimal(str(value)) * BB
    assert scaled == scaled.to_integral_value(), value
    return int(scaled)


def parse_range(raw, complete=False):
    content = raw.strip().removesuffix(",")
    entries = [entry.split(":") for entry in content.split(",")] if content else []
    weights = {hand: Decimal(value) for hand, value in entries}
    assert len(weights) == len(entries), "duplicate hand class"
    assert weights.keys() <= HAND_CLASSES, weights.keys() - HAND_CLASSES
    assert all(0 <= value <= 1 for value in weights.values())
    assert not complete or weights.keys() == HAND_CLASSES, "missing class in 169-hand action table"
    return weights


def lookup_groups(fixture, family):
    groups, metadata, quick_start = defaultdict(dict), {}, {}
    path_prefix = family if family in RANGE_FAMILIES else f"qb_ranges/{family}"
    for name, raw in fixture["tables"].items():
        path = PurePosixPath(name)
        if not name.startswith(path_prefix + "/"):
            continue
        if path.name == "_meta.txt":
            metadata[str(path.parent)] = dict(line.split("=", 1) for line in raw.splitlines())
        elif family in RANGE_FAMILIES:
            assert path.stem.endswith("_range"), name
            groups[str(path.parent)][path.stem.removesuffix("_range")] = raw
        elif family == QB:
            *history, actor, action = path.stem.split("_")
            assert path.relative_to(path_prefix).parts[0] == actor, name
            key = tuple(history + [actor])
            assert action not in groups[key], name
            groups[key][action] = raw
        else:
            actor, action = path.stem.split("_")
            assert action in ("call", "call(1)", "raise"), name
            groups[str(path.parent), actor][action] = raw

    for index in fixture["quick_start"].values():
        for line in index.splitlines():
            row = json.loads(line, parse_float=Decimal)
            directories = {str(PurePosixPath(path).parent) for path in row["range_files"].values()}
            assert len(directories) == 1, row["scenario_id"]
            directory, = directories
            if directory.startswith(path_prefix + "/"):
                assert directory in groups and directory not in quick_start, directory
                assert {PurePosixPath(file).stem.removesuffix("_range")
                        for file in row["range_files"].values()} == groups[directory].keys(), directory
                quick_start[directory] = row

    found = (len(groups), sum(map(len, groups.values())), len(metadata), len(quick_start))
    assert found == INVENTORY[family], (family, found, INVENTORY[family])
    return groups, metadata, quick_start


def action_at_stack(action, stack):
    if action in ("Fold", "FOLD", "Check", "Call"):
        return action.lower(), 0
    assert action == "AllIn" or action.endswith("bb"), action
    return "raise_to", stack if action == "AllIn" else chips(action.removesuffix("bb"))


def ledger(seats, stack, steps, stopping_actor=None):
    """Track commitments with an independent set of players who must act."""
    live = set(range(len(seats)))
    pending = live.copy()
    paid = [0] * len(seats)
    paid[seats.index("SB")] = SB
    paid[seats.index("BB")] = BB
    price, actor = BB, 3 if len(seats) == 6 else 0
    plays = []

    def next_actor(after):
        if len(live) <= 1:
            return None
        clockwise = [*range(after + 1, len(seats)), *range(after + 1)]
        return next((seat for seat in clockwise if seat in pending), None)

    line = [*steps, (stopping_actor, None)] if stopping_actor else steps
    for pos, action in line:
        target = seats.index(pos)
        # Exports can omit folds before the next named player.
        while actor is not None and actor != target:
            plays.append((actor, "fold", 0))
            pending.remove(actor)
            live.remove(actor)
            actor = next_actor(actor)
        assert actor == target, (pos, action, plays)
        if action is None:
            break
        kind, amount = action_at_stack(action, stack)
        pending.remove(actor)
        if kind == "fold":
            live.remove(actor)
        elif kind == "check":
            assert paid[actor] == price
        elif kind == "call":
            assert paid[actor] < price
            paid[actor] = price
        else:
            assert price < amount <= stack
            paid[actor] = price = amount
            pending = {other for other in live if paid[other] < price}
        plays.append((actor, kind, amount))
        actor = next_actor(actor)
    return plays, paid, live, actor


def replay(cli, seats, stack, steps, ranges, stopping_actor=None, end_actions=()):
    plays, paid, live, actor = ledger(seats, stack, steps, stopping_actor)
    sb, bb = seats.index("SB"), seats.index("BB")
    first = 3 if len(seats) == 6 else 0
    postflop_first = bb if len(seats) == 2 else sb
    opening = [SB if i == sb else BB if i == bb else 0 for i in range(len(seats))]
    sizes = {amount for _, kind, amount in plays if kind == "raise_to"}
    sizes.update(amount for kind, amount in end_actions if kind == "raise_to")
    model = [
        *HEADER, f"state {first} {postflop_first} {BB} {BB} 0 {BB} 0 1 1", "board 0",
        *encode_seats([(stack - post, post, post, False) for post in opening], ranges),
        "sizes 0 " + " ".join(map(str, sorted(sizes))),
        f"posts 0 {sb} {bb} {SB} {BB}",
    ]
    model.extend(f"play {seat} {kind}" + (f" {amount}" if amount else "")
                 for seat, kind, amount in plays)
    result = run(cli, "replay", model)
    assert result["actor"] == actor and result["pot"] == sum(paid), (result["actor"], actor)
    assert result["current_bet"] == max(paid) and result["board"] == []
    assert [(s["behind"], s["committed"], s["street_committed"], s["folded"])
            for s in result["seats"]] == [(stack - pay, pay, pay, i not in live)
                                         for i, pay in enumerate(paid)]
    assert read_ranges(result["seats"]) == ranges, "replay changed a combo weight"
    return result


@lru_cache(maxsize=None)
def river_rank(hand, board):
    return rank_hand("nlhe", hand, board)


def showdown(cli, algorithm, seats, final, ranges):
    live = [i for i, seat in enumerate(final["seats"]) if not seat["folded"]]
    paid = [seat["committed"] for seat in final["seats"]]
    assert len(live) > 1 and len({paid[i] for i in live}) == 1, paid

    def compatible_seed(available, seen, depth=0):
        if depth == len(available):
            return []
        for hand in available[depth]:
            if seen.isdisjoint(hand):
                trailing = compatible_seed(available, seen.union(hand), depth + 1)
                if trailing is not None:
                    return [hand, *trailing]
        return None

    board = BOARD
    available = [sorted(hand for hand in ranges[i] if set(board).isdisjoint(hand)) for i in live]
    seed = compatible_seed(available, set(board))
    if seed is None:
        # An AA-only pair of ranges, for example, requires all four aces.
        seed = compatible_seed([sorted(ranges[i]) for i in live], set())
        if seed is None:
            return 0
        blocked = {card for hand in seed for card in hand}
        candidates = (*BOARD, *(card for card in DECK if card not in BOARD))
        board = tuple(card for card in candidates if card not in blocked)[:5]
        available = [sorted(hand for hand in ranges[i] if set(board).isdisjoint(hand)) for i in live]
    reduced = [{} for _ in seats]
    for i, hands, first in zip(live, available, seed):
        # Cover different parts of each range while bounding multiway products.
        for hand in (first, hands[len(hands) // 2], hands[-1]):
            reduced[i][hand] = ranges[i][hand]

    states = [(max(1, seat["behind"]) if i in live else seat["behind"], paid[i], 0, i not in live)
              for i, seat in enumerate(final["seats"])]
    first = seats.index("BB" if len(seats) == 2 else "SB")
    actor = min(live, key=lambda i: (i - first) % len(seats))
    model = [*HEADER, f"algorithm {algorithm}", "limits 1 1 100 100000000 10 1000",
             f"state {actor} {first} 0 {BB} 0 {BB} 0 1 1", "board 5 " + " ".join(board),
             *encode_seats(states, reduced)]
    solved = run(cli, "solve", model)

    total_weight, deals = 0.0, 0
    gross = [0.0] * len(seats)
    for hands in product(*(reduced[i].items() for i in live)):
        cards = {card for hand, _ in hands for card in hand}
        if len(cards) != 2 * len(live):
            continue
        weight = prod(weight for _, weight in hands)
        ranks = [river_rank(hand, board) for hand, _ in hands]
        winners = [i for i, rank in zip(live, ranks) if rank == max(ranks)]
        share, remainder = divmod(final["pot"], len(winners))
        for order, winner in enumerate(winners):
            gross[winner] += weight * (share + int(order < remainder))
        total_weight += weight
        deals += 1
    # The independent chip-EV oracle includes all folded contributions.
    expected = [win / total_weight - pay for win, pay in zip(gross, paid)]
    assert solved["joint_hands"] == deals
    vector(solved["expected_utility_by_seat"], expected, 1e-7)
    vector(solved["best_response_utility_by_seat"], expected, 1e-7)
    near(solved["nash_conv"], 0, 1e-7)
    return deals


def endpoint(cli, algorithm, family, path, tables, meta, index, stats):
    seats = SEATS[family]
    parts = PurePosixPath(path).parts[1:]
    if family == "6max_range":
        stack = STACK_100BB
    else:
        depth, *parts = parts
        stack = chips(depth.removesuffix("bb"))
    assert len(parts) % 2 == 0 and tables.keys() <= set(seats)
    steps = list(zip(parts[::2], parts[1::2]))
    if meta:
        steps = [tuple(step.split()) for step in meta["line"].split(" / ")]
    ranges = [expand(parse_range(tables[pos])) if pos in tables else {} for pos in seats]
    if index and family == "6max_range":
        # The Quick Start index identifies the two remaining players when
        # their preceding folder path ends before the other seats fold.
        _, _, _, actor = ledger(seats, stack, steps)
        while actor is not None and seats[actor] not in index["players"]:
            steps.append((seats[actor], "Fold"))
            _, _, _, actor = ledger(seats, stack, steps)
            stats["index_implied_folds"] += 1
    final = replay(cli, seats, stack, steps, ranges)
    live = {pos for pos, state in zip(seats, final["seats"]) if not state["folded"]}
    effective = min(state["behind"] for state in final["seats"] if not state["folded"])
    if index:
        game = index["game"]
        assert (game["players"], chips(game["sb"]), chips(game["bb"]), chips(game["stack"]),
                game["ante"], game["straddle"]) == (len(seats), SB, BB, stack, 0, 0)
        assert set(index["players"]) == live
        pot_delta = final["pot"] - chips(index["computed_flop_pot"])
        stack_delta = effective - chips(index["computed_flop_eff_stack"])
        # Published decimal bet labels and the rounded pot/stack fields can differ.
        assert abs(pot_delta) <= 10 and abs(stack_delta) <= 10, (pot_delta, stack_delta)
        stats["index_rounded"] += int(bool(pot_delta or stack_delta))
    if meta:
        assert set(meta["players"].split(",")) == live
        shadow = final["pot"] - chips(meta["pot_bb"]), effective - chips(meta["eff_bb"])
        assert all(abs(delta) <= 10 for delta in shadow), shadow
        stats["metadata_rounded"] += int(any(shadow))

    if final["actor"] is not None:
        stats["prefixes"] += 1
    elif not all(ranges[seats.index(pos)] for pos in live):
        stats["no_positive_range"] += 1
    else:
        deals = showdown(cli, algorithm, seats, final, ranges)
        if deals:
            stats["showdowns"] += 1
            stats["all_in_showdowns"] += int(effective == 0)
            stats["deals"] += deals
        else:
            stats["incompatible_ranges"] += 1


def legal_actions(result):
    return {(action["kind"], action["to"]) for action in result["legal_actions"]}


def lock_round_trip(cli, algorithm, tables):
    # This small preflop tree tests the policy interface. It does not substitute
    # a different game for the unknown upstream equilibrium.
    opponent = ("Kc", "Qd")
    ranges = {}
    expected = {}
    locks = []
    for hand, cards in policy_representatives(opponent):
        mass = sum(table[hand] for table in tables.values())
        assert mass <= Decimal("1.002"), (hand, mass)
        if mass == 0:
            continue
        ranges[cards] = float(mass)
        mix = {action: float(table[hand] / mass) for action, table in tables.items()}
        expected[cards] = mix
        choices = [f"raise_to:{amount}={weight}" if kind == "raise_to" else f"{kind}={weight}"
                   for (kind, amount), weight in mix.items()]
        locks.append(" ".join(["lock", "0", "-", "".join(cards), *choices]))
    if not expected:
        return 0

    raise_sizes = [str(amount) for kind, amount in tables if kind == "raise_to"]
    model = [*HEADER, f"algorithm {algorithm}", "limits 1 1 100 100000000 10 1000",
             "initial_street_only 1", "checkdown_exact 1", f"state 0 1 {BB} {BB} 0 {BB} 0 1 1",
             "board 0", "deck 5 " + " ".join(BOARD), "raises 0 1",
             "sizes 0 " + " ".join(raise_sizes),
             *encode_seats([(STACK_100BB - SB, SB, SB, False),
                            (STACK_100BB - BB, BB, BB, False)], [ranges, {opponent: 1}]), *locks]
    result = run(cli, "solve", model)
    root_rows = {tuple(sorted(row["hand"])): row for row in result["strategy"]
                 if row["seat"] == 0 and row["history"] == ""}
    assert root_rows.keys() == expected.keys(), (len(root_rows), len(expected))
    for cards, mix in expected.items():
        actual = {(action["kind"], action["to"]): action["probability"]
                  for action in root_rows[cards]["actions"]}
        assert mix.keys() <= actual.keys(), (cards, mix, actual)
        for action, probability in actual.items():
            near(probability, mix.get(action, 0), 1e-12)
    return len(expected)


@lru_cache(maxsize=None)
def policy_representatives(opponent):
    available = [card for card in DECK if card not in (*BOARD, *opponent)]
    representatives = {}
    for a, b in combinations(available, 2):
        suffix = "" if a[0] == b[0] else "s" if a[1] == b[1] else "o"
        representatives.setdefault(b[0] + a[0] + suffix, tuple(sorted((a, b))))
    assert representatives.keys() == HAND_CLASSES
    return tuple(sorted(representatives.items()))


def qb_case(cli, algorithm, history, raw_actions, stats):
    seats = SEATS["6max_range"]
    actor = history[-1]
    previous = history[:-1]
    steps = list(zip(previous[::2], previous[1::2]))
    assert len(previous) % 2 == 0 and "FOLD" in raw_actions
    actions = {action_at_stack(action, STACK_100BB): parse_range(raw, complete=True)
               for action, raw in raw_actions.items()}
    assert len(actions) == len(raw_actions), history
    result = replay(cli, seats, STACK_100BB, steps, [{} for _ in seats], actor, actions)
    assert actions.keys() <= legal_actions(result), (actions.keys(), legal_actions(result))
    if actions.keys() != legal_actions(result):
        stats["unlisted_legal_actions"] += 1
    masses = [sum(table[hand] for table in actions.values()) for hand in HAND_CLASSES]
    if any(0 < mass < Decimal(".995") for mass in masses):
        stats["partial_mass"] += 1
    stats["hand_rows"] += lock_round_trip(cli, algorithm, actions)
    stats["zero_mass_rows"] += masses.count(0)


PIO_POSITIONS = {"LJ": "UTG", "HJ": "MP", "CO": "CO", "B": "BTN", "SB": "SB", "BB": "BB"}
# The Pio export gives ordinals, not chip amounts. These increasing test sizes
# only exercise the order and kind of actions.
PIO_LEVELS = {"2bets": "3bb", "3bets": "9bb", "4bets": "22bb", "5bets": "50bb", "6bets": "100bb"}


def pio_case(cli, key, tables, stats):
    directory, actor = key
    seats = SEATS["6max_range"]
    abstract_actions = {**PIO_LEVELS, "calls": "Call", "folds": "Fold"}
    steps = []
    raises = 0
    for token in PurePosixPath(directory).parts[2:]:
        pos = token.rstrip("0123456789abcdefghijklmnopqrstuvwxyz")
        action = token[len(pos):]
        steps.append((PIO_POSITIONS[pos], abstract_actions[action]))
        raises += int(action in PIO_LEVELS)
    actor = PIO_POSITIONS[actor]
    next_raise = action_at_stack(PIO_LEVELS[f"{raises + 2}bets"], STACK_100BB)
    for action, raw in tables.items():
        ranges = [{} for _ in seats]
        ranges[seats.index(actor)] = expand(parse_range(raw, complete=True))
        result = replay(cli, seats, STACK_100BB, steps, ranges, actor, [next_raise])
        legal = legal_actions(result)
        expected_action = next_raise if action == "raise" else ("call", 0)
        assert expected_action in legal, (action, legal)
        stats["tables"] += 1


def test_family(cli, family, algorithm):
    with gzip.open(FIXTURE, "rt", encoding="ascii") as input_file:
        fixture = json.load(input_file)
    assert fixture["revision"] == REVISION
    known_files = sum(tables + metadata for _, tables, metadata, _ in INVENTORY.values())
    assert len(fixture["tables"]) == known_files
    assert fixture["quick_start"].keys() == {"6max", "spin_go_hu", "spin_go_3h"}
    groups, metadata, quick_start = lookup_groups(fixture, family)
    stats = Counter()
    for key in sorted(groups):
        try:
            if family == QB:
                qb_case(cli, algorithm, key, groups[key], stats)
            elif family == PIO:
                pio_case(cli, key, groups[key], stats)
            else:
                endpoint(cli, algorithm, family, key, groups[key], metadata.get(key),
                         quick_start.get(key), stats)
        except (AssertionError, ValueError, KeyError, IndexError) as error:
            raise AssertionError(f"{family} / {key}: {error}") from error
    assert +stats == Counter(EXPECTED_COVERAGE[family]), (stats, EXPECTED_COVERAGE[family])
    stats["nodes"] = len(groups)
    print(f"{family} / {algorithm}: " +
          " ".join(f"{key}={value}" for key, value in sorted(stats.items())))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("cli", type=Path)
    parser.add_argument("--family", required=True, choices=FAMILIES)
    parser.add_argument("--algorithm", choices=ALGORITHMS, default="cfr_plus")
    args = parser.parse_args()
    test_family(args.cli.resolve(), args.family, args.algorithm)
