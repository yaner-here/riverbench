#include "rule.hpp"
#include <stdexcept>

namespace riverbench::cfr {
std::optional<Algorithm> parse(std::string_view name) {
    if (name == "cfr" || name == "vanilla") return Algorithm::cfr;
    if (name == "cfr+" || name == "cfr_plus") return Algorithm::cfr_plus;
    if (name == "dcfr") return Algorithm::dcfr;
    return std::nullopt;
}

const char* name(Algorithm algorithm, const char* plain_cfr) {
    switch (algorithm) {
    case Algorithm::cfr: return plain_cfr;
    case Algorithm::cfr_plus: return "cfr_plus";
    case Algorithm::dcfr: return "dcfr";
    }
    throw std::invalid_argument("unknown CFR regret update rule");
}

const UpdateRule& rule(Algorithm algorithm) {
    switch (algorithm) {
    case Algorithm::cfr: return vanilla;
    case Algorithm::cfr_plus: return plus;
    case Algorithm::dcfr: return discounted;
    }
    throw std::invalid_argument("unknown CFR regret update rule");
}
}
