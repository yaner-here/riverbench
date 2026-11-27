#include "gto/poker.hpp"
#include "test_support.hpp"

#include <algorithm>
#include <limits>
#include <set>

namespace {

namespace poker = gto::poker;
using poker::Card;
using poker::Chips;
using poker::Config;
using poker::RaiseKind;
using poker::Seat;
using poker::Terminal;
using poker::Variant;
using test::check;
using test::near;
using test::rejects;
using test::vector_near;

std::vector<Card> cards(std::string_view text) {
    std::vector<Card> result;
    for (std::size_t index = 0; index < text.size(); index += 2) {
        result.push_back(poker::parse_card(text.substr(index, 2)));
    }
    return result;
}

Seat seat(std::string_view hand, Chips stack = 0, Chips committed = 0) {
    Seat out;
    out.stack = stack;
    out.committed = committed;
    out.range = {{cards(hand), 1}};
    return out;
}

Config hold_em() {
    Config config;
    config.board = cards("2c3d7h8s9c");
    config.seats = {seat("AsAh", 0, 6), seat("KsKd", 0, 6)};
    return config;
}

void omaha_uses_exactly_two_private_and_three_board_cards() {
    const auto royal_board = cards("AsKsQsJsTs");
    const auto hold_em_plays_board = poker::rank_hand(Variant::nlhe, cards("2c3d"), royal_board);
    check(hold_em_plays_board == poker::rank_hand(Variant::nlhe, cards("9s8s"), royal_board),
          "Hold'em can play the board");
    check(poker::rank_hand(Variant::plo4, cards("2c3d4h5c"), royal_board)
          < poker::rank_hand(Variant::plo4, cards("9s8s7c6d"), royal_board),
          "PLO4 cannot play all five board cards");
    const auto four_spades = cards("AsKsQsJs2c");
    check(poker::rank_hand(Variant::plo5, cards("Ts9d8c7h4d"), four_spades)
          < poker::rank_hand(Variant::plo5, cards("8s7s6h4d5h"), four_spades),
          "PLO5 cannot make a flush from one private card and four board cards");
    const auto two_spades = cards("2s3sKdQhJc");
    check(poker::rank_hand(Variant::plo4, cards("AsKsQs7d"), two_spades)
          < poker::rank_hand(Variant::plo4, cards("AdTd8c9c"), two_spades),
          "PLO4 cannot make a flush from three private cards and two board cards");
    check(poker::rank_hand(Variant::plo5, cards("9s2c3d4h8s"), royal_board)
          > poker::rank_hand(Variant::plo5, cards("9s2c3d4h7s"), royal_board),
          "PLO5 can use its fifth private card in the optimal pair");
}

void omaha_variants_settle_known_showdowns() {
    for (const auto variant : {Variant::plo4, Variant::plo5}) {
        Config config;
        config.variant = variant;
        config.board = cards("AsKsQsJsTs");
        if (variant == Variant::plo4) {
            config.seats = {seat("9s8s7c6d", 0, 6), seat("2c3d4h5c", 0, 6)};
        } else {
            config.seats = {seat("9s8s7c6dTd", 0, 6), seat("2c3d4h5c9d", 0, 6)};
        }
        const auto result = poker::solve(config, {1, 2});
        vector_near(result.evaluation.utilities, {6, -6}, "both Omaha variants enforce their own showdown rules");
        near(result.evaluation.nash_conv, 0, "forced all-in leaves no unilateral deviation");
    }
}

void multiway_showdown_awards_flushes_by_variant() {
    Config config;
    config.board = cards("AsJs9s8s2s");
    config.seats = {seat("KsQd", 0, 6), seat("QsTd", 0, 6), seat("KhKd", 0, 6)};
    const auto nlhe = poker::solve(config, {1, 3});
    vector_near(nlhe.evaluation.utilities, {12, -6, -6}, "a king kicker beats lower river flushes in Hold'em");

    config.variant = Variant::plo5;
    config.seats = {seat("KsQd2c3c4d", 0, 6), seat("QsTsTd5c6d", 0, 6), seat("KhKd7d7c8d", 0, 6)};
    const auto omaha = poker::solve(config, {1, 3});
    vector_near(omaha.evaluation.utilities, {-6, 12, -6}, "only the player with two spades makes a PLO5 flush");
}

void ranker_distinguishes_wheel_and_kickers() {
    const auto wheel_board = cards("As2c3hKd9c");
    check(poker::rank_hand(Variant::nlhe, cards("4d5s"), wheel_board)
          > poker::rank_hand(Variant::nlhe, cards("AhAd"), wheel_board), "ace-low straight outranks trips");
    const auto pair_board = cards("AsAh2c3d9c");
    check(poker::rank_hand(Variant::nlhe, cards("KsQd"), pair_board)
          > poker::rank_hand(Variant::nlhe, cards("KdJc"), pair_board), "second kicker breaks tied pairs");
}

void joint_range_chance_accounts_for_blockers_and_weights() {
    auto config = hold_em();
    config.seats[0].range = {{cards("AsAh"), 2}, {cards("KcKd"), 1}};
    config.seats[1].range = {{cards("AsAd"), 3}, {cards("QcQd"), 5}};
    const auto game = poker::build_game(config);
    const auto& root = game.nodes[game.root];
    check(root.kind == gto::NodeKind::chance && root.edges.size() == 3, "one blocked deal leaves three joint outcomes");
    std::vector<double> probabilities;
    for (const auto& edge : root.edges) probabilities.push_back(edge.probability);
    std::sort(probabilities.begin(), probabilities.end());
    vector_near(probabilities, {3.0 / 18, 5.0 / 18, 10.0 / 18}, "joint deal probabilities");
    const auto result = poker::solve(config, {2, 2});
    vector_near(result.evaluation.utilities, {4, -4}, "wins 15 of 18 units at +6 and loses 3 at -6");
}

void chance_runout_excludes_all_dealt_cards() {
    auto config = hold_em();
    config.board.pop_back();
    std::set<Card> rivers;
    config.utility = [&](const Terminal& terminal) {
        check(terminal.board.size() == 5, "all-in showdown has a complete board");
        check(rivers.insert(terminal.board.back()).second, "river is dealt only once for this fixed private deal");
        return std::vector<double>{double(terminal.final_stacks[0] - terminal.initial_stacks[0]),
                                   double(terminal.final_stacks[1] - terminal.initial_stacks[1])};
    };
    const auto result = poker::solve(config, {1, 2});
    check(rivers.size() == 44, "four board cards and four private cards leave 44 rivers");
    for (const auto blocker : cards("2c3d7h8sAsAhKsKd")) {
        check(rivers.count(blocker) == 0, "board and private blockers cannot arrive on the river");
    }
    vector_near(result.evaluation.utilities, {60.0 / 11, -60.0 / 11}, "two live kings beat the aces on 2 of 44 rivers");

    rivers.clear();
    config.runout_deck = cards("AsAdKcQd");
    const auto limited = poker::solve(config, {1});
    check(rivers == std::set<Card>{poker::parse_card("Ad"), poker::parse_card("Kc"), poker::parse_card("Qd")},
          "custom chance deck conditions on blockers within the deck");
    vector_near(limited.evaluation.utilities, {2, -2}, "wins two of the three unblocked candidate rivers");

    config.utility = {};
    config.seats.push_back(seat("Kc2d", 10));
    config.seats.back().folded = true;
    const auto folded_blocker = poker::solve(config, {1, 3});
    vector_near(folded_blocker.evaluation.utilities, {6, -6, 0}, "a folded seat's king remains blocked at chance nodes");
    config.seats.back().range.clear();
    rejects<std::invalid_argument>([&] { poker::build_game(config); }, "folded seats require an explicit dead-card range");
}

void river_information_sets_share_one_own_hand_across_private_deals() {
    auto config = hold_em();
    config.seats[0].stack = 10;
    config.seats[1].stack = 10;
    config.seats[1].range.push_back({cards("QdQc"), 1});
    config.raises[3] = {{RaiseKind::to, 4}};
    const auto game = poker::build_game(config);
    const auto& root = game.nodes[game.root];
    check(root.kind == gto::NodeKind::chance && root.edges.size() == 2, "both private deals are possible");
    const auto& first = game.nodes[root.edges[0].child];
    const auto& second = game.nodes[root.edges[1].child];
    check(first.kind == gto::NodeKind::decision && second.kind == gto::NodeKind::decision,
          "the first actor can select a river action in both worlds");
    check(first.player == 0 && second.player == 0 && first.information_set == second.information_set,
          "the first actor's information set cannot depend on the opponent's hidden cards");
    const auto serial = poker::solve(config, {100, 1});
    const auto result = poker::solve(config, {100, 2});
    check(result.evaluation.nash_conv < .3, "bounded small Hold'em river game is near equilibrium");
    check(result.strategy.size() == serial.strategy.size(), "poker solve has the same rows across thread counts");
    for (std::size_t index = 0; index < result.strategy.size(); ++index) {
        const auto& row = result.strategy[index];
        const auto& expected = serial.strategy[index];
        check(row.player == expected.player && row.information_set == expected.information_set
              && row.probabilities == expected.probabilities, "poker solve has identical strategy across threads");
    }
    check(result.evaluation.utilities == serial.evaluation.utilities
          && result.evaluation.best_response_utilities == serial.evaluation.best_response_utilities
          && result.evaluation.nash_conv == serial.evaluation.nash_conv, "poker solve has identical evaluation across threads");
}

void side_pots_keep_folded_chips_and_return_uncalled_excess() {
    auto config = hold_em();
    config.seats = {seat("9d9h", 0, 10), seat("AsAh", 0, 20), seat("AdAc", 0, 50), seat("KsKh", 0, 40)};
    config.seats[3].folded = true;
    std::vector<Chips> final_stacks;
    config.utility = [&](const Terminal& terminal) {
        final_stacks = terminal.final_stacks;
        return std::vector<double>{0, 0, 0, 0};
    };
    poker::build_game(config);
    check(final_stacks == std::vector<Chips>{40, 15, 65, 0},
          "short stack wins 40, tied medium stack gets 15, deep stack gets 15 + 40 + 10 uncalled");
    config.utility = {};
    const auto result = poker::solve(config, {1, 4});
    vector_near(result.evaluation.utilities, {30, -5, 15, -40}, "side-pot terminal result conserves chips");
}

void odd_chips_follow_the_configured_seat_order() {
    auto config = hold_em();
    config.seats = {seat("AsAh", 0, 2), seat("KsKh", 0, 2), seat("AdAc", 0, 2)};
    config.seats[1].dead_committed = 1;
    config.odd_chip_first = 1;
    const auto result = poker::solve(config, {1, 3});
    vector_near(result.evaluation.utilities, {1, -3, 2}, "seat two takes the odd chip after losing seat one");
}

void icm_is_independent_of_seat_order_and_chip_scale() {
    vector_near(poker::icm_equities({50, 30, 20}, {60, 30, 10}), {585.0 / 14, 32.5, 180.0 / 7},
                "hand-enumerated three-player ICM");
    vector_near(poker::icm_equities({200, 500, 300}, {60, 30, 10}), {180.0 / 7, 585.0 / 14, 32.5},
                "permuting seats permutes equities and rescaling chips preserves them");
    vector_near(poker::icm_equities({6, 4}, {100, 0}), {60, 40}, "winner-take-all ICM equals chip share");
    rejects<std::invalid_argument>([] { poker::icm_equities({0, 30, 20}, {60, 30, 10}); },
                                   "ICM requires remaining positive stacks");
}

void supplied_terminal_bounty_changes_objective() {
    auto config = hold_em();
    config.utility = [](const Terminal& terminal) {
        const bool took_last_chips = terminal.final_stacks[1] == 0 && terminal.final_stacks[0] == 12;
        return std::vector<double>{took_last_chips ? 30.0 : 0.0, 0.0};
    };
    const auto result = poker::solve(config, {1, 2});
    vector_near(result.evaluation.utilities, {30, 0}, "explicit knockout utility replaces chip EV");
    vector_near(result.evaluation.best_response_utilities, {30, 0}, "best responses use the explicit objective");
}

std::size_t child_for(const gto::Node& node, std::string_view action) {
    const auto edge = std::find_if(node.edges.begin(), node.edges.end(), [&](const gto::Edge& candidate) {
        return candidate.action == action;
    });
    check(edge != node.edges.end(), std::string("missing action ") + std::string(action));
    return edge->child;
}

std::vector<std::string> actions_of(const gto::Node& node) {
    std::vector<std::string> actions;
    for (const auto& edge : node.edges) actions.push_back(edge.action);
    return actions;
}

const gto::Node& first_deal_node(const gto::Game& game) {
    const auto& root = game.nodes[game.root];
    check(root.kind == gto::NodeKind::chance && root.edges.size() == 1, "expected one explicit joint deal");
    return game.nodes[root.edges[0].child];
}

void pot_limit_caps_the_raise_to_pot_after_call_plus_price() {
    for (const auto variant : {Variant::plo4, Variant::plo5}) {
        Config config;
        config.variant = variant;
        config.board = cards("AsKsQsJsTs");
        config.seats = variant == Variant::plo4
            ? std::vector<Seat>{seat("9s8s7c6d", 100, 5), seat("2c3d4h5c", 100, 13)}
            : std::vector<Seat>{seat("9s8s7c6dTd", 100, 5), seat("2c3d4h5c9d", 100, 13)};
        config.seats[1].street_committed = 8;
        config.seats[1].last_acted_bet = 8;
        config.current_bet = 8;
        config.last_full_raise = 8;
        config.raises[3] = {{RaiseKind::to, 15}, {RaiseKind::to, 34}, {RaiseKind::to, 35},
                            {RaiseKind::pot_fraction, 0, 1}, {RaiseKind::all_in}};
        const auto game = poker::build_game(config);
        const auto& node = first_deal_node(game);
        // Before action, the pot is 18 and the call is 8. Potting raises 26 on top of 8.
        check(actions_of(node) == std::vector<std::string>{"fold", "call", "raise:34"},
              "reject sub-minimum raise and over-pot targets, deduplicate the pot-size raise");
    }
}

void short_all_ins_reopen_betting_when_cumulative_increase_is_full() {
    Config config = hold_em();
    config.seats = {seat("AsAh", 50, 10), seat("KsKh", 0, 12), seat("QsQh", 0, 14), seat("JsJh", 50, 10)};
    for (auto& player : config.seats) player.street_committed = player.committed;
    config.seats[0].last_acted_bet = 10;
    config.seats[3].last_acted_bet = 10;
    config.last_full_raise = 4;
    config.current_bet = 14;
    config.raises[3] = {{RaiseKind::to, 18}};
    auto game = poker::build_game(config);
    check(actions_of(first_deal_node(game)) == std::vector<std::string>{"fold", "call", "raise:18"},
          "facing two short all-ins totaling a full raise reopens betting");

    config.current_bet = 13;
    config.seats[2].committed = 13;
    config.seats[2].street_committed = 13;
    game = poker::build_game(config);
    check(actions_of(first_deal_node(game)) == std::vector<std::string>{"fold", "call"},
          "a cumulative increase below the full raise only allows fold or call");

    config.seats[3].stack = 0;
    config.seats[0].last_acted_bet.reset();
    game = poker::build_game(config);
    check(actions_of(first_deal_node(game)) == std::vector<std::string>{"fold", "call"},
          "a player cannot raise when nobody else has chips to call");
}

void big_blind_retains_its_option_and_no_flop_fold_takes_no_rake() {
    Config config;
    config.seats = {seat("AsAh", 30, 1), seat("KsKh", 30, 2)};
    config.seats[0].street_committed = 1;
    config.seats[1].street_committed = 2;
    config.current_bet = 2;
    config.minimum_bet = 2;
    config.last_full_raise = 2;
    config.runout_deck = cards("2c3d7h8s9c");
    config.raises[0] = {{RaiseKind::to, 4}};
    config.rake = poker::CashRake{1, 10, true};
    const auto game = poker::build_game(config);
    const auto& first = first_deal_node(game);
    const auto& blind = game.nodes[child_for(first, "call")];
    check(blind.player == 1 && actions_of(blind) == std::vector<std::string>{"check", "raise:4"},
          "a posted big blind has a raise option when the small blind calls");
    vector_near(game.nodes[child_for(first, "fold")].utilities, {-1, 1},
                "preflop fold does not rake the pot and returns the uncalled full-blind chip");

    config.rake->no_flop_no_drop = false;
    const auto raked = poker::build_game(config);
    vector_near(raked.nodes[child_for(first_deal_node(raked), "fold")].utilities, {-1, -1},
                "rake counts matched chips only and excludes the returned overage");
}

void folded_wagers_cannot_create_extra_odd_chips() {
    auto config = hold_em();
    config.seats = {seat("AsAh", 0, 4), seat("AcAd", 0, 4), seat("KsKh", 10, 1),
                    seat("QsQh", 10, 2), seat("JsJh", 10, 3)};
    for (std::size_t index = 2; index < config.seats.size(); ++index) config.seats[index].folded = true;
    const auto result = poker::solve(config, {1});
    // All fourteen chips belong in the same pot. Tilt from independently rounding
    // the 5, 4, 3 and 2-chip contribution slices would incorrectly pay 8 and 6.
    vector_near(result.evaluation.utilities, {3, 3, -1, -2, -3}, "tied winning hands each receive seven chips");
}

void cash_rake_is_capped_and_reported_at_settlement() {
    auto config = hold_em();
    config.rake = poker::CashRake{.25, 2, true};
    std::vector<poker::Pot> pots;
    config.utility = [&](const Terminal& terminal) {
        pots = terminal.pots;
        return std::vector<double>{0, 0};
    };
    poker::build_game(config);
    check(pots.size() == 1 && pots[0].amount == 12 && pots[0].rake == 2,
          "12 chips at 25% hits the table's 2-chip rake cap");
    config.utility = {};
    const auto result = poker::solve(config, {1, 2});
    vector_near(result.evaluation.utilities, {4, -6}, "winner receives 10 after rake from a 12-chip pot");
}

void fractional_chip_amounts_preserve_exact_decimal_boundaries() {
    auto config = hold_em();
    config.seats[0].committed = 50;
    config.seats[1].committed = 50;
    config.rake = poker::CashRake{.06, 10, false};
    const auto result = poker::solve(config, {1});
    vector_near(result.evaluation.utilities, {44, -50}, "100 chips at 6 percent yields six chips of rake");

    config = hold_em();
    for (auto& player : config.seats) {
        player.committed = 5;
        player.stack = 10;
    }
    config.raises[3] = {{RaiseKind::pot_fraction, 0, .3}};
    const auto game = poker::build_game(config);
    check(actions_of(first_deal_node(game)) == std::vector<std::string>{"check", "raise:3"},
          "30 percent of a ten-chip pot makes a three-chip opening bet");
}

void invalid_poker_inputs_and_budgets_are_rejected() {
    rejects<std::invalid_argument>([] { poker::parse_card("10s"); }, "invalid card notation");
    rejects<std::invalid_argument>([] { poker::parse_card("Zx"); }, "invalid rank and suit");
    auto config = hold_em();
    config.board[4] = config.board[0];
    rejects<std::invalid_argument>([&] { poker::build_game(config); }, "duplicate board card");
    config = hold_em();
    config.seats[0].range = {{cards("AsAs"), 1}};
    rejects<std::invalid_argument>([&] { poker::build_game(config); }, "duplicate private card");
    config = hold_em();
    config.seats[0].range = {{cards("2cAs"), 1}};
    rejects<std::invalid_argument>([&] { poker::build_game(config); }, "no board-compatible private deal");
    config = hold_em();
    config.seats[1].range = {{cards("AsAd"), 1}};
    rejects<std::invalid_argument>([&] { poker::build_game(config); }, "no card-compatible joint deal");
    config = hold_em();
    config.seats[0].range[0].weight = std::numeric_limits<double>::infinity();
    rejects<std::invalid_argument>([&] { poker::build_game(config); }, "invalid range weight");
    config = hold_em();
    config.variant = Variant::plo5;
    rejects<std::invalid_argument>([&] { poker::build_game(config); }, "PLO5 requires five private cards");
    config = hold_em();
    config.board.pop_back();
    gto::SolveOptions limits;
    limits.max_nodes = 3;
    rejects<std::length_error>([&] { poker::build_game(config, limits); }, "chance expansion respects node budget");
    config = hold_em();
    config.seats[0].range.push_back({cards("QcQd"), 1});
    config.max_range_combinations = 1;
    rejects<std::length_error>([&] { poker::build_game(config); }, "joint private range expansion respects deal budget");
}

void street_sizing_separates_bets_raises_positions_and_max_raises() {
    Config config = hold_em();
    for (auto& s : config.seats) {
        s.stack = 40;
        s.committed = 5;
    }
    config.postflop_first = 0;  // Seat 0 is OOP, Seat 1 is IP.
    poker::StreetSizing river_sizing;
    river_sizing.oop_bets = std::vector<poker::RaiseSize>{};  // OOP cannot donk-bet.
    river_sizing.ip_bets = std::vector<poker::RaiseSize>{{RaiseKind::to, 4}, {RaiseKind::to, 8}};
    river_sizing.oop_raises = std::vector<poker::RaiseSize>{{RaiseKind::to, 14}};
    river_sizing.ip_raises = std::vector<poker::RaiseSize>{{RaiseKind::to, 26}};
    river_sizing.max_raises = 1;  // At most 1 raise after the opening bet.
    config.street_sizing[3] = river_sizing;

    const auto game = poker::build_game(config);
    const auto& oop_root = first_deal_node(game);
    check(actions_of(oop_root) == std::vector<std::string>{"check"},
          "engaged empty oop_bets disables OOP donk leads");
    const auto& ip_after_check = game.nodes[child_for(oop_root, "check")];
    check(actions_of(ip_after_check) == std::vector<std::string>{"check", "raise:4", "raise:8"},
          "IP receives its dedicated ip_bets candidates");
    const auto& oop_vs_bet = game.nodes[child_for(ip_after_check, "raise:4")];
    check(actions_of(oop_vs_bet) == std::vector<std::string>{"fold", "call", "raise:14"},
          "OOP check-raise uses oop_raises");
    const auto& ip_vs_xr = game.nodes[child_for(oop_vs_bet, "raise:14")];
    check(actions_of(ip_vs_xr) == std::vector<std::string>{"fold", "call"},
          "max_raises=1 blocks IP 3-betting over the check-raise");
}

void cfr_plus_dcfr_and_nodelocking_work_on_poker_trees() {
    auto config = hold_em();
    for (auto& s : config.seats) {
        s.stack = 12;
        s.committed = 4;
    }
    config.seats[0].range = {{cards("AsAh"), 1}, {cards("QdJc"), 1}};
    config.seats[1].range = {{cards("KsKd"), 1}, {cards("KhQh"), 1}};
    config.raises[3] = {{RaiseKind::to, 4}, {RaiseKind::all_in}};

    gto::SolveOptions vanilla_opts{60, 2};
    vanilla_opts.algorithm = gto::Algorithm::vanilla;
    gto::SolveOptions cfrp_opts = vanilla_opts;
    cfrp_opts.algorithm = gto::Algorithm::cfr_plus;
    gto::SolveOptions dcfr_opts = vanilla_opts;
    dcfr_opts.algorithm = gto::Algorithm::dcfr;

    const auto vanilla = poker::solve(config, vanilla_opts);
    const auto cfrp = poker::solve(config, cfrp_opts);
    const auto dcfr = poker::solve(config, dcfr_opts);
    check(cfrp.evaluation.nash_conv < vanilla.evaluation.nash_conv, "CFR+ converges faster than vanilla CFR");
    check(dcfr.evaluation.nash_conv < vanilla.evaluation.nash_conv, "DCFR converges faster than vanilla CFR");

    // Lock seat 0's bluff QdJc at river root (2c=0, 3d=5, 7h=22, 8s=27, 9c=28) to always check.
    config.locks = {{0, "/0/5/22/27/28", "QdJc", {1.0, 0.0, 0.0}}};
    const auto locked = poker::solve(config, dcfr_opts);
    check(locked.evaluation.locked_information_sets == 1, "exactly one hand-history information set locked");
    check(locked.evaluation.constrained_nash_conv < 0.05, "unlocked sets converge to constrained equilibrium");
    check(locked.evaluation.nash_conv >= locked.evaluation.constrained_nash_conv - 1e-9,
          "unconstrained exploitability is at least constrained exploitability");
}

void live_straddle_opening_preflop_distinguishes_limps_and_cold_calls() {
    // 6-Max table with SB=50 (seat 4), BB=100 (seat 5), UTG Straddle=200 (seat 0), first_to_act=HJ (seat 1).
    auto make_straddle_preflop = [](bool allow_limp, bool allow_cold_call) {
        Config cfg;
        cfg.runout_deck = cards("2c3d7h8s9c");  // Fixed single board runout so explicit tree stays tiny.
        cfg.minimum_bet = 100;
        cfg.current_bet = 200;
        cfg.last_full_raise = 100;
        cfg.first_to_act = 1;
        cfg.postflop_first = 4;
        cfg.live_straddle = std::make_pair(std::size_t{0}, Chips{200});
        cfg.allow_limp = allow_limp;
        cfg.allow_cold_call = allow_cold_call;
        const std::array<std::string_view, 6> hands{"AsAh", "KsKh", "QsQh", "JsJh", "TsTh", "9s9h"};
        cfg.seats.resize(6);
        for (std::size_t i = 0; i < 6; ++i) {
            cfg.seats[i] = seat(hands[i], 10000, 0);
        }
        cfg.seats[4].stack -= 50;
        cfg.seats[4].committed = 50;
        cfg.seats[4].street_committed = 50;
        cfg.seats[5].stack -= 100;
        cfg.seats[5].committed = 100;
        cfg.seats[5].street_committed = 100;
        cfg.seats[5].dead_committed = 50;
        cfg.seats[0].stack -= 200;
        cfg.seats[0].committed = 200;
        cfg.seats[0].street_committed = 200;
        cfg.raises[0] = {{RaiseKind::to, 400}};
        return cfg;
    };

    // Case 1: allow_limp=false, allow_cold_call=true -> HJ facing unraised 200 straddle cannot limp ("call" omitted).
    const auto no_limp_game = poker::build_game(make_straddle_preflop(false, true));
    const auto& hj_no_limp = first_deal_node(no_limp_game);
    check(hj_no_limp.player == 1 && actions_of(hj_no_limp) == std::vector<std::string>{"fold", "raise:400"},
          "NoLimp blocks limping into an unraised 2bb live straddle");

    // Case 2: allow_limp=true, allow_cold_call=false -> HJ CAN limp into unraised straddle,
    // but after HJ raises to 400, CO (0 invested) and SB (50 < 100 invested) cannot cold-call,
    // while BB (100 invested) and UTG Straddle (200 invested) CAN call to defend!
    const auto no_cold_game = poker::build_game(make_straddle_preflop(true, false));
    const auto& hj_open = first_deal_node(no_cold_game);
    check(actions_of(hj_open) == std::vector<std::string>{"fold", "call", "raise:400"},
          "NoColdCall still permits calling an unraised live straddle when limps are allowed");

    const auto& co_vs_raise = no_cold_game.nodes[child_for(hj_open, "raise:400")];
    check(co_vs_raise.player == 2 && actions_of(co_vs_raise) == std::vector<std::string>{"fold"},
          "CO cannot cold-call 400 when allow_cold_call is false");
    const auto& btn_vs_raise = no_cold_game.nodes[child_for(co_vs_raise, "fold")];
    const auto& sb_vs_raise = no_cold_game.nodes[child_for(btn_vs_raise, "fold")];
    check(sb_vs_raise.player == 4 && actions_of(sb_vs_raise) == std::vector<std::string>{"fold"},
          "SB with 0.5bb invested cannot cold-call 400 when allow_cold_call is false");
    const auto& bb_vs_raise = no_cold_game.nodes[child_for(sb_vs_raise, "fold")];
    check(bb_vs_raise.player == 5 && actions_of(bb_vs_raise) == std::vector<std::string>{"fold", "call"},
          "BB with 1bb posted can defend by calling 400");
    const auto& utg_vs_raise = no_cold_game.nodes[child_for(bb_vs_raise, "fold")];
    check(utg_vs_raise.player == 0 && actions_of(utg_vs_raise) == std::vector<std::string>{"fold", "call"},
          "UTG straddler with 2bb posted can defend by calling 400");
}

}  // namespace

