#pragma once
#include "river_gto.hpp"
#include <istream>

namespace riverbench::input {
using namespace solver;

struct Input {
    Problem p;
    SolveOptions o{Mode::full_tree, Algorithm::cfr_plus,
                   {200, 1, 300000, 30000000, 128, 10000, 1000000}, false};
    History path;
    std::optional<ForcedPosts> posts;
};

Input read(std::istream& file);
Algorithm algorithm(const std::string& text);
std::size_t index_(const std::string& text);
History parse_history(std::string text);
Action action(const std::string& text);
Cards cards(const std::string& text);
}
