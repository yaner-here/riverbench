// Drive the portable C ABI used by the WebAssembly frontend, including its wire format.
#include "oracle_json.hpp"
#include <cstdint>
#include <iostream>

extern "C" {
int gto_solve_full_tree(const char*, std::uint32_t, const char*, std::uint32_t);
const char* gto_output_data();
const char* gto_last_error();
void gto_full_tree_progress(unsigned) {}
}

namespace {
void expect(bool ok, const char* message) {
    if (!ok) throw std::runtime_error(message);
}

std::string model(const std::string& state, const std::string& seats) {
    std::string text = "river-gto-v2 mode cash 30 2 variant nlhe utility chip_ev "
        "limits 64 1 175000 18000000 128 25000 algorithm cfr_plus state " + state +
        " straddle -1 0 rake 0 board 0 deck 0 seats " + seats;
    for (int i = 0; i < 4; ++i) {
        text += " street_tree " + std::to_string(i) + " max_raises " + (i ? "0" : "1") +
            " bets 0 oop_bets 0 ip_bets 0 raises 0 oop_raises 0 ip_raises 0";
    }
    return text + " locks 0";
}

oracle::Json solve(const std::string& data, const std::string& trace) {
    if (gto_solve_full_tree(data.data(), data.size(), trace.data(), trace.size()))
        throw std::runtime_error(gto_last_error());
    return oracle::Reader(gto_output_data()).parse();
}

void check_sampled_preflop_responses() {
    const std::string opening =
        "river-gto-v2 mode cash 100 100 variant nlhe utility chip_ev "
        "limits 1 1 32 0 8 25000 algorithm cfr_plus state 0 1 1 100 100 100 0 0 1 0 "
        "straddle -1 0 rake 0 board 0 deck 0 seats 2 "
        "seat 9950 50 50 0 0 -1 1 hand 1 Ah Ad seat 9900 100 100 0 0 -1 1 hand 1 Ks Kh "
        "street_tree 0 max_raises 3 bets 0 oop_bets 0 ip_bets 0 raises 1 2 to 738 allin oop_raises 0 ip_raises 0 "
        "street_tree 1 max_raises 0 bets 0 oop_bets 0 ip_bets 0 raises 0 oop_raises 0 ip_raises 0 "
        "street_tree 2 max_raises 0 bets 0 oop_bets 0 ip_bets 0 raises 0 oop_raises 0 ip_raises 0 "
        "street_tree 3 max_raises 0 bets 0 oop_bets 0 ip_bets 0 raises 0 oop_raises 0 ip_raises 0 "
        "locks 0 preflop_sizes 2 preflop_size - 1 to 250 preflop_size 0=raise:250/1=raise:738 0";
    const auto out = solve(opening, "0 0 1 50 100 0 0 0 0 sampled_study");
    expect(out.at("algorithm").text() == "mccfr", "expected sampled Study preflop solver");
    const auto& actions = out.at("rows").array().at(0).at("actions").array();
    expect(actions.size() == 2 && actions[0].text() == "fold" && actions[1].text() == "raise:250",
           "preflop opening override did not select 2.5 BB");
    // Root, a fold leaf, and its raise child. That child has two fold/call leaves and
    // two 3-bet children, each with two fold/call leaves. The exact-history override
    // disables the otherwise legal 4-bet after 7.38 BB, so neither 3-bet can be reraised.
    expect(out.at("nodes").integer() == 11, "sampled preflop tree lost the 3-bet menu or the 4-bet override");
}
}

