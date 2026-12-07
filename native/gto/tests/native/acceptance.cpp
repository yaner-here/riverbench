// Independent black-box acceptance. All poker calls use the published API.
#include <gto.hpp>

#include <algorithm>
#include <cmath>
#include <functional>
#include <iostream>
#include <numeric>
#include <set>
#include <sstream>
#include <stdexcept>

using namespace riverbench::solver;
namespace {
    int passed = 0, failed = 0;
    const Cards board = {"2c", "3d", "7h", "8s", "9c"};
    const Cards royal = {"As", "Ks", "Qs", "Js", "Ts"};
    const std::vector<Cards> pockets = {
        {"As", "Ah"},
        {"Ks", "Kh"},
        {"Qs", "Qh"},
        {"Js", "Jh"},
        {"Ts", "Th"},
        {"Ad", "Ac"},
        {"Kd", "Kc"},
        {"Qd", "Qc"},
        {"Jd", "Jc"},
        {"Td", "Tc"}
    };
    constexpr double eps = 1e-8;
    void require(bool condition, const std::string &msg) {
        if(!condition) throw std::runtime_error(msg);
    }
    void near(double actual, double expected, double tolerance = eps) {
        if(!std::isfinite(actual) || !std::isfinite(expected) || !std::isfinite(tolerance) || tolerance < 0 || std::abs(actual - expected) > tolerance) {
            std::ostringstream s;
            s << actual << " expected " << expected << " +/- " << tolerance;
            throw std::runtime_error(s.str());
        }
    }
    void near(const std::optional<double> &actual, double expected, double tolerance = eps) {
        require(actual.has_value(), "missing numerical result");
        near(*actual, expected, tolerance);
    }
    void check(const std::string &name, const std::function<void()> &fn) {
        try {
            fn();
            ++passed;
            std::cout << "PASS " << name << '\n';
        } catch(const std::exception &e) {
            ++failed;
            std::cout << "FAIL " << name << " -- " << e.what() << '\n';
        }
    }
    template<class T> T ok(Result<T> value) {
        if(auto *err = std::get_if<Error>(&value)) throw std::runtime_error("solver error: " + err->message);
        return std::get<T>(std::move(value));
    }
    template<class T> void error(Result<T> value, ErrorCode want) {
        auto *err = std::get_if<Error>(&value);
        require(err != nullptr, "succeeded unexpectedly");
        require(err->code == want, "wrong error: " + err->message);
    }
    Problem model(std::size_t n = 2) {
        Problem p;
        p.state.board = board;
        p.state.actor = 0;
        p.state.last_full_raise = 1;
        p.runout_deck = board;
        for(std::size_t i = 0; i < n; ++i) {
            Seat s;
            s.behind = 90;
            s.committed = 10;
            s.range = {
                {pockets.at(i), 1}
            };
            p.seats.push_back(s);
        }
        return p;
    }
    SolveOptions options(Mode mode = Mode::full_tree, Algorithm alg = Algorithm::cfr_plus, std::size_t it = 2) {
        return {
            mode, alg, {it, 1, 1200000, 200000000, 256, 100000, 3000000},
              false
        };
    }
    void vector_near(const std::vector<double> &actual, const std::vector<double> &expected, double tol = eps) {
        require(actual.size() == expected.size(), "wrong number of seats");
        for(std::size_t i = 0; i < expected.size(); ++i) near(actual[i], expected[i], tol);
    }
    void profile(const SolveResult &r) {
        auto &ev = r.evaluation.expected_utility_by_seat;
        auto &br = r.evaluation.best_response_utility_by_seat;
        require(!ev.empty() && ev.size() == br.size(), "EV/BR size");
        require(std::isfinite(r.evaluation.nash_conv) && r.evaluation.nash_conv >= 0, "invalid NashConv");
        double conv = 0;
        for(std::size_t i = 0; i < ev.size(); ++i) {
            require(std::isfinite(br[i]) && std::isfinite(ev[i]) && br[i] + eps >= ev[i], "invalid BR or policy value");
            conv += br[i] - ev[i];
        }
        near(conv, r.evaluation.nash_conv, 1e-7);
        for(auto &row: r.strategy) {
            double sum = 0;
            require(!row.actions.empty(), "row without actions");
            require(row.reach && row.counterfactual_reach, "missing reach");
            require(*row.reach >= 0 && *row.reach <= *row.counterfactual_reach + eps && *row.counterfactual_reach >= 0 && *row.counterfactual_reach <= 1 + eps, "invalid reach");
            require(row.showdown_equity.has_value() == (r.mode == Mode::compact && *row.reach > 0), "missing or unexpected equity");
            if(row.showdown_equity) require(*row.showdown_equity >= 0 && *row.showdown_equity <= 1 + eps, "invalid equity");
            for(auto &a: row.actions) {
                double v = a.choice.probability;
                require(v >= 0 && v <= 1 + eps, "invalid probability");
                sum += v;
                require(a.conditional_ev.has_value() == (*row.reach > 0), "action EV definedness disagrees with reach");
                if(a.conditional_ev) require(std::isfinite(*a.conditional_ev), "nonfinite action EV");
            }
            near(sum, 1);
        }
    }
    SolveResult fixed(Problem p, std::vector<double> expected, Mode mode = Mode::full_tree) {
        auto r = ok(solve(p, options(mode)));
        profile(r);
        vector_near(r.evaluation.expected_utility_by_seat, expected);
        vector_near(r.evaluation.best_response_utility_by_seat, expected);
        near(r.evaluation.nash_conv, 0);
        return r;
    }
    bool same_cards(Cards a, Cards b) {
        std::sort(a.begin(), a.end());
        std::sort(b.begin(), b.end());
        return a == b;
    }
    StrategyRow row_for(const SolveResult &r, SeatId seat, Cards hand, int depth, ActionKind last = ActionKind::check) {
        for(auto &row: r.strategy) {
            auto &k = row.decision;
            if(k.seat != seat || !same_cards(k.hand, hand) || int(k.history.size()) != depth) continue;
            if(depth) {
                auto *a = std::get_if<PlayedAction>(&k.history.back());
                if(!a || a->action.kind != last) continue;
            }
            return row;
        }
        throw std::runtime_error("missing policy row at depth " + std::to_string(depth));
    }
    const ActionStat &action(const StrategyRow &row, ActionKind kind) {
        for(auto &a: row.actions)
            if(a.choice.action.kind == kind) return a;
        throw std::runtime_error("action missing");
    }
    std::set<std::string> names(const std::vector<Action> &acts) {
        std::set<std::string> result;
        for(auto &a: acts) {
            std::string k;
            switch(a.kind) {
            case ActionKind::fold: k = "fold"; break;
            case ActionKind::call: k = "call"; break;
            case ActionKind::check: k = "check"; break;
            case ActionKind::raise_to: k = std::to_string(a.to); break;
            }
            require(result.insert(k).second, "duplicate legal action");
        }
        return result;
    }
    void expect_actions(const Problem &p, std::set<std::string> wanted) {
        auto got = names(ok(legal_actions(p)));
        if(got != wanted) {
            std::string s = "got";
            for(auto &n: got) s += " " + n;
            throw std::runtime_error(s);
        }
    }
    Problem bluff(int bet) {
        Problem p = model();
        p.seats[0].range.push_back({
            {"Jh", "Jd"},
            1
        });
        p.sizing[3].bets = {ToChips{bet}};
        p.sizing[3].ip_bets = std::vector<Size>{};
        return p;
    }
    // Closed-form expected payoffs and best responses to arbitrary reported frequencies.
    // The defender's maximization must be outside the sum over hidden opener hands.
    void reference_br(const SolveResult &r, double b) {
        auto high = row_for(r, 0, pockets[0], 0);
        auto low = row_for(r, 0, {"Jh", "Jd"}, 0);
        auto defense = row_for(r, 1, pockets[1], 1, ActionKind::raise_to);
        double h = action(high, ActionKind::raise_to).choice.probability;
        double l = action(low, ActionKind::raise_to).choice.probability;
        double c = action(defense, ActionKind::call).choice.probability;
        double high_bet = 10 + c * b, low_bet = 10 - (20 + b) * c;
        double ev = (h * high_bet + (1 - h) * 10 + l * low_bet + (1 - l) * (-10)) / 2;
        double br0 = (std::max(10., high_bet) + std::max(-10., low_bet)) / 2;
        double br1 = ((-10) * (1 - h) + 10 * (1 - l) + std::max(-10 * (h + l), (l - h) * (10 + b))) / 2;
        vector_near(r.evaluation.expected_utility_by_seat, {ev, -ev});
        vector_near(r.evaluation.best_response_utility_by_seat, {br0, br1});
        near(r.evaluation.nash_conv, br0 + br1);
        auto check_bet_ev = [](const StrategyRow &row, double expected) {
            auto v = action(row, ActionKind::raise_to).conditional_ev;
            near(v, expected);
        };
        check_bet_ev(high, high_bet);
        check_bet_ev(low, low_bet);
        near(defense.reach, (h + l) / 2);
        if(h + l > 0) {
            near(action(defense, ActionKind::call).conditional_ev, (l - h) * (10 + b) / (h + l));
            near(action(defense, ActionKind::fold).conditional_ev, -10);
        }
    }
    Problem posted() {
        auto p = model();
        p.state.board.clear();
        p.state.current_bet = 2;
        p.state.last_full_raise = 2;
        p.minimum_bet = 2;
        p.seats[0].street_committed = p.seats[0].committed = 1;
        p.seats[0].behind = 99;
        p.seats[1].street_committed = p.seats[1].committed = 2;
        p.seats[1].behind = 98;
        p.postflop_first = 1;
        for(auto &s: p.seats) s.range.clear();
        return p;
    }
    void deterministic_cases() {
        check("R1 three-way and compact refusal", [] {
            auto p = model(3);
            auto r = fixed(p, {20, -10, -10});
            require(r.strategy.size() == 3, "wrong row count");
            for(auto &row: r.strategy) near(action(row, ActionKind::check).choice.probability, 1);
            error(solve(p, options(Mode::compact)), ErrorCode::unsupported_mode);
        });
        check("R2 all-in third seat remains eligible", [] {
            auto p = model(3);
            p.seats[2].behind = 0;
            auto r = fixed(p, {20, -10, -10});
            require(r.strategy.size() == 2, "all-in row count");
            for(auto &row: r.strategy) require(row.decision.seat != 2, "all-in actor");
            error(solve(p, options(Mode::compact)), ErrorCode::unsupported_mode);
        });
        check("R3 six seats, folded dead contributions", [] {
            auto p = model(6);
            p.seats[5].range = {
                {pockets[0], 1}
            };
            p.state.actor = 1;
            p.postflop_first = 1;
            int paid[] = {2, 10, 1, 4, 3, 10};
            for(int i = 0; i < 6; ++i) {
                p.seats[i].committed = paid[i];
                if(i != 1 && i != 5) {
                    p.seats[i].folded = true;
                    p.seats[i].range.clear();
                }
            }
            for(auto mode: {Mode::full_tree, Mode::compact}) {
                auto r = fixed(p, {-2, -10, -1, -4, -3, 20}, mode);
                require(r.strategy.size() == 2 && r.joint_hands == 1, "missing or spurious hands");
            }
            // A known card held by a folded player still blocks both active ranges.
            p.seats[0].range = {
                {{"As", "2h"}, 1}
            };
            for(auto mode: {Mode::full_tree, Mode::compact}) error(solve(p, options(mode)), ErrorCode::no_legal_deal);
        });
        check("R4 side pots, unmatched payment", [] {
            auto p = model(3);
            p.state.actor = 1;
            p.seats[0].behind = 0;
            p.seats[0].committed = 4;
            p.seats[2].committed = 16;
            fixed(p, {8, 2, -10});
        });
        check("R5 odd chip", [] {
            auto p = model(3);
            p.state.board = p.runout_deck = royal;
            p.odd_chip_first = 1;
            p.state.external_dead_pot = 1;
            p.seats[0].range = {
                {{"2c", "3c"}, 1}
            };
            p.seats[1].range = {
                {{"4c", "5c"}, 1}
            };
            p.seats[2].range = {
                {{"6c", "7c"}, 1}
            };
            fixed(p, {0, 1, 0});
        });
        check("R6 weighted range, compact showdown equity", [] {
            auto p = model();
            p.seats[0].range = {
                {pockets[0], 3},
                {pockets[2], 1}
            };
            fixed(p, {5, -5});
            auto r = fixed(p, {5, -5}, Mode::compact);
            auto a = row_for(r, 1, pockets[1], 1, ActionKind::check);
            require(a.showdown_equity.has_value(), "no compact equity");
            near(*a.showdown_equity, 0.25);
        });
        check("R7 blocker-normalized joint chance", [] {
            auto p = model();
            p.seats[0].range.push_back({pockets[2], 1});
            p.seats[1].range = {
                {{"As", "Ks"}, 3},
                {{"Jd", "Jh"}, 1}
            };
            for(auto m: {Mode::full_tree, Mode::compact}) {
                auto r = fixed(p, {10, -10}, m);
                for(auto expected: {std::make_pair(pockets[0], .2), std::make_pair(pockets[2], .8)}) {
                    auto reach = row_for(r, 0, expected.first, 0).reach;
                    near(reach, expected.second);
                }
            }
        });
        check("R8 turn chance and export filter", [] {
            auto p = model();
            p.state.board.pop_back();
            p.runout_deck.push_back("Kc");
            for(auto m: {Mode::full_tree, Mode::compact}) {
                auto r = fixed(p, {0, 0}, m);
                require(r.strategy.size() == 6, "expected two turn rows + four river rows");
                auto o = options(m);
                o.initial_street_only = true;
                auto rt = ok(solve(p, o));
                require(rt.strategy.size() == 2, "initial_street_only leaked river rows");
                vector_near(rt.evaluation.expected_utility_by_seat, {0, 0});
            }
        });
        for(auto variant: {Variant::nlhe, Variant::plo4, Variant::plo5}) {
            int id = variant == Variant::nlhe ? 9 : variant == Variant::plo4 ? 10 : 11;
            check("R" + std::to_string(id) + " board-play and Omaha hole counts", [=] {
                auto p = model();
                p.variant = variant;
                p.state.board = p.runout_deck = royal;
                Cards a = {"2c", "3c"}, b = {"Ah", "Ad"};
                if(variant != Variant::nlhe) {
                    a.insert(a.end(), {"9s", "8s"});
                    b.insert(b.end(), {"4c", "5c"});
                }
                if(variant == Variant::plo5) {
                    a.push_back("6d");
                    b.push_back("7d");
                }
                p.seats[0].range = {
                    {a, 1}
                };
                p.seats[1].range = {
                    {b, 1}
                };
                auto expected = variant == Variant::nlhe ? std::vector<double>{0, 0} : std::vector<double>{10, -10};
                for(auto m: {Mode::full_tree, Mode::compact}) fixed(p, expected, m);
            });
        }
    }
    void mixed_cases() {
        check("overbet 30 into 20, independent equilibrium and actual-policy BR", [] {
            // Bet/(pot+bet) fixes the weak hand's bluff frequency; the defender
            // calls pot/(pot+bet). These frequencies make the marginals indifferent.
            for(auto mode: {Mode::full_tree, Mode::compact}) {
                auto r = ok(solve(bluff(30), options(mode, Algorithm::cfr_plus, 4000)));
                profile(r);
                near(action(row_for(r, 0, pockets[0], 0), ActionKind::raise_to).choice.probability, 1, .01);
                near(action(row_for(r, 0, {"Jh", "Jd"}, 0), ActionKind::raise_to).choice.probability, .6, .01);
                near(action(row_for(r, 1, pockets[1], 1, ActionKind::raise_to), ActionKind::call).choice.probability, .4, .01);
                reference_br(r, 30);
                vector_near(r.evaluation.expected_utility_by_seat, {6, -6}, .05);
                near(r.evaluation.nash_conv, 0, .10);
            }
        });
        for(int bet: {5, 10, 20}) {
            int id = bet == 5 ? 12 : bet == 10 ? 13 : 14;
            for(auto alg: {Algorithm::cfr, Algorithm::cfr_plus, Algorithm::dcfr})
                for(auto m: {Mode::full_tree, Mode::compact}) {
                    if(m == Mode::compact && alg == Algorithm::cfr) continue;
                    std::string which = (m == Mode::compact ? "compact/" : "full/") + std::string(alg == Algorithm::cfr ? "cfr" : alg == Algorithm::cfr_plus ? "cfr+" : "dcfr");
                    check("R" + std::to_string(id) + " analytic mixed game " + which, [=] {
                        auto r = ok(solve(bluff(bet), options(m, alg, 20000)));
                        profile(r);
                        reference_br(r, bet);
                        double c = 20. / (20 + bet), l = bet / (20. + bet);
                        near(action(row_for(r, 0, pockets[0], 0), ActionKind::raise_to).choice.probability, 1, .02);
                        near(action(row_for(r, 0, {"Jh", "Jd"}, 0), ActionKind::raise_to).choice.probability, l, .02);
                        near(action(row_for(r, 1, pockets[1], 1, ActionKind::raise_to), ActionKind::call).choice.probability, c, .02);
                        vector_near(r.evaluation.expected_utility_by_seat, {c * bet / 2, -c * bet / 2}, .05);
                        require(r.evaluation.nash_conv <= .10, "mixed NashConv > 0.10");
                    });
                }
        }
        check("R15 locked overbluff", [] {
            auto p = bluff(20);
            p.locks.push_back({0, {}, {}, {{{ActionKind::raise_to, 20}, 1}}});
            auto r = ok(solve(p, options(Mode::full_tree, Algorithm::cfr_plus, 1000)));
            profile(r);
            near(action(row_for(r, 0, {"Jh", "Jd"}, 0), ActionKind::raise_to).choice.probability, 1);
            near(action(row_for(r, 1, pockets[1], 1, ActionKind::raise_to), ActionKind::call).choice.probability, 1, .002);
            vector_near(r.evaluation.expected_utility_by_seat, {0, 0}, .025);
        });
        check("shared royal board accepts any mixture of the tied check and bet", [] {
            auto p = model();
            p.state.board = p.runout_deck = royal;
            p.seats[0].range = {
                {{"2c", "3c"}, 1}
            };
            p.seats[1].range = {
                {{"4c", "5c"}, 1}
            };
            p.sizing[3].max_raises = 1;
            p.sizing[3].oop_bets = std::vector<Size>{ToChips{10}};
            p.sizing[3].ip_bets = std::vector<Size>{};
            // Calling wins half the 40-chip final pot and ties the hand. Folding
            // surrenders the original contribution. The defender always calls.
            p.locks = {
                {1, {PlayedAction{0, {ActionKind::raise_to, 10}}}, {}, {{{ActionKind::call}, 1}}}
            };
            for(double wager_probability: {0., .37, 1.}) {
                auto q = p;
                q.locks.push_back({
                    0, {},
                     std::nullopt, {{{ActionKind::check}, 1 - wager_probability}, {{ActionKind::raise_to, 10}, wager_probability}}
                });
                auto r = fixed(q, {0, 0});
                const auto high = row_for(r, 0, {"2c", "3c"}, 0);
                near(action(high, ActionKind::check).conditional_ev, 0);
                near(action(high, ActionKind::raise_to).conditional_ev, 0);
                // Release the defender: neither off-path freedom nor a zero-reach
                // response permits a positive gain against any such mixture.
                q.locks.erase(q.locks.begin());
                near(ok(solve(q, options())).evaluation.best_response_utility_by_seat.at(1), 0);
            }
        });
        check("locked polarized range, defender cannot see hidden hand", [] {
            auto p = bluff(10);
            p.locks.push_back({0, {}, pockets[0], {{{ActionKind::raise_to, 10}, 1}}});
            p.locks.push_back({
                0, {},
                 Cards{"Jh", "Jd"},
                 {{{ActionKind::check}, .75}, {{ActionKind::raise_to, 10}, .25}}
            });
            for(auto m: {Mode::full_tree, Mode::compact}) {
                auto r = ok(solve(p, options(m, Algorithm::cfr_plus, 4)));
                profile(r);
                auto defense = row_for(r, 1, pockets[1], 1, ActionKind::raise_to);
                double c = action(defense, ActionKind::call).choice.probability;
                // Bet observed with probability 5/8; call loses 12 net vs fold losing 10.
                near(defense.reach, .625);
                near(action(defense, ActionKind::call).conditional_ev, -12);
                near(r.evaluation.expected_utility_by_seat.at(1), -2.5 - 1.25 * c);
                near(r.evaluation.best_response_utility_by_seat.at(1), -2.5);
            }
        });
        check("early iterations, information-set best response", [] {
            for(auto m: {Mode::full_tree, Mode::compact})
                for(std::size_t i: {1, 2, 3, 7, 29}) {
                    auto r = ok(solve(bluff(10), options(m, Algorithm::cfr_plus, i)));
                    reference_br(r, 10);
                }
        });
    }
    void rules_and_errors() {
        check("R16 capped rake", [] {
            auto p = model(3);
            p.utility = ChipEv{
                CashRake{.1, 2, false}
            };
            fixed(p, {18, -10, -10});
        });
        check("R17 minimum raise and short all-in", [] {
            auto p = model(3);
            p.state.current_bet = p.state.last_full_raise = 10;
            p.seats[1].street_committed = 10;
            p.sizing[3].raises = {MinRaise{}, ToChips{15}, ToChips{20}, ToChips{30}};
            expect_actions(p, {"fold", "call", "20", "30"});
            p.seats[0].behind = 15;
            p.sizing[3].raises = {MinRaise{}, AllIn{}};
            expect_actions(p, {"fold", "call", "15"});
        });
        check("R18 cumulative short all-ins and reopening", [] {
            auto p = model(4);
            p.seats[0].last_acted_price = 10;
            p.seats[0].street_committed = 10;
            p.seats[1].street_committed = p.seats[1].committed = 15;
            p.seats[1].behind = 0;
            p.state.current_bet = 15;
            p.state.last_full_raise = 10;
            p.sizing[3].raises = {ToChips{30}};
            expect_actions(p, {"fold", "call"});
            p.seats[2].street_committed = p.seats[2].committed = 20;
            p.seats[2].behind = 0;
            p.state.current_bet = 20;
            expect_actions(p, {"fold", "call", "30"});
        });
        check("incomplete opening all-in, unacted player must raise a full increment", [] {
            auto p = model(3);
            p.minimum_bet = p.state.last_full_raise = 100;
            p.state.current_bet = 20;
            p.state.actor = 2;
            p.seats[0].behind = p.seats[2].behind = 500;
            p.seats[0].last_acted_price = 0;
            p.seats[1].behind = 0;
            p.seats[1].committed = 30;
            p.seats[1].street_committed = 20;
            p.seats[1].last_acted_price = 20;
            p.sizing[3].raises = {ToChips{100}, ToChips{120}};
            expect_actions(p, {"fold", "call", "120"});
        });
        check("incomplete opening all-in does not reopen to previous checker", [] {
            auto p = model(3);
            p.minimum_bet = p.state.last_full_raise = 100;
            p.state.current_bet = 20;
            p.state.actor = 0;
            p.seats[0].behind = p.seats[2].behind = 500;
            p.seats[0].last_acted_price = 0;
            p.seats[1].behind = 0;
            for(int i = 1; i <= 2; ++i) {
                p.seats[i].committed = 30;
                p.seats[i].street_committed = 20;
                p.seats[i].last_acted_price = 20;
            }
            p.sizing[3].raises = {ToChips{100}, ToChips{120}};
            expect_actions(p, {"fold", "call"});
        });
        check("short big blind, two deep stacks must complete the full blind", [] {
            auto p = model(3);
            p.state.board.clear();
            p.minimum_bet = p.state.last_full_raise = 100;
            p.state.current_bet = 50;
            p.state.actor = 0;
            p.postflop_first = 1;
            p.seats[0].behind = 1000;
            p.seats[0].committed = 0;
            p.seats[1].behind = 950;
            p.seats[1].committed = p.seats[1].street_committed = 50;
            p.seats[2].behind = 0;
            p.seats[2].committed = p.seats[2].street_committed = 20;
            p.sizing[0].raises = {ToChips{150}, ToChips{200}};
            expect_actions(p, {"fold", "call", "200"});
            auto r = ok(replay(
                p,
                {
                    0, 1, 2, 50, 100
            },
                {PlayedAction{0, {ActionKind::call}}}
            ));
            require(r.pot == 170 && r.state.actor == 1 && r.seats[0].street_committed == 100, "short BB price");
        });
        check("R19 PLO pot limit", [] {
            auto p = model(3);
            p.variant = Variant::plo4;
            p.seats[0].committed = 5;
            p.seats[1].committed = p.seats[1].street_committed = 10;
            p.seats[2].committed = 5;
            p.seats[0].range = {
                {{"As", "Ah", "4s", "4h"}, 1}
            };
            p.seats[1].range = {
                {{"Ks", "Kh", "5s", "5h"}, 1}
            };
            p.seats[2].range = {
                {{"Qs", "Qh", "6s", "6h"}, 1}
            };
            p.state.current_bet = p.state.last_full_raise = 10;
            p.sizing[3].raises = {ToChips{40}, ToChips{41}};
            expect_actions(p, {"fold", "call", "40"});
        });
        for(int count: {3, 4, 5})
            check("R20 ten actual seats board " + std::to_string(count), [=] {
                auto p = model(10);
                p.state.board.resize(count);
                fixed(p, {40, -10, -10, -10, -10, 40, -10, -10, -10, -10});
            });
        check("R20 ten seats preflop", [] {
            auto p = model(10);
            p.state.board.clear();
            p.state.current_bet = 1;
            p.seats.back().street_committed = 1;
            auto settings = options(Mode::full_tree, Algorithm::cfr_plus, 64);
            settings.initial_street_only = true;
            const auto r = ok(solve(p, settings));
            profile(r);
            // The two AA hands split the 100 starting chips. Both recover the
            // one-chip call. Everyone else keeps their remaining stack.
            const std::vector<double> equilibrium{40, -10, -10, -10, -10, 40, -10, -10, -10, -10};
            vector_near(r.evaluation.expected_utility_by_seat, equilibrium, .05);
            vector_near(r.evaluation.best_response_utility_by_seat, equilibrium, .05);
            near(r.evaluation.nash_conv, 0, .10);
        });
        check("R21 distinguish errors", [] {
            auto p = model(10);
            p.seats.push_back(p.seats.back());
            error(solve(p, options()), ErrorCode::invalid_input);
            p = model();
            p.state.board[1] = p.state.board[0];
            error(solve(p, options()), ErrorCode::invalid_input);
            p = model();
            p.seats[1].range = p.seats[0].range;
            error(solve(p, options()), ErrorCode::no_legal_deal);
            auto q = posted();
            ForcedPosts posts{0, 0, 1, 1, 2};
            error(
                replay(
                    q, posts,
                    {
                        PlayedAction{1, {ActionKind::call}}
            }
                ),
                ErrorCode::illegal_history
            );
            p = model();
            auto o = options();
            o.budget.max_nodes = 1;
            error(solve(p, o), ErrorCode::budget_exceeded);
            fixed(p, {10, -10});
        });
        check("R22 two-player ICM", [] {
            auto p = model();
            p.utility = Icm{
                {70, 30},
                {}
            };
            auto r = ok(solve(p, options()));
            profile(r);
            require(r.utility_unit == UtilityUnit::prize, "ICM unit");
            // Initial prizes are 30+40*(100/200)=50 each; after showdown
            // the absolute prizes are 52 and 48. This API reports the change.
            vector_near(r.evaluation.expected_utility_by_seat, {2, -2});
            vector_near(r.evaluation.best_response_utility_by_seat, {2, -2});
        });
        check("ICM with off-table stack, independent finish probabilities", [] {
            auto p = model();
            p.utility = Icm{
                {60, 30, 10},
                {100}
            };
            auto r = ok(solve(p, options()));
            profile(r);
            auto value = [](double own, double x, double y) {
                double total = own + x + y;
                double first = own / total;
                double second = x / total * own / (total - x) + y / total * own / (total - y);
                return 60 * first + 30 * second + 10 * (1 - first - second);
            };
            auto initial = value(100, 100, 100);
            vector_near(r.evaluation.expected_utility_by_seat, {value(110, 90, 100) - initial, value(90, 110, 100) - initial});
        });
        check("PKO and linear bounty, knockout cash and progressive value", [] {
            auto p = model(3);
            p.seats[2].behind = 0;
            Bounties bounty{
                {3, 6, 20},
                .5, .25
            };
            p.utility = ChipEvPko{bounty};
            fixed(p, {32.5, -10, -10});
            p.utility = Pko{
                Icm{{210}, {}},
                bounty
            };
            fixed(p, {32.5, -10, -10});
        });
        check("ICM field cap and separated limits", [] {
            auto p = model();
            p.utility = Icm{{1}, std::vector<Chips>(15, 10)};
            error(solve(p, options()), ErrorCode::invalid_input);
            p = bluff(10);
            auto o = options();
            o.budget.max_work = 1;
            error(solve(p, o), ErrorCode::budget_exceeded);
            o = options();
            o.budget.max_depth = 1;
            error(solve(p, o), ErrorCode::budget_exceeded);
            o = options();
            o.budget.max_joint_hands = 1;
            error(solve(p, o), ErrorCode::budget_exceeded);
            o = options();
            o.budget.max_policy_cells = 1;
            error(solve(p, o), ErrorCode::budget_exceeded);
        });
        check("preflop no-flop-no-drop, returned uncalled blind", [] {
            auto p = posted();
            p.seats[0].range = {
                {pockets[0], 1}
            };
            p.seats[1].range = {
                {pockets[1], 1}
            };
            p.locks = {
                {0, {}, std::nullopt, {{{ActionKind::fold}, 1}}}
            };
            p.utility = ChipEv{
                CashRake{.5, 20, true}
            };
            auto x = ok(solve(p, options()));
            vector_near(x.evaluation.expected_utility_by_seat, {-1, 1});
            p.utility = ChipEv{
                CashRake{.5, 20, false}
            };
            auto y = ok(solve(p, options()));
            vector_near(y.evaluation.expected_utility_by_seat, {-1, 0});
        });
        for(bool blocked_deck: {false, true}) {
            const std::string which = blocked_deck ? "sampled small deck with conditional blockers" : "fixed five-card runout";
            check(which + " agrees with enumerated call, fold and pot awards", [=] {
                auto p = model(3);
                p.state.board.clear();
                p.state.current_bet = p.state.last_full_raise = 2;
                p.seats[0].committed = 8;
                p.seats[0].range.push_back({
                    {"Jd", "Jc"},
                    2
                });
                for(int s: {1, 2}) {
                    p.seats[s].behind = 0;
                    p.seats[s].street_committed = 2;
                }
                p.utility = ChipEv{
                    CashRake{.05, 5, true}
                };
                if(blocked_deck) {
                    p.runout_deck.push_back("Kd");
                    p.seats[1].range.push_back({
                        {"Kd", "Kc"},
                        3
                    });
                }
                for(bool condensed: {false, true}) {
                    auto o = options(Mode::full_tree, Algorithm::cfr_plus, 64);
                    o.initial_street_only = condensed;
                    o.checkdown_samples = condensed && blocked_deck ? 6 : 0;
                    auto r = ok(solve(p, o));
                    profile(r);
                    require(r.joint_hands == (blocked_deck ? 4u : 2u), "incorrect compatible joint-deal count");
                    // Seat 1's KsKh wins against AA only if Kd is dealt (5/6).
                    // KdKc blocks that card and always loses to AA. QQ and JJ
                    // cannot beat the two overpairs on any of these boards.
                    const double aa_win = blocked_deck ? (1. / 4) / 6 + 3. / 4 : 1.;
                    std::vector<double> policy(3), response(3);
                    for(const auto &h: p.seats[0].range) {
                        const bool aces = h.cards == pockets[0];
                        const double prior = aces ? 1. / 3 : 2. / 3, win = aces ? aa_win : 0;
                        const double call_ev = 29 * win - 10, fold_ev = -8;
                        const auto row = row_for(r, 0, h.cards, 0);
                        near(row.reach, prior);
                        near(action(row, ActionKind::fold).conditional_ev, fold_ev);
                        near(action(row, ActionKind::call).conditional_ev, call_ev);
                        const double call = action(row, ActionKind::call).choice.probability;
                        near(call, call_ev > fold_ev ? 1. : 0., .002);
                        policy[0] += prior * (call * call_ev + (1 - call) * fold_ev);
                        // With a fold, the 28-chip pot pays 27 after rake; with
                        // a call, the 30-chip pot pays 29. Both opponents put in 10.
                        policy[1] += prior * (call * (29 * (1 - win) - 10) + (1 - call) * 17);
                        response[0] += prior * std::max(call_ev, fold_ev);
                    }
                    policy[2] = -10;
                    response[1] = policy[1];
                    response[2] = policy[2];
                    vector_near(r.evaluation.expected_utility_by_seat, policy);
                    vector_near(r.evaluation.best_response_utility_by_seat, response);
                    near(r.evaluation.nash_conv, response[0] - policy[0]);
                    near(r.evaluation.nash_conv, 0, .01);
                }
            });
        }
        check("short call remains call; insufficient cards cannot complete PLO5", [] {
            auto p = model(2);
            p.state.current_bet = 10;
            p.state.last_full_raise = 10;
            p.seats[1].street_committed = 10;
            p.seats[0].behind = 3;
            p.sizing[3].raises = {AllIn{}};
            expect_actions(p, {"call", "fold"});
            p = model(10);
            p.variant = Variant::plo5;
            p.state.board.clear();
            p.runout_deck.clear();
            std::string ranks = "23456789TJQKA", suits = "cdhs";
            Cards deck;
            for(char rank: ranks)
                for(char suit: suits) deck.push_back(std::string{rank, suit});
            for(std::size_t i = 0; i < p.seats.size(); ++i)
                p.seats[i].range = {
                    {Cards(deck.begin() + 5 * i, deck.begin() + 5 * i + 5), 1}
                };
            error(solve(p, options()), ErrorCode::no_legal_deal);
        });
        check("replay through flop without private ranges", [] {
            auto p = posted();
            ForcedPosts posts{0, 0, 1, 1, 2};
            auto r = ok(replay(
                p, posts,
                {
                    PlayedAction{0, {ActionKind::call}},
                    PlayedAction{1, {ActionKind::check}},
                    DealCards{{"2c", "3d", "7h"}}
            }
            ));
            require(r.pot == 4 && r.state.actor == 1 && r.state.current_bet == 0, "flop state");
            require(r.state.board == Cards({"2c", "3d", "7h"}), "replayed board");
            require(names(r.legal_actions) == std::set<std::string>{"check"}, "replayed actions");
            for(auto &s: r.seats) require(s.behind == 98 && s.committed == 2 && s.street_committed == 0, "replayed contributions");
        });
        check("unsupported preflop compact and plain CFR compact", [] {
            auto p = model();
            p.state.board.clear();
            error(solve(p, options(Mode::compact)), ErrorCode::unsupported_mode);
            p = model();
            error(solve(p, options(Mode::compact, Algorithm::cfr)), ErrorCode::unsupported_mode);
        });
    }
}
int main() {
    deterministic_cases();
    mixed_cases();
    rules_and_errors();
    std::cout << "Checks passed: " << passed << ", failed: " << failed << '\n';
    return failed ? 1 : 0;
}
