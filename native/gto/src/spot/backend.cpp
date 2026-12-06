#include "solver.hpp"
#include "internal.hpp"
#include <new>

namespace riverbench::spot {
using namespace solver;

#ifdef RIVER_ENABLE_CFR
Backend cfr_backend(SolveOptions options, SamplingMode sampling);
Backend cfr_plus_backend(SolveOptions options, SamplingMode sampling);
Backend dcfr_backend(SolveOptions options, SamplingMode sampling);
#endif

namespace {
#ifdef RIVER_CUSTOM_SPOT_BACKEND
Policy infer(const Backend& backend, const Problem& problem, Progress progress) {
    auto legal = legal_actions(problem);
    if (const auto* error = std::get_if<Error>(&legal)) throw *error;
    const auto& menu = std::get<std::vector<Action>>(legal);
    if (!problem.state.actor) throw Error{ErrorCode::no_pending_decision, "no pending decision"};
    auto policy = backend(problem, progress);
    impl::require(!policy.rows.empty(), "backend returned an empty policy");
    const auto board = impl::mask(problem.state.board);
    std::set<impl::Mask> hands;
    for (const auto& row : policy.rows) {
        impl::require(row.decision.seat == *problem.state.actor && row.decision.history.empty(),
                      "backend returned a policy outside the requested decision");
        const auto hand = impl::mask(row.decision.hand);
        impl::require(row.decision.hand.size() == std::size_t(impl::hole_count(problem.variant)) &&
                      !(hand & board) && hands.insert(hand).second, "invalid or duplicate backend hand");
        impl::require(row.actions.size() == menu.size(), "backend action count differs from the legal menu");
        std::vector<bool> used(menu.size());
        double total = 0;
        for (const auto& stat : row.actions) {
            const auto it = std::find_if(menu.begin(), menu.end(), [&](Action a) { return impl::same(a, stat.choice.action); });
            impl::require(it != menu.end() && !used[it - menu.begin()], "illegal or duplicate backend action");
            used[it - menu.begin()] = true;
            const auto p = stat.choice.probability;
            impl::require(std::isfinite(p) && p >= 0 && p <= 1, "invalid backend probability");
            total += p;
        }
        impl::require(std::abs(total - 1) <= 1e-6, "backend probabilities must sum to one");
    }
    return policy;
}
#endif

Backend select(std::string_view name, SolveOptions options, SamplingMode sampling) {
    if (sampling != SamplingMode::none && name != "mccfr")
        throw Error{ErrorCode::invalid_input, "sampling mode requires the mccfr backend"};
#ifdef RIVER_ENABLE_CFR
    const auto algorithm = name == "mccfr" ? std::optional<Algorithm>{options.algorithm} : parse_algorithm(name);
    if (name == "mccfr" && sampling == SamplingMode::none) sampling = SamplingMode::general;
    if (algorithm) {
        switch (*algorithm) {
        case Algorithm::cfr: return cfr_backend(options, sampling);
        case Algorithm::cfr_plus: return cfr_plus_backend(options, sampling);
        case Algorithm::dcfr: return dcfr_backend(options, sampling);
        }
        throw Error{ErrorCode::invalid_input, "unknown MCCFR update rule"};
    }
#endif
#ifdef RIVER_CUSTOM_SPOT_BACKEND
    if (auto backend = find_backend(name, options.budget))
        return [backend = std::move(backend)](const Problem& p, Progress progress) {
            return infer(backend, p, progress);
        };
#endif
    throw Error{ErrorCode::unsupported_mode, "unavailable spot backend: " + std::string(name)};
}
}

Result<Policy> solve_policy(const Problem& problem, std::string_view name, const SolveOptions& options,
                            Progress progress, SamplingMode sampling) {
    try {
        auto run = select(name, options, sampling);
        return run(problem, progress);
    } catch (const Error& error) {
        return error;
    } catch (const std::bad_alloc&) {
        return Error{ErrorCode::budget_exceeded, "allocation failed"};
    }
}
}
