#include "sampling.hpp"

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
}
