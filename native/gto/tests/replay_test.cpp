#include "gto/replay.hpp"
#include "test_support.hpp"

namespace {

namespace poker = gto::poker;
using poker::Chips;
using poker::Config;
using poker::ForcedBets;
using poker::PublicAction;
using poker::RaiseKind;
using test::check;
using test::rejects;

std::vector<poker::Card> sample_flop() {
    return {poker::parse_card("As"), poker::parse_card("Kd"), poker::parse_card("7c")};
}

Config posted_blinds(std::size_t players, const ForcedBets& forced) {
    Config config;
    config.seats.resize(players);
    for (auto& seat : config.seats) seat.stack = 200;
    const auto post = [&](std::size_t seat, Chips amount) {
        config.seats[seat].stack -= amount;
        config.seats[seat].committed = amount;
        config.seats[seat].street_committed = amount;
    };
    post(forced.small_blind_seat, forced.small_blind);
    post(forced.big_blind_seat, forced.big_blind);
    config.minimum_bet = forced.big_blind;
    config.current_bet = forced.big_blind;
    config.last_full_raise = forced.big_blind;
    config.first_to_act = (forced.big_blind_seat + 1) % players;
    config.postflop_first = (forced.button + 1) % players;
    return config;
}

const ForcedBets three_max{0, 1, 2, 1, 2};
const std::vector<PublicAction> open_fold_call = {{0, "raise:5"}, {1, "fold"}, {2, "call"}};

Config three_seat_model() {
    auto config = posted_blinds(3, three_max);
    config.raises[0] = {{RaiseKind::to, 5}};
    config.raises[1] = {{RaiseKind::to, 4}};
    return config;
}

void seat_state(const poker::ReplaySeat& seat, Chips stack, Chips committed, Chips dead, bool folded) {
    check(seat.stack == stack && seat.committed == committed && seat.dead_committed == dead
          && seat.street_committed == 0 && seat.folded == folded, "exact carried seat state at the flop");
}

void three_seat_replay_keeps_ante_and_folded_blind() {
    auto config = three_seat_model();
    for (auto& seat : config.seats) {
        --seat.stack;
        seat.dead_committed = 1;
    }
    const auto result = poker::replay_to_flop(config, three_max, open_fold_call, sample_flop());
    check(result.seats.size() == 3, "table geometry does not remove folded players");
    seat_state(result.seats[0], 194, 5, 1, false);
    seat_state(result.seats[1], 198, 1, 1, true);
    seat_state(result.seats[2], 194, 5, 1, false);
    check(result.pot == 14, "pot counts both calls, the folded small blind, and all three antes");
    check(result.first_to_act == 2 && result.current_bet == 0 && result.last_full_raise == 2,
          "flop action skips the folded small blind and reinitializes betting");
    check(result.available_actions == std::vector<std::string>{"check", "raise:4"},
          "reported root choices come from the configured flop tree");
    check(result.board == sample_flop(), "public board preserves the exact supplied key order");
    check(result.action_history == "/0=raise:5/1=fold/2=call/board,20,45,51",
          "native chance history uses sorted flop card codes");
}

void heads_up_button_posts_the_small_blind() {
    const ForcedBets forced{0, 0, 1, 1, 2};
    auto config = posted_blinds(2, forced);
    config.raises[0] = {{RaiseKind::to, 5}};
    const auto result = poker::replay_to_flop(config, forced, {{0, "raise:5"}, {1, "call"}}, sample_flop());
    seat_state(result.seats[0], 195, 5, 0, false);
    seat_state(result.seats[1], 195, 5, 0, false);
    check(result.pot == 10 && result.first_to_act == 1, "HU nonbutton acts first on a five-BB flop");
    rejects<std::invalid_argument>([&] { poker::replay_to_flop(config, forced, {{0, "fold"}}, sample_flop()); },
                                   "button fold ends the entire hand without a flop decision");
}

void literal_legacy_five_bet_line_cannot_replay_as_heads_up() {
    const ForcedBets forced{3, 4, 5, 1, 2};
    auto config = posted_blinds(6, forced);
    config.raises[0] = {{RaiseKind::to, 5}, {RaiseKind::to, 15}, {RaiseKind::to, 38}, {RaiseKind::to, 72}};
    const std::vector<PublicAction> literal = {{0, "fold"}, {1, "fold"}, {2, "raise:5"}, {3, "raise:15"},
                                               {4, "raise:38"}, {5, "raise:72"}, {2, "call"}};
    rejects<std::invalid_argument>([&] { poker::replay_to_flop(config, forced, literal, sample_flop()); },
                                   "literal five-bet history leaves additional preflop actors pending");
    const std::vector<PublicAction> explicit_folds = {{0, "fold"}, {1, "fold"}, {2, "raise:5"}, {3, "raise:15"},
                                                     {4, "fold"}, {5, "fold"}, {2, "raise:38"}, {3, "raise:72"},
                                                     {2, "call"}};
    const auto result = poker::replay_to_flop(config, forced, explicit_folds, sample_flop());
    seat_state(result.seats[2], 128, 72, 0, false);
    seat_state(result.seats[3], 128, 72, 0, false);
    check(result.seats[4].folded && result.seats[5].folded && result.pot == 147 && result.first_to_act == 2,
          "the separate explicit history yields CO/BTN and the stated 73.5 BB pot");
}

void preflop_preserved_prefixes_report_exact_next_decisions() {
    const ForcedBets forced{0, 0, 1, 1, 2};
    auto config = posted_blinds(2, forced);
    config.raises[0] = {{RaiseKind::to, 4}, {RaiseKind::to, 5}};
    const auto opening = poker::replay_to_preflop_decision(config, forced, {}, 0);
    check(opening.board.empty() && opening.pot == 3 && opening.first_to_act == 0,
          "new heads-up root starts at BTN/SB rather than a fictitious early seat");
    check(opening.available_actions == std::vector<std::string>{"fold", "call", "raise:4", "raise:5"},
          "cash permits the standard raise and the retained minimum-raise branch");

    const auto limp = poker::replay_to_preflop_decision(config, forced, {{0, "call"}}, 1);
    check(limp.board.empty() && limp.pot == 4 && limp.current_bet == 2 && limp.last_full_raise == 2,
          "completed small blind leaves the big blind with the preflop option and two BB in the pot");
    check(limp.seats[0].last_acted_bet == 2 && !limp.seats[1].last_acted_bet,
          "blind posting does not count as an earlier betting action");
    check(limp.available_actions == std::vector<std::string>{"check", "raise:4", "raise:5"},
          "the big blind can check or raise after the limp");

    const auto raise = poker::replay_to_preflop_decision(config, forced, {{0, "raise:4"}}, 1);
    check(raise.pot == 6 && raise.current_bet == 4 && raise.last_full_raise == 2,
          "heads-up minimum-raise response pot is exactly three BB");
    check(raise.action_history == "/0=raise:4" && raise.seats[0].committed == 4 && raise.seats[1].committed == 2,
          "exact chip totals and action history remain distinct from the later flop root");

    auto spin = three_seat_model();
    spin.allow_limp = false;
    spin.raises[0] = {{RaiseKind::to, 4}};
    const auto spin_response = poker::replay_to_preflop_decision(spin, three_max, {{0, "raise:4"}, {1, "fold"}}, 2);
    check(spin_response.pot == 7 && spin_response.first_to_act == 2 && spin_response.seats[1].folded,
          "three-max R2-F preserves the BB response and the folded SB's posted chips");
    rejects<std::invalid_argument>([&] { poker::replay_to_preflop_decision(spin, three_max, {{0, "call"}}, 1); },
                                   "the NoLimp configuration forbids the first actor completing");
}

void preflop_replay_rejects_impossible_decision_endpoints() {
    const ForcedBets forced{0, 0, 1, 1, 2};
    auto config = posted_blinds(2, forced);
    config.raises[0] = {{RaiseKind::to, 4}};
    rejects<std::invalid_argument>([&] { poker::replay_to_preflop_decision(config, forced, {}, 1); },
                                   "initial catalog actor must match clockwise order");
    rejects<std::invalid_argument>([&] { poker::replay_to_preflop_decision(config, forced, {{0, "raise:4"}}, 0); },
                                   "expected actor must match the responder after a raise");
    rejects<std::invalid_argument>([&] { poker::replay_to_preflop_decision(config, forced, {{0, "raise:4"}, {1, "call"}}, 1); },
                                   "a closed preflop round has no pending preflop decision");
    rejects<std::invalid_argument>([&] { poker::replay_to_preflop_decision(config, forced, {{0, "raise:4"}, {1, "fold"}}, 1); },
                                   "the audited legacy HU R2-F endpoint is already terminal");
}

void invalid_snapshots_and_actions_fail_closed() {
    const auto config = three_seat_model();
    for (const auto& actions : std::vector<std::vector<PublicAction>>{
             {{1, "raise:5"}, {0, "fold"}, {2, "call"}},
             {{0, "raise:2"}, {1, "fold"}, {2, "call"}},
             {{0, "raise:6"}, {1, "fold"}, {2, "call"}},
             {{0, "R2.5"}, {1, "fold"}, {2, "call"}},
             {{0, "raise:5"}, {1, "fold"}},
             {{0, "raise:5"}, {1, "fold"}, {2, "call"}, {2, "check"}}}) {
        rejects<std::invalid_argument>([&] { poker::replay_to_flop(config, three_max, actions, sample_flop()); },
                                       "wrong actor, illegal action or non-closing history must be rejected");
    }
    auto wrong_post = config;
    wrong_post.seats[1].committed = 0;
    rejects<std::invalid_argument>([&] { poker::replay_to_flop(wrong_post, three_max, open_fold_call, sample_flop()); },
                                   "declared forced bets must already appear in the input state");
    auto invalid_flop = sample_flop();
    invalid_flop[2] = invalid_flop[1];
    rejects<std::invalid_argument>([&] { poker::replay_to_flop(config, three_max, open_fold_call, invalid_flop); },
                                   "duplicate community cards are invalid");
}

}  // namespace

int main() {
    return test::run({{"three-seat contribution and ante replay", three_seat_replay_keeps_ante_and_folded_blind},
                      {"heads-up blind and terminal fold geometry", heads_up_button_posts_the_small_blind},
                      {"literal legacy five-bet path and explicit valid alternative", literal_legacy_five_bet_line_cannot_replay_as_heads_up},
                      {"preflop retained prefixes are exact live decisions", preflop_preserved_prefixes_report_exact_next_decisions},
                      {"impossible preflop decisions fail closed", preflop_replay_rejects_impossible_decision_endpoints},
                      {"invalid public snapshots and paths", invalid_snapshots_and_actions_fail_closed}});
}
