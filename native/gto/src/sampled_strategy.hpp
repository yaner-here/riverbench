#pragma once

#include "river_gto.hpp"

#include <algorithm>
#include <array>
#include <cmath>

namespace riverbench::solver::impl {

// Dividing the acting seat's own reach by the full-support proposal reach
// cancels the visit probability in expectation. A changing opponent strategy
// cannot reweight this seat's CFR average.
template <std::size_t Seats>
class AverageStrategyPath {
public:
    explicit AverageStrategyPath(double weight) : inverse_weight(weight) { own.fill(1.); }

    double weight(unsigned seat) const { return own[seat] * inverse_weight; }

    template <typename Policy>
    std::size_t step(unsigned seat, const Policy& policy, std::size_t count, double draw) {
        const double exploration = .5 / count;
        std::size_t action = 0;
        double proposal = .5 * policy[action] + exploration;
        while (action + 1 < count && (draw -= proposal) >= 0)
            proposal = .5 * policy[++action] + exploration;
        own[seat] *= policy[action];
        inverse_weight /= proposal;
        return action;
    }

private:
    std::array<double, Seats> own;
    double inverse_weight;
};

inline double sampled_average_weight(Algorithm algorithm, double progress) {
    if (algorithm == Algorithm::cfr) return 1.;
    return algorithm == Algorithm::dcfr ? progress * progress : progress;
}

inline float updated_sampled_regret(Algorithm algorithm, float regret, double delta, unsigned visits) {
    if (algorithm == Algorithm::dcfr) {
        const double previous = visits - 1.;
        const double positive = previous * std::sqrt(previous);
        regret *= float(regret >= 0 ? positive / (positive + 1.) : .5);
    }
    const auto next = regret + float(delta);
    return algorithm == Algorithm::cfr_plus ? std::max(0.f, next) : next;
}
}
