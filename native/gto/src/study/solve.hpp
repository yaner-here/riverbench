#pragma once
#include "solve_session.hpp"
#include <string_view>

namespace riverbench::study {
std::string compact_json(const solver::Problem& problem, const solver::SolveResult& result);

// Run the serialized Study model and action trace through the native solver.
std::string solve(std::string_view model, std::string_view trace, solver::impl::FullTreeProgress progress = nullptr);
}
