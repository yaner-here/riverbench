"""Verify a 169-class preflop strategy against an exact checkdown equilibrium."""
import argparse
from fractions import Fraction
import hashlib
from itertools import product
import json
from math import comb
from pathlib import Path
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[2]
sys.path[:0] = [str(ROOT / "math-oracles"), str(ROOT / "tests/cli")]
from blackbox import RANK, near, vector
from sequence_oracle import read

EXAMPLES = ROOT / "tests/examples/preflop"
CERTIFICATES = ROOT / "math-oracles/certificates"
CASES = {
    "btn-bb-169": {"AdAs", "JcQc", "KcKd"},
    "straddle-defense-169": {"KcKd", "JcQc", "6h8d"},
    "five-bet-169": {"4s5h", "JcQc", "9sAc"},
}
ITERATIONS = {"cfr": 16384, "cfr_plus": 4096, "dcfr": 4096}
TOLERANCE = .01
RANKS = RANK[::-1]
CLASSES = [a + b + "s" if i < j else b + a + "o" if i > j else a + b
           for i, a in enumerate(RANKS) for j, b in enumerate(RANKS)]


def classify(hand):
    first, second = sorted(hand, key=lambda card: RANKS.index(card[0]))
    suffix = "" if first[0] == second[0] else "s" if first[1] == second[1] else "o"
    return first[0] + second[0] + suffix


def aggregate(strategy, reach, actions):
    values = {hand: dict.fromkeys(actions, 0) for hand in CLASSES}
    mass = dict.fromkeys(CLASSES, 0)
    for hand, actions in strategy.items():
        name = classify(hand)
        weight = reach[hand]
        mass[name] += weight
        for action, probability in actions.items():
            values[name][action] += weight * probability
    assert all(weight > 0 for weight in mass.values())
    return {hand: {a: float(v / mass[hand]) for a, v in values[hand].items()} for hand in CLASSES}


