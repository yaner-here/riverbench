#include "rule.hpp"
#include <algorithm>
#include <cmath>

namespace riverbench::cfr {
namespace {
Round skipped_dcfr(double positive_product_ratio, std::uint64_t gap) {
    // beta = 0 halves every negative regret each round. Once the factor
    // underflows a double, any larger gap has the same effect.
    return {positive_product_ratio, std::ldexp(1., -static_cast<int>(std::min<std::uint64_t>(gap, 1075))), 1};
}
}

// DCFR(1.5, 0, 2). Accumulating t^2 times the realization plan is
// equivalent, after normalization, to discounting past strategy sums.
const UpdateRule discounted{
    [](double t) -> Round {
        const double power = t * std::sqrt(t);
        return {power / (power + 1), .5, t * t};
    },
    [](double t) { return t * (t + 1) * (2 * t + 1) / 6; },
    2, AlternatingAverage::own_pass, skipped_dcfr
};
}
