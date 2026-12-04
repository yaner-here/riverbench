#include "mccfr.hpp"

namespace riverbench::cfr {

std::size_t sample_action(const double* policy, std::size_t count, double draw) {
    std::size_t last_positive = 0;
    for (std::size_t a = 0; a < count; ++a) {
        if (policy[a] <= 0) continue;
        last_positive = a;
        if ((draw -= policy[a]) < 0) break;
    }
    return last_positive;
}

double external_action_values(const double* policy, double* values, std::size_t count,
                             void* context, ChildValue visit) {
    double expected = 0;
    for (std::size_t a = 0; a < count; ++a) {
        values[a] = visit(context, a);
        expected += policy[a] * values[a];
    }
    return expected;
}

AverageStrategyPath::AverageStrategyPath(double weight) : inverse_proposal(weight) { own.fill(1); }

std::size_t AverageStrategyPath::step(unsigned seat, const double* policy, std::size_t count, double draw) {
    const double exploration = .5 / count;
    std::size_t a = 0;
    double proposal = .5 * policy[a] + exploration;
    while (a + 1 < count && (draw -= proposal) >= 0)
        proposal = .5 * policy[++a] + exploration;
    own[seat] *= policy[a];
    inverse_proposal /= proposal;
    return a;
}

void SampledRounds::next() {
    now.positive_product *= current.positive;
    current = update.round(static_cast<double>(++now.iteration));
}

void SampledRounds::add(float* regrets, const double* values, std::size_t count, double expected,
                        RegretStamp& last) const {
    if (update.skipped_rounds) {
        // Stored regrets precede the discount at their last update. Positive
        // regrets all scale alike, so their normalized policy stays current.
        const auto skipped = update.skipped_rounds(now.positive_product / last.positive_product, now.iteration - last.iteration);
        for (std::size_t a = 0; a < count; ++a) {
            const double old = skipped.finish(static_cast<double>(regrets[a]));
            regrets[a] = static_cast<float>(old + (values[a] - expected));
        }
    } else {
        for (std::size_t a = 0; a < count; ++a)
            regrets[a] = static_cast<float>(current.finish(regrets[a] + (values[a] - expected)));
    }
    last = now;
}
}
