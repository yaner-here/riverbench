#include "internal.hpp"
#include "session.hpp"

namespace riverbench::solver::impl {
    namespace {
        std::unique_ptr<ExactSession> start_exact(const Problem &p, const SolveOptions &options, bool bounded_preflop, FullTreeProgress progress) {
#ifdef RIVER_ENABLE_CFR
            switch(options.algorithm) {
            case Algorithm::cfr: return make_cfr(p, options, bounded_preflop, progress);
            case Algorithm::cfr_plus: return make_cfr_plus(p, options, bounded_preflop, progress);
            case Algorithm::dcfr: return make_dcfr(p, options, bounded_preflop, progress);
            }
            throw Error{ErrorCode::invalid_input, "unknown algorithm"};
#else
            throw Error{ErrorCode::unsupported_mode, "exact CFR backends are disabled in this build"};
#endif
        }
    }

    Result<SolveResult> solve_with_progress(const Problem &p, const SolveOptions &options, FullTreeProgress progress) {
        try {
            auto session = start_exact(p, options, false, progress);
            session->step(options.budget.iterations);
            return session->finalize();
        } catch(const Error &error) { return error; } catch(const std::bad_alloc &) {
            return Error{ErrorCode::budget_exceeded, "allocation failed"};
        }
    }

    struct SolveSession::State {
        Problem problem;
        SolveOptions options;
        std::unique_ptr<ExactSession> engine;
        bool finalized = false;

        State(Problem input, SolveOptions settings): problem(std::move(input)), options(settings), engine(start_exact(problem, options, true, nullptr)) {}
    };

    SolveSession::SolveSession(Problem problem, SolveOptions options): state_(std::make_unique<State>(std::move(problem), options)) {}

    SolveSession::~SolveSession() = default;
    const Problem &SolveSession::problem() const { return state_->problem; }

    std::size_t SolveSession::step(std::size_t count) {
        require(!state_->finalized, "solve already finalized");
        return state_->engine->step(count);
    }

    bool SolveSession::done() const { return state_->engine->done(); }

    SolveResult SolveSession::finalize() {
        require(!state_->finalized, "solve already finalized");
        state_->finalized = true;
        return state_->engine->finalize();
    }
}

namespace riverbench::solver {
    Result<SolveResult> solve(const Problem &p, const SolveOptions &o) { return impl::solve_with_progress(p, o, nullptr); }
}
