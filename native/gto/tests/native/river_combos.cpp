// Standalone native API test, separate from the 118 saved oracle cases.
// From a six-max public replay, solve and check every physical SB river hand.
#include "gto.hpp"

#include <algorithm>
#include <cmath>
#include <fstream>
#include <iomanip>
#include <iostream>
#include <map>
#include <numeric>
#include <set>
#include <sstream>
#include <stdexcept>

namespace {
    using namespace riverbench::solver;
    constexpr SeatId btn = 3, sb = 4, bb = 5; // UTG, HJ, CO, BTN, SB, BB
    constexpr std::size_t iterations = 256;
    constexpr double exact = 1e-8, freq_error = .00002, value_error = .0005;
    const std::string ranks = "23456789TJQKA";
    const Cards board = {"2c", "2d", "2h", "2s", "3d"};
    const std::vector<WeightedHand> btn_range = {
        {{"Ks", "Kh"}, 1},
        {{"Qs", "Qh"}, 1},
        {{"Js", "Jh"}, 1}
    };

    void check(bool ok, const std::string &label) {
        if(!ok) throw std::runtime_error(label);
    }
    void near(double actual, double expected, double error, const std::string &label) {
        if(!std::isfinite(actual) || !std::isfinite(expected) || !std::isfinite(error) || error < 0 || std::abs(actual - expected) > error) {
            std::ostringstream s;
            s << std::setprecision(14) << label << ": got " << actual << ", expected " << expected << " +/- " << error;
            throw std::runtime_error(s.str());
        }
    }
    template<class T> T ok(Result<T> value) {
        if(auto err = std::get_if<Error>(&value)) throw std::runtime_error(err->message);
        return std::get<T>(std::move(value));
    }

    Problem river_snapshot() {
        Problem start;
        start.seats.resize(6);
        for(auto &seat: start.seats) seat.behind = 200;
        for(auto i: {sb, bb}) {
            const Chips posted = i == sb ? 1 : 2;
            start.seats[i].behind -= posted;
            start.seats[i].committed = start.seats[i].street_committed = posted;
        }
        start.minimum_bet = start.chips_per_bb = 2;
        start.postflop_first = sb;
        start.state.actor = 0;
        start.state.current_bet = start.state.last_full_raise = 2;
        for(auto &sizes: start.sizing) sizes.max_raises = 0;
        start.sizing[0].max_raises = 1;
        start.sizing[0].raises = {ToChips{6}};
        start.sizing[3].max_raises = 1;
        start.sizing[3].bets = {ToChips{10}};
        const History path = {
            PlayedAction{0, {ActionKind::fold}},
            PlayedAction{1, {ActionKind::fold}},
            PlayedAction{2, {ActionKind::fold}},
            PlayedAction{btn, {ActionKind::raise_to, 6}},
            PlayedAction{sb, {ActionKind::call}},
            PlayedAction{bb, {ActionKind::fold}},
            DealCards{{"2c", "2d", "2h"}},
            PlayedAction{sb, {ActionKind::check}},
            PlayedAction{btn, {ActionKind::check}},
            DealCards{{"2s"}},
            PlayedAction{sb, {ActionKind::check}},
            PlayedAction{btn, {ActionKind::check}},
            DealCards{{"3d"}},
            PlayedAction{sb, {ActionKind::check}},
            PlayedAction{btn, {ActionKind::raise_to, 10}}
        };
        auto public_result = ok(replay(start, {btn, sb, bb, 1, 2}, path));
        check(public_result.state.board == board && public_result.state.actor == sb, "replay board or actor");
        check(public_result.pot == 24 && public_result.state.current_bet == 10, "river pot or current bet");
        std::set<ActionKind> legal;
        for(const auto &a: public_result.legal_actions) legal.insert(a.kind);
        check(public_result.legal_actions.size() == 2 && legal == std::set<ActionKind>{ActionKind::fold, ActionKind::call}, "expected fold and call");
        const std::array<Chips, 6> committed{0, 0, 0, 16, 6, 2};
        for(SeatId i = 0; i < 6; ++i) {
            const auto &seat = public_result.seats.at(i);
            check(seat.committed == committed[i] && seat.behind == 200 - committed[i], "incorrect replay commitments");
            check(seat.folded == (i != btn && i != sb), "incorrect replay fold status");
        }
        start.state = std::move(public_result.state);
        start.seats = std::move(public_result.seats);
        start.seats[btn].range = btn_range;
        Cards remaining;
        for(char r: ranks)
            for(char suit: std::string("cdhs")) {
                const std::string card{r, suit};
                if(std::find(board.begin(), board.end(), card) == board.end()) remaining.push_back(card);
            }
        check(remaining.size() == 47, "river deck must have 47 unexposed cards");
        for(std::size_t i = 0; i < remaining.size(); ++i) {
            for(std::size_t j = i + 1; j < remaining.size(); ++j) {
                start.seats[sb].range.push_back({
                    {remaining[i], remaining[j]},
                    1
                });
            }
        }
        return start;
    }

