#pragma once

#include "river_gto.hpp"
#include <memory>

namespace riverbench::solver::impl {
class SolveSession {
public:
    SolveSession(Problem problem, SolveOptions options);
    ~SolveSession();
    const Problem& problem() const;
    std::size_t step(std::size_t count);
    SolveResult finalize();

private:
    struct State;
    std::unique_ptr<State> state_;
};
}
