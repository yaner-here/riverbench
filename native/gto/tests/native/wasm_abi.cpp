// Drive the portable C ABI used by the WebAssembly frontend, including its wire format.
#include "internal.hpp"
#include "oracle_json.hpp"
#include <algorithm>
#include <cstdint>
#include <iostream>

extern "C" {
int gto_solve_full_tree(const char *, std::uint32_t, const char *, std::uint32_t);
const char *gto_output_data();
const char *gto_last_error();
void gto_full_tree_progress(unsigned) {}
}

namespace {
    void expect(bool ok, const char *message) {
        if(!ok) throw std::runtime_error(message);
    }

    std::string model(const std::string &state, const std::string &seats) {
        std::string text = "river-gto-v2 mode cash 30 2 variant nlhe utility chip_ev "
                           "limits 64 1 175000 18000000 128 25000 backend cfr_plus state " +
                           state + " straddle -1 0 rake 0 board 0 deck 0 seats " + seats;
        for(int i = 0; i < 4; ++i) { text += " street_tree " + std::to_string(i) + " max_raises " + (i ? "0" : "1") + " bets 0 oop_bets 0 ip_bets 0 raises 0 oop_raises 0 ip_raises 0"; }
        return text + " locks 0";
    }

    oracle::Json solve(const std::string &data, const std::string &trace) {
        if(gto_solve_full_tree(data.data(), data.size(), trace.data(), trace.size())) throw std::runtime_error(gto_last_error());
        return oracle::Reader(gto_output_data()).parse();
    }

    void check_sampled_preflop_responses() {
        const std::string opening = "river-gto-v2 mode cash 100 100 variant nlhe utility chip_ev "
                                    "limits 1 1 32 0 8 25000 backend mccfr update_rule cfr_plus state 0 1 1 100 100 100 0 0 1 0 "
                                    "straddle -1 0 rake 0 board 0 deck 0 seats 2 "
                                    "seat 9950 50 50 0 0 -1 1 hand 1 Ah Ad seat 9900 100 100 0 0 -1 1 hand 1 Ks Kh "
                                    "street_tree 0 max_raises 3 bets 0 oop_bets 0 ip_bets 0 raises 1 2 to 738 allin oop_raises 0 ip_raises 0 "
                                    "street_tree 1 max_raises 0 bets 0 oop_bets 0 ip_bets 0 raises 0 oop_raises 0 ip_raises 0 "
                                    "street_tree 2 max_raises 0 bets 0 oop_bets 0 ip_bets 0 raises 0 oop_raises 0 ip_raises 0 "
                                    "street_tree 3 max_raises 0 bets 0 oop_bets 0 ip_bets 0 raises 0 oop_raises 0 ip_raises 0 "
                                    "locks 0 preflop_sizes 2 preflop_size - 1 to 250 preflop_size 0=raise:250/1=raise:738 0";
        const auto out = solve(opening, "0 0 1 50 100 0 0 0 0 sampled_study");
        expect(out.at("algorithm").text() == "mccfr", "expected sampled spot preflop solver");
        const auto &actions = out.at("rows").array().at(0).at("actions").array();
        expect(actions.size() == 2 && actions[0].text() == "fold" && actions[1].text() == "raise:250", "preflop opening override did not select 2.5 BB");
        // Root, a fold leaf, and its raise child. That child has two fold/call leaves and
        // two 3-bet children, each with two fold/call leaves. The exact-history override
        // disables the otherwise legal 4-bet after 7.38 BB, so neither 3-bet can be reraised.
        expect(out.at("nodes").integer() == 11, "sampled preflop tree lost the 3-bet menu or the 4-bet override");
    }

