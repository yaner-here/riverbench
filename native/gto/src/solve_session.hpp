#pragma once

#include "../include/river_gto.hpp"
#include <memory>

namespace riverbench::solver::impl {
using FullTreeProgress = void (*)(unsigned percent);
Result<SolveResult> solve_with_progress(const Problem& problem, const SolveOptions& options, FullTreeProgress on_progress);

class SolveSession {
public:
    SolveSession(Problem problem, SolveOptions options);
    ~SolveSession();
    const Problem& problem() const;
    std::size_t step(std::size_t count);
    bool done() const;
    SolveResult finalize();

private:
    struct State;
    std::unique_ptr<State> state_;
};
}
