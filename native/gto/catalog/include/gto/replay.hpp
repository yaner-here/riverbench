#pragma once

#include <gto/poker.hpp>

namespace gto::poker {

    struct ForcedBets {
        std::size_t button;
        std::size_t small_blind_seat;
        std::size_t big_blind_seat;
        Chips small_blind;
        Chips big_blind;
    };

    struct PublicAction {
        std::size_t seat;
        std::string action; // fold, check, call, or raise:<street chip total>.
    };

    struct ReplaySeat {
        Chips stack;
        Chips committed;
        Chips street_committed;
        Chips dead_committed;
        bool folded;
        std::optional<Chips> last_acted_bet;
    };

    struct ReplayResult {
        std::vector<ReplaySeat> seats;
        std::vector<Card> board;
        std::size_t first_to_act;
        Chips current_bet;
        Chips last_full_raise;
        Chips pot;
        std::vector<std::string> available_actions;
        std::string action_history;
        std::size_t street = 0;
        std::size_t initial_street_raises = 0;
    };

    struct ReplayStep {
        enum class Kind { action, deal_flop, deal_turn, deal_river } kind = Kind::action;
        PublicAction action{};
        std::vector<Card> cards{};
    };

    struct ReplayStop {
        std::size_t street = 0; // 0=preflop, 1=flop, 2=turn, 3=river.
        std::optional<std::size_t> expected_actor{};
    };

    // Replay a full preflop action sequence from posted forced bets to an exact
    // flop with a pending decision. Uses the same betting abstraction as build_game.
    // It handles public state alone and does not require private ranges.
    ReplayResult replay_to_flop(const Config &config, const ForcedBets &forced, const std::vector<PublicAction> &actions, const std::vector<Card> &flop);

    // Replay an action prefix from forced posts to a live open preflop decision
    // and require that the supplied seat is the actual next actor.
    ReplayResult replay_to_preflop_decision(const Config &config, const ForcedBets &forced, const std::vector<PublicAction> &actions, std::size_t expected_actor);

    // Replay an arbitrary multi-street sequence of actions and community card deals
    // from forced posts to an open decision on preflop, flop, turn, or river.
    ReplayResult replay_trace(const Config &config, const ForcedBets &forced, const std::vector<ReplayStep> &steps, const ReplayStop &stop);

} // namespace gto::poker