    void check_sampled_nash_conv_estimate() {
        auto toy = model(
            "0 1 1 2 2 2 0 1 1 0", "3 seat 11 0 0 0 0 -1 1 hand 1 Ah Ad "
                                   "seat 10 1 1 0 0 -1 2 hand 15 Ks Kh hand 85 Js Jd seat 6 2 2 0 0 -1 1 hand 1 Qs Qh"
        );
        const std::string capped_budget = "limits 64 1 175000 18000000";
        toy.replace(toy.find(capped_budget), capped_budget.size(), "limits 1 1 175000 0");
        const std::string trace = "0 1 2 1 2 3 0 14 act 0 call act 1 call act 2 check "
                                  "flop 2c 4s 7d act 1 check act 2 check act 0 check "
                                  "turn 9c act 1 check act 2 check act 0 check river Jh act 1 raise:9 act 2 call 0 sampled_study";

        bool positive_gain = false;
        for(const auto *algorithm: {"cfr", "cfr_plus", "dcfr"}) {
            auto input = toy;
            input.replace(input.find("backend cfr_plus"), 16, std::string("backend mccfr update_rule ") + algorithm);
            const auto out = solve(input, trace);
            expect(out.at("rows").array().size() == 1 && out.at("pot").integer() == 21 && out.at("call").integer() == 9, "expected one river decision against two all-in opponents");
            expect(out.at("iterations").integer() == 1 && out.at("stopReason").text() == "iteration_limit", "sampled estimate must preserve the solve budget");
            const auto &row = out.at("rows").array().at(0);
            const auto &actions = row.at("actions").array();
            expect(actions.size() == 2 && actions[0].text() == "fold" && actions[1].text() == "call", "sampled NashConv oracle requires exactly fold and call");
            // Only the caller can deviate. A call gains 21 chips over folding against KK
            // and loses 9 against JJ. With the specified range weights, it costs 4.5 chips on average.
            const double exact = (0.85 * 9 - 0.15 * 21) * row.at("probabilities").array()[1].fraction();
            const auto &model_metric = out.at("sampledStudy").at("modelNashConv");
            expect(
                model_metric.at("deals").integer() == 2 && std::abs(out.at("nashConv").fraction() - exact) < 1e-10 && std::abs(model_metric.at("value").fraction() - exact) < 1e-10,
                "complete weighted river validation disagrees with the best-response oracle"
            );
            const auto &estimate = out.at("sampledStudy").at("nashConvEstimate");
            const double gain = estimate.at("gain").fraction();
            const double error = estimate.at("standardError").fraction();
            expect(estimate.at("validationDealsPerSeed").integer() > 0 && error >= 0, "expected sampled NashConv validation and a finite standard error");
            const double sampling_allowance = 4 * error + 1e-9;
            expect(gain >= -sampling_allowance && gain <= exact + sampling_allowance, "sampled response gain exceeds the one-decision oracle bounds");
            positive_gain |= gain > 0;
        }
        expect(positive_gain, "the oracle must exercise a fitted response with a positive gain");

        // Both AA combos have the same payoff against KK/JJ. Only AcAs may deviate.
        toy.replace(toy.find("backend cfr_plus"), 16, "backend mccfr update_rule cfr_plus");
        auto mixed = toy;
        const std::string one_hand = "1 hand 1 Ah Ad";
        mixed.replace(mixed.find(one_hand), one_hand.size(), "2 hand 1 Ah Ad hand 1 Ac As");
        const auto partial = solve(mixed, trace + " study_locks 1 Ah Ad 2 fold 0.3 call 0.7");
        expect(partial.at("sampledStudy").at("modelNashConv").at("deals").integer() == 4, "expected four private deals");
        const auto &rows = partial.at("rows").array();
        const auto free = std::ranges::find_if(rows, [](const auto &row) {
            return row.at("information_set").text().starts_with("48,51,|"); // AcAs
        });
        expect(rows.size() == 2 && free != rows.end(), "missing unlocked AA hand");
        const auto call = free->at("probabilities").array()[1].fraction();
        expect(std::abs(partial.at("nashConv").fraction() - 0.5 * (0.85 * 9 - 0.15 * 21) * call) < 1e-10, "locked and free hands must contribute separately to the best response");

        const auto locked = solve(toy, trace + " study_locks 1 Ah Ad 2 fold 1 call 0");
        expect(locked.at("nashConv").fraction() == 0, "locked response must have zero constrained NashConv");
        const auto &estimate = locked.at("sampledStudy").at("nashConvEstimate");
        expect(estimate.at("gain").fraction() == 0 && estimate.at("standardError").fraction() == 0, "a fixed best action must produce a genuine zero sampled estimate");
    }
}

