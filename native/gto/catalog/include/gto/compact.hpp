#pragma once

#include <gto/poker.hpp>

#include <memory>

namespace gto::poker {

    struct CompactRiverResult {
        SolveResult solution;
        std::size_t public_nodes;
        std::array<std::size_t, 2> supported_hands;
        std::size_t compatible_deals;
        std::size_t compressed_turn_orbits = 0;
        std::size_t compressed_river_orbits = 0;
    };

    inline SolveOptions default_compact_options() {
        SolveOptions options;
        options.algorithm = Algorithm::dcfr;
        return options;
    }

    // Compact exact full-tree CFR (CFR+ or DCFR) and full information-set
    // best response for two active seats (NLHE, PLO4, or PLO5) on a fixed river
    // (2-seat tables or multi-seat tables with folded bystanders). Supports chip EV,
    // configured rake, ICM, PKO, chip-EV PKO, multi-threading, nodelocking, equity
    // reporting, single-precision storage, and exact suit-isomorphic runout compression.
    CompactRiverResult solve_compact_river(const Config &config, const SolveOptions &options = default_compact_options());

    // The same compact backend starting on the turn (2-street public tree).
    CompactRiverResult solve_compact_turn(const Config &config, const SolveOptions &options = default_compact_options());

    // The same compact backend starting on the flop (3-street public tree).
    CompactRiverResult solve_compact_flop(const Config &config, const SolveOptions &options = default_compact_options());

    // Dispatch compact solver for any postflop board (3, 4, or 5 cards).
    CompactRiverResult solve_compact(const Config &config, const SolveOptions &options = default_compact_options());

    // Stateful incremental session for cooperative time-sliced WASM / Worker execution.
    class CompactSession {
      public:
        CompactSession(const Config &config, const SolveOptions &options = default_compact_options());
        ~CompactSession();
        CompactSession(CompactSession &&) noexcept;
        CompactSession &operator=(CompactSession &&) noexcept;

        std::size_t step(std::size_t batch_iterations);
        std::size_t completed_iterations() const;
        std::size_t target_iterations() const;
        CompactRiverResult finalize();

      private:
        struct Impl;
        std::unique_ptr<Impl> impl_;
    };

} // namespace gto::poker
