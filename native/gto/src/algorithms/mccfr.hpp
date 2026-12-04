#pragma once
#include "rule.hpp"
#include <array>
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

class AverageStrategyPath {
public:
    explicit AverageStrategyPath(double weight);
    double weight(unsigned seat) const { return own[seat] * inverse_proposal; }
    std::size_t step(unsigned seat, const double* policy, std::size_t count, double draw);
private:
    std::array<double, 10> own;
    double inverse_proposal;
};

struct RegretStamp {
    std::uint64_t iteration = 0;
    double positive_product = 1;
};

// One external traversal per active player per round. Unvisited rows have
// zero sampled increments but DCFR still discounts their previous regrets.
class SampledRounds {
public:
    explicit SampledRounds(Algorithm algorithm) : update(rule(algorithm)) {}
    void next();
    std::uint64_t iteration() const { return now.iteration; }
    double weight() const { return current.average_weight; }
    void add(float* regrets, const double* values, std::size_t count, double expected, RegretStamp& last) const;
private:
    const UpdateRule& update;
    Round current{};
    RegretStamp now{};
};
}