int main() {
    try {
        const auto six = model("3 1 1 2 2 2 0 1 1 0",
            "6 seat 60 0 0 0 0 -1 2 hand 3 Ah Ad hand 2 Ad Kd "
            "seat 59 1 1 0 0 -1 1 hand 1 Qs 2s seat 58 2 2 0 0 -1 1 hand 1 6h 5d "
            "seat 60 0 0 0 0 -1 1 hand 1 9c 8c seat 60 0 0 0 0 -1 1 hand 1 Ac Jc "
            "seat 60 0 0 0 0 -1 1 hand 1 Qd 9d");
        const std::string line = "0 1 2 1 2 0 0 3 act 3 call act 4 call act 5 raise:5 ";
        for (bool winner : {true,false}) {
            const auto out = solve(six, line + "5 2d 4s 7h Tc " + (winner ? "Kc" : "6s"));
            expect(out.at("rootBoardCards").integer() == 0 && out.at("runoutDeckSize").integer() == 5,
                   "public future pool must not be reported as the decision board");
            expect(out.at("pot").integer() == 12 && out.at("call").integer() == 5 &&
                   out.at("chipsPerBb").integer() == 2 && out.at("utilityUnit").text() == "chips",
                   "incorrect root pot, price or units");
            expect(out.at("rows").array().size() == 2, "expected both hero hands");
            for (const auto& row : out.at("rows").array()) {
                expect(row.at("actions").array()[1].text() == "call", "expected fold/call");
                const double call_ev = row.at("action_evs").array()[1].fraction();
                const double frequency = row.at("probabilities").array()[1].fraction();
                expect(winner ? call_ev > 0 && frequency > .98 : call_ev < 0 && frequency < .02,
                       "incorrect decision on a fixed public runout");
            }
        }
        // Four iterations keep the explicitly expanded reference inside the browser work budget.
        auto comparison = six;
        comparison.replace(comparison.find("limits 64"), 9, "limits 4");
        const auto expanded = solve(comparison, line + "6 2d 4s 7h Tc Kc 6s");
        const auto exact = solve(comparison, line + "6 2d 4s 7h Tc Kc 6s checkdown_exact 1");
        expect(std::get<bool>(exact.at("checkdownExact").value) &&
               !std::get<bool>(expanded.at("checkdownExact").value), "lost exact checkdown flag");
        for (std::size_t i = 0; i < 2; ++i) {
            const auto& reference = expanded.at("rows").array().at(i);
            const auto& row = exact.at("rows").array().at(i);
            expect(std::abs(reference.at("action_evs").array()[1].fraction() -
                            row.at("action_evs").array()[1].fraction()) < 1e-7,
                   "exact compressed and expanded call EV disagree");
            expect(std::abs(reference.at("probabilities").array()[1].fraction() -
                            row.at("probabilities").array()[1].fraction()) < 1e-7,
                   "exact compressed and expanded strategy disagree");
        }
        const auto conflict = line + "0 checkdown_samples 128 checkdown_exact 1";
        expect(gto_solve_full_tree(six.data(), six.size(), conflict.data(), conflict.size()) != 0 &&
               std::string(gto_last_error()).find("combine") != std::string::npos,
               "mutually exclusive checkdown modes were accepted");
        const auto random = solve(six, line + "0 checkdown_samples 128");
        expect(random.at("runoutDeckSize").integer() == 52 && random.at("checkdownSamples").integer() == 128,
               "full-deck sampled checkdown did not reach the solver");
        const auto& rows = random.at("rows").array();
        const double aa_ev = rows.at(0).at("action_evs").array()[1].fraction();
        const double ak_ev = rows.at(1).at("action_evs").array()[1].fraction();
        expect(aa_ev > ak_ev + 1, "expected different checkdown values for AA and AKs");
        // SB and BB each posted only one chip. BB is all-in. BTN and SB can still bet.
        const auto short_blind = model("0 1 1 2 1 2 0 1 1 0",
            "3 seat 60 0 0 0 0 -1 1 hand 1 Ah Ad seat 59 1 1 0 0 -1 1 hand 1 Ks Kh "
            "seat 0 1 1 0 0 -1 1 hand 1 Qs Qh");
        const std::string blind_trace = "0 1 2 1 2 0 0 0 5 2d 4s 7h Tc Kc";
        const auto price = solve(short_blind, blind_trace);
        expect(price.at("call").integer() == 2, "expected the full BB price with two covering seats");

        // Early stopping exercises large caller budgets without a long test.
        auto budget_model = short_blind;
        budget_model.replace(budget_model.find("limits 64"), 9, "limits 100001");
        budget_model.replace(budget_model.find("algorithm cfr_plus"), 18, "algorithm vanilla");
        const auto work_offset = budget_model.find("18000000");
        const auto target_trace = blind_trace + " target_nash_conv 1000000";
        for (const auto* work : {"4294967296", "18446744073709551615", "unlimited", "0"}) {
            auto input = budget_model;
            input.replace(work_offset, 8, work);
            const auto out = solve(input, target_trace);
            expect(out.at("cfrUpdate").text() == "alternating" &&
                   out.at("stopReason").text() == "target_reached" &&
                   out.at("iterations").integer() < 100001, "large browser budget lost its target or schedule");
        }
        budget_model.replace(work_offset, 8, "18446744073709551616");
        expect(gto_solve_full_tree(budget_model.data(), budget_model.size(), target_trace.data(), target_trace.size()) != 0 &&
               std::string(gto_last_error()).find("64-bit") != std::string::npos,
               "browser must reject work above UINT64_MAX");
        check_sampled_preflop_responses();
        std::cout << "PASS full-tree ABI fixed-board flip, standard deck, chip units, short-blind price, "
                     "64-bit work limits, sampled preflop response menus\n";
    } catch (const std::exception& e) {
        std::cerr << e.what() << '\n';
        return 1;
    }
}
