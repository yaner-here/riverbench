#include "gto/poker_sampled.hpp"
#include "test_support.hpp"

#include <algorithm>

namespace {

namespace poker = gto::poker;
using test::check;
using test::near;
using test::vector_near;

std::vector<poker::Card> cards(std::string_view text) {
    std::vector<poker::Card> result;
    for (std::size_t i = 0; i < text.size(); i += 2) result.push_back(poker::parse_card(text.substr(i, 2)));
    return result;
}

poker::Config facing_river_all_in() {
    poker::Config model;
    model.board = cards("2c3d7h8s9c");
    model.current_bet = 10;
    model.last_full_raise = 10;
    model.seats = {{90, 10, 0, 0, false, {}, {{cards("AsAh"), 1}, {cards("AcAd"), 1}}},
                   {0, 20, 10, 0, false, {}, {{cards("KsKd"), 1}}}};
    return model;
}

const gto::StrategyRow& decision(const std::vector<gto::StrategyRow>& strategy,
                                 std::string_view key, std::size_t seat = 0) {
    const auto it = std::find_if(strategy.begin(), strategy.end(), [&](const auto& row) {
        return row.player == seat && row.information_set == key;
    });
    check(it != strategy.end(), "missing decision for " + std::string(key));
    return *it;
}

void late_cfr_plus_rows_include_the_weight_of_all_prior_policies() {
    auto model = facing_river_all_in();
    model.seats[0].range.front().weight = 60;
    const auto exact = poker::solve(model, {1000});
    const auto key = "48,49,|/0/5/22/27/28";
    check(decision(exact.strategy, key).probabilities[1] > .99, "exact solver always calls with the rare AA");

    poker::SampleOptions sample{30, 12};
    sample.cfr_plus = true;
    std::size_t deal = 0;
    std::size_t first_seen = 0;
    sample.deal_observer = [&](const poker::SampledDeal& drawn) {
        ++deal;
        if (!first_seen && drawn.private_hands[0] == cards("AcAd")) first_seen = deal;
    };
    const auto trained = poker::solve_sampled(model, sample);
    check(first_seen == 26, "rarer AA is unvisited for the first 25 iterations");
    // The strategy is uniform on iterations 1 to 26, then always calls.
    vector_near(decision(trained.strategy, key).probabilities, {351.0 / 930, 579.0 / 930},
                "late discovery preserves the linear CFR+ weighting of the earlier uniform policy");

    sample.threads = 2;
    sample.seed = 7;
    deal = first_seen = 0;
    const auto parallel = poker::solve_sampled(model, sample);
    check(first_seen >= 17 && first_seen <= 20, "parallel discovery occurs in the fifth frozen batch");
    // A four-iteration batch freezes its policy, so this row is uniform through iteration 20.
    vector_near(decision(parallel.strategy, key).probabilities, {210.0 / 930, 720.0 / 930},
                "parallel discovery preserves the same linear weights across batch boundaries");
}

void canonical_sampling_preserves_asymmetric_blockers() {
    auto model = facing_river_all_in();
    model.board = cards("Ad2c3d7c9d");
    model.seats[0].range = {{cards("KcKs"), 1}, {cards("KcKh"), 1}};
    model.seats[1].range = {{cards("AcKs"), 9}, {cards("QcQd"), 1}};
    gto::SolveOptions exact_options{4000};
    exact_options.algorithm = gto::Algorithm::cfr_plus;
    const auto exact = poker::solve(model, exact_options);
    poker::SampleOptions sample{4000, 42};
    sample.abstraction = poker::Abstraction::canonical;
    sample.cfr_plus = true;
    sample.eval_iterations = 4096;

    const auto trained = poker::solve_sampled(model, sample);
    check(trained.effective_abstraction == poker::Abstraction::none, "asymmetric ranges use concrete decisions");
    auto expanded = exact.strategy;
    for (auto& row : expanded) {
        const auto& sampled = decision(trained.strategy, row.information_set);
        vector_near(sampled.probabilities, row.probabilities, "suit-specific decisions match exact CFR+", .03);
        row.probabilities = sampled.probabilities;
    }
    const auto evaluated = gto::evaluate(poker::build_game(model), expanded);
    check(evaluated.nash_conv < .12, "sampled decisions have low exploitability in the original game");
    near(trained.sampled_nash_conv, evaluated.nash_conv, "sampled NashConv measures the original strategy", .07);
}

void a_concrete_node_lock_does_not_leak_across_suit_orbits() {
    poker::Config model;
    model.board = cards("2c3d7c8d");
    model.runout_deck = cards("5h5s");
    model.seats = {{90, 10, 0, 0, false, {}, {{cards("AcAd"), 1}}},
                   {90, 10, 0, 0, false, {}, {{cards("KcKd"), 1}}}};
    model.street_sizing[3].oop_bets = std::vector<poker::RaiseSize>{{poker::RaiseKind::to, 10}};
    model.street_sizing[3].max_raises = 0;
    const std::string target = "/0/5/20/25/0=check/1=check/board,14";
    const std::string neighbor = "/0/5/20/25/0=check/1=check/board,15";
    // Force the weaker hand to call on 5s so betting there is strictly profitable.
    model.locks = {{0, target, "*", {1, 0}}, {1, neighbor + "/0=raise:10", "*", {0, 1}}};

    gto::SolveOptions exact_options{300};
    exact_options.algorithm = gto::Algorithm::cfr_plus;
    const auto exact = poker::solve(model, exact_options);
    for (const auto seed : {1u, 3u}) {
        poker::SampleOptions sample{300, seed};
        sample.abstraction = poker::Abstraction::canonical;
        sample.cfr_plus = true;
        sample.threads = seed == 1 ? 1 : 2;
        sample.eval_iterations = 1024;
        const auto trained = poker::solve_sampled(model, sample);
        check(trained.locked_information_sets == 2, "each requested lock has one concrete target");
        check(trained.effective_abstraction == poker::Abstraction::none, "concrete locks disable suit merging");
        for (const auto& history : {target, neighbor}) {
            const auto key = "48,49,|" + history;
            vector_near(decision(trained.strategy, key).probabilities, decision(exact.strategy, key).probabilities,
                        "locked and neighboring river decisions agree with exact CFR+", .03);
        }
        near(trained.sampled_nash_conv, exact.evaluation.constrained_nash_conv,
             "sampled best response respects the same concrete lock as exact CFR+", .03);
    }
}

void evaluation_optimizes_untrained_uniform_fallback_nodes() {
    const auto model = facing_river_all_in();
    const auto game = poker::build_game(model);
    const auto uniform = poker::solve(model, {1});
    near(uniform.evaluation.nash_conv, 15, "complete-tree oracle includes both equally likely AA decisions");

    for (const auto threads : {1u, 2u}) {
        poker::SampleOptions sample{1, 42};
        sample.cfr_plus = true;
        sample.threads = threads;
        sample.eval_iterations = 512;
        const auto trained = poker::solve_sampled(model, sample);
        check(trained.strategy.size() == 1, "the training draw observes only one AA combination");
        auto completed = uniform.strategy;
        for (auto& row : completed) {
            if (row.information_set == trained.strategy.front().information_set) {
                row.probabilities = trained.strategy.front().probabilities;
            }
        }
        const auto evaluated = gto::evaluate(game, completed);
        near(trained.expected_utilities[0], evaluated.utilities[0], "uniform fallback has the exact policy EV");
        near(trained.sampled_best_response_utilities[0], evaluated.best_response_utilities[0],
             "best response optimizes learned and untrained hands");
        near(trained.sampled_nash_conv, evaluated.nash_conv, "sampling recovers the full 15-chip improvement");
    }
}

void evaluation_propagates_untrained_later_street_improvements() {
    poker::Config model;
    model.board = cards("2c3d7c8d");
    model.runout_deck = cards("5c5d5h5s");
    model.seats = {{20, 10, 0, 0, false, {}, {{cards("AcAd"), 1}}},
                   {20, 10, 0, 0, false, {}, {{cards("KcKd"), 1}}}};
    model.street_sizing[2].oop_bets = std::vector<poker::RaiseSize>{{poker::RaiseKind::to, 5}};
    model.street_sizing[3].oop_bets = std::vector<poker::RaiseSize>{{poker::RaiseKind::to, 10}};

    // The one-iteration exact and sampled policies are uniform everywhere.
    const auto exact = poker::solve(model, {1});
    poker::SampleOptions sample{1, 73};
    sample.threads = 2;
    sample.eval_iterations = 4096;
    const auto trained = poker::solve_sampled(model, sample);
    check(trained.strategy.size() < exact.strategy.size(), "training misses at least one later-street decision");
    near(trained.sampled_nash_conv, exact.evaluation.nash_conv,
         "gains below untrained river decisions reach the turn best response", .4);
}

void evaluation_applies_model_locks_even_before_training_visits_them() {
    auto model = facing_river_all_in();
    model.locks = {{0, "/0/5/22/27/28", "AsAh", {1, 0}}};
    const auto exact = poker::solve(model, {1});

    poker::SampleOptions sample{1, 42};
    sample.cfr_plus = true;
    sample.abstraction = poker::Abstraction::canonical;
    sample.eval_iterations = 4096;
    const auto trained = poker::solve_sampled(model, sample);
    check(trained.locked_information_sets == 0 && trained.strategy.size() == 1,
          "the sole training draw did not visit the configured lock");
    check(trained.node_locks.size() == 1 && trained.node_locks.front().hand == "50,51,",
          "the normalized concrete lock is present in the returned policy");
    vector_near(trained.node_locks.front().probabilities, {1, 0}, "the fallback policy preserves the exact lock");
    near(trained.expected_utilities[0], exact.evaluation.utilities[0], "untrained lock affects on-policy EV", .30);
    near(trained.sampled_nash_conv, exact.evaluation.constrained_nash_conv,
         "the best response cannot deviate from an untrained lock", .30);
}

void best_response_is_scored_on_independent_deals() {
    poker::Config model;
    model.board = cards("4c5d8h9sJc");
    model.current_bet = model.last_full_raise = 10;
    model.seats = {{10, 0, 0, 0, false, {}, {{cards("3c3d"), 1}}},
                   {0, 10, 10, 0, false, {}, {{cards("2c2d"), 1}, {cards("AcAd"), 1}}}};
    const auto game = poker::build_game(model);

    bool positive = false, negative = false;
    double total = 0;
    for (std::uint64_t seed = 1; seed <= 8; ++seed) {
        poker::SampleOptions options{1, seed};
        options.eval_iterations = 1800;
        const auto sampled = poker::solve_sampled(model, options);
        const auto exact = gto::evaluate(game, sampled.strategy);
        // Calling pays +10 or -10 with equal probability. Folding pays zero.
        near(exact.utilities[0], 0, "the frozen policy has zero exact EV");
        near(exact.nash_conv, 0, "neither response improves the indifferent exact policy");
        near(sampled.sampled_nash_conv,
             sampled.sampled_best_response_utilities[0] - sampled.expected_utilities[0],
             "the reported estimate preserves the signed response gain");
        positive |= sampled.sampled_nash_conv > 0;
        negative |= sampled.sampled_nash_conv < 0;
        total += sampled.sampled_nash_conv;
    }
    check(positive && negative, "independent scoring can estimate gains on either side of the exact zero");
    near(total / 8, 0, "held-out estimates stay centered near the exact value", .06);
}

}  // namespace

int main() {
    return test::run({
        {"late discovery preserves linear CFR+ averaging", late_cfr_plus_rows_include_the_weight_of_all_prior_policies},
        {"canonical sampling preserves asymmetric blockers", canonical_sampling_preserves_asymmetric_blockers},
        {"node locks are specific to the requested concrete history", a_concrete_node_lock_does_not_leak_across_suit_orbits},
        {"sampled best response includes uniform fallback decisions", evaluation_optimizes_untrained_uniform_fallback_nodes},
        {"untrained later-street improvements propagate through best response", evaluation_propagates_untrained_later_street_improvements},
        {"untrained model locks remain part of the reported policy", evaluation_applies_model_locks_even_before_training_visits_them},
        {"sampled best response is scored on independent deals", best_response_is_scored_on_independent_deals},
    });
}
