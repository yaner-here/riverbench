#pragma once
#include "solve_session.hpp"
#include <string_view>

namespace riverbench::spot_solver {
std::string compact_json(const solver::Problem& problem, const solver::SolveResult& result);

// Solve the decision reached by replaying the action trace against the serialized poker model.
std::string solve(std::string_view model, std::string_view trace, solver::impl::FullTreeProgress progress = nullptr);
}
