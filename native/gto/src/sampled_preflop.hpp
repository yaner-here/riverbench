#pragma once
#include "solve_session.hpp"

namespace riverbench::solver::impl {
struct SampledPreflopResult {
    std::vector<StrategyRow> rows;
    std::size_t nodes;
    std::uint64_t training_deals_per_seed, evaluation_deals_per_seed;
    double max_frequency_drift;
    std::size_t unstable_classes;
    unsigned last_strategy_street = 0;
};

SampledPreflopResult sample_opening_preflop(const Problem&, const SolveOptions&, FullTreeProgress);
}
