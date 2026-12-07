// River payoffs with real chip denominations, unraked refunds and side pots.
#include "gto.hpp"

#include <cmath>
#include <iostream>
#include <limits>
#include <stdexcept>

using namespace riverbench::solver;

namespace {
    void check_payout(const std::vector<Chips> &committed, Chips dead, double rate, Chips cap, const std::vector<Chips> &expected) {
        const std::vector<Cards> hands{
            {"As", "Ah"},
            {"Ks", "Kh"},
            {"Qs", "Qh"},
            {"Js", "Jh"}
        };
        Problem p;
        p.state.board = {"2c", "3d", "7h", "8s", "9c"};
        p.state.actor = 0;
        p.state.external_dead_pot = dead;
        p.utility = ChipEv{
            CashRake{rate, cap, true}
        };
        for(std::size_t i = 0; i < committed.size(); ++i) {
            Seat seat;
            seat.committed = committed[i];
            seat.behind = i < 2 ? 10 : 0;
            seat.range = {
                {hands.at(i), 1.0}
            };
            p.seats.push_back(seat);
        }
        if(committed.size() == 4) {
            // One chip each before the river. AA shoves 49, KK raises to 199,
            // QQ calls all-in for 149 and JJ calls with its last 49.
            p.state.actor = 3;
            p.state.current_bet = 199;
            p.state.last_full_raise = 150;
            p.state.raises_this_street = 2;
            for(std::size_t i = 0; i < 3; ++i) {
                p.seats[i].street_committed = p.seats[i].committed - 1;
                p.seats[i].behind = 0;
            }
            p.seats[3].committed = 1;
            p.seats[3].behind = 49;
            p.locks = {
                {3, {}, std::nullopt, {{{ActionKind::call}, 1.0}}}
            };
        }
        const auto result = solve(p, {Mode::full_tree, Algorithm::cfr_plus, {1}});
        if(const auto *error = std::get_if<Error>(&result)) throw std::runtime_error(error->message);
        const auto &score = std::get<SolveResult>(result).evaluation;
        for(std::size_t i = 0; i < expected.size(); ++i) {
            if(score.expected_utility_by_seat.at(i) != static_cast<double>(expected[i]) || score.best_response_utility_by_seat.at(i) != static_cast<double>(expected[i]))
                throw std::runtime_error("wrong net EV for seat " + std::to_string(i) + ": got " + std::to_string(score.expected_utility_by_seat.at(i)) + ", expected " + std::to_string(expected[i]));
        }
    }
}

int main() {
    // Short-stack AA wins the 200-chip main pot. KK takes the 200-chip
    // side pot and its uncalled 50-chip excess. The rake is 29 chips.
    check_payout({50, 200, 150, 50}, 0, 0.0725, 100, {121, 50, -150, -50});
    check_payout({50, 200, 150, 50}, 0, 0.0725, 20, {130, 50, -150, -50});
    // At the nearest lower representable rate it really is 28, not 29.
    check_payout({50, 200, 150, 50}, 0, std::nextafter(0.0725, 0.0), 100, {122, 50, -150, -50});
    // 2^53 + 3 contested: converting to double before charging half the
    // pot loses a chip. AA's exact net profit is two, representable in double.
    constexpr Chips contribution = Chips{1} << 52;
    check_payout({contribution, contribution}, 3, 0.5, std::numeric_limits<Chips>::max(), {2, -contribution});
    std::cout << "PASS exact rake, cap, threshold, side pots and uncalled chips\n";
}
