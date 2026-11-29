# RiverBench native poker solver

Build with CMake 3.16 or later and a C++17 compiler. The library and CLI use the C++ standard library and native threads at runtime. The build includes the [bundled exact arithmetic headers](third_party/README.md) for ambiguous regret updates.

```sh
cmake -S native/gto -B build/gto -DCMAKE_BUILD_TYPE=Release
cmake --build build/gto --config Release
ctest --test-dir build/gto -C Release --output-on-failure
```

With a single-configuration generator, run the example and list supported catalog keys as follows. On Windows the executable has an `.exe` suffix. With a multi-configuration generator it is under `build/gto/Release`.

```sh
build/gto/river-gto --profiles
build/gto/river-gto solve native/gto/examples/heads-up-river.gto
```

The command writes a JSON strategy with actions, expected utilities, unilateral best-response utilities, and NashConv. Each strategy row also reports its on-policy reach, counterfactual reach with the acting seat's contribution removed, and its conditional action EVs. An action EV forces the specified action once, then resumes the reported profile. It is conditional on reaching that information set under the profile, and is `null` if that reach is zero. Both reach measures include chance. The command also reports the profile identifier, depth, utility units, configured iterations, actual worker count, and generated node count. Exit code 0 means the specified model solved for the requested iterations. The caller chooses any acceptable NashConv threshold.

See [Offline strategy batches](../../scripts/gto/README.md) for manifest validation, resumable solving, range projection and coverage auditing.


The library exports three headers. Use `gto/solver.hpp` for a perfect-recall extensive-form game with arbitrary finite terminal payoffs, `gto/poker.hpp` for generating a poker game, and `gto/profiles.hpp` for binding a supplied poker model to a Workbench profile. Link the CMake target `gto`.

## Model file

The `.gto` format is whitespace-delimited and fields appear in the following order. Text in angle brackets is a placeholder. Counts precede variable-length lists. Seat indices start at 0 and increase clockwise. Chips are integer units.

```text
river-gto-v1 (or river-gto-v2)
mode <catalog_id_or_custom> <nominal_depth_bb> <chips_per_bb>
variant <nlhe|plo4|plo5>
utility <chip_ev|icm|pko>
limits <iterations> <threads> <max_nodes> <max_work> <max_depth> <max_joint_hands>
[algorithm <vanilla|cfr_plus|dcfr>]                   # river-gto-v2
state <first_actor> <postflop_first> <odd_chip_first> <minimum_bet> <current_bet> <last_full_raise> <external_dead_pot> <allow_limp> <allow_cold_call> [<initial_street_raises>]
straddle <seat_or_-1> <amount_or_0>
rake <specified> [<fraction> <cap> <no_flop_no_drop>]
board <card_count> [cards...]
deck <card_count> [cards...]
seats <seat_count>
seat <chips_behind> <live_committed_total> <live_committed_this_street> <dead_contribution> <folded> <last_acted_price_or_-1> <hand_count>
hand <weight> <private_cards...>
...
# river-gto-v1 sizing rows:
raises 0 <count> [sizes...]
raises 1 <count> [sizes...]
raises 2 <count> [sizes...]
raises 3 <count> [sizes...]

# river-gto-v2 structured street sizing & nodelocks:
street_tree <0..3> max_raises <cap_or_-1>
bets <0 | 1 count [sizes...]>
oop_bets <0 | 1 count [sizes...]>
ip_bets <0 | 1 count [sizes...]>
raises <0 | 1 count [sizes...]>
oop_raises <0 | 1 count [sizes...]>
ip_raises <0 | 1 count [sizes...]>
locks <lock_count>
lock <seat> <hand_or_*> <public_history_or_-> <action_count> <probabilities...>
[preflop_sizes <override_count>]
[preflop_size <public_history_or_-> <size_count> [sizes...]]
```

In v2, the `algorithm` row and the final `initial_street_raises` field on `state` are required. A v1 model omits them. For a v2 street sizing field, `0` selects the fallback and ends the row. Use `1 0` for an explicitly empty sizing list.

Repeat `seat` and its `hand` rows for each seat. Boolean fields use `0` or `1`. Each hand supplies two, four, or five private cards depending on the variant. Use rank characters `23456789TJQKA` and suits `cdhs`, for example `As`. Board size 0, 3, 4, or 5 sets the start street. A zero deck count uses the full deck. The private ranges are independent before conditioning on distinct cards and the known board. The runout is sampled without replacement from permitted cards after blockers, with each unordered flop triple enumerated once.

Live commitments count toward side-pot eligibility. Dead contributions such as antes are separate and go into the main pot. Chips behind exclude commitments. `current_bet` and `last_full_raise` describe the initial street. `last_acted_price` describes the price after that seat's last action, or `-1` for a seat that has yet to act. Leave this field at `-1` for a forced blind or straddle that still has its option. Subsequent streets start at `postflop_first` and skip seats unable to act. `odd_chip_first` determines the clockwise order for tied split pots. Initial ranges are also required for folded seats when their hole cards are dead.

