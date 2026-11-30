"""Convert exported combo probabilities into the independent sequence-form representation."""
from fractions import Fraction


def exported_policy(game, rows):
    rows = {(r["seat"], r["history"], frozenset(r["hand"])): r for r in rows}
    policy = {}
    for seat, infos in game.order.items():
        for info in infos:
            hand = info["hand"]
            row = rows.pop((seat, info["history"], frozenset((hand[:2], hand[2:]))))
            by_action = {(f"raise_to:{a['to']}" if a["kind"] == "raise_to" else a["kind"]):
                         Fraction(str(a["probability"])) for a in row["actions"]}
            assert set(by_action) == set(info["actions"])
            probs = [by_action[a] for a in info["actions"]]
            mass = sum(probs)
            assert abs(mass - 1) <= 1e-12 and min(probs) >= 0
            # Convert rounded JSON decimal outputs to an exact probability vector.
            policy[seat, info["history"], hand] = [p/mass for p in probs]
    assert not rows
    return policy
