"""Regression cases for pot eligibility, odd chips and ante-only PKO eliminations."""
import json
from pathlib import Path
import subprocess
import sys

from blackbox import vector


def verify(cli, utility, hands, expected):
    # Total stacks 100/100/1. The last player has contributed only the ante.
    lines = [
        "river-gto-v1", "variant nlhe", f"utility {utility}", "prizes 201",
        "bounties 1 0 0 0 20", "limits 2 1 1000 10000 32 10",
        "state 0 0 0 1 0 1 0 1 1", "board 5 2c 3d 7h 8s 9c",
        "seats 3",
    ]
    for seat, hand in enumerate(hands):
        commitment = "90 10 0 0" if seat < 2 else "0 1 0 1"
        lines.extend([f"seat {commitment} 0 -1 1", f"hand 1 {hand}"])
    lines.append("raises 3 0")
    check_ev(cli, lines, expected)


def check_ev(cli, lines, expected):
    run = subprocess.run([cli, "solve", "-"], input="\n".join(lines) + "\n",
                         capture_output=True, text=True, check=True)
    result = json.loads(run.stdout)
    for key in ("expected_utility_by_seat", "best_response_utility_by_seat"):
        actual = result[key]
        vector(actual, expected, 1e-10)


def split_pot(cli, commitments, dead, folded, expected, rake=0):
    hands = ["As Ah", "Ad Ac", "Qs Qh", "Js Jh", "Ks Kh"]
    lines = ["river-gto-v1", "variant nlhe", "utility chip_ev",
             "state 0 0 0 1 0 1 0 1 1", "board 5 2c 3d 7h 8s 9c",
             f"rake 1 1 {rake} 0", f"seats {len(commitments)}"]
    for i, contribution in enumerate(commitments):
        behind = 20 if i < 2 else 0
        lines.extend([f"seat {behind} {contribution} 0 {dead[i]} {int(i in folded)} -1 1",
                      f"hand 1 {hands[i]}"])
    lines.append("raises 3 0")
    check_ev(cli, lines, expected)


if __name__ == "__main__":
    cli = Path(sys.argv[1]).resolve()
    for utility in ("chip_ev_pko", "pko"):
        verify(cli, utility, ["As Ah", "Ks Kh", "Qs Qh"], [31, -10, -1])
        verify(cli, utility, ["As Ah", "Ad Ac", "Qs Qh"], [11, 10, -1])
        verify(cli, utility, ["Ks Kh", "Qs Qh", "As Ah"], [10, -10, 0])
    print("6 ante-only all-in bounty checks passed")
    # Same two players contest the entire ten-chip pot.
    split_pot(cli, [3, 3, 2, 1, 1], [0]*5, {2, 3, 4}, [2, 2, -2, -1, -1])
    # Refund the unique top layer before taxing the contested ten chips.
    split_pot(cli, [5, 3, 2, 1, 1], [0]*5, {2, 3, 4}, [2, 1, -2, -1, -1], rake=1)
    # The short stack can win the five-chip main pot, but not the three-chip side pot.
    split_pot(cli, [2, 2, 1, 2, 1], [0]*5, {3, 4}, [3, 1, -1, -2, -1])
    # An ante-only player can win the one dead chip, not the five live chips.
    split_pot(cli, [2, 2, 1, 1], [0, 0, 0, 1], {2}, [2, 0, -1, -1])
    print("4 pot eligibility and odd-chip checks passed")
