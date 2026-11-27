#pragma once

#include <gto/poker.hpp>

namespace gto::poker {

struct CompactRiverResult {
    SolveResult solution;
    std::size_t public_nodes;
    std::array<std::size_t, 2> supported_hands;
    std::size_t compatible_deals;
};

// Compact exact full-tree CFR (Vanilla, CFR+, or DCFR) and full information-set
// best response for two active NLHE seats on a fixed river (2-seat tables or
// multi-seat tables with folded bystanders). Supports chip EV, configured rake,
// ICM, PKO, multi-threading, and nodelocking.
CompactRiverResult solve_compact_river(const Config& config, const SolveOptions& options = {});

// The same compact backend starting on the turn (2-street public tree).
CompactRiverResult solve_compact_turn(const Config& config, const SolveOptions& options = {});

// The same compact backend starting on the flop (3-street public tree).
CompactRiverResult solve_compact_flop(const Config& config, const SolveOptions& options = {});

// Dispatch compact solver for any postflop board (3, 4, or 5 cards).
CompactRiverResult solve_compact(const Config& config, const SolveOptions& options = {});

}  // namespace gto::poker
