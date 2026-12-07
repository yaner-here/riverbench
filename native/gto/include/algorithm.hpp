#pragma once
#include <optional>
#include <stdexcept>
#include <string_view>

namespace riverbench::solver {
    // Update selection in the historical full-tree, compact and catalog protocols.
    enum class Algorithm { cfr, vanilla = cfr, cfr_plus, dcfr };
    inline std::optional<Algorithm> parse_algorithm(std::string_view name) {
        if(name == "cfr" || name == "vanilla") return Algorithm::cfr;
        if(name == "cfr+" || name == "cfr_plus") return Algorithm::cfr_plus;
        if(name == "dcfr") return Algorithm::dcfr;
        return std::nullopt;
    }

    inline const char *algorithm_name(Algorithm algorithm, const char *plain_cfr) {
        switch(algorithm) {
        case Algorithm::cfr: return plain_cfr;
        case Algorithm::cfr_plus: return "cfr_plus";
        case Algorithm::dcfr: return "dcfr";
        }
        throw std::invalid_argument("unknown CFR regret update rule");
    }
}