Supply raise candidates as `to <street_total>`, `pot <fraction>`, or `allin`. The pot fraction applies to the pot after the call. Pot fractions must be positive. The generator drops candidates outside the current legal range and deduplicates equal amounts. Legal passive moves check or call, with fold available when facing a bet. The No Limp profile disallows unraised preflop calls. The Simple cash profile disallows cold calls before the seat acts when facing a raise and the seat has less than a full blind invested on that street. A lone player with chips can respond to all-ins. These are explicit abstraction rules for this engine.

A preflop v2 model can optionally replace the aggressive sizes at exact public decision histories with `preflop_sizes` after `locks`. A history uses native zero-based action labels such as `/0=raise:250/1=fold`. Use `-` for the model's root, including a snapshot taken after earlier actions. An empty list removes aggressive actions from that decision. Check, call, fold, minimum raise, stack and pot-limit restrictions, and the configured street raise cap still follow the regular rules. Replay and solve use the same size selection.

For a cash catalog profile, supply rake explicitly, including `rake 1 0 0 0` for zero rake. With rake enabled, the solver computes `min(cap, floor(contested_pots × fraction))` once and draws it from the main pot first. `no_flop_no_drop` exempts hands that end before the flop. Uncalled chips are returned before the rake calculation. Pot-fraction targets and rake are rounded down to whole chips, allowing one floating-point ULP at an integer boundary for decimal inputs.

For `icm` or `pko`, append the following fields. `pko` additionally requires the last line, with one head bounty per seat.

```text
prizes <count> <first_place> <second_place> ...
outside <count> [remaining_off_table_stacks...]
bounties <cash_fraction> <progressive_value_factor> <seat_0_bounty> ...
```

Tournament utilities use prize units. The built-in ICM model supports up to 16 remaining contestants, including off-table stacks. Simultaneous busts rank by chips at the start of the hand. Equal starting stacks split the prizes for their tied places. For PKO, each busted seat's bounty is split among the winners of the highest contested pot it was eligible to win. The utility credits the prescribed cash share and multiplies the remaining share by the supplied progression value factor. The model values new bounty increments for their recipients using that explicit factor.

`custom` uses depth `0`. Named profiles accept the 19 catalog identifiers and 65 nominal depth keys. The binding checks the variant, table size, blind unit and depth key. Ante and straddle profiles require declared contributions, and PKO requires explicit prizes and bounty inputs. Actual stack sizes, ranges, future board model, sizing trees, rake schedules, and tournament rules come from the caller. The catalog keys do not supply production spot models or strategies. Existing Workbench SQLite strategy data is independent of this executable.

## Solver behavior and bounds

Synchronous full-tree CFR freezes the strategy for each iteration. Each player with a decision has an independent work partition with a fixed tree and action order. Workers update disjoint regret and average-strategy rows. The final evaluation includes every seat. A player with no decisions has the same expected and best-response utility. Parallel lane count is bounded by the requested threads, seats participating in the phase, and a scratch-memory budget. The CLI reports the highest lane count used across training and evaluation. On a fixed binary and model, changing only the thread count preserves the traversal order and strategy results.

The reported profile averages each player's behavior with its own reach weights. Training accumulates payoff differences between actions with compensated summation and tracks rounding bounds. A regret increment with an unresolved sign is recomputed from original weights, chance edges, policies, and terminal utilities using exact rationals. Best response selects a single action per information set, using chance and opponent reach to evaluate the action across all member histories. NashConv is the sum of unilateral gains in the configured units. Finite-iteration CFR yields a candidate profile. Multiplayer or general-sum games can retain a positive NashConv even with more iterations.

The engine materializes its entire abstract game tree. Node, depth, range-enumeration, and player-node work limits stop oversized solves with an error. Explicit generic trees have up to 64 players, and both builders enforce a hard recursion depth ceiling of 1,024 tree edges. A preflop model with completely unrestricted ranges and runouts can exceed the limits. Use explicit bounded models for local solves. Information-set keys in poker output contain sorted private card codes followed by the public history. A card code is `4 × rank_index + suit_index` using the rank and suit order above.

## Verify a public action trace

```sh
build/gto/river-gto replay preflop.gto path.trace
```

Supply the preflop model immediately after forced posts and before any player acts. For public replay, each seat may declare zero private hands. The model still supplies its real seat stacks, blinds, live straddle if applicable, dead contributions, deck and betting candidates. Replay handles the standard clockwise dealer and blind order, including the heads-up dealer/small-blind seat, and at most one fully posted live straddle immediately after the big blind. It rejects inconsistent forced contributions, actions after a terminal state, outstanding preflop actions and flops without a pending decision.

