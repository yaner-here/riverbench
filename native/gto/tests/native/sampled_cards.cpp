#include "solver.hpp"
#include "spot/dealer.hpp"

#include <cmath>
#include <iostream>
#include <stdexcept>

using namespace riverbench::solver;
using namespace riverbench::solver::impl;
using namespace riverbench::solver::impl::sampled_spot;

namespace {
    void check(bool ok, const char *message) {
        if(!ok) throw std::runtime_error(message);
    }

    Problem cycle(Variant variant, double ace_weight = 1) {
        Problem p;
        p.variant = variant;
        p.state.board = {"2c", "3d", "7h", "8s", "9c"};
        p.seats.resize(3);
        std::array<Cards, 3> blocks{
            {{"Ac", "Ad", "Ah", "As"}, {"Kc", "Kd", "Kh", "Ks"}, {"Qc", "Qd", "Qh", "Qs"}}
        };
        if(variant == Variant::plo5) {
            blocks[0].push_back("4s");
            blocks[1].push_back("5s");
            blocks[2].push_back("6s");
        }
        p.state.actor = 0;
        p.state.current_bet = p.state.last_full_raise = 8;
        p.state.raises_this_street = 1;
        p.chips_per_bb = p.minimum_bet = 2;
        p.sizing[3].max_raises = 1;
        for(unsigned s = 0; s < 3; ++s) {
            auto &seat = p.seats[s];
            seat.range = {
                {blocks[s],           s == 0 ? ace_weight : 1.},
                {blocks[(s + 1) % 3], 1.                      }
            };
            seat.behind = s == 0 ? 25 : 0;
            seat.committed = s == 0 ? 5 : 13;
            seat.street_committed = s == 0 ? 0 : 8;
            if(s) seat.last_acted_price = 8;
        }
        return p;
    }

    void check_cycle(Variant variant) {
        for(double ace_weight: {1., 4.}) {
            const auto p = cycle(variant, ace_weight);
            const auto first = mask(p.seats[0].range[0].cards);
            Dealer dealer(p);
            const auto exact = dealer.enumerate(8, 3);
            const double wanted = ace_weight / (ace_weight + 1);
            check(exact.size() == 2 && std::abs(exact[0].weight - wanted) < 1e-12, "wrong joint range prior");
            for(unsigned seed: {41u, 97u}) {
                Random random(seed);
                unsigned hits = 0;
                for(int i = 0; i < 2048; ++i) hits += dealer.draw(random, 3).hands[0].used == first;
                check(std::abs(hits / 2048. - wanted) < .045, "dealer missed or reweighted a connected component");
            }
        }
        auto p = cycle(variant);
        for(auto &seat: p.seats) seat.range = {p.seats[0].range.front()};
        try {
            Dealer impossible(p);
        } catch(const Error &e) {
            check(e.code == ErrorCode::no_legal_deal, "wrong incompatible range error");
            return;
        }
        throw std::runtime_error("impossible joint range was accepted");
    }

    void check_large_product() {
        // 33^3 exceeds the enumeration budget. All hands have three seat-specific
        // cards and one shared kicker. Exactly one of the three seats may hold it.
        auto p = cycle(Variant::plo4);
        const std::array<Cards, 3> base{
            {{"Ac", "Ad", "Ah"}, {"Kc", "Kd", "Kh"}, {"Qc", "Qd", "Qh"}}
        };
        Mask reserved = mask(p.state.board);
        for(const auto &cards: base) reserved |= mask(cards);
        std::vector<std::string> kickers;
        for(int c = 0; c < 52 && kickers.size() < 33; ++c)
            if(!(reserved & (Mask{1} << c))) kickers.push_back(code(c));
        for(unsigned s = 0; s < 3; ++s) {
            p.seats[s].range.clear();
            for(unsigned i = 0; i < kickers.size(); ++i) {
                Cards hand = base[s];
                hand.push_back(kickers[i]);
                p.seats[s].range.push_back({hand, i == 0 ? 32. : 1.});
            }
        }
        // Sum the two cases for seat 0. If it holds the special kicker,
        // seats 1 and 2 have 32*31 choices. Otherwise either nobody holds
        // the kicker or exactly one of the other two does.
        const double wanted = 32. * 32 * 31 / (3. * 32 * 32 * 31 + 32. * 31 * 30);
        Dealer dealer(p);
        Random rng(41);
        unsigned hits = 0;
        for(int i = 0; i < 4096; ++i) {
            const auto d = dealer.draw(rng, 3);
            hits += d.hands[0].used == mask(p.seats[0].range[0].cards);
            check(!(d.hands[0].used & d.hands[1].used) && !(d.hands[2].used & (d.hands[0].used | d.hands[1].used)), "overlapping hands in a large-product deal");
        }
        check(std::abs(hits / 4096. - wanted) < .035, "large-product deal bias");
    }

