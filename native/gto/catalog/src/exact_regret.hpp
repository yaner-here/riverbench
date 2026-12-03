#pragma once

#include <gto/solver.hpp>

#include <memory>
#include <utility>

namespace gto::detail {

using RegretProfile = std::vector<std::vector<double>>;
using ParentEdge = std::pair<std::size_t, std::size_t>;

class ExactRegret {
public:
    ExactRegret(const Game& game, const RegretProfile& profile, const std::vector<std::size_t>& node_groups,
                const std::vector<ParentEdge>& parents, const std::vector<double>& root_weight_factors,
                std::size_t player, double utility_scale);
    ~ExactRegret();

    std::vector<long double> increments(const std::vector<std::size_t>& members);

private:
    struct Impl;
    std::unique_ptr<Impl> impl_;
};

// The flat factors contain one original private hand weight per seat for
// each root edge. Other chance edges use the weights stored on Game.
SolveResult solve_with_deal_weights(const Game& game, const SolveOptions& options,
                                   const std::vector<double>& root_weight_factors);

}  // namespace gto::detail