The trace names seats in clockwise order. In the `forced` row the three names are button, small blind and big blind, followed by their nominal blind amounts.

```text
river-gto-trace-v1
seats 2 SB BB
forced SB SB BB 1 2
actions 2
act SB raise:5
act BB call
flop 3 As Kd 7c
```

The output gives the exact board in supplied order, the named next actor, seat stacks and contributions, pot, legal root actions and native action history. The flop segment of the native history orders cards by native card code. The replay and solver use the same actor selection, action validation, state updates and street transitions. Replay checks public legality under the supplied model and does no strategy computation.

Replace `flop …` with `preflop <expected seat name>` to stop at an open preflop decision and verify the actual named actor. The prefix may be empty for the first decision. A completed or terminal preflop round is rejected for a preflop target. Each replayed seat also reports its last acted price, with `null` for a seat that has not acted on the current street.

## Compact Postflop & MCCFR Backends

`river-gto compact MODEL [--cfr+|--dcfr] [--float] [--compress-runouts] [--max-cells N]` runs the exact postflop 2-active-seat public-tree solver starting on the **flop** (3-street public tree with direct 2-card unordered all-in runout settlement), **turn**, or **river**. It supports **NLHE, PLO4, and PLO5**, plus `chip_ev` (with optional rake), `chip_ev_pko` (linear chip EV + head bounties), `icm`, and `pko` terminal utilities across 2-to-10-seat tables whenever two seats remain active postflop (folded seats may omit ranges or declare one dead-card combination, and receive exact expected bystander tournament utilities). Every evaluated strategy row also reports exact conditional showdown `"equity"`. `--compress-runouts` merges exact suit-isomorphic chance runout orbits without approximation error, `--float` halves policy memory using 32-bit float regrets/averages, and `--max-cells N` configures the policy cell ceiling. Its exact schemas (`river-gto-compact-flop/v1`, `river-gto-compact-turn/v1`, `river-gto-compact-river/v1`) are accepted by `scripts/gto/batch.ts` and `scripts/gto/audit.ts` when `backend: "compact"` is configured.

Compact defaults to DCFR for v1 models in the CLI and WASM and for C++ calls that omit options. For v2 models, use `algorithm cfr_plus` or `algorithm dcfr`. The CLI flags can override the model's selection.

`river-gto sample MODEL SEED [--uniform-private] [--canonical|--buckets N|--postflop-buckets N] [--threads N] [--cfr+] [--eval M]` runs deterministic multi-threaded external-sampling MCCFR across `chip_ev`, `chip_ev_pko`, `icm`, and `pko` models for NLHE, PLO4, and PLO5, including behavioral nodelocking (`locks`). `--canonical` applies $S_4$ canonical suit isomorphism while preserving strict perfect recall across preflop, flop, turn, and river histories (collapsing 1,326 NLHE preflop combos into 169 canonical classes, and 270,725 PLO4 preflop combos into 16,432 canonical classes). `--buckets N` (`2..4096`) applies multi-street hand-strength and board-texture bucketing. `--postflop-buckets N` preserves the canonical 169 preflop classes and includes their identity, each postflop strength bucket, and textured public history in later decisions. This option supports NLHE models starting preflop without node locks.

With `--eval M`, the frozen-profile evaluator selects unilateral responses using `M` deals per active seat and scores those responses using another `M` independent deals per active seat. The JSON reports `sampled_br_evaluation: "holdout"`, `expected_utilities`, `sampled_best_response_utilities`, `sampled_nash_conv`, and per-row `reach`, `counterfactual_reach`, `action_evs`, and `equity`. The per-row statistics and both utility vectors use the scoring batch.

Sample output records the requested `abstraction` and the actual `effective_abstraction`. The `--canonical` backend falls back to concrete keys if suit permutations that preserve the starting board can change any seat's weighted range, the future runout deck, or a custom utility that has not declared rank-only behavior. Models with node locks use concrete keys so each lock applies only to its declared hand and history.

An untrained information set uses any matching `node_locks` entry, then uniform probabilities if it has no lock. The JSON lists these normalized locks even when training did not visit them. Response selection includes untrained decisions present in the first batch and respects the locks. Decisions absent from the first batch follow the frozen profile, including its lock and uniform fallbacks. `sampled_nash_conv` is the signed sum of the measured gains of the fitted responses. Sampling noise and incomplete response selection can produce negative gains. Use the complete tree to verify the profile on tractable models.

`river-gto replay MODEL TRACE` accepts both `river-gto-trace-v1` (preflop and flop-root targets) and `river-gto-trace-v2` (arbitrary multi-street action and community-card traces up to any open preflop, flop, turn, or river decision, reporting `street` and `initial_street_raises`).