    void check_recall() {
        Problem p;
        p.seats.resize(2);
        p.state.board = {"2c", "7h", "9s"};
        p.seats[0].range = {
            {{"Ac", "Kd"}, 1},
            {{"Ad", "Kc"}, 1}
        };
        p.seats[1].range = {
            {{"Qs", "Qh"}, 1}
        };
        Dealer dealer(p);
        const auto worlds = dealer.enumerate(4000, 3);
        const auto find = [&](const Cards &hand, const char *t, const char *r) -> const Deal & {
            for(const auto &w: worlds)
                if(w.deal.hands[0].used == mask(hand) && (w.deal.board_history[2] % 53) == unsigned(card(t) + 1) && (w.deal.board_history[3] % 53) == unsigned(card(r) + 1)) return w.deal;
            throw std::runtime_error("missing runout");
        };
        const auto &a = find({"Ac", "Kd"}, "Ah", "3d");
        const auto &b = find({"Ac", "Kd"}, "3d", "Ah");
        const auto &c = find({"Ad", "Kc"}, "Ah", "3d");
        check(a.ranks[3][0] == b.ranks[3][0], "fixture should have identical river strength");
        for(unsigned stage: {2u, 3u}) {
            check(dealer.policy_key(a, 0, stage, 1) != dealer.policy_key(b, 0, stage, 1), "forgot turn observation");
            check(dealer.policy_key(a, 0, stage, 1) != dealer.policy_key(c, 0, stage, 1), "forgot exact starting hand");
        }
        // A future river must not select the turn policy.
        const auto &other = find({"Ac", "Kd"}, "Ah", "4h");
        check(dealer.policy_key(a, 0, 2, 1) == dealer.policy_key(other, 0, 2, 1), "future card leaked into policy");

        p.state.board.clear();
        Dealer preflop(p);
        Random rng(7);
        for(int i = 0; i < 100; ++i) {
            const auto deal = preflop.draw(rng, 1);
            const unsigned history = deal.board_history[1];
            const int first = int(history / (53 * 53)) - 1;
            const int second = int(history / 53 % 53) - 1;
            const int third = int(history % 53) - 1;
            check(0 <= first && first < second && second < third && third < 52, "incomplete public flop observation");
            const Cards flop{code(first), code(second), code(third)};
            check(rank(Variant::nlhe, flop, preflop.card_names(deal.hands[0])) == deal.ranks[1][0], "wrong public flop");
        }
    }

    void check_policies() {
        const auto p = cycle(Variant::plo4);
        constexpr SolveOptions defaults;
        static_assert(defaults.mode == Mode::full_tree && defaults.algorithm == Algorithm::cfr && defaults.budget.iterations == 0 && defaults.budget.threads == 1);
        const auto missing_budget = solve(p, defaults);
        const auto *error = std::get_if<Error>(&missing_budget);
        check(error && error->code == ErrorCode::invalid_input, "missing native iteration budget");
        SolveOptions opts{Mode::full_tree, Algorithm::cfr_plus, {16}};
        const auto full = std::get<SolveResult>(solve(p, opts));
        const auto sampled = std::get<riverbench::spot::Policy>(riverbench::spot::solve_policy(p, "mccfr", opts));
        check(sampled.sampling.has_value(), "missing sampling evidence");
        const auto &metric = sampled.sampling->model_nash_conv;
        check(full.evaluation.nash_conv == 0 && metric && metric->exhaustive && metric->deals == 2 && metric->value < .001, "wrong Omaha policy NashConv");
        check(sampled.rows.size() == 2, "missing Omaha hand");
        for(const auto &row: sampled.rows) {
            const bool aces = mask(row.decision.hand) == mask(p.seats.front().range.front().cards);
            check(row.actions.at(1).choice.action.kind == ActionKind::call && std::abs(row.actions[1].choice.probability - double(aces)) < .001, "wrong fold/call decision");
        }

        auto locked = p;
        locked.seats[0].range = {
            {{"Ac", "Ad", "Jh", "Ts"}, 1},
            {{"Ac", "Ah", "Jd", "Ts"}, 1}
        };
        locked.seats[1].range.resize(1);
        locked.seats[2].range.resize(1);
        locked.locks.push_back({
            0, {},
             locked.seats[0].range[0].cards, {{{ActionKind::fold}, 1}, {{ActionKind::call}, 0}}
        });
        const auto locked_result = std::get<riverbench::spot::Policy>(riverbench::spot::solve_policy(locked, "mccfr", opts));
        check(locked_result.rows.size() == 2, "Omaha lock merged distinct concrete hands");
        for(const auto &row: locked_result.rows) {
            const bool fixed = mask(row.decision.hand) == mask(locked.seats[0].range[0].cards);
            check(std::abs(row.actions[1].choice.probability - double(!fixed)) < .001, "Omaha lock leaked to another hand");
        }
    }
}

int main() {
    try {
        check_recall();
        check_cycle(Variant::plo4);
        check_cycle(Variant::plo5);
        check_large_product();
        check_policies();
    } catch(const std::exception &e) {
        std::cerr << e.what() << '\n';
        return 1;
    }
}
