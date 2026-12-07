#pragma once
#include "gto.hpp"
#include <functional>
#include <string_view>

namespace riverbench::spot {
    using Progress = void (*)(unsigned percent);

    struct SampledNashConvEstimate {
        double gain;
        std::optional<double> standard_error;
        std::uint64_t validation_deals_per_seed;
    };

    struct SampledResponseUpperBound {
        double max_gain;
        double confidence;
        std::uint64_t validation_deals_per_seed;
        bool deployed_policy = false;
    };

    struct ModelNashConv {
        double value = 0;
        std::size_t deals = 0;
        bool exhaustive = false;
        std::optional<double> upper;
    };

    struct ContinuationCoverage {
        std::uint64_t evaluated = 0, trained_average = 0;
    };

    struct SamplingEvidence {
        bool opening = false;
        std::string update_rule;
        std::uint64_t training_deals_per_seed = 0, evaluation_deals_per_seed = 0;
        double max_frequency_drift = 0;
        std::size_t unstable_classes = 0;
        unsigned last_strategy_street = 0;
        std::optional<SampledNashConvEstimate> nash_conv_estimate;
        std::optional<SampledResponseUpperBound> response_upper_bound;
        std::optional<ModelNashConv> model_nash_conv;
        std::optional<ContinuationCoverage> continuation_coverage;
        unsigned max_regret_batch = 1;
    };

    // A policy backend may answer in one forward pass. Populate diagnostics only
    // when they were measured on the returned policy.
    struct Policy {
        std::vector<solver::StrategyRow> rows;
        std::optional<double> nash_conv;
        solver::StopReason stop_reason = solver::StopReason::completed;
        std::size_t iterations = 0, nodes = 0, joint_hands = 0;
        std::optional<solver::CfrUpdate> cfr_update;
        std::optional<SamplingEvidence> sampling;
    };

    // The factory binds the model and its settings once per request. The backend
    // receives the replayed decision, including legal sizing, ranges and locks.
    using Backend = std::function<Policy(const solver::Problem &, Progress)>;

    enum class SamplingMode { none, opening, general };

    // The optional settings configure the built-ins. An inference backend can run
    // with the default zero iteration budget. All paths return a policy or an error.
    [[nodiscard]] solver::Result<Policy> solve_policy(const solver::Problem &problem, std::string_view backend, const solver::SolveOptions &options = {}, Progress progress = nullptr, SamplingMode sampling = SamplingMode::none);

    // Implement this lookup in the optional RIVER_SPOT_BACKEND_SOURCE. Return an
    // empty callable for an unknown name. Native and WASM use the same lookup.
    Backend find_backend(std::string_view name, const solver::Budget &budget);
}
