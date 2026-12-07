#pragma once
#include <algorithm.hpp>

namespace riverbench::cfr {
    using Algorithm = solver::Algorithm;
    inline std::optional<Algorithm> parse(std::string_view text) { return solver::parse_algorithm(text); }
    inline const char *name(Algorithm algorithm) { return solver::algorithm_name(algorithm); }
}
