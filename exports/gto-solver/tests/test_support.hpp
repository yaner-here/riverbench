#pragma once

#include <cmath>
#include <initializer_list>
#include <iostream>
#include <stdexcept>
#include <string>
#include <string_view>
#include <utility>
#include <vector>

namespace test {

inline void check(bool condition, std::string_view message) {
    if (!condition) {
        throw std::runtime_error(std::string(message));
    }
}

inline void near(double actual, double expected, std::string_view message, double tolerance = 1e-9) {
    if (!std::isfinite(actual) || std::abs(actual - expected) > tolerance) {
        throw std::runtime_error(std::string(message) + " (expected " + std::to_string(expected)
                                 + ", got " + std::to_string(actual) + ')');
    }
}

inline void vector_near(const std::vector<double>& actual, const std::vector<double>& expected,
                        std::string_view message, double tolerance = 1e-9) {
    check(actual.size() == expected.size(), message);
    for (std::size_t index = 0; index < expected.size(); ++index) {
        near(actual[index], expected[index], std::string(message) + " at index " + std::to_string(index),
             tolerance);
    }
}

template<class Exception, class Function>
void rejects(Function&& function, std::string_view message) {
    try {
        std::forward<Function>(function)();
    } catch (const Exception&) {
        return;
    }
    throw std::runtime_error(std::string(message));
}

inline int run(std::initializer_list<std::pair<std::string_view, void (*)()>> tests) {
    std::size_t failures = 0;
    for (const auto& [name, run_case] : tests) {
        try {
            run_case();
            std::cout << "PASS " << name << '\n';
        } catch (const std::exception& error) {
            ++failures;
            std::cerr << "FAIL " << name << ": " << error.what() << '\n';
        }
    }
    return failures == 0 ? 0 : 1;
}

}  // namespace test
