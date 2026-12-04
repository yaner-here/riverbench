#pragma once
#include "river_gto.hpp"
#include <string_view>

namespace riverbench::study {
struct Model {
    solver::Problem problem;
    solver::SolveOptions options{solver::Mode::compact, solver::Algorithm::dcfr, {}};
    double prize_pool = 0;
};

enum class StudySampling { none, opening, general };

std::string root_history(const solver::Problem& problem);
Model read_model(std::string_view text, bool compact = false);
solver::ReplayResult apply_trace(Model& model, std::string_view text, StudySampling& sampling);
}
