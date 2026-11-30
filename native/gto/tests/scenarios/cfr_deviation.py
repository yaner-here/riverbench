"""Identify single-information-set deviations in the case 12 and 21 CLI policies.

Run: python3 tests/scenarios/cfr_deviation.py --case 12 --policy 12.policy.json
The JSON report expresses all root gains in chips per hand. Conditional EVs are
given for reaching the specified public action history with the specified hand.
"""
import argparse
from collections import defaultdict
from fractions import Fraction
import json
import math
from pathlib import Path
import sys

from original_fixtures import fixture_path
from sequence_policy import exported_policy

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "math-oracles"))
from sequence_oracle import Game


def check_close(actual, expected, label):
    if not math.isclose(float(actual), float(expected), rel_tol=0, abs_tol=1e-8):
        raise ValueError(f"{label}: {float(actual)} differs from {float(expected)}")


def realization_weights(game, policy):
    """Probability of each action sequence from its owner's strategy alone."""
    weights = {}
    for seat, infos in game.order.items():
        own = [1.] * game.count[seat]
        for info in infos:
            probabilities = policy[seat, info['history'], info['hand']]
            for seq, probability in zip(info['seq'], probabilities):
                own[seq] = own[info['parent']] * float(probability)
        weights[seat] = own
    return weights


def audit_seat(game, seat, policy, weights, rows, base_ev, best_response_ev):
    counterfactual = [0.] * game.count[seat]
    seat_index = game.players.index(seat)
    for sequences, payoffs in game.terms.items():
        opponents = math.prod(weights[p][s] for p, s in zip(game.players, sequences) if p != seat)
        counterfactual[sequences[seat_index]] += opponents * float(payoffs[seat])

    response = counterfactual.copy()
    by_hand = defaultdict(float)
    by_street = defaultdict(float)
    maximum = None
    for info in reversed(game.order[seat]):
        history, hand = info['history'], info['hand']
        probabilities = [float(x) for x in policy[seat, history, hand]]
        action_values = [counterfactual[s] for s in info['seq']]
        response_values = [response[s] for s in info['seq']]
        best_action = max(range(len(action_values)), key=action_values.__getitem__)
        mixed = sum(p*v for p, v in zip(probabilities, action_values))
        parent = info['parent']
        counterfactual[parent] += mixed
        response[parent] += max(response_values)

        # These local terms telescope to the full unilateral BR improvement.
        own_reach = weights[seat][parent]
        contribution = own_reach * (max(response_values) - sum(
            p*v for p, v in zip(probabilities, response_values)))
        by_hand[hand] += contribution
        by_street['river' if 'deal:' in history else 'turn'] += contribution

        # Here all later decisions retain the original policy.
        gain = own_reach * (action_values[best_action] - mixed)
        if gain > 0 and (maximum is None or gain > maximum['root_gain']):
            row = rows[seat, history, frozenset((hand[:2], hand[2:]))]
            reach = row['reach']
            if reach <= 0:
                raise ValueError(f"positive gain at unreachable information set {seat, history, hand}")
            conditional = [v * own_reach / reach for v in action_values]
            cli_values = {
                (f"raise_to:{a['to']}" if a['kind'] == 'raise_to' else a['kind']): a['conditional_ev']
                for a in row['actions']
            }
            for action, value in zip(info['actions'], conditional):
                check_close(value, cli_values[action], f"conditional EV {seat, history, hand, action}")
            maximum = dict(history=history, hand=hand, actions=info['actions'],
                           probabilities=probabilities, conditional_ev=conditional,
                           replacement=info['actions'][best_action], reach=reach, root_gain=gain)

    check_close(counterfactual[0], base_ev, 'sequence policy EV')
    check_close(response[0], best_response_ev, 'sequence BR EV')
    check_close(sum(by_hand.values()), best_response_ev - base_ev, 'additive attribution')
    if maximum is not None:
        # Independently recompute the entire changed profile using rational arithmetic.
        changed = policy.copy()
        chosen = maximum['replacement']
        changed[seat, maximum['history'], maximum['hand']] = [
            Fraction(action == chosen) for action in maximum['actions']]
        ev, _ = game.eval(changed)
        check_close(ev[seat] - base_ev, maximum['root_gain'], 'single replacement root EV delta')
        maximum['verified_root_ev'] = float(ev[seat])
    return dict(gain_by_hand=dict(by_hand), gain_by_street=dict(by_street), best_single_node=maximum)


def compare_node(game, policy, rows, ev, seat, hand, history):
    """Re-evaluate each pure action while keeping every other decision fixed."""
    cards = frozenset((hand[:2], hand[2:]))
    row = rows.get((seat, history, cards))
    if row is None:
        raise ValueError(f"unknown seat, hand or public history: {seat}, {hand}, {history}")
    if (history, hand) not in game.info[seat]:
        hand = hand[2:] + hand[:2]
    key = seat, history, hand
    info = game.info[seat][history, hand]
    pure = dict(policy)
    actions = []
    for index, action in enumerate(info['actions']):
        pure[key] = [Fraction(i == index) for i in range(len(info['actions']))]
        changed_ev, _ = game.eval(pure)
        actions.append(dict(action=action, probability=float(policy[key][index]),
                            root_ev=float(changed_ev[seat]), root_gain=float(changed_ev[seat] - ev[seat])))
    return dict(seat=seat, hand=key[2], history=history, reach=row['reach'],
                original_root_ev=float(ev[seat]), actions=actions)


def analyze(case, solved, node=None):
    game = Game(fixture_path(case, "spot"))
    policy = exported_policy(game, solved['strategy'])
    rows = {(r['seat'], r['history'], frozenset(r['hand'])): r for r in solved['strategy']}
    weights = realization_weights(game, policy)
    ev, br = game.eval(policy)
    nash_conv = sum(br) - sum(ev)
    check_close(nash_conv, solved['nash_conv'], 'NashConv')
    seats = []
    for seat in range(game.n):
        check_close(ev[seat], solved['expected_utility_by_seat'][seat], f'seat {seat} EV')
        check_close(br[seat], solved['best_response_utility_by_seat'][seat], f'seat {seat} BR')
        report = dict(seat=seat, ev=float(ev[seat]), br=float(br[seat]), gain=float(br[seat]-ev[seat]))
        if seat in game.players:
            report.update(audit_seat(game, seat, policy, weights, rows, ev[seat], br[seat]))
        seats.append(report)
    result = dict(case=case, algorithm=solved['algorithm'], iterations=solved['iterations'],
                  nash_conv=float(nash_conv), seats=seats)
    if node is not None:
        seat, hand, history = node
        result['selected_node'] = compare_node(game, policy, rows, ev, int(seat), hand, history)
    return result


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--case', type=int, choices=[12, 21], required=True)
    parser.add_argument('--policy', type=Path, required=True, help='JSON from river-gto solve')
    parser.add_argument('--node', nargs=3, metavar=('SEAT', 'HAND', 'HISTORY'),
                        help='also compare every pure action at this decision in the supplied strategy')
    args = parser.parse_args()
    print(json.dumps(analyze(args.case, json.loads(args.policy.read_text()), args.node), indent=2, allow_nan=False))
