"""Paths for the numbered original benchmark hands."""
from pathlib import Path

EXAMPLES = Path(__file__).resolve().parents[2] / "tests/examples"
HANDS = (
    "preflop/hand-01-2p-facing-5bet-shove",
    "preflop/hand-02-3p-short-stack-reshove",
    "preflop/hand-03-4p-straddle-squeeze",
    "preflop/hand-04-6p-short-stack-jam",
    "preflop/hand-05-8p-straddle-squeeze",
    "flop/hand-06-2p-flop-donk-bet",
    "flop/hand-07-3p-3bet-pot-short-call",
    "flop/hand-08-4p-cbet-facing-shove",
    "flop/hand-09-6p-limp-reraise-pot",
    "flop/hand-10-8p-straddle-pot-shove",
    "turn/hand-11-2p-turn-donk-bet",
    "turn/hand-12-3p-turn-bet-and-raise",
    "turn/hand-13-4p-turn-donk-shove",
    "turn/hand-14-6p-monotone-flop-to-turn-shove",
    "turn/hand-15-8p-turn-check-raise-shove",
    "river/hand-16-2p-river-bluff",
    "river/hand-17-3p-river-reraise",
    "river/hand-18-4p-three-heart-river",
    "river/hand-19-6p-straight-texture-river",
    "river/hand-20-8p-double-paired-river",
    "turn/hand-21-6p-limped-turn",
)


def fixture_path(number, kind, root=EXAMPLES):
    return root / f"{HANDS[number - 1]}.{kind}.gto"
