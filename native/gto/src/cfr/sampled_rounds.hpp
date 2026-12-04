#pragma once
#include "river_algorithm.hpp"
#include <array>
#include <cstddef>
#include <cstdint>

namespace riverbench::solver::mccfr {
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
    explicit SampledRounds(Algorithm algorithm);
    void next();
    std::uint64_t iteration() const { return now.iteration; }
    double weight() const { return average_weight; }
    void add(float* regrets, const double* values, std::size_t count, double expected, RegretStamp& last) const;
private:
    Algorithm algorithm;
    double positive = 1, average_weight = 1;
    RegretStamp now{};
};
}
