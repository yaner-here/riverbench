#include "sampled_strategy.hpp"

#include <array>
#include <cmath>
#include <iostream>

using riverbench::solver::impl::AverageStrategyPath;

int main() {
    using Policy = std::array<double, 2>;
    // A goes through its own 75% action in both iterations. Opponents B and C
    // change strategy between iterations but A should receive equal weight.
    double denominator = 0, bet = 0;
    for (unsigned iteration = 0; iteration < 2; ++iteration) {
        AverageStrategyPath<3> path(1.);
        const auto a = path.step(0, Policy{.75, .25}, 2, .1);
        const auto b = path.step(1, iteration == 0 ? Policy{1., 0.} : Policy{0., 1.}, 2, .1);
        const auto c = path.step(2, iteration == 0 ? Policy{0., 1.} : Policy{.5, .5}, 2, .1);
        if (a != 0 || b != 0 || c != 0) return 1;
        const double visit_probability = iteration == 0 ? .625 * .75 * .25 : .625 * .25 * .5;
        const double contribution = visit_probability * path.weight(0);
        if (std::abs(contribution - .75) > 1e-12 ||
            std::abs(visit_probability * path.weight(1) - (iteration == 0 ? 1. : 0.)) > 1e-12) return 2;
        denominator += contribution;
        if (iteration == 0) bet += contribution;
    }
    if (std::abs(bet / denominator - .5) > 1e-12) {
        std::cerr << "opponent reach changed the average strategy\n";
        return 3;
    }
}
