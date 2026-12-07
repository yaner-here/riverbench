#pragma once
#include "solver.hpp"
#include <string_view>

namespace riverbench::spot {
    struct Model {
        solver::Problem problem;
        solver::SolveOptions options{solver::Mode::compact, solver::Algorithm::dcfr, {}};
        double prize_pool = 0;
        std::string backend; // Explicit v2 spot backend. Empty uses the legacy algorithm/trace selection.
    };

    std::string root_history(const solver::Problem &problem);
    Model read_model(std::string_view text, bool compact = false);
    solver::ReplayResult apply_trace(Model &model, std::string_view text, SamplingMode &sampling);
}