    struct HandValue {
        int compatible = 0;
        double equity = 0, call_value = 0;
        bool call = false;
    };
    std::string key(Cards hand) {
        check(hand.size() == 2, "wrong private-card count");
        std::sort(hand.begin(), hand.end());
        return hand[0] + hand[1];
    }
    // Every player plays the board quads. Only the fifth card (kicker) can differ.
    int kicker(const Cards &hand) {
        int best = 1; // Board kicker 3.
        for(const auto &card: hand) best = std::max(best, int(ranks.find(card[0])));
        return best;
    }
    HandValue hand_value(const Cards &hand) {
        HandValue value;
        int half_pots = 0;
        for(const auto &villain: btn_range) {
            const auto &cards = villain.cards;
            if(std::find(cards.begin(), cards.end(), hand[0]) != cards.end() || std::find(cards.begin(), cards.end(), hand[1]) != cards.end()) continue;
            ++value.compatible;
            const int a = kicker(hand), b = kicker(cards);
            half_pots += a > b ? 2 : int(a == b);
        }
        check(value.compatible > 0, "no compatible button hand");
        value.equity = double(half_pots) / (2 * value.compatible);
        value.call_value = 34 * value.equity - 16;
        value.call = value.call_value > -6;
        check(value.call_value != -6, "unexpected indifference");
        return value;
    }

