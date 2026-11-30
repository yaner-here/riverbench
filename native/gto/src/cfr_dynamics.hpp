#pragma once

#include "../include/river_gto.hpp"
#include <functional>

namespace riverbench::solver::impl {
struct DynamicsRow {
    std::size_t seat, depth;
    int parent, parent_action;
    std::vector<double> regret;
};
struct DynamicsPoint {
    std::size_t iterations;
    std::uint64_t work;
    Evaluation product;
    std::vector<double> joint_ev;
    std::vector<DynamicsRow> rows;
    std::vector<StrategyRow> strategy;
};
void cfr_dynamics(const Problem&, const SolveOptions&, const std::vector<std::size_t>& checkpoints,
                  std::optional<std::size_t> dump_at, const std::function<void(const DynamicsPoint&)>& emit);
}
