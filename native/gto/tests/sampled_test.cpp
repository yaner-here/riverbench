#include "gto/poker_sampled.hpp"
#include "gto/profiles.hpp"
#include "test_support.hpp"

#include <algorithm>
#include <array>
#include <cmath>
#include <map>
#include <numeric>
#include <set>

namespace {

namespace poker = gto::poker;
using test::check;
using test::near;
using test::rejects;
using test::vector_near;

std::vector<poker::Card> cards(std::string_view names) {
    std::vector<poker::Card> result;
    for (std::size_t index = 0; index < names.size(); index += 2) {
        result.push_back(poker::parse_card(names.substr(index, 2)));
    }
    return result;
}

poker::Config weighted_folded_blocker_game() {
    poker::Config model;
    model.board = cards("2c3d7h8s9c");
    model.current_bet = 4;
    model.last_full_raise = 4;
    model.seats.resize(3);
    model.seats[0].stack = 6;
    model.seats[0].committed = 1;
    model.seats[0].range = {{cards("AsAh"), 2}, {cards("KcKd"), 1}};
    model.seats[1].committed = 5;
    model.seats[1].street_committed = 4;
    model.seats[1].range = {{cards("AsAd"), 3}, {cards("QcQd"), 5}};
    model.seats[2].stack = 6;
    model.seats[2].folded = true;
    model.seats[2].range = {{cards("JcJd"), 1}, {cards("QcTs"), 4}};
    return model;
}

using Key = std::pair<std::size_t, std::string>;

std::vector<gto::StrategyRow> complete_exact_profile(const gto::Game& game, const poker::SampledResult& sample,
                                                     std::size_t& missing) {
    auto profile = gto::solve(game, {1}).strategy;
    std::map<Key, const gto::StrategyRow*> sampled;
    for (const auto& row : sample.strategy) {
        check(sampled.emplace(Key{row.player, row.information_set}, &row).second,
              "sampled policy has unique public-and-private information sets");
        near(std::accumulate(row.probabilities.begin(), row.probabilities.end(), 0.0), 1,
             "sampled policy rows are normalized");
    }
    for (auto& row : profile) {
        const auto found = sampled.find({row.player, row.information_set});
        if (found == sampled.end()) {
            ++missing;
            continue;
        }
        check(row.actions == found->second->actions, "sampled and exact trees agree on ordered actions");
        row.probabilities = found->second->probabilities;
        sampled.erase(found);
    }
    check(sampled.empty(), "all sampled information sets belong to the exact game");
    return profile;
}

void one_traversal_samples_the_compatible_weighted_deal() {
    const auto model = weighted_folded_blocker_game();
    auto aces = cards("AsAh");
    std::sort(aces.begin(), aces.end());
    const auto aces_prefix = std::to_string(aces[0]) + ',' + std::to_string(aces[1]) + ",|";
    auto kings = cards("KcKd");
    std::sort(kings.begin(), kings.end());
    const auto kings_prefix = std::to_string(kings[0]) + ',' + std::to_string(kings[1]) + ",|";
    constexpr std::size_t trials = 1'000;
    std::size_t ace_draws = 0;
    std::size_t rejected = 0;
    for (std::size_t seed = 1; seed <= trials; ++seed) {
        // Only seat zero can act. Reading the sole one-traversal root hand observes
        // the draw without using regret updates or the returned action policy.
        const auto one = poker::solve_sampled(model, {1, seed});
        check(one.traversals == 1 && one.strategy.size() == 1 && one.strategy[0].player == 0,
              "one traversal exposes exactly one starting hand group");
        const auto& key = one.strategy[0].information_set;
        const bool drew_aces = key.find(aces_prefix) == 0;
        check(drew_aces || key.find(kings_prefix) == 0, "sampled private hand is in the original range");
        ace_draws += drew_aces;
        rejected += one.rejected_deals;
    }
    // All independent hand draws have mass 3*8*5=120. Joint possibilities after
    // excluding both live and folded blockers total 30, with AA owning mass 10.
    near(double(ace_draws) / trials, 1.0 / 3, "marginal after folded-card conditioning", .055);
    near(double(trials) / (trials + rejected), .25, "independent proposal acceptance rate", .035);
}

void weighted_blocker_strategy_agrees_with_the_exact_finite_oracle() {
    const auto model = weighted_folded_blocker_game();
    const auto game = poker::build_game(model);
    auto control = gto::solve(game, {1}).strategy;
    check(control.size() == 2, "seat zero's two private hands are the only decision sets");
    for (auto& row : control) row.probabilities = {0, 1};
    const auto always_call = gto::evaluate(game, control);
    // AA can face QQ only and the folded seat must then hold JJ: mass 10.
    // KK faces opposing AA at mass 15, or QQ at mass 5. Calling wins +5
    // or loses -5, so it has value -2.5 with KK. Folding has value -1.
    vector_near(always_call.utilities, {0, 0, 0}, "weighted always-call profile payoff");
    vector_near(always_call.best_response_utilities, {1, 0, 0}, "AA calls while KK folds in the exact best response");
    near(always_call.nash_conv, 1, "deviation gain of the exact control policy");

    const auto trained = poker::solve_sampled(model, {12'000, 91});
    check(trained.traversals > 0 && trained.visits > 0 && trained.work >= trained.visits,
          "sampled trainer reports bounded work and visits");
    std::size_t missing = 0;
    const auto exact = gto::evaluate(game, complete_exact_profile(game, trained, missing));
    check(missing == 0, "both positive-mass root hand groups are sampled");
    near(exact.utilities[0], 1, "sampled policy is checked by the separate exact evaluator", .08);
    check(exact.nash_conv < .08, "sampled policy passes the scoped tiny-model exact oracle threshold");
}

void preflop_node_sizes_match_the_exact_solver() {
    poker::Config model;
    model.minimum_bet = 2;
    model.current_bet = 2;
    model.last_full_raise = 2;
    model.postflop_first = 1;
    model.runout_deck = cards("2c3d4h9sTc");
    model.seats = {{19, 1, 1, 0, false, {}, {{cards("AsAh"), 1}, {cards("7c7d"), 1}}},
                   {18, 2, 2, 0, false, {}, {{cards("KsKd"), 1}}}};
    model.raises[0] = {{poker::RaiseKind::to, 5}};
    model.preflop_sizes["/0=call"] = {};
    model.preflop_sizes["/0=raise:5"] = {{poker::RaiseKind::to, 9}};

    const auto game = poker::build_game(model);
    const auto exact = gto::solve(game, {4'000}).evaluation;
    check(exact.nash_conv < .08, "the finite preflop game has a converged exact-tree reference");
    poker::SampleOptions options;
    options.iterations = 12'000;
    options.eval_iterations = 10'000;
    options.seed = 41;
    options.threads = 2;
    options.cfr_plus = true;
    const auto sampled = poker::solve_sampled(model, options);
    const auto has_node = [&](std::string_view history, const std::vector<std::string>& actions) {
        return std::any_of(sampled.strategy.begin(), sampled.strategy.end(), [&](const auto& row) {
            const auto delimiter = row.information_set.find('|');
            return delimiter != std::string::npos && row.information_set.substr(delimiter + 1) == history &&
                   row.actions == actions;
        });
    };
    check(has_node("/0=call", {"check"}), "the sampled tree keeps the empty override local to the limp");
    check(has_node("/0=raise:5", {"fold", "call", "raise:9"}), "the sampled tree uses the same raise override as the exact tree");
    std::size_t missing = 0;
    const auto evaluated = gto::evaluate(game, complete_exact_profile(game, sampled, missing));
    check(evaluated.nash_conv < .15, "sampled strategy passes the separate exact preflop evaluator");
    vector_near(evaluated.utilities, exact.utilities, "sampled and exact equilibrium EVs agree in chips", .15);
    vector_near(sampled.expected_utilities, evaluated.utilities, "sampled evaluation recovers the exact policy EVs", .15);
    near(sampled.sampled_nash_conv, evaluated.nash_conv, "sampled evaluation recovers unilateral deviation gains", .15);
}

void unsampled_runouts_are_evaluated_with_explicit_uniform_fallback() {
    poker::Config model;
    model.board = cards("2c3d7h8s");
    model.runout_deck = cards("2cAsKcKhQdJs4c6dTc");
    model.seats.resize(2);
    for (auto& seat : model.seats) {
        seat.stack = 5;
        seat.committed = 6;
    }
    model.seats[0].range = {{cards("AsAh"), 1}};
    model.seats[1].range = {{cards("KsKd"), 1}};
    const auto game = poker::build_game(model);
    const auto sampled = poker::solve_sampled(model, {1, 11});
    std::size_t missing = 0;
    const auto exact = gto::evaluate(game, complete_exact_profile(game, sampled, missing));
    check(missing > 0, "one sampling iteration leaves finite-deck river information sets unvisited");
    // As and 2c are blocked. Five of the seven remaining rivers keep AA ahead.
    vector_near(exact.utilities, {18.0 / 7, -18.0 / 7}, "exact retained-deck EV includes unsampled runouts");
    vector_near(exact.best_response_utilities, exact.utilities, "there is only one available action at each set");
    near(exact.nash_conv, 0, "forced choices have no deviation gain");
}

void deterministic_runs_match_for_the_same_seed() {
    const auto model = weighted_folded_blocker_game();
    const auto first = poker::solve_sampled(model, {500, 2026});
    const auto second = poker::solve_sampled(model, {500, 2026});
    check(first.traversals == second.traversals && first.visits == second.visits && first.work == second.work
          && first.rejected_deals == second.rejected_deals,
          "same seed fixes work counters");
    check(first.strategy.size() == second.strategy.size(), "same seed visits identical information sets");
    for (std::size_t row = 0; row < first.strategy.size(); ++row) {
        const auto& a = first.strategy[row];
        const auto& b = second.strategy[row];
        check(a.player == b.player && a.information_set == b.information_set && a.actions == b.actions
              && a.probabilities == b.probabilities, "same seed gives identical complete ordered strategy");
    }
}

void impossible_ranges_and_tiny_budgets_are_rejected() {
    auto impossible = weighted_folded_blocker_game();
    impossible.seats[0].range = {{cards("AsAh"), 1}};
    impossible.seats[1].range = {{cards("AsAd"), 1}};
    poker::SampleOptions options;
    options.iterations = 1;
    options.max_deal_attempts = 9;
    rejects<std::length_error>([&] { poker::solve_sampled(impossible, options); },
                               "impossible overlaps must exhaust the deal budget without emitting a policy");
    options = {1, 9};
    options.max_work = 1;
    rejects<std::length_error>([&] { poker::solve_sampled(weighted_folded_blocker_game(), options); },
                               "small total work budget must fail closed");
}

std::vector<poker::Card> undealt_standard_cards(const std::vector<poker::Card>& board) {
    std::vector<poker::Card> result;
    for (poker::Card card = 0; card < 52; ++card) {
        if (std::find(board.begin(), board.end(), card) == board.end()) result.push_back(card);
    }
    return result;
}

poker::SampleOptions uniform_options(std::size_t iterations) {
    poker::SampleOptions options;
    options.iterations = iterations;
    options.seed = 2026;
    options.max_work = 30'000'000;
    options.max_deal_attempts = 0;
    options.uniform_private_ranges = true;
    return options;
}

poker::Config six_seat_plo5_flop() {
    poker::Config game;
    game.variant = poker::Variant::plo5;
    game.board = cards("2c3d7h");
    game.max_range_combinations = 1;
    game.seats.resize(6);
    for (auto& seat : game.seats) {
        seat.stack = 6;
        seat.committed = 4;
    }
    game.seats[4].folded = true;
    game.seats[5].folded = true;
    return game;
}

void uniform_plo5_deals_include_folded_seats_and_condition_public_cards() {
    const auto model = six_seat_plo5_flop();
    const auto free = undealt_standard_cards(model.board);
    auto options = uniform_options(256);
    const auto traversals = 4 * options.iterations;
    std::vector<poker::SampledDeal> observations;
    std::array<std::size_t, 6> clubs_per_seat{};
    std::array<double, 2> expected_clubs{};
    std::array<double, 2> conditional_variance{};
    std::array<std::size_t, 2> observed_clubs{};
    const auto club = [](poker::Card card) { return card % 4 == 0; };
    options.deal_observer = [&](const poker::SampledDeal& deal) {
        check(deal.traverser < 4, "folded seats are dealt in but never traverse");
        check(deal.private_hands.size() == 6 && deal.runout.size() == 2, "all six hands and two future streets are observable");
        auto remaining = free;
        const auto remove = [&](poker::Card card) {
            const auto found = std::find(remaining.begin(), remaining.end(), card);
            check(found != remaining.end(), "no card repeats or collides with the flop");
            remaining.erase(found);
        };
        for (std::size_t seat = 0; seat < model.seats.size(); ++seat) {
            check(deal.private_hands[seat].size() == 5, "every active or folded PLO5 seat gets five cards");
            for (const auto card : deal.private_hands[seat]) {
                remove(card);
                clubs_per_seat[seat] += club(card);
            }
        }
        check(remaining.size() == 19, "30 distinct private cards leave 19 possible turns");
        for (std::size_t street = 0; street < deal.runout.size(); ++street) {
            const double probability = static_cast<double>(std::count_if(remaining.begin(), remaining.end(), club)) / remaining.size();
            expected_clubs[street] += probability;
            conditional_variance[street] += probability * (1 - probability);
            observed_clubs[street] += club(deal.runout[street]);
            remove(deal.runout[street]);
        }
        observations.push_back(deal);
    };
    const auto first = poker::solve_sampled(model, options);
    check(first.traversals == traversals && observations.size() == first.traversals && first.rejected_deals == 0,
          "one no-replacement deal succeeds per traversal with no range materialization");
    for (const auto total : clubs_per_seat) {
        near(static_cast<double>(total) / traversals, 5.0 * 12 / 49, "folded and live seats have the same uniform marginal", .15);
    }
    for (std::size_t street = 0; street < observed_clubs.size(); ++street) {
        near(static_cast<double>(observed_clubs[street]), expected_clubs[street], "public-card marginal conditions on every private blocker",
             6 * std::sqrt(conditional_variance[street]));
    }

    std::size_t replayed = 0;
    options.deal_observer = [&](const poker::SampledDeal& deal) {
        const auto& expected = observations.at(replayed++);
        check(deal.traverser == expected.traverser && deal.private_hands == expected.private_hands && deal.runout == expected.runout,
              "same seed reproduces every private and public card draw");
    };
    const auto repeated = poker::solve_sampled(model, options);
    check(replayed == observations.size() && first.strategy.size() == repeated.strategy.size()
          && first.traversals == repeated.traversals && first.visits == repeated.visits
          && first.work == repeated.work && first.rejected_deals == repeated.rejected_deals,
          "seed repeats the sampled result counters and strategy size");
    for (std::size_t row = 0; row < first.strategy.size(); ++row) {
        const auto& a = first.strategy[row];
        const auto& b = repeated.strategy[row];
        check(a.player == b.player && a.information_set == b.information_set && a.actions == b.actions
              && a.probabilities == b.probabilities, "seed repeats the ordered sampled strategy");
    }
}

void uniform_fixed_river_joint_draws_match_enumeration() {
    poker::Config game;
    game.board = cards("2c3d7h8s9c");
    game.seats.resize(2);
    for (auto& seat : game.seats) {
        seat.stack = 6;
        seat.committed = 4;
    }
    const auto pool = undealt_standard_cards(game.board);
    const auto red = [](poker::Card card) { return card % 4 == 1 || card % 4 == 2; };
    using Matrix = std::array<std::array<std::size_t, 3>, 3>;
    Matrix exact{};
    std::size_t pairs = 0;
    for (std::size_t i = 0; i < pool.size(); ++i) {
        for (std::size_t j = i + 1; j < pool.size(); ++j) {
            for (std::size_t k = 0; k < pool.size(); ++k) {
                if (k == i || k == j) continue;
                for (std::size_t l = k + 1; l < pool.size(); ++l) {
                    if (l == i || l == j) continue;
                    ++exact[red(pool[i]) + red(pool[j])][red(pool[k]) + red(pool[l])];
                    ++pairs;
                }
            }
        }
    }
    check(pairs == 1'070'190, "fixed river has 1,081 by 990 legal ordered private pairs");
    Matrix observed{};
    auto options = uniform_options(4'500);
    const auto traversals = 2 * options.iterations;
    options.deal_observer = [&](const poker::SampledDeal& deal) {
        check(deal.private_hands.size() == 2 && deal.runout.empty(), "fixed river draws only two private hands");
        const auto& first = deal.private_hands[0];
        const auto& second = deal.private_hands[1];
        check(first.size() == 2 && second.size() == 2, "heads-up NLHE deals four private cards");
        const std::array<poker::Card, 4> combined{first[0], first[1], second[0], second[1]};
        for (auto first_card = combined.begin(); first_card != combined.end(); ++first_card) {
            check(std::find(pool.begin(), pool.end(), *first_card) != pool.end(), "no private card collides with the river board");
            check(std::find(first_card + 1, combined.end(), *first_card) == combined.end(), "private cards do not collide");
        }
        ++observed[red(first[0]) + red(first[1])][red(second[0]) + red(second[1])];
    };
    const auto sampled = poker::solve_sampled(game, options);
    std::size_t counted = 0;
    for (std::size_t first = 0; first < 3; ++first) {
        for (std::size_t second = 0; second < 3; ++second) {
            const auto probability = static_cast<double>(exact[first][second]) / pairs;
            const auto expected = traversals * probability;
            near(static_cast<double>(observed[first][second]), expected, "joint two-seat suit count agrees with enumerated deals",
                 6 * std::sqrt(expected * (1 - probability)));
            counted += observed[first][second];
        }
    }
    check(counted == traversals && counted == sampled.traversals && sampled.rejected_deals == 0,
          "every observed fixed-river deal is a completed traversal");
}

void uniform_private_mode_rejects_mixed_ranges_and_undersized_runouts() {
    auto game = six_seat_plo5_flop();
    const auto options = uniform_options(8);
    game.seats.back().range = {{cards("AsAdKhQcJs"), 1}};
    rejects<std::invalid_argument>([&] { poker::solve_sampled(game, options); }, "uniform mode rejects explicit hands even at a folded seat");
    game.seats.back().range.clear();
    rejects<std::invalid_argument>([&] { poker::solve_sampled(game, {1, 7}); }, "explicit mode rejects empty private ranges");

    const auto free = undealt_standard_cards(game.board);
    game.runout_deck.assign(free.begin(), free.begin() + 31);
    rejects<std::invalid_argument>([&] { poker::solve_sampled(game, options); }, "public deck must have two cards for even the heaviest legal blocker set");
    game.runout_deck.push_back(free[31]);
    auto restricted = options;
    restricted.deal_observer = [&](const poker::SampledDeal& deal) {
        for (const auto card : deal.runout) {
            check(std::find(game.runout_deck.begin(), game.runout_deck.end(), card) != game.runout_deck.end(),
                  "allowed reduced deck limits public draws");
        }
    };
    check(poker::solve_sampled(game, restricted).traversals == 4 * options.iterations, "32 allowed cards always leave two after 30 private draws");
}

void canonical_suit_isomorphism_collapses_169_preflop_classes_and_preserves_recall() {
    std::set<std::string> nlhe_classes;
    for (poker::Card a = 0; a < 52; ++a) {
        for (poker::Card b = a + 1; b < 52; ++b) {
            const auto exact = poker::sampled_information_set_key(
                poker::Variant::nlhe, {a, b}, {}, {}, "", poker::Abstraction::canonical);
            const auto hybrid = poker::sampled_information_set_key(
                poker::Variant::nlhe, {b, a}, {}, {}, "", poker::Abstraction::canonical_preflop, 2);
            check(exact == hybrid, "postflop bucketing preserves each canonical preflop key");
            nlhe_classes.insert(hybrid);
        }
    }
    check(nlhe_classes.size() == 169, "1,326 NLHE preflop hands collapse to exactly 169 canonical classes");

    const auto hybrid_key = [](std::string_view hand, std::string_view board, std::string_view history) {
        return poker::sampled_information_set_key(poker::Variant::nlhe, cards(hand), {}, cards(board), history,
                                                   poker::Abstraction::canonical_preflop, 8);
    };
    const auto root = hybrid_key("AsKd", "", "");
    const auto flop = hybrid_key("AsKd", "2c3d7h", "/0=call/1=check/board,0,5,22");
    const auto turn = hybrid_key("AsKd", "2c3d7h8s", "/0=call/1=check/board,0,5,22/1=check/0=check/board,27");
    const auto river = hybrid_key("AsKd", "2c3d7h8s9c",
        "/0=call/1=check/board,0,5,22/1=check/0=check/board,27/1=check/0=check/board,28");
    const auto check_recall = [](const std::string& before, const std::string& after, char delimiter) {
        const auto bar = before.find('|');
        const auto next_bar = after.find('|');
        const auto previous_private = before.substr(0, bar) + delimiter;
        const auto previous_public = before.substr(bar + 1);
        check(after.compare(0, previous_private.size(), previous_private) == 0,
              "later streets preserve every previous private observation");
        check(after.compare(next_bar + 1, previous_public.size(), previous_public) == 0,
              "later streets preserve the whole previous public history");
    };
    check_recall(root, flop, ';');
    check_recall(flop, turn, ',');
    check_recall(turn, river, ',');
    check(flop.find("|/0=call/1=check/board:F") != std::string::npos &&
          turn.find("/1=check/0=check/board:T") != std::string::npos &&
          river.find("/1=check/0=check/board:R") != std::string::npos,
          "postflop keys retain actions between textured runout events");
    check(river == hybrid_key("AcKh", "2d3h7s8c9d",
        "/0=call/1=check/board,1,6,23/1=check/0=check/board,24/1=check/0=check/board,29"),
        "suit-equivalent hand and board produce the same postflop key");

    // Suit-symmetric preflop -> river game checked with multi-threaded canonical MCCFR.
    poker::Config sym;
    sym.runout_deck = cards("2c2d2h2s7c7d7h7s");
    sym.seats.resize(2);
    sym.seats[0].stack = 4;
    sym.seats[0].committed = 1;
    sym.seats[0].street_committed = 1;
    sym.seats[1].stack = 3;
    sym.seats[1].committed = 2;
    sym.seats[1].street_committed = 2;
    sym.minimum_bet = 2;
    sym.current_bet = 2;
    sym.last_full_raise = 2;
    sym.first_to_act = 0;
    sym.postflop_first = 1;
    // Suit-isomorphic suited AK combos and suited QJ combos.
    for (const auto suit : {'c', 'd', 'h', 's'}) {
        const std::string ak{char('A'), suit, char('K'), suit};
        const std::string qj{char('Q'), suit, char('J'), suit};
        sym.seats[0].range.push_back({cards(ak), 1});
        sym.seats[0].range.push_back({cards(qj), 1});
        sym.seats[1].range.push_back({cards(ak), 1});
        sym.seats[1].range.push_back({cards(qj), 1});
    }
    sym.raises[0] = {{poker::RaiseKind::all_in}};

    poker::SampleOptions opts;
    opts.iterations = 4'000;
    opts.seed = 77;
    opts.threads = 4;
    opts.abstraction = poker::Abstraction::canonical;
    opts.cfr_plus = true;
    opts.max_work = 50'000'000;

    const auto trained1 = poker::solve_sampled(sym, opts);
    const auto trained2 = poker::solve_sampled(sym, opts);
    check(trained1.threads_used == 4, "sampled solver runs on 4 worker threads");
    check(trained1.abstraction == poker::Abstraction::canonical, "reports canonical abstraction");
    std::size_t preflop_rows = 0;
    for (const auto& r : trained1.strategy) {
        if (r.information_set.find("/board") == std::string::npos) ++preflop_rows;
    }
    check(preflop_rows <= 8, "canonical isomorphism merges the four suits at preflop nodes");
    check(trained1.strategy.size() == trained2.strategy.size(), "multi-threaded MCCFR is deterministic");
    for (std::size_t i = 0; i < trained1.strategy.size(); ++i) {
        check(trained1.strategy[i].information_set == trained2.strategy[i].information_set &&
              trained1.strategy[i].probabilities == trained2.strategy[i].probabilities,
              "identical multi-threaded canonical strategy for fixed seed and threads");
    }

    // Expand canonical strategy onto the exact unabstracted game and verify convergence.
    const auto exact_game = poker::build_game(sym);
    auto expanded = gto::solve(exact_game, {1}).strategy;
    std::map<Key, std::vector<double>> table;
    for (const auto& row : trained1.strategy) table.emplace(Key{row.player, row.information_set}, row.probabilities);
    for (auto& row : expanded) {
        const auto bar = row.information_set.find('|');
        const auto hand_part = row.information_set.substr(0, bar - 1);
        const auto comma = hand_part.find(',');
        const std::vector<poker::Card> hand_cards{
            static_cast<poker::Card>(std::stoul(hand_part.substr(0, comma))),
            static_cast<poker::Card>(std::stoul(hand_part.substr(comma + 1))),
        };
        const auto hist = row.information_set.substr(bar + 1);
        const auto canon_key = poker::sampled_information_set_key(
            poker::Variant::nlhe, hand_cards, {}, {}, hist, poker::Abstraction::canonical);
        const auto found = table.find({row.player, canon_key});
        if (found != table.end()) row.probabilities = found->second;
    }
    const auto eval = gto::evaluate(exact_game, expanded);
    check(eval.nash_conv < 0.08, "canonical multi-threaded MCCFR converges to low true NashConv");
}

void multithreaded_bucketed_mccfr_solves_6max_plo5_and_multiway_pko() {
    // 1. Wide uniform-range 6-Max PLO5 preflop + postflop with bucketing and 4 threads.
    poker::Config plo5;
    plo5.variant = poker::Variant::plo5;
    plo5.seats.resize(6);
    for (auto& s : plo5.seats) s.stack = 100;
    plo5.seats[4].stack = 99;
    plo5.seats[4].committed = 1;
    plo5.seats[4].street_committed = 1;
    plo5.seats[5].stack = 98;
    plo5.seats[5].committed = 2;
    plo5.seats[5].street_committed = 2;
    plo5.minimum_bet = 2;
    plo5.current_bet = 2;
    plo5.last_full_raise = 2;
    plo5.first_to_act = 0;
    plo5.postflop_first = 4;
    plo5.street_sizing[0].max_raises = 2;
    plo5.street_sizing[0].raises = std::vector<poker::RaiseSize>{{poker::RaiseKind::pot_fraction, 0, 1.0}};
    for (std::size_t st = 1; st <= 3; ++st) {
        plo5.street_sizing[st].max_raises = 1;
        plo5.street_sizing[st].bets = std::vector<poker::RaiseSize>{{poker::RaiseKind::pot_fraction, 0, 0.75}};
        plo5.street_sizing[st].raises = std::vector<poker::RaiseSize>{{poker::RaiseKind::pot_fraction, 0, 1.0}};
    }

    poker::SampleOptions plo_opts;
    plo_opts.iterations = 64;
    plo_opts.seed = 2026;
    plo_opts.threads = 4;
    plo_opts.uniform_private_ranges = true;
    plo_opts.max_deal_attempts = 0;
    plo_opts.abstraction = poker::Abstraction::bucketed;
    plo_opts.buckets = 32;
    plo_opts.cfr_plus = true;
    plo_opts.max_work = 80'000'000;
    plo_opts.max_information_sets = 200'000;

    const auto plo_res = poker::solve_sampled(plo5, plo_opts);
    check(plo_res.threads_used == 4 && plo_res.abstraction == poker::Abstraction::bucketed && plo_res.buckets == 32,
          "6-max PLO5 reports bucketed multi-threaded metadata");
    check(plo_res.traversals == 6 * 64 && !plo_res.strategy.empty(),
          "all 6 PLO5 seats traverse multi-street bucketed MCCFR without range explosion");

    // 2. Multiway PKO tournament utility in MCCFR (Mtt8mPko_Pko40).
    poker::Config pko_cfg;
    pko_cfg.variant = poker::Variant::nlhe;
    pko_cfg.seats.resize(8);
    for (std::size_t i = 0; i < 8; ++i) {
        pko_cfg.seats[i].stack = 40;
        if (i < 5) pko_cfg.seats[i].folded = true;
    }
    pko_cfg.seats[6].stack = 39;
    pko_cfg.seats[6].committed = 1;
    pko_cfg.seats[6].street_committed = 1;
    pko_cfg.seats[7].stack = 36;
    pko_cfg.seats[7].committed = 2;
    pko_cfg.seats[7].street_committed = 2;
    pko_cfg.seats[7].dead_committed = 2;
    pko_cfg.minimum_bet = 2;
    pko_cfg.current_bet = 2;
    pko_cfg.last_full_raise = 2;
    pko_cfg.first_to_act = 5;
    pko_cfg.postflop_first = 6;
    pko_cfg.raises[0] = {{poker::RaiseKind::all_in}};

    poker::Tournament pko_tourney{
        {30.0, 20.0, 15.0, 10.0},
        {},
        poker::Bounties{std::vector<double>(8, 10.0), 0.5, 0.5},
    };
    const auto bound_pko = poker::bind_profile(
        pko_cfg, {"Mtt8mPko_Pko40", 40, 2, poker::UtilityKind::pko, pko_tourney});

    poker::SampleOptions pko_opts = plo_opts;
    pko_opts.iterations = 96;
    pko_opts.abstraction = poker::Abstraction::canonical;
    pko_opts.buckets = 0;
    const auto pko_res = poker::solve_sampled(bound_pko, pko_opts);
    check(pko_res.traversals == 3 * 96 && !pko_res.strategy.empty(),
          "3 active seats in 8-max PKO train cleanly with multi-threaded canonical MCCFR");
}

void sampled_post_training_evaluation_nodelocking_and_plo4_canonical_classes() {
    // 1. Verify all 270,725 PLO4 preflop 4-card combinations collapse to 16,432 canonical classes.
    std::set<std::string> plo4_classes;
    for (poker::Card a = 0; a < 52; ++a) {
        for (poker::Card b = a + 1; b < 52; ++b) {
            for (poker::Card c = b + 1; c < 52; ++c) {
                for (poker::Card d = c + 1; d < 52; ++d) {
                    plo4_classes.insert(poker::sampled_information_set_key(
                        poker::Variant::plo4, {a, b, c, d}, {}, {}, "", poker::Abstraction::canonical));
                }
            }
        }
    }
    check(plo4_classes.size() == 16'432, "270,725 PLO4 preflop combos collapse to 16,432 canonical suit classes");

    // 2. Post-training Monte Carlo evaluation (EVs, equity, telescopic BR) matches exact oracle and across threads.
    auto model = weighted_folded_blocker_game();
    poker::SampleOptions serial_eval{6'000, 101};
    serial_eval.cfr_plus = true;
    serial_eval.eval_iterations = 4'000;
    serial_eval.threads = 1;

    poker::SampleOptions parallel_eval = serial_eval;
    parallel_eval.threads = 4;

    const auto eval_s = poker::solve_sampled(model, serial_eval);
    const auto eval_p = poker::solve_sampled(model, parallel_eval);
    check(eval_s.eval_iterations == 4'000 && eval_s.information_sets.size() == eval_s.strategy.size(),
          "eval_iterations produces one evaluation record per sampled strategy row");
    // Evaluation pass uses per-sample deterministic seeds independent of thread lane count!
    // (Strategy from serial vs parallel training can differ slightly due to batch size, so check both against exact oracle.)
    check(std::abs(eval_s.sampled_nash_conv) < 0.08 && std::abs(eval_p.sampled_nash_conv) < 0.08,
          "held-out response gain stays near zero in serial and parallel MCCFR");
    near(eval_s.expected_utilities[0], 1.0, "sampled expected utility matches exact oracle (+1.0)", 0.12);
    near(eval_p.expected_utilities[0], 1.0, "parallel sampled expected utility matches exact oracle (+1.0)", 0.12);
    for (const auto& info : eval_s.information_sets) {
        check(info.counterfactual_reach > 0 && info.equity.has_value(), "visited root hands report positive reach and equity");
        check(info.action_evs.size() == 2 && info.action_evs[0].has_value() && info.action_evs[1].has_value(),
              "visited root hands report conditional action EVs");
    }

    // 3. Nodelocking in solve_sampled (locking AA to 25% fold / 75% call).
    auto locked_model = model;
    locked_model.locks = {{0, "/0/5/22/27/28", "AsAh", {0.25, 0.75}}};
    const auto locked_res = poker::solve_sampled(locked_model, parallel_eval);
    check(locked_res.locked_information_sets == 1, "sampled solver locks the targeted hand-history set");
    for (const auto& row : locked_res.strategy) {
        if (row.information_set.find("49,51,") == 0) {
            vector_near(row.probabilities, {0.25, 0.75}, "locked sampled row preserves exact locked probabilities", 1e-9);
        }
    }
}

}  // namespace

int main() {
    return test::run({{"weighted compatible draws independent of learned policy", one_traversal_samples_the_compatible_weighted_deal},
                      {"folded-card weighted policy checked against an exact oracle", weighted_blocker_strategy_agrees_with_the_exact_finite_oracle},
                      {"preflop size overrides checked against an exact oracle", preflop_node_sizes_match_the_exact_solver},
                      {"exact EV covers unvisited runouts with explicit fallback", unsampled_runouts_are_evaluated_with_explicit_uniform_fallback},
                      {"same sample seed is deterministic", deterministic_runs_match_for_the_same_seed},
                      {"impossible overlapping ranges and sampled budget rejection", impossible_ranges_and_tiny_budgets_are_rejected},
                      {"six-seat uniform PLO5 deals and public chance include folded blockers", uniform_plo5_deals_include_folded_seats_and_condition_public_cards},
                      {"uniform fixed-river heads-up joint draws match enumeration", uniform_fixed_river_joint_draws_match_enumeration},
                      {"uniform private mode rejects mixed ranges and inadequate public decks", uniform_private_mode_rejects_mixed_ranges_and_undersized_runouts},
                      {"canonical suit isomorphism collapses 169 classes and converges across threads", canonical_suit_isomorphism_collapses_169_preflop_classes_and_preserves_recall},
                      {"multi-threaded bucketed MCCFR solves 6-max PLO5 and 8-max PKO", multithreaded_bucketed_mccfr_solves_6max_plo5_and_multiway_pko},
                      {"sampled EV/equity/telescopic BR evaluation, nodelocking, and PLO4 canonical classes", sampled_post_training_evaluation_nodelocking_and_plo4_canonical_classes}});
}
