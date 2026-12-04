#pragma once
#include "solve_session.hpp"

namespace riverbench::solver::impl {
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

struct SampledSolveResult {
    std::vector<StrategyRow> rows;
    std::size_t nodes;
    std::uint64_t training_deals_per_seed, evaluation_deals_per_seed;
    double max_frequency_drift;
    std::size_t unstable_classes;
    unsigned last_strategy_street = 0;
    std::optional<SampledNashConvEstimate> nash_conv_estimate;
    std::optional<SampledResponseUpperBound> response_upper_bound;
    std::optional<ModelNashConv> model_nash_conv;
    std::size_t completed_rounds = 0;
    bool target_reached = false;
    std::optional<ContinuationCoverage> continuation_coverage;
    unsigned max_regret_batch = 1;
};
}
