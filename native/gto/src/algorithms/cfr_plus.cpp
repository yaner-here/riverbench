#include "rule.hpp"

namespace riverbench::cfr {
// Regret matching+ clips after the round. Linear averaging uses delay zero.
const UpdateRule plus{
    [](double t) -> Round { return {1, 0, t}; },
    [](double t) { return t * (t + 1) / 2; },
    0, AlternatingAverage::before_last_seat
};

bool accumulate_plus_batch(float* pending, float* regrets, const double* values, std::size_t count,
                           double expected, unsigned visit, unsigned batch_size) {
    const bool update = visit % batch_size == 0 || (visit < batch_size && (visit & (visit - 1)) == 0);
    const auto round = plus.round(1);
    for (std::size_t a = 0; a < count; ++a) {
        pending[a] += static_cast<float>(values[a] - expected);
        if (update) {
            regrets[a] = round.finish(regrets[a] + pending[a]);
            pending[a] = 0;
        }
    }
    return update;
}
}
