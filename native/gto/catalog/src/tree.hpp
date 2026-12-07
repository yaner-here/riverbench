#pragma once

#include <gto/poker.hpp>

#include <array>
#include <cstdint>
#include <map>
#include <vector>

namespace gto::poker::detail {

    using RunoutKey = std::uint16_t;
    constexpr RunoutKey fixed_board_key = 0xFFFFu;

    inline RunoutKey pair_runout_key(Card a, Card b) {
        const auto lo = a < b ? a : b;
        const auto hi = a < b ? b : a;
        return static_cast<RunoutKey>(lo * 52u + hi);
    }

    struct RiverHand {
        std::array<Card, 5> cards{};
        std::uint8_t card_count = 2;
        std::uint64_t mask = 0;
        std::string identity;
        long double weight = 0;
        std::uint32_t rank = 0;
    };

    enum class CompactChanceKind : std::uint8_t {
        none = 0,
        turn_reveal = 1,      // Flop -> Turn single-card reveal (children carry turn_card).
        river_reveal = 2,     // Turn -> River single-card reveal (children carry runout_key).
        flop_allin_runout = 3 // Flop all-in direct 2-card unordered runout settlement.
    };

    struct SuitSymmetry {
        std::array<unsigned, 4> perm{0, 1, 2, 3};
        std::array<std::vector<std::size_t>, 2> hand_map{};
        std::array<std::vector<std::size_t>, 2> inv_hand_map{};
    };

    struct ChanceOrbitMember {
        Card card = 52;
        std::size_t symmetry_index = 0;
    };

    struct RiverNode {
        bool terminal = false;
        std::size_t player = 0; // 0 or 1 (index into active_seats).
        std::string history;
        std::vector<std::size_t> children;
        std::vector<std::string> actions;
        // Active seat 0 loses (0), ties (1), or wins (2). Fold results fill all 3 identically.
        std::array<std::array<double, 2>, 3> utilities{};
        // Full table utilities per outcome when total_seats > 2 or general-sum ICM/PKO.
        std::array<std::vector<double>, 3> table_utilities{};
        CompactChanceKind chance = CompactChanceKind::none;
        Card turn_card = 52;
        RunoutKey runout = fixed_board_key;
        std::size_t multiplicity = 1;
        std::vector<std::vector<ChanceOrbitMember>> child_orbits{};
    };

    struct RiverTree {
        Variant variant = Variant::nlhe;
        std::size_t board_size = 5;
        std::size_t total_seats = 2;
        std::array<std::size_t, 2> active_seats{0, 1};
        std::vector<RiverNode> nodes;
        std::array<std::vector<RiverHand>, 2> ranges;
        // Keyed by single river card (0..51) on turn solves, or pair_runout_key(t, r) on flop solves.
        std::map<RunoutKey, std::array<std::vector<std::uint32_t>, 2>> runout_ranks;
        std::vector<Card> available_runout_cards;
        std::size_t legal_turns_per_deal = 0;
        std::size_t legal_rivers_per_deal = 0;
        std::vector<NodeLock> locks;
        std::vector<SuitSymmetry> symmetries{};
        std::size_t compressed_turn_orbits = 0;
        std::size_t compressed_river_orbits = 0;
    };

    RiverTree build_river_tree(const Config &config, const SolveOptions &options, std::size_t board_size);

} // namespace gto::poker::detail
