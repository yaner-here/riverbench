"""Direct payoff oracle for a 14-deal river game with a raise and a reraise.

The ordered private-hand strengths and chip payoffs below are independent of
the native tree builder and hand evaluator. Compare the entire returned policy.
"""
import json
import subprocess
import sys

exe, fixture = sys.argv[1:3]
hero = [('Js Tc', 2, 7), ('Ad Ah', 3, 4), ('8d 8h', 1, 5), ('4s 4h', 4, 1)]
villain = [('Qs Qc', 3, 3), ('6h 5d', 2, 6), ('Js Jh', 4, 2), ('As Ad', 1, 4)]
# Compatible deal weights sum to 89 after removing the two blocked pairs.
worlds = [(x, y, w1*w2/89, (r1 > r2) - (r1 < r2))
          for x, w1, r1 in hero for y, w2, r2 in villain
          if not set(x.split()) & set(y.split())]
keys = {(seat, hist, hand): n for groups in [
    [(0, '', h, 2) for h, _, _ in hero],
    [(1, '0:raise_to:10', h, 3) for h, _, _ in villain],
    [(0, '0:raise_to:10/1:raise_to:30', h, 2) for h, _, _ in hero],
] for seat, hist, hand, n in groups}

def vector():
    return {k: [0.] * n for k, n in keys.items()}

def dot(a, b):
    return sum(x*y for x, y in zip(a, b))

def normalize(values):
    pos = [max(0, x) for x in values]
    return [x/sum(pos) for x in pos] if sum(pos) else [1/len(pos)]*len(pos)

def solve(algorithm, times):
    regrets, average = vector(), vector()
    for t in range(1, times + 1):
        for target in ((0, 1) if algorithm != 'dcfr' else (None,)):
            sigma = {k: normalize(r) for k, r in regrets.items()}
            delta = vector()
            weight = t if algorithm == 'cfr_plus' else t*t if algorithm == 'dcfr' else 1

            def add(key, values, chance, opp, own):
                expected = dot(values, sigma[key])
                for a, value in enumerate(values):
                    if target is None or target == key[0]:
                        delta[key][a] += chance * opp * (value - expected)
                    averaging_seat = 1 - target if algorithm == 'cfr_plus' else target
                    if averaging_seat is None or averaging_seat == key[0]:
                        average[key][a] += weight * chance * own * sigma[key][a]

            for x, y, chance, winner in worlds:
                root, response, reraise = (0, '', x), (1, '0:raise_to:10', y), (0, '0:raise_to:10/1:raise_to:30', x)
                raise_values = [-20, 40*winner]
                after_raise = dot(raise_values, sigma[reraise])
                after_bet = [10, 20*winner, after_raise]
                add(reraise, raise_values, chance, sigma[response][2], sigma[root][1])
                add(response, [-v for v in after_bet], chance, sigma[root][1], 1)
                add(root, [10*winner, dot(after_bet, sigma[response])], chance, 1, 1)
            for key, row in regrets.items():
                if target is not None and target != key[0]:
                    continue
                for a in range(len(row)):
                    row[a] += delta[key][a]
                    if abs(row[a]) < 1e-13:
                        row[a] = 0.0
                    if algorithm == 'cfr_plus':
                        row[a] = max(0, row[a])
                    elif algorithm == 'dcfr':
                        row[a] *= t**1.5/(t**1.5+1) if row[a] >= 0 else .5
    return {k: normalize(v) for k, v in average.items()}

for algorithm in ('cfr', 'cfr_plus', 'dcfr'):
    error = 0.
    for times in (1, 2, 4, 8, 16, 32, 64):
        ref = solve(algorithm, times)
        result = json.loads(subprocess.check_output([exe, 'solve', fixture, '--algorithm', algorithm, '--iterations', str(times)]))
        actual = {(r['seat'], r['history'], frozenset(r['hand'])): [a['probability'] for a in r['actions']]
                  for r in result['strategy']}
        error = max(error, *(abs(a-b) for (s, hist, h), row in ref.items()
                            for a, b in zip(row, actual[s, hist, frozenset(h.split())])))
    print(f'{algorithm}: 7 checkpoints, 32 action probabilities each, max abs error {error:.3g}')
    assert error < 1e-10

result = json.loads(subprocess.check_output([exe, 'solve', fixture.replace('river-lp-blockers', 'polarized-bet-10'),
                                             '--algorithm', 'cfr_plus', '--iterations', '1']))
for row in result['strategy']:
    if not row['history']:
        assert row['actions'][1]['probability'] == 1., row
