#include "sampler.hpp"
#include "game.hpp"

namespace riverbench::solver::impl {
using namespace sampled_spot;

SampledSolveResult sample_spot(const Problem& problem, const SolveOptions& options, FullTreeProgress progress) {
    validate(problem);
    require(problem.state.actor && problem.runout_deck.empty(),
            "sampled spot requires a decision and a standard deck");
    require(options.budget.iterations > 0 && options.budget.iterations <= 1200, "invalid spot solver round budget");
    const auto variant = problem.variant;
    const std::uint64_t batch = variant == Variant::nlhe ? 4096 : 512;
    const auto training = options.budget.iterations * batch;
    std::vector<unsigned> players;
    for (unsigned s = 0; s < problem.seats.size(); ++s)
        if (!problem.seats[s].folded && problem.seats[s].behind > 0) players.push_back(s);
    Game game(problem, options);
    const auto& root = game.nodes.front();
    std::array<std::map<int, Evaluation>, 2> runs;
    std::array<ResponseValidation, 2> validation;
    std::array<std::optional<double>, 2> response_bounds;
    const auto bound_deals = std::min<std::uint64_t>(training / 4, 131'072);
    static constexpr std::array<unsigned, 2> seeds{{41, 97}};
    const bool validate_policy = game.prepare_validation_tree();
    std::size_t rounds = options.budget.iterations;
    bool reached = false;
    std::optional<SampledResponseUpperBound> deployed_bound;
    std::optional<ModelNashConv> metric;
    TrainingState other;
    if (validate_policy) {
        // Both seeds share the public tree. The deployed behavioral policy is
        // the equal mixture at each information set, including unreached rows.
        Random train[] = {Random(seeds[0]), Random(seeds[1])};
        Random averaging[] = {Random(seeds[0] + 2000), Random(seeds[1] + 2000)};
        cfr::SampledRounds clocks[] = {cfr::SampledRounds(options.algorithm), cfr::SampledRounds(options.algorithm)};
        std::size_t next_check = 4;
        const unsigned max_checks = 2 + unsigned(std::ceil(std::log2(double(rounds))));
        for (std::size_t r = 1; r <= rounds; ++r) {
            for (unsigned run = 0; run < 2; ++run) {
                for (std::uint64_t i = (r - 1) * batch; i < r * batch; ++i) {
                    const auto player = i % players.size();
                    if (player == 0) clocks[run].next();
                    game.sample_train(players[player], train[run], averaging[run], clocks[run]);
                }
                game.swap_training(other);
            }
            if (progress) progress(unsigned(5 + 73 * r / rounds));
            if (r != rounds && ((!options.target_nash_conv && !options.target_max_seat_gain) || r != next_check)) continue;
            next_check *= 2;
            game.peer = &other;
            const auto seed = 1000003 + unsigned(r);
            if (options.target_max_seat_gain) {
                const auto deals = std::min<std::uint64_t>(r * batch / 4, 131072);
                if (auto upper = game.response_upper_bound(players, deals, seed, max_checks))
                    deployed_bound = SampledResponseUpperBound{*upper, response_confidence, deals, true};
                else deployed_bound.reset();
                reached = deployed_bound && deployed_bound->max_gain <= *options.target_max_seat_gain;
            } else {
                metric = game.measure(players, seed, max_checks);
                const auto certificate = metric->exhaustive ? std::optional<double>(metric->value) : metric->upper;
                reached = options.target_nash_conv && certificate && *certificate <= *options.target_nash_conv;
            }
            game.peer = nullptr;
            if (reached) {
                rounds = r;
                break;
            }
        }
    }
    const auto trained_deals = rounds * batch;
    const auto evaluation = std::max<std::uint64_t>(variant == Variant::nlhe ? 8192 : 2048, trained_deals / 2);
    for (unsigned run = 0; run < runs.size(); ++run) {
        Random holdout(seeds[run] + 1000);
        if (validate_policy) {
            if (run) game.swap_training(other);
            game.peer = &other;
        } else {
            game.reset_policy();
            Random train(seeds[run]), averaging(seeds[run] + 2000);
            cfr::SampledRounds clock(options.algorithm);
            for (std::uint64_t i = 0; i < training; ++i) {
                const auto player = i % players.size();
                if (player == 0) clock.next();
                game.sample_train(players[player], train, averaging, clock);
                if (progress && i % batch == 0) progress(unsigned(5 + run * 47 + 37 * i / training));
            }
        }
        for (std::uint64_t i = 0; i < evaluation; ++i) {
            game.sample_evaluate(holdout, runs[run]);
            if (progress && i % 512 == 0) progress(unsigned((validate_policy ? 79 + run * 10 : 42 + run * 47) + 10 * i / evaluation));
        }
        if (run == 0 || validation.front().count > 0) {
            if (const auto result = game.estimate_response(players, trained_deals, seeds[run]))
                validation[run] = *result;
        }
        if (!options.target_max_seat_gain && (run == 0 || response_bounds.front()))
            response_bounds[run] = game.response_upper_bound(players, bound_deals, seeds[run], runs.size());
    }

    SampledSolveResult result{{}, game.nodes.size(), trained_deals, evaluation, 0, 0};
    result.model_nash_conv = metric;
    result.continuation_coverage = game.continuation_coverage;
    result.completed_rounds = rounds;
    result.target_reached = reached;
    result.last_strategy_street = game.final_street;
    result.nash_conv_estimate = combine_response_validation(validation, variant == Variant::nlhe);
    if (response_bounds[0] && response_bounds[1]) {
        result.response_upper_bound = SampledResponseUpperBound{
            std::max(*response_bounds[0], *response_bounds[1]), response_confidence, bound_deals};
    }
    if (deployed_bound) result.response_upper_bound = deployed_bound;
    const Evaluation missing{};
    std::set<int> seen;
    for (const auto& run : runs) for (const auto& [key, row] : run) seen.insert(key);
    Policy drift{};
    for (const auto key : seen) {
        const auto& x = runs[0].count(key) ? runs[0].at(key) : missing;
        const auto& y = runs[1].count(key) ? runs[1].at(key) : missing;
        const auto mass = x.observations + y.observations;
        StrategyRow row;
        row.decision = {root.actor, {}, x.observations > 0 ? x.example : y.example};
        row.reach = row.counterfactual_reach = double(mass) / (2 * evaluation);
        row.showdown_equity = (x.equity + y.equity) / mass;
        bool unstable = false;
        for (unsigned a = 0; a < root.menu.size(); ++a) {
            const double wx = x.frequency[a] * x.observations, wy = y.frequency[a] * y.observations;
            const double p = (wx + wy) / mass;
            const double ev = wx + wy > 0 ? (x.frequency[a] * x.values[a] + y.frequency[a] * y.values[a]) / (wx + wy) :
                (x.values[a] + y.values[a]) / mass;
            row.actions.push_back({{root.menu[a], p}, ev});
            drift[a] += (x.seed_frequency[a] * x.observations - y.seed_frequency[a] * y.observations) / evaluation;
            unstable |= x.observations > 0 && y.observations > 0 && std::abs(x.seed_frequency[a] - y.seed_frequency[a]) >= .20;
        }
        result.unstable_classes += unstable;
        result.rows.push_back(std::move(row));
    }
    for (const double diff : drift) result.max_frequency_drift = std::max(result.max_frequency_drift, std::abs(diff));
    result.max_regret_batch = game.max_regret_batch();
    return result;
}
}
