#include "gto/solver.hpp"
#include "test_support.hpp"

#include <algorithm>
#include <limits>
#include <numeric>

namespace {

using gto::Game;
using gto::Node;
using gto::NodeKind;
using gto::StrategyRow;
using test::check;
using test::near;
using test::vector_near;

Node terminal(std::initializer_list<double> utilities) {
    return {NodeKind::terminal, 0, {}, {}, utilities};
}

Node decision(std::size_t player, std::string information_set,
              std::size_t first_child, std::size_t second_child,
              std::string first_action = "zero", std::string second_action = "one") {
    return {NodeKind::decision, player, std::move(information_set),
            {{first_child, 0, std::move(first_action)}, {second_child, 0, std::move(second_action)}}, {}};
}

Node chance(std::size_t first_child, double first_probability,
            std::size_t second_child, double second_probability) {
    return {NodeKind::chance, 0, {}, {{first_child, first_probability, {}},
                                      {second_child, second_probability, {}}}, {}};
}

void evaluation_near(const gto::Evaluation& evaluation, const std::vector<double>& utilities,
                     const std::vector<double>& best_responses, double nash_conv) {
    vector_near(evaluation.utilities, utilities, "profile utilities");
    vector_near(evaluation.best_response_utilities, best_responses, "best response utilities");
    near(evaluation.nash_conv, nash_conv, "NashConv");
}

const gto::InformationSetEvaluation& information_set(const gto::Evaluation& evaluation,
                                                    std::size_t player, std::string_view label) {
    const auto match = std::find_if(evaluation.information_sets.begin(), evaluation.information_sets.end(),
        [&](const gto::InformationSetEvaluation& row) { return row.player == player && row.information_set == label; });
    check(match != evaluation.information_sets.end(), "evaluation includes the requested information set");
    return *match;
}

void action_evs_near(const gto::InformationSetEvaluation& row, const std::vector<double>& expected) {
    check(row.action_evs.size() == expected.size(), "every action has a conditional EV slot");
    for (std::size_t action = 0; action < expected.size(); ++action) {
        check(row.action_evs[action].has_value(), "a positive-reach action EV is defined");
        near(*row.action_evs[action], expected[action], "conditional action EV");
    }
}

Game matching_pennies() {
    return {2, 0, {decision(0, "p0", 1, 2), decision(1, "p1", 3, 4), decision(1, "p1", 5, 6),
                   terminal({1, -1}), terminal({-1, 1}), terminal({-1, 1}), terminal({1, -1})}};
}

void regret_matching_keeps_tiny_advantages() {
    for (const auto algorithm : {gto::Algorithm::vanilla, gto::Algorithm::cfr_plus, gto::Algorithm::dcfr}) {
        gto::SolveOptions options;
        options.iterations = 2;
        options.algorithm = algorithm;
        const auto preferred = algorithm == gto::Algorithm::vanilla ? .75 :
            algorithm == gto::Algorithm::cfr_plus ? 5.0 / 6 : .9;
        for (const auto scale : {1e-100, 1.0, 1e100}) {
            const auto better = std::nextafter(scale, std::numeric_limits<double>::infinity());
            const Game one_ulp{2, 0, {decision(0, "choice", 1, 2),
                                     terminal({scale, -scale}), terminal({better, -better})}};
            const auto result = gto::solve(one_ulp, options);
            vector_near(result.strategy[0].probabilities, {1 - preferred, preferred},
                        "a one-ULP advantage survives at different payoff scales", 1e-14);

            const auto slight_loss = std::ldexp(scale, -40) - scale;
            const Game weighted{2, 0, {chance(1, .25, 2, .75), decision(0, "choice", 3, 4),
                                      decision(0, "choice", 5, 6), terminal({0, 0}),
                                      terminal({3 * scale, -3 * scale}), terminal({0, 0}),
                                      terminal({slight_loss, -slight_loss})}};
            const auto weighted_result = gto::solve(weighted, options);
            vector_near(weighted_result.strategy[0].probabilities, {1 - preferred, preferred},
                        "a real small net advantage survives cancellation across hidden histories", 1e-14);
        }
        for (const auto scale : {0x1p-330, 1.0, 0x1p330}) {
            for (const bool benefits_second : {false, true}) {
                const auto toward = benefits_second ? 0.0 : -std::numeric_limits<double>::infinity();
                const auto loss = std::nextafter(-scale, toward);
                const Game weighted{2, 0, {chance(1, .25, 2, .75), decision(0, "choice", 3, 4),
                                          decision(0, "choice", 5, 6), terminal({0, 0}),
                                          terminal({3 * scale, -3 * scale}), terminal({0, 0}),
                                          terminal({loss, -loss})}};
                const auto result = gto::solve(weighted, options);
                near(result.strategy[0].probabilities[benefits_second ? 1 : 0], preferred,
                     "one ULP in a weighted history determines the true sign after cancellation", 1e-14);
            }
        }
    }
}

void matching_pennies_has_simultaneous_moves() {
    const auto game = matching_pennies();
    const std::vector<StrategyRow> skewed = {{0, "p0", {.75, .25}, {"zero", "one"}},
                                             {1, "p1", {.25, .75}, {}}};
    evaluation_near(gto::evaluate(game, skewed), {-.25, .25}, {.5, .5}, 1);
    auto mislabeled = skewed;
    mislabeled[0].actions = {"one", "zero"};
    test::rejects<std::invalid_argument>([&] { gto::evaluate(game, mislabeled); },
                                         "explicit strategy actions must match edge order");

    const auto result = gto::solve(game, {64, 2});
    check(result.strategy.size() == 2, "one strategy row per information set");
    for (const auto& row : result.strategy) {
        vector_near(row.probabilities, {.5, .5}, "matching pennies equilibrium strategy");
    }
    evaluation_near(result.evaluation, {0, 0}, {0, 0}, 0);
}

Game hidden_type_betting() {
    return {2, 0, {chance(1, .5, 2, .5),
                   decision(0, "low", 3, 4, "check", "bet"),
                   decision(0, "high", 5, 6, "check", "bet"),
                   terminal({0, 0}), decision(1, "facing bet", 7, 8, "fold", "call"),
                   terminal({0, 0}), decision(1, "facing bet", 9, 10, "fold", "call"),
                   terminal({0, 0}), terminal({-2, 2}), terminal({0, 0}), terminal({1, -1})}};
}

void best_response_uses_opponent_reach() {
    const auto game = hidden_type_betting();
    const std::vector<StrategyRow> profile = {{0, "low", {0, 1}, {}}, {0, "high", {.75, .25}, {}},
                                              {1, "facing bet", {.75, .25}, {}}};
    // The defender must pick one action for both hidden types. Calling is worth
    // .5 * 1 * 2 - .5 * .25, which is .875. The attacker can check low and bet high.
    const auto evaluation = gto::evaluate(game, profile);
    evaluation_near(evaluation, {-.21875, .21875}, {.125, .875}, 1);
    const auto& facing_bet = information_set(evaluation, 1, "facing bet");
    near(facing_bet.reach, .625, "observed betting frequencies weight the hidden types");
    near(facing_bet.counterfactual_reach, .625, "defender has no earlier own action to exclude");
    action_evs_near(facing_bet, {0, 1.4});

    auto off_path = profile;
    off_path[0].probabilities = {1, 0};
    off_path[1].probabilities = {1, 0};
    // An optimizing attacker may enter the opponent's off-path information set.
    const auto off_path_eval = gto::evaluate(game, off_path);
    evaluation_near(off_path_eval, {0, 0}, {.125, 0}, .125);
    const auto& no_opponent_reach = information_set(off_path_eval, 1, "facing bet");
    near(no_opponent_reach.reach, 0, "opponent never bets under this profile");
    near(no_opponent_reach.counterfactual_reach, 0, "opponent reach also excludes this set counterfactually");
    check(no_opponent_reach.action_evs.size() == 2 && !no_opponent_reach.action_evs[0]
          && !no_opponent_reach.action_evs[1], "an unreachable set has undefined conditional action EVs");
}

std::size_t append_guesses(Game& game, int hidden, std::vector<int>& guesses) {
    const auto index = game.nodes.size();
    const auto player = guesses.size();
    if (player == game.players) {
        const double u0 = (guesses[0] == hidden ? 2 : -2) + (guesses[1] == 1 ? 1 : -1);
        const double u1 = (guesses[1] == hidden ? 3 : -3) + (guesses[2] == 1 ? 2 : -2);
        const double u2 = (guesses[2] == hidden ? 4 : -4) + (guesses[0] == 1 ? 3 : -3);
        game.nodes.push_back(terminal({u0, u1, u2}));
        return index;
    }
    game.nodes.emplace_back();
    guesses.push_back(0);
    const auto first_child = append_guesses(game, hidden, guesses);
    guesses.back() = 1;
    const auto second_child = append_guesses(game, hidden, guesses);
    guesses.pop_back();
    game.nodes[index] = decision(player, "guess", first_child, second_child);
    return index;
}

Game three_player_guessing() {
    Game game{3, 0, {Node{}}};
    std::vector<int> guesses;
    const auto zero = append_guesses(game, 0, guesses);
    const auto one = append_guesses(game, 1, guesses);
    game.nodes[0] = chance(zero, .25, one, .75);
    return game;
}

void best_response_respects_private_information_in_multiway_game() {
    const auto game = three_player_guessing();
    const std::vector<StrategyRow> profile = {{0, "guess", {.5, .5}, {}}, {1, "guess", {.25, .75}, {}},
                                              {2, "guess", {1, 0}, {}}};
    // Each guesser gains by always choosing the more likely hidden value, 1.
    // Their BR can change their own accuracy only, so each cross-seat term is fixed.
    evaluation_near(gto::evaluate(game, profile), {.5, -1.25, -2}, {1.5, -.5, 2}, 5.75);
    const auto result = gto::solve(game, {400, 3});
    check(result.strategy.size() == 3, "every seat has its own guess information set");
    for (const auto& row : result.strategy) {
        check(row.probabilities[1] > .99, "every guesser should favor the more likely hidden value");
    }
    check(result.evaluation.nash_conv < .02, "training should reduce unilateral gains");
}

void nested_own_information_sets_choose_a_consistent_plan() {
    const Game game{2, 0, {chance(1, .5, 2, .5),
                           decision(0, "first", 3, 4, "stop", "continue"),
                           decision(0, "first", 5, 6, "stop", "continue"),
                           terminal({1, -1}), decision(0, "second", 7, 8),
                           terminal({1, -1}), decision(0, "second", 9, 10),
                           terminal({5, -5}), terminal({0, 0}), terminal({-4, 4}), terminal({4, -4})}};
    const std::vector<StrategyRow> profile = {{0, "first", {1, 0}, {}}, {0, "second", {1, 0}, {}}};
    // The best deviation continues and picks action one at an entirely off-path set.
    const auto never_continue = gto::evaluate(game, profile);
    evaluation_near(never_continue, {1, -1}, {2, -1}, 1);
    const auto& unreachable_second = information_set(never_continue, 0, "second");
    near(unreachable_second.reach, 0, "own stop policy prevents actual reach");
    near(unreachable_second.counterfactual_reach, 1, "counterfactual reach excludes the player's own stop policy");
    check(unreachable_second.action_evs.size() == 2 && !unreachable_second.action_evs[0]
          && !unreachable_second.action_evs[1], "own-zero reach also makes conditional action EV undefined");

    auto sometimes_continue = profile;
    sometimes_continue[0].probabilities = {.6, .4};
    const auto continued = gto::evaluate(game, sometimes_continue);
    const auto& reachable_second = information_set(continued, 0, "second");
    near(reachable_second.reach, .4, "mixed own continuation weights actual reach");
    near(reachable_second.counterfactual_reach, 1, "mixed own continuation leaves counterfactual reach unchanged");
    action_evs_near(reachable_second, {.5, 2});
}

void kuhn_poker_has_known_equilibrium_value() {
    Game game{2, 0, {Node{NodeKind::chance, 0, {}, {}, {}}}};
    for (char first = 'J'; first <= 'L'; ++first) {
        for (char second = 'J'; second <= 'L'; ++second) {
            if (first == second) continue;
            const auto root = game.nodes.size();
            const double showdown = first > second ? 1 : -1;
            const std::string card0(1, first);
            const std::string card1(1, second);
            game.nodes[0].edges.push_back({root, 1.0 / 6, {}});
            const std::vector<Node> deal = {
                decision(0, card0 + " first", root + 1, root + 2, "check", "bet"),
                decision(1, card1 + " after check", root + 3, root + 4, "check", "bet"),
                decision(1, card1 + " after bet", root + 5, root + 6, "fold", "call"),
                terminal({showdown, -showdown}),
                decision(0, card0 + " after check bet", root + 7, root + 8, "fold", "call"),
                terminal({1, -1}), terminal({2 * showdown, -2 * showdown}),
                terminal({-1, 1}), terminal({2 * showdown, -2 * showdown}),
            };
            game.nodes.insert(game.nodes.end(), deal.begin(), deal.end());
        }
    }
    // For one-chip antes and one-chip bets, seat zero's equilibrium value is -1/18.
    const auto result = gto::solve(game, {6'000});
    check(result.strategy.size() == 12, "Kuhn uses three private ranks times four public decisions");
    vector_near(result.evaluation.utilities, {-1.0 / 18, 1.0 / 18}, "Kuhn game value", .006);
    check(result.evaluation.nash_conv < .025, "Kuhn profile should be near equilibrium");
}

void inactive_seats_keep_their_nonzero_expected_and_response_values() {
    const Game game{4, 0, {chance(1, .25, 2, .75),
                           decision(2, "only actor", 3, 4), decision(2, "only actor", 5, 6),
                           terminal({3, -2, 4, 8}), terminal({2, 5, -6, -2}),
                           terminal({-1, 9, -2, 2}), terminal({4, -3, 6, -7})}};
    const std::vector<StrategyRow> profile = {{2, "only actor", {.25, .75}, {}}};
    // The hidden state is shared. Mixing the two chance-weighted action values
    // produces the four EVs below. Only seat two can deviate to action one.
    evaluation_near(gto::evaluate(game, profile, {1, 4}), {2.625, .8125, 2.125, -3.4375},
                    {2.625, .8125, 3, -3.4375}, .875);

    const auto serial = gto::solve(game, {137, 1});
    const auto parallel = gto::solve(game, {137, 4});
    check(parallel.strategy.size() == 1, "only the acting seat has a strategy row");
    check(parallel.strategy[0].probabilities == serial.strategy[0].probabilities,
          "learning for a single actor is deterministic across worker counts");
    check(parallel.evaluation.utilities == serial.evaluation.utilities
          && parallel.evaluation.best_response_utilities == serial.evaluation.best_response_utilities
          && parallel.evaluation.nash_conv == serial.evaluation.nash_conv,
          "evaluation is deterministic for active and inactive seats");
    for (const auto seat : {0u, 1u, 3u}) {
        check(parallel.evaluation.utilities[seat] != 0, "passive players retain their actual payoffs");
        check(parallel.evaluation.utilities[seat] == parallel.evaluation.best_response_utilities[seat],
              "an inactive seat cannot improve its utility by deviating");
    }
}

void solve_is_deterministic_across_threads() {
    for (const auto& game : {hidden_type_betting(), three_player_guessing()}) {
        const auto baseline = gto::solve(game, {137, 1});
        check(baseline.threads_used == 1, "one-thread request uses the serial lane");
        for (const auto threads : {2u, 3u, 8u}) {
            const auto result = gto::solve(game, {137, threads});
            check(result.threads_used == std::min<std::size_t>(threads, game.players),
                  "small solves use the requested lanes up to the seat count");
            check(result.strategy.size() == baseline.strategy.size(), "equal strategy row count across threads");
            for (std::size_t index = 0; index < result.strategy.size(); ++index) {
                const auto& row = result.strategy[index];
                const auto& expected = baseline.strategy[index];
                check(row.player == expected.player && row.information_set == expected.information_set
                      && row.actions == expected.actions, "equal strategy row identity and order across threads");
                check(row.probabilities == expected.probabilities, "exactly equal strategy across threads");
                near(std::accumulate(row.probabilities.begin(), row.probabilities.end(), 0.0), 1,
                     "normalized strategy");
            }
            check(result.evaluation.utilities == baseline.evaluation.utilities, "equal utilities across threads");
            check(result.evaluation.best_response_utilities == baseline.evaluation.best_response_utilities,
                  "equal best responses across threads");
            check(result.evaluation.nash_conv == baseline.evaluation.nash_conv, "equal NashConv across threads");
        }
    }
}

void invalid_games_are_rejected() {
    using test::rejects;
    auto game = matching_pennies();
    game.nodes[2].edges[0].action = "one";
    rejects<std::invalid_argument>([&] { gto::solve(game); }, "inconsistent action labels must be rejected");

    game = matching_pennies();
    game.nodes[2].edges.pop_back();
    rejects<std::invalid_argument>([&] { gto::solve(game); }, "inconsistent action counts must be rejected");

    game = matching_pennies();
    game.nodes[2].edges[0].child = 3;
    rejects<std::invalid_argument>([&] { gto::solve(game); }, "shared child must be rejected");

    game = matching_pennies();
    game.nodes[2].edges[0].child = 0;
    rejects<std::invalid_argument>([&] { gto::solve(game); }, "cycle must be rejected");

    game = matching_pennies();
    game.nodes[2].edges[0].child = game.nodes.size();
    rejects<std::invalid_argument>([&] { gto::solve(game); }, "out-of-range child must be rejected");

    game = matching_pennies();
    game.nodes.push_back(terminal({0, 0}));
    rejects<std::invalid_argument>([&] { gto::solve(game); }, "unreachable terminal must be rejected");

    game = matching_pennies();
    game.nodes[3].utilities.pop_back();
    rejects<std::invalid_argument>([&] { gto::solve(game); }, "missing terminal utility must be rejected");

    game = matching_pennies();
    game.nodes[3].utilities[0] = std::numeric_limits<double>::infinity();
    rejects<std::invalid_argument>([&] { gto::solve(game); }, "non-finite terminal utility must be rejected");

    game = matching_pennies();
    game.nodes[1].player = 2;
    rejects<std::invalid_argument>([&] { gto::solve(game); }, "out-of-range player must be rejected");

    game = matching_pennies();
    game.nodes[1].player = 0;
    game.nodes[2].player = 0;
    rejects<std::invalid_argument>([&] { gto::solve(game); }, "forgetting a player's own action violates perfect recall");
}

void chance_and_strategy_probabilities_are_validated() {
    using test::rejects;
    const double rounding = 5e-10;
    const Game near_normalized{2, 0, {chance(1, .25, 2, .75 + rounding),
                                      terminal({1, -1}), terminal({0, 0})}};
    const auto normalized = gto::evaluate(near_normalized, {});
    near(normalized.utilities[0], .25 / (1 + rounding), "chance weights are normalized", 1e-13);
    near(normalized.utilities[1], -.25 / (1 + rounding), "all seats use normalized chance", 1e-13);
    auto game = three_player_guessing();
    const std::vector<StrategyRow> profile = {{0, "guess", {1, 0}, {}}, {1, "guess", {1, 0}, {}},
                                              {2, "guess", {1, 0}, {}}};
    game.nodes[0].edges[0].probability = .2;
    rejects<std::invalid_argument>([&] { gto::evaluate(game, profile); }, "under-normalized chance weights must be rejected");
    game.nodes[0].edges[0].probability = .5;
    rejects<std::invalid_argument>([&] { gto::evaluate(game, profile); }, "over-normalized chance weights must be rejected");
    game.nodes[0].edges[0].probability = -.25;
    game.nodes[0].edges[1].probability = 1.25;
    rejects<std::invalid_argument>([&] { gto::evaluate(game, profile); }, "negative chance weights must be rejected");
    game.nodes[0].edges[0].probability = std::numeric_limits<double>::quiet_NaN();
    rejects<std::invalid_argument>([&] { gto::evaluate(game, profile); }, "NaN chance weight must be rejected");

    game = three_player_guessing();
    auto invalid_profile = profile;
    invalid_profile.pop_back();
    rejects<std::invalid_argument>([&] { gto::evaluate(game, invalid_profile); }, "missing strategy row must be rejected");
    invalid_profile = profile;
    invalid_profile.push_back(profile[0]);
    rejects<std::invalid_argument>([&] { gto::evaluate(game, invalid_profile); }, "duplicate strategy row must be rejected");
    invalid_profile = profile;
    invalid_profile[0].probabilities = {.75, .20};
    rejects<std::invalid_argument>([&] { gto::evaluate(game, invalid_profile); }, "unnormalized strategy must be rejected");
    invalid_profile[0].probabilities = {-.25, 1.25};
    rejects<std::invalid_argument>([&] { gto::evaluate(game, invalid_profile); }, "negative strategy weight must be rejected");
}

void resource_limits_are_checked() {
    using test::rejects;
    const auto game = three_player_guessing();
    gto::SolveOptions limits;
    limits.max_nodes = 3;
    rejects<std::length_error>([&] { gto::solve(game, limits); }, "node limit must be enforced");
    limits = {};
    limits.max_depth = 1;
    rejects<std::length_error>([&] { gto::solve(game, limits); }, "depth limit must be enforced");
    limits = {};
    limits.max_work = 1;
    rejects<std::length_error>([&] { gto::solve(game, limits); }, "work budget must be enforced");
    rejects<std::length_error>([&] { gto::solve(game, {std::numeric_limits<std::size_t>::max()}); },
                               "work calculation overflow must be rejected");
    rejects<std::invalid_argument>([&] { gto::solve(game, {0}); }, "zero iterations must be rejected");
    rejects<std::invalid_argument>([&] { gto::solve(game, {1, 0}); }, "zero threads must be rejected");
}

}  // namespace

int main() {
    return test::run({{"matching pennies imperfect information", matching_pennies_has_simultaneous_moves},
                      {"retain real tiny regret signals", regret_matching_keeps_tiny_advantages},
                      {"weighted best response and off-path reach", best_response_uses_opponent_reach},
                      {"multiway general-sum best response", best_response_respects_private_information_in_multiway_game},
                      {"best response across repeated own decisions", nested_own_information_sets_choose_a_consistent_plan},
                      {"Kuhn poker known equilibrium value", kuhn_poker_has_known_equilibrium_value},
                      {"one actor preserves all seats' payoff and response values", inactive_seats_keep_their_nonzero_expected_and_response_values},
                      {"deterministic results across threads", solve_is_deterministic_across_threads},
                      {"invalid trees", invalid_games_are_rejected},
                      {"chance normalization and invalid strategies", chance_and_strategy_probabilities_are_validated},
                      {"resource limits", resource_limits_are_checked}});
}
