#pragma once

#include "cfr/algorithm.hpp"
#include <algorithm>
#include <cstddef>
#include <cstdint>
#include <type_traits>

namespace riverbench::cfr {

// Apply to the signed sum of old regret and all counterfactual increments
// for one round. The factors are computed once, outside the action loops.
struct Round {
    double positive = 1;
    double negative = 1;
    double average_weight = 1;

    template<class Value>
    Value finish(Value regret) const {
        if (regret < 0 && negative == 0) return Value{0};
        return static_cast<Value>(regret * (regret >= 0 ? positive : negative));
    }
};

enum class AlternatingAverage { own_pass, before_last_seat };

struct UpdateRule {
    Round (*round)(double iteration);
    double (*weight_through)(double iterations);
    // The spot solver's exact-tree convention. Packed and offline trees explicitly
    // request simultaneous updates.
    unsigned simultaneous_through = 0;
    AlternatingAverage alternating_average = AlternatingAverage::own_pass;
    Round (*skipped_rounds)(double positive_product_ratio, std::uint64_t gap) = nullptr;
};

const UpdateRule& rule(Algorithm algorithm);
extern const UpdateRule vanilla;
extern const UpdateRule plus;
extern const UpdateRule discounted;

// Stochastic RM+ can accumulate signed samples against a fixed local policy
// before clipping. An early doubling schedule also updates rarely visited rows.
bool accumulate_plus_batch(float* pending, float* regrets, const double* values, std::size_t count,
                           double expected, unsigned visit, unsigned batch_size);

// Float storage still accumulates in double, while exact-regret backends
// retain long-double precision. Input and output may be the same row.
template<class Input, class Output>
void regret_match(const Input* weights, Output* policy, std::size_t count) {
    using Sum = std::common_type_t<Input, double>;
    Sum total = 0;
    for (std::size_t a = 0; a < count; ++a) total += std::max(Input{0}, weights[a]);
    for (std::size_t a = 0; a < count; ++a)
        policy[a] = static_cast<Output>(total > 0 ? std::max(Input{0}, weights[a]) / total : 1. / count);
}
}
