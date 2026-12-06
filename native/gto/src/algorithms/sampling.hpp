#pragma once
#include "rule.hpp"
#include <cstdint>

namespace riverbench::cfr {

std::size_t sample_action(const double* policy, std::size_t count, double draw);

// External sampling expands every traverser action against one sampled
// chance/opponent path. The caller owns its game-specific tree and RNG.
using ChildValue = double (*)(void*, std::size_t);
double external_action_values(const double* policy, double* values, std::size_t count,
                             void* context, ChildValue visit);
template<class Visit>
double external_action_values(const double* policy, double* values, std::size_t count, Visit visit) {
    return external_action_values(policy, values, count, &visit,
        [](void* ctx, std::size_t a) { return (*static_cast<Visit*>(ctx))(a); });
}

}
