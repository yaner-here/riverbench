#include "algorithms/rounds.hpp"
#include "algorithms/rule.hpp"

#include <array>
#include <cmath>
#include <iostream>

using riverbench::solver::mccfr::AverageStrategyPath;

// An untouched DCFR row still ages on the global iteration clock. Compare
// the lazy sparse update with a dense loop through 13 signed/zero increments.
bool sparse_dcfr_matches_dense() {
    using namespace riverbench::solver;
    using namespace riverbench::solver::mccfr;
    using riverbench::cfr::regret_match;
    SampledRounds rounds(Algorithm::dcfr);
    RegretStamp last;
    std::array<float, 3> sparse{};
    std::array<double, 3> dense{}, observed{}, wanted{};
    for (unsigned t = 1; t <= 13; ++t) {
        rounds.next();
        std::array<double, 3> delta{};
        if (t == 1 || t == 5 || t == 13) {
            delta = t == 1 ? std::array<double, 3>{5., -4., .25} :
                    t == 5 ? std::array<double, 3>{-5., 2., 3.} : std::array<double, 3>{1., 4., -2.};
            rounds.add(sparse.data(), delta.data(), delta.size(), 0., last);
        }
        for (unsigned a = 0; a < 3; ++a) {
            dense[a] += delta[a];
            const double power = std::pow(double(t), 1.5);
            dense[a] *= dense[a] >= 0 ? power / (1. + power) : .5;
        }
        regret_match(sparse.data(), observed.data(), 3);
        regret_match(dense.data(), wanted.data(), 3);
        for (unsigned a = 0; a < 3; ++a) if (std::abs(observed[a] - wanted[a]) > 1e-7) return false;
        if (rounds.weight() != t * t) return false;
    }
    return true;
}

int main() {
    if (!sparse_dcfr_matches_dense()) return 4;
    using Policy = std::array<double, 2>;
    // A goes through its own 75% action in both iterations. Opponents B and C
    // change strategy between iterations but A should receive equal weight.
    double denominator = 0, bet = 0;
    for (unsigned iteration = 0; iteration < 2; ++iteration) {
        AverageStrategyPath path(1.);
        const auto a = path.step(0, Policy{.75, .25}.data(), 2, .1);
        const auto b = path.step(1, (iteration == 0 ? Policy{1., 0.} : Policy{0., 1.}).data(), 2, .1);
        const auto c = path.step(2, (iteration == 0 ? Policy{0., 1.} : Policy{.5, .5}).data(), 2, .1);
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
