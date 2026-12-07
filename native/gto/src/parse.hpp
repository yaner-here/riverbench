#pragma once
#include "../include/gto.hpp"
#include <istream>

namespace riverbench::input {
    using namespace solver;

    struct Input {
        Problem p;
        SolveOptions o{
            Mode::full_tree, Algorithm::cfr_plus, {200, 1, 300000, std::nullopt, 128, 10000, 1000000},
              false
        };
        History path;
        std::optional<ForcedPosts> posts;
    };

    Input read(std::istream &file);
    Algorithm algorithm(const std::string &text);
    const char *cfr_update_name(CfrUpdate update);
    std::size_t iteration_limit(const std::string &text);
    std::optional<std::size_t> node_limit(const std::string &text);
    std::optional<std::uint64_t> work_limit(const std::string &text);
    std::optional<double> nash_target(const std::string &text, double unit = 1.0);
    std::size_t index_(const std::string &text);
    History parse_history(std::string text);
    Action action(const std::string &text);
    Cards cards(const std::string &text);
}
