#pragma once
#include "session.hpp"
#include "solver.hpp"
#include <string_view>

namespace riverbench::spot {
    struct SampledSolveResult: SamplingEvidence {
        SampledSolveResult(std::size_t nodes, std::uint64_t training, std::uint64_t evaluation): nodes(nodes) {
            training_deals_per_seed = training;
            evaluation_deals_per_seed = evaluation;
        }
        Policy into_policy(const solver::SolveOptions &options, bool opening) &&;
        std::vector<solver::StrategyRow> rows;
        std::size_t nodes;
        std::size_t completed_rounds = 0;
        bool target_reached = false;
    };

    Backend exact_backend(const solver::SolveOptions &options, solver::impl::ExactFactory &create);

    std::string compact_json(const solver::Problem &problem, const solver::SolveResult &result);

    // Solve the decision reached by replaying the action trace against the serialized poker model.
    std::string solve(std::string_view model, std::string_view trace, Progress progress = nullptr);
}
