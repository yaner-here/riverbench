#include "solve.hpp"
#include "input.hpp"
#include "gto_input.hpp"
#include "internal.hpp"
#include "sampler.hpp"
#include "sampled_preflop.hpp"
#include <iomanip>

namespace riverbench::spot_solver {
using namespace solver;
using namespace solver::impl;

namespace {
std::string action_label(Action action) {
    return action.kind == ActionKind::raise_to ? "raise:" + std::to_string(action.to) : action_key(action);
}

template<class Range, class Write>
void array(std::ostream& out, const Range& values, Write write) {
    out << '[';
    bool sep = false;
    for (const auto& value : values) {
        if (sep) out << ',';
        sep = true;
        write(value);
    }
    out << ']';
}

const char* algorithm_name(Algorithm algorithm) {
    return riverbench::cfr::name(algorithm, "vanilla");
}

const char* stop_reason_name(StopReason reason) {
    return reason == StopReason::target_reached ? "target_reached"
        : reason == StopReason::work_budget ? "work_budget" : "iteration_limit";
}

void write_row(std::ostream& out, const StrategyRow& row, const std::string& root) {
    std::vector<int> cards;
    for (const auto& c : row.decision.hand) cards.push_back(card(c));
    std::sort(cards.begin(), cards.end());
    std::string id;
    for (const auto c : cards) id += std::to_string(c) + ',';
    id += '|' + root;
    for (const auto& entry : row.decision.history) {
        if (const auto* action = std::get_if<PlayedAction>(&entry)) {
            id += '/' + std::to_string(action->seat) + '=' + action_label(action->action);
        } else {
            id += "/board,";
            for (const auto& c : std::get<DealCards>(entry).cards) id += std::to_string(card(c)) + ',';
        }
    }
    out << "{\"player\":" << row.decision.seat << ",\"information_set\":" << std::quoted(id) << ",\"actions\":";
    array(out, row.actions, [&](const ActionStat& a) { out << std::quoted(action_label(a.choice.action)); });
    out << ",\"probabilities\":";
    array(out, row.actions, [&](const ActionStat& a) { out << a.choice.probability; });
    out << ",\"reach\":" << row.reach.value_or(0) << ",\"counterfactual_reach\":" << row.counterfactual_reach.value_or(0)
        << ",\"action_evs\":";
    array(out, row.actions, [&](const ActionStat& a) {
        if (a.conditional_ev) out << *a.conditional_ev;
        else out << "null";
    });
    if (row.showdown_equity) out << ",\"equity\":" << *row.showdown_equity;
    out << '}';
}

}

std::string compact_json(const Problem& p, const SolveResult& result) {
    const auto root = root_history(p);
    const auto street_name = p.state.board.size() == 3 ? "flop" : p.state.board.size() == 4 ? "turn" : p.state.board.size() == 5 ? "river" : "preflop";
    const auto variant = p.variant == Variant::nlhe ? "nlhe" : p.variant == Variant::plo4 ? "plo4" : "plo5";
    std::vector<std::set<std::string>> supported(p.seats.size());
    for (const auto& row : result.strategy) supported[row.decision.seat].insert(hand_key(row.decision.hand));
    std::vector<std::size_t> counts;
    for (std::size_t i = 0; i < p.seats.size(); ++i) {
        if (!p.seats[i].folded) counts.push_back(supported[i].size());
    }
    std::ostringstream out;
    out << std::setprecision(std::numeric_limits<double>::max_digits10)
        << "{\"engine\":\"cpp17\",\"schema\":\"river-gto-compact-" << street_name << "/v1\""
        << ",\"variant\":" << std::quoted(variant) << ",\"algorithm\":" << std::quoted(algorithm_name(result.algorithm))
        << ",\"chips_per_bb\":" << p.chips_per_bb << ",\"iterations\":" << result.iterations_completed
        << ",\"stop_reason\":" << std::quoted(stop_reason_name(result.stop_reason))
        << ",\"nodes\":" << result.nodes << ",\"public_nodes\":" << result.nodes
        << ",\"compatible_deals\":" << result.joint_hands << ",\"supported_hands\":";
    array(out, counts, [&](auto value) { out << value; });
    out << ",\"nash_conv\":" << result.evaluation.nash_conv
        << ",\"constrained_nash_conv\":" << result.evaluation.nash_conv
        << ",\"locked_information_sets\":" << p.locks.size() << ",\"expected_utilities\":";
    array(out, result.evaluation.expected_utility_by_seat, [&](double value) { out << value; });
    out << ",\"strategy\":";
    array(out, result.strategy, [&](const StrategyRow& row) { write_row(out, row, root); });
    out << '}';
    return out.str();
}

std::string solve(std::string_view model_text, std::string_view trace, FullTreeProgress progress) {
    auto model = read_model(model_text);
    auto& p = model.problem;
    auto& o = model.options;
    auto sampling = SamplingMode::none;
    const auto snapshot = apply_trace(model, trace, sampling);
    o.mode = Mode::full_tree;
    o.budget.max_depth = std::min(*o.budget.max_depth, std::size_t(128));
    o.budget.max_joint_hands = std::min(*o.budget.max_joint_hands, std::size_t(25'000));
    o.initial_street_only = true;
    const auto actor = *p.state.actor;
    const auto& seat = p.seats[actor];
    const auto root = root_history(p);
    std::ostringstream out;
    out << std::setprecision(std::numeric_limits<double>::max_digits10)
        << "{\"engine\":\"cpp17\",\"algorithm\":" << std::quoted(sampling == SamplingMode::none ? algorithm_name(o.algorithm) : "mccfr");
    std::vector<StrategyRow> rows;
    UtilityUnit utility = model.prize_pool > 0 ? UtilityUnit::prize : UtilityUnit::chips;
    if (sampling != SamplingMode::none) {
        o.budget.max_policy_cells = 12'000'000;
        auto sampled = sampling == SamplingMode::opening
            ? sample_opening_preflop(p, o, progress)
            : sample_spot(p, o, progress);
        rows = std::move(sampled.rows);
        out << ",\"iterations\":" << (sampled.completed_rounds ? sampled.completed_rounds : o.budget.iterations)
            << ",\"stopReason\":" << std::quoted(sampled.target_reached ? "target_reached" : "iteration_limit")
            << ",\"nodes\":" << sampled.nodes << ",\"jointHands\":0,\"checkdownSamples\":0,\"nashConv\":";
        const auto& metric = sampled.model_nash_conv;
        if (metric && metric->exhaustive) out << metric->value;
        else out << "null";
        out
            << (sampling == SamplingMode::opening ? ",\"sampledPreflop\":" : ",\"sampledStudy\":")
            << "{\"updateRule\":" << std::quoted(algorithm_name(o.algorithm))
            << ",\"maxRegretBatch\":" << sampled.max_regret_batch
            << ",\"trainingDealsPerSeed\":" << sampled.training_deals_per_seed
            << ",\"evaluationDealsPerSeed\":" << sampled.evaluation_deals_per_seed
            << ",\"maxFrequencyDrift\":" << sampled.max_frequency_drift
            << ",\"unstableClasses\":" << sampled.unstable_classes
            << ",\"lastStrategyStreet\":" << sampled.last_strategy_street;
        if (const auto& coverage = sampled.continuation_coverage) {
            out << ",\"continuationCoverage\":{\"evaluated\":" << coverage->evaluated
                << ",\"trainedAverage\":" << coverage->trained_average << '}';
        }
        if (metric) {
            out << ",\"modelNashConv\":{\"value\":" << metric->value << ",\"deals\":" << metric->deals
                << ",\"exhaustive\":" << (metric->exhaustive ? "true" : "false");
            if (metric->upper) out << ",\"upper95\":" << *metric->upper;
            out << '}';
        }
        if (const auto& estimate = sampled.nash_conv_estimate) {
            out << ",\"nashConvEstimate\":{\"gain\":" << estimate->gain
                << ",\"validationDealsPerSeed\":" << estimate->validation_deals_per_seed;
            if (estimate->standard_error)
                out << ",\"standardError\":" << *estimate->standard_error;
            out << '}';
        }
        if (const auto& bound = sampled.response_upper_bound) {
            out << ",\"responseUpperBound\":{\"maxGain\":" << bound->max_gain
                << ",\"confidence\":" << bound->confidence
                << ",\"deployedPolicy\":" << (bound->deployed_policy ? "true" : "false")
                << ",\"validationDealsPerSeed\":" << bound->validation_deals_per_seed << '}';
        }
        out << '}';
    } else {
        auto result = solve_with_progress(p, o, progress);
        if (const auto* error = std::get_if<Error>(&result)) throw *error;
        auto& solved = std::get<SolveResult>(result);
        utility = solved.utility_unit;
        rows = std::move(solved.strategy);
        if (solved.algorithm == Algorithm::cfr || solved.algorithm == Algorithm::dcfr)
            out << ",\"cfrUpdate\":" << std::quoted(input::cfr_update_name(solved.cfr_update));
        out << ",\"iterations\":" << solved.iterations_completed
            << ",\"stopReason\":" << std::quoted(stop_reason_name(solved.stop_reason))
            << ",\"nodes\":" << solved.nodes
            << ",\"jointHands\":" << solved.joint_hands << ",\"checkdownSamples\":" << o.checkdown_samples
            << ",\"nashConv\":" << solved.evaluation.nash_conv;
    }
    out << ",\"checkdownExact\":" << (o.checkdown_exact ? "true" : "false")
        << ",\"runoutDeckSize\":" << (p.runout_deck.empty() ? 52 : p.runout_deck.size())
        << ",\"rootBoardCards\":" << p.state.board.size()
        << ",\"utilityUnit\":" << std::quoted(utility == UtilityUnit::chips ? "chips" : "prize")
        << ",\"chipsPerBb\":" << p.chips_per_bb
        << ",\"prizePool\":" << model.prize_pool << ",\"pot\":" << snapshot.pot << ",\"stack\":" << seat.behind
        << ",\"allInTo\":" << seat.behind + seat.street_committed
        << ",\"call\":" << std::min(seat.behind, price_to_call(p, table(p)) - seat.street_committed) << ",\"rows\":[";
    bool sep = false;
    for (const auto& row : rows) {
        if (row.decision.seat != actor || !row.decision.history.empty()) continue;
        if (sep) out << ',';
        sep = true;
        write_row(out, row, root);
    }
    out << "]}";
    return out.str();
}
}
