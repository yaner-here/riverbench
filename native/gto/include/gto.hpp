#pragma once
#include "algorithm.hpp"

#include <array>
#include <cstddef>
#include <cstdint>
#include <optional>
#include <string>
#include <variant>
#include <vector>

namespace riverbench::solver {

    using Chips = std::int64_t;
    using SeatId = std::size_t;
    using Cards = std::vector<std::string>; // Two-character card codes, e.g. "As".

    enum class Variant { nlhe, plo4, plo5 };
    enum class Mode { full_tree, compact };
    enum class CfrUpdate { simultaneous, alternating };
    enum class ActionKind { fold, check, call, raise_to };

    struct Action {
        ActionKind kind;
        Chips to = 0; // raise_to only. Total chips committed on this street.
    };

    struct PlayedAction {
        SeatId seat;
        Action action;
    };
    struct DealCards {
        Cards cards;
    };
    using History = std::vector<std::variant<PlayedAction, DealCards>>;

    struct WeightedHand {
        Cards cards;
        double weight;
    };

    struct Seat {
        Chips behind = 0;
        Chips committed = 0;
        Chips street_committed = 0;
        Chips dead_committed = 0;
        bool folded = false;
        std::optional<Chips> last_acted_price;
        std::vector<WeightedHand> range;
    };

    struct PublicState {
        Cards board;
        std::optional<SeatId> actor;
        Chips current_bet = 0;
        Chips last_full_raise = 0;
        std::size_t raises_this_street = 0;
        Chips external_dead_pot = 0;
    };

    struct ToChips {
        Chips to;
    };
    struct PotFraction {
        double fraction;
    };
    struct MinRaise {};
    struct AllIn {};
    using Size = std::variant<ToChips, PotFraction, MinRaise, AllIn>;

    struct StreetSizing {
        std::vector<Size> bets, raises;
        std::optional<std::vector<Size>> oop_bets, ip_bets, oop_raises, ip_raises;
        std::optional<std::size_t> max_raises;
    };

    struct PreflopSizing {
        History history;
        std::vector<Size> raises;
    };
    struct ActionWeight {
        Action action;
        double probability;
    };
    struct NodeLock {
        SeatId seat;
        History history;
        std::optional<Cards> hand; // Omitted to match every hand at this node.
        std::vector<ActionWeight> actions;
    };

    struct CashRake {
        double fraction;
        Chips cap;
        bool no_flop_no_drop;
    };
    struct ChipEv {
        std::optional<CashRake> rake;
    };
    struct Icm {
        std::vector<double> prizes;
        std::vector<Chips> off_table_stacks;
    };
    struct Bounties {
        std::vector<double> by_seat;
        double cash_fraction;
        double progressive_value_factor;
    };
    struct Pko {
        Icm tournament;
        Bounties bounties;
    };
    struct ChipEvPko {
        Bounties bounties;
    };
    using Utility = std::variant<ChipEv, Icm, Pko, ChipEvPko>;

    struct Preset {
        std::string id;
        double nominal_depth_bb;
    };
    struct Straddle {
        SeatId seat;
        Chips amount;
    };

    struct Problem {
        Variant variant = Variant::nlhe;
        PublicState state;
        std::vector<Seat> seats;
        Cards runout_deck; // Empty uses the full standard deck.
        Chips chips_per_bb = 1;
        Chips minimum_bet = 1;
        SeatId postflop_first = 0;
        SeatId odd_chip_first = 0;
        std::optional<Straddle> live_straddle;
        bool allow_limp = true;
        bool allow_small_blind_complete = false;
        bool allow_cold_call = true;
        std::array<StreetSizing, 4> sizing; // Preflop, flop, turn, river.
        std::vector<PreflopSizing> preflop_overrides;
        std::vector<NodeLock> locks;
        Utility utility = ChipEv{};
        std::optional<Preset> preset;
    };

    struct Budget {
        std::size_t iterations = 0; // Callers must choose a positive training budget.
        std::size_t threads = 1;
        std::optional<std::size_t> max_nodes;
        std::optional<std::uint64_t> max_work;
        std::optional<std::size_t> max_depth;
        std::optional<std::size_t> max_joint_hands, max_policy_cells;
    };

    struct SolveOptions {
        Mode mode = Mode::full_tree;
        Algorithm algorithm = Algorithm::cfr;
        Budget budget;
        bool initial_street_only = false;
        // When reporting the initial street, average this many legal complete
        // runouts per private deal if every later street can only check through.
        std::size_t checkdown_samples = 0;
        std::optional<double> target_nash_conv;     // In the same utility units as Evaluation.
        bool checkdown_exact = false;               // Integrate all legal remaining boards after this betting round.
        std::optional<double> target_max_seat_gain; // Independent preflop response-bound target (chips).
    };

    struct DecisionKey {
        SeatId seat;
        History history;
        Cards hand;
    };

    struct ActionStat {
        ActionWeight choice;
        std::optional<double> conditional_ev;
    };

    struct StrategyRow {
        DecisionKey decision;
        std::vector<ActionStat> actions;
        std::optional<double> reach, counterfactual_reach, showdown_equity;
    };

    enum class UtilityUnit { chips, prize };
    struct Evaluation {
        std::vector<double> expected_utility_by_seat;
        std::vector<double> best_response_utility_by_seat;
        double nash_conv;
    };

    enum class StopReason { iteration_limit, target_reached, work_budget, completed };

    struct SolveResult {
        Mode mode;
        Algorithm algorithm;
        UtilityUnit utility_unit;
        std::size_t iterations_completed;
        Evaluation evaluation;
        std::vector<StrategyRow> strategy;
        std::size_t nodes = 0, joint_hands = 0, policy_cells = 0;
        std::uint64_t work = 0;
        StopReason stop_reason = StopReason::iteration_limit;
        CfrUpdate cfr_update = CfrUpdate::simultaneous; // Actual update schedule in a completed solve.
    };

    struct ForcedPosts {
        SeatId button, small_blind_seat, big_blind_seat;
        Chips small_blind, big_blind;
    };

    struct ReplayResult {
        PublicState state;
        std::vector<Seat> seats;
        Chips pot;
        std::vector<Action> legal_actions;
    };

    enum class ErrorCode { invalid_input, illegal_history, no_legal_deal, no_pending_decision, unsupported_mode, budget_exceeded };
    struct Error {
        ErrorCode code;
        std::string message;
    };
    template<class T> using Result = std::variant<T, Error>;

    [[nodiscard]] Result<std::vector<Action>> legal_actions(const Problem &spot);
    [[nodiscard]] Result<ReplayResult> replay(const Problem &forced_start, const ForcedPosts &posts, const History &path);
    [[nodiscard]] Result<SolveResult> solve(const Problem &spot, const SolveOptions &options);

} // namespace riverbench::solver
