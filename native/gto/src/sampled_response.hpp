#pragma once
#include "sampled_preflop.hpp"

#include <algorithm>
#include <array>
#include <cmath>

namespace riverbench::solver::impl {

inline std::uint64_t response_fit_deals(std::uint64_t training) {
    return std::clamp<std::uint64_t>(training / 16, 4'096, 131'072);
}

inline std::uint64_t response_validation_deals(std::uint64_t training) {
    return std::clamp<std::uint64_t>(training / 32, 2'048, 65'536);
}

// Reuse the draw at each public node across the policies compared on this deal.
inline double response_draw(std::uint64_t seed, std::size_t node) {
    auto value = seed + 0x9e3779b97f4a7c15ULL * (std::uint64_t(node) + 1);
    value = (value ^ (value >> 30)) * 0xbf58476d1ce4e5b9ULL;
    value = (value ^ (value >> 27)) * 0x94d049bb133111ebULL;
    return double((value ^ (value >> 31)) >> 11) * 0x1.0p-53;
}

template <std::size_t Actions>
struct ResponseDecision {
    void observe(const std::array<double, Actions>& values, std::size_t count, double baseline) {
        for (std::size_t a = 0; a < count; ++a) {
            const auto delta = values[a] - baseline;
            gain[a] += delta;
            squared_gain[a] += delta * delta;
        }
        ++observations;
    }

    std::optional<std::size_t> action(std::size_t count) const {
        if (observations < 4) return {};
        std::optional<std::size_t> best;
        double best_gain = 0;
        for (std::size_t a = 0; a < count; ++a) {
            // Require the fitted mean gain to exceed one estimated standard error.
            if (gain[a] > best_gain && gain[a] * gain[a] > squared_gain[a]) {
                best = a;
                best_gain = gain[a];
            }
        }
        return best;
    }

private:
    std::array<double, Actions> gain{};
    std::array<double, Actions> squared_gain{};
    unsigned observations = 0;
};

struct ResponseValidation {
    void observe(double gain) {
        const auto delta = gain - mean;
        mean += delta / ++count;
        squared_differences += delta * (gain - mean);
    }

    std::uint64_t count = 0;
    double mean = 0, squared_differences = 0;
};

inline std::optional<SampledNashConvEstimate> combine_response_validation(
    const std::array<ResponseValidation, 2>& runs, bool iid) {
    const auto count = runs[0].count;
    if (count < 2 || runs[1].count != count) return {};
    SampledNashConvEstimate estimate{(runs[0].mean + runs[1].mean) / 2, {}, count};
    if (iid) {
        const auto variance = (runs[0].squared_differences + runs[1].squared_differences) /
            (4. * double(count) * double(count - 1));
        estimate.standard_error = std::sqrt(std::max(0., variance));
    }
    return estimate;
}

}
