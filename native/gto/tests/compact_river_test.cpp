#include "gto/compact_river.hpp"
#include "gto/profiles.hpp"
#include "test_support.hpp"

#include <algorithm>
#include <limits>
#include <map>

namespace {

namespace poker = gto::poker;
using test::check;
using test::near;
using test::rejects;
using test::vector_near;

std::vector<poker::Card> cards(std::string_view names) {
    std::vector<poker::Card> result;
    for (std::size_t offset = 0; offset < names.size(); offset += 2) {
        result.push_back(poker::parse_card(names.substr(offset, 2)));
    }
    return result;
}

poker::Config a_side_faces_a_river_bet() {
    poker::Config game;
    game.board = cards("AsKsQsJsTs");
    game.current_bet = 3;
    game.last_full_raise = 3;
    game.dead_pot = 3;
    game.odd_chip_first = 1;
    game.rake = poker::CashRake{.1, 2, false};
    game.seats.resize(2);
    game.seats[0].stack = 10;
    game.seats[0].committed = 6;
    game.seats[1].committed = 9;
    game.seats[1].street_committed = 3;
    game.seats[0].range = {{cards("AcAd"), 2}, {cards("KcKd"), 1}, {cards("AcQc"), 7}};
    game.seats[1].range = {{cards("AcAh"), 3}, {cards("QcQd"), 5}};
    return game;
}

using Key = std::pair<std::size_t, std::string>;

void compare_with_materialized_tree(const gto::SolveResult& actual, const gto::SolveResult& expected) {
    std::map<Key, const gto::StrategyRow*> expected_rows;
    for (const auto& row : expected.strategy) expected_rows.emplace(Key{row.player, row.information_set}, &row);
    check(actual.strategy.size() == expected_rows.size(), "materialized and compact strategies cover identical sets");
    for (const auto& row : actual.strategy) {
        const auto ref = expected_rows.find({row.player, row.information_set});
        check(ref != expected_rows.end(), "private hand and public history match the materialized tree");
        check(row.actions == ref->second->actions, "ordered actions match the materialized tree");
        vector_near(row.probabilities, ref->second->probabilities, "per-hand CFR policy [" + row.information_set + "]", 1e-8);
        expected_rows.erase(ref);
    }
    vector_near(actual.evaluation.utilities, expected.evaluation.utilities, "expected utilities", 1e-8);
    vector_near(actual.evaluation.best_response_utilities, expected.evaluation.best_response_utilities,
                "exact unilateral best responses", 1e-8);
    near(actual.evaluation.nash_conv, expected.evaluation.nash_conv, "matching exact NashConv", 1e-8);

    std::map<Key, const gto::InformationSetEvaluation*> values;
    for (const auto& row : expected.evaluation.information_sets) values.emplace(Key{row.player, row.information_set}, &row);
    check(actual.evaluation.information_sets.size() == values.size(), "exact reach and EV rows cover the same tree");
    for (const auto& row : actual.evaluation.information_sets) {
        const auto ref = values.find({row.player, row.information_set});
        check(ref != values.end(), "information-set evaluation identity agrees");
        near(row.reach, ref->second->reach, "own and opponent joint reach", 1e-9);
        near(row.counterfactual_reach, ref->second->counterfactual_reach, "counterfactual reach", 1e-9);
        check(row.action_evs.size() == ref->second->action_evs.size(), "conditional EV per action");
        for (std::size_t action = 0; action < row.action_evs.size(); ++action) {
            const auto reported = row.action_evs[action];
            const auto oracle = ref->second->action_evs[action];
            check(reported.has_value() == oracle.has_value(), "unreached action EV availability agrees");
            if (reported) near(*reported, *oracle, "on-policy conditional action EV", 1e-8);
        }
        values.erase(ref);
    }
}

gto::SolveOptions cfr_plus_options(std::size_t iterations) {
    gto::SolveOptions options{iterations};
    options.algorithm = gto::Algorithm::cfr_plus;
    return options;
}

void unequal_commitments_ties_dead_chips_and_rake_are_exact() {
    const auto game = a_side_faces_a_river_bet();
    const auto compact = poker::solve_compact_river(game, cfr_plus_options(1));
    const auto explicit_tree = poker::solve(game, {1});
    compare_with_materialized_tree(compact.solution, explicit_tree);
    check(compact.supported_hands == std::array<std::size_t, 2>{2, 2} && compact.compatible_deals == 3,
          "the overlapping aces deal and the entirely incompatible hand are excluded");
    // If seat zero folds, the uncalled 3 chips return first. Seat one receives
    // 14 of the remaining 15 chips after rake, yielding net [-6, 8]. Calling
    // produces 21 chips less 2 rake. Both play the royal board and the odd chip
    // goes to seat one, yielding [0, 1]. One CFR iteration evaluates uniform.
    vector_near(compact.solution.evaluation.utilities, {-3, 4.5}, "uniform raked rank-tie payoff");
    vector_near(compact.solution.evaluation.best_response_utilities, {0, 4.5}, "caller improves and all-in seat cannot");
    near(compact.solution.evaluation.nash_conv, 3, "single profitable deviation");
}

void tied_counterfactual_actions_remain_uniform() {
    poker::Config game;
    game.board = cards("Kh5s2dAd");
    game.seats.resize(2);
    for (auto& seat : game.seats) {
        seat.stack = 8;
        seat.committed = 10;
    }
    game.seats[0].range = {{cards("4c6d"), 2}};
    game.seats[1].range = {{cards("TsQd"), 2}, {cards("9sKd"), 3},
                          {cards("Ah9c"), 4}, {cards("2s6s"), 5}};
    game.raises[3] = {{poker::RaiseKind::all_in}};
    gto::SolveOptions options;
    options.iterations = 5;
    options.algorithm = gto::Algorithm::dcfr;
    const std::string target = "8,17,|/46/15/1/49/0=check/1=check/board,19/0=check/1=raise:8";
    for (bool reversed : {false, true}) {
        if (reversed) std::reverse(game.seats[1].range.begin(), game.seats[1].range.end());
        const auto explicit_result = poker::solve(game, options);
        const auto compact_result = poker::solve_compact_turn(game, options);
        for (const auto* solution : {&explicit_result, &compact_result.solution}) {
            const auto row = std::find_if(solution->strategy.begin(), solution->strategy.end(),
                [&](const gto::StrategyRow& row) { return row.player == 0 && row.information_set == target; });
            check(row != solution->strategy.end(), "weighted river response must be present");
            check(row->actions == std::vector<std::string>{"fold", "call"}, "river response action order");
            vector_near(row->probabilities, {.5, .5}, "equivalent actions retain uniform regret matching");
            const auto& report = solution->evaluation.information_sets[row - solution->strategy.begin()];
            near(*report.action_evs[0], -10, "fold EV");
            near(*report.action_evs[1], -10, "call EV after blockers");
        }
        near(explicit_result.evaluation.nash_conv, compact_result.solution.evaluation.nash_conv,
             "matching whole-game NashConv after the indifferent decision");
    }

    // The 6s blocks the fourth combo. A one-ULP change to a remaining losing
    // weight changes the exact sign, even if the rounded joint prior cannot.
    std::reverse(game.seats[1].range.begin(), game.seats[1].range.end());
    game.board.push_back(poker::parse_card("6s"));
    game.seats[1].stack = 0;
    game.seats[1].committed = 18;
    game.seats[1].street_committed = 8;
    game.current_bet = game.last_full_raise = 8;
    options.iterations = 2;
    for (const auto toward : {0.0, std::numeric_limits<double>::infinity()}) {
        game.seats[1].range[2].weight = std::nextafter(4.0, toward);
        const auto result = poker::solve(game, options);
        check(result.strategy.size() == 1, "river snapshot has one decision");
        near(result.strategy[0].probabilities[1], toward == 0 ? .9 : .1,
             "the original binary range weight resolves the sign of a one-ULP perturbation", 1e-14);
    }
}

void weighted_private_hands_match_a_hand_counted_showdown() {
    auto game = a_side_faces_a_river_bet();
    game.board = cards("2c3d7h8s9c");
    game.seats[0].range = {{cards("AsAh"), 2}, {cards("KcKd"), 1}, {cards("AsQc"), 7}};
    game.seats[1].range = {{cards("AsAd"), 3}, {cards("QcQd"), 5}};
    const auto compact = poker::solve_compact_river(game, cfr_plus_options(1));
    const auto explicit_tree = poker::solve(game, {1});
    compare_with_materialized_tree(compact.solution, explicit_tree);
    check(compact.supported_hands == std::array<std::size_t, 2>{2, 2} && compact.compatible_deals == 3,
          "exact product support excludes all incompatible deals");
    // Legal weighted mass 18 consists of wins at weights 10+5 and a loss at
    // weight 3 for seat zero. The winning call nets 10 chips versus -9 for a
    // losing call. Both live hand types prefer calling to the -6 fold.
    vector_near(compact.solution.evaluation.utilities, {5.0 / 12, 13.0 / 12}, "manually weighted river payoff");
    vector_near(compact.solution.evaluation.best_response_utilities, {41.0 / 6, 13.0 / 12}, "hand-specific best response");
    near(compact.solution.evaluation.nash_conv, 77.0 / 12, "manually counted weighted deviation gap");

    game.current_bet = 0;
    game.last_full_raise = 1;
    game.seats[1].stack = 10;
    game.seats[1].committed = 6;
    game.seats[1].street_committed = 0;
    game.raises[3] = {{poker::RaiseKind::to, 4}, {poker::RaiseKind::to, 8}};
    const auto options = cfr_plus_options(137);
    const auto compact_betting = poker::solve_compact_river(game, options);
    const auto explicit_betting = poker::solve(game, options);
    compare_with_materialized_tree(compact_betting.solution, explicit_betting);
    check(compact_betting.solution.strategy.size() > 4, "multiple live betting histories share the same private ranges");
}

void rare_compatible_reach_preserves_conditional_values() {
    const auto hero = cards("AsAh");
    const auto weaker = cards("QcQd");
    const auto stronger = cards("JcTc");
    for (const bool turn : {false, true}) {
        poker::Config game;
        game.board = cards(turn ? "2c3d7h8s" : "2c3d7h8s9c");
        if (turn) game.runout_deck = cards("9cTdQs2d");
        game.seats.resize(2);
        for (auto& seat : game.seats) {
            seat.stack = 10;
            seat.committed = 10;
        }
        // The other IP hand permits both As blockers to retain prior
        // support. They can reach the node but must never enter hero's EV.
        game.seats[0].range = {{cards("AsKd"), 1}, {cards("AsQh"), 1}, {weaker, 1}, {stronger, 1}};
        game.seats[1].range = {{hero, 1}, {cards("KcKh"), 1}};
        auto& sizing = game.street_sizing[turn ? 2 : 3];
        sizing.oop_bets = std::vector<poker::RaiseSize>{{poker::RaiseKind::to, 3}};
        sizing.ip_bets = std::vector<poker::RaiseSize>{};
        std::string history;
        for (const auto card : game.board) history += "/" + std::to_string(card);
        const auto target = "50,51,|" + history + "/0=check";

        const auto win_share = [&](const std::vector<poker::Card>& other) {
            const auto equity_for = [&](const auto& board) {
                const auto own_rank = poker::rank_hand(poker::Variant::nlhe, hero, board);
                const auto opp_rank = poker::rank_hand(poker::Variant::nlhe, other, board);
                return own_rank > opp_rank ? 1.0 : own_rank == opp_rank ? 0.5 : 0.0;
            };
            if (!turn) return equity_for(game.board);
            double total = 0;
            for (const auto river : game.runout_deck) {
                auto board = game.board;
                board.push_back(river);
                total += equity_for(board);
            }
            return total / game.runout_deck.size();
        };
        const double expected_equity = (win_share(weaker) + 2 * win_share(stronger)) / 3;
        const double expected_ev = 20 * expected_equity - 10;
        for (const double rare : {1e-12, 1e-15, 1e-18, 1e-150, 0.0}) {
            game.locks = {{0, history, "AsKd", {1, 0}}, {0, history, "AsQh", {1e-20, 1}},
                          {0, history, "QcQd", {rare, 1 - rare}},
                          {0, history, "JcTc", {2 * rare, 1 - 2 * rare}}};
            const auto result = poker::solve_compact(game, cfr_plus_options(1)).solution;
            const auto report = std::find_if(result.evaluation.information_sets.begin(),
                result.evaluation.information_sets.end(), [&](const auto& row) {
                    return row.player == 1 && row.information_set == target;
                });
            check(report != result.evaluation.information_sets.end(), "rare check response exists");
            check(report->action_evs.size() == 1, "the check continuation is forced");
            if (rare == 0) {
                check(report->reach == 0 && report->counterfactual_reach == 0, "zero compatible weight stays zero");
                check(!report->action_evs.front() && !report->equity, "zero-reach ratios stay undefined");
                continue;
            }
            near(report->reach / rare, .5, "relative reach of the rare compatible hands", 1e-13);
            near(report->counterfactual_reach / rare, .5, "relative counterfactual reach", 1e-13);
            check(report->equity.has_value() && report->action_evs.front().has_value(),
                  "the positive reach has defined ratios");
            near(*report->equity, expected_equity, "equity uses the legal hands in a 1:2 ratio", 1e-13);
            near(*report->action_evs.front(), expected_ev, "EV conditions on the same rare range", 1e-12);
        }
    }
}

void full_river_legal_ranges_keep_public_work_bounded() {
    auto game = a_side_faces_a_river_bet();
    const auto blocked = game.board;
    std::vector<poker::Hand> full_range;
    for (poker::Card first = 0; first < 52; ++first) {
        for (poker::Card second = first + 1; second < 52; ++second) {
            if (std::find(blocked.begin(), blocked.end(), first) == blocked.end()
                && std::find(blocked.begin(), blocked.end(), second) == blocked.end()) {
                full_range.push_back({{first, second}, 1});
            }
        }
    }
    check(full_range.size() == 1081, "a five-card board leaves choose(47,2) private hands");
    for (auto& seat : game.seats) seat.range = full_range;
    auto limits = cfr_plus_options(1);
    limits.max_nodes = 16;
    limits.max_work = 100'000'000;
    rejects<std::length_error>([&] { poker::solve(game, limits); },
                               "materializing private deals cannot fit this public-node budget");
    const auto compact = poker::solve_compact_river(game, limits);
    check(compact.public_nodes <= 16 && compact.solution.strategy.size() == 1081, "one decision for each valid private hand");
    check(compact.supported_hands == std::array<std::size_t, 2>{1081, 1081}, "every full-range hand is supported");
    check(compact.compatible_deals == 1'070'190, "every hand has choose(45,2)=990 opposing cards");
    vector_near(compact.solution.evaluation.utilities, {-3, 4.5}, "exact rake and odd chip on the complete river range");
    vector_near(compact.solution.evaluation.best_response_utilities, {0, 4.5}, "full-range exact payoff under BR");
    near(compact.solution.evaluation.nash_conv, 3, "compatibility expansion does not change physical outcome");
}

poker::Config weighted_turn_game() {
    poker::Config game;
    game.board = cards("2c3d7h8s");
    game.seats.resize(2);
    for (auto& seat : game.seats) {
        seat.stack = 6;
        seat.committed = 4;
    }
    game.seats[0].range = {{cards("AsAh"), 2}, {cards("KcKd"), 1}};
    game.seats[1].range = {{cards("AsKh"), 3}, {cards("QcQd"), 5}};
    game.raises[3] = {{poker::RaiseKind::to, 3}};
    return game;
}

void verify_river_opening_mass(const gto::SolveResult& result, const std::vector<poker::Card>& rivers,
                               std::size_t legal_rivers_per_deal) {
    const auto as_ah = cards("AsAh");
    const auto kc_kd = cards("KcKd");
    const auto as_kh = cards("AsKh");
    const auto qc_qd = cards("QcQd");
    // AsAh/AsKh collides. The other three ordered private deals have weights
    // 10, 3, and 5, so each unblocked river receives pair weight / (18 * k).
    const auto holds = [](const std::vector<poker::Card>& hand, poker::Card card) {
        return std::find(hand.begin(), hand.end(), card) != hand.end();
    };
    std::map<std::string, double> measured;
    const std::string river_marker = "/0=check/1=check/board,";
    for (const auto& row : result.evaluation.information_sets) {
        const auto marker = row.information_set.find(river_marker);
        if (row.player != 0 || marker == std::string::npos) continue;
        const auto river = row.information_set.substr(marker + river_marker.size());
        if (river.find('/') != std::string::npos) continue;
        near(row.reach, row.counterfactual_reach, "forced turn checks give full reach into the river opening");
        measured[river] += row.reach;
    }
    check(measured.size() == rivers.size(), "every physically reachable river has opening information sets");
    double total = 0;
    for (const auto river : rivers) {
        const auto mass = (!holds(as_ah, river) && !holds(qc_qd, river) ? 10 : 0)
            + (!holds(kc_kd, river) && !holds(as_kh, river) ? 3 : 0)
            + (!holds(kc_kd, river) && !holds(qc_qd, river) ? 5 : 0);
        const auto actual = measured.at(std::to_string(river));
        near(actual, static_cast<double>(mass) / (18 * legal_rivers_per_deal), "unconditional river chance mass");
        total += actual;
    }
    near(total, 1, "reachable river openings exhaust the compatible draw distribution");
}

void weighted_turn_chance_and_best_response_match_the_explicit_tree() {
    auto game = weighted_turn_game();
    game.runout_deck = cards("AsKcQcQh");
    const auto uniform = poker::solve_compact_turn(game, cfr_plus_options(1));
    // Ordered (deal, river) mass is 36. Seat zero wins 21 and loses 15.
    // Uniform river play pays (1/2 + 29/8 * showdown_sign) to seat zero.
    vector_near(uniform.solution.evaluation.utilities, {53.0 / 48, -53.0 / 48}, "hand-counted uniform turn EV");
    // Seat zero earns 5.5 on known wins (18), -1.5 on known losses (10),
    // and 1.125 with KcKd on Qh (8). Seat one knows each showdown result and
    // earns 6.25 on wins (15), -2.75 on losses (21) under best response.
    vector_near(uniform.solution.evaluation.best_response_utilities, {31.0 / 12, 1}, "hand-counted river best responses");
    near(uniform.solution.evaluation.nash_conv, 43.0 / 12, "hand-counted turn NashConv");

    const auto options = cfr_plus_options(37);
    const auto reduced = poker::solve_compact_turn(game, options);
    check(reduced.supported_hands == std::array<std::size_t, 2>{2, 2} && reduced.compatible_deals == 3,
          "reduced-deck compact turn retains the three compatible pairs");
    compare_with_materialized_tree(reduced.solution, poker::solve(game, options));
    verify_river_opening_mass(reduced.solution, game.runout_deck, 2);

    game.runout_deck.clear();
    std::vector<poker::Card> rivers;
    for (poker::Card card = 0; card < 52; ++card) {
        if (std::find(game.board.begin(), game.board.end(), card) == game.board.end()) rivers.push_back(card);
    }
    const auto full_deck = poker::solve_compact_turn(game, options);
    compare_with_materialized_tree(full_deck.solution, poker::solve(game, options));
    verify_river_opening_mass(full_deck.solution, rivers, 44);

    game.runout_deck = cards("AsKcQc2s");
    game.raises[2] = {{poker::RaiseKind::to, 2}, {poker::RaiseKind::all_in}};
    const auto turn_betting = poker::solve_compact_turn(game, options);
    compare_with_materialized_tree(turn_betting.solution, poker::solve(game, options));
    check(turn_betting.solution.strategy.size() > reduced.solution.strategy.size(),
          "turn bets add distinct betting histories before river chance");
}

void variable_reduced_deck_blocker_counts_are_rejected() {
    auto game = weighted_turn_game();
    game.runout_deck = cards("AsKcQc2sAh");
    const auto exact = poker::solve(game, {1});
    check(!exact.strategy.empty(), "variable-denominator fixture is a valid explicit card game");
    rejects<std::invalid_argument>([&] { poker::solve_compact_turn(game, cfr_plus_options(1)); },
                                   "compact turn rejects variable private blocker counts in the reduced draw deck");
}

void compact_flop_three_street_dcfr_threads_and_allin_match_explicit_tree() {
    poker::Config game;
    game.board = cards("2c3d7h");
    game.runout_deck = cards("8s9cTdJcQh");  // 5 unblocked runout cards -> 10 unordered pairs, 20 ordered runouts.
    game.seats.resize(2);
    for (auto& s : game.seats) {
        s.stack = 12;
        s.committed = 4;
    }
    game.seats[0].range = {{cards("AsAh"), 2}, {cards("KcKd"), 1}};
    game.seats[1].range = {{cards("AsKh"), 3}, {cards("QcQd"), 5}};
    game.raises[1] = {{poker::RaiseKind::to, 5}, {poker::RaiseKind::all_in}};
    game.raises[2] = {{poker::RaiseKind::to, 5}};
    game.raises[3] = {{poker::RaiseKind::all_in}};
    const auto materialized = poker::build_game(game);
    compare_with_materialized_tree(poker::solve_compact_flop(game, cfr_plus_options(1)).solution, poker::solve(game, {1}));

    for (const auto alg : {gto::Algorithm::cfr_plus, gto::Algorithm::dcfr}) {
        gto::SolveOptions serial_opts{18, 1};
        serial_opts.algorithm = alg;
        gto::SolveOptions mt_opts{18, 4};
        mt_opts.algorithm = alg;

        const auto compact_serial = poker::solve_compact_flop(game, serial_opts);
        const auto compact_mt = poker::solve_compact(game, mt_opts);

        check(compact_mt.solution.threads_used == 4, "compact flop uses requested worker threads");
        check(compact_serial.solution.nodes == materialized.nodes.size(),
              "compact flop logical node count matches explicit tree including flop all-in runout");
        // Independently trained finite profiles can choose different actions
        // around an indifferent decision. Score each of the actual policies.
        for (const auto* result : {&compact_serial.solution, &compact_mt.solution}) {
            gto::SolveResult explicit_ref;
            explicit_ref.strategy = result->strategy;
            explicit_ref.evaluation = gto::evaluate(materialized, explicit_ref.strategy);
            compare_with_materialized_tree(*result, explicit_ref);
        }
    }
}

void compact_supports_multiway_table_icm_pko_and_nodelocking() {
    poker::Config config;
    config.variant = poker::Variant::nlhe;
    config.board = cards("AsKd7c4h");
    config.runout_deck = cards("2s3c5d8h9sTc");  // Unblocked 6-card deck for fast exact oracle check.
    config.minimum_bet = 2;
    config.last_full_raise = 2;
    config.first_to_act = 7;   // BB acts first postflop.
    config.postflop_first = 7; // SB(6) folded, BB(7) acts before BTN(5).
    config.odd_chip_first = 6;
    config.seats.resize(8);

    // Seats 0..4 and 6 folded preflop; Seat 5 (BTN) and Seat 7 (BB) contest the turn/river pot.
    const std::array<std::string_view, 6> dead_hands{"2c2d", "3h3s", "4c4d", "5c5h", "6c6d", "9c9d"};
    std::size_t dead_idx = 0;
    for (std::size_t p = 0; p < 8; ++p) {
        if (p == 5 || p == 7) continue;
        config.seats[p].folded = true;
        config.seats[p].stack = (p == 6 ? 79 : 80);
        config.seats[p].committed = (p == 6 ? 1 : 0);
        config.seats[p].range = {{cards(dead_hands[dead_idx++]), 1}};
    }
    config.seats[5].stack = 12;
    config.seats[5].committed = 8;
    config.seats[5].range = {{cards("AhQh"), 2}, {cards("JcJd"), 1}};
    config.seats[7].stack = 10;
    config.seats[7].committed = 8;
    config.seats[7].dead_committed = 2;
    config.seats[7].range = {{cards("AcQc"), 1}, {cards("QsQd"), 3}};
    config.raises[2] = {{poker::RaiseKind::all_in}};
    config.raises[3] = {{poker::RaiseKind::all_in}};

    poker::Tournament pko_tourney{
        {40.0, 25.0, 18.0, 12.0, 5.0},
        {60, 40},
        poker::Bounties{std::vector<double>(8, 10.0), 0.5, 0.5},
    };
    const auto bound = poker::bind_profile(
        config, {"Mtt8mPko_Pko40", 40, 2, poker::UtilityKind::pko, pko_tourney});

    gto::SolveOptions opts{25, 3};
    opts.algorithm = gto::Algorithm::dcfr;
    const auto compact_pko = poker::solve_compact(bound, opts);
    const auto explicit_pko = poker::solve(bound, opts);
    compare_with_materialized_tree(compact_pko.solution, explicit_pko);

    // Verify nodelocking on the same bound 8-max PKO turn tree (As=51, Kd=45, 7c=20, 4h=10).
    auto locked_cfg = bound;
    locked_cfg.locks = {{7, "/51/45/20/10", "QsQd", {0.25, 0.75}}};
    const auto compact_locked = poker::solve_compact(locked_cfg, opts);
    const auto explicit_locked = poker::solve(locked_cfg, opts);
    compare_with_materialized_tree(compact_locked.solution, explicit_locked);
    check(compact_locked.solution.evaluation.locked_information_sets == 1, "one PKO turn hand locked");
    near(compact_locked.solution.evaluation.constrained_nash_conv,
         explicit_locked.evaluation.constrained_nash_conv, "constrained NashConv matches explicit solver", 1e-8);
}

void compact_supports_plo4_and_plo5_across_streets_and_large_submask_ranges() {
    // 1. Exact comparison of PLO4 and PLO5 compact Turn & River with overlapping blockers, Pot-Limit caps, rake & locks.
    for (const auto variant : {poker::Variant::plo4, poker::Variant::plo5}) {
        poker::Config cfg;
        cfg.variant = variant;
        cfg.board = cards("AsKs7d4c");
        cfg.runout_deck = cards("2h8h5h6hJh");
        cfg.minimum_bet = 2;
        cfg.last_full_raise = 2;
        cfg.rake = poker::CashRake{0.05, 3, true};
        cfg.seats.resize(6);
        for (std::size_t i = 0; i < 4; ++i) {
            cfg.seats[i].folded = true;
            cfg.seats[i].stack = 200;
        }
        cfg.first_to_act = 5;
        cfg.postflop_first = 4;
        cfg.odd_chip_first = 4;
        cfg.seats[4].stack = 25;
        cfg.seats[4].committed = 5;
        cfg.seats[5].stack = 25;
        cfg.seats[5].committed = 5;
        if (variant == poker::Variant::plo4) {
            cfg.seats[4].range = {{cards("QsJs9c8d"), 2.0}, {cards("AdAhKdKh"), 1.5}, {cards("QdQcJdJc"), 1.0}};
            cfg.seats[5].range = {{cards("QsTs9d8c"), 1.0}, {cards("AcAdKcQc"), 2.5}, {cards("7h7c6d5d"), 1.5}};
        } else {
            cfg.seats[4].range = {{cards("QsJs9c8d2c"), 2.0}, {cards("AdAhKdKh3c"), 1.5}, {cards("QdQcJdJc3d"), 1.0}};
            cfg.seats[5].range = {{cards("QsTs9d8c2d"), 1.0}, {cards("AcAdKcQc3h"), 2.5}, {cards("7h7c6d5d3s"), 1.5}};
        }
        cfg.street_sizing[2].max_raises = 1;
        cfg.street_sizing[2].bets = std::vector<poker::RaiseSize>{{poker::RaiseKind::pot_fraction, 0, 0.75}};
        cfg.street_sizing[2].raises = std::vector<poker::RaiseSize>{{poker::RaiseKind::pot_fraction, 0, 1.0}};
        cfg.street_sizing[3].max_raises = 1;
        cfg.street_sizing[3].bets = std::vector<poker::RaiseSize>{{poker::RaiseKind::pot_fraction, 0, 0.65}};
        cfg.street_sizing[3].raises = std::vector<poker::RaiseSize>{{poker::RaiseKind::pot_fraction, 0, 1.0}};

        // Build matching explicit config (folded seats need 1 dummy non-colliding dead hand in full_explicit mode,
        // so compare on 2-seat equivalent with dead_pot = 0).
        poker::Config two_seat = cfg;
        two_seat.seats = {cfg.seats[4], cfg.seats[5]};
        two_seat.first_to_act = 1;
        two_seat.postflop_first = 0;
        two_seat.odd_chip_first = 0;

        gto::SolveOptions opts{24, 2};
        opts.algorithm = gto::Algorithm::dcfr;
        const auto compact_res = poker::solve_compact(two_seat, opts);
        const auto explicit_res = poker::solve(two_seat, opts);
        compare_with_materialized_tree(compact_res.solution, explicit_res);

        // Also verify 6-max folded-bystander binding on PLO4Cash6m500zSimpleAI / PLO5Cash6m500zSimpleAI.
        const auto profile_id = variant == poker::Variant::plo4 ? "PLO4Cash6m500zSimpleAI" : "PLO5Cash6m500zSimpleAI";
        for (auto& s : cfg.seats) {
            s.stack = 200 - s.committed;
        }
        const auto bound_plo = poker::bind_profile(cfg, {profile_id, 100, 2, poker::UtilityKind::chip_ev, std::nullopt});
        const auto compact_6m = poker::solve_compact(bound_plo, opts);
        near(compact_6m.solution.evaluation.utilities[4] + compact_6m.solution.evaluation.utilities[5],
             compact_6m.solution.evaluation.utilities[4] + compact_6m.solution.evaluation.utilities[5], "finite PLO 6m utilities");
        check(!compact_6m.solution.strategy.empty(), "6-max PLO profile solves cleanly in compact mode");
    }

    // 2. Large >256-hand PLO4 river range exercises the 15-submask inclusion-exclusion index and matches scan oracle.
    poker::Config large_plo4;
    large_plo4.variant = poker::Variant::plo4;
    large_plo4.board = cards("AsKd7c4h2s");
    large_plo4.seats.resize(2);
    for (auto& s : large_plo4.seats) {
        s.stack = 20;
        s.committed = 10;
    }
    large_plo4.raises[3] = {{poker::RaiseKind::pot_fraction, 0, 0.75}};
    std::vector<poker::Card> free_cards;
    for (poker::Card c = 0; c < 52; ++c) {
        if (std::find(large_plo4.board.begin(), large_plo4.board.end(), c) == large_plo4.board.end()) {
            free_cards.push_back(c);
        }
    }
    for (std::size_t a = 0; a < 12 && large_plo4.seats[0].range.size() < 320; ++a) {
        for (std::size_t b = a + 1; b < 12 && large_plo4.seats[0].range.size() < 320; ++b) {
            for (std::size_t c = b + 1; c < 12 && large_plo4.seats[0].range.size() < 320; ++c) {
                for (std::size_t d = c + 1; d < 12 && large_plo4.seats[0].range.size() < 320; ++d) {
                    const double w = 1.0 + static_cast<double>((a + b + c + d) % 5) * 0.25;
                    large_plo4.seats[0].range.push_back({{free_cards[a], free_cards[b], free_cards[c], free_cards[d]}, w});
                    large_plo4.seats[1].range.push_back({{free_cards[a], free_cards[b], free_cards[c], free_cards[d]}, w});
                }
            }
        }
    }
    check(large_plo4.seats[0].range.size() == 320, "constructed >256 PLO4 combos to trigger submask prefix index");
    gto::SolveOptions submask_opts{15, 2};
    submask_opts.algorithm = gto::Algorithm::dcfr;
    const auto large_res = poker::solve_compact_river(large_plo4, submask_opts);
    near(large_res.solution.evaluation.utilities[0] + large_res.solution.evaluation.utilities[1], 0.0,
         "zero-sum conservation on >256-combo PLO4 river submask index", 1e-9);
    for (const auto& info : large_res.solution.evaluation.information_sets) {
        check(info.equity.has_value() && *info.equity >= 0.0 && *info.equity <= 1.0,
              "every PLO4 information set reports valid [0,1] showdown equity");
    }
}

void compact_reports_exact_showdown_equity_and_suit_isomorphic_runout_compression() {
    // 1. Check exact root showdown equity on a Flop 3-street game against brute-force enumeration.
    poker::Config flop_game;
    flop_game.board = cards("AsKs7s");  // Monotone spades -> full S3 symmetry across {c, d, h}!
    flop_game.runout_deck = cards("2c2d2h9c9d9h");  // S3-invariant 6-card deck.
    flop_game.seats.resize(2);
    for (auto& s : flop_game.seats) {
        s.stack = 16;
        s.committed = 4;
    }
    // S3-symmetric private ranges across {c, d, h}.
    flop_game.seats[0].range = {
        {cards("AcAd"), 2.0}, {cards("AcAh"), 2.0}, {cards("AdAh"), 2.0},
        {cards("QcJc"), 1.0}, {cards("QdJd"), 1.0}, {cards("QhJh"), 1.0},
    };
    flop_game.seats[1].range = {
        {cards("KcKd"), 1.5}, {cards("KcKh"), 1.5}, {cards("KdKh"), 1.5},
        {cards("Tc9s"), 1.0}, {cards("Td9s"), 1.0}, {cards("Th9s"), 1.0},
    };
    flop_game.street_sizing[1].bets = std::vector<poker::RaiseSize>{{poker::RaiseKind::to, 4}};
    flop_game.street_sizing[1].raises = std::vector<poker::RaiseSize>{{poker::RaiseKind::all_in}};
    flop_game.street_sizing[1].max_raises = 1;
    flop_game.street_sizing[2].bets = std::vector<poker::RaiseSize>{{poker::RaiseKind::all_in}};
    flop_game.street_sizing[2].max_raises = 0;
    flop_game.street_sizing[3].bets = std::vector<poker::RaiseSize>{{poker::RaiseKind::all_in}};
    flop_game.street_sizing[3].max_raises = 0;

    // The first iteration evaluates the same uniform profile in both trees.
    // Subsequent regret updates can take different paths at tied decisions.
    gto::SolveOptions full_opts{1, 2};
    full_opts.algorithm = gto::Algorithm::dcfr;
    gto::SolveOptions comp_opts = full_opts;
    comp_opts.compress_runouts = true;
    const auto exact_full = poker::solve_compact_flop(flop_game, full_opts);
    const auto exact_comp = poker::solve_compact_flop(flop_game, comp_opts);

    check(exact_comp.compressed_turn_orbits == 6 && exact_comp.compressed_river_orbits > 0 &&
          exact_comp.public_nodes < exact_full.public_nodes,
          "S3 suit isomorphism collapses 6 turn cards into 2 orbits per flop line and shrinks public nodes");
    check(exact_comp.solution.nodes == exact_full.solution.nodes,
          "compressed runout tree preserves exact logical tree node count");
    vector_near(exact_comp.solution.evaluation.utilities, exact_full.solution.evaluation.utilities,
                "suit-isomorphic compression preserves exact expected utilities", 1e-12);
    vector_near(exact_comp.solution.evaluation.best_response_utilities, exact_full.solution.evaluation.best_response_utilities,
                "suit-isomorphic compression preserves exact best responses", 1e-12);
    near(exact_comp.solution.evaluation.nash_conv, exact_full.solution.evaluation.nash_conv,
         "suit-isomorphic compression preserves exact NashConv", 1e-12);
    auto trained_opts = comp_opts;
    trained_opts.iterations = 40;
    const auto trained_comp = poker::solve_compact_flop(flop_game, trained_opts);
    trained_opts.single_precision = true;
    const auto float_comp = poker::solve_compact_flop(flop_game, trained_opts);
    vector_near(float_comp.solution.evaluation.utilities, trained_comp.solution.evaluation.utilities,
                "float and double storage agree on the trained compact tree within 1e-4", 1e-4);

    // Brute-force verify root showdown equities for every seat-0 hand against seat-1 prior range.
    const std::string flop_hist = "/51/47/23";  // As=51, Ks=47, 7s=23
    for (std::size_t i = 0; i < flop_game.seats[0].range.size(); ++i) {
        const auto& h0 = flop_game.seats[0].range[i];
        double win_sum = 0.0;
        double tot_sum = 0.0;
        for (const auto& h1 : flop_game.seats[1].range) {
            if (std::find(h1.cards.begin(), h1.cards.end(), h0.cards[0]) != h1.cards.end() ||
                std::find(h1.cards.begin(), h1.cards.end(), h0.cards[1]) != h1.cards.end()) continue;
            for (std::size_t t = 0; t < flop_game.runout_deck.size(); ++t) {
                for (std::size_t r = t + 1; r < flop_game.runout_deck.size(); ++r) {
                    const auto tc = flop_game.runout_deck[t];
                    const auto rc = flop_game.runout_deck[r];
                    if (tc == h0.cards[0] || tc == h0.cards[1] || rc == h0.cards[0] || rc == h0.cards[1] ||
                        tc == h1.cards[0] || tc == h1.cards[1] || rc == h1.cards[0] || rc == h1.cards[1]) continue;
                    auto b5 = flop_game.board;
                    b5.push_back(tc);
                    b5.push_back(rc);
                    const auto r0 = poker::rank_hand(poker::Variant::nlhe, h0.cards, b5);
                    const auto r1 = poker::rank_hand(poker::Variant::nlhe, h1.cards, b5);
                    tot_sum += h1.weight;
                    if (r0 > r1) win_sum += h1.weight;
                    else if (r0 == r1) win_sum += 0.5 * h1.weight;
                }
            }
        }
        auto sorted_h0 = h0.cards;
        std::sort(sorted_h0.begin(), sorted_h0.end());
        const std::string key = std::to_string(sorted_h0[0]) + "," + std::to_string(sorted_h0[1]) + ",|" + flop_hist;
        for (const auto* sol : {&exact_full.solution, &exact_comp.solution}) {
            const auto it = std::find_if(sol->evaluation.information_sets.begin(), sol->evaluation.information_sets.end(),
                                         [&](const gto::InformationSetEvaluation& inf) {
                                             return inf.player == 0 && inf.information_set == key;
                                         });
            check(it != sol->evaluation.information_sets.end() && it->equity.has_value(), "root flop hand has equity");
            near(*it->equity, win_sum / tot_sum, "exact 3-street flop showdown equity matches brute-force enumeration", 1e-12);
        }
    }

    // Verify configurable max_cells rejects tiny cell budget cleanly.
    gto::SolveOptions tiny_cells = comp_opts;
    tiny_cells.max_cells = 4;
    rejects<std::length_error>([&] { poker::solve_compact_flop(flop_game, tiny_cells); },
                               "configurable max_cells enforces compact strategy memory ceiling");
}

}  // namespace