def exact_equilibrium(oracle, model, opponent_calls, actions):
    hero = model["actor"]
    assert model["board"] == []
    opponent, = (i for i, (seat, _) in enumerate(model["seats"]) if not seat[4] and i != hero)
    assert opponent == 0
    btn_seat, btn_range = model["seats"][opponent]
    bb_seat, bb_range = model["seats"][hero]
    btn_hands = {tuple(sorted(hand)): weight for weight, hand in btn_range}
    bb_hands = {tuple(sorted(hand)) for weight, hand in bb_range if weight == 1}
    assert len(bb_hands) == comb(52, 2) == len(bb_range)
    assert opponent_calls < {"".join(hand) for hand in btn_hands}
    pairs = {("".join(bb), "".join(btn)): (bb, btn) for bb, btn in product(sorted(bb_hands), btn_hands)
             if set(bb).isdisjoint(btn)}
    text = "".join(f"{bb} {btn}\n" for bb, btn in pairs)
    runs = subprocess.check_output([oracle, "--heads-up-deck", *model["deck"]],
                                   input=text, text=True, timeout=60)
    bb_paid, open_to = bb_seat[1], btn_seat[1]
    raise_to, = model["menu"][0, "sizes"]
    dead = sum(seat[1] for seat, _ in model["seats"] if seat[4])
    call_pot, raised_pot = 2 * open_to + dead, 2 * raise_to + dead
    matchups = {hand: {} for hand in bb_hands}
    for line in runs.splitlines():
        bb_cards, btn_cards, *counts = line.split()
        bb, btn = pairs.pop((bb_cards, btn_cards))
        win, tie, loss = map(int, counts)
        n = comb(len(set(model["deck"]).difference(bb, btn)), 5)
        assert min(win, tie, loss) >= 0 and win + tie + loss == n
        # BTN receives the odd chip in tied pots.
        call = Fraction(call_pot * win + (call_pot // 2) * tie, n) - open_to
        raised = Fraction(raised_pot * win + (raised_pot // 2) * tie, n) - raise_to
        matchups[bb][btn] = (call, raised)
    assert not pairs

    response_gains = dict.fromkeys(btn_hands, Fraction(0))
    raise_reach = dict.fromkeys(btn_hands, 0)
    strategy, reach = {}, {}
    bb_gain = Fraction(0)
    for bb, opponents in sorted(matchups.items()):
        reach[bb] = weight = sum(btn_hands[btn] for btn in opponents)
        assert weight > 0
        fold = -bb_paid * weight
        call = sum(btn_hands[btn] * values[0] for btn, values in opponents.items())
        raised = sum(btn_hands[btn] * (values[1] if "".join(btn) in opponent_calls else open_to + dead)
                     for btn, values in opponents.items())
        payoffs = dict(zip(actions, (fold, call, raised)))
        selected = max(payoffs, key=payoffs.get)
        assert list(payoffs.values()).count(payoffs[selected]) == 1, bb
        strategy[bb] = {action: int(action == selected) for action in actions}
        bb_gain += payoffs[selected]
        if selected == f"raise_to:{raise_to}":
            for btn, (_, bb_payoff) in opponents.items():
                response_gains[btn] += dead + open_to - bb_payoff
                raise_reach[btn] += 1
    # Both players strictly prefer their specified actions at every reached
    # information set. An alternative equilibrium must be a best response too.
    for btn, gain in response_gains.items():
        assert raise_reach[btn] > 0 and gain != 0
        assert (gain > 0) == ("".join(btn) in opponent_calls), (btn, gain)
    assert {a for mix in strategy.values() for a, prob in mix.items() if prob == 1} == set(actions)
    bb_ev = bb_gain / sum(reach.values())
    ev = [-seat[1] for seat, _ in model["seats"]]
    ev[hero], ev[opponent] = bb_ev, dead - bb_ev
    return strategy, reach, list(map(float, ev)), sum(map(len, matchups.values()))


def check_replay(cli, path, model, actions):
    replay = json.loads(subprocess.check_output([cli, "replay", path], timeout=15))
    assert replay["actor"] == model["actor"] and replay["board"] == []
    for actual, key in (("current_bet", "price"), ("last_full_raise", "inc"),
                        ("raises_this_street", "count")):
        assert replay[actual] == model[key]
    fields = ("behind", "committed", "street_committed", "dead_committed", "folded", "last_acted_price")
    expected = [[*seat[:5], None if seat[5] < 0 else seat[5]] for seat, _ in model["seats"]]
    assert [[s[key] for key in fields] for s in replay["seats"]] == expected
    assert tuple(action_name(action) for action in replay["legal_actions"]) == actions


def action_name(action):
    return f"raise_to:{action['to']}" if action["kind"] == "raise_to" else action["kind"]


def check(cli, path, hero, actions, algorithm, exact, reach, ev, worlds, expected):
    iterations = ITERATIONS[algorithm]
    result = json.loads(subprocess.check_output(
        [cli, "solve", path, "--algorithm", algorithm, "--iterations", str(iterations), "--timing"],
        timeout=240))
    assert result["iterations"] == iterations and result["algorithm"] == algorithm
    assert result["joint_hands"] == worlds
    vector(result["expected_utility_by_seat"], ev, .005)
    assert 0 <= result["nash_conv"] <= .005
    total = sum(reach.values())
    observed, observed_reach = {}, {}
    combo_error = 0.0
    for row in result["strategy"]:
        if row["history"]:
            continue
        hand = tuple(sorted(row["hand"]))
        assert row["seat"] == hero and hand not in observed
        near(row["reach"], reach[hand] / total, 1e-12)
        observed_reach[hand] = row["reach"]
        mix = {action_name(a): a["probability"] for a in row["actions"]}
        assert len(mix) == len(row["actions"]) and mix.keys() == set(actions)
        assert all(0 <= p <= 1 for p in mix.values())
        near(sum(mix.values()), 1, 1e-12)
        for action, p in mix.items():
            error = abs(p - exact[hand][action])
            assert error <= TOLERANCE, (hand, action, exact[hand][action], p)
            combo_error = max(combo_error, error)
        observed[hand] = mix
    assert observed.keys() == exact.keys()
    actual = aggregate(observed, observed_reach, actions)
    class_error = 0.0
    for hand, mix in actual.items():
        for action, p in mix.items():
            error = abs(p - expected[hand][action])
            assert error <= TOLERANCE, (hand, action, expected[hand][action], p)
            class_error = max(class_error, error)
    print(json.dumps(dict(case=path.name.removesuffix(".spot.gto"), algorithm=algorithm,
                          iterations=iterations, hand_classes=len(actual),
                          combos=len(observed), max_class_error_pp=100 * class_error,
                          max_combo_error_pp=100 * combo_error, timing=result["timing"])))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("cli", type=Path)
    parser.add_argument("oracle", type=Path)
    parser.add_argument("--case", choices=CASES, default="btn-bb-169")
    parser.add_argument("--algorithm", choices=ITERATIONS, default="cfr_plus")
    parser.add_argument("--refresh", action="store_true", help="regenerate the exact 169-class answer")
    args = parser.parse_args()
    path = EXAMPLES / f"{args.case}.spot.gto"
    answer = CERTIFICATES / f"{args.case}.json"
    model = read(path)
    raise_to, = model["menu"][0, "sizes"]
    actions = ("fold", "call", f"raise_to:{raise_to}")
    strategy, reach, ev, worlds = exact_equilibrium(args.oracle.resolve(), model, CASES[args.case], actions)
    input_sha256 = hashlib.sha256(path.read_bytes().replace(b"\r\n", b"\n")).hexdigest()
    reference = dict(input_sha256=input_sha256, rank_order=RANKS, combos=len(strategy),
                     joint_hands=worlds, ev_by_seat=ev, strategy=aggregate(strategy, reach, actions))
    if args.refresh:
        answer.write_text(json.dumps(reference, indent=2, allow_nan=False) + "\n", encoding="utf-8")
    else:
        expected = json.loads(answer.read_text(encoding="utf-8"))
        assert expected == reference
        if args.case != "btn-bb-169":
            check_replay(args.cli.resolve(), EXAMPLES / f"{args.case}.replay.gto", model, actions)
        check(args.cli.resolve(), path, model["actor"], actions, args.algorithm,
              strategy, reach, ev, worlds, expected["strategy"])