int main() {
    try {
        const auto six = model(
            "3 1 1 2 2 2 0 1 1 0", "6 seat 60 0 0 0 0 -1 2 hand 3 Ah Ad hand 2 Ad Kd "
                                   "seat 59 1 1 0 0 -1 1 hand 1 Qs 2s seat 58 2 2 0 0 -1 1 hand 1 6h 5d "
                                   "seat 60 0 0 0 0 -1 1 hand 1 9c 8c seat 60 0 0 0 0 -1 1 hand 1 Ac Jc "
                                   "seat 60 0 0 0 0 -1 1 hand 1 Qd 9d"
        );
        const std::string line = "0 1 2 1 2 0 0 3 act 3 call act 4 call act 5 raise:5 ";
        for(bool winner: {true, false}) {
            const auto out = solve(six, line + "5 2d 4s 7h Tc " + (winner ? "Kc" : "6s"));
            expect(out.at("rootBoardCards").integer() == 0 && out.at("runoutDeckSize").integer() == 5, "public future pool must not be reported as the decision board");
            expect(out.at("pot").integer() == 12 && out.at("call").integer() == 5 && out.at("chipsPerBb").integer() == 2 && out.at("utilityUnit").text() == "chips", "incorrect root pot, price or units");
            expect(out.at("rows").array().size() == 2, "expected both hero hands");
            for(const auto &row: out.at("rows").array()) {
                expect(row.at("actions").array()[1].text() == "call", "expected fold/call");
                const double call_ev = row.at("action_evs").array()[1].fraction();
                const double frequency = row.at("probabilities").array()[1].fraction();
                expect(winner ? call_ev > 0 && frequency > .98 : call_ev < 0 && frequency < .02, "incorrect decision on a fixed public runout");
            }
        }
        // Four iterations keep the explicitly expanded reference inside the browser work budget.
        auto comparison = six;
        comparison.replace(comparison.find("limits 64"), 9, "limits 4");
        const auto expanded = solve(comparison, line + "6 2d 4s 7h Tc Kc 6s");
        const auto exact = solve(comparison, line + "6 2d 4s 7h Tc Kc 6s checkdown_exact 1");
        expect(std::get<bool>(exact.at("checkdownExact").value) && !std::get<bool>(expanded.at("checkdownExact").value), "lost exact checkdown flag");
        for(std::size_t i = 0; i < 2; ++i) {
            const auto &reference = expanded.at("rows").array().at(i);
            const auto &row = exact.at("rows").array().at(i);
            expect(std::abs(reference.at("action_evs").array()[1].fraction() - row.at("action_evs").array()[1].fraction()) < 1e-7, "exact compressed and expanded call EV disagree");
            expect(std::abs(reference.at("probabilities").array()[1].fraction() - row.at("probabilities").array()[1].fraction()) < 1e-7, "exact compressed and expanded strategy disagree");
        }
        const auto conflict = line + "0 checkdown_samples 128 checkdown_exact 1";
        expect(gto_solve_full_tree(six.data(), six.size(), conflict.data(), conflict.size()) != 0 && std::string(gto_last_error()).find("combine") != std::string::npos, "mutually exclusive checkdown modes were accepted");
        const auto random = solve(six, line + "0 checkdown_samples 128");
        expect(random.at("runoutDeckSize").integer() == 52 && random.at("checkdownSamples").integer() == 128, "full-deck sampled checkdown did not reach the solver");
        const auto &rows = random.at("rows").array();
        const double aa_ev = rows.at(0).at("action_evs").array()[1].fraction();
        const double ak_ev = rows.at(1).at("action_evs").array()[1].fraction();
        expect(aa_ev > ak_ev + 1, "expected different checkdown values for AA and AKs");
        // SB and BB each posted only one chip. BB is all-in. BTN and SB can still bet.
        const auto short_blind = model(
            "0 1 1 2 1 2 0 1 1 0", "3 seat 60 0 0 0 0 -1 1 hand 1 Ah Ad seat 59 1 1 0 0 -1 1 hand 1 Ks Kh "
                                   "seat 0 1 1 0 0 -1 1 hand 1 Qs Qh"
        );
        const std::string blind_trace = "0 1 2 1 2 0 0 0 5 2d 4s 7h Tc Kc";
        const auto price = solve(short_blind, blind_trace);
        expect(price.at("call").integer() == 2, "expected the full BB price with two covering seats");

        // Early stopping exercises large caller budgets without a long test.
        auto budget_model = short_blind;
        budget_model.replace(budget_model.find("limits 64"), 9, "limits 100001");
        budget_model.replace(budget_model.find("backend cfr_plus"), 16, "backend cfr");
        const auto work_offset = budget_model.find("18000000");
        const auto target_trace = blind_trace + " target_nash_conv 1000000";
        for(const auto *work: {"4294967296", "18446744073709551615", "unlimited", "0"}) {
            auto input = budget_model;
            input.replace(work_offset, 8, work);
            const auto out = solve(input, target_trace);
            expect(out.at("cfrUpdate").text() == "alternating" && out.at("stopReason").text() == "target_reached" && out.at("iterations").integer() < 100001, "large browser budget lost its target or schedule");
        }
        budget_model.replace(work_offset, 8, "18446744073709551616");
        expect(gto_solve_full_tree(budget_model.data(), budget_model.size(), target_trace.data(), target_trace.size()) != 0 && std::string(gto_last_error()).find("64-bit") != std::string::npos, "browser must reject work above UINT64_MAX");
        // The number of nodes a particular training seed visits may change.
        // Exercise the old implicit limit directly using an uncapped budget.
        riverbench::solver::Budget uncapped{};
        uncapped.max_nodes.reset();
        riverbench::solver::impl::check_sampled_tree_budget(uncapped, 500001, 1);
        check_sampled_preflop_responses();
        check_sampled_nash_conv_estimate();
        std::cout << "PASS full-tree ABI fixed-board flip, standard deck, chip units, short-blind price, "
                     "64-bit work limits, sampled preflop response menus and NashConv oracle\n";
    } catch(const std::exception &e) {
        std::cerr << e.what() << '\n';
        return 1;
    }
}
