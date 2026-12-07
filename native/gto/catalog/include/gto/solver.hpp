#pragma once
#include "cfr/algorithm.hpp"

#include <cstddef>
#include <optional>
#include <string>
#include <vector>

namespace gto {

    enum class NodeKind { terminal, chance, decision };
    using Algorithm = riverbench::cfr::Algorithm;

    struct Edge {
        std::size_t child;
        double probability = 0; // Used only at chance nodes.
        std::string action;     // Optional decision action identifier. Edge order is significant.
    };

    struct Node {
        NodeKind kind;
        std::size_t player = 0;
        std::string information_set;
        std::vector<Edge> edges;
        std::vector<double> utilities;
    };

    struct Game {
        std::size_t players;
        std::size_t root;
        std::vector<Node> nodes;
    };

    struct InformationSetLock {
        std::size_t player = 0;
        std::string information_set;
        std::vector<double> probabilities;
    };

    struct SolveOptions {
        std::size_t iterations = 1'000;
        std::size_t threads = 1;
        std::size_t max_nodes = 1'000'000;
        std::size_t max_depth = 512;
        std::size_t max_work = 2'000'000'000; // Approximate player-node visits over the solve.
        Algorithm algorithm = Algorithm::vanilla;
        std::vector<InformationSetLock> locks{};
        std::size_t max_cells = 256'000'000; // Strategy cell budget for compact postflop solver.
        bool single_precision = false;       // Store 32-bit float regrets/averages in compact solver.
        bool compress_runouts = false;       // Merge exact suit-isomorphic runout branches in compact solver.
        bool initial_street_only = false;    // Solve full multi-street tree, emit strategy rows for initial street only.
    };

    struct StrategyRow {
        std::size_t player;
        std::string information_set;
        std::vector<double> probabilities;
        // Optional in evaluate. If supplied, labels must match the game's edge order.
        std::vector<std::string> actions;
    };

    struct InformationSetEvaluation {
        std::size_t player;
        std::string information_set;
        double reach = 0;
        double counterfactual_reach = 0;
        // Conditional continuation utilities in edge order, null at zero profile reach.
        std::vector<std::optional<double>> action_evs;
        // Conditional showdown equity (0..1) against opponent reaching ranges when defined.
        std::optional<double> equity{};
    };

    struct Evaluation {
        std::vector<double> utilities;
        std::vector<double> best_response_utilities;
        double nash_conv;
        std::vector<InformationSetEvaluation> information_sets;
        std::vector<double> constrained_best_response_utilities{};
        double constrained_nash_conv = 0;
        std::size_t locked_information_sets = 0;
    };

    struct SolveResult {
        std::vector<StrategyRow> strategy;
        Evaluation evaluation;
        std::size_t threads_used = 1;
        std::size_t nodes = 0;
    };

    // Trees must have perfect recall and uniquely parented, reachable nodes. Action
    // positions (and labels, when supplied) must agree within an information set.
    // Invalid input throws std::invalid_argument. Resource violations throw std::length_error.
    SolveResult solve(const Game &game, const SolveOptions &options = {});

    // Calculates the expected payoff and a unilateral information-set best response
    // for each player against the supplied behavioral profile.
    Evaluation evaluate(const Game &game, const std::vector<StrategyRow> &strategy, const SolveOptions &options = {});

} // namespace gto
