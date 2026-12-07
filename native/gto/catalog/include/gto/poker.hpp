#pragma once

#include <gto/solver.hpp>

#include <array>
#include <cstdint>
#include <functional>
#include <map>
#include <optional>
#include <string>
#include <string_view>
#include <utility>
#include <vector>

namespace gto::poker {

    using Card = unsigned;
    using Chips = std::int64_t;

    enum class Variant { nlhe, plo4, plo5 };
    enum class RaiseKind { to, pot_fraction, all_in };

    struct RaiseSize {
        RaiseKind kind;
        Chips to = 0;
        double fraction = 0;
    };

    // Optional structured per-street action sizing and raise cap rules.
    // Engaged empty vectors explicitly disable that action class (e.g. no OOP donk bet),
    // while std::nullopt falls back to the broader street rule and then Config::raises.
    struct StreetSizing {
        std::optional<std::vector<RaiseSize>> bets;
        std::optional<std::vector<RaiseSize>> raises;
        std::optional<std::vector<RaiseSize>> oop_bets;
        std::optional<std::vector<RaiseSize>> ip_bets;
        std::optional<std::vector<RaiseSize>> oop_raises;
        std::optional<std::vector<RaiseSize>> ip_raises;
        std::optional<std::size_t> max_raises;
    };

    struct NodeLock {
        std::size_t player = 0;
        std::string public_history; // Public history suffix after '|', e.g. "" or "/0/4/28/0=check".
        std::string hand = "*";     // "*" for all hands at this public node, or private cards like "AsAh" / "48,51,".
        std::vector<double> probabilities;
    };

    struct Hand {
        std::vector<Card> cards;
        double weight = 1;
    };

    struct Seat {
        Chips stack = 0;     // Chips behind at the initial decision state.
        Chips committed = 0; // Live chips committed across all streets, including this street.
        Chips street_committed = 0;
        Chips dead_committed = 0; // Antes and other dead chips pooled in the main pot.
        bool folded = false;
        std::optional<Chips> last_acted_bet; // Price faced after this seat's last action on this street.
        std::vector<Hand> range;             // Explicit range, including for folded seats whose cards are dead.
    };

    struct Pot {
        Chips amount; // Before rake.
        std::vector<std::size_t> eligible;
        std::vector<std::size_t> winners;
        Chips rake = 0;
    };

    struct CashRake {
        double fraction;
        Chips maximum;
        bool no_flop_no_drop;
    };

    struct Terminal {
        std::vector<Chips> final_stacks;
        std::vector<Chips> initial_stacks; // Stack before committed chips were taken out.
        std::vector<bool> folded;
        std::vector<Card> board;
        std::vector<std::vector<Card>> hands;
        std::vector<Pot> pots;
    };

    using TerminalUtility = std::function<std::vector<double>(const Terminal &)>;

    struct Config {
        Variant variant = Variant::nlhe;
        std::vector<Seat> seats;
        std::vector<Card> board;       // Empty, flop, turn, or river; cards in reveal order.
        std::vector<Card> runout_deck; // Actual permitted chance cards; empty means the full deck.
        std::size_t first_to_act = 0;
        std::size_t postflop_first = 0;
        std::size_t odd_chip_first = 0;
        Chips minimum_bet = 1;
        Chips current_bet = 0;
        Chips last_full_raise = 1;
        Chips dead_pot = 0;
        // Optional declared preflop straddle, recorded in the seat's live contribution.
        std::optional<std::pair<std::size_t, Chips>> live_straddle;
        bool allow_limp = true;
        bool allow_cold_call = true;
        std::array<std::vector<RaiseSize>, 4> raises;           // Fallback candidates: preflop, flop, turn, river.
        std::array<StreetSizing, 4> street_sizing{};            // Optional bet/raise, OOP/IP, and max_raises overrides.
        std::array<std::optional<std::size_t>, 4> max_raises{}; // Optional per-street raise cap.
        std::size_t initial_street_raises = 0;                  // Raises already made on the initial street snapshot.
        std::vector<NodeLock> locks{};                          // Optional behavioral strategy locks.
        std::optional<CashRake> rake;
        TerminalUtility utility;        // Empty uses chip EV after any configured rake.
        bool rank_only_utility = false; // True when utility depends only on stacks/pots/ranks (e.g. ICM/PKO).
        std::size_t max_range_combinations = 100'000;
        // Replace aggressive size candidates at the exact preflop public history relative to this snapshot.
        // The empty key is the root. An empty candidate list permits only the legal passive actions.
        std::map<std::string, std::vector<RaiseSize>, std::less<>> preflop_sizes;
    };

    Card parse_card(std::string_view text);

    // Normalize "*" or a private hand string ("AsAh" or "48,51,") into canonical hand identity.
    std::string normalize_lock_hand(Variant variant, std::string_view text);

    // A higher number is a better hand. Omaha uses exactly two private cards and
    // exactly three board cards. This function requires a complete river board.
    std::uint32_t rank_hand(Variant variant, const std::vector<Card> &hand, const std::vector<Card> &board);

    // Independent chip model for remaining contestants with positive stacks. Prizes
    // are ordered by finishing place. Previously eliminated players are external.
    std::vector<double> icm_equities(const std::vector<Chips> &stacks, const std::vector<double> &prizes);

    // Generate the bounded explicit game for the given betting abstraction and
    // legal, compatible private ranges. All card probabilities are computed here.
    Game build_game(const Config &config, const SolveOptions &limits = {});
    SolveResult solve(const Config &config, const SolveOptions &options = {});

} // namespace gto::poker
