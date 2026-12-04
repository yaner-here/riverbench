#include "rule.hpp"
#include <cmath>
#include <stdexcept>

namespace riverbench::cfr {
const UpdateRule vanilla{
    [](double) -> Round { return {}; },
    [](double t) { return t; }
};

// Regret matching+ clips after the round. Linear averaging uses delay zero.
const UpdateRule plus{
    [](double t) -> Round { return {1, 0, t}; },
    [](double t) { return t * (t + 1) / 2; }
};

// DCFR(1.5, 0, 2). Accumulating t^2 times the realization plan is
// equivalent, after normalization, to discounting past strategy sums.
const UpdateRule discounted{
    [](double t) -> Round {
        const double power = t * std::sqrt(t);
        return {power / (power + 1), .5, t * t};
    },
    [](double t) { return t * (t + 1) * (2 * t + 1) / 6; }
};

const UpdateRule& rule(Algorithm algorithm) {
    switch (algorithm) {
    case Algorithm::cfr: return vanilla;
    case Algorithm::cfr_plus: return plus;
    case Algorithm::dcfr: return discounted;
    }
    throw std::invalid_argument("unknown CFR regret update rule");
}
}