int main() {
    return test::run({{"Omaha uses exactly two private cards and three board cards", omaha_uses_exactly_two_private_and_three_board_cards},
                      {"PLO4 and PLO5 showdown pots", omaha_variants_settle_known_showdowns},
                      {"Hold'em five-card rank and kickers", ranker_distinguishes_wheel_and_kickers},
                      {"multiway Hold'em versus Omaha flush rules", multiway_showdown_awards_flushes_by_variant},
                      {"joint range weights after blockers", joint_range_chance_accounts_for_blockers_and_weights},
                      {"all-in chance runout and blockers", chance_runout_excludes_all_dealt_cards},
                      {"poker information sets and bounded river solve", river_information_sets_share_one_own_hand_across_private_deals},
                      {"multiway side pots and uncalled excess", side_pots_keep_folded_chips_and_return_uncalled_excess},
                      {"odd chip seat order", odd_chips_follow_the_configured_seat_order},
                      {"hand-enumerated ICM", icm_is_independent_of_seat_order_and_chip_scale},
                      {"explicit knockout objective", supplied_terminal_bounty_changes_objective},
                      {"Pot-Limit raise cap and minimum", pot_limit_caps_the_raise_to_pot_after_call_plus_price},
                      {"cumulative short all-ins reopen betting", short_all_ins_reopen_betting_when_cumulative_increase_is_full},
                      {"blind option and no-flop no-drop", big_blind_retains_its_option_and_no_flop_fold_takes_no_rake},
                      {"same-eligibility wagers do not create extra odd chips", folded_wagers_cannot_create_extra_odd_chips},
                      {"rake cap and terminal reporting", cash_rake_is_capped_and_reported_at_settlement},
                      {"decimal bet and rake integer boundaries", fractional_chip_amounts_preserve_exact_decimal_boundaries},
                      {"invalid cards, ranges and build budgets", invalid_poker_inputs_and_budgets_are_rejected},
                      {"street sizing separates bet/raise, OOP/IP, and max_raises", street_sizing_separates_bets_raises_positions_and_max_raises},
                      {"CFR+, DCFR, and nodelocking on poker trees", cfr_plus_dcfr_and_nodelocking_work_on_poker_trees},
                      {"live straddle opening_preflop vs cold-call rules", live_straddle_opening_preflop_distinguishes_limps_and_cold_calls}});
}
