#include "solve.hpp"
#include "input.hpp"
#include "internal.hpp"
#include "parse.hpp"
#include <iomanip>
#include <ranges>

namespace riverbench::spot {
    using namespace solver;
    using namespace solver::impl;

    namespace {
        std::string action_label(Action action) { return action.kind == ActionKind::raise_to ? "raise:" + std::to_string(action.to) : action_key(action); }

        template<class Range, class Write> void array(std::ostream &out, Range &&values, Write write) {
            out << '[';
            for(const auto [index, value]: std::views::enumerate(values)) {
                if(index) out << ',';
                write(value);
            }
            out << ']';
        }

        const char *stop_reason_name(StopReason reason) { return reason == StopReason::completed ? "completed" : reason == StopReason::target_reached ? "target_reached" : reason == StopReason::work_budget ? "work_budget" : "iteration_limit"; }

        void write_row(std::ostream &out, const StrategyRow &row, const std::string &root) {
            auto cards = row.decision.hand | std::views::transform(card) | std::ranges::to<std::vector>();
            std::ranges::sort(cards);
            std::string id;
            for(const auto c: cards) id += std::to_string(c) + ',';
            id += '|' + root;
            for(const auto &entry: row.decision.history) {
                if(const auto *action = std::get_if<PlayedAction>(&entry)) {
                    id += '/' + std::to_string(action->seat) + '=' + action_label(action->action);
                } else {
                    id += "/board,";
                    for(const auto &c: std::get<DealCards>(entry).cards) id += std::to_string(card(c)) + ',';
                }
            }
            out << "{\"player\":" << row.decision.seat << ",\"information_set\":" << std::quoted(id) << ",\"actions\":";
            array(out, row.actions, [&](const ActionStat &a) { out << std::quoted(action_label(a.choice.action)); });
            out << ",\"probabilities\":";
            array(out, row.actions, [&](const ActionStat &a) { out << a.choice.probability; });
            out << ",\"reach\":";
            if(row.reach) out << *row.reach;
            else out << "null";
            out << ",\"counterfactual_reach\":";
            if(row.counterfactual_reach) out << *row.counterfactual_reach;
            else out << "null";
            out << ",\"action_evs\":";
            array(out, row.actions, [&](const ActionStat &a) {
                if(a.conditional_ev) out << *a.conditional_ev;
                else out << "null";
            });
            if(row.showdown_equity) out << ",\"equity\":" << *row.showdown_equity;
            out << '}';
        }

    }

    std::string compact_json(const Problem &p, const SolveResult &result) {
        const auto root = root_history(p);
        const auto street_name = p.state.board.size() == 3 ? "flop" : p.state.board.size() == 4 ? "turn" : p.state.board.size() == 5 ? "river" : "preflop";
        const auto variant = p.variant == Variant::nlhe ? "nlhe" : p.variant == Variant::plo4 ? "plo4" : "plo5";
        std::vector<std::set<std::string>> supported(p.seats.size());
        for(const auto &row: result.strategy) supported[row.decision.seat].insert(hand_key(row.decision.hand));
        auto active = std::views::iota(size_t{0}, p.seats.size()) | std::views::filter([&](size_t seat) { return !p.seats[seat].folded; });
        std::ostringstream out;
        out << std::setprecision(std::numeric_limits<double>::max_digits10) << "{\"engine\":\"cpp17\",\"schema\":\"river-gto-compact-" << street_name << "/v1\""
            << ",\"variant\":" << std::quoted(variant) << ",\"algorithm\":" << std::quoted(solver::algorithm_name(result.algorithm, "vanilla")) << ",\"chips_per_bb\":" << p.chips_per_bb << ",\"iterations\":" << result.iterations_completed
            << ",\"stop_reason\":" << std::quoted(stop_reason_name(result.stop_reason)) << ",\"nodes\":" << result.nodes << ",\"public_nodes\":" << result.nodes << ",\"compatible_deals\":" << result.joint_hands << ",\"supported_hands\":";
        array(out, active, [&](size_t seat) { out << supported[seat].size(); });
        out << ",\"nash_conv\":" << result.evaluation.nash_conv << ",\"constrained_nash_conv\":" << result.evaluation.nash_conv << ",\"locked_information_sets\":" << p.locks.size() << ",\"expected_utilities\":";
        array(out, result.evaluation.expected_utility_by_seat, [&](double value) { out << value; });
        out << ",\"strategy\":";
        array(out, result.strategy, [&](const StrategyRow &row) { write_row(out, row, root); });
        out << '}';
        return out.str();
    }