    struct Report {
        std::string hand;
        int compatible;
        bool call;
        double reach, equity, fold_ev, call_ev, fold_p, call_p;
    };
    std::vector<Report> check_profile(const SolveResult &result, const std::map<std::string, HandValue> &expected, std::size_t worlds, bool print_summary) {
        check(result.joint_hands == worlds, "solver joint-deal count");
        check(result.strategy.size() == expected.size(), "solver root-hand count");
        std::vector<Report> rows;
        std::set<std::string> visited;
        double call_frequency = 0, reach_sum = 0, max_frequency_error = 0, max_action_ev_error = 0;
        double sb_policy_ev = 0, deviation_gain = 0;
        for(const auto &row: result.strategy) {
            const auto name = key(row.decision.hand);
            check(visited.insert(name).second, "duplicate output hand " + name);
            auto it = expected.find(name);
            check(it != expected.end(), "unexpected output hand " + name);
            const auto &value = it->second;
            check(row.decision.seat == sb && row.decision.history.empty(), name + " wrong public node");
            auto find_kind = [&](ActionKind kind) { return std::find_if(row.actions.begin(), row.actions.end(), [kind](const ActionStat &a) { return a.choice.action.kind == kind; }); };
            const auto fold_it = find_kind(ActionKind::fold), call_it = find_kind(ActionKind::call);
            check(row.actions.size() == 2 && fold_it != row.actions.end() && call_it != row.actions.end(), name + " wrong actions");
            const auto &fold = *fold_it;
            const auto &call = *call_it;
            check(row.reach && row.counterfactual_reach && row.showdown_equity && fold.conditional_ev && call.conditional_ev, name + " missing exact conditional values");
            near(*row.reach, double(value.compatible) / worlds, exact, name + " blocker-weighted reach");
            near(*row.counterfactual_reach, double(value.compatible) / worlds, exact, name + " root counterfactual reach");
            near(*row.showdown_equity, value.equity, exact, name + " showdown equity");
            near(*fold.conditional_ev, -6, exact, name + " fold EV");
            near(*call.conditional_ev, value.call_value, exact, name + " call EV");
            check(fold.choice.probability >= 0 && fold.choice.probability <= 1 && call.choice.probability >= 0 && call.choice.probability <= 1, name + " probability outside [0,1]");
            near(fold.choice.probability + call.choice.probability, 1, exact, name + " probability sum");
            const double chance = double(value.compatible) / worlds;
            sb_policy_ev += chance * (fold.choice.probability * (-6) + call.choice.probability * value.call_value);
            const double inferior = value.call ? fold.choice.probability : call.choice.probability;
            deviation_gain += chance * inferior * std::abs(value.call_value + 6);
            near(fold.choice.probability, !value.call, freq_error, name + " fold probability");
            near(call.choice.probability, value.call, freq_error, name + " call probability");
            reach_sum += *row.reach;
            call_frequency += *row.reach * call.choice.probability;
            max_frequency_error = std::max(max_frequency_error, std::abs(call.choice.probability - value.call));
            max_action_ev_error = std::max({max_action_ev_error, std::abs(*fold.conditional_ev + 6), std::abs(*call.conditional_ev - value.call_value)});
            rows.push_back({name, value.compatible, value.call, *row.reach, *row.showdown_equity, *fold.conditional_ev, *call.conditional_ev, fold.choice.probability, call.choice.probability});
        }
        check(visited.size() == expected.size(), "missing root hands");
        near(reach_sum, 1, exact, "root probability mass");
        near(call_frequency, 1240. / 2970, freq_error, "weighted call frequency");
        const auto &evaluation = result.evaluation;
        check(evaluation.expected_utility_by_seat.size() == 6 && evaluation.best_response_utility_by_seat.size() == 6, "missing original seat indices");
        // Only SB has a move. Thus NashConv equals the SB loss relative to its optimum.
        const double sb_ev = 2383. / 1485;
        const std::array<double, 6> equilibrium{0, 0, 0, 2 - sb_ev, sb_ev, -2};
        const std::array<double, 6> policy_ev{0, 0, 0, 2 - sb_policy_ev, sb_policy_ev, -2};
        for(SeatId i = 0; i < 6; ++i) {
            near(evaluation.expected_utility_by_seat[i], policy_ev[i], exact, "reported-policy EV seat " + std::to_string(i));
            near(evaluation.expected_utility_by_seat[i], equilibrium[i], value_error, "equilibrium EV seat " + std::to_string(i));
            const double response = i == sb ? sb_ev : policy_ev[i];
            near(evaluation.best_response_utility_by_seat[i], response, exact, "independent BR seat " + std::to_string(i));
        }
        near(evaluation.nash_conv, sb_ev - evaluation.expected_utility_by_seat[sb], exact, "NashConv consistency");
        near(evaluation.nash_conv, 0, value_error, "NashConv");
        near(evaluation.nash_conv, deviation_gain, exact, "independent expected loss under the reported policy");
        if(print_summary)
            std::cout << std::setprecision(12) << "PASS 1081 distinct SB hands, 2970 joint deals, "
                      << "478 optimal calls and 603 optimal folds\n"
                      << "reach-weighted call frequency " << call_frequency << "; SB EV " << evaluation.expected_utility_by_seat[sb] << "; NashConv " << evaluation.nash_conv << "; maximum action-EV error " << max_action_ev_error
                      << "; maximum probability error " << max_frequency_error << '\n';
        return rows;
    }
    std::vector<Report> check_all() {
        auto p = river_snapshot();
        std::map<std::string, HandValue> expected;
        for(const auto &h: p.seats[sb].range) { check(expected.emplace(key(h.cards), hand_value(h.cards)).second, "duplicate fixture hand"); }
        check(expected.size() == 1081, "C(47,2) physical hands required");
        std::size_t worlds = 0, call_hands = 0, call_worlds = 0;
        double sb_total = 0;
        for(const auto &pair: expected) {
            const auto &x = pair.second;
            worlds += x.compatible;
            if(x.call) {
                ++call_hands;
                call_worlds += x.compatible;
            }
            sb_total += x.compatible * std::max(-6., x.call_value);
        }
        check(worlds == 2970 && call_hands == 478 && call_worlds == 1240, "combinatorial count differs");
        near(sb_total / worlds, 2383. / 1485, exact, "hand-calculated equilibrium SB EV");

        const Budget budget{iterations, 1, 10000, 4000000, 32, 4000, 4000};
        auto result = ok(solve(p, {Mode::compact, Algorithm::cfr_plus, budget, false}));
        auto report = check_profile(result, expected, worlds, true);
        // Metamorphic check of the acceptance rule: replacing the approximate
        // strategy by the exact optimum and permuting output order must pass.
        const double optimal_sb = sb_total / worlds;
        result.evaluation.expected_utility_by_seat = {0, 0, 0, 2 - optimal_sb, optimal_sb, -2};
        result.evaluation.best_response_utility_by_seat = result.evaluation.expected_utility_by_seat;
        result.evaluation.nash_conv = 0;
        for(auto &row: result.strategy) {
            const bool should_call = expected.at(key(row.decision.hand)).call;
            for(auto &action: row.actions) action.choice.probability = double((action.choice.action.kind == ActionKind::call) == should_call);
            std::reverse(row.actions.begin(), row.actions.end());
        }
        std::reverse(result.strategy.begin(), result.strategy.end());
        check_profile(result, expected, worlds, false);
        return report;
    }
    void save_csv(const char *path, const std::vector<Report> &rows) {
        std::ofstream csv(path);
        csv.exceptions(std::ios::badbit | std::ios::failbit);
        csv << "hand,compatible_btn_combos,optimal_action,reach,showdown_equity,fold_ev,call_ev,fold_probability,call_probability\n";
        csv << std::setprecision(17);
        for(const auto &r: rows) { csv << r.hand << ',' << r.compatible << ',' << (r.call ? "call" : "fold") << ',' << r.reach << ',' << r.equity << ',' << r.fold_ev << ',' << r.call_ev << ',' << r.fold_p << ',' << r.call_p << '\n'; }
        csv.close();
    }
}
int main(int argc, char **argv) {
    try {
        check(argc == 1 || (argc == 3 && std::string(argv[1]) == "--csv"), "usage: river-all-combos [--csv OUTPUT.csv]");
        const auto rows = check_all();
        if(argc == 3) save_csv(argv[2], rows);
        return 0;
    } catch(const std::exception &e) {
        std::cerr << "FAIL six-max BTN open / BB fold / SB river response: " << e.what() << '\n';
        return 1;
    }
}
