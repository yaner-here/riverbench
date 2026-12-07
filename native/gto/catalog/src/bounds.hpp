#pragma once

#include <algorithm>
#include <cmath>
#include <limits>
#include <vector>

namespace gto::detail {

    // Outward-rounded bounds enclose the result of doing the same arithmetic
    // over the exact input numbers. The estimate is used only for a certified sign.
    struct RegretBounds {
        double value = 0;
        double low = 0;
        double high = 0;

        RegretBounds() = default;
        explicit RegretBounds(double exact): value(exact), low(exact), high(exact) {}
        RegretBounds(double value, double low, double high): value(value), low(low), high(high) {}

        bool point(double expected) const { return low == expected && high == expected; }
        bool ambiguous() const { return low <= 0 && high >= 0 && !point(0); }

        static double down(double x) { return std::nextafter(x, -std::numeric_limits<double>::infinity()); }
        static double up(double x) { return std::nextafter(x, std::numeric_limits<double>::infinity()); }
    };

    inline RegretBounds operator+(RegretBounds a, RegretBounds b) {
        if(a.point(0)) return b;
        if(b.point(0)) return a;
        return {a.value + b.value, RegretBounds::down(a.low + b.low), RegretBounds::up(a.high + b.high)};
    }

    inline RegretBounds operator-(RegretBounds a, RegretBounds b) {
        if(b.point(0)) return a;
        if(a.point(b.low) && b.point(b.low)) return {};
        return {a.value - b.value, RegretBounds::down(a.low - b.high), RegretBounds::up(a.high - b.low)};
    }

    inline RegretBounds operator*(RegretBounds a, RegretBounds b) {
        if(a.point(0) || b.point(0)) return {};
        if(a.point(1)) return b;
        if(b.point(1)) return a;
        const auto extremes = std::minmax({a.low * b.low, a.low * b.high, a.high * b.low, a.high * b.high});
        return {a.value * b.value, RegretBounds::down(extremes.first), RegretBounds::up(extremes.second)};
    }

    // Divisors here are utility scales or positive sums of probability weights.
    inline RegretBounds operator/(RegretBounds a, RegretBounds b) {
        if(a.point(0)) return {};
        if(b.point(1)) return a;
        if(b.point(b.low) && a.point(b.low)) return RegretBounds(1);
        if(b.point(b.low) && a.point(-b.low)) return RegretBounds(-1);
        const double lower_denominator = a.low >= 0 ? b.high : b.low;
        const double upper_denominator = a.high >= 0 ? b.low : b.high;
        return {a.value / b.value, RegretBounds::down(a.low / lower_denominator), RegretBounds::up(a.high / upper_denominator)};
    }

    inline RegretBounds scale_binary(RegretBounds a, int exponent) {
        // A power-of-two rescale is exact above the normal/subnormal boundary.
        const auto low = std::ldexp(a.low, exponent);
        const auto high = std::ldexp(a.high, exponent);
        constexpr double boundary = std::numeric_limits<double>::min();
        return {std::ldexp(a.value, exponent), low > boundary ? low : std::max(0.0, RegretBounds::down(low)), high > boundary ? high : RegretBounds::up(high)};
    }

    struct RegretSum {
        RegretBounds bounds;
        double correction = 0;

        void add(RegretBounds term) {
            const auto previous = bounds.value;
            bounds = bounds + term;
            const auto sum = bounds.value;
            correction += std::abs(previous) >= std::abs(term.value) ? (previous - sum) + term.value : (term.value - sum) + previous;
        }

        RegretBounds result() const { return {std::clamp(bounds.value + correction, bounds.low, bounds.high), bounds.low, bounds.high}; }
    };

    inline void normalize_bounds(std::vector<RegretBounds> &weights) {
        RegretSum sum;
        for(const auto weight: weights) sum.add(weight);
        const auto total = sum.result();
        for(auto &weight: weights) weight = weight / total;
    }

} // namespace gto::detail
