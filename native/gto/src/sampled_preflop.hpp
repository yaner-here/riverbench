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
};

struct SampledPreflopResult {
    std::vector<StrategyRow> rows;
    std::size_t nodes;
    std::uint64_t training_deals_per_seed, evaluation_deals_per_seed;
    double max_frequency_drift;
    std::size_t unstable_classes;
    unsigned last_strategy_street = 0;
    std::optional<SampledNashConvEstimate> nash_conv_estimate;
    std::optional<SampledResponseUpperBound> response_upper_bound;
};

SampledPreflopResult sample_opening_preflop(const Problem&, const SolveOptions&, FullTreeProgress);
}
