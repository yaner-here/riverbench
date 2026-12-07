#pragma once

#include "../include/gto.hpp"
#include <memory>

namespace riverbench::solver::impl {
    using FullTreeProgress = void (*)(unsigned percent);
    Result<SolveResult> solve_with_progress(const Problem &problem, const SolveOptions &options, FullTreeProgress on_progress);

    // Only the exact-tree backends expose resumable compact training.
    class ExactSession {
      public:
        virtual ~ExactSession() = default;
        virtual std::size_t step(std::size_t count) = 0;
        virtual bool done() const = 0;
        virtual SolveResult finalize() = 0;
    };
    using ExactFactory = std::unique_ptr<ExactSession>(const Problem &, const SolveOptions &, bool, FullTreeProgress);
    ExactFactory make_cfr;
    ExactFactory make_cfr_plus;
    ExactFactory make_dcfr;

    class SolveSession {
      public:
        SolveSession(Problem problem, SolveOptions options);
        ~SolveSession();
        const Problem &problem() const;
        std::size_t step(std::size_t count);
        bool done() const;
        SolveResult finalize();

      private:
        struct State;
        std::unique_ptr<State> state_;
    };
}