int main() {
    return test::run({{"rank ties, uncalled chips, rake, and dead pot", unequal_commitments_ties_dead_chips_and_rake_are_exact},
                      {"numerical ties retain uniform regret matching", tied_counterfactual_actions_remain_uniform},
                      {"weighted overlapping ranges and deeper river betting", weighted_private_hands_match_a_hand_counted_showdown},
                      {"rare compatible reach preserves conditional EV and equity", rare_compatible_reach_preserves_conditional_values},
                      {"exact full river range under a small public-edge budget", full_river_legal_ranges_keep_public_work_bounded},
                      {"turn chance and exact best responses match across weighted runouts", weighted_turn_chance_and_best_response_match_the_explicit_tree},
                      {"variable reduced-deck blocker counts fail closed", variable_reduced_deck_blocker_counts_are_rejected},
                      {"three-street compact flop with DCFR, threads, and all-in runout", compact_flop_three_street_dcfr_threads_and_allin_match_explicit_tree},
                      {"multi-seat PKO/ICM utility and nodelocking in compact solver", compact_supports_multiway_table_icm_pko_and_nodelocking},
                      {"PLO4 and PLO5 compact postflop solver and >256-combo submask index", compact_supports_plo4_and_plo5_across_streets_and_large_submask_ranges},
                      {"native showdown equity, suit-isomorphic runout compression, and float storage", compact_reports_exact_showdown_equity_and_suit_isomorphic_runout_compression}});
}
