"""Enumerate pure contingent plans independently of CFR to verify a check-raise tree."""
from itertools import product

from blackbox import make_text, near, rank_hand, run, vector

BOARD = ["2c", "3d", "7h", "8s", "9c"]
HANDS = [[(["As", "Ah"], 2), (["6h", "6d"], 1)], [(["Ks", "Kh"], 1), (["5h", "5d"], 4)]]
# Every branch is specified here before reading any solver output.
TREE = {
    "": (0, ("check", "raise_to:10")),
    "0:check": (1, ("check", "raise_to:10")),
    "0:raise_to:10": (1, ("fold", "call", "raise_to:20")),
    "0:check/1:raise_to:10": (0, ("fold", "call", "raise_to:20")),
    "0:raise_to:10/1:raise_to:20": (0, ("fold", "call")),
    "0:check/1:raise_to:10/0:raise_to:20": (1, ("fold", "call")),
}


def check(cli, path):
    text = make_text("nlhe", BOARD, BOARD, HANDS).replace(
        "raises 3 0", "raises 3 2\nbets 3 10\nsizes 3 20")
    path.write_text(text, encoding="utf-8")
    for mode in ("solve", "compact"):
        for iterations in (1, 3, 23):
            result = run(cli, mode, path, "--iterations", str(iterations))
            pi = {}
            for row in result["strategy"]:
                pi[tuple(sorted(row["hand"])), row["history"]] = {
                    (f"raise_to:{a['to']}" if a["kind"] == "raise_to" else a["kind"]): a["probability"]
                    for a in row["actions"]}
            def visit(private, rating, hist="", paid=(10, 10), own=None, plan=None):
                actor, acts = TREE[hist]
                strategy = pi[tuple(sorted(private[actor])), hist]
                if set(strategy) != set(acts):
                    raise AssertionError(f"unexpected public action menu at {hist}: {strategy}")
                score = 0.
                for act in acts:
                    freq = float(plan[hist] == act) if own == actor else strategy[act]
                    if freq == 0:
                        continue
                    if act == "fold":
                        value = -paid[0] if actor == 0 else paid[1]
                    else:
                        invested = list(paid)
                        if act.startswith("raise_to:"):
                            invested[actor] = 10 + int(act.split(":")[1])
                        if act == "call":
                            invested[actor] = invested[1 - actor]
                        step = f"{actor}:{act}"
                        child = f"{hist}/{step}" if hist else step
                        if child in TREE:
                            value = visit(private, rating, child, invested, own, plan)
                        else:
                            value = (invested[1] if rating[0] > rating[1] else
                                     -invested[0] if rating[1] > rating[0] else
                                     (sum(invested) / 2 - invested[0]))
                    score += freq * value
                return score
            deals = []
            for a, wa in HANDS[0]:
                for b, wb in HANDS[1]:
                    deals.append(((a, b), [rank_hand("nlhe", tuple(h), tuple(BOARD)) for h in (a, b)], wa*wb/15))
            value = sum(w * visit(cards, ranks) for cards, ranks, w in deals)
            br = []
            for seat in range(2):
                nodes = [h for h, (i, _) in TREE.items() if i == seat]
                plans = [dict(zip(nodes, acts)) for acts in product(*(TREE[h][1] for h in nodes))]
                br.append(sum(max(sum(w * (1 if seat == 0 else -1) * visit(cards, ranks, own=seat, plan=plan)
                                      for cards, ranks, w in deals if cards[seat] == hand)
                                  for plan in plans) for hand, _ in HANDS[seat]))
            vector(result["expected_utility_by_seat"], [value, -value])
            vector(result["best_response_utility_by_seat"], br)
            near(result["nash_conv"], sum(br))
    print("PASS 6 two-sided check/raise trees against exhaustive information-set pure-plan best responses")