    std::string solve(std::string_view model_text, std::string_view trace, Progress progress) {
        auto model = read_model(model_text);
        auto &p = model.problem;
        auto &o = model.options;
        auto sampling = SamplingMode::none;
        const auto snapshot = apply_trace(model, trace, sampling);
        o.mode = Mode::full_tree;
        o.budget.max_depth = std::min(*o.budget.max_depth, std::size_t(128));
        o.budget.max_joint_hands = std::min(*o.budget.max_joint_hands, std::size_t(25'000));
        o.initial_street_only = true;
        const auto actor = *p.state.actor;
        const auto &seat = p.seats[actor];
        const auto root = root_history(p);
        std::ostringstream out;
        const std::string name = !model.backend.empty() ? model.backend : sampling == SamplingMode::none ? solver::algorithm_name(o.algorithm, "vanilla") : "mccfr";
        if(name == "mccfr") o.budget.max_policy_cells = 12'000'000;
        auto result = solve_policy(p, name, o, progress, sampling);
        if(const auto *error = std::get_if<Error>(&result)) throw *error;
        const auto &policy = std::get<Policy>(result);
        out << std::setprecision(std::numeric_limits<double>::max_digits10) << "{\"engine\":\"cpp17\",\"algorithm\":" << std::quoted(name);
        if(policy.cfr_update) out << ",\"cfrUpdate\":" << std::quoted(input::cfr_update_name(*policy.cfr_update));
        out << ",\"iterations\":" << policy.iterations << ",\"stopReason\":" << std::quoted(stop_reason_name(policy.stop_reason)) << ",\"nodes\":" << policy.nodes << ",\"jointHands\":" << policy.joint_hands
            << ",\"checkdownSamples\":" << o.checkdown_samples << ",\"nashConv\":";
        if(policy.nash_conv) out << *policy.nash_conv;
        else out << "null";
        if(policy.sampling) {
            const auto &sampled = *policy.sampling;
            const auto &metric = sampled.model_nash_conv;
            out << (sampled.opening ? ",\"sampledPreflop\":" : ",\"sampledStudy\":") << "{\"updateRule\":" << std::quoted(sampled.update_rule) << ",\"maxRegretBatch\":" << sampled.max_regret_batch
                << ",\"trainingDealsPerSeed\":" << sampled.training_deals_per_seed << ",\"evaluationDealsPerSeed\":" << sampled.evaluation_deals_per_seed << ",\"maxFrequencyDrift\":" << sampled.max_frequency_drift
                << ",\"unstableClasses\":" << sampled.unstable_classes << ",\"lastStrategyStreet\":" << sampled.last_strategy_street;
            if(const auto &coverage = sampled.continuation_coverage) { out << ",\"continuationCoverage\":{\"evaluated\":" << coverage->evaluated << ",\"trainedAverage\":" << coverage->trained_average << '}'; }
            if(metric) {
                out << ",\"modelNashConv\":{\"value\":" << metric->value << ",\"deals\":" << metric->deals << ",\"exhaustive\":" << (metric->exhaustive ? "true" : "false");
                if(metric->upper) out << ",\"upper95\":" << *metric->upper;
                out << '}';
            }
            if(const auto &estimate = sampled.nash_conv_estimate) {
                out << ",\"nashConvEstimate\":{\"gain\":" << estimate->gain << ",\"validationDealsPerSeed\":" << estimate->validation_deals_per_seed;
                if(estimate->standard_error) out << ",\"standardError\":" << *estimate->standard_error;
                out << '}';
            }
            if(const auto &bound = sampled.response_upper_bound) {
                out << ",\"responseUpperBound\":{\"maxGain\":" << bound->max_gain << ",\"confidence\":" << bound->confidence << ",\"deployedPolicy\":" << (bound->deployed_policy ? "true" : "false")
                    << ",\"validationDealsPerSeed\":" << bound->validation_deals_per_seed << '}';
            }
            out << '}';
        }
        const auto utility = (std::holds_alternative<Icm>(p.utility) || std::holds_alternative<Pko>(p.utility)) ? UtilityUnit::prize : UtilityUnit::chips;
        out << ",\"checkdownExact\":" << (o.checkdown_exact ? "true" : "false") << ",\"runoutDeckSize\":" << (p.runout_deck.empty() ? 52 : p.runout_deck.size()) << ",\"rootBoardCards\":" << p.state.board.size()
            << ",\"utilityUnit\":" << std::quoted(utility == UtilityUnit::chips ? "chips" : "prize") << ",\"chipsPerBb\":" << p.chips_per_bb << ",\"prizePool\":" << model.prize_pool << ",\"pot\":" << snapshot.pot << ",\"stack\":" << seat.behind
            << ",\"allInTo\":" << seat.behind + seat.street_committed << ",\"call\":" << std::min(seat.behind, price_to_call(p, table(p)) - seat.street_committed) << ",\"rows\":";
        array(out, policy.rows, [&](const StrategyRow &row) { write_row(out, row, root); });
        out << '}';
        return out.str();
    }
}
